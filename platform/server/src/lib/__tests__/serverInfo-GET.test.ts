import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverInfoSchema } from '@openpeepshq/common/types';
import { apiEndpoint } from '../../api/openpeeps/core/v1/server/info/GET';

// Unit-level test for the public server info endpoint (#2509).
// The handler merges the core `serverInfo()` loader with a LiveKit probe.
// The loader, the config and the probe are all mocked, so only the handler's
// merge logic runs; `serverInfo()` itself is covered in core.

vi.mock('@openpeepshq/core/jams', () => ({
  isLivekitConnected: vi.fn(async () => true),
}));

vi.mock('@openpeepshq/core/server', () => ({
  serverInfo: vi.fn(),
  stablePublicServerInfo: {
    get: vi.fn(async (load: () => Promise<unknown>) => load()),
    reset: vi.fn(),
  },
}));

vi.mock('@openpeepshq/core/config', () => ({
  config: vi.fn(async () => ({
    server: { publicContent: true, maxProfiles: 3 },
    media: { maxUploadMb: 1024 },
    federation: { active: true },
    jams: { enabled: true },
  })),
  communityConfig: vi.fn(async () => ({
    info: { name: 'Test Community' },
    registration: { open: true },
    theme: { mode: 'system' },
  })),
  defaultConfig: {
    server: { publicContent: true, maxProfiles: 3 },
    media: { maxUploadMb: 1024 },
    federation: { active: true },
    jams: { enabled: true },
  },
}));

import { isLivekitConnected } from '@openpeepshq/core/jams';
import { serverInfo, stablePublicServerInfo } from '@openpeepshq/core/server';
import {
  config,
  communityConfig,
  defaultConfig,
} from '@openpeepshq/core/config';

const mockedIsLivekitConnected = vi.mocked(isLivekitConnected);
const mockedServerInfo = vi.mocked(serverInfo);
const mockedStableCache = vi.mocked(stablePublicServerInfo);
const mockedConfig = vi.mocked(config);
const mockedCommunityConfig = vi.mocked(communityConfig);

const call = () =>
  apiEndpoint.handle({ body: {}, query: {}, param: {}, event: {} }) as Promise<{
    maxUploadSize?: number;
    communityConfig?: unknown;
    jams?: { livekit: { enabled: boolean } };
  }>;

const testCommunity = {
  info: { name: 'Test Community', tagLine: 'Test tagline' },
  settings: { openRegistrations: true },
  roles: {
    onRegistration: { add: [] as string[], remove: [] as string[] },
    onEmailValidation: { add: [] as string[], remove: [] as string[] },
  },
  content: {},
  theme: {
    base: 'openpeeps',
    light: { primaryHex: '#0000ff' },
    dark: { primaryHex: '#000080' },
  },
};

const testServerInfo = {
  version: 'test',
  environment: 'test',
  publicContent: true,
  federation: { active: true },
  startedAt: '2026-01-01T00:00:00.000Z',
  uptimeSeconds: 12345,
  disk: { folderBytes: 0, freeBytes: 1000000000, totalBytes: 2000000000 },
  lastAccessed: null,
  maxProfiles: 3,
  maxUploadSize: 1073741824,
  communityConfig: testCommunity,
  jams: {
    livekit: {
      enabled: true,
      url: 'wss://livekit.example.com',
      recordingEnabled: true,
    },
  },
  vapid: {},
  sentryConfig: { enabled: false },
  payments: { stripe: { paidMembership: { enabled: false } } },
};

beforeEach(() => {
  vi.clearAllMocks();
  mockedIsLivekitConnected.mockResolvedValue(true);
  mockedStableCache.get.mockImplementation(
    async (load: () => Promise<unknown>) => load(),
  );
  mockedStableCache.reset.mockImplementation(() => {});
  mockedConfig.mockResolvedValue(defaultConfig);
  mockedCommunityConfig.mockResolvedValue(testCommunity);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('GET /server/info — public payload', () => {
  it('returns maxUploadSize in bytes matching the configured maxUploadMb', async () => {
    vi.stubEnv('DISABLE_CONFIG_CACHE', 'true');
    mockedServerInfo.mockReset();
    const defaultMaxUploadMb = defaultConfig.media.maxUploadMb;
    const expectedBytes = defaultMaxUploadMb * 1024 * 1024;

    mockedServerInfo.mockResolvedValueOnce({
      ...testServerInfo,
      maxUploadSize: expectedBytes,
    });

    const res = await call();
    expect(res.maxUploadSize).toBe(expectedBytes);
    expect(typeof res.maxUploadSize).toBe('number');
    expect(res.maxUploadSize).toBeGreaterThan(0);
    // The field is required in the schema — no undefined allowed.
    expect(res.maxUploadSize).not.toBeUndefined();
    expect(res.communityConfig).toEqual(testCommunity);
    // Schema-validate the merged payload (endpoint's Output = serverInfoSchema)
    const parsed = serverInfoSchema.safeParse(res);
    expect(parsed.success).toBe(true);
  });

  it('advertises the LiveKit probe result in the jams.livekit.enabled field', async () => {
    vi.stubEnv('DISABLE_CONFIG_CACHE', 'true');
    mockedIsLivekitConnected.mockResolvedValueOnce(false);
    mockedServerInfo.mockResolvedValueOnce({ ...testServerInfo });

    const res = await call();

    // The probe overrides the config-derived `enabled` field.
    expect(res.jams?.livekit.enabled).toBe(false);
    expect(mockedIsLivekitConnected).toHaveBeenCalledTimes(1);
    // Schema-validate the merged payload
    const parsed = serverInfoSchema.safeParse(res);
    expect(parsed.success).toBe(true);
  });

  it('bypasses the 10-minute cache when DISABLE_CONFIG_CACHE is set', async () => {
    vi.stubEnv('DISABLE_CONFIG_CACHE', 'true');

    mockedServerInfo.mockResolvedValueOnce({ ...testServerInfo });

    const res = await call();
    expect(res.maxUploadSize).toBe(testServerInfo.maxUploadSize);

    // When cache is disabled, `stablePublicServerInfo.get` should NOT be called;
    // the handler calls `loadServerInfo()` directly.
    expect(mockedStableCache.get).not.toHaveBeenCalled();
  });

  it('uses the 10-minute stable cache by default', async () => {
    vi.stubEnv('DISABLE_CONFIG_CACHE', '');
    mockedServerInfo.mockReset();
    mockedServerInfo.mockResolvedValue({ ...testServerInfo });

    const payload = await call();

    expect(mockedStableCache.get).toHaveBeenCalledTimes(1);
    // The cached payload is the merged result of serverInfo + LiveKit probe
    expect(payload.maxUploadSize).toBe(1073741824);
    expect(payload.jams?.livekit.enabled).toBe(true);
    // Schema-validate the merged payload
    const parsed = serverInfoSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
  });
});
