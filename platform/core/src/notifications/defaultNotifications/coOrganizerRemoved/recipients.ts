/**
 * Co-organizer ids that should get a "removed" notification: those in
 * `previous` that are no longer in `next`, excluding the acting profile
 * (`actorId` — the profile whose `updatePost` call produced this change).
 * Excluding the actor (not just the event organizer) is what keeps a
 * co-organizer who steps down from receiving a "you were removed"
 * notification about their own action.
 */
export const coOrganizersRemovedToNotify = (
  previousIds: readonly string[],
  nextIds: string[] | undefined,
  actorId: string,
): string[] => {
  const keep = new Set(nextIds ?? []);
  return [...new Set(previousIds)].filter(
    (id) => id && id !== actorId && !keep.has(id),
  );
};
