/** @vitest-environment jsdom */
/**
 * Capability gating on `ResolveReportModal` (issue #1761): the modal offers
 * "Delete Post" / "Delete Profile" only when the caller can actually perform
 * them, while "Just close it" is always available.
 *
 * The capability helpers (`checkPostCapabilities` / `checkRoleCapabilities`
 * from `@openpeepshq/common/lib`) are exercised **for real** — only the
 * React hooks (auth data, current profile, instance capabilities) and the
 * API actions are stubbed. So the identity's roles flow into the real
 * verdicts and drive which options are offered; a wrong role shape or a
 * mis-wired capability would flip an assertion. The capability-decision logic
 * itself is additionally pinned in
 * `platform/common/src/lib/__tests__/capabilitiesHelpers.test.ts`.
 *
 * Verdict semantics pinned here (verified against the real helpers): for a
 * **public** post `checkPostCapabilities` does *not* consult the viewer's
 * instance roles (public posts grant only read caps), so a default Moderator
 * is NOT offered Delete Post — the exact 403 the issue reported. For a
 * **local** post the instance role caps apply, so the same Moderator IS
 * offered Delete Post.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultRoles } from '@openpeepshq/common';
import type {
  AuthorizationData,
  CapabilitiesConfig,
  PostWithMeta,
  ProfileWithMeta,
  ReportWithMeta,
  Role,
  Scope,
} from '@openpeepshq/common/types';
import { ResolveReportModal } from './Reports';

const state = vi.hoisted(() => ({
  me: undefined as ProfileWithMeta | undefined,
  authData: {
    profile: undefined as ProfileWithMeta | undefined,
    scopes: [] as Scope[],
  },
  capsConfig: {} as CapabilitiesConfig,
  deletePost: vi.fn(),
  deleteProfile: vi.fn(),
  resolveReport: vi.fn(),
  onClose: vi.fn(),
  seq: [] as string[],
}));

vi.mock('../../index', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    opts?.defaultValue ?? key,
  useOpenpeeps: () => ({
    openpeepsApi: {
      admin: {
        resolveReportAction: () => state.resolveReport,
        deleteProfileAction: () => state.deleteProfile,
      },
      deletePostAction: () => state.deletePost,
    },
  }),
}));

vi.mock('../../components/layout/IdentityContext', () => ({
  useCurrentProfile: () => state.me,
  useAuthData: () => state.authData,
}));

vi.mock('../../components/server-data', () => ({
  useCapabilities: () => state.capsConfig,
}));

vi.mock('../../components', () => ({
  Avatar: () => null,
  FeedPostContent: () => null,
}));

vi.mock('@openpeepshq/react-ui', async () => {
  const React = await import('react');
  const Actions = (props: {
    cancelLabel?: string;
    actionLabel?: string;
    onCancel?: () => void;
    onAction?: () => void;
  }) =>
    React.createElement(
      'div',
      null,
      React.createElement(
        'button',
        { type: 'button', onClick: props.onCancel },
        props.cancelLabel,
      ),
      React.createElement(
        'button',
        { type: 'button', onClick: props.onAction },
        props.actionLabel,
      ),
    );
  return {
    Button: (props: {
      title?: string;
      children?: React.ReactNode;
      action?: () => void;
    }) =>
      React.createElement(
        'button',
        { type: 'button', title: props.title, onClick: props.action },
        props.children,
      ),
    Dialog: (props: { children?: React.ReactNode }) =>
      React.createElement('div', null, props.children),
    DialogActions: Actions,
    DialogContent: (props: { children?: React.ReactNode }) =>
      React.createElement('div', null, props.children),
    DialogHeader: (props: { children?: React.ReactNode }) =>
      React.createElement('div', null, props.children),
    DialogTitle: (props: { children?: React.ReactNode }) =>
      React.createElement('h2', null, props.children),
    LoadingSpinner: () => null,
    UpdatingDate: () => null,
  };
});

const NOW = '2026-03-01T00:00:00.000Z';

/** Minimal profile matching `ProfileWithMeta` (the modal only reads `id`/`roles`). */
const profile = (
  id: string,
  handle: string,
  roles: Role[] = [],
): ProfileWithMeta =>
  ({
    id,
    handle,
    type: 'local',
    createdAt: NOW,
    updatedAt: NOW,
    roles,
    followers: [],
    following: [],
    controllers: [],
    memberships: [],
    profileStats: { followersCount: 0, followingCount: 0 },
    blockingIds: [],
    blockedByIds: [],
    followedHashtags: [],
  }) as ProfileWithMeta;

