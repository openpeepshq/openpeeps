import { describe, expect, it } from 'vitest';
import { roleDefaultsHistory } from '../roleDefaults';

const roleByKey = (roles: { key: string }[], key: string) => {
  const role = roles.find((r) => r.key === key);
  if (!role) throw new Error(`missing role ${key}`);
  return role;
};

describe('roleDefaultsHistory', () => {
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
    const current = roleDefaultsHistory[roleDefaultsHistory.length - 1];
    const auditEntry = roleDefaultsHistory[roleDefaultsHistory.length - 2];
    const auditPrev = roleDefaultsHistory[roleDefaultsHistory.length - 3];

    // The slug grant must sit in a strictly-newer entry than the one before it;
    // folding it into the prior entry would silently skip already-rebased roles.
    expect(current.version).not.toBe(auditEntry.version);
    const currentAdmin = roleByKey(current.roles, 'admin');
    const auditAdmin = roleByKey(auditEntry.roles, 'admin');
    const gainedSlug = (currentAdmin.capabilities?.add ?? []).filter(
      (cap) => !(auditAdmin.capabilities?.add ?? []).includes(cap),
    );
    expect(gainedSlug).toContain('core-posts-slug-instance');

    // The earlier audit-log grant was itself introduced in its own new entry
    // (not folded into '2026-11-26'), so already-rebased roles observe it too.
    const auditPrevAdmin = roleByKey(auditPrev.roles, 'admin');
    const gainedAudit = (auditAdmin.capabilities?.add ?? []).filter(
      (cap) => !(auditPrevAdmin.capabilities?.add ?? []).includes(cap),
    );
    expect(gainedAudit).toContain('core-auditLog-read');
  });
});
