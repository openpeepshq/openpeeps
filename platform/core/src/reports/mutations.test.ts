import { beforeEach, describe, expect, it, vi } from 'vitest';

const { emit, update } = vi.hoisted(() => ({
  emit: vi.fn(),
  update: vi.fn(async () => undefined),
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
  reportsMapping: { update },
}));

import { resolveReport, reopenReport } from './mutations';

const reporter = { id: 'reporter-1' };
const report = (id: string) =>
  ({
    id,
    reporterProfile: reporter,
  }) as never;

describe('resolveReport', () => {
  beforeEach(() => {
    emit.mockReset();
    update.mockReset().mockResolvedValue(undefined);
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
    expect(emit).toHaveBeenLastCalledWith('reportResolved', reporter, {
      actionTaken: false,
    });
    await resolveReport(report('r-5'), 'ban');
    expect(emit).toHaveBeenLastCalledWith('reportResolved', reporter, {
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
