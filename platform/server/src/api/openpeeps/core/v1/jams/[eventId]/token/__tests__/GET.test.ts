import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PostWithMeta } from '@openpeepshq/common/types';
import {
  createJamEgressToken,
  createJamToken,
  findJamEvent,
} from '@openpeepshq/core/jams';
import { config } from '@openpeepshq/core/config';
import { ensurePostCapabilities } from '#lib/auth';
import { apiEndpoint } from '../GET';

vi.mock('@openpeepshq/core/jams', () => ({
  createJamEgressToken: vi.fn(),
  createJamToken: vi.fn(),
  findJamEvent: vi.fn(),
  isAdmittedToJam: vi.fn(),
}));

vi.mock('@openpeepshq/core/config', () => ({
  config: vi.fn(),
}));

// Only `ensurePostCapabilities` is stubbed. `serviceScopeMatches` and
// `ensureProfileOrGuest` stay real: the service-branch gate runs the actual
// scope logic, and the human path's rejection of service-only tokens is
// exercised through the real guard instead of being mocked away (review
// round 1, item 3).
vi.mock('#lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/auth')>()),
  ensurePostCapabilities: vi.fn(async () => undefined),
}));

const jamEvent = {
  id: 'jamevent',
  data: { type: 'event', jam: { moderators: ['moderator'] } },
} as never as PostWithMeta;

// The auth middleware resolves `currentProfile` from `identities.profile`;
// service tokens never carry one, so `profile: true` is exactly what a
// signed-in human caller looks like after that middleware ran.
const memberProfile = { id: 'member', type: 'local' };

const handle = ({
  kind,
  service = true,
  profile = false,
}: {
  kind?: string;
  service?: boolean;
  profile?: boolean;
} = {}) =>
  apiEndpoint.handle({
    body: {},
    query: {},
    param: { eventId: 'jamevent' },
    event: {
      context: {
        authorization: service
          ? {
              identities: { service: 'svc' },
              scopes: [
                { scopeLevel: 'admin', resource: { type: '*', id: '*' } },
              ],
              ...(kind ? { kind } : {}),
            }
          : {
              identities: { profile: 'moderator' },
              scopes: [
                { scopeLevel: 'admin', resource: { type: '*', id: '*' } },
              ],
            },
        ...(profile ? { currentProfile: memberProfile } : {}),
      },
    },
  } as never);

describe('jam token GET egress identity class (issue #2499)', () => {
  const expectEgressMint = (recorder: boolean) => {
    expect(vi.mocked(createJamEgressToken)).toHaveBeenCalledWith(
      jamEvent,
      undefined,
      { recorder },
    );
    expect(ensurePostCapabilities).not.toHaveBeenCalled();
  };

  const mockConfig = () =>
    vi.mocked(config).mockResolvedValue({
      jams: { livekit: { url: 'wss://livekit.example' } },
    } as never);

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('mints an EGR_ recorder identity for a jam-recorder-egress token', async () => {
    vi.mocked(findJamEvent).mockResolvedValue(jamEvent);
    vi.mocked(createJamEgressToken).mockResolvedValue('recorder-jwt' as never);
    mockConfig();

    const response = await handle({ kind: 'jam-recorder-egress' });

    expect(response).toMatchObject({
      success: true,
      token: 'recorder-jwt',
      livekitUrl: 'wss://livekit.example',
    });
    expectEgressMint(true);
  });

  it('mints a human EG_ identity for a kind-less service token', async () => {
    vi.mocked(findJamEvent).mockResolvedValue(jamEvent);
    vi.mocked(createJamEgressToken).mockResolvedValue('observer-jwt' as never);
    mockConfig();

    const response = await handle();

    expectEgressMint(false);
    expect(response).toMatchObject({ success: true, token: 'observer-jwt' });
  });

  it('mints a human EG_ identity for an observer-class service token', async () => {
    vi.mocked(findJamEvent).mockResolvedValue(jamEvent);
    vi.mocked(createJamEgressToken).mockResolvedValue('observer-jwt' as never);
    mockConfig();

    await handle({ kind: 'jam-egress' });

    expectEgressMint(false);
  });

  // The real `serviceScopeMatches` gate and the real `ensureProfileOrGuest`
  // run here: an unknown kind selects no identity class, and the fall-through
  // to the profile path rejects a service-only caller with authNeeded (401) —
  // a service authorization never yields a `currentProfile` — after the
  // capability check and before any mint, as the endpoint's comment promises.
  it('rejects an unknown service-token kind on the profile path (401)', async () => {
    vi.mocked(findJamEvent).mockResolvedValue(jamEvent);
    mockConfig();

    await expect(
      handle({ kind: 'jam-recorder-egress-future' }),
    ).rejects.toMatchObject({ status: 401 });
    expect(vi.mocked(createJamEgressToken)).not.toHaveBeenCalled();
    expect(vi.mocked(createJamToken)).not.toHaveBeenCalled();
    expect(ensurePostCapabilities).toHaveBeenCalledWith(
      expect.anything(),
      jamEvent,
      ['core-posts-read'],
    );
  });

  // A profile token can carry a `kind` claim only by crafting it, but if one
  // ever appears it must still be ignored: the egress branch requires the
  // real `serviceScopeMatches` to pass (identities.service), which a profile
  // token never satisfies.
  it('never mints an egress identity for a profile token with a kind claim', async () => {
    vi.mocked(findJamEvent).mockResolvedValue(jamEvent);
    vi.mocked(createJamToken).mockResolvedValue('profile-jwt' as never);
    mockConfig();

    const response = await handle({
      service: false,
      profile: true,
      kind: 'jam-recorder-egress',
    });

    expect(vi.mocked(createJamEgressToken)).not.toHaveBeenCalled();
    expect(ensurePostCapabilities).toHaveBeenCalledWith(
      expect.anything(),
      jamEvent,
      ['core-posts-read'],
    );
    expect(response).toMatchObject({ success: true, token: 'profile-jwt' });
  });

  // With no `identities.service` the egress branch is skipped for every kind
  // — the kind claim alone can never select an identity class — and the real
  // guard rejects the service-only caller with authNeeded (401).
  it.each([
    ['kind-less', {}],
    ['jam-egress', { kind: 'jam-egress' }],
    ['jam-recorder-egress', { kind: 'jam-recorder-egress' }],
    ['unknown-kind', { kind: 'jam-recorder-egress-future' }],
  ] as const)(
    'rejects a service-only token on the human path (%s)',
    async (_name, extra) => {
      vi.mocked(findJamEvent).mockResolvedValue(jamEvent);
      mockConfig();

      await expect(handle({ service: false, ...extra })).rejects.toMatchObject({
        status: 401,
      });
      expect(vi.mocked(createJamEgressToken)).not.toHaveBeenCalled();
      expect(vi.mocked(createJamToken)).not.toHaveBeenCalled();
    },
  );

  it('rejects a signed-out caller on the human path (401 before any mint)', async () => {
    vi.mocked(findJamEvent).mockResolvedValue(jamEvent);
    mockConfig();

    await expect(
      apiEndpoint.handle({
        body: {},
        query: {},
        param: { eventId: 'jamevent' },
        event: { context: {} },
      } as never),
    ).rejects.toMatchObject({ status: 401 });
    expect(vi.mocked(createJamEgressToken)).not.toHaveBeenCalled();
    expect(vi.mocked(createJamToken)).not.toHaveBeenCalled();
  });
});
