import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import type {
  MediaAttachmentData,
  Note,
  PostCreationData,
  PublicPost,
} from '@openpeepshq/common/types';
import { Image, Info, Search } from 'lucide-react';
import {
  useT,
  useOpenpeeps,
  useSetPageHeader,
  usePostViewFlush,
  adjustUnseenCounts,
  useNavigate,
} from '../../index';
import { canCreatePost, POST_MAX_VISIBLE_LENGTH } from '@openpeepshq/common';
import {
  Avatar,
  ConversationParticipantsModal,
  DirectMessageSearch,
  MessageInThread,
  OpenpeepsComposerInput,
  ProfileCard,
  useAuthData,
  useComposeAttachments,
  useCurrentProfile,
  useToast,
} from '../../components';
import { apiErrorMessage } from '../../lib/apiErrorMessage';
import {
  canSendDmMessage,
  DM_MAX_ATTACHMENTS,
} from '../../hooks/conversations/dmMessage';
import { Button, LoadingSpinner } from '@openpeepshq/react-ui';

const isMessageId = (value: string | null): value is string =>
  !!value &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

const ConversationComposer = ({
  sending,
  onSend,
}: {
  sending: boolean;
  onSend: (data: Note) => Promise<boolean>;
}) => {
  const t = useT();
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<MediaAttachmentData[]>([]);
  const compose = useComposeAttachments({
    attachments,
    onChange: setAttachments,
  });
  const canSend = canSendDmMessage({
    sending,
    uploadsPending: compose.pending,
    text,
    attachments,
  });

  const send = async () => {
    if (!canSend) return;
    const sent = await onSend({
      type: 'note',
      content: text.trim(),
      attachments: attachments.length ? attachments : undefined,
    });
    if (!sent) return;
    setText('');
    compose.clear();
  };

  const addImageLabel = t('posts.form.addImage', {
    defaultValue: 'Add Media',
  });

  return (
    <footer className="shrink-0 space-y-2 border-t p-3">
      {compose.previews}
      <OpenpeepsComposerInput
        value={text}
        onChange={setText}
        maxLength={POST_MAX_VISIBLE_LENGTH}
        placeholder={t('conversations.placeholder', {
          defaultValue: 'Write a message…',
        })}
        className="max-h-40"
      />
      <div className="flex items-center justify-between">
        <Button
          compact
          variant="ghost"
          title={addImageLabel}
          action={compose.openImagePicker}
          disabled={attachments.length >= DM_MAX_ATTACHMENTS}
          data-testid="conversation-add-image"
        >
          <Image className="size-5" />
        </Button>
        <Button
          title={t('common.send', { defaultValue: 'Send' })}
          variant="default"
          action={send}
          disabled={!canSend}
        >
          {sending
            ? t('common.sending', { defaultValue: 'Sending…' })
            : t('common.send', { defaultValue: 'Send' })}
        </Button>
      </div>
      {compose.inputs}
    </footer>
  );
};

