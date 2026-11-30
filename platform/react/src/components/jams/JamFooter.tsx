import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useParticipants,
  useRoomContext,
  useTrackToggle,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import {
  CircleEllipsis,
  CircleStop,
  Disc,
  Dot,
  Hand,
  Info,
  Laugh,
  MessageSquareText,
  ScreenShare,
  ScreenShareOff,
  UsersRound,
} from 'lucide-react';
import { Blur, SquareStop } from '@openpeepshq/react-ui';
import { useOpenpeeps } from '../../contexts/openpeeps';
import { subscribePushNotifications } from '../../push';
import { useT } from '../../i18n';
import { useServerInfo } from '../server-data';
import { useToast } from '../layout/ToastProvider';
import {
  useJamChatUnread,
  useJamFooterControls,
} from '../../hooks/jams/useJamFooterControls';
import { useJamContext } from './JamContext';
import {
  JamAudioOutputSelector,
  JamCameraSelector,
  JamMicSelector,
} from './JamDeviceSelectors';
import { JamReactionMenu } from './JamReactionMenu';
import { JamToolbarButton } from './JamToolbarButton';
import { LeaveCloseButton } from './LeaveCloseButton';
import { StopRecordingConfirmDialog } from './StopRecordingConfirmDialog';

export interface JamFooterProps {
  chatOpen: boolean;
  onToggleChat: () => void;
  peopleOpen: boolean;
  onTogglePeople: () => void;
  detailsOpen: boolean;
  onToggleDetails: () => void;
  speakerDeviceId?: string;
  speakerEnabled: boolean;
  onSpeakerChange: (deviceId: string) => void;
  onToggleSpeaker: () => void;
  blur: boolean;
  onToggleBlur: () => void;
}

/** Web wrapper: push subscription + in-app stop-confirm, toasts via provider. */
const useFooterControls = () => {
  const t = useT();
  const room = useRoomContext();
  const serverInfo = useServerInfo();
  const { client } = useOpenpeeps();
  const participants = useParticipants();
  const {
    success: toastSuccess,
    error: toastError,
    info: toastInfo,
  } = useToast();

  // The shared hook awaits `confirmStopRecording` before stopping; web builds
  // the promise from the in-app dialog below (native builds it from
  // `Alert.alert`), keeping the gate behind one platform-agnostic contract.
  const [stopConfirmOpen, setStopConfirmOpen] = useState(false);
  const stopConfirmResolver = useRef<((confirmed: boolean) => void) | null>(
    null,
  );
  const confirmStopRecording = () =>
    new Promise<boolean>((resolve) => {
      stopConfirmResolver.current = resolve;
      setStopConfirmOpen(true);
    });
  const settleStopConfirm = (confirmed: boolean) => {
    stopConfirmResolver.current?.(confirmed);
    stopConfirmResolver.current = null;
    setStopConfirmOpen(false);
  };

  // Waiting-room joins are neutral info (distinct from recording feedback,
  // which stays success-colored via onSuccess). Stable identity: the hook
  // lists showToast in an effect deps array, so an inline lambda would tear
  // that effect down every render.
  const showToast = useCallback(
    (message: string) => toastInfo(message),
    [toastInfo],
  );

  // Entering the jam room is a strong signal the user wants live updates, so
  // opportunistically register push notifications, mirroring the Svelte
  // `DesktopFooter` onMount subscription.
  const vapidKey = serverInfo.vapid.publicKey;
  useEffect(() => {
    void subscribePushNotifications({ client, applicationServerKey: vapidKey });
  }, [client, vapidKey]);

  const controls = useJamFooterControls({
    room,
    participantCount: participants.length,
    confirmStopRecording,
    onSuccess: toastSuccess,
    onError: toastError,
    showToast,
  });

  return { t, room, stopConfirmOpen, settleStopConfirm, ...controls };
};

/** Record control mirroring `RecordSwitch.svelte` (always red, Disc / SquareStop). */
const RecordButton = ({
  isRecording,
  busy,
  label,
  onToggle,
}: {
  isRecording: boolean;
  busy: boolean;
  label: string;
  onToggle: () => void;
}) => (
  <JamToolbarButton
    tone="danger"
    disabled={busy}
    title={label}
    action={onToggle}
  >
    {isRecording ? <SquareStop /> : <Disc />}
  </JamToolbarButton>
);

/** People button with count badges mirroring Svelte `UserButton.svelte`. */
const UserButton = ({
  active,
  count,
  waitingRoomCount,
  onToggle,
  t,
}: {
  active: boolean;
  count: number;
  waitingRoomCount: number;
  onToggle: () => void;
  t: ReturnType<typeof useT>;
}) => (
  <JamToolbarButton
    title={t('jams.participant.showEveryone')}
    tone={active ? 'active' : 'default'}
    action={onToggle}
  >
    <span className="bg-border-2 text-foreground absolute -right-2 -top-2 size-6 rounded-full p-1 px-2 text-xs">
      {count}
    </span>
    {waitingRoomCount > 0 ? (
      <span className="bg-border-2 text-foreground absolute -bottom-2 -right-2 size-6 rounded-full p-1 px-2 text-xs">
        {waitingRoomCount}
      </span>
    ) : null}
    <UsersRound />
  </JamToolbarButton>
);

