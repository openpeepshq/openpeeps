/**
 * Report flow (#1775, round-1 review item 5): after a successful report
 * submission the "Report sent" toast must fire. The modal's two-step flow
 * (category/comment -> confirm) is driven through the mocked DialogActions;
 * the toast spy pins the exact message the user sees.
 */
// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportProfileOrPostModal } from './ReportProfileOrPostModal';

// The toast message comes from `t(key, { defaultValue })`, and the
// defaultValue equals the en locale copy — so return the defaultValue (the
// true user-facing string).
const t = vi.hoisted(
  () =>
    (key: string, opts?: { defaultValue?: string }): string =>
      opts?.defaultValue ?? key,
);

const toastSuccess = vi.hoisted(() => vi.fn());
const createReport = vi.hoisted(() => vi.fn(async () => ({})));

vi.mock('@openpeepshq/react-ui', () => ({
  Dialog: ({ open, children }: { open?: boolean; children: ReactNode }) =>
    open ? createElement('div', { 'data-testid': 'dialog' }, children) : null,
  DialogContent: ({ children }: { children: ReactNode }) =>
    createElement('div', null, children),
  DialogHeader: ({ children }: { children: ReactNode }) =>
    createElement('div', null, children),
  DialogTitle: ({ children }: { children: ReactNode }) =>
    createElement('h2', null, children),
  Textarea: (props: { children?: ReactNode }) =>
    createElement('textarea', props),
  DialogActions: ({
    cancelLabel,
    actionLabel,
    onAction,
    onCancel,
    disabled,
  }: {
    cancelLabel?: ReactNode;
    actionLabel?: ReactNode;
    onAction?: () => void;
    onCancel?: () => void;
    disabled?: boolean;
  }) =>
    createElement(
      'div',
      null,
      onCancel != null
        ? createElement(
            'button',
            { 'data-testid': 'dialog-cancel', onClick: onCancel },
            cancelLabel,
          )
        : null,
      createElement(
        'button',
        { 'data-testid': 'dialog-action', onClick: onAction, disabled },
        actionLabel,
      ),
    ),
}));

vi.mock('../../contexts/openpeeps', () => ({
  useOpenpeeps: () => ({
    openpeepsApi: { createReportAction: () => createReport },
  }),
}));

vi.mock('../../i18n', () => ({
  useT: () => t,
}));

vi.mock('../server-data', () => ({
  useServerInfo: () => ({
    communityConfig: { info: { name: 'Test' } },
  }),
}));

vi.mock('../layout/ToastProvider', () => ({
  useToast: () => ({ success: toastSuccess }),
}));

// Minimal profile standing in for PublicProfile; the modal only reads
// `profile.id` for the report payload.
const profile = { id: 'profile-1', handle: 'test' } as never;
const onClose = () => undefined;

describe('ReportProfileOrPostModal success toast (#1775)', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    toastSuccess.mockClear();
    createReport.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
    root = undefined;
    container = undefined;
  });

  const click = (testId: string) => {
    const el = container!.querySelector(`[data-testid="${testId}"]`);
    expect(el).not.toBeNull();
    act(() => {
      (el as HTMLButtonElement).click();
    });
  };

  it('fires the "Report sent" toast after a successful submission', async () => {
    act(() => {
      root!.render(
        createElement(ReportProfileOrPostModal, {
          reportType: 'profile',
          profile,
          open: true,
          onClose,
        }),
      );
    });
    expect(toastSuccess).not.toHaveBeenCalled();

    // Step 1 -> 2 (Continue), then submit (Send report).
    click('dialog-action');
    await act(async () => {
      (
        container!.querySelector<HTMLButtonElement>(
          '[data-testid="dialog-action"]',
        ) as HTMLButtonElement
      ).click();
      await Promise.resolve();
    });

    expect(createReport).toHaveBeenCalledWith(
      expect.objectContaining({
        profileId: 'profile-1',
        report: expect.objectContaining({ category: 'spam' }),
      }),
    );
    expect(toastSuccess).toHaveBeenCalledWith('Report sent');
  });
});
