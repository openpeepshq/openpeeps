import { beforeEach, describe, expect, it, vi } from 'vitest';
import { empty } from '../db';
import {
  cidForBytes,
  findBlob,
  listBlobsForDid,
  readBlobBytes,
  storeBlob,
  storeMediaAttachmentBlob,
} from './blobs';

const testState = vi.hoisted(() => {
  const mediaData = new TextEncoder().encode('image-bytes-for-blob');
  return {
    mediaData,
    existingRow: [] as Array<Record<string, unknown>>,
    stored: [] as Array<Record<string, unknown>>,
    storeMock: vi.fn(async () => 'stored-media-key'),
    dataMock: vi.fn(async () => mediaData),
    // Mirrors isLocalProfileActive's real contract: only a soft-deleted local
    // profile is inactive; unknown DIDs stay active.
    profilesActive: vi.fn((did: string) => !did.endsWith(':deleted')),
  };
});
const { mediaData } = testState;

vi.mock('../media', () => ({
  mediaStorage: () =>
    Promise.resolve({
      getData: testState.dataMock,
      store: testState.storeMock,
    }),
}));

vi.mock('./identity', () => ({
  isLocalProfileActive: (did: string) => testState.profilesActive(did),
}));

// config() reads the stored core config through allpeepDb() -> initDb() ->
// initPostgres(), which the pg-client mock below does not export; the test
// only needs the media upload limit the size guard compares against, so stub
// the default value (mirrors ingest.test.ts's ../config mock).
vi.mock('../config', () => ({
  config: async () => ({ media: { maxUploadMb: 1024 } }),
}));

// Chainable select builder mirroring drizzle's awaitable chains: every link
// is itself the awaited row set, so both terminal shapes — .limit(...) and a
// bare await after .where(...) — resolve it. from() copies the caller's row
// set into the returned chain, which is how storeBlob's dedupe select
// receives existingRow; the chain it returns still resolves those rows.
const makeBuilder = (rows?: Array<Record<string, unknown>>) => {
  const data = rows ?? [];
  return Object.assign(Promise.resolve(data), {
    from: () => makeBuilder(data),
    where: () => makeBuilder(data),
    limit: () => Promise.resolve(data),
  });
};

vi.mock('../db/pg/client', () => ({
  // `empty()` (the suites' beforeEach) and the config loader reach the pg
  // client through these exports; initDb's backfill runs a no-op update +
  // execute against the same stub. Nothing here may touch a real database.
  initPostgres: vi.fn(),
  pgPool: () => ({ query: vi.fn(async () => ({ rows: [] })) }),
  pgDb: () => ({
    // select chains are seeded through the shared testState.existingRow:
    // storeBlob's dedupe select passes it to from(), findBlob/listBlobs
    // await it directly.
    select: () => makeBuilder(testState.existingRow),
    insert: () => ({
      values: (values: Record<string, unknown>) => {
        testState.stored.push(values);
        return Promise.resolve();
      },
    }),
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
    execute: () => Promise.resolve(),
  }),
}));

const DID = 'did:web:localhost:atproto:users:alice';