/** Chat toggle with unread dot mirroring `ChatDrawerButton.svelte`. */
const ChatButton = ({
  active,
  onToggle,
  t,
}: {
  active: boolean;
  onToggle: () => void;
  t: ReturnType<typeof useT>;
}) => {
  const { hasNewMessages, clear } = useJamChatUnread(active);

  return (
    <JamToolbarButton
      title={t('jams.chat.openEveryoneTitle')}
      tone={active ? 'active' : 'default'}
      action={() => {
        onToggle();
        clear();
      }}
    >
      <MessageSquareText />
      {hasNewMessages && !active ? (
        <Dot
          size={13}
          className="bg-error text-destructive absolute right-0 top-0 rounded-full"
        />
      ) : null}
    </JamToolbarButton>
  );
};

/** Screen share control mirroring `ScreenShareSwitch.svelte`. */
const ScreenShareButton = ({
  closeMenu,
  t,
  mobile = false,
}: {
  closeMenu?: () => void;
  t: ReturnType<typeof useT>;
  mobile?: boolean;
}) => {
  const { enabled, toggle } = useTrackToggle({
    source: Track.Source.ScreenShare,
    captureOptions: { audio: true },
  });

  const action = () => {
    closeMenu?.();
    void toggle();
  };

  if (mobile) {
    return (
      <button
        type="button"
        className="flex flex-col items-center justify-center gap-y-2 p-2 md:hidden"
        onClick={action}
      >
        {enabled ? <ScreenShareOff /> : <ScreenShare />}
        <span>
          {enabled
            ? t('jams.screenShare.stopScreenshareMobile')
            : t('jams.screenShare.startScreenshareMobile')}
        </span>
      </button>
    );
  }

  return (
    <JamToolbarButton
      title={t('jams.screenShare.startStopTitle')}
      tone={enabled ? 'active' : 'default'}
      className="hidden md:flex"
      action={action}
    >
      {enabled ? <ScreenShareOff /> : <ScreenShare />}
    </JamToolbarButton>
  );
};

/** Mobile overflow menu mirroring `MobileMenu.svelte`. */
const MobileMenu = ({
  isModerator,
  recordingEnabled,
  isRecording,
  recordingLabel,
  busy,
  onClose,
  onOpenChat,
  onOpenPeople,
  onOpenDetails,
  onRaiseHand,
  onToggleRecording,
  t,
}: {
  isModerator: boolean;
  recordingEnabled: boolean;
  isRecording: boolean;
  recordingLabel: string;
  busy: boolean;
  onClose: () => void;
  onOpenChat: () => void;
  onOpenPeople: () => void;
  onOpenDetails: () => void;
  onRaiseHand: () => void;
  onToggleRecording: () => void;
  t: ReturnType<typeof useT>;
}) => (
  <div className="bg-surface text-foreground absolute bottom-20 left-2 right-2 z-50 grid grid-cols-3 rounded-md p-2">
    <button
      type="button"
      className="flex flex-col items-center justify-center gap-y-2 p-2 md:hidden"
      onClick={() => {
        onClose();
        onOpenChat();
      }}
    >
      <MessageSquareText />
      <span>{t('jams.mobileMenu.inJamMessage')}</span>
    </button>
    <button
      type="button"
      className="flex flex-col items-center justify-center gap-y-2 p-2 md:hidden"
      onClick={() => {
        onClose();
        onOpenDetails();
      }}
    >
      <Info />
      <span>{t('jams.mobileMenu.jamDetails')}</span>
    </button>
    <ScreenShareButton closeMenu={onClose} t={t} mobile />
    <button
      type="button"
      className="flex flex-col items-center justify-center gap-y-2 p-2 md:hidden"
      onClick={() => {
        onClose();
        onRaiseHand();
      }}
    >
      <Hand />
      <span>{t('jams.hand.raiseLabel')}</span>
    </button>
    <button
      type="button"
      className="flex flex-col items-center justify-center gap-y-2 p-2 md:hidden"
      onClick={() => {
        onClose();
        onOpenPeople();
      }}
    >
      <UsersRound />
      <span>{t('jams.mobileMenu.people')}</span>
    </button>
    {isModerator && recordingEnabled ? (
      <button
        type="button"
        disabled={busy}
        className="flex flex-col items-center justify-center gap-y-2 p-2 md:hidden"
        onClick={() => {
          onClose();
          onToggleRecording();
        }}
      >
        {isRecording ? <CircleStop /> : <Disc />}
        <span>{recordingLabel}</span>
      </button>
    ) : null}
  </div>
);

/**
 * In-room footer mirroring the Svelte `DesktopFooter` / `MobileFooter` split.
 */
