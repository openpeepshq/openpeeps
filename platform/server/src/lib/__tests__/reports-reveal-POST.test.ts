import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@riddl/core';

// Integration-style test of the reveal endpoint (POST
// /admin/reports/{reportId}/reveal): the handler's own branch logic (the
// capability gate, the report lookup, and the audit write) runs unmocked;
// only the external boundaries — auth, the DB-backed report lookup, and the
// audit logger — are mocked (same shape as react-POST.test.ts).

const { ensureRoleCapabilities, findReport, auditAction } = vi.hoisted(() => ({
  ensureRoleCapabilities: vi.fn(),
  findReport: vi.fn(),
  auditAction: vi.fn(),
}));

vi.mock('#lib/auth', () => ({ ensureRoleCapabilities }));
vi.mock('@openpeepshq/core/reports', () => ({ findReport }));
vi.mock('#lib/audit', () => ({ auditAction }));

// Hermeticity: `#lib/endpoint` and `#lib/errors` both import
// `@openpeepshq/core/*` subpaths, which in the warm-checkout resolve to the
// prebuilt `core/dist` barrel — and that stale build still imports the
// removed `fluent-ffmpeg`, crashing the import graph before any test runs.
// The handler only uses `z` + `successResponseSchema` (endpoint) and the
// 403/404 factories (errors), so mock just those, keeping the handler's
// branch logic (gate, lookup, audit) running unmocked.
vi.mock('#lib/endpoint', async (importOriginal) => {
  const common = await importOriginal(() => import('@openpeepshq/common/zod'));
  const types = await importOriginal(() => import('@openpeepshq/common/types'));
  return {
    z: common.z,
    successResponseSchema: types.successResponseSchema,
    // Mirror the real `endpoint().handle`: merge body+query+param into a
    // single `input` and hand it to the handler (the handler reads
    // `input.reportId` from the param and `input.contentType` from the body).
    endpoint: () => ({
      handle: (h: (input: unknown, ev: unknown) => unknown) => ({
        handle: async (req: {
          body?: unknown;
          query?: unknown;
          param?: unknown;
          event?: unknown;
        }) =>
          h(
            {
              ...((req.body as Record<string, unknown>) ?? {}),
              ...((req.query as Record<string, unknown>) ?? {}),
              ...((req.param as Record<string, unknown>) ?? {}),
            },
            req.event,
          ),
      }),
    }),
  };
});
vi.mock('#lib/errors', () => {
  const mk = (status: number, message: string) =>
    Object.assign(new Error(message), { __HTTP_ERROR__: true, status });
  return {
    forbidden: () => mk(403, 'Forbidden'),
    notFound: () => mk(404, 'Not found'),
  };
});

import { apiEndpoint } from '../../api/openpeeps/core/v1/admin/reports/[reportId]/reveal/POST';

const profile = {
  id: 'profile-1',
  handle: 'moderator',
} as const;

const event = {
  context: { currentProfile: profile },
} as unknown as RequestEvent;

const call = (contentType: 'post' | 'profile', contentId?: string) =>
  apiEndpoint.handle({
    body: { contentType, contentId },
    query: {},
    param: { reportId: 'report-1' },
    event,
  });

describe('admin reports reveal endpoint (#441)', () => {
  const report = {
    id: 'report-1',
    reportedProfile: { id: 'profile-2', handle: 'offender' },
  } as const;

  beforeEach(() => {
    vi.mocked(ensureRoleCapabilities).mockReset();
    vi.mocked(ensureRoleCapabilities).mockResolvedValue(undefined);
    vi.mocked(findReport).mockReset();
    vi.mocked(findReport).mockResolvedValue(report as never);
    vi.mocked(auditAction).mockReset();
  });

  it('gates on the read capability, finds the report, and writes a report.content.reveal audit entry', async () => {
    await expect(call('post', 'post-9')).resolves.toEqual({ success: true });

    expect(ensureRoleCapabilities).toHaveBeenCalledWith(event, [
      'core-reports-read',
    ]);
    expect(findReport).toHaveBeenCalledWith('report-1');
    expect(auditAction).toHaveBeenCalledTimes(1);
    expect(auditAction).toHaveBeenCalledWith(event, profile, {
      action: 'report.content.reveal',
      targetType: 'report',
      targetId: 'report-1',
      targetLabel: 'offender',
      metadata: {
        contentType: 'post',
        contentId: 'post-9',
      },
    });
  });

  it('audits profile reveals with null contentId when none is given', async () => {
    await call('profile');
    expect(auditAction).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        action: 'report.content.reveal',
        metadata: { contentType: 'profile', contentId: null },
      }),
    );
  });

  it('rejects unknown reports with a 404 and writes no audit entry', async () => {
    vi.mocked(findReport).mockResolvedValue(null as never);
    await expect(call('post', 'post-9')).rejects.toMatchObject({
      __HTTP_ERROR__: true,
      status: 404,
    });
    expect(auditAction).not.toHaveBeenCalled();
  });

  it('lets the capability gate fail before touching the report or the audit log', async () => {
    vi.mocked(ensureRoleCapabilities).mockRejectedValue(new Error('forbidden'));
    await expect(call('post')).rejects.toThrow('forbidden');
    expect(findReport).not.toHaveBeenCalled();
    expect(auditAction).not.toHaveBeenCalled();
  });
});
