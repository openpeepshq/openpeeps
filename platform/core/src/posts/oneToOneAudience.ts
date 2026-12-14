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
 * Normalize the audience of a direct post against the conversation it
 * belongs to, and return the audience that should be linked for the post
 * being created.
 *
 * Inbox previews, notifications, and reply inheritance are all driven by the
 * audience edge, and leave detection is marker-free (a reply whose audience
 * lacks its author reads as "left the conversation"). Two shapes break that
 * system: one-sided edges from pre-fix composers hide the post from one side
 * and turn replies into phantom leaves, and a stale client audience re-adds
 * participants who already left the conversation. This rebuilds the reply
 * audience from the conversation's own membership:
 *
 * - a fresh root defines its own conversation: creator plus the selected
 *   audience. Only an exact pair is a 1:1 conversation; a missing member can
 *   only be the creator (no thread history to check — a new root starts a
 *   new conversation);
 * - a reply inside a direct conversation (pair or group) is rebuilt from the
 *   root's participant set: the incoming audience is intersected with it,
 *   missing participants are re-added, and everyone who posted a leave note
 *   in the thread is excluded — a full exit stays final no matter how many
 *   messages were posted since, and no matter what audience a client sends.
 *   The leave note itself keeps its author out of its own audience (its
 *   empty content is the leave marker) or it would stop being recognized as
 *   a leave everywhere;
 * - self-DMs and replies whose root is not a direct post pass through
 *   unchanged.
 *
 * It only ever includes the conversation's own participants (plus the
 * creator of the post, who may be a third-party replier) — never anyone
 * else.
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
  // profile lacks — so the participant check is inlined with the same
  // semantics: direct visibility, two or more distinct participants.
  const participants = [
    ...new Set(
      [...root.audience.map((member) => member.id), root.creatorId].filter(
        (id): id is string => !!id,
      ),
    ),
  ];
  if (root.visibility !== 'direct' || participants.length < 2) return base;

  // The leave note itself keeps its author out of its own audience: the
  // empty content + missing author edge is the marker-free leave shape that
  // leave detection (isConversationLeavePost, threadLeaverIds) keys on.
  const leavers = new Set<string>(isLeave ? [args.creator.id] : []);
  for (const id of await threadLeaverIds(db, root.id)) {
    if (participants.includes(id)) leavers.add(id);
  }
  const memberIds = new Set(participants);
  // Keep only current participants, drop everyone who left, and heal
  // one-sided pre-fix edges by re-adding missing members. Group replies get
  // the same treatment as pairs: a stale client list never wins over the
  // conversation's membership.
  const kept = base.filter(
    (member) => memberIds.has(member.id) && !leavers.has(member.id),
  );
  const missing = participants.filter(
    (id) => !baseIds.has(id) && !leavers.has(id),
  );

  // Hydrate from the already-loaded root instead of a profile lookup: a
  // missing participant is either the creator of this post or a member of
  // the root's audience.
  const hydrate = (id: string): Profile => {
    if (id === args.creator.id) return args.creator;
    const fromAudience = root.audience.find((member) => member.id === id);
    if (fromAudience) return fromAudience;
    if (id === root.creatorId) return root.profile;
    return { id } as unknown as Profile; // unreachable: missing ⊆ participants
  };
  const out = [...kept];
  const outIds = new Set(out.map((member) => member.id));
  if (!outIds.has(args.creator.id) && !leavers.has(args.creator.id)) {
    out.push(args.creator);
    outIds.add(args.creator.id);
  }
  for (const id of missing) {
    if (!outIds.has(id)) {
      out.push(hydrate(id));
      outIds.add(id);
    }
  }
  return out;
};