/** Minimal post matching `PostWithMeta` (the modal reads `id`/`visibility`). */
const post = (
  id: string,
  handle: string,
  visibility: 'public' | 'local',
): PostWithMeta =>
  ({
    id,
    type: 'note',
    profile: profile(id + '-author', handle),
    creatorId: id + '-author',
    data: { type: 'note', content: 'reported' },
    entries: [],
    createdAt: NOW,
    updatedAt: NOW,
    visibility,
    repostCount: 0,
    replyCount: 0,
    reactions: [],
    reposts: [],
    mentions: [],
    tags: [],
    rsvps: [],
  }) as PostWithMeta;

/** A builtin instance role, lifted to a full `Role` (model base fields added). */
const toRole = (key: string): Role =>
  ({
    ...defaultRoles.find((r) => r.key === key)!,
    id: '00000000-0000-0000-0000-000000000001',
    createdAt: NOW,
    updatedAt: NOW,
  }) as Role;

/** Default Moderator — has `core-posts-delete`, not `core-profiles-delete`. */
const moderatorRole = toRole('moderator');
/** Owner — `*` grants post delete; `core-profiles-delete` added explicitly. */
const ownerRole: Role = {
  ...toRole('owner'),
  capabilities: {
    add: ['*', 'core-profiles-delete'],
    remove: [],
  },
};

/**
 * A realistic instance capabilities config mirroring the default: the
 * `local` relationship grants the read/interaction caps (not `core-posts-*`),
 * so a **public** post stays read-only for the viewer. The `profile` section
 * is present (and empty) because `checkPostCapabilities` reads it for the
 * post author's relationship. For a **local** post the viewer's own role caps
 * are additionally merged in, which is where a Moderator's `core-posts-delete`
 * applies.
 */
const CFG = {
  post: {
    local: {
      add: [
        'core-posts-read',
        'core-posts-vote',
        'core-posts-react',
        'core-posts-rsvp',
        'core-posts-reply',
      ],
    },
  },
  profile: {},
} as unknown as CapabilitiesConfig;

/** A write scope over posts — what a signed-in local user carries for writes. */
const WRITE_POST_SCOPE: Scope = {
  scopeLevel: 'write',
  resource: { type: 'posts', id: '*' },
};

const publicPost = post(
  '00000000-0000-2000-8000-000000000003',
  'author',
  'public',
);
const localPost = post(
  '00000000-0000-2000-8000-000000000003',
  'author',
  'local',
);

const reporter = profile('00000000-0000-3000-8000-000000000004', 'reporter');
const target = profile('00000000-0000-3000-8000-000000000005', 'target');
const reportBase: Omit<ReportWithMeta, 'reportedPosts'> = {
  id: '00000000-0000-1000-8000-000000000001',
  comment: 'spam',
  category: 'spam',
  createdAt: NOW,
  updatedAt: NOW,
  reporterProfile: reporter,
  reportedProfile: target,
};

/** A post report on a **public** post (the shape the issue reported). */
const REPORT: ReportWithMeta = {
  ...reportBase,
  reportedPosts: [publicPost],
};
/** A post report on a **local** post (instance role caps apply). */
const LOCAL_REPORT: ReportWithMeta = {
  ...reportBase,
  reportedPosts: [localPost],
};

