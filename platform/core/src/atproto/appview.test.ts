import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { profiles } from '../db/pg/schema/documents';

// AppView read paths. These tests pin two contracts the prior rounds left
// untested:
//   1. getPostThread resolves replies through the replyTo edge (reply post ->
//      parent post). Replies are stored with their parent's *local post id*
//      (every creation path funnels through createPost, which writes a
//      replyTo edge), never with the parent's at:// uri — so matching
//      posts.inReplyToUri against an at:// uri could never match and the
//      thread always came back empty.
//   2. getAuthorFeed clamps a client-supplied limit the same way
//      listLocalRepoCommits does: Math.min(Math.max(limit, 1), 100). A
//      negative limit must not reach PG as `LIMIT -1`.
//
// The pg client is mocked with a predicate-introspecting builder: each
// drizzle chain's terminal `limit()` resolves the row set for the table the
// `where` clause references (disambiguated by the PG column names it names),
// filtered by the `col = value` / `col IS NULL` constraints it carries.
// `limits` records every limit() value so the SQL-side clamp is assertable.
//
// Mock architecture — how the ~200 lines of introspection below fit together
// (no real Postgres; the goal is to assert the *shape* of each drizzle query
// the AppView read paths issue, not to run SQL):
//   - pgColumn / predicateTokens: walk a drizzle `where` predicate's
//     queryChunks tree and pull out the named PG column, the bound value, or
//     a raw fragment. This is the only reason the mock can be this thin — it
//     reads drizzle's own AST instead of SQL strings.
//   - whereConstraints / rowMatches: reduce the tokens to `eq`/`isNull`
//     pairs and decide whether a single row satisfies the predicate.
//   - tableFor / queueFor: decide which fixture queue a select targets.
//     Primary signal is the table captured by `.from()` (the follows and
//     reply_to edge tables share from_id/to_id, so a column-name heuristic
//     can't tell them apart); `tableFor` is only the fallback.
//   - makeSelect: build the chainable select builder. `.limit()` is the
//     terminal (a bare `.then` path also resolves for a select with no
//     limit); it pops one queued row-set for the resolved table, filters it
//     with rowMatches, and records the limit value in `limits`.
//   - vi.mock('../db/pg/client'): points pgDb() at a select()/
//     selectDistinctOn() that return makeSelect() output and bump
//     `selectCalls`, which the bounded-query-count assertions (no per-row
//     N+1) rely on. Tests seed the queues in the order the code under test
//     issues queries; a query-count or ordering regression shows up as a
//     shifted/empty row set, a wrong `limits` entry, or a wrong
//     `selectCalls` count.
// Keep new AppView read paths covered by seeding their queries in order —
// do not reach for a heavier mock (e.g. a real dialect emitter); the
// introspection above is what makes per-query assertions cheap.
//
// Drizzle-version sensitivity (round-30 review item 11): this mock reads
// drizzle's INTERNALS — the `drizzle:Name` column symbol and the
// `queryChunks` predicate tree — not public API. A drizzle-orm minor that
// renames either breaks this file loudly (every fixture match degrades to
// no-match) rather than silently. core pins `drizzle-orm: ^0.45.2`; on any
// bump, run this suite first before trusting the rest of the atproto tests.