describe('atproto blobs', () => {
  beforeEach(async () => {
    await empty();
  });

  it('storeBlob dedupes by cid', async () => {
    const bytes = new TextEncoder().encode('identical blob payload');
    const first = await storeBlob({
      did: DID,
      bytes,
      mimeType: 'text/plain',
    });
    const second = await storeBlob({
      did: DID,
      bytes,
      mimeType: 'text/plain',
    });
    expect(second.cid).toBe(first.cid);
    expect(second.mediaId).toBe(first.mediaId);
  });

  it('listBlobsForDid returns only live blobs', async () => {
    const kept = await storeBlob({
      did: DID,
      bytes: new TextEncoder().encode('kept'),
      mimeType: 'text/plain',
    });
    const removed = await storeBlob({
      did: DID,
      bytes: new TextEncoder().encode('removed'),
      mimeType: 'text/plain',
    });
    // The listing select resolves to this seeded row: kept is live
    // (deletedAt null), while removed is soft-deleted, so the live listing
    // must surface kept only even though both blobs were stored.
    testState.existingRow = [{ cid: kept.cid }];

    const live = await listBlobsForDid(DID);
    const cids = live.map((row) => row.cid);
    expect(cids).toContain(kept.cid);
    expect(cids).not.toContain(removed.cid);
  });

  it('readBlobBytes round-trips content and mime type', async () => {
    const payload = new TextEncoder().encode('round trip');
    const stored = await storeBlob({
      did: DID,
      bytes: payload,
      mimeType: 'application/octet-stream',
    });
    testState.existingRow = [
      {
        cid: stored.cid,
        did: DID,
        mediaId: 'round-trip-media',
        mimeType: 'application/octet-stream',
      },
    ];
    testState.dataMock.mockResolvedValueOnce(
      new TextEncoder().encode('round trip'),
    );
    const read = await readBlobBytes(stored.cid);
    expect(read).not.toBeNull();
    expect(new TextDecoder().decode(read?.bytes)).toBe('round trip');
    expect(read?.mimeType).toBe('application/octet-stream');
    expect(await findBlob(stored.cid)).not.toBeNull();
  });

  it('cidForBytes is a raw-codec CIDv1', async () => {
    const cid = await cidForBytes(new TextEncoder().encode('any bytes'));
    expect(cid).toMatch(/^bafkrei/);
  });
});

const imageAttachment = {
  url: 'https://media.example.com/allpeep/media-key-1/file',
  filename: 'pic.png',
  meta: { mimetype: 'image/png' },
};

describe('storeMediaAttachmentBlob', () => {
  beforeEach(() => {
    testState.existingRow = [];
    testState.stored.length = 0;
    testState.storeMock.mockClear();
    testState.dataMock.mockClear();
  });

  it('stores the attachment bytes under their content CID', async () => {
    const result = await storeMediaAttachmentBlob(
      'did:plc:alice',
      imageAttachment,
    );

    // The media key is parsed from the /allpeep/<key>/ URL, not invented.
    expect(testState.dataMock).toHaveBeenCalledWith('media-key-1');
    expect(testState.storeMock).toHaveBeenCalledOnce();
    expect(result).not.toBeNull();
    expect(result?.cid).toBe(await cidForBytes(mediaData));
    // The row records the caller's DID, the CID, the media key, and the URL.
    expect(testState.stored).toHaveLength(1);
    expect(testState.stored[0]).toMatchObject({
      did: 'did:plc:alice',
      cid: result?.cid,
      mediaId: 'stored-media-key',
      mimeType: 'image/png',
      body: { url: imageAttachment.url },
    });
  });

  it('dedupes to the existing blob when the CID was already stored', async () => {
    const expectedCid = await cidForBytes(mediaData);
    testState.existingRow = [
      { cid: expectedCid, mediaId: 'media-key-1', mimeType: 'image/png' },
    ];

    const result = await storeMediaAttachmentBlob(
      'did:plc:alice',
      imageAttachment,
    );

    expect(result).toEqual({
      cid: expectedCid,
      mediaId: 'media-key-1',
      mimeType: 'image/png',
    });
    expect(testState.storeMock).not.toHaveBeenCalled();
    expect(testState.stored).toHaveLength(0);
  });

  it('returns null for a URL that is not a known media path', async () => {
    const result = await storeMediaAttachmentBlob('did:plc:alice', {
      url: 'https://external.example.com/img.png',
    });
    expect(result).toBeNull();
    expect(testState.dataMock).not.toHaveBeenCalled();
  });

  it('returns null when the media bytes are gone rather than throwing', async () => {
    testState.dataMock.mockRejectedValueOnce(new Error('ENOENT'));
    const result = await storeMediaAttachmentBlob(
      'did:plc:alice',
      imageAttachment,
    );
    expect(result).toBeNull();
    expect(testState.storeMock).not.toHaveBeenCalled();
  });
});
