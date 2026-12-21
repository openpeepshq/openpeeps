/**
 * Moderator ids that should hear about a report event: every profile holding
 * `core-reports-read` through an instance role, minus the excluded profile.
 *
 * `listProfilesWithCapabilities` resolves the role graph (including the
 * `*`/`core-reports-*` wildcards admin and owner roles carry), so custom
 * roles granted `core-reports-read` are picked up automatically; it matches
 * on instance-role capabilities only, not the `report:` relation scope the
 * reporter gets on their own report.
 */
export const moderatorsToNotify = (
  moderatorIds: readonly string[],
  excludedId?: string,
): string[] => {
  const skip = new Set(excludedId ? [excludedId] : []);
  return [...new Set(moderatorIds)].filter((id) => id && !skip.has(id));
};
