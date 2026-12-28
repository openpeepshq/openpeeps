import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  existsGroupByHandle,
  existsProfileByHandle,
  createGroup,
  updateGroup,
  updateProfile,
} = vi.hoisted(() => ({
  existsGroupByHandle: vi.fn(),
  existsProfileByHandle: vi.fn(),
  createGroup: vi.fn(),
  updateGroup: vi.fn(),
  updateProfile: vi.fn(),
}));

vi.mock('#lib/auth', () => ({
  ensureRoleCapabilities: vi.fn(async () => ({ id: 'p1' })),
  ensureGroupCapabilities: vi.fn(async () => undefined),
  ensureLocalProfile: vi.fn(async () => ({ id: 'p1', handle: 'maya' })),
  ensureScope: vi.fn(async () => undefined),
}));
vi.mock('#lib/forbiddenHandles', () => ({ assertHandleAllowed: vi.fn() }));
vi.mock('@openpeepshq/core/groups', () => ({
  existsGroupByHandle,
  createGroup,
  updateGroup,
  findGroup: vi.fn(async () => ({ id: 'g1', handle: 'club' })),
}));
vi.mock('@openpeepshq/core/profiles', () => ({
  existsProfileByHandle,
  updateProfile,
}));

import type { RequestEvent } from '@riddl/core';
import { apiEndpoint as createEndpoint } from '../../api/openpeeps/core/v1/groups/POST';
import { apiEndpoint as updateEndpoint } from '../../api/openpeeps/core/v1/groups/[groupId]/PUT';
import { updateCurrentProfileHandler } from '#lib/handlers/profile/updateCurrent';

type Handle = (args: Record<string, unknown>) => Promise<unknown>;

const body = (handle: string) => ({
  handle,
  displayName: 'Club',
  discoverable: true,
  capabilities: {},
});
const create = (handle: string) =>
  (createEndpoint.handle as Handle)({
    body: body(handle),
    query: {},
    param: {},
    event: {},
  });
const update = (handle: string) =>
  (updateEndpoint.handle as Handle)({
    body: body(handle),
    query: {},
    param: { groupId: 'g1' },
    event: {},
  });
const rename = (handle: string) =>
  updateCurrentProfileHandler({ handle, type: 'local' }, {} as RequestEvent);

beforeEach(() => {
  vi.clearAllMocks();
  existsGroupByHandle.mockResolvedValue(false);
  existsProfileByHandle.mockResolvedValue(false);
});

describe('handle conflicts (#2541)', () => {
  it.each([
    ['group', existsGroupByHandle],
    ['profile', existsProfileByHandle],
  ])('rejects a handle held by a %s with 409', async (_holder, exists) => {
    exists.mockResolvedValue(true);

    for (const save of [create, update, rename]) {
      await expect(save('Taken')).rejects.toMatchObject({ status: 409 });
    }
    expect(createGroup).not.toHaveBeenCalled();
    expect(updateGroup).not.toHaveBeenCalled();
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('ignores the record being renamed, so it can be recapitalized', async () => {
    await update('Club');
    expect(existsGroupByHandle).toHaveBeenCalledWith('Club', 'g1');
    expect(updateGroup).toHaveBeenCalled();

    await rename('Maya');
    expect(existsProfileByHandle).toHaveBeenCalledWith('Maya', 'p1');
    expect(updateProfile).toHaveBeenCalled();
  });

  it('skips the check when the handle is unchanged', async () => {
    await update('club');
    expect(existsGroupByHandle).not.toHaveBeenCalled();
    expect(updateGroup).toHaveBeenCalled();
  });
});
