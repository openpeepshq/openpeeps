import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@openpeepshq/core/notifications', () => ({
  maybeCreateNotification: vi.fn(async () => undefined),
}));
vi.mock('@openpeepshq/core/profiles', () => ({
  listProfilesWithCapabilities: vi.fn(async () => [{ id: 'mod-1' }]),
}));
vi.mock('@openpeepshq/core/reports', () => ({
  findReport: vi.fn(async (id: string) => ({
    id,
    resolution: undefined,
    category: 'spam',
    reportedPosts: [],
    reportedProfile: { handle: 'spammer' },
    reporterProfile: { handle: 'reporter-one' },
    comment: 'spam account',
  })),
}));

import {
  reportTransition,
  reportUpdatedHandlerFor,
  withReportContext,
} from './reportContext';
import { maybeCreateNotification } from '@openpeepshq/core/notifications';
import { listProfilesWithCapabilities } from '@openpeepshq/core/profiles';
import { findReport } from '@openpeepshq/core/reports';

const report = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'report-1',
    resolution: undefined,
    category: 'spam',
    reportedPosts: [],
    reportedProfile: { handle: 'spammer' },
    reporterProfile: { handle: 'reporter-one' },
    comment: 'spam account',
    ...overrides,
  }) as never;

const resolveHandler = reportUpdatedHandlerFor('resolved');
const reopenHandler = reportUpdatedHandlerFor('reopened');

describe('reportTransition', () => {
  it('reads undefined -> defined as a resolve', () => {
    expect(reportTransition(undefined, 'ignore')).toBe('resolved');
  });

  it('reads defined -> undefined as a reopen', () => {
    expect(reportTransition('ignore', undefined)).toBe('reopened');
  });

  it('reads open -> open and resolved -> resolved as no-ops', () => {
    expect(reportTransition(undefined, undefined)).toBe('none');
    expect(reportTransition('ignore', 'ban')).toBe('none');
  });
});

describe('withReportContext', () => {
  it('enriches the stored ids with live report context', async () => {
    const expanded = (await withReportContext({
      data: { reportId: 'report-1', resolution: 'ban' },
    } as never)) as { data: Record<string, unknown> };
    expect(expanded.data).toMatchObject({
      reportId: 'report-1',
      reportedHandle: 'spammer',
      reporterHandle: 'reporter-one',
      comment: 'spam account',
      // the live row carries the category and report type so the renderers
      // can show the spec's "reason" line and the [post|profile] qualifier
      // (#146 round-6 review)
      category: 'spam',
      isProfileReport: true,
      // the stored resolution wins over the live row: the row may already
      // have been reopened again by the time the notification renders
      resolution: 'ban',
    });
  });

  it('derives the report type from the reported posts', async () => {
    vi.mocked(findReport).mockImplementation(
      async () =>
        ({
          id: 'report-1',
          category: 'violation',
          reportedPosts: [{ id: 'post-1' }],
        }) as never,
    );
    const expanded = (await withReportContext({
      data: { reportId: 'report-1' },
    } as never)) as { data: Record<string, unknown> };
    expect(expanded.data.isProfileReport).toBe(false);
    expect(expanded.data.category).toBe('violation');
  });

  it('truncates a long report comment to the shared excerpt length', async () => {
    // The report comment allows 1000 chars (reportDataSchema); push bodies
    // and email paragraphs interpolate `data.comment` verbatim, so the
    // expander is the single trim point (#146 review: "comment excerpt").
    vi.mocked(findReport).mockImplementation(
      async () =>
        ({
          id: 'report-1',
          reportedPosts: [],
          comment: 'c'.repeat(1000),
        }) as never,
    );
    const expanded = (await withReportContext({
      data: { reportId: 'report-1' },
    } as never)) as { data: Record<string, unknown> };
    expect(expanded.data.comment).toBe(`${'c'.repeat(160)}...`);
  });

  it('falls back to the live report resolution when none is stored', async () => {
    // Re-pin the mock: a per-case `mockImplementation` above would otherwise
    // leak in (no `mockReset` between cases) with a shape missing the fields
    // `withReportContext` reads (#146 round-7 review).
    vi.mocked(findReport).mockImplementation(async () => report() as never);
    const expanded = (await withReportContext({
      data: { reportId: 'report-1' },
    } as never)) as { data: Record<string, unknown> };
    expect(expanded.data.resolution).toBeUndefined();
  });

  it('leaves foreign notification data alone', async () => {
    const expanded = (await withReportContext({
      data: { actionTaken: true },
    } as never)) as { data: Record<string, unknown> };
    expect(expanded.data.reportId).toBeUndefined();
    expect(expanded.data.reportedHandle).toBeUndefined();
  });
});

describe('reportUpdatedHandlerFor', () => {
  beforeEach(() => {
    vi.mocked(maybeCreateNotification).mockReset().mockResolvedValue(undefined);
    vi.mocked(listProfilesWithCapabilities).mockReset();
    vi.mocked(listProfilesWithCapabilities).mockResolvedValue([
      { id: 'mod-1' },
      { id: 'mod-2' },
    ] as never);
  });

  it('notifies capability holders other than the acting moderator on a resolve', async () => {
    await resolveHandler(report({ resolution: 'remove' }), undefined, {
      id: 'mod-1',
    });

    expect(maybeCreateNotification).toHaveBeenCalledTimes(1);
    const [recipient, payload] = vi.mocked(maybeCreateNotification).mock
      .calls[0] as unknown as [{ id: string }, Record<string, unknown>];
    expect(recipient.id).toBe('mod-2');
    expect(payload.type).toBe('reportClosed');
    expect(payload.fromProfileId).toBe('mod-1');
    expect(payload.data).toEqual({
      reportId: 'report-1',
      resolution: 'remove',
    });
  });

  it('notifies on a reopen without a resolution field', async () => {
    await reopenHandler(report(), 'ignore', { id: 'mod-2' });

    const [, payload] = vi.mocked(maybeCreateNotification).mock
      .calls[0] as unknown as [{ id: string }, Record<string, unknown>];
    expect(payload.type).toBe('reportReopened');
    expect(payload.data).toEqual({ reportId: 'report-1' });
  });

  it('does nothing for a transition outside its scope (open -> open, resolved -> resolved, cross-transition)', async () => {
    await resolveHandler(report(), undefined, { id: 'mod-1' });
    await resolveHandler(report({ resolution: 'ban' }), 'ignore', {
      id: 'mod-1',
    });
    // A resolve emission (open -> resolved) must not produce a reopened
    // notice: each handler fires only its own transition (#146 round-3).
    await reopenHandler(report({ resolution: 'warn' }), undefined, {
      id: 'mod-1',
    });

    expect(maybeCreateNotification).not.toHaveBeenCalled();
  });

  it('skips block-pair checking so moderation stays deliverable', async () => {
    await resolveHandler(report({ resolution: 'warn' }), undefined, {
      id: 'mod-1',
    });

    const [, , opts] = vi.mocked(maybeCreateNotification).mock
      .calls[0] as unknown as [
      { id: string },
      Record<string, unknown>,
      { skipBlockPairCheck?: boolean },
    ];
    expect(opts?.skipBlockPairCheck).toBe(true);
  });

  it('treats a missing actor as a system caller (excludes nobody)', async () => {
    await resolveHandler(report({ resolution: 'ban' }), undefined);

    expect(maybeCreateNotification).toHaveBeenCalledTimes(2);
  });
});
