import { sql } from 'drizzle-orm';
import type { DbPost, Profile } from '@openpeepshq/common/types';
import type { PgDb } from '../db/pg/client';
import { findReplyRootId } from './activity';
import { postsMapping } from './mapping';

type ExecuteResult = { rows: Record<string, unknown>[] };

/**
 * Distinct authors of the leave notes in the thread rooted at `rootId`:
 * contentless direct replies that leave their author out of the audience —
 * the marker-free leave shape (see isConversationLeavePost). The leave note
 * is the only record that a participant fully exited the conversation.
 *
 * The 64-hop depth cap is a deliberate *cost* bound, not a claim that
 * threads are shallow: a conversation of N replies chains to depth N−1, so
 * a leave note deeper than the cap is missed by this walk. Replies that
 * carry no audience of their own inherit an already-leaver-free audience
 * from their healed parent, but that inheritance does not cover a
 * client-supplied stale audience — a stale payload replying below the cap
 * re-admits the leaver at any depth, which is the residual exposure. 64 is
 * cheap enough to run on every direct reply without a visible latency step;
 * we deliberately keep the 64 bound rather than the 9999 the read-side walks
 * (leaveConversation and the conversation leaf walks) use: this runs per
 * message send on the hot path, so a 9999-deep full-table walk there is
 * cost with no correctness gain. If per-reply cost ever matters, fix it
 * with a persisted leaver-mark on the root (e.g. a leave-count column),
 * not by raising this cap or by a set-equality shortcut.
 */
const threadLeaverIds = async (db: PgDb, rootId: string): Promise<string[]> => {
  const result = (await db.execute(sql`
    WITH RECURSIVE thread AS (
      SELECT ${rootId}::text AS node_id, 0 AS depth
      UNION ALL
      SELECT rt.from_id::text, thread.depth + 1
      FROM reply_to rt
      INNER JOIN thread ON rt.to_id = thread.node_id
      WHERE thread.depth < 64
    )
    SELECT DISTINCT p.creator_id
    FROM thread t
    INNER JOIN posts p ON p.id::text = t.node_id
    WHERE p.deleted_at IS NULL
      AND p.visibility = 'direct'
      AND p.in_reply_to_uri IS NOT NULL
      AND (p.body ->> 'content' IS NULL OR p.body ->> 'content' = '')
      AND NOT EXISTS (
        SELECT 1 FROM audience a
        WHERE a.from_id = t.node_id AND a.to_id = p.creator_id
      )
  `)) as unknown as ExecuteResult;
  return result.rows.map((row) => row.creator_id as string);
};

/**
 * Rebuild the audience of a direct post from the conversation it lives in,
 * and return the audience that should be linked for the post being created.
 *
 * Inbox previews, notifications, and reply inheritance are all driven by the
 * audience edge, and leave detection is marker-free (a reply whose audience
 * lacks its author reads as "left the conversation"). A post whose audience
 * misses one participant — the one-sided "blind spot" composers produced
 * before the author-in-audience fix — therefore hides the post from one side
 * and turns its replies into phantom leaves. A stale client audience that
 * names someone who already left would do the opposite: pull the leaver
 * back into the conversation. This resolves both directions:
 *
 * - a fresh root that is a pair (creator + one audience member) missing the
 *   creator gets the creator;
 * - a reply inside a direct conversation (pair or group) is rebuilt from the
 *   root's participant set: the incoming audience is intersected with it,
 *   missing participants are re-added, and anyone who posted a leave note in
 *   the thread is subtracted (a full exit stays final). The leave note
 *   itself (empty content, author outside audience) keeps that shape;
 * - self-DMs (1 participant) and replies whose root is not a direct
 *   conversation pass through unchanged.
 *
 * It only ever touches the conversation's own participants — never anyone
 * else — so the incoming audience can never expand or fabricate membership.
 */
export const resolveOneToOneAudience = async (
  db: PgDb,
  args: {
    creator: Profile;
    baseAudience: Profile[] | null | undefined;
    inReplyToId?: string | null;
    repliedToPost: DbPost | null | undefined;
    content: string;
  },
): Promise<Profile[]> => {
  const base = args.baseAudience ?? [];
  const baseIds = new Set(base.map((member) => member.id));
  // The marker-free leave shape: a reply with no visible content that leaves
  // its author out of the audience. Real messages always carry content (the
  // composer and write endpoints reject empty ones), so only the system
  // "left" note (see leaveConversation) matches.
  const isLeave =
    !!args.inReplyToId && !baseIds.has(args.creator.id) && args.content === '';

  if (!args.inReplyToId || !args.repliedToPost) {
    // A fresh root defines its own conversation: creator plus the selected
    // audience. Only an exact pair is a 1:1 conversation; a missing member
    // can only be the creator (no thread history to check — a new root
    // starts a new conversation).
    const pairIds = new Set([args.creator.id, ...baseIds]);
    if (pairIds.size !== 2) return base;
    return baseIds.has(args.creator.id) ? base : [...base, args.creator];
  }

  // The conversation is defined by the thread's root, not by this reply.
  const rootId = await findReplyRootId(db, args.repliedToPost.id);
  const root =
    rootId === args.repliedToPost.id
      ? args.repliedToPost
      : await postsMapping.find(db, rootId);
  if (!root) return base;
  // isOneToOneDm/participantIds expect the public post shape — their profile
  // type requires public-only fields (memberships) the hydrated DbPost
  // profile lacks — so the conversation check is inlined with the same
  // semantics: direct visibility, at least two distinct participants.
  const participants = [
    ...new Set(
      [...root.audience.map((member) => member.id), root.creatorId].filter(
        (id): id is string => !!id,
      ),
    ),
  ];
  if (root.visibility !== 'direct' || participants.length < 2) return base;
  const participantIds = new Set(participants);

  // Leaver walk on every direct reply — threadLeaverIds's docstring holds
  // the cost bound and why no set-equality fast path is sound.
  const leavers = new Set<string>(isLeave ? [args.creator.id] : []);
  for (const id of await threadLeaverIds(db, root.id)) {
    if (participantIds.has(id)) leavers.add(id);
  }

  // One membership rule for dropped/kept/reAdded: a member stays iff they
  // are a root participant and have not left the conversation. Order is
  // cosmetic (audience edges are a set): kept, re-added, creator.
  const inMembership = (m: { id: string }) =>
    participantIds.has(m.id) && !leavers.has(m.id);
  const dropped =
    base.some((member) => !inMembership(member)) ||
    participants.some((id) => !baseIds.has(id) && inMembership({ id }));
  if (!dropped) return base;

  const kept = base.filter(inMembership);
  const reAdded = participants
    .filter((id) => !baseIds.has(id) && inMembership({ id }))
    .map((id) => {
      if (id === args.creator.id) return args.creator;
      const fromAudience = root.audience.find((member) => member.id === id);
      if (fromAudience) return fromAudience;
      return root.profile; // id === root.creatorId
    });
  const keptOrAddedIds = new Set([...kept, ...reAdded].map((m) => m.id));
  const creator =
    keptOrAddedIds.has(args.creator.id) || leavers.has(args.creator.id)
      ? []
      : [args.creator];
  return [...kept, ...reAdded, ...creator];
};
