import React, { useEffect, useState } from 'react';
import {
  AppState,
  type AppStateStatus,
  type LayoutChangeEvent,
  StyleSheet,
} from 'react-native';
import { RTCView } from '@livekit/react-native-webrtc';
import { type ElementInfo, RemoteVideoTrack, type Track } from 'livekit-client';
import type { DimensionsEvent } from './useFirstFrameRecovery';

// What LiveKit's `VideoTrack` reports to adaptive stream about its view: the
// layout size, and visibility (a non-empty layout while the app is in the
// foreground). Adaptive stream pauses the subscription of a hidden view.
const createElementInfo = () => {
  const state = {
    width: 0,
    height: 0,
    active: AppState.currentState === 'active',
    observing: false,
  };
  const info: ElementInfo = {
    element: {},
    visible: true,
    pictureInPicture: false,
    visibilityChangedAt: undefined,
    width: () => state.width,
    height: () => state.height,
    observe: () => {
      state.observing = true;
    },
    stopObserving: () => {
      state.observing = false;
    },
  };
  const updateVisibility = () => {
    const visible = state.active && state.width > 0 && state.height > 0;
    if (visible === info.visible) return;
    info.visible = visible;
    info.visibilityChangedAt = Date.now();
    if (state.observing) info.handleVisibilityChanged?.();
  };
  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    state.width = layout.width;
    state.height = layout.height;
    updateVisibility();
    if (state.observing) info.handleResize?.();
  };
  const onAppStateChange = (status: AppStateStatus) => {
    state.active = status === 'active';
    updateVisibility();
  };
  return { info, onLayout, onAppStateChange };
};

/**
 * A remote video track on native. Renders `RTCView` directly rather than
 * LiveKit's `VideoTrack` because only the raw view reports
 * `onDimensionsChange`, the proof that a frame reached the screen that
 * `useFirstFrameRecovery` waits for.
 */
export const RemoteVideoView = ({
  track,
  objectFit,
  onDimensionsChange,
}: {
  track: Track;
  objectFit: 'contain' | 'cover';
  onDimensionsChange: (event: DimensionsEvent) => void;
}) => {
  const [{ info, onLayout, onAppStateChange }] = useState(createElementInfo);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', onAppStateChange);
    return () => subscription.remove();
  }, [onAppStateChange]);

  useEffect(() => {
    if (!(track instanceof RemoteVideoTrack) || !track.isAdaptiveStream) return;
    track.observeElementInfo(info);
    return () => track.stopObservingElementInfo(info);
  }, [track, info]);

  if (!track.mediaStream) return null;
  return (
    <RTCView
      // @ts-expect-error — typed as the DOM stream; native streams have toURL().
      streamURL={track.mediaStream.toURL()}
      objectFit={objectFit}
      style={StyleSheet.absoluteFill}
      onLayout={onLayout}
      onDimensionsChange={onDimensionsChange}
    />
  );
};
