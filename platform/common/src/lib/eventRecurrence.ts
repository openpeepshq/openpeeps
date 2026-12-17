import {
  addDays,
  addMonths,
  addWeeks,
  differenceInCalendarWeeks,
  getDay,
} from 'date-fns';
import { TZDate } from '@date-fns/tz';
import { isIanaTimeZone } from './timeZone';
import type {
  Event,
  EventOccurrenceException,
  EventRecurrence,
  RecurrenceWeekday,
} from '../types';

export type EventRecurrenceTranslate = (
  key: string,
  options?: {
    defaultValue?: string;
    [key: string]: string | number | undefined;
  },
) => string;

const WEEKDAY_ORDER: RecurrenceWeekday[] = [
  'MO',
  'TU',
  'WE',
  'TH',
  'FR',
  'SA',
  'SU',
];

export const OCCURRENCE_HORIZON_MS = 365 * 24 * 60 * 60 * 1000;

const INDEX_WEEKDAY: RecurrenceWeekday[] = [
  'SU',
  'MO',
  'TU',
  'WE',
  'TH',
  'FR',
  'SA',
];

export type ExpandedOccurrence = {
  recurrenceId: string;
  start: string;
  end?: string;
  cancelled: boolean;
};

export const normalizeRecurrenceId = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toISOString();
};

export const sameRecurrenceId = (a?: string, b?: string): boolean => {
  if (!a || !b) return false;
  return normalizeRecurrenceId(a) === normalizeRecurrenceId(b);
};

/**
 * Expansion window for exact-id and bridged-id lookups. Only the nominal
 * slot and its DST-shifted neighbors can match, so a ±1-day window around
 * the queried id covers every candidate without materializing a year of
 * slots per call (the callers run per RSVP row).
 *
 * Internal to the lookup/exception bridge above — an implementation detail,
 * not a public API surface (exported for tests only).
 * @internal exposed for tests
 */
export const OCCURRENCE_LOOKUP_WINDOW_MS = 24 * 3_600_000;

const occurrenceLookupWindow = (recurrenceId: string) => {
  const ms = new Date(recurrenceId).getTime();
  return {
    from: new Date(ms - OCCURRENCE_LOOKUP_WINDOW_MS),
    to: new Date(ms + OCCURRENCE_LOOKUP_WINDOW_MS),
  };
};

/**
 * Bridging slot lookup for a stored id. Matches occurrences through the
 * wall-clock key classes (see `wallClockKeysForInstant`) and picks the
 * candidate **closest in time** to the queried id: in the midnight window
 * the key classes of neighboring slots of a dense (DAILY) cadence overlap,
 * so a first-match scan could resolve one slot's id to the next day's slot.
 * The true target lies within the zone's DST shift of the id while any
 * impostor sits a full cadence step away, so closest-in-time is unambiguous
 * for every cadence the schema allows. (Should two candidates ever be
 * equidistant, the strict `<` comparison makes the first in iteration
 * order win — deterministic, if not semantically preferred.)
 *
 * Exported for tests (the lookup and exception bridges share this rule).
 */
export const findBridgedOccurrence = (
  occurrences: ExpandedOccurrence[],
  anchorMs: number,
  timeZone: string,
): ExpandedOccurrence | undefined => {
  const anchorKeys = new Set(
    wallClockKeysForInstant(new Date(anchorMs), timeZone),
  );
  let best: ExpandedOccurrence | undefined;
  let bestDelta = Number.POSITIVE_INFINITY;
  for (const occurrence of occurrences) {
    const ms = new Date(occurrence.recurrenceId).getTime();
    if (!Number.isFinite(ms)) continue;
    const keys = wallClockKeysForInstant(new Date(ms), timeZone);
    if (!keys.some((key) => anchorKeys.has(key))) continue;
    const delta = Math.abs(ms - anchorMs);
    if (delta < bestDelta) {
      best = occurrence;
      bestDelta = delta;
    }
  }
  return best;
};