const pgColumn = (col: Record<PropertyKey, unknown>): string => {
  const sym = Object.getOwnPropertySymbols(col).find(
    (item) => item.description === 'drizzle:Name',
  );
  return sym ? String(col[sym]) : String(col.name);
};
const predicateTokens = (
  node: unknown,
): Array<{ col?: string; val?: string; frag?: string }> => {
  const out: Array<{ col?: string; val?: string; frag?: string }> = [];
  const walk = (n: unknown): void => {
    if (!n || typeof n !== 'object') return;
    const obj = n as Record<string, unknown>;
    if (Array.isArray(obj.queryChunks)) {
      for (const c of obj.queryChunks) walk(c);
      return;
    }
    if (obj.name !== undefined && obj.table !== undefined) {
      out.push({
        col: pgColumn(obj as unknown as Record<PropertyKey, unknown>),
      });
      return;
    }
    if (obj.value !== undefined) {
      if (typeof obj.value === 'string') out.push({ val: obj.value });
      else if (Array.isArray(obj.value)) out.push({ frag: obj.value.join('') });
    }
  };
  walk(node);
  return out;
};
const whereConstraints = (
  pred: unknown,
): { eq: Array<{ col: string; val: string }>; isNull: string[] } => {
  const toks = predicateTokens(pred);
  const eq: Array<{ col: string; val: string }> = [];
  const isNull: string[] = [];
  for (let i = 0; i < toks.length; i += 1) {
    if (toks[i].col === undefined) continue;
    const nxt = toks[i + 1];
    if (nxt?.frag?.includes(' is null')) {
      isNull.push(toks[i].col as string);
      i += 1;
    } else if (nxt?.frag?.includes('=')) {
      const value = toks[i + 2];
      if (value?.val !== undefined) {
        eq.push({ col: toks[i].col as string, val: value.val });
        i += 2;
      }
    }
  }
  return { eq, isNull };
};
const rowMatches = (row: Record<string, unknown>, pred: unknown): boolean => {
  const { eq, isNull } = whereConstraints(pred);
  for (const { col, val } of eq) if (row[col] !== val) return false;
  for (const col of isNull)
    if (row[col] !== null && row[col] !== undefined) return false;
  return true;
};

// Dispatch a select to its fixture queue by the table the query reads FROM,
// identified by object identity against the real drizzle tables (see the
// `from` capture in makeSelect below). The column-name heuristic that used
// to do this collides between `follows` and `reply_to` (both project
// from_id/to_id), so the getRelationships edges query and the replyTo edge
// query could not be told apart. The `drizzle:Name` symbol carries the PG
// table name.
const drizzleNameSym = Object.getOwnPropertySymbols(profiles).find(
  (s) => s.description === 'drizzle:Name',
);
const tableDisplayName = (table: unknown): string | null =>
  table && drizzleNameSym
    ? String((table as Record<PropertyKey, unknown>)[drizzleNameSym])
    : null;
// An `or(...)` composite cannot be evaluated by the flat eq/isNull matcher
// above (drizzle's or() exposes no walkable conditions array), so such
// predicates hand back the queued page unfiltered — the row set itself is the
// fixture's job. The OR composite is detected from its rendered SQL.
const pgDialect = new PgDialect();
const isCompositeOr = (pred: unknown): boolean => {
  try {
    return pgDialect.sqlToQuery(pred as never).sql.includes(' or ');
  } catch {
    return false;
  }
};

// Row fixtures carry the PG column names for the columns the `where` clauses
// filter on (so rowMatches can apply them) AND the camelCase keys the code
// projects back out (atUri, cid, fromId, ...). Both forms are needed because
// the mock returns the raw row for a real drizzle select that would project
// camelCase keys.
const profileRow = {
  // filter: did = <did>, deleted_at is null
  did: 'did:web:community.example:atproto:users:alice',
  deleted_at: null,
  // projection: id (author id for the feed query), did, handle, atHandle, body
  id: 'prof-1',
  handle: 'alice',
  atHandle: 'alice.community.example',
  body: {
    displayName: 'Alice',
    discoverable: true,
    indexable: true,
    hideSocialGraph: false,
  },
} as Record<string, unknown>;
const rootPostRow = {
  // filter: at_uri = ROOT_URI, deleted_at is null
  at_uri: 'at://did:web:community.example/app.bsky.feed.post/3root',
  deleted_at: null,
  // projection: id, atUri, cid, visibility
  id: 'post-root',
  atUri: 'at://did:web:community.example/app.bsky.feed.post/3root',
  cid: 'bafy-root',
  visibility: 'public',
} as Record<string, unknown>;
const replyPostRow = {
  // filter: id in [...], deleted_at is null
  id: 'post-reply',
  deleted_at: null,
  // projection: atUri, cid, visibility
  atUri: 'at://did:web:community.example/app.bsky.feed.post/3reply',
  cid: 'bafy-reply',
  visibility: 'public',
} as Record<string, unknown>;
const replyToRow = {
  // filter: to_id = root.id
  to_id: 'post-root',
  // projection: fromId
  fromId: 'post-reply',
} as Record<string, unknown>;

