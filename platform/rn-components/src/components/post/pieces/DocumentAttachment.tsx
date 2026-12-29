import React from 'react';
import { formatSize, type MediaAttachmentData } from '@openpeepshq/common';
import { getFileIcon, getFileType } from '../helpers';
import { FileQuestionIcon } from '../../icons/index';
import { useMemo } from 'react';
import { CachedImage } from '../../custom/common';
import { ThemedText } from '../../ui/themed-text';
import { ThemedView } from '../../ui/themed-view';

interface DocumentAttachmentProps {
  attachment: MediaAttachmentData;
}

export const DocumentAttachment = ({ attachment }: DocumentAttachmentProps) => {
  const fileType = useMemo(() => getFileType(attachment), [attachment]);
  const Icon = useMemo(
    () =>
      attachment.type === 'document' ? getFileIcon(fileType) : FileQuestionIcon,
    [attachment, fileType]
  );
  return (
    <ThemedView className="w-full flex flex-col items-start gap-3">
      {attachment.previewUrl ? (
        <ThemedView className="h-64 w-full overflow-hidden rounded-lg">
          <CachedImage
            url={attachment.previewUrl}
            className="h-full w-full"
            resizeMode="contain"
          />
        </ThemedView>
      ) : null}
      <ThemedView className="bg-surface flex size-10 items-center justify-center rounded-md p-1">
        <Icon className="text-foreground" />
      </ThemedView>
      <ThemedText className="break-all text-base font-medium w-full">
        {attachment.filename}
      </ThemedText>
      {attachment.description &&
        attachment.description !== attachment.filename && (
          <ThemedText className="text-muted-foreground text-sm w-full">
            {attachment.description}
          </ThemedText>
        )}
      {attachment?.meta?.size && (
        <ThemedText className="text-muted-foreground text-sm w-full">
          {formatSize(attachment?.meta?.size || 0)}
        </ThemedText>
      )}
    </ThemedView>
  );
};