/**
 * Resolve a stored recurrence id to the id the same nominal occurrence is
 * keyed under after this wall-clock fix. Zone-anchored series re-materialize
 * their future instants, so pre-fix (drifted) ids no longer match any slot
 * by exact id — this reads them through the wall-clock bridge that keys ±
 * the zone's DST shift, so stored RSVP rows, notices and lookups keep
 * resolving.
 *
 * Return value, in order of preference:
 *   - exact match → the regenerated slot's id (the id expansion now uses);
 *   - bridged match → the regenerated slot's id resolved through the
 *     wall-clock bridge (same id class as the exact match, reached by a
 *     drifted input id);
 *   - no match → the normalized input id (no expansion slot to bridge to,
 *     e.g. the series no longer covers that instant).
 *
 * @see the module-level design note above `zoneDate` for the full bridge
 *   rationale (why the wall-clock fix re-materializes future instants and
 *   how drifted ids are bridged back to the regenerated slot).
 */
export const eventRecurrenceId = (
  event: Event | undefined,
  recurrenceId?: string,
): string | undefined => {
  if (!recurrenceId) return undefined;
  const normalized = normalizeRecurrenceId(recurrenceId);
  if (
    !event ||
    !event.recurrence ||
    event.wholeDay ||
    !isIanaTimeZone(event.timeZone)
  ) {
    return normalized;
  }
  const expanded = expandEventOccurrences(
    event,
    occurrenceLookupWindow(normalized),
  );
  const exact = expanded.find((occurrence) =>
    sameRecurrenceId(occurrence.recurrenceId, normalized),
  );
  if (exact) return exact.recurrenceId;
  return (
    findBridgedOccurrence(
      expanded,
      new Date(normalized).getTime(),
      event.timeZone,
    )?.recurrenceId ?? normalized
  );
};

export const isRecurringEvent = (event: Event): boolean => !!event.recurrence;

export const eventDurationMs = (event: Event): number | undefined => {
  if (!event.end) return undefined;
  const ms = new Date(event.end).getTime() - new Date(event.start).getTime();
  return Number.isFinite(ms) && ms >= 0 ? ms : undefined;
};

const toIso = (date: Date): string => date.toISOString();

const applyDuration = (
  start: Date,
  durationMs: number | undefined,
): string | undefined => {
  if (durationMs == null) return undefined;
  return toIso(new Date(start.getTime() + durationMs));
};

const exceptionById = (event: Event): Map<string, EventOccurrenceException> => {
  const map = new Map<string, EventOccurrenceException>();
  for (const exception of event.exceptions ?? []) {
    map.set(normalizeRecurrenceId(exception.recurrenceId), exception);
  }
  return map;
};

/** `YYYY-MM-DD` of an instant's wall clock in `timeZone` (via TZDate). */
const localDayInZone = (instant: Date, timeZone: string): string => {
  const zoned = new TZDate(instant, timeZone);
  const month = String(zoned.getMonth() + 1).padStart(2, '0');
  const day = String(zoned.getDate()).padStart(2, '0');
  return `${zoned.getFullYear()}-${month}-${day}`;
};

/**
 * The zone's DST delta (in ms) at an instant: wall-clock minutes minus UTC
 * minutes, normalized to the ±1h class of shifts (±0, ±60 or more). 0 when
 * the zone keeps a constant offset.
 */
const zoneDstDeltaMs = (instant: Date, timeZone: string): number => {
  const zoned = new TZDate(instant, timeZone);
  const wallMinutes = zoned.getHours() * 60 + zoned.getMinutes();
  const utcMinutes = Math.floor(instant.getTime() / 60_000) % 1440;
  let delta = (wallMinutes - utcMinutes) * 60_000;
  if (delta > 12 * 3_600_000) delta -= 24 * 3_600_000;
  if (delta < -12 * 3_600_000) delta += 24 * 3_600_000;
  return delta;
};

/**
 * The largest single DST shift the zone applies (its max-observed UTC offset
 * minus its min), in ms: 0 for constant-offset zones. A pre-fix id and the
 * regenerated id of the same nominal occurrence always differ by the shift
 * of one transition — never by more — so the bridge never needs to reach
 * further than this (impostor slots sit a full cadence step away).
 *
 * The result is a constant for a given zone, so it is memoized in a
 * module-level cache — callers (the bridge, `exceptionIndexes`,
 * `eventRecurrenceId`) invoke it once per row per expansion.
 * Exported for tests; the bridge above uses it as its proximity bound.
 */
