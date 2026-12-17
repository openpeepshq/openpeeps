/** @vitest-environment jsdom */
/**
 * `AdminReports` list-render (issue #441): the user-facing deliverable of the
 * moderation-mask feature. Reported posts are wrapped in `MaskableContent`
 * (`contentType="post"`, the post id) and the "Go to post" link is gated
 * behind a confirmation dialog that navigates to the unmasked post; profile
 * reports render `ProfileReportCard` with the whole profile block (avatar,
 * identity, bio) wrapped in a single `MaskableContent`
 * (`contentType="profile"`, the profile id).
 *
 * The hooks are stubbed (`useOpenpeeps` payload, `react-router-dom`
 * navigation) and `MaskableContent` is a recording stub, so the test asserts
 * on the wiring: which content each wrapper receives and where the confirm
 * action navigates — the behavior the other tests (MaskableContent itself,
 * the reveal endpoint) do not cover. The real `routeHandleParam` and
 * capability imports load for real.
 *
 * Because the stub bypasses the mask visuals, the masked (blur/inert) state
 * and the reveal interaction for the merged profile block are covered only at
 * the component level, in `MaskableContent.test.tsx`.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  PostWithMeta,
  ProfileWithMeta,
  ReportWithMeta,
} from '@openpeepshq/common/types';
import { AdminReports } from './Reports';

const state = vi.hoisted(() => ({
  profile: undefined as ProfileWithMeta | undefined,
  reports: [] as ReportWithMeta[],
  navigate: vi.fn(),
}));

vi.mock('../../index', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    opts?.defaultValue ?? key,
  useOpenpeeps: () => ({
    openpeepsApi: {
      useProfileByHandle: () => ({
        isLoading: false,
        data: state.profile,
      }),
      admin: {
        useReportsList: () => ({ isLoading: false, data: state.reports }),
        reopenReportAction: () => vi.fn(),
        // ResolveReportModal is not rendered in these tests, but the hook is
        // referenced by the module; provide a no-op so the stub is complete.
        resolveReportAction: () => vi.fn(),
        deleteProfileAction: () => vi.fn(),
      },
      deletePostAction: () => vi.fn(),
    },
  }),
}));

vi.mock('react-router-dom', () => ({
  useNavigate: () => state.navigate,
  useParams: () => ({ handle: 'target' }),
}));

vi.mock('../../components', () => ({
  Avatar: (props: { profile: ProfileWithMeta }) =>
    createElement('span', { 'data-avatar': props.profile.id }, 'avatar'),
  ProfileName: (props: { profile: ProfileWithMeta }) =>
    createElement(
      'span',
      { 'data-profile-name': props.profile.id },
      props.profile.displayName || `@${props.profile.handle}`,
    ),
  FeedPostContent: (props: { post: PostWithMeta }) =>
    createElement('span', { 'data-feedpost': props.post.id }, 'post body'),
}));

/** Recording stub: assert which content each mask wrapper receives. */
vi.mock('../../components/admin/MaskableContent', async () => {
  const React = await import('react');
  return {
    MaskableContent: (props: {
      reportId: string;
      contentType: 'post' | 'profile';
      contentId?: string;
      children?: React.ReactNode;
    }) =>
      React.createElement(
        'div',
        {
          'data-mask': '1',
          'data-content-type': props.contentType,
          'data-report-id': props.reportId,
          'data-content-id': props.contentId ?? 'null',
        },
        props.children,
      ),
  };
});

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
    Dialog: (props: { open?: boolean; children?: React.ReactNode }) =>
      props.open ? React.createElement('div', null, props.children) : null,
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

const profileFixture = (
  overrides: Partial<ProfileWithMeta> = {},
): ProfileWithMeta =>
  ({
    id: 'profile-1',
    handle: 'target',
    type: 'local',
    displayName: 'Target',
    bio: undefined,
    createdAt: NOW,
    updatedAt: NOW,
    roles: [],
    followers: [],
    following: [],
    controllers: [],
    memberships: [],
    profileStats: { followersCount: 0, followingCount: 0 },
    blockingIds: [],
    blockedByIds: [],
    followedHashtags: [],
    ...overrides,
  }) as ProfileWithMeta;

const postFixture = (id: string): PostWithMeta =>
  ({
    id,
    type: 'note',
    profile: profileFixture({ id: 'author', handle: 'author' }),
    creatorId: 'author',
    data: { type: 'note', content: 'reported body' },
    entries: [],
    createdAt: NOW,
    updatedAt: NOW,
    visibility: 'public',
    repostCount: 0,
    replyCount: 0,
    reactions: [],
    reposts: [],
    mentions: [],
    tags: [],
    rsvps: [],
  }) as PostWithMeta;

const baseProfile = profileFixture();

const POST_REPORT: ReportWithMeta = {
  id: 'report-post',
  comment: 'spam',
  category: 'spam',
  createdAt: NOW,
  updatedAt: NOW,
  reporterProfile: profileFixture({ id: 'reporter', handle: 'reporter' }),
  reportedProfile: baseProfile,
  reportedPosts: [postFixture('post-1')],
} as ReportWithMeta;

