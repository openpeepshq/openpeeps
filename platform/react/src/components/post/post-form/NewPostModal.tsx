import { useEffect, useMemo, useState } from 'react';
import {
  AudioLines,
  ChevronDown,
  Image,
  Megaphone,
  Mic,
  Paperclip,
} from 'lucide-react';
import {
  canAnnouncePosts,
  canSubmitPostContent,
  POLL_DEFAULT_EXPIRY_MS,
  isCommunityWideVisibility,
  pollOptionsWithinLimit,
  POST_MAX_VISIBLE_LENGTH,
  resolvePollOptionContents,
  visibleTextLength,
  type GroupWithMeta,
  type MediaAttachmentData,
  type PostCreationData,
  type PublicProfile,
  type VisibilityType,
} from '@openpeepshq/common';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@openpeepshq/react-ui';
import { useOpenpeeps } from '../../../contexts/openpeeps';
import { useT } from '../../../i18n';
import { useServerInfo } from '../../server-data';
import { useDefaultVisibility } from '../visibility';
import { useCurrentProfile } from '../../layout/IdentityContext';
import {
  defaultNewNote,
  defaultNewQuestion,
  useNewPostStores,
} from '../../../stores/newPosts';
import { withAuthorInAudience } from '../../../lib/audienceSetting';
import { apiErrorMessage } from '../../../lib/apiErrorMessage';
import { useComposeAttachments } from './ComposeAttachments';
import { ComposePreviewLinks } from './ComposePreviewLinks';
import { OpenpeepsRichMarkdownInput } from './OpenpeepsRichMarkdownInput';
import { PollComposerFields, pollOptionLabel } from './PollComposerFields';
import { PostAudienceSelector } from './PostAudienceSelector';
import { PostTypeSwitcher } from './PostTypeSwitcher';
import { audienceSummary } from './audienceChoices';
import { Avatar, ProfileBadge } from '../../profile';

/**
 * Convert a stored UTC ISO string to the `datetime-local` input format in the
 * browser's local wall time.
 *
 * The poll expiry is persisted as a UTC ISO string, but a rehydrated question
 * draft is sliced through this function on the next mount and later re-parsed
 * as *local* wall time on submit. That round trip shifts the displayed/kept
 * expiry by the local UTC offset (e.g. a stored `…T12:00:00Z` renders as
 * `13:00` in UTC+1 and is republished as `…T12:00:00Z` next session). The
 * shift is accepted as cosmetic: the default expiry is ~30 days out and every
 * fresh mount regenerates it, so the offset never changes which day a poll
 * closes.
 */
const toDatetimeLocal = (iso?: string): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// Same default expiry *offset* the shared `toQuestion` helper and the native
// composer use (`POLL_DEFAULT_EXPIRY_MS`), so new polls and reply polls agree.
// Note the stored *format* differs: this modal keeps a `datetime-local`
// string (converted on submit), while `toQuestion` and the native store keep
// an ISO UTC string — a draft carried between them renders a different
// initial expiry value in the input.
const defaultPollExpiry = (): string =>
  toDatetimeLocal(new Date(Date.now() + POLL_DEFAULT_EXPIRY_MS).toISOString());

export interface NewPostToast {
  type: 'success' | 'error';
  message: string;
}

export interface NewPostModalProps {
  visibility?: VisibilityType;
  group?: GroupWithMeta;
  initialContent?: string;
  onClose: () => void;
  onToast: (toast: NewPostToast) => void;
}

type ComposerType = 'note' | 'question';

