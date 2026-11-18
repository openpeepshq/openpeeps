import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProfileWithMeta } from '@openpeepshq/common/types';

// End-to-end wiring test (issue #1764): admin Deactivate → 200 → the public
// profile renders a tombstone; admin Delete → 200 → the public profile 404s.
// The real route handlers and the real publicProfileForViewer (tombstone vs
// 404 rendering) run against a shared in-test profile store that stands in
// for the core mutations' persistence, so a broken route→mutation→public-read
// chain is caught here without a database.

// Profile id must be a real uuid: the public route validates its response
// against publicProfileSchema (id: uuid).
const PROFILE_ID = '9f1c8c1e-2a4b-4c6d-9e0f-1a2b3c4d5e6f';
const DELETED_AT = '2026-03-01T00:00:00.000Z';

const store = vi.hoisted(() => ({
  profiles: {} as Record<string, unknown>,
  audit: [] as string[],
}));

vi.mock('#lib/auth', () => ({
  ensureAccess: vi.fn(),
  ensureRoleCapabilities: vi.fn(),
}));
vi.mock('#lib/audit', () => ({
  auditAction: vi.fn(
    (_event: unknown, _actor: unknown, data: { action: string }) => {
      store.audit.push(data.action);
    },
  ),
}));
vi.mock('@openpeepshq/core/profiles', () => ({
  findProfile: vi.fn((id: string) => {
    const p = store.profiles[id] as ProfileWithMeta | undefined;
    return Promise.resolve(p && !p.deletedAt ? p : undefined);
  }),
  getProfile: vi.fn((id: string, ignoreSoftDelete?: boolean) => {
    const p = store.profiles[id] as ProfileWithMeta | undefined;
    if (!p) return Promise.resolve(undefined);
    if (!ignoreSoftDelete && p.deletedAt) return Promise.resolve(undefined);
    return Promise.resolve(p);
  }),
  deactivateProfile: vi.fn((id: string) => {
    const p = store.profiles[id] as ProfileWithMeta | undefined;
    if (!p || p.deletedAt) return Promise.resolve(undefined);
    // Stamps the identity, then soft-deletes the row (content kept).
    p.deactivatedAt = DELETED_AT;
    p.deactivatedOriginalHandle = p.handle;
    p.deactivatedOriginalDisplayName = p.displayName;
    p.deletedAt = DELETED_AT;
    return Promise.resolve(p);
  }),
  deleteProfile: vi.fn((id: string) => {
    const p = store.profiles[id];
    if (!p) return Promise.resolve(undefined);
    delete store.profiles[id];
    return Promise.resolve(undefined);
  }),
}));

import { ensureAccess, ensureRoleCapabilities } from '#lib/auth';
import {
  deactivateProfile,
  deleteProfile,
  findProfile,
  getProfile,
} from '@openpeepshq/core/profiles';
import { apiEndpoint as publicProfileEndpoint } from '../GET';
import { apiEndpoint as deactivateEndpoint } from '../../../admin/profiles/[profileId]/deactivate/POST';
import { apiEndpoint as deleteEndpoint } from '../../../admin/profiles/[profileId]/DELETE';

const adminEvent = {
  context: { currentProfile: { id: 'admin-1' } },
} as never;

const liveRow = (): ProfileWithMeta =>
  ({
    id: PROFILE_ID,
    handle: 'gone',
    displayName: 'Gone',
    type: 'local',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    deletedAt: null,
    roles: [],
    followers: [],
    following: [],
    blockingIds: [],
    blockedByIds: [],
    controllers: [],
  }) as unknown as ProfileWithMeta;

const callAdmin = (endpoint: {
  handle: (input: unknown) => Promise<unknown>;
}) =>
  endpoint.handle({
    body: {},
    query: {},
    param: { profileId: PROFILE_ID },
    event: adminEvent,
  } as never);

const callPublic = () =>
  publicProfileEndpoint.handle({
    body: {},
    query: {},
    param: { profileId: PROFILE_ID },
    // Anonymous viewer (currentProfile undefined): the real
    // publicProfileForViewer reads event.context.currentProfile.
    event: { context: {} },
  } as never);

describe('admin deactivate/delete → public profile flow (issue #1764)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ensureAccess).mockResolvedValue(undefined as never);
    vi.mocked(ensureRoleCapabilities).mockResolvedValue(undefined as never);
    store.profiles[PROFILE_ID] = liveRow();
    store.audit = [];
  });

  it('POST /admin/profiles/:id/deactivate → 200, then GET /profiles/:id renders the tombstone', async () => {
    await expect(callAdmin(deactivateEndpoint)).resolves.toEqual({
      success: true,
    });

    // Deactivate is its own capability, calls the deactivate mutation, and
    // is audited.
    expect(ensureRoleCapabilities).toHaveBeenCalledWith(expect.anything(), [
      'core-profiles-deactivate',
    ]);
    expect(deactivateProfile).toHaveBeenCalledWith(PROFILE_ID);
    expect(deleteProfile).not.toHaveBeenCalled();
    expect(store.audit).toEqual(['profile.deactivate']);

    // The public read now serves the minimal tombstone — the original
    // identity, no body, no follow graph, avatar nulled.
    await expect(callPublic()).resolves.toMatchObject({
      id: PROFILE_ID,
      handle: 'gone',
      displayName: 'Gone',
      avatar: null,
      deletedAt: DELETED_AT,
    });
  });

  it('DELETE /admin/profiles/:id → 200, then GET /profiles/:id 404s', async () => {
    await expect(callAdmin(deleteEndpoint)).resolves.toEqual({
      success: true,
    });

    // Delete is its own capability and calls the hard-delete mutation; it
    // resolves soft-deleted rows (the lookup ignores the soft-delete filter).
    expect(ensureRoleCapabilities).toHaveBeenCalledWith(expect.anything(), [
      'core-profiles-delete',
    ]);
    expect(deleteProfile).toHaveBeenCalledWith(PROFILE_ID);
    expect(getProfile).toHaveBeenCalledWith(PROFILE_ID, true);
    expect(store.audit).toEqual(['profile.delete']);

    // With no row left, the public read 404s — never a stale profile.
    await expect(callPublic()).rejects.toMatchObject({ status: 404 });
    expect(findProfile).toHaveBeenCalled();
  });
});
