import { beforeEach, describe, expect, it, vi } from 'vitest';

const { emit, update, findReportMock, create, findMock } = vi.hoisted(() => ({
  emit: vi.fn(),
  update: vi.fn(async () => undefined),
  findReportMock: vi.fn(async () => undefined as unknown),
  create: vi.fn(async () => undefined as unknown),
  findMock: vi.fn(async () => undefined as unknown),
}));

vi.mock('../db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../db')>()),
  allpeepDb: vi.fn(async () => ({ db: {} })),
}));
vi.mock('../events', () => {
  const noopUnsub = () => undefined;
  return {
    hub: {
      emit,
      on: () => noopUnsub,
      once: () => noopUnsub,
      removeListener: () => undefined,
    },
  };
});
vi.mock('./mapping', () => ({
  reportsMapping: { update, create, find: findMock },
}));
vi.mock('./finders', () => ({
  findReport: findReportMock,
}));
// The connectors and `transformReport` are db-backed (edge inserts, relation
// loads) — stub them so the create-path emission test exercises the
// orchestration in `createReport`, not the pg layer.
vi.mock('./helpers', () => ({
  createdReportConnector: vi.fn(async () => undefined),
  reportedProfileConnector: vi.fn(async () => undefined),
  reportedPostsConnector: vi.fn(async () => undefined),
  transformReport: (r: unknown) => r,
}));

import { resolveReport, reopenReport, createReport } from './mutations';

const reporter = { id: 'reporter-1' };
const report = (id: string) =>
  ({
    id,
    reporterProfile: reporter,
  }) as never;

describe('createReport', () => {
  beforeEach(() => {
    emit.mockReset();
    create.mockReset();
    findMock.mockReset();
  });

  it('emits reportCreated with the transformed, reloaded report', async () => {
    // createReport reloads the row it just wrote (relations resolved through
    // transformReport) and fans it out to the moderator-facing
    // reportCreated notification (#146). The fan-out payload must be the
    // reloaded-and-transformed report, not the raw create() return — the
    // notification handler reads reporterProfile off it.
    const created = report('report-new');
    create.mockResolvedValue(created);
    findMock.mockResolvedValue({ id: 'report-new', resolution: undefined });
    await createReport({} as never, reporter, {} as never, []);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('reportCreated', {
      id: 'report-new',
      resolution: undefined,
    });
  });

  it('throws instead of emitting when the reload after create does not find the report', async () => {
    create.mockResolvedValue(report('ghost'));
    findMock.mockResolvedValue(undefined);
    await expect(
      createReport({} as never, reporter, {} as never, []),
    ).rejects.toThrow();
    // A report that failed to load must not half-fan-out to moderators.
    expect(emit).not.toHaveBeenCalled();
  });
});

describe('resolveReport', () => {
  beforeEach(() => {
    emit.mockReset();
    update.mockReset().mockResolvedValue(undefined);
    findReportMock.mockReset().mockResolvedValue(undefined);
  });

  it('persists the resolution', async () => {
    await resolveReport(report('r-1'), 'remove');
    expect(update).toHaveBeenCalledWith({}, 'r-1', { resolution: 'remove' });
  });

  it('emits reportResolved with a neutral actionTaken=true for a content-affecting resolution', async () => {
    await resolveReport(report('r-1'), 'ban');
    expect(emit).toHaveBeenCalledWith('reportResolved', reporter, {
      actionTaken: true,
    });
  });

  it('emits reportResolved with actionTaken=false for a reviewed-no-action resolution', async () => {
    await resolveReport(report('r-2'), 'ignore');
    expect(emit).toHaveBeenCalledWith('reportResolved', reporter, {
      actionTaken: false,
    });
  });

  it('persists the resolution but emits no outcome when there is no reporter', async () => {
    await resolveReport(
      { id: 'r-3', reporterProfile: undefined } as never,
      'remove',
    );
    expect(update).toHaveBeenCalledWith({}, 'r-3', { resolution: 'remove' });
    expect(emit).not.toHaveBeenCalledWith(
      'reportResolved',
      expect.anything(),
      expect.anything(),
    );
  });

  it('re-resolving emits again with the updated actionTaken', async () => {
    await resolveReport(report('r-5'), 'ignore');
    // Call 1 is the reporter-facing outcome; call 2 is the moderator-facing
    // `reportUpdated` emission added for #146.
    expect(emit).toHaveBeenNthCalledWith(1, 'reportResolved', reporter, {
      actionTaken: false,
    });
    await resolveReport(report('r-5'), 'ban');
    expect(emit).toHaveBeenNthCalledWith(3, 'reportResolved', reporter, {
      actionTaken: true,
    });
  });
});

describe('reopenReport', () => {
  it('clears the resolution and emits no outcome (a re-review is not an outcome)', async () => {
    emit.mockReset();
    update.mockReset().mockResolvedValue(undefined);
    await reopenReport(report('r-4'));
    expect(update).toHaveBeenCalledWith({}, 'r-4', { resolution: undefined });
    expect(emit).not.toHaveBeenCalledWith(
      'reportResolved',
      expect.anything(),
      expect.anything(),
    );
  });
});

describe('moderator-facing reportUpdated emissions (#146)', () => {
  beforeEach(() => {
    emit.mockReset();
    update.mockReset().mockResolvedValue(undefined);
    findReportMock.mockReset().mockResolvedValue(undefined);
  });

  it('emits reportUpdated with the reloaded report, previous resolution, and actor', async () => {
    const actor = { id: 'mod-9' };
    await resolveReport(report('r-6'), 'remove', actor as never);
    expect(emit).toHaveBeenCalledTimes(2);
    // Call 1 is the reporter-facing outcome; call 2 is the moderator-facing
    // emission: (event, updatedReport, previousResolution, actor).
    const [event, emittedReport, previousResolution, emittedActor] =
      emit.mock.calls[1];
    expect(event).toBe('reportUpdated');
    expect(emittedReport).toMatchObject({ id: 'r-6', resolution: 'remove' });
    expect(previousResolution).toBeUndefined();
    expect(emittedActor).toBe(actor);
  });

  it('re-resolving a resolved report emits a no-op transition the handler ignores', async () => {
    await resolveReport(
      { id: 'r-7', resolution: 'ignore', reporterProfile: reporter } as never,
      'ban',
    );
    const [event, emittedReport, previousResolution] = emit.mock.calls[1];
    expect(event).toBe('reportUpdated');
    expect(emittedReport).toMatchObject({ id: 'r-7', resolution: 'ban' });
    expect(previousResolution).toBe('ignore');
  });

  it('falls back to the in-memory report when the reload does not find it', async () => {
    await resolveReport(report('r-10'), 'warn');
    const [event, emittedReport] = emit.mock.calls[1];
    expect(event).toBe('reportUpdated');
    expect(emittedReport).toMatchObject({ id: 'r-10', resolution: 'warn' });
  });

  it('reopenReport emits reportUpdated from resolved to open', async () => {
    const actor = { id: 'mod-9' };
    await reopenReport(
      { id: 'r-8', resolution: 'warn', reporterProfile: reporter } as never,
      actor as never,
    );
    expect(emit).toHaveBeenLastCalledWith(
      'reportUpdated',
      expect.objectContaining({ id: 'r-8', resolution: undefined }),
      'warn',
      actor,
    );
  });

  it('reopening an open report still emits a no-op transition', async () => {
    await reopenReport(report('r-9'));
    const lastCall = emit.mock.calls[emit.mock.calls.length - 1];
    expect(lastCall[0]).toBe('reportUpdated');
    expect(lastCall[2]).toBeUndefined();
  });
});
