/**
 * useFirstFrameRecovery: a remote video publication that puts no real frame
 * on screen within the timeout is re-subscribed (unsubscribe, gap,
 * subscribe), a bounded number of times per publication, and never once a
 * real frame has rendered, while muted, or while adaptive stream has paused
 * it.
 */
import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import type { RemoteTrackPublication } from 'livekit-client';
import {
  FIRST_FRAME_TIMEOUT_MS,
  MAX_RECOVERY_ATTEMPTS,
  RESUBSCRIBE_GAP_MS,
  useFirstFrameRecovery,
} from './useFirstFrameRecovery';

type FakePublication = {
  track?: object;
  isMuted: boolean;
  isEnabled: boolean;
  setSubscribed: jest.Mock;
};

const fakePublication = (
  overrides: Partial<FakePublication> = {}
): FakePublication => ({
  track: {},
  isMuted: false,
  isEnabled: true,
  setSubscribed: jest.fn(),
  ...overrides,
});

const renderHook = (initial?: FakePublication) => {
  let publication = initial;
  let result!: ReturnType<typeof useFirstFrameRecovery>;
  const Probe = () => {
    result = useFirstFrameRecovery(
      publication as unknown as RemoteTrackPublication
    );
    return null;
  };
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(Probe));
  });
  return {
    frame: (width: number, height: number) =>
      act(() => result.onDimensionsChange({ nativeEvent: { width, height } })),
    rerender: (next = publication) => {
      publication = next;
      act(() => renderer.update(React.createElement(Probe)));
    },
    unmount: () => act(() => renderer.unmount()),
  };
};

const advance = (ms: number) => act(() => jest.advanceTimersByTime(ms));

// One act per cycle so each attempt's state update re-arms the effect.
const runCycles = (cycles: number) => {
  for (let cycle = 0; cycle < cycles; cycle++) {
    advance(FIRST_FRAME_TIMEOUT_MS + RESUBSCRIBE_GAP_MS);
  }
};

describe('useFirstFrameRecovery', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('leaves a publication alone once a real frame renders', () => {
    const publication = fakePublication();
    const hook = renderHook(publication);
    hook.frame(1280, 720);
    advance(FIRST_FRAME_TIMEOUT_MS * 4);
    expect(publication.setSubscribed).not.toHaveBeenCalled();
    hook.unmount();
  });

  it('re-subscribes a publication stuck on the blank 2x2 attach frame', () => {
    const publication = fakePublication();
    const hook = renderHook(publication);
    hook.frame(2, 2);
    advance(FIRST_FRAME_TIMEOUT_MS);
    expect(publication.setSubscribed.mock.calls).toEqual([[false]]);
    advance(RESUBSCRIBE_GAP_MS);
    expect(publication.setSubscribed.mock.calls).toEqual([[false], [true]]);
    hook.unmount();
  });

  it('re-subscribes a publication whose track never arrived', () => {
    const publication = fakePublication({ track: undefined });
    const hook = renderHook(publication);
    advance(FIRST_FRAME_TIMEOUT_MS + RESUBSCRIBE_GAP_MS);
    expect(publication.setSubscribed.mock.calls).toEqual([[false], [true]]);
    hook.unmount();
  });

  it('stops once the re-subscribed track renders a frame', () => {
    const publication = fakePublication({ track: undefined });
    const hook = renderHook(publication);
    advance(FIRST_FRAME_TIMEOUT_MS + RESUBSCRIBE_GAP_MS);
    publication.track = {};
    hook.rerender();
    hook.frame(1920, 1080);
    advance(FIRST_FRAME_TIMEOUT_MS * 4);
    expect(publication.setSubscribed).toHaveBeenCalledTimes(2);
    hook.unmount();
  });

  it('gives up after the bounded number of attempts', () => {
    const publication = fakePublication();
    const hook = renderHook(publication);
    runCycles(MAX_RECOVERY_ATTEMPTS + 3);
    expect(publication.setSubscribed).toHaveBeenCalledTimes(
      MAX_RECOVERY_ATTEMPTS * 2
    );
    hook.unmount();
  });

  it('gives a new publication its own attempts', () => {
    const first = fakePublication();
    const hook = renderHook(first);
    runCycles(MAX_RECOVERY_ATTEMPTS);
    const second = fakePublication();
    hook.rerender(second);
    runCycles(1);
    expect(second.setSubscribed.mock.calls).toEqual([[false], [true]]);
    hook.unmount();
  });

  it('still re-subscribes when the view goes away mid-recovery', () => {
    const publication = fakePublication();
    const hook = renderHook(publication);
    advance(FIRST_FRAME_TIMEOUT_MS);
    hook.unmount();
    advance(RESUBSCRIBE_GAP_MS);
    expect(publication.setSubscribed.mock.calls).toEqual([[false], [true]]);
  });

  it('never re-subscribes a muted publication', () => {
    const publication = fakePublication({ isMuted: true });
    const hook = renderHook(publication);
    runCycles(MAX_RECOVERY_ATTEMPTS + 1);
    expect(publication.setSubscribed).not.toHaveBeenCalled();
    hook.unmount();
  });

  it('waits without spending attempts while adaptive stream pauses it', () => {
    const publication = fakePublication({ isEnabled: false });
    const hook = renderHook(publication);
    runCycles(MAX_RECOVERY_ATTEMPTS + 1);
    expect(publication.setSubscribed).not.toHaveBeenCalled();
    publication.isEnabled = true;
    advance(FIRST_FRAME_TIMEOUT_MS + RESUBSCRIBE_GAP_MS);
    expect(publication.setSubscribed.mock.calls).toEqual([[false], [true]]);
    hook.unmount();
  });

  it('does nothing without a remote publication', () => {
    const hook = renderHook(undefined);
    expect(() => advance(FIRST_FRAME_TIMEOUT_MS * 4)).not.toThrow();
    hook.unmount();
  });
});
