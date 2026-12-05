/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportWithMeta } from '@openpeepshq/common/types';
import { ResolveReportModal } from './Reports';

const state = vi.hoisted(() => ({
  canDeletePost: true,
  canDeleteProfile: true,
  roles: [
    { id: 'mod', name: 'Moderator', capabilities: ['core-posts-delete'] },
  ] as {
    id: string;
    name: string;
    capabilities: string[];
  }[],
}));

vi.mock('../../index', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    opts?.defaultValue ?? key,
  useOpenpeeps: () => ({
    openpeepsApi: {
      admin: {
        resolveReportAction: () => vi.fn(),
        deleteProfileAction: () => vi.fn(),
      },
      deletePostAction: () => vi.fn(),
    },
  }),
}));

vi.mock('@openpeepshq/common/lib', () => ({
  checkPostCapabilities: () => ({ success: state.canDeletePost }),
  checkRoleCapabilities: () => ({ success: state.canDeleteProfile }),
}));

vi.mock('../../components/layout/IdentityContext', () => ({
  useCurrentProfile: () => ({ id: 'me-1', roles: state.roles }),
  useAuthData: () => ({ profile: { id: 'me-1' }, scopes: [] }),
}));

vi.mock('../../components/server-data', () => ({
  useCapabilities: () => [],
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
    Button: (props: { title?: string; children?: React.ReactNode }) =>
      React.createElement(
        'button',
        { type: 'button', title: props.title },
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

const REPORT: ReportWithMeta = {
  id: 'report-1',
  reportedProfile: { id: 'profile-1', handle: 'target' },
  reportedPosts: [
    {
      id: 'post-1',
      data: { type: 'note', content: 'reported' },
      profile: { id: 'author-1', handle: 'author' },
      visibility: 'public',
    },
  ],
} as never;

const optionsTitles = (container: HTMLDivElement) =>
  [...container.querySelectorAll('button')].map((b) => b.getAttribute('title'));

describe('ResolveReportModal capability gating (#1761)', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  const render = () => {
    act(() => {
      root?.render(
        createElement(ResolveReportModal, {
          report: REPORT,
          onClose: () => {},
        }),
      );
    });
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    state.canDeletePost = true;
    state.canDeleteProfile = true;
    state.roles = [
      { id: 'mod', name: 'Moderator', capabilities: ['core-posts-delete'] },
    ];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    render();
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
    root = undefined;
    container = undefined;
  });

  it('default Moderator (core-posts-delete, no core-profiles-delete): offers Delete Post but not Delete Profile', () => {
    state.canDeleteProfile = false;
    render();
    const titles = optionsTitles(container!);
    expect(titles).toContain('Delete Post');
    expect(titles).not.toContain('Delete Profile');
    expect(titles).toContain('Just close it');
  });

  it('Moderator without core-posts-delete: offers neither Delete Post nor Delete Profile', () => {
    state.canDeletePost = false;
    state.canDeleteProfile = false;
    render();
    const titles = optionsTitles(container!);
    expect(titles).not.toContain('Delete Post');
    expect(titles).not.toContain('Delete Profile');
    expect(titles).toContain('Just close it');
  });

  it('Owner (both caps): offers all three options', () => {
    const titles = optionsTitles(container!);
    expect(titles).toContain('Delete Post');
    expect(titles).toContain('Delete Profile');
    expect(titles).toContain('Just close it');
  });
});