/** @internal memoization backing the `zoneMaxShiftMs` export above */
export const zoneMaxShiftMsCache = new Map<string, number>();
export const zoneMaxShiftMs = (timeZone: string): number => {
  const cached = zoneMaxShiftMsCache.get(timeZone);
  if (cached !== undefined) return cached;
  let max = Number.NEGATIVE_INFINITY;
  let min = Number.POSITIVE_INFINITY;
  // One full cycle of offsets covers every transition the zone performs —
  // a practical approximation, not a formal guarantee: the weekly samples
  // all fall on one weekday, so they capture both sides of every transition
  // as long as no transition lands on that weekday itself. Real-world IANA
  // zones switch on a fixed weekday (Sundays in the Americas and Europe),
  // so this holds for every zone in practice.
  for (let day = 0; day <= 365; day += 7) {
    const delta = zoneDstDeltaMs(
      new Date(Date.UTC(2026, 0, 1) + day * 24 * 3_600_000),
      timeZone,
    );
    if (delta > max) max = delta;
    if (delta < min) min = delta;
  }
  const shift = Math.max(0, max - min);
  zoneMaxShiftMsCache.set(timeZone, shift);
  return shift;
};

/**
 * Local-day bridge keys for a stored id. A zone-anchored series' pre-fix
 * (drifted) id and the regenerated id of the same nominal occurrence can
 * differ by the zone's DST shift — which lands them on different local days
 * whenever the wall-clock start sits in the first or last hours of the local
 * day (e.g. a 23:30/00:30 start across a fall-back). Keying only the raw
 * local day misses that case, so every key indexes the day of the id and the
 * day of the id shifted by ± the zone's DST delta.
 *
 * Why three keys: the pre-fix and regenerated ids can land on adjacent local
 * days only in that first/last-hour edge case, so the unshifted key (the id's
 * own local day) is not enough on its own — a drifted id's day can be the
 * regenerated id's day ± one. The +delta and −delta keys cover both
 * orientations of that adjacency, so whichever side of the transition the
 * id sits on, its local day is present and the bridge match still finds the
 * nominal occurrence.
 *
 * Cost: a constant number of cheap `TZDate`/`localDayInZone` constructions
 * per call. It is intentionally not memoized at module scope — the cache
 * key would be `(instantMs, timeZone)` pairs across every event and row in
 * a process, an unbounded set. The dominant per-zone cost is instead
 * memoized in `zoneMaxShiftMs` above, and each call here iterates only the
 * bounded ±1-day candidate window (a handful of slots, not a year of
 * occurrences), so the per-expansion total stays small.
 */
const wallClockKeysForInstant = (instant: Date, timeZone: string): string[] => {
  const keys = new Set<string>([localDayInZone(instant, timeZone)]);
  const delta = zoneDstDeltaMs(instant, timeZone);
  if (delta !== 0) {
    keys.add(localDayInZone(new Date(instant.getTime() + delta), timeZone));
    keys.add(localDayInZone(new Date(instant.getTime() - delta), timeZone));
  }
  return [...keys];
};

/**
 * Exception lookup for an expansion. The primary index is the normalized
 * recurrence id. The wall-clock index only exists for zone-anchored series
 * (valid IANA zone, not whole-day): those series' occurrence ids are the
 * stored instants, which this wall-clock fix re-materializes across DST
 * transitions — an exception recorded before the fix against the drifted id
 * (one hour off, same nominal occurrence) must keep matching that
 * occurrence.
 *
 * The wall-clock index keys each exception under the local-day keys of its
 * id **and** of that id shifted by ± the zone's DST delta (see
 * `wallClockKeysForInstant`): for series whose wall-clock start sits inside
 * the first or last hour of the local day, the pre-fix drifted id and the
 * regenerated id land on neighboring local days, so keying the raw local
 * day alone misses the bridge exactly there. Ids recorded against
 * non-regenerated (e.g. zone-less) slots carry no shift, so an entry under
 * the unshifted local day is kept and `decorateOccurrence` prefers exact-id
 * matches before any shifted lookup. Several exceptions can share a slot's
 * keys when a dense (DAILY) series sits in the midnight window (neighboring
 * slots' key classes overlap), so a key maps to a *list* of candidates and
 * `decorateOccurrence` resolves the tie by the exception closest in time to
 * the slot — the same closest-in-time rule as the lookup bridge — so one
 * cancellation does not spill onto adjacent occurrences.
 */
