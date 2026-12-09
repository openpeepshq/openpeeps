import React, { useEffect, useReducer, useRef } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import Sound from 'react-native-sound';
import {
  isTrackReference,
  type TrackReferenceOrPlaceholder,
  useIsSpeaking,
  useRoomContext,
  VideoTrack,
} from '@livekit/react-native';
import { RemoteTrackPublication } from 'livekit-client';
import Toast from 'react-native-toast-message';
import { useTranslation } from 'react-i18next';
import {
  participantTileProfile,
  useCurrentProfile,
  useJamContext,
  useJamEventsContext,
  useJamParticipantMute,
  useJamParticipantRemove,
  useRaisedHands,
} from '@openpeepshq/react';
import {
  AudioLinesIcon,
  BanIcon,
  EllipsisIcon,
  HandIcon,
  MicIcon,
  MicOffIcon,
  PinIcon,
  WifiOffIcon,
} from '../icons/index';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { ThemedText } from '../ui/themed-text';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import { ProfileAvatar } from '../profile/Avatar';
import { JamAnimatedEmoji } from './JamAnimatedEmoji';
import { useConnectionLost } from './useParticipantConnection';
import { RemoteVideoView } from './RemoteVideoView';
import { useFirstFrameRecovery } from './useFirstFrameRecovery';
import { useThemeOpacity } from '../../theme/useThemeOpacity';

export interface JamCallParticipantProps {
  /** Camera track reference (or placeholder when the camera is off). */
  trackRef: TrackReferenceOrPlaceholder;
  /** Tailwind size classes for the tile (e.g. `size-full`, `size-40`). */
  size: string;
  compact?: boolean;
  /** Enlarge this camera. Only offered while the camera is publishing. */
  onEnlarge?: () => void;
  /** Host spotlight currently points at this participant. */
  spotlighted?: boolean;
  /** Host-only toggle for the room-wide spotlight. */
  onToggleSpotlight?: () => void;
}

const JamParticipantReactions = ({
  identity,
  isLocal,
}: {
  identity: string;
  isLocal: boolean;
}) => {
  const { ownReactions, reactionsForParticipant } = useJamEventsContext();
  const reactions = isLocal ? ownReactions : reactionsForParticipant(identity);
  return (
    <>
      {reactions.map((reaction) => (
        <JamAnimatedEmoji key={reaction.id} emoji={reaction.content ?? ''} />
      ))}
    </>
  );
};

const JamSpotlightMenuItem = ({
  spotlighted,
  onToggleSpotlight,
}: {
  spotlighted: boolean;
  onToggleSpotlight: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <DropdownMenuItem
      className="flex-row items-center gap-x-2"
      onPress={onToggleSpotlight}
    >
      <PinIcon size={16} className="text-foreground" />
      <ThemedText>
        {spotlighted
          ? t('jams.speakerView.removeSpotlight')
          : t('jams.speakerView.spotlight')}
      </ThemedText>
    </DropdownMenuItem>
  );
};

/**
 * Moderator-only menu on a remote tile: mute and remove, plus the
 * room-wide spotlight toggle when the caller may spotlight. Mirrors the
 * web `JamParticipantModeratorMenu` — it is mounted only for moderators.
 */
