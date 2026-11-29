import { useMemo, useState } from 'react';
import {
  canSubmitPostContent,
  pollOptionsWithinLimit,
  POST_MAX_VISIBLE_LENGTH,
  resolvePollOptionContents,
  visibleTextLength,
} from '@openpeepshq/common';
import type {
  MediaAttachmentData,
  PostDataUnion,
  PublicPost,
} from '@openpeepshq/common/types';
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@openpeepshq/react-ui';
import { useOpenpeeps } from '../../../contexts/openpeeps';
import { useT } from '../../../i18n';
import { OpenpeepsMarkdown } from '../../markdown/OpenpeepsMarkdown';
import { ComposeAttachments } from './ComposeAttachments';
import { ComposePreviewLinks } from './ComposePreviewLinks';
import { OpenpeepsRichMarkdownInput } from './OpenpeepsRichMarkdownInput';
import { PollComposerFields, pollOptionLabel } from './PollComposerFields';
import { apiErrorMessage } from '../../../lib/apiErrorMessage';

export interface EditPostModalProps {
  post: PublicPost;
  onClose: () => void;
}

const toDatetimeLocal = (iso?: string): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function EditPostModal({ post, onClose }: EditPostModalProps) {
  const t = useT();
  const { openpeepsApi } = useOpenpeeps();
  const updatePost = openpeepsApi.updatePostAction({ id: post.id });

  const [data, setData] = useState<PostDataUnion>(post.data);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const content =
    data.type === 'note' || data.type === 'question'
      ? (data.content ?? '')
      : '';

  const pollOptions =
    data.type === 'question' ? data.options.map((o) => o.content) : [];

  const resolvedPollOptions = resolvePollOptionContents(pollOptions, (index) =>
    pollOptionLabel(index, t),
  );
  const pollOptionsValid =
    resolvedPollOptions.length >= 2 &&
    pollOptionsWithinLimit(resolvedPollOptions);

  const publish = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const payload =
        data.type === 'question'
          ? {
              ...data,
              options: resolvedPollOptions.map((optionContent) => ({
                type: 'note' as const,
                content: optionContent,
              })),
            }
          : data;
      await updatePost(payload);
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, t));
    } finally {
      setSubmitting(false);
    }
  };

  const setContent = (nextContent: string) => {
    if (data.type === 'note' || data.type === 'question') {
      setData({ ...data, content: nextContent });
    }
  };

  const setAttachments = (attachments: MediaAttachmentData[]) => {
    if (data.type === 'note' || data.type === 'question') {
      setData({ ...data, attachments });
    }
  };

  const visibleContentLength = visibleTextLength(content);

  const canSave = useMemo(() => {
    if (data.type === 'question') {
      return canSubmitPostContent({
        visibleContentLength,
        attachmentsLength: data.attachments?.length ?? 0,
        composerType: 'question',
        pollOptionsValid,
      });
    }
    if (data.type === 'note') {
      return canSubmitPostContent({
        visibleContentLength,
        attachmentsLength: data.attachments?.length ?? 0,
        composerType: 'note',
      });
    }
    return true;
  }, [data, visibleContentLength, pollOptionsValid]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {t('posts.edit.title', { defaultValue: 'Edit post' })}
          </DialogTitle>
        </DialogHeader>

        {data.type === 'question' ? (
          <>
            {/* Question uses the visual editor directly: its toolbar already
                carries the rich-text / source switch, so no external
                Markdown / Rich text toggle and no markdown preview. */}
            <OpenpeepsRichMarkdownInput
              value={content}
              onChange={setContent}
              maxLength={POST_MAX_VISIBLE_LENGTH}
              compact
            />
            <ComposePreviewLinks content={content} />
            <PollComposerFields
              options={pollOptions}
              onOptionsChange={(options) =>
                setData({
                  ...data,
                  options: options.map((text) => ({
                    type: 'note' as const,
                    content: text,
                  })),
                })
              }
              expiresAt={toDatetimeLocal(data.expiresAt)}
              onExpiresAtChange={(value) =>
                setData({
                  ...data,
                  expiresAt: value ? new Date(value).toISOString() : undefined,
                })
              }
              multiple={data.multiple}
              onMultipleChange={(value) =>
                setData({ ...data, multiple: value })
              }
              votersVisible={data.votersVisible}
              onVotersVisibleChange={(value) =>
                setData({ ...data, votersVisible: value })
              }
            />
          </>
        ) : data.type === 'note' ? (
          <>
            {/* Note editing uses the visual editor directly (no external
                toggle, no markdown preview) — the toolbar's rich-text /
                source switch is enough. */}
            <OpenpeepsRichMarkdownInput
              value={content}
              onChange={setContent}
              maxLength={POST_MAX_VISIBLE_LENGTH}
              compact
            />
            <ComposePreviewLinks content={content} />
            <ComposeAttachments
              attachments={data.attachments ?? []}
              onChange={setAttachments}
            />
          </>
        ) : (
          <OpenpeepsMarkdown
            source={
              data.type === 'article'
                ? data.content
                : data.type === 'event'
                  ? data.content
                  : ''
            }
            mentions={post.mentions}
          />
        )}

        {error ? <p className="text-error text-sm">{error}</p> : null}

        <DialogActions
          cancelLabel={t('common.actions.cancel', { defaultValue: 'Cancel' })}
          onCancel={onClose}
          actionLabel={
            submitting
              ? t('common.saving', { defaultValue: 'Saving…' })
              : t('common.actions.save', { defaultValue: 'Save' })
          }
          onAction={publish}
          disabled={submitting || !canSave}
        />
      </DialogContent>
    </Dialog>
  );
}
