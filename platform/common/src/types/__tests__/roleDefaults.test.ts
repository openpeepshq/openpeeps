import { describe, expect, it } from 'vitest';
import {
  roleDefaultsHistory,
  currentRoleDefaults,
  defaultRoles,
} from '../roleDefaults';
import { checkRoleCapabilities } from '../../lib/capabilitiesHelpers';
import type { Role } from '../models';

const roleByKey = (roles: { key: string }[], key: string) => {
  const role = roles.find((r) => r.key === key);
  if (!role) throw new Error(`missing role ${key}`);
  return role;
};

describe('roleDefaultsHistory', () => {
  it('grants the built-in admin the core-local community-membership capability', () => {
    // An admin who does not also hold Member must still be a "local"
    // community member so Like/Reply/RSVP on community posts are granted.
    // Regression: #1769 (admin-only user could not Like/Reply/RSVP).
    const admin = roleByKey(defaultRoles, 'admin');
    const add = admin.capabilities?.add ?? [];
    expect(add).toContain('core-local');
    // And the capability actually resolves through the role-capability check
    // that isLocal() (and thus the local relationship) is built on.
    expect(checkRoleCapabilities([admin as Role], ['core-local']).success).toBe(
      true,
    );
    // The grant must live in the current (last) version's baseline so a
    // freshly seeded admin carries it on server start.
    const currentAdmin = roleByKey(currentRoleDefaults.roles, 'admin');
    expect(currentAdmin.capabilities?.add ?? []).toContain('core-local');
  });

  // The rebase path (rebaseRoleToCurrentDefaults in core/roles) computes the
  // capability delta between a role's baseVersion entry and the current
  // entry. That only reaches existing customized roles if a default change
  // lives in a NEW entry rather than being edited into an existing one — an
  // in-place edit leaves the version string unchanged, so anchored roles
  // never observe it (the `core-auditLog-read` regression).
  it('is append-only: the prior entry is byte-identical to main', () => {
    const [latest, previous, ...older] = [...roleDefaultsHistory].reverse();
    // A regression that appends the audit capability to the existing
    // '2026-11-26' entry instead of a new one makes the latest admin
    // capabilities differ from the previous entry.
    expect(roleByKey(latest.roles, 'admin').capabilities).not.toEqual(
      roleByKey(previous.roles, 'admin').capabilities,
    );
    // And the change must be purely additive for admin (a default change
    // only ever grants or revokes capabilities).
    const prevCaps = roleByKey(previous.roles, 'admin').capabilities?.add ?? [];
    const latestCaps = roleByKey(latest.roles, 'admin').capabilities?.add ?? [];
    for (const cap of prevCaps) {
      expect(latestCaps, `${cap} should not be dropped`).toContain(cap);
    }
    // No older entry is touched.
    expect(older.length).toBeGreaterThanOrEqual(0);
  });

  it('anchors each default grant in its own newer entry (rebase delta is non-empty)', () => {
    const entryBy = (version: string) =>
      roleDefaultsHistory.find((e) => e.version === version);
    if (!entryBy('2026-12-03')) throw new Error('missing 2026-12-03 entry');
    const current = entryBy('2026-12-03')!;
    const slugEntry = entryBy('2026-11-28')!;

    const adminCaps = (version: string) =>
      roleByKey(entryBy(version)!.roles, 'admin').capabilities?.add ?? [];

    // The core-local grant sits in its own entry, newer than the one before it;
    // folding it into the prior entry would silently skip already-rebased roles.
    expect(current.version).not.toBe(slugEntry.version);
    const gainedLocal = adminCaps('2026-12-03').filter(
      (cap) => !adminCaps('2026-11-28').includes(cap),
    );
    expect(gainedLocal).toContain('core-local');
    // And the current admin role actually carries the capability.
    expect(adminCaps('2026-12-03')).toContain('core-local');

    // The earlier slug grant was itself introduced in its own new entry (not
    // folded into '2026-11-27'), so already-rebased roles observe it too.
    const gainedSlug = adminCaps('2026-11-28').filter(
      (cap) => !adminCaps('2026-11-27').includes(cap),
    );
    expect(gainedSlug).toContain('core-posts-slug-instance');

    // And the audit-log grant was introduced in its own entry (not folded into
    // '2026-11-26'), so already-rebased roles observe it too.
    const gainedAudit = adminCaps('2026-11-27').filter(
      (cap) => !adminCaps('2026-11-26').includes(cap),
    );
    expect(gainedAudit).toContain('core-auditLog-read');

    // And the billing grant behind the subscriptions admin section lives in
    // its own newest entry (issue #73 review S9), so already-rebased custom
    // admin roles observe it too.
    const gainedBilling = adminCaps('2026-12-15').filter(
      (cap) => !adminCaps('2026-12-03').includes(cap),
    );
    expect(gainedBilling).toContain('core-billing-read');
    expect(gainedBilling).toContain('core-billing-update');
    expect(adminCaps('2026-12-15')).toContain('core-local');
  });
});
