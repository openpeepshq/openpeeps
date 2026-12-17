import { describe, expect, it } from 'vitest';
import type { Event } from '../../types';
import {
  effectiveEventTimes,
  expandEventOccurrences,
  eventRecurrenceId,
  findBridgedOccurrence,
  formatEventRecurrence,
  defaultRsvpRecurrenceId,
  eventRsvpOpen,
  listRsvpOccurrences,
  occurrenceForJamStart,
  occurrenceHasEnded,
  occurrencesForIndex,
  previewUpcomingOccurrences,
  rsvpTargetsPastEvent,
  sameRecurrenceId,
  upsertEventException,
  zoneMaxShiftMs,
  zoneMaxShiftMsCache,
  type EventRecurrenceTranslate,
} from '../eventRecurrence';

/** Wall-clock time of an ISO instant in a zone, e.g. (…, 'America/Los_Angeles') → '08:00'. */
const wallClockInZone = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));

const t: EventRecurrenceTranslate = (key, options) => {
  const dayLabels: Record<string, string> = {
    MO: 'Mon',
    TU: 'Tue',
    WE: 'Wed',
    TH: 'Thu',
    FR: 'Fri',
    SA: 'Sat',
    SU: 'Sun',
  };
  const dayMatch = key.match(/^events\.form\.repeat\.day\.([A-Z]{2})$/);
  if (dayMatch) {
    return dayLabels[dayMatch[1]] ?? key;
  }
  let text = options?.defaultValue ?? key;
  for (const [param, value] of Object.entries(options ?? {})) {
    if (param === 'defaultValue') continue;
    text = text.replace(`{{${param}}}`, String(value));
  }
  return text;
};

const baseEvent = (overrides: Partial<Event> = {}): Event =>
  ({
    type: 'event',
    name: 'Weekly standup',
    start: '2026-09-08T16:00:00.000Z',
    end: '2026-09-08T17:00:00.000Z',
    wholeDay: false,
    ...overrides,
  }) as Event;

describe('formatEventRecurrence', () => {
  it('formats weekly recurrence with weekdays and until', () => {
    expect(
      formatEventRecurrence(
        {
          freq: 'WEEKLY',
          byDay: ['WE', 'MO'],
          until: '2026-12-31T00:00:00.000Z',
        },
        t,
        '2026-09-08T16:00:00.000Z',
      ),
    ).toMatch(/^Weekly on Mon, Wed until /);
  });

  it('formats daily interval and count', () => {
    expect(
      formatEventRecurrence({ freq: 'DAILY', interval: 2, count: 5 }, t),
    ).toBe('Every 2 days, 5 times');
  });

  it('returns an empty string without recurrence', () => {
    expect(formatEventRecurrence(undefined, t)).toBe('');
  });
});