const JamParticipantMenu = ({
  trackRef,
  spotlighted,
  onToggleSpotlight,
}: {
  trackRef: TrackReferenceOrPlaceholder;
  spotlighted: boolean;
  onToggleSpotlight?: () => void;
}) => {
  const { t } = useTranslation();
  const handleMute = useJamParticipantMute({
    participant: trackRef.participant,
    onSuccess: (text1) => Toast.show({ type: 'success', text1 }),
    onError: (text1) => Toast.show({ type: 'error', text1 }),
  });
  const handleRemove = useJamParticipantRemove({
    participant: trackRef.participant,
    onSuccess: (text1) => Toast.show({ type: 'success', text1 }),
    onError: (text1) => Toast.show({ type: 'error', text1 }),
  });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          className="size-8 rounded-full bg-card"
          accessibilityLabel={t('jams.participants.title')}
        >
          <EllipsisIcon size={16} className="text-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuGroup>
          <DropdownMenuItem
            className="flex-row items-center gap-x-2"
            onPress={() => void handleMute()}
          >
            <MicOffIcon size={16} className="text-foreground" />
            <ThemedText>{t('jams.participants.muteParticipant')}</ThemedText>
          </DropdownMenuItem>
          <DropdownMenuItem
            className="flex-row items-center gap-x-2"
            onPress={() =>
              Alert.alert(
                t('jams.participantMenu.removeFromJam'),
                t('jams.participants.removeConfirm'),
                [
                  {
                    text: t('common.actions.cancel'),
                    style: 'cancel',
                  },
                  {
                    text: t('jams.participantMenu.removeFromJam'),
                    style: 'destructive',
                    onPress: () => void handleRemove(),
                  },
                ]
              )
            }
          >
            <BanIcon size={16} className="text-destructive" />
            <ThemedText>{t('jams.participantMenu.removeFromJam')}</ThemedText>
          </DropdownMenuItem>
          {onToggleSpotlight ? (
            <JamSpotlightMenuItem
              spotlighted={spotlighted}
              onToggleSpotlight={onToggleSpotlight}
            />
          ) : null}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/**
 * Spotlight-only menu on a remote tile for viewers who may spotlight but
 * are not moderators. Mirrors the web spotlight-only `PopupMenu` so a
 * non-moderator host never sees the moderation container.
 */
const JamParticipantSpotlightMenu = ({
  spotlighted,
  onToggleSpotlight,
}: {
  spotlighted: boolean;
  onToggleSpotlight: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          className="size-8 rounded-full bg-card"
          accessibilityLabel={t('jams.speakerView.spotlight')}
        >
          <EllipsisIcon size={16} className="text-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuGroup>
          <JamSpotlightMenuItem
            spotlighted={spotlighted}
            onToggleSpotlight={onToggleSpotlight}
          />
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

/** Raised hand + mic state on top, name (with moderator `*` prefix) at the bottom. */
const JamParticipantOverlay = ({
  trackRef,
  compact,
  spotlighted,
  onToggleSpotlight,
}: {
  trackRef: TrackReferenceOrPlaceholder;
  compact: boolean;
  spotlighted: boolean;
  onToggleSpotlight?: () => void;
}) => {
  const { t } = useTranslation();
  const { background } = useThemeOpacity();
  const participant = trackRef.participant;
  const room = useRoomContext();
  const me = useCurrentProfile();
  const { jam } = useJamContext();
  const raisedHands = useRaisedHands(room);
  const speaking = useIsSpeaking(participant);
  const connectionLost = useConnectionLost(participant);

  const micOn = participant.isMicrophoneEnabled;
  const handUp = raisedHands.has(participant.identity);
  const handRaiseSound = useRef<Sound | null>(null);
  const profile = participantTileProfile(participant, me);
  const isModerator = jam.moderators.includes(participant.identity);
  const viewerIsModerator = !!me && jam.moderators.includes(me.id);
  const iconSize = compact ? 12 : 16;
  const micIconClass =
    micOn && speaking && !connectionLost ? 'text-primary' : 'text-foreground';

  useEffect(() => {
    const sound = new Sound(
      require('../../assets/audio/click-notification.wav'),
      (err) => {
        if (!err) {
          sound.setVolume(0.5);
          handRaiseSound.current = sound;
        }
      }
    );
    return () => {
      sound.release();
      handRaiseSound.current = null;
    };
  }, []);

  useEffect(() => {
    if (handUp) {
      handRaiseSound.current?.play();
    }
  }, [handUp]);

  return (
    <View
      pointerEvents="box-none"
      className={cn(
        'absolute inset-0 justify-between',
        compact ? 'p-1' : 'p-2'
      )}
    >
      <View className="w-full flex-row items-start justify-between">
        <View className="flex-row items-center gap-1">
          {handUp ? (
            <View
              style={background('background', 0.7)}
              className="rounded-full p-2"
            >
              <HandIcon size={iconSize} className="text-foreground" />
            </View>
          ) : null}
          {viewerIsModerator && !participant.isLocal ? (
            <JamParticipantMenu
              trackRef={trackRef}
              spotlighted={spotlighted}
              onToggleSpotlight={onToggleSpotlight}
            />
          ) : onToggleSpotlight && !participant.isLocal ? (
            <JamParticipantSpotlightMenu
              spotlighted={spotlighted}
              onToggleSpotlight={onToggleSpotlight}
            />
          ) : null}
        </View>
        <View className="rounded-full bg-card p-2">
          {connectionLost ? (
            <WifiOffIcon size={iconSize} className={micIconClass} />
          ) : !micOn ? (
            <MicOffIcon size={iconSize} className={micIconClass} />
          ) : speaking ? (
            <AudioLinesIcon size={iconSize} className={micIconClass} />
          ) : (
            <MicIcon size={iconSize} className={micIconClass} />
          )}
        </View>
      </View>
      <View className="w-full flex-row items-end justify-between">
        <View className="max-w-full rounded-lg bg-card p-1">
          <ThemedText
            numberOfLines={1}
            className={compact ? 'text-xs' : 'text-sm'}
          >
            {profile
              ? (isModerator ? '* ' : '') +
                (profile.displayName || `@${profile.handle}`)
              : ''}
          </ThemedText>
        </View>
        {connectionLost ? (
          <View className="ml-1 shrink-0 rounded-lg bg-card p-1">
            <ThemedText
              numberOfLines={1}
              className={cn(
                'text-muted-foreground',
                compact ? 'text-xs' : 'text-sm'
              )}
            >
              {t('jams.people.connectionLost')}
            </ThemedText>
          </View>
        ) : null}
      </View>
    </View>
  );
};

/**
 * Single participant tile: the camera video (or an avatar fallback when the
 * camera is off/muted), the participant overlay and any active reactions.
 */
export const JamCallParticipant = ({
  trackRef,
  size,
  compact = false,
  onEnlarge,
  spotlighted = false,
  onToggleSpotlight,
}: JamCallParticipantProps) => {
  const { t } = useTranslation();
  const me = useCurrentProfile();
  const participant = trackRef.participant;
  const profile = participantTileProfile(participant, me);
  const connectionLost = useConnectionLost(participant);
  const speaking = useIsSpeaking(participant);
  // React Native's RTCView only re-resolves its media stream when the
  // `streamURL` string changes, but a renegotiated track can arrive under the
  // same MediaStream reactTag, leaving the native view bound to a dead track
  // (blank tile). Remount the video view whenever the track object changes.
  const cameraTrack = isTrackReference(trackRef)
    ? trackRef.publication.track
    : undefined;
  const [trackEpoch, bumpTrackEpoch] = useReducer(
    (count: number) => count + 1,
    0
  );
  useEffect(() => {
    bumpTrackEpoch();
  }, [cameraTrack]);
  const { onDimensionsChange } = useFirstFrameRecovery(
    isTrackReference(trackRef) &&
      trackRef.publication instanceof RemoteTrackPublication
      ? trackRef.publication
      : undefined
  );
  const cameraOn =
    isTrackReference(trackRef) &&
    !!cameraTrack &&
    !trackRef.publication.isMuted;
  const displayName =
    profile?.displayName || (profile?.handle ? `@${profile.handle}` : '');

  return (
    <View
      className={cn(
        size,
        'relative rounded-xl border border-border bg-background',
        // No `ring-*` on native: the speaking highlight is a primary border.
        speaking && 'border-2 border-primary'
      )}
    >
      <View
        className={cn(
          'size-full overflow-hidden rounded-xl',
          connectionLost && 'opacity-40'
        )}
      >
        {cameraOn && participant.isLocal ? (
          <VideoTrack
            key={`${trackRef.publication.trackSid}-${trackEpoch}`}
            trackRef={trackRef}
            style={StyleSheet.absoluteFill}
            objectFit="cover"
            mirror
          />
        ) : cameraOn ? (
          <RemoteVideoView
            key={`${trackRef.publication.trackSid}-${trackEpoch}`}
            track={cameraTrack}
            objectFit="cover"
            onDimensionsChange={onDimensionsChange}
          />
        ) : (
          <View className="size-full items-center justify-center">
            {profile ? (
              <ProfileAvatar profile={profile} className="size-20" />
            ) : null}
          </View>
        )}
      </View>
      {onEnlarge && cameraOn ? (
        <Pressable
          className="absolute inset-0 rounded-xl"
          accessibilityRole="button"
          accessibilityLabel={t('jams.speakerView.enlarge', {
            name: displayName,
          })}
          onPress={onEnlarge}
        />
      ) : null}
      <JamParticipantOverlay
        trackRef={trackRef}
        compact={compact}
        spotlighted={spotlighted}
        onToggleSpotlight={onToggleSpotlight}
      />
      <JamParticipantReactions
        identity={participant.identity}
        isLocal={participant.isLocal}
      />
    </View>
  );
};