export const JamFooter = ({
  chatOpen,
  onToggleChat,
  peopleOpen,
  onTogglePeople,
  detailsOpen,
  onToggleDetails,
  speakerDeviceId,
  speakerEnabled,
  onSpeakerChange,
  onToggleSpeaker,
  blur,
  onToggleBlur,
}: JamFooterProps) => {
  const {
    t,
    isModerator,
    isRecording,
    recordingLabel,
    recordingEnabled,
    handRaised,
    busy,
    participantCount,
    waitingRoomCount,
    sendReactionEmoji,
    toggleRecording,
    raiseHand,
    stopConfirmOpen,
    settleStopConfirm,
  } = useFooterControls();
  const { jamEvent } = useJamContext();

  const [reactionMenuOpen, setReactionMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleEmojiSelect = async (emoji: string) => {
    await sendReactionEmoji(emoji);
  };

  return (
    <>
      {stopConfirmOpen ? (
        <StopRecordingConfirmDialog
          open={stopConfirmOpen}
          onSettle={settleStopConfirm}
          t={t}
        />
      ) : null}

      {/* Desktop toolbar */}
      <div className="hidden w-full flex-none items-center justify-between px-4 py-3 md:flex">
        <h1 className="truncate pr-2">{jamEvent.name}</h1>

        <div className="relative flex items-center gap-x-4">
          {reactionMenuOpen ? (
            <div className="absolute bottom-12 right-0 z-50 md:w-max">
              <JamReactionMenu onSelect={handleEmojiSelect} />
            </div>
          ) : null}

          <JamMicSelector />
          <JamCameraSelector />
          <JamAudioOutputSelector
            speakerDeviceId={speakerDeviceId}
            speakerEnabled={speakerEnabled}
            onSpeakerChange={onSpeakerChange}
            onToggleSpeaker={onToggleSpeaker}
          />

          {isModerator && recordingEnabled ? (
            <RecordButton
              isRecording={isRecording}
              busy={busy}
              label={recordingLabel}
              onToggle={() => void toggleRecording()}
            />
          ) : null}

          <JamToolbarButton
            title={
              blur ? t('jams.blur.turnOff') : t('jams.blur.blurBackground')
            }
            tone={blur ? 'active' : 'default'}
            action={onToggleBlur}
          >
            <Blur />
          </JamToolbarButton>

          <JamToolbarButton
            title={t('jams.hand.raiseTitle')}
            tone={handRaised ? 'active' : 'default'}
            action={raiseHand}
          >
            <Hand />
          </JamToolbarButton>

          <ScreenShareButton t={t} />

          <JamToolbarButton
            title={t('jams.reactions.sendTitle')}
            tone={reactionMenuOpen ? 'active' : 'default'}
            action={() => setReactionMenuOpen((open) => !open)}
          >
            <Laugh />
          </JamToolbarButton>

          <ChatButton active={chatOpen} onToggle={onToggleChat} t={t} />
        </div>

        <div className="relative flex items-center gap-x-4">
          <JamToolbarButton
            title={t('jams.mobileMenu.jamDetails')}
            tone={detailsOpen ? 'active' : 'default'}
            action={onToggleDetails}
          >
            <Info />
          </JamToolbarButton>
          <UserButton
            active={peopleOpen}
            count={participantCount}
            waitingRoomCount={waitingRoomCount}
            onToggle={onTogglePeople}
            t={t}
          />
          <LeaveCloseButton />
        </div>
      </div>

      {/* Mobile toolbar */}
      <div className="bg-background/75 relative flex w-full items-center justify-between gap-x-2 px-2 py-3 md:hidden">
        {reactionMenuOpen ? (
          <div className="absolute bottom-20 right-[7%] z-50 mt-2 w-[90%] rounded-md p-2">
            <JamReactionMenu onSelect={handleEmojiSelect} mobile />
          </div>
        ) : null}
        {mobileMenuOpen ? (
          <MobileMenu
            isModerator={isModerator}
            recordingEnabled={recordingEnabled}
            isRecording={isRecording}
            recordingLabel={recordingLabel}
            busy={busy}
            onClose={() => setMobileMenuOpen(false)}
            onOpenChat={onToggleChat}
            onOpenPeople={onTogglePeople}
            onOpenDetails={onToggleDetails}
            onRaiseHand={raiseHand}
            onToggleRecording={() => void toggleRecording()}
            t={t}
          />
        ) : null}

        <JamMicSelector />
        <JamCameraSelector />
        <JamAudioOutputSelector
          speakerDeviceId={speakerDeviceId}
          speakerEnabled={speakerEnabled}
          onSpeakerChange={onSpeakerChange}
          onToggleSpeaker={onToggleSpeaker}
        />

        <JamToolbarButton
          title={t('jams.reactions.sendTitle')}
          tone={reactionMenuOpen ? 'active' : 'default'}
          action={() => setReactionMenuOpen((open) => !open)}
        >
          <Laugh />
        </JamToolbarButton>

        <JamToolbarButton
          title={t('jams.drawer.jamControls')}
          action={() => setMobileMenuOpen((open) => !open)}
        >
          <CircleEllipsis />
        </JamToolbarButton>

        <LeaveCloseButton />
      </div>
    </>
  );
};