const exceptionIndexes = (
  event: Event,
): {
  byId: Map<string, EventOccurrenceException>;
  zone?: {
    timeZone: string;
    /** Max single DST shift of the zone — the bridge's proximity bound. */
    maxShiftMs: number;
    byWallClockKey: Map<string, EventOccurrenceException[]>;
  };
} => {
  const byId = exceptionById(event);
  if (event.wholeDay || !isIanaTimeZone(event.timeZone)) return { byId };
  const timeZone = event.timeZone;
  const byWallClockKey = new Map<string, EventOccurrenceException[]>();
  for (const exception of event.exceptions ?? []) {
    const instant = new Date(exception.recurrenceId);
    if (Number.isNaN(instant.getTime())) continue;
    for (const key of wallClockKeysForInstant(instant, timeZone)) {
      const list = byWallClockKey.get(key);
      if (list) list.push(exception);
      else byWallClockKey.set(key, [exception]);
    }
  }
  return {
    byId,
    zone: { timeZone, maxShiftMs: zoneMaxShiftMs(timeZone), byWallClockKey },
  };
};

export const weekdayFromDate = (date: Date): RecurrenceWeekday =>
  INDEX_WEEKDAY[getDay(date)];

export const parseOccurrenceQuery = (
  value?: string | null,
): string | undefined => {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
};

/**
 * `date-fns` `addDays`/`addWeeks`/`addMonths` operate on `Date` and return
 * `Date`; when the input is a `TZDate` (the zone-aware cursor) they
 * preserve the time zone and return a `TZDate` — this is the core of the
 * zone-aware stepping. Plain `Date`s (the UTC fallback path) stay plain.
 *
 * This preservation is a guarantee of `@date-fns/tz` (direct dependency,
 * pinned in `package.json` at `^1.5.0`), not an implementation detail we
 * could break.
 */
const nextByFreq = (
  date: Date,
  freq: NonNullable<Event['recurrence']>['freq'],
  interval: number,
): Date => {
  if (freq === 'DAILY') return addDays(date, interval);
  if (freq === 'WEEKLY') return addWeeks(date, interval);
  return addMonths(date, interval);
};

/**
 * The recurrence cadence is a wall-clock cadence in `event.timeZone`: the
 * series keeps its local start time (e.g. Wed 08:00 America/Los_Angeles)
 * across DST transitions. Expansion therefore steps zone-aware `TZDate`s —
 * `addDays`/`addWeeks`/`addMonths` keep the wall clock (and the local
 * weekday/day-of-month) while the materialized UTC instant shifts with the
 * zone's offset — so every surface reading the same stored instant (event
 * page, events/agenda, ICS, RSVP labels) agrees at any date.
 *
 * Events without a valid `timeZone` expand on plain UTC `Date`s exactly as
 * before (byte-identical fallback); whole-day series are deliberately
 * excluded from zone anchoring: their stored instants stay midnight-UTC day
 * stamps, because the whole-day surfaces (calendar grid, agenda windows, ICS
 * DATE values) bucket by the ymd of the stored instant
 * (`ymdToLocal` in
 * `platform/react/src/components/post/feed/events/eventCalendar.ts`, and
 * `utcDateFromYmd` in `eventIcs.ts` alongside this module) —
 * wall-clock-anchored local midnights would shift the visible day for
 * communities east of UTC. Midnight-UTC day stepping has no DST drift to
 * begin with — the calendar day it encodes is DST-invariant.
 */
