import { describe, expect, it } from 'vitest';
import type { Role } from '../../types';
import { currentRoleDefaults } from '../../types/roleDefaults';
import {
  canAccessAdminMenu,
  canAccessAdminSection,
  getVisibleAdminSections,
} from '../adminSections';

const roleWith = (add: string[]): Role =>
  ({
    key: 'test',
    displayName: 'Test',
    default: false,
    capabilities: { add, remove: [] },
  }) as Role;

describe('adminSections', () => {
  it('shows moderation when the profile can read reports', () => {
    const roles = [roleWith(['core-reports-read', 'core-local'])];
    expect(
      canAccessAdminSection(roles, {
        key: 'moderation',
        path: '/admin/moderation',
        capabilities: ['core-reports-read'],
      }),
    ).toBe(true);
    expect(canAccessAdminMenu(roles)).toBe(true);
  });

  it('shows the moderator admin sections when read capabilities are granted', () => {
    const roles = [
      roleWith([
        'core-accounts-read',
        'core-profiles-read',
        'core-groups-read',
        'core-inviteLinks-read',
        'core-reports-read',
        'core-analytics-read',
        'core-local',
      ]),
    ];
    const keys = getVisibleAdminSections(roles).map((s) => s.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        'members',
        'groups',
        'invites',
        'moderation',
        'analytics',
      ]),
    );
    expect(keys).not.toContain('backups');
    expect(keys).not.toContain('media');
    expect(keys).not.toContain('configuration');
    expect(keys).not.toContain('diagnostics');
  });

  it('does not show moderation when the profile can only update reports', () => {
    const roles = [roleWith(['core-reports-update', 'core-local'])];
    expect(getVisibleAdminSections(roles).map((s) => s.key)).not.toContain(
      'moderation',
    );
  });

  it('shows backups when the profile has the plural backup read capability', () => {
    const roles = [roleWith(['core-backups-read'])];
    expect(getVisibleAdminSections(roles).map((s) => s.key)).toContain(
      'backups',
    );
  });

  it('shows media when the profile can read stored files', () => {
    const roles = [roleWith(['core-media-read'])];
    expect(getVisibleAdminSections(roles).map((s) => s.key)).toEqual(['media']);
  });

  it('shows subscriptions when the profile can read billing', () => {
    const roles = [roleWith(['core-billing-read'])];
    expect(getVisibleAdminSections(roles).map((s) => s.key)).toContain(
      'subscriptions',
    );
    expect(
      canAccessAdminSection(roles, {
        key: 'subscriptions',
        path: '/admin/subscriptions',
        capabilities: ['core-billing-read'],
      }),
    ).toBe(true);
    expect(getVisibleAdminSections(roles).map((s) => s.path)).toContain(
      '/admin/subscriptions',
    );
  });

  it('shows all sections for the owner wildcard', () => {
    const roles = [roleWith(['*'])];
    expect(getVisibleAdminSections(roles).length).toBe(14);
  });

  it('shows subscriptions for a built-in admin with the default role', () => {
    // The admin role default must grant `core-billing-read` (issue #73
    // review S9): a freshly seeded admin otherwise keeps getting 403 on
    // /admin/subscriptions until someone edits the capability matrix.
    const admin = currentRoleDefaults.roles.find((r) => r.key === 'admin');
    if (!admin) throw new Error('missing admin default role');
    expect(
      getVisibleAdminSections([roleWith([...admin.capabilities.add])]).map(
        (s) => s.key,
      ),
    ).toContain('subscriptions');
  });

  it('shows database when the profile has core-db-access', () => {
    const roles = [roleWith(['core-db-access'])];
    expect(getVisibleAdminSections(roles).map((s) => s.key)).toContain(
      'database',
    );
  });
});