describe('expandEventOccurrences', () => {
  it('returns the single instance for a one-off event', () => {
    const occurrences = expandEventOccurrences(baseEvent(), {
      from: new Date('2026-01-01T00:00:00.000Z'),
      to: new Date('2026-12-31T00:00:00.000Z'),
    });
    expect(occurrences).toEqual([
      {
        recurrenceId: '2026-09-08T16:00:00.000Z',
        start: '2026-09-08T16:00:00.000Z',
        end: '2026-09-08T17:00:00.000Z',
        cancelled: false,
      },
    ]);
  });

  it('expands a weekly series until COUNT', () => {
    const occurrences = expandEventOccurrences(
      baseEvent({
        recurrence: { freq: 'WEEKLY', count: 3 },
      }),
      {
        from: new Date('2026-09-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    );
    expect(occurrences.map((o) => o.recurrenceId)).toEqual([
      '2026-09-08T16:00:00.000Z',
      '2026-09-15T16:00:00.000Z',
      '2026-09-22T16:00:00.000Z',
    ]);
    expect(occurrences[1].end).toBe('2026-09-15T17:00:00.000Z');
  });

  it('stops at UNTIL', () => {
    const occurrences = expandEventOccurrences(
      baseEvent({
        recurrence: {
          freq: 'WEEKLY',
          until: '2026-09-20T00:00:00.000Z',
        },
      }),
      {
        from: new Date('2026-09-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    );
    expect(occurrences.map((o) => o.recurrenceId)).toEqual([
      '2026-09-08T16:00:00.000Z',
      '2026-09-15T16:00:00.000Z',
    ]);
  });

  it('omits EXDATE cancellations from active results but marks them cancelled', () => {
    const occurrences = expandEventOccurrences(
      baseEvent({
        recurrence: { freq: 'WEEKLY', count: 3 },
        exceptions: [
          { recurrenceId: '2026-09-15T16:00:00.000Z', cancelled: true },
        ],
      }),
      {
        from: new Date('2026-09-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    );
    expect(
      occurrences.find((o) => o.recurrenceId === '2026-09-15T16:00:00.000Z')
        ?.cancelled,
    ).toBe(true);
  });

  it('applies a this-event start override', () => {
    const occurrences = expandEventOccurrences(
      baseEvent({
        recurrence: { freq: 'WEEKLY', count: 2 },
        exceptions: [
          {
            recurrenceId: '2026-09-15T16:00:00.000Z',
            start: '2026-09-15T18:00:00.000Z',
            end: '2026-09-15T19:00:00.000Z',
          },
        ],
      }),
      {
        from: new Date('2026-09-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    );
    expect(occurrences[1]).toMatchObject({
      recurrenceId: '2026-09-15T16:00:00.000Z',
      start: '2026-09-15T18:00:00.000Z',
      end: '2026-09-15T19:00:00.000Z',
      cancelled: false,
    });
  });
});

describe('occurrencesForIndex', () => {
  it('includes a series whose first start is in the past', () => {
    const now = new Date('2026-10-01T00:00:00.000Z');
    const rows = occurrencesForIndex(
      baseEvent({
        start: '2026-01-06T16:00:00.000Z',
        end: '2026-01-06T17:00:00.000Z',
        recurrence: { freq: 'WEEKLY' },
      }),
      now,
    ).filter((row) => !row.cancelled && new Date(row.start) > now);
    expect(rows.length).toBeGreaterThan(0);
    expect(new Date(rows[0].start).getTime()).toBeGreaterThan(now.getTime());
  });
});

describe('previewUpcomingOccurrences', () => {
  it('returns the next three dates', () => {
    const preview = previewUpcomingOccurrences(
      baseEvent({ recurrence: { freq: 'WEEKLY' } }),
      3,
      new Date('2026-09-08T16:00:00.000Z'),
    );
    expect(preview).toHaveLength(3);
  });
});

describe('listRsvpOccurrences', () => {
  it('returns uncancelled upcoming dates in the horizon', () => {
    const now = new Date('2026-09-08T16:00:00.000Z');
    const rows = listRsvpOccurrences(
      baseEvent({
        recurrence: { freq: 'WEEKLY', count: 4 },
        exceptions: [
          { recurrenceId: '2026-09-15T16:00:00.000Z', cancelled: true },
        ],
      }),
      now,
    );
    expect(rows.map((row) => row.recurrenceId)).toEqual([
      '2026-09-08T16:00:00.000Z',
      '2026-09-22T16:00:00.000Z',
      '2026-09-29T16:00:00.000Z',
    ]);
  });
});

describe('defaultRsvpRecurrenceId', () => {
  it('uses the occurrence query when present', () => {
    expect(
      defaultRsvpRecurrenceId(
        baseEvent({ recurrence: { freq: 'WEEKLY' } }),
        '2026-09-22T16:00:00.000Z',
        new Date('2026-09-08T16:00:00.000Z'),
      ),
    ).toBe('2026-09-22T16:00:00.000Z');
  });

  it('falls back to the next upcoming date', () => {
    expect(
      defaultRsvpRecurrenceId(
        baseEvent({ recurrence: { freq: 'WEEKLY' } }),
        undefined,
        new Date('2026-09-16T00:00:00.000Z'),
      ),
    ).toBe('2026-09-22T16:00:00.000Z');
  });

  it('keeps the occurrence that has started until its end', () => {
    const event = baseEvent({ recurrence: { freq: 'WEEKLY' } });
    const during = new Date('2026-09-08T16:02:00.000Z');
    expect(listRsvpOccurrences(event, during)[0]?.recurrenceId).toBe(
      '2026-09-08T16:00:00.000Z',
    );
    expect(defaultRsvpRecurrenceId(event, undefined, during)).toBe(
      '2026-09-08T16:00:00.000Z',
    );
    expect(
      defaultRsvpRecurrenceId(
        event,
        undefined,
        new Date('2026-09-08T17:02:00.000Z'),
      ),
    ).toBe('2026-09-15T16:00:00.000Z');
  });

  it('keeps an open-ended occurrence for one hour after it starts', () => {
    const event = baseEvent({
      end: undefined,
      recurrence: { freq: 'WEEKLY' },
    });
    expect(
      listRsvpOccurrences(event, new Date('2026-09-08T16:02:00.000Z'))[0]
        ?.recurrenceId,
    ).toBe('2026-09-08T16:00:00.000Z');
    expect(
      listRsvpOccurrences(event, new Date('2026-09-08T17:02:00.000Z'))[0]
        ?.recurrenceId,
    ).toBe('2026-09-15T16:00:00.000Z');
  });
});

describe('occurrenceForJamStart', () => {
  const weekly = baseEvent({
    start: '2026-08-27T06:00:00.000Z',
    end: '2026-08-27T07:00:00.000Z',
    recurrence: { freq: 'WEEKLY' },
  });

  it('uses the opened occurrence instead of the series start', () => {
    const occurrence = occurrenceForJamStart(weekly, {
      recurrenceId: '2026-10-01T06:00:00.000Z',
      at: new Date('2026-10-01T12:04:15.000Z'),
    });
    expect(occurrence?.recurrenceId).toBe('2026-10-01T06:00:00.000Z');
    expect(occurrence?.start).toBe('2026-10-01T06:00:00.000Z');
  });

  it('uses the occurrence open when the jam starts', () => {
    const during = occurrenceForJamStart(weekly, {
      at: new Date('2026-10-01T06:30:00.000Z'),
    });
    expect(during?.start).toBe('2026-10-01T06:00:00.000Z');

    const after = occurrenceForJamStart(weekly, {
      at: new Date('2026-10-01T12:04:15.000Z'),
    });
    expect(after?.start).toBe('2026-10-08T06:00:00.000Z');
  });

  it('returns nothing for a one-off event', () => {
    expect(occurrenceForJamStart(baseEvent())).toBeUndefined();
  });
});

describe('event RSVP window', () => {
  const now = new Date('2026-09-08T18:00:00.000Z');

  it('keeps a one-off open until its end', () => {
    const event = baseEvent({
      start: '2026-09-08T16:00:00.000Z',
      end: '2026-09-08T19:00:00.000Z',
    });
    expect(occurrenceHasEnded(event.start, event.end, now)).toBe(false);
    expect(eventRsvpOpen(event, { now })).toBe(true);
    expect(rsvpTargetsPastEvent(event, undefined, now)).toBe(false);
  });

  it('closes a one-off after it ends, including a missing end as one hour', () => {
    const ended = baseEvent({
      start: '2026-09-08T16:00:00.000Z',
      end: '2026-09-08T17:00:00.000Z',
    });
    const implied = baseEvent({
      start: '2026-09-08T16:00:00.000Z',
      end: undefined,
    });
    expect(eventRsvpOpen(ended, { now })).toBe(false);
    expect(eventRsvpOpen(implied, { now })).toBe(false);
    expect(rsvpTargetsPastEvent(ended, undefined, now)).toBe(true);
  });

  it('keeps a series open when a later date remains', () => {
    const event = baseEvent({ recurrence: { freq: 'WEEKLY', count: 3 } });
    expect(eventRsvpOpen(event, { now })).toBe(true);
    expect(
      eventRsvpOpen(event, {
        now,
        recurrenceId: '2026-09-08T16:00:00.000Z',
        lockToOccurrence: true,
      }),
    ).toBe(false);
    expect(
      rsvpTargetsPastEvent(
        event,
        { occurrenceIds: ['2026-09-08T16:00:00.000Z'] },
        now,
      ),
    ).toBe(true);
    expect(
      rsvpTargetsPastEvent(
        event,
        {
          occurrenceIds: [
            '2026-09-08T16:00:00.000Z',
            '2026-09-15T16:00:00.000Z',
          ],
        },
        now,
      ),
    ).toBe(false);
    expect(rsvpTargetsPastEvent(event, undefined, now)).toBe(false);
  });

  it('closes a series once every date is over', () => {
    const event = baseEvent({
      start: '2026-08-01T16:00:00.000Z',
      end: '2026-08-01T17:00:00.000Z',
      recurrence: { freq: 'WEEKLY', count: 2 },
    });
    expect(eventRsvpOpen(event, { now })).toBe(false);
    expect(rsvpTargetsPastEvent(event, undefined, now)).toBe(true);
  });
});

describe('upsertEventException', () => {
  it('replaces an exception with the same recurrence id', () => {
    const event = upsertEventException(
      upsertEventException(baseEvent(), {
        recurrenceId: '2026-09-15T16:00:00.000Z',
        cancelled: true,
      }),
      {
        recurrenceId: '2026-09-15T16:00:00.000Z',
        start: '2026-09-15T18:00:00.000Z',
      },
    );
    expect(event.exceptions).toHaveLength(1);
    expect(event.exceptions?.[0].cancelled).toBeUndefined();
    expect(
      sameRecurrenceId(
        event.exceptions?.[0].recurrenceId,
        '2026-09-15T16:00:00.000Z',
      ),
    ).toBe(true);
  });
});

describe('recurrence keeps the wall-clock time across DST', () => {
  // The reporter's shape: a weekly event anchored before the fall-back
  // transition must still start at the same local time on every date after
  // it. Anchor = Wed 2026-10-14 08:00 America/Los_Angeles (15:00Z, UTC−7).
  const laWeekly = baseEvent({
    start: '2026-10-14T15:00:00.000Z',
    end: '2026-10-14T16:00:00.000Z',
    timeZone: 'America/Los_Angeles',
    recurrence: { freq: 'WEEKLY' },
  });

  it('keeps 08:00 in the event zone over the fall-back transition', () => {
    const occurrences = expandEventOccurrences(laWeekly, {
      from: new Date('2026-10-01T00:00:00.000Z'),
      to: new Date('2026-12-01T00:00:00.000Z'),
    });
    // Oct 14/21/28 still PDT (UTC−7); Nov 4+ are PST (UTC−8). The stored
    // instant shifts by one hour at the transition; the wall clock does not.
    expect(occurrences.map((o) => o.recurrenceId)).toEqual([
      '2026-10-14T15:00:00.000Z',
      '2026-10-21T15:00:00.000Z',
      '2026-10-28T15:00:00.000Z',
      '2026-11-04T16:00:00.000Z',
      '2026-11-11T16:00:00.000Z',
      '2026-11-18T16:00:00.000Z',
      '2026-11-25T16:00:00.000Z',
    ]);
    for (const occurrence of occurrences) {
      expect(wallClockInZone(occurrence.start, 'America/Los_Angeles')).toBe(
        '08:00',
      );
    }
  });

  it('shows the same 08:00 to viewers in other zones after the transition', () => {
    const occurrences = expandEventOccurrences(laWeekly, {
      from: new Date('2026-11-01T00:00:00.000Z'),
      to: new Date('2026-12-01T00:00:00.000Z'),
    });
    // The viewer's clock (America/Chicago here) reads the corrected instant
    // (16:00Z = 10:00 Chicago), not the drifted 15:00Z one.
    for (const occurrence of occurrences) {
      expect(wallClockInZone(occurrence.start, 'America/Chicago')).toBe(
        '10:00',
      );
    }
  });

  it('keeps 08:00 in the event zone over the spring-forward transition', () => {
    // Anchor = Wed 2026-02-25 08:00 America/Los_Angeles (16:00Z, UTC−8);
    // from Mar 11 the zone is UTC−7, so the instant moves to 15:00Z.
    const occurrences = expandEventOccurrences(
      baseEvent({
        start: '2026-02-25T16:00:00.000Z',
        end: '2026-02-25T17:00:00.000Z',
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'WEEKLY' },
      }),
      {
        from: new Date('2026-02-01T00:00:00.000Z'),
        to: new Date('2026-04-01T00:00:00.000Z'),
      },
    );
    expect(occurrences.map((o) => o.recurrenceId)).toEqual([
      '2026-02-25T16:00:00.000Z',
      '2026-03-04T16:00:00.000Z',
      '2026-03-11T15:00:00.000Z',
      '2026-03-18T15:00:00.000Z',
      '2026-03-25T15:00:00.000Z',
    ]);
    for (const occurrence of occurrences) {
      expect(wallClockInZone(occurrence.start, 'America/Los_Angeles')).toBe(
        '08:00',
      );
    }
  });

  it('keeps the daily cadence on the local calendar across the transition', () => {
    const occurrences = expandEventOccurrences(
      baseEvent({
        start: '2026-10-30T15:00:00.000Z',
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'DAILY', count: 7 },
      }),
      {
        from: new Date('2026-10-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    );
    // Oct 30/31 are 15:00Z (PDT); Nov 1-5 are 16:00Z (PST) — every date at
    // 08:00 local, and the local calendar date steps by exactly one day.
    expect(occurrences.map((o) => o.recurrenceId)).toEqual([
      '2026-10-30T15:00:00.000Z',
      '2026-10-31T15:00:00.000Z',
      '2026-11-01T16:00:00.000Z',
      '2026-11-02T16:00:00.000Z',
      '2026-11-03T16:00:00.000Z',
      '2026-11-04T16:00:00.000Z',
      '2026-11-05T16:00:00.000Z',
    ]);
    for (const occurrence of occurrences) {
      expect(wallClockInZone(occurrence.start, 'America/Los_Angeles')).toBe(
        '08:00',
      );
    }
  });

  it('keeps the byDay weekday filter on the event zone calendar', () => {
    // Anchor Wednesday Oct 14; byDay pins Wednesdays only. After the
    // transition the drift-free instants must stay on Wednesdays in LA.
    const occurrences = expandEventOccurrences(
      baseEvent({
        start: '2026-10-14T15:00:00.000Z',
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'WEEKLY', byDay: ['WE'] },
      }),
      {
        from: new Date('2026-10-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    );
    const wednesdays = occurrences
      .map((o) => new Date(o.start).toISOString())
      .filter((iso) => new Date(iso).toISOString().startsWith('2026-11'));
    expect(wednesdays).toHaveLength(4);
    for (const iso of wednesdays) {
      expect(
        new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/Los_Angeles',
          weekday: 'short',
        }).format(new Date(iso)),
      ).toBe('Wed');
      expect(wallClockInZone(iso, 'America/Los_Angeles')).toBe('08:00');
    }
  });

  it('clamps a monthly 31st to short months on the event zone calendar', () => {
    const occurrences = expandEventOccurrences(
      baseEvent({
        start: '2026-01-31T09:00:00.000Z',
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'MONTHLY', count: 3 },
      }),
      {
        from: new Date('2026-01-01T00:00:00.000Z'),
        to: new Date('2026-06-01T00:00:00.000Z'),
      },
    );
    // Jan 31 01:00 LA (PST) → Feb clamps to the 28th → Mar steps from the
    // clamped base (Mar 28, 01:00 PDT — DST began Mar 8 — the same date-fns
    // clamp continuation the UTC cadence had on main, at the anchor's local
    // clock).
    expect(occurrences.map((o) => o.recurrenceId)).toEqual([
      '2026-01-31T09:00:00.000Z',
      '2026-02-28T09:00:00.000Z',
      '2026-03-28T08:00:00.000Z',
    ]);
    for (const occurrence of occurrences) {
      expect(wallClockInZone(occurrence.start, 'America/Los_Angeles')).toBe(
        '01:00',
      );
    }
  });

  it('leaves zone-less events byte-identical to the UTC cadence', () => {
    const occurrences = expandEventOccurrences(
      baseEvent({ recurrence: { freq: 'WEEKLY', count: 3 } }),
      {
        from: new Date('2026-09-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    );
    expect(occurrences.map((o) => o.recurrenceId)).toEqual([
      '2026-09-08T16:00:00.000Z',
      '2026-09-15T16:00:00.000Z',
      '2026-09-22T16:00:00.000Z',
    ]);
  });

  it('leaves explicitly UTC-zoned events unchanged', () => {
    const occurrences = expandEventOccurrences(
      baseEvent({
        timeZone: 'UTC',
        recurrence: { freq: 'WEEKLY', count: 3 },
      }),
      {
        from: new Date('2026-09-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    );
    expect(occurrences.map((o) => o.recurrenceId)).toEqual([
      '2026-09-08T16:00:00.000Z',
      '2026-09-15T16:00:00.000Z',
      '2026-09-22T16:00:00.000Z',
    ]);
  });

  it('falls back to the UTC cadence for an invalid zone name', () => {
    const occurrences = expandEventOccurrences(
      baseEvent({
        timeZone: 'Not/AZone',
        recurrence: { freq: 'WEEKLY', count: 2 },
      }),
      {
        from: new Date('2026-09-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    );
    expect(occurrences.map((o) => o.recurrenceId)).toEqual([
      '2026-09-08T16:00:00.000Z',
      '2026-09-15T16:00:00.000Z',
    ]);
  });

  it('keeps whole-day series on the midnight-UTC day stamps', () => {
    // Whole-day surfaces bucket by the ymd of the stored instant, so the
    // series must keep stepping midnight-UTC days (no DST drift to fix).
    const occurrences = expandEventOccurrences(
      baseEvent({
        wholeDay: true,
        start: '2026-10-28T00:00:00.000Z',
        end: '2026-10-29T00:00:00.000Z',
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'WEEKLY', count: 3 },
      }),
      {
        from: new Date('2026-10-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    );
    expect(occurrences.map((o) => o.recurrenceId)).toEqual([
      '2026-10-28T00:00:00.000Z',
      '2026-11-04T00:00:00.000Z',
      '2026-11-11T00:00:00.000Z',
    ]);
  });

  it('still applies exceptions keyed to the pre-fix drifted ids', () => {
    // The fix re-materializes zone-anchored future instants (15:00Z → 16:00Z
    // after fall-back), so a cancellation recorded before the fix against the
    // drifted id keeps matching the same nominal occurrence via the local-day
    // bridge. The occurrence's id is the regenerated instant.
    const occurrences = expandEventOccurrences(
      baseEvent({
        start: '2026-10-14T15:00:00.000Z',
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'WEEKLY' },
        exceptions: [
          { recurrenceId: '2026-11-04T15:00:00.000Z', cancelled: true },
        ],
      }),
      {
        from: new Date('2026-10-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    );
    const nov4 = occurrences.find(
      (o) => o.recurrenceId === '2026-11-04T16:00:00.000Z',
    );
    expect(nov4?.cancelled).toBe(true);
    // A rescheduled exception recorded against the pre-fix id still moves
    // that same nominal occurrence.
    const moved = expandEventOccurrences(
      baseEvent({
        start: '2026-10-14T15:00:00.000Z',
        end: '2026-10-14T16:00:00.000Z',
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'WEEKLY' },
        exceptions: [
          {
            recurrenceId: '2026-11-04T15:00:00.000Z',
            start: '2026-11-05T18:00:00.000Z',
            end: '2026-11-05T19:00:00.000Z',
          },
        ],
      }),
      {
        from: new Date('2026-10-01T00:00:00.000Z'),
        to: new Date('2026-12-01T00:00:00.000Z'),
      },
    ).find((o) => o.recurrenceId === '2026-11-04T16:00:00.000Z');
    expect(moved).toMatchObject({
      start: '2026-11-05T18:00:00.000Z',
      cancelled: false,
    });
  });

  it('resolves lookup ids recorded before the fix to the regenerated slot', () => {
    // A client holding the pre-fix drifted id (RSVP button, jam occurrence)
    // still finds its nominal occurrence: the local-day bridge in
    // findExpandedOccurrence resolves the one-hour-off id.
    const event = baseEvent({
      start: '2026-10-14T15:00:00.000Z',
      end: '2026-10-14T16:00:00.000Z',
      timeZone: 'America/Los_Angeles',
      recurrence: { freq: 'WEEKLY' },
    });
    const preFixId = '2026-11-04T15:00:00.000Z';
    const match = occurrenceForJamStart(event, {
      recurrenceId: preFixId,
      at: new Date('2026-11-04T16:30:00.000Z'),
    });
    expect(match?.recurrenceId).toBe('2026-11-04T16:00:00.000Z');
    expect(match?.start).toBe('2026-11-04T16:00:00.000Z');
  });

  it('expands occurrencesForIndex with corrected future instants', () => {
    const now = new Date('2026-11-06T00:00:00.000Z');
    const rows = occurrencesForIndex(laWeekly, now).filter(
      (row) => !row.cancelled && new Date(row.start) >= now,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(wallClockInZone(row.start, 'America/Los_Angeles')).toBe('08:00');
    }
  });

  describe('id bridge across the DST shift (midnight-window starts)', () => {
    // For series whose wall-clock start sits in the first or last hour of
    // the local day, the pre-fix drifted id and the regenerated id of the
    // same nominal occurrence land on different local days — the case the
    // local-day bridge must still resolve (fall-back misses wall starts in
    // [00:00, 01:00); spring-forward misses wall starts in [23:00, 24:00)).
    it('bridges a cancelled pre-fix id across local midnight at fall-back', () => {
      // Anchor = Wed 2026-10-14 00:30 America/Los_Angeles (07:30Z, UTC−7).
      // After fall-back the regenerated Nov 4 slot is 08:30Z (00:30 PST,
      // local day Nov 4) while the pre-fix drifted id is 07:30Z (23:30 PDT,
      // local day Nov 3) — different days.
      const occurrences = expandEventOccurrences(
        baseEvent({
          start: '2026-10-14T07:30:00.000Z',
          timeZone: 'America/Los_Angeles',
          recurrence: { freq: 'WEEKLY' },
          exceptions: [
            { recurrenceId: '2026-11-04T07:30:00.000Z', cancelled: true },
          ],
        }),
        {
          from: new Date('2026-10-01T00:00:00.000Z'),
          to: new Date('2026-12-01T00:00:00.000Z'),
        },
      );
      const nov4 = occurrences.find(
        (o) => o.recurrenceId === '2026-11-04T08:30:00.000Z',
      );
      expect(nov4?.cancelled).toBe(true);
      // Slots outside the midnight window keep their own ids: Nov 11 is
      // 08:30Z too, but only the bridged occurrence is cancelled.
      const nov11 = occurrences.find(
        (o) => o.recurrenceId === '2026-11-11T08:30:00.000Z',
      );
      expect(nov11?.cancelled).toBe(false);
    });

    it('bridges a pre-fix lookup id across local midnight at spring-forward', () => {
      // Anchor = Wed 2026-02-25 23:30 America/Los_Angeles (07:30Z, UTC−8).
      // After spring-forward the regenerated Mar 25 slot is 06:30Z (23:30
      // PDT, local day Mar 24) while the pre-fix drifted id is 07:30Z (00:30
      // PST, local day Mar 25) — different days. `at` sits after that
      // occurrence's end so the "first still-open occurrence" fallback in
      // occurrenceForJamStart cannot satisfy the lookup — only the bridge
      // can resolve the requested id to its nominal slot.
      const event = baseEvent({
        start: '2026-02-25T07:30:00.000Z',
        end: '2026-02-25T08:30:00.000Z',
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'WEEKLY' },
      });
      const match = occurrenceForJamStart(event, {
        recurrenceId: '2026-03-25T07:30:00.000Z',
        at: new Date('2026-03-25T12:00:00.000Z'),
      });
      expect(match?.recurrenceId).toBe('2026-03-25T06:30:00.000Z');
      expect(match?.start).toBe('2026-03-25T06:30:00.000Z');
    });

    it('keeps exact-id matching authoritative for slots the fix did not regenerate', () => {
      // A pre-transition slot's id is unchanged, so its exception matches by
      // exact id (no shift); the post-transition slot matches through the
      // bridge. Neither may spill onto the other slots.
      const occurrences = expandEventOccurrences(
        baseEvent({
          start: '2026-10-14T15:00:00.000Z',
          timeZone: 'America/Los_Angeles',
          recurrence: { freq: 'WEEKLY' },
          exceptions: [
            { recurrenceId: '2026-10-28T15:00:00.000Z', cancelled: true },
            { recurrenceId: '2026-11-04T15:00:00.000Z', cancelled: true },
          ],
        }),
        {
          from: new Date('2026-10-01T00:00:00.000Z'),
          to: new Date('2026-12-01T00:00:00.000Z'),
        },
      );
      expect(
        occurrences.find((o) => o.recurrenceId === '2026-10-28T15:00:00.000Z')
          ?.cancelled,
      ).toBe(true);
      expect(
        occurrences.find((o) => o.recurrenceId === '2026-11-04T16:00:00.000Z')
          ?.cancelled,
      ).toBe(true);
      expect(
        occurrences.find((o) => o.recurrenceId === '2026-11-11T16:00:00.000Z')
          ?.cancelled,
      ).toBe(false);
    });
  });

  describe('eventRecurrenceId', () => {
    // Zone-anchored series re-materialize their future instants (the DST
    // correction), so ids stored before the fix no longer match any expanded
    // slot by exact id. RSVP rows, notices and lookups recorded against the
    // drifted id must resolve to the regenerated slot.
    const laWeekly = {
      type: 'event' as const,
      start: '2026-10-14T15:00:00.000Z',
      end: '2026-10-14T16:00:00.000Z',
      wholeDay: false,
      timeZone: 'America/Los_Angeles',
      recurrence: { freq: 'WEEKLY' as const },
    } as Event;

    it('maps the pre-fix drifted id to the regenerated slot', () => {
      expect(eventRecurrenceId(laWeekly, '2026-11-04T15:00:00.000Z')).toBe(
        '2026-11-04T16:00:00.000Z',
      );
    });

    it('returns the exact id when the slot was not regenerated', () => {
      // Pre-transition slots keep their original instants.
      expect(eventRecurrenceId(laWeekly, '2026-10-21T15:00:00.000Z')).toBe(
        '2026-10-21T15:00:00.000Z',
      );
    });

    it('bridges the drifted id of a midnight-window slot', () => {
      // Fall-back with a 00:30 LA start: the regenerated slot (08:30Z, day
      // Nov 4) and the pre-fix drifted id (07:30Z, day Nov 3) land on
      // different local days.
      const midnightSeries = {
        type: 'event' as const,
        start: '2026-10-14T07:30:00.000Z',
        wholeDay: false,
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'WEEKLY' as const },
      } as Event;
      expect(
        eventRecurrenceId(midnightSeries, '2026-11-04T07:30:00.000Z'),
      ).toBe('2026-11-04T08:30:00.000Z');
    });

    it('does not cross slots for a DAILY series in the midnight window', () => {
      // Neighboring slots' wall-clock key classes overlap in the midnight
      // window: slot N keys {N, N-1} and slot N+1 keys {N+1, N} (PST
      // numbers). A drifted id for slot N shares keys with slot N+1's slot,
      // so first-match scanning resolves the wrong day — the bridge must
      // pick the candidate closest in time.
      const dailyMidnightSeries = {
        type: 'event' as const,
        start: '2026-10-14T07:30:00.000Z',
        wholeDay: false,
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'DAILY' as const },
      } as Event;
      // Slot Nov 4 drifted id (07:30Z) — must resolve to Nov 4's slot
      // (08:30Z), not Nov 5's (also 08:30Z but a day away).
      expect(
        eventRecurrenceId(dailyMidnightSeries, '2026-11-04T07:30:00.000Z'),
      ).toBe('2026-11-04T08:30:00.000Z');
      expect(
        eventRecurrenceId(dailyMidnightSeries, '2026-11-05T07:30:00.000Z'),
      ).toBe('2026-11-05T08:30:00.000Z');
    });

    it('bridges ids of a series whose until has passed', () => {
      // The lookup window only spans ±1 day around the queried id, so a
      // drifted id still resolves even when the expansion would otherwise be
      // clamped by `until` far outside that window.
      const endedSeries = {
        type: 'event' as const,
        start: '2026-10-14T15:00:00.000Z',
        wholeDay: false,
        timeZone: 'America/Los_Angeles',
        recurrence: {
          freq: 'WEEKLY' as const,
          until: '2026-11-05T00:00:00.000Z',
        },
      } as Event;
      expect(eventRecurrenceId(endedSeries, '2026-11-04T15:00:00.000Z')).toBe(
        '2026-11-04T16:00:00.000Z',
      );
    });

    it('falls back to the normalized id for unknown ids', () => {
      expect(eventRecurrenceId(laWeekly, '2025-01-01T00:00:00.000Z')).toBe(
        '2025-01-01T00:00:00.000Z',
      );
    });
  });

  describe('zoneMaxShiftMs', () => {
    it('is one hour for DST zones and 0 for constant-offset zones', () => {
      expect(zoneMaxShiftMs('America/Los_Angeles')).toBe(3_600_000);
      expect(zoneMaxShiftMs('UTC')).toBe(0);
      expect(zoneMaxShiftMs('Etc/GMT')).toBe(0);
    });

    it('memoizes per zone: the second call is served from the cache', () => {
      const zone = 'America/Los_Angeles';
      const first = zoneMaxShiftMs(zone);
      expect(first).toBe(3_600_000);
      // The first call populated the module-level cache; the second call must
      // read that same value back (no re-sampling), so the identity of the
      // cached number proves the memoization path was taken.
      expect(zoneMaxShiftMsCache.get(zone)).toBe(first);
      expect(zoneMaxShiftMs(zone)).toBe(first);
    });
  });

  describe('findBridgedOccurrence', () => {
    it('breaks overlapping candidates by the closest-in-time tie-break', () => {
      // In the midnight window after fall-back, the wall-clock key classes
      // of neighboring slots overlap: the drifted anchor id (07:30Z, local
      // day Nov 3) shares keys with both the Nov 3 slot (23h away) and the
      // Nov 4 slot it actually points at (1h away). A first-match scan
      // could pick either; closest-in-time must pick the true target.
      const candidates = [
        {
          recurrenceId: '2026-11-03T08:30:00.000Z',
          start: '2026-11-03T08:30:00.000Z',
          cancelled: false,
        },
        {
          recurrenceId: '2026-11-04T08:30:00.000Z',
          start: '2026-11-04T08:30:00.000Z',
          cancelled: false,
        },
      ];
      const match = findBridgedOccurrence(
        candidates,
        new Date('2026-11-04T07:30:00.000Z').getTime(),
        'America/Los_Angeles',
      );
      expect(match?.recurrenceId).toBe('2026-11-04T08:30:00.000Z');
    });

    it('returns undefined when no candidate shares a wall-clock key', () => {
      const candidates = [
        {
          recurrenceId: '2026-11-10T16:00:00.000Z',
          start: '2026-11-10T16:00:00.000Z',
          cancelled: false,
        },
      ];
      expect(
        findBridgedOccurrence(
          candidates,
          new Date('2026-11-04T07:30:00.000Z').getTime(),
          'America/Los_Angeles',
        ),
      ).toBeUndefined();
    });

    it('resolves deterministically (first in iteration order) when two candidates are equidistant', () => {
      // With a constant-offset zone (UTC) every key is a single local day, so
      // any instant on that day shares a key. The two candidates are exactly
      // 11h30m from the anchor on opposite sides (the symmetric case a real
      // 30-minute DST shift could produce). The strict `<` tie-break makes
      // the first candidate in iteration order win, regardless of which side
      // of the anchor it sits on — pinning that determinism.
      const candidates = [
        {
          recurrenceId: '2026-01-15T00:30:00.000Z',
          start: '2026-01-15T00:30:00.000Z',
          cancelled: false,
        },
        {
          recurrenceId: '2026-01-15T23:30:00.000Z',
          start: '2026-01-15T23:30:00.000Z',
          cancelled: false,
        },
      ];
      const match = findBridgedOccurrence(
        candidates,
        new Date('2026-01-15T12:00:00.000Z').getTime(),
        'UTC',
      );
      expect(match?.recurrenceId).toBe('2026-01-15T00:30:00.000Z');
      // Reversed iteration order flips the winner — the rule is iteration
      // order, not recency, which is why the doc pins it.
      const reversed = [...candidates].reverse();
      expect(
        findBridgedOccurrence(
          reversed,
          new Date('2026-01-15T12:00:00.000Z').getTime(),
          'UTC',
        )?.recurrenceId,
      ).toBe('2026-01-15T23:30:00.000Z');
    });
  });

  describe('exception bridge across the DST shift (midnight-window starts)', () => {
    it('cancels only the nominal slot for a DAILY midnight-window series', () => {
      // A pre-fix exception recorded against the drifted id of slot Nov 5
      // (07:30Z, local day Nov 4 under PDT). The regenerated slots are
      // 08:30Z (local day Nov 5 under PST); slot Nov 4 and Nov 6 share
      // overlapping key classes, so a first-key-hit scan would cancel them
      // too — closest-in-time must keep the cancellation on its own slot.
      const occurrences = expandEventOccurrences(
        baseEvent({
          start: '2026-10-14T07:30:00.000Z',
          timeZone: 'America/Los_Angeles',
          recurrence: { freq: 'DAILY' },
          exceptions: [
            { recurrenceId: '2026-11-05T07:30:00.000Z', cancelled: true },
          ],
        }),
        {
          from: new Date('2026-10-01T00:00:00.000Z'),
          to: new Date('2026-12-01T00:00:00.000Z'),
        },
      );
      const slot = (id: string) =>
        occurrences.find((o) => o.recurrenceId === id);
      expect(slot('2026-11-05T08:30:00.000Z')?.cancelled).toBe(true);
      expect(slot('2026-11-04T08:30:00.000Z')?.cancelled).toBe(false);
      expect(slot('2026-11-06T08:30:00.000Z')?.cancelled).toBe(false);
    });

    it('keeps the pre-transition slot cancelled by exact id, no bridge', () => {
      // The Oct 27 slot pre-dates the fall-back; its id is unchanged, so its
      // exception resolves by exact id even for a DAILY midnight-window
      // series (no closest-in-time needed).
      const occurrences = expandEventOccurrences(
        baseEvent({
          start: '2026-10-14T07:30:00.000Z',
          timeZone: 'America/Los_Angeles',
          recurrence: { freq: 'DAILY' },
          exceptions: [
            { recurrenceId: '2026-10-27T07:30:00.000Z', cancelled: true },
          ],
        }),
        {
          from: new Date('2026-10-01T00:00:00.000Z'),
          to: new Date('2026-12-01T00:00:00.000Z'),
        },
      );
      const slot = (id: string) =>
        occurrences.find((o) => o.recurrenceId === id);
      expect(slot('2026-10-27T07:30:00.000Z')?.cancelled).toBe(true);
      expect(slot('2026-10-26T07:30:00.000Z')?.cancelled).toBe(false);
      expect(slot('2026-10-28T07:30:00.000Z')?.cancelled).toBe(false);
    });
  });

  describe('effectiveEventTimes bridges pre-fix ids', () => {
    const laDaily = baseEvent({
      start: '2026-10-14T07:30:00.000Z',
      end: '2026-10-14T08:30:00.000Z',
      timeZone: 'America/Los_Angeles',
      recurrence: { freq: 'DAILY' },
    });

    it('returns the regenerated slot times for a drifted id', () => {
      // Pre-fix drifted id (07:30Z, local day Nov 4) for the Nov 5 slot that
      // regenerated to 08:30Z after fall-back — the surface must show the
      // regenerated slot, not the series start.
      expect(effectiveEventTimes(laDaily, '2026-11-05T07:30:00.000Z')).toEqual({
        start: '2026-11-05T08:30:00.000Z',
        end: '2026-11-05T09:30:00.000Z',
      });
    });

    it('returns the exact slot times for a post-fix id', () => {
      expect(effectiveEventTimes(laDaily, '2026-11-05T08:30:00.000Z')).toEqual({
        start: '2026-11-05T08:30:00.000Z',
        end: '2026-11-05T09:30:00.000Z',
      });
    });

    it('returns the series start for a cancelled (bridged) slot', () => {
      const cancelled = {
        ...laDaily,
        exceptions: [
          { recurrenceId: '2026-11-05T07:30:00.000Z', cancelled: true },
        ],
      };
      expect(
        effectiveEventTimes(cancelled, '2026-11-05T07:30:00.000Z'),
      ).toEqual({
        start: laDaily.start,
        end: laDaily.end,
      });
    });

    it('bridges a drifted id when the series is years long and the queried id is far from the start', () => {
      // The ±1-day lookup window is anchored on the queried id, not the
      // series start: a DAILY series that began in Oct 2024 still resolves a
      // pre-fix drifted id from Nov 2026, because the expansion only walks
      // the narrow window around that id rather than the whole series
      // history. If the window were anchored on the series start instead,
      // the Nov 2026 slot would fall outside it and the bridge would miss.
      const multiYearDaily = baseEvent({
        start: '2024-10-23T15:00:00.000Z',
        end: '2024-10-23T16:00:00.000Z',
        timeZone: 'America/Los_Angeles',
        recurrence: {
          freq: 'DAILY',
          until: '2027-12-31T00:00:00.000Z',
        },
      });
      // Drifted id 2026-11-04T15:00Z → local 07:00 Nov 4 (PST); regenerated
      // slot is 2026-11-04T16:00Z → local 08:00 (PST, after fall-back).
      expect(
        effectiveEventTimes(multiYearDaily, '2026-11-04T15:00:00.000Z'),
      ).toEqual({
        start: '2026-11-04T16:00:00.000Z',
        end: '2026-11-04T17:00:00.000Z',
      });
    });
  });
});