const zoneDate = (event: Event, instant: Date): Date => {
  // Whole-day slots keep midnight-UTC day stamps: their surfaces bucket by
  // the ymd of the stored instant, so zone-anchoring would shift the visible
  // day (see the module note above).
  if (event.wholeDay || !isIanaTimeZone(event.timeZone)) return instant;
  return new TZDate(instant, event.timeZone);
};

const generateRawStarts = (event: Event, untilBound: Date): Date[] => {
  const recurrence = event.recurrence;
  const dtstart = new Date(event.start);
  if (!recurrence) {
    return [dtstart];
  }

  const interval = recurrence.interval ?? 1;
  const until = recurrence.until ? new Date(recurrence.until) : undefined;
  const hardStop = until && until < untilBound ? until : untilBound;
  const starts: Date[] = [];

  const pushIfValid = (date: Date) => {
    if (date.getTime() < dtstart.getTime()) return;
    if (date.getTime() > hardStop.getTime()) return;
    starts.push(date);
  };

  // The cursor steps the event zone's wall clock (see zoneDate); bounds and
  // emitted starts stay real UTC instants.
  const zoneDtstart = zoneDate(event, dtstart);
  const zoneHardStop = zoneDate(event, hardStop);

  const pushZoneIfValid = (zoneDate: Date) => {
    pushIfValid(new Date(zoneDate.getTime()));
  };

  if (recurrence.freq === 'WEEKLY' && (recurrence.byDay?.length ?? 0) > 0) {
    const byDays = new Set(recurrence.byDay);
    let cursor = zoneDtstart;
    while (cursor.getTime() <= zoneHardStop.getTime()) {
      if (
        byDays.has(weekdayFromDate(cursor)) &&
        differenceInCalendarWeeks(cursor, zoneDtstart) % interval === 0
      ) {
        pushZoneIfValid(cursor);
      }
      if (recurrence.count && starts.length >= recurrence.count) break;
      cursor = addDays(cursor, 1);
    }
  } else {
    let cursor = zoneDtstart;
    while (cursor.getTime() <= zoneHardStop.getTime()) {
      pushZoneIfValid(cursor);
      if (recurrence.count && starts.length >= recurrence.count) break;
      cursor = nextByFreq(cursor, recurrence.freq, interval);
    }
  }

  const unique = [
    ...new Map(starts.map((date) => [date.getTime(), date])).values(),
  ].sort((a, b) => a.getTime() - b.getTime());

  return recurrence.count ? unique.slice(0, recurrence.count) : unique;
};

/**
 * Resolve a zone-anchored slot's pre-fix exceptions: candidates whose
 * wall-clock key classes overlap the slot's, within the zone's max single
 * DST shift, picked **closest in time** to the slot (the same tie-break as
 * `findBridgedOccurrence`). In the midnight window a dense (DAILY)
 * series' neighboring slots share key classes, so a first-key-hit scan
 * would let one cancellation spill onto adjacent slots; the proximity
 * bound rejects those impostors (they sit a full cadence step, not a
 * single transition, away) and the tie-break resolves any remaining
 * overlap.
 */
const exceptionForOccurrence = (
  originalStart: Date,
  zone: NonNullable<ReturnType<typeof exceptionIndexes>['zone']>,
): EventOccurrenceException | undefined => {
  const slotMs = originalStart.getTime();
  const maxShift = zone.maxShiftMs;
  let best: EventOccurrenceException | undefined;
  let bestDelta = Number.POSITIVE_INFINITY;
  for (const key of wallClockKeysForInstant(originalStart, zone.timeZone)) {
    for (const exception of zone.byWallClockKey.get(key) ?? []) {
      const ms = new Date(exception.recurrenceId).getTime();
      if (!Number.isFinite(ms)) continue;
      const delta = Math.abs(ms - slotMs);
      if (delta > maxShift || delta >= bestDelta) continue;
      best = exception;
      bestDelta = delta;
    }
  }
  return best;
};