export function ConversationShow() {
  const t = useT();
  const { id = '' } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const messageParam = searchParams.get('message');
  const focusId = isMessageId(messageParam) ? messageParam : undefined;
  const { openpeepsApi, queryClient, client } = useOpenpeeps();
  const me = useCurrentProfile();
  const authData = useAuthData();
  const toast = useToast();
  // The scrollable message list. We scroll it directly (see the auto-scroll
  // effect below) instead of using `scrollIntoView`, which also scrolls any
  // ancestor scroll container — the app shell's `<main>` — and broke the
  // viewport-locked layout.
  const listRef = useRef<HTMLDivElement | null>(null);

  const conversationQuery = openpeepsApi.useConversation(id, focusId);
  const createMessage = openpeepsApi.createConversationPostAction({ id });
  const markPostsSeen = openpeepsApi.markPostsSeenAction();
  const flushPostViews = usePostViewFlush();

  // Keep the open thread visible while a search hit refetches an older
  // message. Switching conversations clears it so the previous thread
  // does not linger.
  const [shownMessages, setShownMessages] = useState<PublicPost[]>([]);
  const [shownFor, setShownFor] = useState(id);
  const [searchOpen, setSearchOpen] = useState(false);
  if (shownFor !== id) {
    setShownFor(id);
    setShownMessages([]);
    setSearchOpen(false);
  }
  useEffect(() => {
    if (conversationQuery.data) setShownMessages(conversationQuery.data);
  }, [conversationQuery.data]);

  const messages = shownMessages;
  const lastMessage = messages[messages.length - 1];
  const participants =
    lastMessage?.audience?.filter((a) => a.id !== me?.id) ?? [];

  const hasLeft =
    lastMessage?.profile?.id === me?.id &&
    !lastMessage?.audience?.some((p) => p.id === me?.id);
  const canCreate = canCreatePost(authData, 'note', 'direct') && !hasLeft;
  const multipleParticipants = participants.length > 1;
  const [participantsOpen, setParticipantsOpen] = useState(false);

  const participantNames =
    participants.length > 0
      ? participants.map((p) => p.displayName || `@${p.handle}`).join(', ')
      : t('conversations.title', { defaultValue: 'Conversation' });
  const openParticipantsLabel = t('conversations.participants.openList', {
    defaultValue: 'View participants',
  });

  const headerTitle = useMemo(() => {
    if (!multipleParticipants) return participantNames;
    return (
      <button
        type="button"
        className="min-w-0 truncate text-left text-xl font-semibold"
        onClick={() => setParticipantsOpen(true)}
        title={openParticipantsLabel}
        aria-haspopup="dialog"
        data-testid="conversation-participants-open"
      >
        {participantNames}
      </button>
    );
  }, [multipleParticipants, participantNames, openParticipantsLabel]);

  const navigate = useNavigate();

  const searchLabel = searchOpen
    ? t('common.actions.close', { defaultValue: 'Close' })
    : t('conversations.search.toggle', {
        defaultValue: 'Search this conversation',
      });

  const headerActions = useMemo(
    () => (
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => setSearchOpen((open) => !open)}
          title={searchLabel}
          aria-label={searchLabel}
          aria-expanded={searchOpen}
          aria-controls={searchOpen ? 'conversation-message-search' : undefined}
          data-testid="conversation-search-toggle"
          className={`rounded-md p-1.5 ${
            searchOpen
              ? 'bg-muted text-foreground'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Search size={18} />
        </button>
        <button
          type="button"
          onClick={() => navigate({ type: 'conversation', id, view: 'info' })}
          title={t('conversations.info.title', {
            defaultValue: 'Conversation info',
          })}
          className="text-muted-foreground hover:text-foreground rounded-md p-1.5"
        >
          <Info size={18} />
        </button>
      </div>
    ),
    [id, navigate, searchLabel, searchOpen, t],
  );

  useSetPageHeader(headerTitle, headerActions);

  const [sending, setSending] = useState(false);

  const sendMessage = async (data: Note) => {
    setSending(true);
    try {
      const payload: PostCreationData = {
        visibility: 'direct',
        audience: lastMessage?.audience ?? participants,
        type: 'note',
        data,
      };
      await createMessage(payload);
      await conversationQuery.refetch();
      await queryClient.invalidateQueries({
        queryKey: client.conversations.list.queryKey({}),
        refetchType: 'all',
      });
      return true;
    } catch (err) {
      toast.error(
        apiErrorMessage(
          err,
          t,
          t('conversations.sendError', {
            defaultValue: 'Failed to send message',
          }),
        ),
      );
      return false;
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (focusId) return;
    const list = listRef.current;
    if (!list) return;
    // Scroll the message list itself to the bottom. `scrollIntoView` (used
    // before) also scrolls ancestor scroll containers — the shell's `<main>`
    // and the document — which on initial load pulled the header, sidebar and
    // composer out of the viewport-locked shell. Scrolling the bounded list
    // directly keeps the thread contained (acceptance: outer page never moves).
    list.scrollTop = list.scrollHeight;
  }, [messages.length, focusId]);

  // The ?message= param sticks around after focusing, so scroll only the
  // first time the message renders — re-scrolling on every messages change
  // would fight the user while they read.
  const scrolledToMessageRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusId) {
      scrolledToMessageRef.current = null;
      return;
    }
    if (scrolledToMessageRef.current === focusId) return;
    const element = document.querySelector(`[data-message-id="${focusId}"]`);
    const list = listRef.current;
    if (!element || !list) return;
    scrolledToMessageRef.current = focusId;
    // Scroll the bounded message list to center the focused message instead of
    // `scrollIntoView`, which also scrolls ancestor containers — the shell's
    // `<main>` and the document — and shifted the viewport-locked layout.
    const delta =
      element.getBoundingClientRect().top -
      list.getBoundingClientRect().top -
      list.clientHeight / 2 +
      element.clientHeight / 2;
    list.scrollTop += delta;
  }, [focusId, messages]);

  useEffect(() => {
    if (!id) return;
    adjustUnseenCounts(queryClient, client, { clearConversation: id });
    void flushPostViews();
    return () => {
      void flushPostViews();
    };
  }, [id, client, queryClient, flushPostViews]);

  // The URL may point at any root of a merged 1:1 conversation (e.g.
  // notification links); unseen counts are merged under the pair's oldest
  // root, so clear that key once the conversation's first message is known.
  const firstMessageId = messages[0]?.id;
  useEffect(() => {
    if (!id || !firstMessageId || firstMessageId === id) return;
    adjustUnseenCounts(queryClient, client, {
      clearConversation: firstMessageId,
    });
  }, [id, firstMessageId, client, queryClient]);

  useEffect(() => {
    if (!id || !me || conversationQuery.isLoading) return;
    const unseenIds = messages
      .filter((m) => m.seen === false && m.profile.id !== me.id)
      .map((m) => m.id);
    if (unseenIds.length === 0) return;
    void markPostsSeen({ postIds: unseenIds });
  }, [id, me, messages, conversationQuery.isLoading, markPostsSeen]);

  if (conversationQuery.isLoading && messages.length === 0) {
    return (
      <div className="text-muted-foreground flex h-32 items-center justify-center text-sm">
        <LoadingSpinner />
      </div>
    );
  }

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      <header className="border-b">
        {participants.length === 1 && participants[0] ? (
          <ProfileCard profile={participants[0]} showAction={false} />
        ) : multipleParticipants ? (
          <button
            type="button"
            className="flex w-full min-w-0 items-center gap-2 p-3 text-left"
            onClick={() => setParticipantsOpen(true)}
            title={openParticipantsLabel}
            aria-haspopup="dialog"
          >
            <div className="flex shrink-0 -space-x-2">
              {participants.slice(0, 4).map((p) => (
                <Avatar key={p.id} profile={p} size={2.25} borderless />
              ))}
            </div>
            <div className="min-w-0 truncate text-sm font-medium">
              {participantNames}
            </div>
          </button>
        ) : null}
      </header>
      <ConversationParticipantsModal
        open={participantsOpen}
        onOpenChange={setParticipantsOpen}
        participants={participants}
      />
      {searchOpen ? (
        <div id="conversation-message-search">
          <DirectMessageSearch
            conversationId={id}
            autoFocus
            onSelect={(hit) => {
              const next = new URLSearchParams(searchParams);
              next.set('message', hit.message.id);
              setSearchParams(next);
              setSearchOpen(false);
            }}
          />
        </div>
      ) : null}

      <div
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-label={t('conversations.messageLog', {
          defaultValue: 'Messages',
        })}
        className="flex-1 min-h-0 overscroll-y-contain overflow-y-auto px-3"
      >
        {messages.map((m, index) => (
          <MessageInThread
            key={m.id}
            previous={messages[index - 1]}
            message={m}
            multipleParticipants={multipleParticipants}
            conversationRootId={id}
            highlighted={m.id === focusId}
          />
        ))}
      </div>

      {canCreate && (
        <ConversationComposer key={id} sending={sending} onSend={sendMessage} />
      )}
    </div>
  );
}
