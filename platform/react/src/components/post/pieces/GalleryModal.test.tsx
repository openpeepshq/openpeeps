/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { MediaAttachmentData } from '@openpeepshq/common/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../i18n', () => ({ useT: () => (key: string) => key }));

import { GalleryModal } from './GalleryModal';

const documentAttachment = (previewUrl: string | null) =>
  ({
    type: 'document',
    url: 'https://cdn.example/report.pdf',
    previewUrl,
    textUrl: null,
    filename: 'report.pdf',
    meta: { mimetype: 'application/pdf', size: 12345 },
  }) as MediaAttachmentData;

describe('GalleryModal document pane (#2526)', () => {
  let container: HTMLDivElement;
  let root: Root;

  // The modal renders through a portal, so it is queried on the dialog.
  const renderDialog = (attachment: MediaAttachmentData) => {
    act(() => {
      root.render(
        <GalleryModal attachments={[attachment]} onClose={vi.fn()} />,
      );
    });
    return document.querySelector('[role="dialog"]');
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it.each([
    ['with', 'https://cdn.example/thumbnail-report.webp'],
    ['without', null],
  ])('keeps the name and file link %s a preview', (_case, previewUrl) => {
    const dialog = renderDialog(documentAttachment(previewUrl));

    expect(dialog?.querySelector('img')?.getAttribute('src') ?? null).toBe(
      previewUrl,
    );
    expect(dialog?.textContent).toContain('report.pdf');
    expect(dialog?.querySelector('a')?.getAttribute('href')).toBe(
      'https://cdn.example/report.pdf',
    );
  });
});