const titles = (c: HTMLElement) =>
  [...c.querySelectorAll('button')].map((b) => b.getAttribute('title'));
const byTitle = (c: HTMLElement, title: string) =>
  c.querySelector<HTMLElement>(`button[title="${title}"]`);
const byText = (c: HTMLElement, text: string) =>
  [...c.querySelectorAll('button')].find((b) => b.textContent === text);

describe('ResolveReportModal capability gating (#1761)', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  const render = (report: ReportWithMeta) => {
    act(() => {
      root?.render(
        createElement(ResolveReportModal, {
          report,
          onClose: () => state.onClose(),
        }),
      );
    });
  };

  /** Wire the stubbed hooks to a real identity + scope + config, then render. */
  const setup = ({
    report,
    roles,
    config = CFG,
  }: {
    report: ReportWithMeta;
    roles: Role[];
    config?: CapabilitiesConfig;
  }) => {
    state.me = profile('me', 'me', roles);
    state.authData = {
      profile: state.me,
      scopes: [WRITE_POST_SCOPE],
    } satisfies AuthorizationData;
    state.capsConfig = config;
    render(report);
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    state.deletePost.mockReset();
    state.deleteProfile.mockReset();
    state.resolveReport.mockReset();
    state.onClose.mockReset();
    state.seq = [];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
    root = undefined;
    container = undefined;
  });

  it('default Moderator on a public post: the real check does not grant delete (the reported 403), so Delete Post is not offered', () => {
    setup({ report: REPORT, roles: [moderatorRole] });
    const t = titles(container!);
    expect(t).not.toContain('Delete Post');
    expect(t).not.toContain('Delete Profile');
    expect(t).toContain('Just close it');
  });

  it('default Moderator on a local post: the viewer role caps are consulted, the real check grants it, so Delete Post is offered', () => {
    setup({ report: LOCAL_REPORT, roles: [moderatorRole] });
    const t = titles(container!);
    expect(t).toContain('Delete Post');
    expect(t).not.toContain('Delete Profile');
    expect(t).toContain('Just close it');
  });

  it('Owner (role with core-profiles-delete) on a local post: both destructive options are offered via the real role check', () => {
    setup({ report: LOCAL_REPORT, roles: [ownerRole] });
    const t = titles(container!);
    expect(t).toContain('Delete Post');
    expect(t).toContain('Delete Profile');
    expect(t).toContain('Just close it');
  });

  it('Delete Post → confirm: invokes deletePost then resolveReport({resolution: remove}) in that order and closes the report', async () => {
    setup({ report: LOCAL_REPORT, roles: [ownerRole] });
    state.deletePost.mockImplementation(() => {
      state.seq.push('deletePost');
      return Promise.resolve();
    });
    state.resolveReport.mockImplementation(() => {
      state.seq.push('resolveReport');
      return Promise.resolve();
    });

    act(() => {
      byTitle(container!, 'Delete Post')!.click();
    });
    await act(async () => {
      byText(container!, 'Yes, delete it')!.click();
    });

    expect(state.deletePost).toHaveBeenCalledWith({ id: localPost.id });
    expect(state.resolveReport).toHaveBeenCalledWith({ resolution: 'remove' });
    expect(state.seq).toEqual(['deletePost', 'resolveReport']);
    expect(state.onClose).toHaveBeenCalledTimes(1);
  });

  it('delete fails: resolveReport is not called and the report stays open', async () => {
    setup({ report: LOCAL_REPORT, roles: [ownerRole] });
    state.deletePost.mockImplementation(() => {
      state.seq.push('deletePost');
      return Promise.reject(new Error('boom'));
    });

    act(() => {
      byTitle(container!, 'Delete Post')!.click();
    });
    await act(async () => {
      byText(container!, 'Yes, delete it')!.click();
    });

    expect(state.resolveReport).not.toHaveBeenCalled();
    expect(state.onClose).not.toHaveBeenCalled();
    expect(container!.textContent).toContain('boom');
  });
});
