/**
 * First-page/slide document previews (issue #2526).
 *
 * `DocumentAttachment` is RN's single choke point for document attachments
 * (published-post tiles via `GalleryDocument`, composer card via
 * `post-form/AttachmentCard`, messages via `FeedNote`). When the
 * server-generated first-page/slide thumbnail exists it must render above
 * the file icon/filename block; without it the card must keep the
 * icon-only look.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import type { MediaAttachmentData } from '@openpeepshq/common/types';

// The node jest env maps `@openpeepshq/common` to a budget module without
// formatSize — mirror the real shape, as ResourceCard.test.tsx does.
jest.mock('@openpeepshq/common', () => ({
  formatSize: (bytes: number): string => `${bytes} B`,
}));

jest.mock('../helpers', () => ({
  getFileType: () => 'pdf',
  getFileIcon: () => () => React.createElement('FileIcon'),
}));

jest.mock('../../icons', () => ({
  FileQuestionIcon: () => React.createElement('FileQuestionIcon'),
}));

jest.mock('../../custom/common', () => ({
  CachedImage: (props: { url: string }) =>
    React.createElement('CachedImage', { url: props.url }),
}));

jest.mock('../../ui/themed-text', () => ({
  ThemedText: (props: { children?: unknown }) =>
    React.createElement('ThemedText', null, props.children),
}));

jest.mock('../../ui/themed-view', () => ({
  ThemedView: (props: { children?: unknown }) =>
    React.createElement('ThemedView', null, props.children),
}));

import { DocumentAttachment } from './DocumentAttachment';

const documentAttachment = (previewUrl: string | null): MediaAttachmentData =>
  ({
    type: 'document',
    url: 'https://cdn.example/report.pdf',
    previewUrl,
    textUrl: null,
    filename: 'report.pdf',
    meta: { mimetype: 'application/pdf', size: 12345 },
  }) as MediaAttachmentData;

const renderCard = (attachment: MediaAttachmentData) => {
  let tree: ReturnType<typeof ReactTestRenderer.create>;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      React.createElement(DocumentAttachment, { attachment })
    );
  });
  return tree;
};

describe('DocumentAttachment first-page preview', () => {
  it('renders the first-page thumbnail above the icon block when a previewUrl exists', () => {
    const tree = renderCard(
      documentAttachment('https://cdn.example/thumbnail-report.webp')
    );
    const images = tree.root.findAllByType('CachedImage');
    expect(images.length).toBe(1);
    expect(images[0].props.url).toBe(
      'https://cdn.example/thumbnail-report.webp'
    );
    tree.unmount();
  });

  it('keeps the icon-only card when no previewUrl exists', () => {
    const tree = renderCard(documentAttachment(null));
    expect(tree.root.findAllByType('CachedImage').length).toBe(0);
    tree.unmount();
  });
});