const decorateOccurrence = (
  originalStart: Date,
  event: Event,
  exceptions: ReturnType<typeof exceptionIndexes>,
  durationMs: number | undefined,
): ExpandedOccurrence => {
  const recurrenceId = toIso(originalStart);
  let exception = exceptions.byId.get(recurrenceId);
  if (!exception && exceptions.zone) {
    // Zone-anchored series: fall back to the exception recorded against the
    // same nominal occurrence's pre-fix drifted id (± the zone's DST shift,
    // which may land on a neighboring local day), closest-in-time when
    // neighboring slots' keys overlap.
    exception = exceptionForOccurrence(originalStart, exceptions.zone);
  }
  if (exception?.cancelled) {
    return {
      recurrenceId,
      start: exception.start ?? recurrenceId,
      end: exception.end ?? applyDuration(originalStart, durationMs),
      cancelled: true,
    };
  }
  if (exception?.start) {
    const start = new Date(exception.start);
    return {
      recurrenceId,
      start: toIso(start),
      end: exception.end ?? applyDuration(start, durationMs),
      cancelled: false,
    };
  }
  return {
    recurrenceId,
    start: recurrenceId,
    end: applyDuration(originalStart, durationMs),
    cancelled: false,
  };
};

export const expandEventOccurrences = (
  event: Event,
  window: { from: Date; to: Date },
): ExpandedOccurrence[] => {
  const durationMs = eventDurationMs(event);
  const exceptions = exceptionIndexes(event);
  const rawStarts = generateRawStarts(event, window.to);
  return rawStarts
    .map((start) => decorateOccurrence(start, event, exceptions, durationMs))
    .filter((occurrence) => {
      const start = new Date(occurrence.start);
      const end = occurrence.end ? new Date(occurrence.end) : start;
      return end >= window.from && start <= window.to;
    });
};

export const occurrencesForIndex = (
  event: Event,
  now = new Date(),
): ExpandedOccurrence[] => {
  if (!event.recurrence) {
    return [
      {
        recurrenceId: normalizeRecurrenceId(event.start),
        start: normalizeRecurrenceId(event.start),
        end: event.end ? normalizeRecurrenceId(event.end) : undefined,
        cancelled: false,
      },
    ];
  }
  return expandEventOccurrences(event, {
    from: new Date(now.getTime() - OCCURRENCE_HORIZON_MS),
    to: new Date(now.getTime() + OCCURRENCE_HORIZON_MS),
  });
};

/** Matches the agenda: a missing end is one hour after start, not open forever. */
const IMPLIED_EVENT_DURATION_MS = 60 * 60 * 1000;

export const occurrenceHasEnded = (
  start: string,
  end?: string,
  now = new Date(),
): boolean => {
  const startMs = new Date(start).getTime();
  if (!Number.isFinite(startMs)) return false;
  const explicitEnd = end ? new Date(end).getTime() : Number.NaN;
  const endMs = Number.isFinite(explicitEnd)
    ? explicitEnd
    : startMs + IMPLIED_EVENT_DURATION_MS;
  return endMs < now.getTime();
};

/** Occurrences that have not ended, including one that is already underway. */
export const listRsvpOccurrences = (
  event: Event,
  now = new Date(),
): ExpandedOccurrence[] =>
  expandEventOccurrences(event, {
    from: new Date(now.getTime() - OCCURRENCE_HORIZON_MS),
    to: new Date(now.getTime() + OCCURRENCE_HORIZON_MS),
  }).filter(
    (occurrence) =>
      !occurrence.cancelled &&
      !occurrenceHasEnded(occurrence.start, occurrence.end, now),
  );

