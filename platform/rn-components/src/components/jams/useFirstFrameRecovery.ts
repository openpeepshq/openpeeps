import { useEffect, useState } from 'react';
import type { RemoteTrackPublication, Track } from 'livekit-client';

export const FIRST_FRAME_TIMEOUT_MS = 5_000;
// The server drops a subscription asynchronously; re-subscribing before it
// has done so collapses the toggle into a no-op.
export const RESUBSCRIBE_GAP_MS = 1_000;
export const MAX_RECOVERY_ATTEMPTS = 3;

export type DimensionsEvent = {
  nativeEvent: { width: number; height: number };
};

/**
 * Re-subscribes a remote video publication that has not put a real frame on
 * screen in time. A first mid-Jam screen share or camera publish can stay
 * blank on native (#1812, #1808) while later ones render; a fresh
 * subscription takes the same path as those later ones and remounts the
 * native view with the new track.
 *
 * Wire `onDimensionsChange` to the `RTCView` showing the publication's track.
 */
export const useFirstFrameRecovery = (publication?: RemoteTrackPublication) => {
  const track = publication?.track;
  const muted = publication?.isMuted ?? false;
  const [framedTrack, setFramedTrack] = useState<Track>();
  const [recovery, setRecovery] = useState({ publication, attempts: 0 });
  const attempts = recovery.publication === publication ? recovery.attempts : 0;
  const framed = track !== undefined && track === framedTrack;

  useEffect(() => {
    if (!publication || muted || framed || attempts >= MAX_RECOVERY_ATTEMPTS) {
      return;
    }
    const check = () => {
      // Adaptive stream pauses a hidden view (app in background): no frame is
      // due, so wait again without spending an attempt.
      if (!publication.isEnabled) {
        timer = setTimeout(check, FIRST_FRAME_TIMEOUT_MS);
        return;
      }
      setRecovery({ publication, attempts: attempts + 1 });
      publication.setSubscribed(false);
      // Not cleared with the effect: the unsubscribe drops the track, which
      // re-runs this effect, and the re-subscribe must still go out.
      setTimeout(() => publication.setSubscribed(true), RESUBSCRIBE_GAP_MS);
    };
    let timer = setTimeout(check, FIRST_FRAME_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [publication, track, muted, framed, attempts]);

  const onDimensionsChange = ({ nativeEvent }: DimensionsEvent) => {
    // iOS paints a 2x2 blank frame on attach; only a real frame counts.
    if (nativeEvent.width > 2 && nativeEvent.height > 2) setFramedTrack(track);
  };

  return { onDimensionsChange };
};
