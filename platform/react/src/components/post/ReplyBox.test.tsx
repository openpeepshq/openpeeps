/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicPost } from '@openpeepshq/common/types';
import { ReplyBox } from './ReplyBox';

const openReply = vi.fn();
const openSignUpLogin = vi.fn();
// Drives getPostActionAvailability, so the test controls the canReply gate
// that the Reply footer button (useFeedPostActions) is built on.
const availability = vi.hoisted(
  (): {
    canReply: boolean;
    get: () => { canReply: boolean };
  } => ({
    canReply: true,
    get: () => ({ canReply: availability.canReply }),
  }),
);

vi.mock('@openpeepshq/common', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@openpeepshq/common')>();
  return {
    ...actual,
    // Drives the canReply gate that the Reply footer button is built on.
    getPostActionAvailability: () => availability.get(),
  };
});

vi.mock('../../i18n', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    opts?.defaultValue ?? key,
}));

vi.mock('../layout/IdentityContext', () => ({
  useAuthData: () => ({ profile: { id: 'me' }, scopes: [] }),
  useCurrentProfile: () => ({ id: 'me', displayName: 'Me', handle: 'me' }),
}));

vi.mock('../server-data', () => ({
  useCapabilities: () => ({}),
}));

vi.mock('./post-form/ReplyModalContext', () => ({
  useReplyModal: () => ({ openReply }),
}));

vi.mock('../accounts/SignUpLoginModalContext', () => ({
  useSignUpLoginModal: () => ({ openSignUpLogin }),
}));

vi.mock('../profile', () => ({
  Avatar: () => null,
}));

const post = {
  id: 'post-1',
  visibility: 'public',
  groupId: null,
  audience: null,
} as unknown as PublicPost;

describe('ReplyBox', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  const render = () => {
    act(() => {
      root?.render(createElement(ReplyBox, { post }));
    });
  };

  const box = () => container!.querySelector('button') as HTMLButtonElement;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    openReply.mockClear();
    openSignUpLogin.mockClear();
    availability.canReply = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
  });

  it('lets a viewer who can reply open the composer', () => {
    availability.canReply = true;
    render();
    expect(box().disabled).toBe(false);
    act(() => {
      box().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(openReply).toHaveBeenCalledTimes(1);
  });

  it('disables the box and never opens the composer when canReply is false', () => {
    // Regression: #1769 — the Reply footer button was disabled but the
    // "Add a reply…" box still opened the composer and could post.
    availability.canReply = false;
    render();
    expect(box().disabled).toBe(true);
    act(() => {
      box().click();
    });
    expect(openReply).not.toHaveBeenCalled();
  });
});
