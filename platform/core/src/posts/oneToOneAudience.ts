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
 * Enforce the invariant that every 1:1 direct post reaches both
 * participants, and return the audience that should be linked for the post
 * being created.
 *
 * Inbox previews, notifications, and reply inheritance are all driven by the
 * audience edge, and leave detection is marker-free (a reply whose audience
 * lacks its author reads as "left the conversation"). A post whose audience
 * misses one participant — the one-sided "blind spot" composers produced
 * before the author-in-audience fix — therefore hides the post from one side
 * and turns its replies into phantom leaves. This re-adds the missing
 * participant:
 *
 * - a fresh root that is a pair (creator + one audience member) missing the
 *   creator gets the creator;
 * - a reply inside a 1:1 conversation gets any missing partner, except a
 *   partner who posted a leave note in the thread (a full exit stays final)
 *   and the leave note itself (empty content, author outside audience);
 * - self-DMs (1 participant), group DMs (3+), and replies whose root is not
 *   a 1:1 conversation pass through unchanged.
 *
 * It only ever adds the conversation's own participants — never anyone else —
 * and never removes existing members.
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
  // profile lacks — so the 1:1 pair check is inlined with the same
  // semantics: direct visibility, exactly two distinct participants.
  const pairIds = [
    ...new Set(
      [...root.audience.map((member) => member.id), root.creatorId].filter(
        (id): id is string => !!id,
      ),
    ),
  ];
  if (root.visibility !== 'direct' || pairIds.length !== 2) return base;
  const leavers = new Set<string>(isLeave ? [args.creator.id] : []);
  const candidates = pairIds.filter((id) => !baseIds.has(id));
  // Only walk for leavers when something is actually missing: a healthy
  // audience is returned without the extra query.
  if (candidates.length) {
    for (const id of await threadLeaverIds(db, root.id)) {
      if (pairIds.includes(id)) leavers.add(id);
    }
  }
  const missing = candidates.filter((id) => !leavers.has(id));
  if (!missing.length) return base;

  // Hydrate from the already-loaded root instead of a profile lookup: a
  // missing participant is either the creator of this post or a member of
  // the root's audience.
  const hydrate = (id: string): Profile => {
    if (id === args.creator.id) return args.creator;
    const fromAudience = root.audience.find((member) => member.id === id);
    if (fromAudience) return fromAudience;
    if (id === root.creatorId) return root.profile;
    return { id } as unknown as Profile; // unreachable: missing ⊆ pair
  };
  return [...base, ...missing.map(hydrate)];
};
