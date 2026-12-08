import { beforeEach, describe, expect, it, vi } from 'vitest';
import { uuidv7 } from 'uuidv7';
import { empty } from '../db';
import { pgPool } from '../db/pg/client';
import {
  cidForBytes,
  findBlob,
  listBlobsForDid,
  readBlobBytes,
  storeBlob,
} from './blobs';

vi.mock('../media', () => {
  const store = new Map<string, Uint8Array>();
  return {
    mediaStorage: vi.fn(async () => ({
      store: vi.fn(async (buffer: ArrayBuffer) => {
        const id = uuidv7();
        store.set(id, new Uint8Array(buffer));
        return id;
      }),
      getData: vi.fn(async (id: string) => {
        const bytes = store.get(id);
        if (!bytes) throw new Error(`unknown media ${id}`);
        return bytes.buffer;
      }),
    })),
  };
});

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
    const pool = pgPool();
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
    // Soft-delete the second blob — it must then drop out of the listing.
    await pool.query(`UPDATE at_blobs SET deleted_at = now() WHERE cid = $1`, [
      removed.cid,
    ]);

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