const PROFILE_REPORT: ReportWithMeta = {
  id: 'report-profile',
  comment: 'abusive bio',
  category: 'spam',
  createdAt: NOW,
  updatedAt: NOW,
  reporterProfile: profileFixture({ id: 'reporter', handle: 'reporter' }),
  reportedProfile: profileFixture({ id: 'profile-1', bio: 'bad bio' }),
  reportedPosts: [],
} as ReportWithMeta;

const byTitle = (c: HTMLElement, title: string) =>
  c.querySelector<HTMLElement>(`button[title="${title}"]`);
/** A button whose text matches and that carries no `title` attribute. */
const byText = (c: HTMLElement, text: string) =>
  [...c.querySelectorAll('button')].find(
    (b) => b.getAttribute('title') === null && b.textContent === text,
  );

describe('AdminReports moderation mask list-render (#441)', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  const render = () => {
    act(() => {
      root?.render(createElement(AdminReports));
    });
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    state.profile = baseProfile;
    state.navigate.mockReset();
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

  it('wraps a reported post in a post-type mask and gates "Go to post" behind a confirm that navigates to the unmasked post', async () => {
    state.reports = [POST_REPORT];
    render();

    const postMasks = [
      ...container!.querySelectorAll('[data-content-type="post"]'),
    ];
    expect(postMasks).toHaveLength(1);
    expect(postMasks[0]!.getAttribute('data-report-id')).toBe('report-post');
    expect(postMasks[0]!.getAttribute('data-content-id')).toBe('post-1');
    // The post body actually renders inside the wrapper.
    expect(
      postMasks[0]!.querySelector('[data-feedpost="post-1"]'),
    ).not.toBeNull();
    // The post author's identity renders outside the post mask (masked
    // body, visible author header) — ProfileName must not leak inside it.
    // The mock renders `data-profile-name={profile.id}`, so asserting the
    // absence of the author's node pins the exact leak path the round-3/4
    // review described (a renderable ProfileName inside the mask).
    expect(
      postMasks[0]!.querySelector('[data-profile-name="author"]'),
    ).toBeNull();
    // The report-card header (date · @reporter reported) anchors inside the
    // report card; UpdatingDate is stubbed to null, leaving the reporter
    // text as the header's only rendered content. Anchor on the report
    // card's li as a whole — the header renders the reporter handle as
    // plain text, so the assertion survives a ProfileName-style refactor
    // or a class change (a class-path selector would throw via its
    // non-null assertion instead of producing a readable diff). Scoped to
    // the li so the page header cannot satisfy it.
    const reportCards = [...container!.querySelectorAll('ul > li')];
    expect(
      reportCards.some((li) => li.textContent?.includes('@reporter reported')),
    ).toBe(true);

    // "Go to post" is now a button; clicking it opens the confirm dialog
    // rather than navigating.
    const goToPost = byTitle(container!, 'Go to post')!;
    expect(goToPost).not.toBeNull();
    act(() => {
      goToPost.click();
    });
    expect(state.navigate).not.toHaveBeenCalled();
    // The confirm dialog's action button (same label, no title attr).
    const confirm = byText(container!, 'Go to post')!;
    expect(confirm).not.toBeNull();
    await act(async () => {
      confirm.click();
    });
    expect(state.navigate).toHaveBeenCalledTimes(1);
    expect(state.navigate).toHaveBeenCalledWith('/posts/post-1');
  });

  it('navigates to the repost target when the reported post is a repost', async () => {
    const reposted = postFixture('post-1');
    state.reports = [
      {
        ...POST_REPORT,
        reportedPosts: [
          { ...reposted, repost: postFixture('original-9') } as PostWithMeta,
        ],
      } as ReportWithMeta,
    ];
    render();
    act(() => {
      byTitle(container!, 'Go to post')!.click();
    });
    await act(async () => {
      byText(container!, 'Go to post')!.click();
    });
    expect(state.navigate).toHaveBeenCalledWith('/posts/original-9');
  });

  it('renders a profile report as ProfileReportCard with the whole profile block behind a single mask (profile content type, profile id)', () => {
    state.reports = [PROFILE_REPORT];
    render();

    // The initial tab is the post tab; switch to the profile tab to surface
    // the profile report.
    act(() => {
      byText(container!, 'Profile Reports')!.click();
    });

    const profileMasks = [
      ...container!.querySelectorAll('[data-content-type="profile"]'),
    ];
    // Exactly one mask wrapper — a second wrapper is the QA regression
    // (2026-12-10: the avatar wrapper's overlay overflowed the card).
    expect(profileMasks).toHaveLength(1);
    expect(profileMasks[0]!.getAttribute('data-report-id')).toBe(
      'report-profile',
    );
    expect(profileMasks[0]!.getAttribute('data-content-id')).toBe('profile-1');
    // The whole profile block — avatar, identity (ProfileName/handle) and
    // bio — is one reveal unit: a single `MaskableContent` wrapper whose
    // reveal overlay centers over the whole card instead of the avatar
    // alone (QA 2026-12-10). Asserting each element structurally inside
    // that one wrapper makes a regression that splits the mask (moving any
    // part out) fail as a readable diff.
    expect(
      profileMasks[0]!.querySelector('[data-avatar="profile-1"]'),
    ).not.toBeNull();
    expect(
      profileMasks[0]!.querySelector('[data-profile-name="profile-1"]'),
    ).not.toBeNull();
    expect(profileMasks[0]!.textContent).toContain('bad bio');
  });
});
