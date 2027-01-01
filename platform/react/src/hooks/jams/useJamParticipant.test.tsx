/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JamJoinParams } from './useJamRoom';
import type { Participant } from 'livekit-client';
import {
  useJamParticipantMute,
  useJoinWaitingRoomToken,
} from './useJamParticipant';

// The join-waiting-room stream is the only thing that leaves the hook, so it
// is stubbed to a controllable value; `onJoin`/`onDenied` are caller-supplied
// spies and the jam context is a fixed minimal jam. The test drives the
// stream from "no decision yet" to a denial or a token and checks which
// callback fires — the `'denied' in tokenResponse` narrowing that
// JamRequestJoin.test.tsx exercises only transitively (it mocks this hook).
type StreamResponse =
  | { denied: true }
  | { token: string; livekitUrl: string }
  | undefined;

let mockStreamResponse: StreamResponse;
// vi.fn-backed stream stub: its recorded calls are the single source of
// truth for what `onError` identity the hook handed the stream on each render.
const mockUseJoinWaitingRoomStream = vi.fn();
const mockMute = vi.fn();

vi.mock('../../contexts/openpeeps', () => ({
  useOpenpeeps: () => ({
    openpeepsApi: {
      useJoinWaitingRoomStream: (...args: unknown[]) =>
        mockUseJoinWaitingRoomStream(...args),
      muteJamParticipantAction: () => mockMute,
    },
  }),
}));

vi.mock('../../components/jams/JamContext', () => ({
  useJamContext: () => ({
    jamPost: { id: 'post1' },
    jam: { moderators: ['mod-1'], waitingRoom: true },
    occurrence: undefined,
  }),
}));

vi.mock('../../i18n', () => ({
  useT: () => (_key: string, opts?: { defaultValue?: string }) =>
    opts?.defaultValue ?? _key,
}));

describe('useJoinWaitingRoomToken denied branch', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;
  let onJoin: (params: JamJoinParams) => void;
  let onDenied: () => void;
  let onError: (error: unknown) => void;

  const Host = () => {
    useJoinWaitingRoomToken(onJoin, onError, onDenied);
    return null;
  };

  const mount = () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(createElement(Host));
    });
  };

  const rerender = (response: StreamResponse) => {
    mockStreamResponse = response;
    act(() => {
      root?.render(createElement(Host));
    });
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    mockStreamResponse = undefined;
    mockUseJoinWaitingRoomStream.mockClear();
    mockUseJoinWaitingRoomStream.mockImplementation(() => mockStreamResponse);
    onJoin = vi.fn();
    onDenied = vi.fn();
    onError = vi.fn();
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
    root = undefined;
    container = undefined;
  });

  it('does nothing before the stream yields a decision', () => {
    mount();
    expect(onJoin).not.toHaveBeenCalled();
    expect(onDenied).not.toHaveBeenCalled();
  });

  it('fires onDenied and skips onJoin for a denial', () => {
    mount();
    rerender({ denied: true });
    expect(onDenied).toHaveBeenCalledTimes(1);
    expect(onJoin).not.toHaveBeenCalled();
  });

  it('fires onJoin (not onDenied) for a token response', () => {
    mount();
    rerender({ token: 'tok1', livekitUrl: 'https://livekit.example' });
    expect(onJoin).toHaveBeenCalledTimes(1);
    expect(onJoin).toHaveBeenCalledWith({
      token: 'tok1',
      livekitUrl: 'https://livekit.example',
      choices: { audioEnabled: true, videoEnabled: true },
    });
    expect(onDenied).not.toHaveBeenCalled();
  });

  it('hands the stream a referentially stable onError across renders', () => {
    // The stream is (re)created whenever its options change identity, so a
    // new `onError` on every render would tear the waiting-room connection
    // down and re-open it. The hook must route the caller's (inline)
    // callback through a ref and hand the stream one stable closure.
    mount();
    expect(mockUseJoinWaitingRoomStream).toHaveBeenCalledTimes(1);
    const firstCall = mockUseJoinWaitingRoomStream.mock.calls[0];
    const firstOnError = firstCall?.[2];
    expect(firstOnError).toBeTypeOf('function');

    rerender({ token: 'tok1', livekitUrl: 'https://livekit.example' });
    rerender({ denied: true });

    expect(mockUseJoinWaitingRoomStream.mock.calls.length).toBeGreaterThan(1);
    for (const call of mockUseJoinWaitingRoomStream.mock.calls) {
      expect(call[2]).toBe(firstOnError);
    }
  });
});

describe('useJamParticipantMute', () => {
  const mute = async (
    publications: { source: string; kind: string; trackSid: string }[],
  ) => {
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const participant = {
      identity: 'guest-1',
      getTrackPublications: () => publications,
      getTrackPublication: (source: string) =>
        publications.find((pub) => pub.source === source),
    } as unknown as Participant;
    let handleMute: (() => Promise<void>) | undefined;
    const Host = () => {
      handleMute = useJamParticipantMute({ participant, onSuccess, onError });
      return null;
    };
    const root = createRoot(document.createElement('div'));
    act(() => {
      root.render(createElement(Host));
    });
    await handleMute?.();
    act(() => {
      root.unmount();
    });
    return { onSuccess, onError };
  };

  // No `track`: the state of a publication that is not subscribed yet.
  const microphone = {
    source: 'microphone',
    kind: 'audio',
    trackSid: 'TR_mic',
  };
  const camera = { source: 'camera', kind: 'video', trackSid: 'TR_cam' };
  const screenShareAudio = {
    source: 'screen_share_audio',
    kind: 'audio',
    trackSid: 'TR_screen',
  };

  beforeEach(() => {
    mockMute.mockReset();
    mockMute.mockResolvedValue({ success: true });
  });

  it('mutes a microphone whose track is not attached yet', async () => {
    const { onSuccess, onError } = await mute([microphone]);
    expect(mockMute).toHaveBeenCalledWith({
      identity: 'guest-1',
      trackSid: 'TR_mic',
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('mutes the microphone, not the sound of a screen share', async () => {
    await mute([screenShareAudio, microphone]);
    expect(mockMute).toHaveBeenCalledWith({
      identity: 'guest-1',
      trackSid: 'TR_mic',
    });
  });

  it.each([
    ['no tracks', []],
    ['only a camera', [camera]],
  ])('reports a participant with %s', async (_name, publications) => {
    const { onSuccess, onError } = await mute(publications);
    expect(onError).toHaveBeenCalledWith(
      'Participant has no microphone to mute',
    );
    expect(mockMute).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('does not mute a participant whose only audio is a screen share', async () => {
    // The in-between input the plan's original any-audio matching would have
    // muted wrongly: an audio track that is a screen share, not a microphone.
    const { onSuccess, onError } = await mute([screenShareAudio]);
    expect(onError).toHaveBeenCalledWith(
      'Participant has no microphone to mute',
    );
    expect(mockMute).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('reports a failed request and not a success', async () => {
    mockMute.mockRejectedValueOnce(new Error('500'));
    const { onSuccess, onError } = await mute([microphone]);
    expect(onError).toHaveBeenCalledWith('Failed to mute participant');
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it.each([
    ['`success: false` (LiveKit off / track not muted)', { success: false }],
    ['an empty answer (missing `success`)', {}],
  ])('reports %s as a failure, not a success', async (_name, answer) => {
    mockMute.mockResolvedValueOnce(answer);
    const { onSuccess, onError } = await mute([microphone]);
    expect(onError).toHaveBeenCalledWith('Failed to mute participant');
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