const profileRows: Array<Record<string, unknown>[]> = [];
const postRows: Array<Record<string, unknown>[]> = [];
const replyToRows: Array<Record<string, unknown>[]> = [];
const atRecordRows: Array<Record<string, unknown>[]> = [];
const followRows: Array<Record<string, unknown>[]> = [];
const limits: number[] = [];
// Round-19 item 13: count every `select()` so the social-graph / multi-actor
// reads can be pinned to a bounded query count (no per-row N+1).
let selectCalls = 0;

// Decide which fixture queue a select targets. Primary signal: the table the
// query reads FROM, captured by identity in makeSelect — the follows and
// reply_to edge tables share from_id/to_id, so a where-clause column heuristic
// cannot tell them apart (the getRelationships edges query references to_id).
// The column-name heuristic is kept only as a fallback for a select that
// resolves without a captured from().
const tableFor = (pred: unknown): string | null => {
  const cols = predicateTokens(pred)
    .map((t) => t.col)
    .filter((c): c is string => c !== undefined);
  if (cols.includes('to_id')) return 'reply_to';
  if (cols.includes('post_id')) return 'at_records';
  // The follows edges query references from_id/to_id (PG column names).
  if (cols.includes('from_id')) return 'follows';
  if (cols.includes('did')) return 'profiles';
  if (cols.some((c) => ['at_uri', 'creator_id'].includes(c))) return 'posts';
  return null;
};
const queueFor = (table: string | null): typeof profileRows =>
  table === 'profiles'
    ? profileRows
    : table === 'reply_to'
      ? replyToRows
      : table === 'at_records'
        ? atRecordRows
        : table === 'follows'
          ? followRows
          : postRows;
const makeSelect = () => {
  let wherePred: unknown = null;
  let fromTable: unknown = null;
  const resolveRows = (): Promise<Record<string, unknown>[]> => {
    if (wherePred === null) return Promise.resolve([]);
    const queue = queueFor(
      tableDisplayName(fromTable) ?? tableFor(wherePred) ?? 'posts',
    );
    const rows = queue.length ? (queue.shift() ?? []) : [];
    // An OR composite can't be evaluated by the flat eq/isNull matcher, so the
    // queued page is returned as-is (the fixture owns the row set).
    if (isCompositeOr(wherePred)) return Promise.resolve(rows);
    return Promise.resolve(rows.filter((row) => rowMatches(row, wherePred)));
  };
  const builder = {
    from: (table?: unknown) => {
      if (table !== undefined) fromTable = table;
      return builder;
    },
    innerJoin: () => builder,
    where: (pred: unknown) => {
      wherePred = pred;
      return builder;
    },
    orderBy: () => builder,
    limit: (n?: number) => {
      if (n !== undefined) limits.push(n);
      return resolveRows();
    },
    // A drizzle select is awaitable even without a terminal `limit()`: the
    // reply_to edge query in getPostThread resolves without one.
    then: (
      res: (v: Record<string, unknown>[]) => unknown,
      rej?: (e: unknown) => unknown,
    ) => resolveRows().then(res, rej),
  };
  return builder;
};

vi.mock('../db/pg/client', () => ({
  pgDb: () => ({
    select: () => {
      selectCalls += 1;
      return makeSelect();
    },
    selectDistinctOn: () => makeSelect(),
  }),
}));

// The AppView only needs findProfileByDid from ingest (actor resolution).
// Stub the whole module so its transitive imports (posts/mutations, etc.)
// never load.
const findProfileByDid = vi.fn();
vi.mock('./ingest', () => ({ findProfileByDid }));

const {
  getPostThread,
  getAuthorFeed,
  getFollows,
  getFollowers,
  getRelationships,
  getProfileViews,
} = await import('./appview');

const ACTOR_DID = 'did:web:community.example:atproto:users:alice';
const ROOT_URI = 'at://did:web:community.example/app.bsky.feed.post/3root';
const REPLY_URI = 'at://did:web:community.example/app.bsky.feed.post/3reply';

