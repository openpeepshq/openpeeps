/** @vitest-environment jsdom */
/**
 * Pins the exported contract of `ProfileName`: a non-empty `displayName`
 * wins, and an empty/missing `displayName` falls back to `@handle`. The
 * `Reports.list.test.tsx` page test mocks this component and re-implements
 * the fallback inside the mock, so only this test exercises the real
 * component's logic.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { PublicProfile } from '@openpeepshq/common/types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ProfileName } from './ProfileName';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const makeProfile = (displayName: string | undefined, handle: string) =>
  ({
    id: `p-${handle}`,
    handle,
    displayName,
    avatar: null,
    bio: null,
  }) as unknown as PublicProfile;

describe('ProfileName display-name fallback (issue #441)', () => {
  let root: Root;
  let container: HTMLDivElement;

  const renderName = (profile: PublicProfile) => {
    act(() => {
      root.render(createElement(ProfileName, { profile }));
    });
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('renders the display name when it is set', () => {
    renderName(makeProfile('Alice', 'alice'));
    expect(container.textContent).toBe('Alice');
  });

  it('falls back to @handle when the display name is empty', () => {
    renderName(makeProfile('', 'bob'));
    expect(container.textContent).toBe('@bob');
  });

  it('falls back to @handle when the display name is undefined', () => {
    renderName(makeProfile(undefined, 'carol'));
    expect(container.textContent).toBe('@carol');
  });
});