const findExpandedOccurrence = (
  event: Event,
  recurrenceId: string,
): ExpandedOccurrence | undefined => {
  const anchor = new Date(recurrenceId).getTime();
  if (!Number.isFinite(anchor)) return undefined;
  const occurrences = expandEventOccurrences(
    event,
    occurrenceLookupWindow(recurrenceId),
  );
  const exact = occurrences.find((occurrence) =>
    sameRecurrenceId(occurrence.recurrenceId, recurrenceId),
  );
  if (exact) return exact;
  // Zone-anchored series: an id recorded before this wall-clock fix (or
  // before the series' ids were regenerated) points at the same nominal
  // occurrence ± the zone's DST shift — which can land on a neighboring
  // local day when the wall-clock start sits in the first or last hours of
  // the local day, so the lookup uses the same wall-clock key classes the
  // exception bridge indexes, resolving ties by closest instant.
  if (!event.recurrence || event.wholeDay || !isIanaTimeZone(event.timeZone)) {
    return undefined;
  }
  return findBridgedOccurrence(occurrences, anchor, event.timeZone);
};

const occurrenceClosed = (
  event: Event,
  recurrenceId: string,
  now: Date,
): boolean => {
  if (!event.recurrence) {
    return occurrenceHasEnded(event.start, event.end, now);
  }
  const match = findExpandedOccurrence(event, recurrenceId);
  if (!match || match.cancelled) return true;
  return occurrenceHasEnded(match.start, match.end, now);
};

export type EventRsvpOpenOptions = {
  recurrenceId?: string;
  lockToOccurrence?: boolean;
  now?: Date;
};

/** False once the event, or the locked occurrence, is over. */
export const eventRsvpOpen = (
  event: Event,
  options?: EventRsvpOpenOptions,
): boolean => {
  const now = options?.now ?? new Date();
  if (options?.lockToOccurrence && options.recurrenceId) {
    return !occurrenceClosed(event, options.recurrenceId, now);
  }
  if (!event.recurrence) {
    return !occurrenceHasEnded(event.start, event.end, now);
  }
  return expandEventOccurrences(event, {
    from: new Date(now.getTime() - OCCURRENCE_HORIZON_MS),
    to: new Date(now.getTime() + OCCURRENCE_HORIZON_MS),
  }).some(
    (occurrence) =>
      !occurrence.cancelled &&
      !occurrenceHasEnded(occurrence.start, occurrence.end, now),
  );
};

export type RsvpTimeTarget = {
  occurrenceIds?: string[];
  recurrenceId?: string;
};

/**
 * True when every targeted time is already over. A series RSVP with no ids
 * is past only when the series has nothing left open.
 */
export const rsvpTargetsPastEvent = (
  event: Event,
  target?: RsvpTimeTarget,
  now = new Date(),
): boolean => {
  const ids = target?.occurrenceIds?.length
    ? target.occurrenceIds
    : target?.recurrenceId
      ? [target.recurrenceId]
      : undefined;
  if (!ids) return !eventRsvpOpen(event, { now });
  return ids.every(
    (id) =>
      !eventRsvpOpen(event, {
        recurrenceId: id,
        lockToOccurrence: true,
        now,
      }),
  );
};

export const defaultRsvpRecurrenceId = (
  event: Event,
  queryId?: string,
  now = new Date(),
): string | undefined => {
  if (queryId) return normalizeRecurrenceId(queryId);
  return listRsvpOccurrences(event, now)[0]?.recurrenceId;
};

/**
 * Occurrence a jam-start notification should show. The id the jam was opened
 * with wins; otherwise the occurrence still open at `at`. A series must not
 * fall back to its first date.
 */
export const occurrenceForJamStart = (
  event: Event,
  options?: { recurrenceId?: string; at?: Date },
): ExpandedOccurrence | undefined => {
  if (!event.recurrence) return undefined;
  const at = options?.at ?? new Date();
  const requested = options?.recurrenceId?.trim();
  if (requested) {
    const match = findExpandedOccurrence(event, requested);
    if (match && !match.cancelled) return match;
  }
  return listRsvpOccurrences(event, at)[0];
};

export const previewUpcomingOccurrences = (
  event: Event,
  count = 3,
  now = new Date(),
): ExpandedOccurrence[] => listRsvpOccurrences(event, now).slice(0, count);