const resetState = () => {
  profileRows.length = 0;
  postRows.length = 0;
  replyToRows.length = 0;
  atRecordRows.length = 0;
  followRows.length = 0;
  limits.length = 0;
  selectCalls = 0;
  vi.clearAllMocks();
  findProfileByDid.mockResolvedValue({
    id: 'prof-1',
    did: ACTOR_DID,
    handle: 'alice',
    atHandle: 'alice.community.example',
  } as never);
};

beforeEach(resetState);

describe('query-count bounds (round-19 item 13: no N+1)', () => {
  it('getFollows resolves 100 follows in a bounded query count (not one per follow)', async () => {
    // Actor resolution (1 select) + follows edges (1 select) + target
    // profiles (1 inArray select) = 3, regardless of the follow count. The
    // pre-fix shape resolved each target profile with its own `did` lookup,
    // so 100 follows = 101 selects; the bound below pins the batched path.
    profileRows.push([profileRow]);
    followRows.push(
      Array.from({ length: 100 }, (_, i) => ({
        from_id: 'prof-1',
        toId: `t${i}`,
      })),
    );
    const follows = await getFollows(ACTOR_DID);
    expect(follows.subject?.did).toBe(ACTOR_DID);
    // The target-profiles lookup is ONE batched select (not one per follow):
    // actor (1) + follow edges (1) + target profiles (1) = 3, so 100 follows
    // still cost 3 selects. The pre-fix shape did a per-target `did` lookup,
    // which would be 101+ selects.
    expect(selectCalls).toBe(3);
  });

  it('getFollowers resolves 100 followers in a bounded query count (not one per follower)', async () => {
    // The mirror image of the getFollows bound: actor (1) + follow edges
    // (1) + ONE batched inArray select over the 100 source profiles = 3.
    profileRows.push([profileRow]);
    // The edge query filters on to_id = actor (PG column) and projects fromId.
    followRows.push(
      Array.from({ length: 100 }, (_, i) => ({
        to_id: 'prof-1',
        fromId: `s${i}`,
      })),
    );
    profileRows.push(
      Array.from({ length: 100 }, (_, i) => ({
        id: `s${i}`,
        did: `did:web:community.example:atproto:users:f${i}`,
        deleted_at: null,
        atHandle: `f${i}.community.example`,
        body: { discoverable: true, indexable: true },
      })),
    );
    const followers = await getFollowers(ACTOR_DID);
    expect(followers.subject?.did).toBe(ACTOR_DID);
    expect(followers.followers).toHaveLength(100);
    // A per-follower profile lookup would be 101+ selects; the batched
    // inArray path is exactly 3.
    expect(selectCalls).toBe(3);
  });

  it('getRelationships resolves many others in a bounded query count (not one per other)', async () => {
    const carolDid = 'did:web:community.example:atproto:users:carol';
    const daveDid = 'did:web:community.example:atproto:users:dave';
    const eveDid = 'did:web:community.example:atproto:users:eve';
    const otherRow = (id: string, did: string, handle: string) => ({
      id,
      did,
      deleted_at: null,
      handle,
      atHandle: `${handle}.community.example`,
      body: { discoverable: true, indexable: true },
    });
    // Actor view (1 select) + the batched other-views select (1, OR-free so
    // the matcher filters it) + the batched all-profiles select (1, an OR
    // composite so the mock returns the queued page unfiltered) + the batched
    // edges select (1, also an OR composite) = 4. The pre-fix shape fetched
    // each `others` entry with its own profiles select (1 per other), so 3
    // others cost 7 selects; the bound below pins the batched path.
    // profile queue (one page per profiles select, in call order):
    //   1. actor view  -> [alice]
    //   2. getProfileViews(others) -> [carol, dave, eve]  (ONE batched select)
    //   3. allProfiles -> [alice, carol, dave, eve]
    // followed by the batched edges select -> [edge-1, edge-2].
    profileRows.push([profileRow]);
    profileRows.push([
      otherRow('prof-3', carolDid, 'carol'),
      otherRow('prof-4', daveDid, 'dave'),
      otherRow('prof-5', eveDid, 'eve'),
    ]);
    profileRows.push([
      { id: 'prof-1', did: ACTOR_DID, deleted_at: null },
      { id: 'prof-3', did: carolDid, deleted_at: null },
      { id: 'prof-4', did: daveDid, deleted_at: null },
      { id: 'prof-5', did: eveDid, deleted_at: null },
    ]);
    followRows.push([
      { id: 'edge-1', fromId: 'prof-1', toId: 'prof-3' }, // alice follows carol
      { id: 'edge-2', fromId: 'prof-4', toId: 'prof-1' }, // dave follows alice
    ]);
    const rels = await getRelationships(ACTOR_DID, [carolDid, daveDid, eveDid]);
    expect(selectCalls).toBe(4);
    // The single batched edges select maps to the correct per-other URIs:
    // carol is followed by the actor, dave follows the actor, eve is off
    // graph.
    const byDid = new Map(rels.relationships.map((r) => [r.did, r]));
    expect(byDid.get(carolDid)?.following).toBe(
      `at://${ACTOR_DID}/app.bsky.graph.follow/edge-1`,
    );
    expect(byDid.get(carolDid)?.followedBy).toBeUndefined();
    expect(byDid.get(daveDid)?.followedBy).toBe(
      `at://${daveDid}/app.bsky.graph.follow/edge-2`,
    );
    expect(byDid.get(daveDid)?.following).toBeUndefined();
    expect(byDid.get(eveDid)).toEqual({
      did: eveDid,
      following: undefined,
      followedBy: undefined,
    });
  });

  it('getProfileViews resolves many actors with a single batched select', async () => {
    const bobDid = 'did:web:community.example:atproto:users:bob';
    profileRows.push([
      profileRow,
      {
        did: bobDid,
        deleted_at: null,
        id: 'prof-2',
        handle: 'bob',
        atHandle: 'bob.community.example',
        body: { discoverable: true, indexable: true },
      },
    ]);
    const views = await getProfileViews([ACTOR_DID, bobDid]);
    expect(views.map((v) => v.did).sort()).toEqual([ACTOR_DID, bobDid].sort());
    // One query for all actors, not one per actor.
    expect(selectCalls).toBe(1);
  });
});

