/** @vitest-environment jsdom */
// Issue #2526 (review suggestion 1): the published-post document tile branch
// of `Attachments.tsx` has no unit coverage. A document with a server
// thumbnail must render that image in its tile (opening the gallery modal on
// tap); a document without one keeps the filename fallback.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  staticRender: { enabled: false },
}));

vi.mock('../../markdown/staticRender', () => ({
  useStaticRender: () => mocks.staticRender,
}));

vi.mock('./AudioAttachment', () => ({
  AudioAttachment: () => null,
  isAudioAttachment: (att: { meta?: { mimetype?: string } }) =>
    att.meta?.mimetype?.startsWith('audio/') ?? false,
}));

vi.mock('./GalleryModal', () => ({
  GalleryModal: () => null,
}));

vi.mock('../VideoPlayOverlay', () => ({
  VideoPlayOverlay: () => null,
}));

import { Attachments } from './Attachments';
import type {
  MediaAttachmentData,
  PublicPost,
} from '@openpeepshq/common/types';

const documentAttachment = (previewUrl: string | null): MediaAttachmentData =>
  ({
    type: 'document',
    url: 'https://cdn.example/report.pdf',
    previewUrl,
    textUrl: null,
    filename: 'report.pdf',
    meta: { mimetype: 'application/pdf', size: 12345 },
  }) as MediaAttachmentData;

const renderAttachments = (attachments: MediaAttachmentData[]) => {
  const post = { data: { attachments } } as unknown as PublicPost;
  const container = document.createElement('div');
  document.body.appendChild(container);
  let root: Root | undefined;
  act(() => {
    root = createRoot(container);
    root.render(<Attachments post={post} />);
  });
  return { container, root };
};

describe('Attachments document tile preview (web, issue #2526)', () => {
  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    mocks.staticRender.enabled = false;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('renders the server thumbnail in the document tile', () => {
    const { container } = renderAttachments([
      documentAttachment('https://cdn.example/thumbnail-report.webp'),
    ]);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe(
      'https://cdn.example/thumbnail-report.webp',
    );
    // The filename fallback is replaced by the preview.
    expect(container.textContent).not.toContain('report.pdf');
  });

  it('keeps the filename fallback for a document without a preview', () => {
    const { container } = renderAttachments([documentAttachment(null)]);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('report.pdf');
    expect(container.textContent).toContain('application/pdf');
  });

  it('keeps the preview tile a gallery-opening button', () => {
    const { container } = renderAttachments([
      documentAttachment('https://cdn.example/thumbnail-report.webp'),
    ]);
    const button = container.querySelector('button');
    expect(button).not.toBeNull();
    expect(button?.getAttribute('type')).toBe('button');
    expect(container.querySelector('img')?.closest('button')).not.toBeNull();
  });

  // An attachment with no server `type` is not classified as a document, so
  // it keeps the filename chip instead of rendering a preview.
  it('keeps the filename fallback for an unlabeled attachment with a document mimetype', () => {
    const att = {
      ...documentAttachment('https://cdn.example/thumbnail-report.webp'),
      type: '',
    };
    const { container } = renderAttachments([att as MediaAttachmentData]);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('report.pdf');
  });
});