export const effectiveEventTimes = (
  event: Event,
  recurrenceId?: string,
): { start: string; end?: string } => {
  if (!recurrenceId) {
    return { start: event.start, end: event.end };
  }
  // An id recorded before the wall-clock fix (or before the series' ids were
  // regenerated) points at the same nominal occurrence ± the zone's DST
  // shift — resolve it through the same bridge the RSVP paths use, so the
  // event page/agenda/ICS surfaces show the regenerated slot's times
  // instead of falling back to the series start.
  const resolved = eventRecurrenceId(event, recurrenceId) ?? recurrenceId;
  const window = {
    from: new Date(new Date(resolved).getTime() - OCCURRENCE_HORIZON_MS),
    to: new Date(new Date(resolved).getTime() + OCCURRENCE_HORIZON_MS),
  };
  const match = expandEventOccurrences(event, window).find((occurrence) =>
    sameRecurrenceId(occurrence.recurrenceId, resolved),
  );
  if (!match || match.cancelled) {
    return { start: event.start, end: event.end };
  }
  return { start: match.start, end: match.end };
};

export const upsertEventException = (
  event: Event,
  exception: EventOccurrenceException,
): Event => {
  const recurrenceId = normalizeRecurrenceId(exception.recurrenceId);
  const rest = (event.exceptions ?? []).filter(
    (existing) => !sameRecurrenceId(existing.recurrenceId, recurrenceId),
  );
  return {
    ...event,
    exceptions: [...rest, { ...exception, recurrenceId }],
  };
};

const sortWeekdays = (days: RecurrenceWeekday[]): RecurrenceWeekday[] =>
  [...days].sort((a, b) => WEEKDAY_ORDER.indexOf(a) - WEEKDAY_ORDER.indexOf(b));

const formatUntilDate = (until: string): string =>
  new Date(until).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

const formatWeekdayLabels = (
  days: RecurrenceWeekday[],
  t: EventRecurrenceTranslate,
): string =>
  sortWeekdays(days)
    .map((day) => t(`events.form.repeat.day.${day}`, { defaultValue: day }))
    .join(', ');

const formatRecurrencePattern = (
  recurrence: EventRecurrence,
  t: EventRecurrenceTranslate,
  start?: string,
): string => {
  const interval = recurrence.interval ?? 1;

  if (recurrence.freq === 'DAILY') {
    return interval === 1
      ? t('events.form.repeat.daily', { defaultValue: 'Daily' })
      : t('events.repeat.everyNDays', {
          defaultValue: 'Every {{count}} days',
          count: interval,
        });
  }

  if (recurrence.freq === 'MONTHLY') {
    return interval === 1
      ? t('events.form.repeat.monthly', { defaultValue: 'Monthly' })
      : t('events.repeat.everyNMonths', {
          defaultValue: 'Every {{count}} months',
          count: interval,
        });
  }

  const days =
    recurrence.byDay?.length && recurrence.byDay.length > 0
      ? recurrence.byDay
      : start
        ? [weekdayFromDate(new Date(start))]
        : [];
  const dayLabels = formatWeekdayLabels(days, t);

  if (dayLabels) {
    return interval === 1
      ? t('events.repeat.weeklyOn', {
          defaultValue: 'Weekly on {{days}}',
          days: dayLabels,
        })
      : t('events.repeat.everyNWeeksOn', {
          defaultValue: 'Every {{count}} weeks on {{days}}',
          count: interval,
          days: dayLabels,
        });
  }

  return interval === 1
    ? t('events.form.repeat.weekly', { defaultValue: 'Weekly' })
    : t('events.repeat.everyNWeeks', {
        defaultValue: 'Every {{count}} weeks',
        count: interval,
      });
};

export const formatEventRecurrence = (
  recurrence: EventRecurrence | undefined,
  t: EventRecurrenceTranslate,
  start?: string,
): string => {
  if (!recurrence) return '';

  const pattern = formatRecurrencePattern(recurrence, t, start);

  if (recurrence.until) {
    return `${pattern} ${t('events.repeat.until', {
      defaultValue: 'until {{date}}',
      date: formatUntilDate(recurrence.until),
    })}`;
  }

  if (recurrence.count) {
    return `${pattern}, ${t('events.repeat.times', {
      defaultValue: '{{count}} times',
      count: recurrence.count,
    })}`;
  }

  return pattern;
};