describe('getPostThread (replies via replyTo edge)', () => {
  it('returns replies whose replyTo edge points at the root post', async () => {
    profileRows.push([profileRow]);
    // root lookup (posts, at_uri = ROOT_URI)
    postRows.push([rootPostRow]);
    // replyTo edge lookup (to_id = root id)
    replyToRows.push([replyToRow]);
    // reply post lookup (posts, in_array id)
    postRows.push([replyPostRow]);

    const thread = await getPostThread(ROOT_URI);
    expect(thread).toEqual({
      thread: {
        post: { uri: ROOT_URI, cid: 'bafy-root' },
        replies: [{ post: { uri: REPLY_URI, cid: 'bafy-reply' } }],
      },
    });
  });

  it('returns an empty thread when no replyTo edge points at the root', async () => {
    profileRows.push([profileRow]);
    postRows.push([rootPostRow]);
    replyToRows.push([]);

    const thread = await getPostThread(ROOT_URI);
    expect(thread).toEqual({
      thread: {
        post: { uri: ROOT_URI, cid: 'bafy-root' },
        replies: [],
      },
    });
  });

  it('returns null for a non-public root', async () => {
    profileRows.push([profileRow]);
    postRows.push([{ ...rootPostRow, visibility: 'local' }]);
    const thread = await getPostThread(ROOT_URI);
    expect(thread).toBeNull();
  });
});

describe('getAuthorFeed (limit clamp)', () => {
  it('clamps a negative limit to 1 before it reaches PG', async () => {
    // Profile resolution (profiles, did) + feed (posts join at_records).
    profileRows.push([profileRow]);
    postRows.push([]);
    atRecordRows.push([]);
    await getAuthorFeed(ACTOR_DID, -1);
    // profileView records its own `.limit(1)`; the feed query is the last one
    // to run. Under the old `Math.min(limit, 100)` a -1 limit reached PG as
    // `LIMIT -1`; the clamp lower bound makes it 1.
    expect(limits.at(-1)).toBe(1);
    expect(limits.every((n) => n >= 1)).toBe(true);
  });
});