export function NewPostModal({
  visibility: initialVisibility,
  group,
  initialContent,
  onClose,
  onToast,
}: NewPostModalProps) {
  const t = useT();
  const serverInfo = useServerInfo();
  const defaultVisibility = useDefaultVisibility();
  const me = useCurrentProfile();
  const stores = useNewPostStores();
  const { openpeepsApi } = useOpenpeeps();
  const createPost = openpeepsApi.createPostAction();
  const announcePost = openpeepsApi.admin.announcePostAction();
  const joinGroup = openpeepsApi.joinGroupAction();

  const noteDraft = stores.note.data;
  const questionDraft = stores.question.data;
  const draftContent = (type: ComposerType): string => {
    const data = type === 'question' ? stores.question.data : stores.note.data;
    return data.type === type ? (data.content ?? '') : '';
  };

  const [composerType, setComposerType] = useState<ComposerType>('note');
  const [visibility, setVisibility] = useState<VisibilityType>(
    group ? 'group' : (initialVisibility ?? defaultVisibility),
  );
  const [groupId, setGroupId] = useState<string | undefined>(group?.id);
  const [content, setContent] = useState(
    initialContent ?? draftContent('note'),
  );
  const [attachments, setAttachments] = useState<MediaAttachmentData[]>(
    noteDraft.type === 'note' ? (noteDraft.attachments ?? []) : [],
  );
  const [audience, setAudience] = useState<PublicProfile[]>([]);
  const [pollOptions, setPollOptions] = useState<string[]>(() => {
    const opts =
      questionDraft.type === 'question'
        ? questionDraft.options.map((o) => o.content)
        : undefined;
    return opts && opts.length >= 2 ? opts : ['', ''];
  });
  const [expiresAt, setExpiresAt] = useState<string>(() => {
    const stored =
      questionDraft.type === 'question' ? questionDraft.expiresAt : undefined;
    return stored ? toDatetimeLocal(stored) : defaultPollExpiry();
  });
  const [multiple, setMultiple] = useState(
    questionDraft.type === 'question' ? !!questionDraft.multiple : false,
  );
  const [votersVisible, setVotersVisible] = useState(
    questionDraft.type === 'question' ? !!questionDraft.votersVisible : false,
  );
  const [notify, setNotify] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [audienceOpen, setAudienceOpen] = useState(false);

  const composeAttachments = useComposeAttachments({
    attachments,
    onChange: setAttachments,
  });

  const selectComposerType = (next: ComposerType) => {
    if (next === composerType) return;
    // The note body and poll question share one field: typed text carries
    // over as-is, while an empty composer picks up the destination's stored
    // draft instead of showing a half-restored poll (options, no question).
    setContent(content.trim() ? content : draftContent(next));
    setComposerType(next);
  };

  // Persist the active draft so note/poll content survives a modal close and
  // a later reopen of the same composer.
  useEffect(() => {
    const targetGroupId = group?.id ?? groupId;
    const shared = {
      visibility: group ? ('group' as const) : visibility,
      groupId: targetGroupId,
      audience: visibility === 'direct' ? audience : undefined,
      mentions: [],
    };
    if (composerType === 'question') {
      stores.question = {
        ...defaultNewQuestion(serverInfo.publicContent),
        ...shared,
        data: {
          type: 'question',
          content,
          options: pollOptions.map((text) => ({
            type: 'note' as const,
            content: text,
          })),
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
          multiple,
          votersVisible,
        },
      };
    } else {
      stores.note = {
        ...defaultNewNote(serverInfo.publicContent),
        ...shared,
        data: {
          type: 'note',
          content,
          attachments: attachments.length ? attachments : undefined,
        },
      };
    }
  }, [
    composerType,
    content,
    attachments,
    pollOptions,
    expiresAt,
    multiple,
    votersVisible,
    visibility,
    groupId,
    audience,
  ]);

  const canNotify = useMemo(() => canAnnouncePosts(me?.roles), [me?.roles]);
  const showNotify = canNotify && isCommunityWideVisibility(visibility);

  const selectedGroupName = useMemo(() => {
    if (!groupId) return undefined;
    if (group?.id === groupId) {
      return group.displayName ?? group.handle;
    }
    return me?.memberships?.find((m) => m.group.id === groupId)?.group
      .displayName;
  }, [group, groupId, me?.memberships]);

  useEffect(() => {
    if (!serverInfo.publicContent && visibility === 'public') {
      setVisibility('local');
    }
  }, [serverInfo.publicContent, visibility]);

  const trimmedContent = content.trim();
  const visibleContentLength = visibleTextLength(trimmedContent);
  const resolvedPollOptions = resolvePollOptionContents(pollOptions, (index) =>
    pollOptionLabel(index, t),
  );
  const pollOptionsValid =
    resolvedPollOptions.length >= 2 &&
    pollOptionsWithinLimit(resolvedPollOptions);

  // Block while uploading, and require enough content for the active
  // composer type.
  const canSubmit = useMemo(() => {
    if (submitting || composeAttachments.pending) return false;
    if (visibility === 'direct' && audience.length === 0) return false;
    if (visibility === 'group' && !group?.id && !groupId) return false;
    return canSubmitPostContent({
      visibleContentLength,
      attachmentsLength: attachments.length,
      composerType: composerType === 'question' ? 'question' : 'note',
      pollOptionsValid,
    });
  }, [
    submitting,
    composeAttachments.pending,
    visibility,
    audience.length,
    group?.id,
    groupId,
    composerType,
    visibleContentLength,
    pollOptionsValid,
    attachments.length,
  ]);

  const publish = async (saveAsDraft = false) => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const targetGroupId = group?.id ?? groupId;
      let payload: PostCreationData;
      if (composerType === 'question') {
        payload = {
          ...defaultNewQuestion(serverInfo.publicContent),
          visibility: group ? 'group' : visibility,
          groupId: targetGroupId,
          audience:
            visibility === 'direct'
              ? withAuthorInAudience(audience, me)
              : undefined,
          data: {
            type: 'question',
            content: trimmedContent,
            options: resolvedPollOptions.map((text) => ({
              type: 'note' as const,
              content: text,
            })),
            expiresAt: expiresAt
              ? new Date(expiresAt).toISOString()
              : undefined,
            multiple,
            votersVisible,
          },
        };
      } else {
        payload = {
          ...defaultNewNote(serverInfo.publicContent),
          visibility: group ? 'group' : visibility,
          groupId: targetGroupId,
          audience:
            visibility === 'direct'
              ? withAuthorInAudience(audience, me)
              : undefined,
          data: {
            type: 'note',
            content: trimmedContent,
            attachments: attachments.length ? attachments : undefined,
          },
        };
      }

      // Posting into a group you haven't joined yet auto-joins you first, so
      // the post lands as a member.
      if (
        targetGroupId &&
        !me?.memberships?.some((m) => m.group.id === targetGroupId)
      ) {
        await joinGroup({ id: targetGroupId });
      }

      const response = await createPost({ ...payload, draft: saveAsDraft });
      if (saveAsDraft) {
        if (composerType === 'question') {
          stores.resetNewQuestionState();
        } else {
          stores.resetNewNoteState();
        }
        onToast({
          type: 'success',
          message: t('posts.create.draftSavedToast', {
            defaultValue: 'Draft saved',
          }),
        });
        onClose();
        return;
      }
      if (notify && showNotify && response?.id) {
        await announcePost({ id: response.id });
      }
      if (composerType === 'question') {
        stores.resetNewQuestionState();
      } else {
        stores.resetNewNoteState();
      }
      onToast({
        type: 'success',
        message: t('posts.create.successToast', {
          defaultValue: 'Post created successfully',
        }),
      });
      onClose();
    } catch (err) {
      // Keep the modal open on failure so the draft stays visible and
      // editable. The toast maps the server's error.* key to a translated
      // string; mappable keys surface, anything else keeps the generic.
      onToast({
        type: 'error',
        message: apiErrorMessage(
          err,
          t,
          t('posts.create.errorGeneric', {
            defaultValue: 'An error occurred while creating the post',
          }),
        ),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="flex max-h-[90vh] max-w-xl flex-col gap-0 overflow-hidden p-0">
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-6 pb-4 pt-6">
            <DialogHeader>
              <DialogTitle>
                {t('posts.newPost.title', { defaultValue: 'New post' })}
              </DialogTitle>
            </DialogHeader>

            {!group && me ? (
              <button
                type="button"
                title={t('posts.form.changeAudience', {
                  defaultValue: 'Change audience',
                })}
                className="hover:bg-surface rounded-button flex w-full items-center gap-3 border p-3 text-left"
                onClick={() => setAudienceOpen(true)}
              >
                <Avatar profile={me} size={3} borderless />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-1 font-medium capitalize">
                    {me.displayName ?? me.handle}
                    <ChevronDown className="text-muted-foreground size-4" />
                  </span>
                  <span className="text-muted-foreground text-sm">
                    {visibility === 'direct' && audience.length > 0 ? (
                      <span className="flex flex-wrap gap-1">
                        {audience.map((profile) => (
                          <ProfileBadge key={profile.id} profile={profile} />
                        ))}
                      </span>
                    ) : (
                      audienceSummary(
                        visibility,
                        t,
                        selectedGroupName,
                        audience.length,
                      )
                    )}
                  </span>
                </span>
              </button>
            ) : null}

            {/* Note and question both use the visual editor directly: its
                toolbar already carries the rich-text / source switch, so no
                external Markdown / Rich text toggle and no markdown preview
                here. The budget is the shared post limit (visible text). */}
            <OpenpeepsRichMarkdownInput
              value={content}
              onChange={setContent}
              maxLength={POST_MAX_VISIBLE_LENGTH}
              testId="posts-composer-content"
              compact
              placeholder={
                composerType === 'question'
                  ? t('posts.form.poll.question', {
                      defaultValue: 'Poll question…',
                    })
                  : t('posts.form.note.placeholder', {
                      defaultValue: 'What is on your mind?',
                    })
              }
            />

            <ComposePreviewLinks content={content} />

            {composerType === 'note' ? composeAttachments.previews : null}

            {composerType === 'question' ? (
              <PollComposerFields
                options={pollOptions}
                onOptionsChange={setPollOptions}
                expiresAt={expiresAt}
                onExpiresAtChange={setExpiresAt}
                multiple={multiple}
                onMultipleChange={setMultiple}
                votersVisible={votersVisible}
                onVotersVisibleChange={setVotersVisible}
              />
            ) : null}

            {showNotify ? (
              <div className="flex w-full items-center justify-between py-1">
                <div className="flex items-center gap-2">
                  <Megaphone className="size-5" />
                  <p className="text-base">
                    {t('posts.form.notifyEveryone', {
                      defaultValue: 'Notify everyone',
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={notify}
                  onClick={() => setNotify((v) => !v)}
                  className={`relative h-5 w-9 rounded-full transition ${
                    notify ? 'bg-primary' : 'bg-input'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 size-4 rounded-full bg-white transition ${
                      notify ? 'left-4' : 'left-0.5'
                    }`}
                  />
                </button>
              </div>
            ) : null}
          </div>

          <DialogFooter className="flex-col items-stretch gap-0 border-t-0 px-6 py-4 sm:flex-col">
            <div className="flex w-full items-center justify-between">
              {/* Polls can't display media, so the pickers are note-only —
                  matching ReplyModal and the native `hideMedia` gating. */}
              {composerType === 'note' ? (
                <div className="flex items-center gap-x-2">
                  <button
                    type="button"
                    title={t('posts.form.addImage', {
                      defaultValue: 'Add Media',
                    })}
                    onClick={composeAttachments.openImagePicker}
                    className="hover:bg-surface rounded-button p-2"
                  >
                    <Image className="size-5" />
                  </button>
                  <button
                    type="button"
                    title={t('posts.form.addAudio', {
                      defaultValue: 'Add audio',
                    })}
                    onClick={composeAttachments.openAudioPicker}
                    className="hover:bg-surface rounded-button p-2"
                  >
                    <AudioLines className="size-5" />
                  </button>
                  <button
                    type="button"
                    title={t('posts.form.recordVoice', {
                      defaultValue: 'Record voice note',
                    })}
                    aria-label={t('posts.form.recordVoice', {
                      defaultValue: 'Record voice note',
                    })}
                    onClick={composeAttachments.openVoiceRecorder}
                    className="hover:bg-surface rounded-button p-2"
                  >
                    <Mic className="size-5" aria-hidden="true" />
                    <span className="sr-only">
                      {t('posts.form.recordVoice', {
                        defaultValue: 'Record voice note',
                      })}
                    </span>
                  </button>
                  <button
                    type="button"
                    title={t('posts.form.addDocument', {
                      defaultValue: 'Add Document',
                    })}
                    onClick={composeAttachments.openDocumentPicker}
                    className="hover:bg-surface rounded-button p-2"
                  >
                    <Paperclip className="size-5" />
                  </button>
                </div>
              ) : null}

              <PostTypeSwitcher
                type={composerType}
                onSelect={selectComposerType}
                onClose={onClose}
                visibility={group ? 'group' : visibility}
                groupId={group?.id ?? groupId}
              />
            </div>

            <div className="border-border-2 my-2 w-full border-t" />

            <div className="flex items-center justify-end gap-x-2">
              <Button
                variant="ghost"
                action={() => publish(true)}
                // The server hard-rejects a direct-message draft
                // (error.draftNotDirect), so don't offer it here.
                disabled={!canSubmit || submitting || visibility === 'direct'}
                data-testid="posts-composer-save-draft"
              >
                {t('posts.create.saveDraft', { defaultValue: 'Save draft' })}
              </Button>
              <Button
                variant="default"
                action={publish}
                disabled={!canSubmit}
                data-testid="posts-composer-publish"
              >
                {submitting
                  ? t('common.posting', { defaultValue: 'Posting…' })
                  : t('posts.create.submit', { defaultValue: 'Post' })}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {composeAttachments.inputs}

      {!group ? (
        <PostAudienceSelector
          open={audienceOpen}
          onClose={() => setAudienceOpen(false)}
          type={composerType}
          visibility={visibility}
          groupId={groupId}
          audience={audience}
          onConfirm={(settings) => {
            setVisibility(settings.visibility);
            setGroupId(settings.groupId ?? undefined);
            setAudience(settings.audience ?? []);
          }}
        />
      ) : null}
    </>
  );
}
