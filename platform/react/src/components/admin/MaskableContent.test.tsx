/** @vitest-environment jsdom */
/**
 * `MaskableContent` (issue #441): reported post/profile content in the
 * moderation UI must be masked (blurred, content inert) until the
 * moderator confirms "Reveal", which unblurs the content and posts the
 * `report.content.reveal` audit entry with the report + content ids.
 *
 * Only the React hooks (i18n, openpeeps api) are stubbed — the component's
 * own state machine (blurred by default, confirm dialog, reveal call
 * shape, reveal-on-audit-failure) is exercised for real.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MaskableContent } from './MaskableContent';

const state = vi.hoisted(() => ({
  revealReport: vi.fn(),
  lastPathParams: undefined as { reportId: string } | undefined,
}));

vi.mock('../../index', () => ({
  useT: () => (key: string, opts?: { defaultValue?: string }) =>
    opts?.defaultValue ?? key,
  useOpenpeeps: () => ({
    openpeepsApi: {
      admin: {
        // `revealReportAction(defaultPathParams) => (input) => Promise`
        revealReportAction:
          (pathParams?: { reportId: string }) => (input: unknown) => {
            state.lastPathParams = pathParams;
            return state.revealReport(input);
          },
      },
    },
  }),
}));

vi.mock('../../lib/apiErrorMessage', () => ({
  apiErrorMessage: (err: unknown) =>
    err instanceof Error ? err.message : String(err),
}));

vi.mock('@openpeepshq/react-ui', async () => {
  const React = await import('react');
  const Actions = (props: {
    cancelLabel?: string;
    actionLabel?: string;
    onCancel?: () => void;
    onAction?: () => void;
  }) =>
    React.createElement(
      'div',
      null,
      React.createElement(
        'button',
        { type: 'button', onClick: props.onCancel },
        props.cancelLabel,
      ),
      React.createElement(
        'button',
        { type: 'button', onClick: props.onAction },
        props.actionLabel,
      ),
    );
  return {
    Button: (props: {
      title?: string;
      children?: React.ReactNode;
      action?: () => void;
    }) =>
      React.createElement(
        'button',
        { type: 'button', title: props.title, onClick: props.action },
        props.children,
      ),
    Dialog: (props: { open?: boolean; children?: React.ReactNode }) =>
      props.open ? React.createElement('div', null, props.children) : null,
    DialogActions: Actions,
    DialogContent: (props: { children?: React.ReactNode }) =>
      React.createElement('div', null, props.children),
    DialogHeader: (props: { children?: React.ReactNode }) =>
      React.createElement('div', null, props.children),
    DialogTitle: (props: { children?: React.ReactNode }) =>
      React.createElement('h2', null, props.children),
  };
});

describe('MaskableContent (#441)', () => {
  let root: Root | undefined;
  let container: HTMLDivElement | undefined;

  const render = (props?: Partial<Parameters<typeof MaskableContent>[0]>) => {
    act(() => {
      root?.render(
        createElement(MaskableContent, {
          reportId: 'report-1',
          contentType: 'post',
          contentId: 'post-1',
          children: 'SECRET CONTENT',
          ...props,
        }),
      );
    });
  };

  const revealButton = () =>
    container!.querySelector<HTMLButtonElement>(
      'button[title="Reveal content"]',
    );
  /** The dialog's confirm button: same label, but no `title` attribute. */
  const confirmRevealButton = () =>
    [...container!.querySelectorAll('button')].find(
      (b) =>
        b.getAttribute('title') === null && b.textContent === 'Reveal content',
    );

  /** Replace the real localStorage with a stub that throws on reads/writes. */
  const stubLocalStorage = (storage: {
    getItem: (k: string) => unknown;
    setItem: (k: string, v: string) => void;
  }) => {
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(storage.getItem),
      setItem: vi.fn(storage.setItem),
    });
  };

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    state.revealReport.mockReset();
    state.revealReport.mockResolvedValue({ success: true });
    state.lastPathParams = undefined;
    window.localStorage.clear();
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

  it('masks by default: content is blurred/inert and the Reveal button is shown', () => {
    render();
    const masked = container!.querySelector('[aria-hidden="true"]');
    expect(masked).not.toBeNull();
    expect(masked!.textContent).toContain('SECRET CONTENT');
    expect(masked!.className).toContain('blur-sm');
    expect(masked!.className).toContain('pointer-events-none');
    expect(revealButton()).not.toBeNull();
    // No confirm dialog open yet.
    expect(confirmRevealButton()).not.toBeTruthy();
  });

  it('opening the dialog does not reveal or call the audit endpoint', () => {
    render();
    act(() => {
      revealButton()!.click();
    });
    expect(confirmRevealButton()).not.toBeNull();
    expect(state.revealReport).not.toHaveBeenCalled();
    expect(container!.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('confirming reveals: unblurs, re-enables content, and posts the audit entry with report + content ids', async () => {
    render();
    act(() => {
      revealButton()!.click();
    });
    await act(async () => {
      confirmRevealButton()!.click();
    });
    expect(state.revealReport).toHaveBeenCalledTimes(1);
    expect(state.revealReport).toHaveBeenCalledWith({
      contentType: 'post',
      contentId: 'post-1',
    });
    expect(state.lastPathParams).toEqual({
      reportId: 'report-1',
    });
    const revealed = container!.querySelector('[aria-hidden="false"]');
    expect(revealed).not.toBeNull();
    expect(revealed!.className).not.toContain('blur-sm');
    expect(revealButton()).toBeNull();
  });

  it('a failed audit write still reveals locally (the mask is a UX guardrail, not a server gate)', async () => {
    state.revealReport.mockRejectedValue(new Error('boom'));
    render();
    act(() => {
      revealButton()!.click();
    });
    await act(async () => {
      confirmRevealButton()!.click();
    });
    expect(state.revealReport).toHaveBeenCalledTimes(1);
    expect(container!.querySelector('[aria-hidden="false"]')).not.toBeNull();
    // The audit failure is surfaced, not swallowed.
    expect(container!.textContent).toContain('boom');
  });

  it('sends profile content type and id through for profile masking', async () => {
    render({ contentType: 'profile', contentId: 'profile-9' });
    act(() => {
      revealButton()!.click();
    });
    await act(async () => {
      confirmRevealButton()!.click();
    });
    expect(state.revealReport).toHaveBeenCalledWith({
      contentType: 'profile',
      contentId: 'profile-9',
    });
  });

  it('persists reveal per content in localStorage: a re-render stays revealed without another audit call', async () => {
    render({ contentId: 'post-7' });
    act(() => {
      revealButton()!.click();
    });
    await act(async () => {
      confirmRevealButton()!.click();
    });
    expect(state.revealReport).toHaveBeenCalledTimes(1);

    // Simulate a reload: unmount, then mount a fresh component.
    act(() => {
      root!.unmount();
    });
    root = createRoot(container!);
    render({ contentId: 'post-7' });
    expect(container!.querySelector('[aria-hidden="false"]')).not.toBeNull();
    // No new audit entry for the already-revealed content.
    expect(state.revealReport).toHaveBeenCalledTimes(1);

    // …while other content of the same report stays masked.
    act(() => {
      root!.unmount();
    });
    root = createRoot(container!);
    render({ contentId: 'post-8' });
    expect(container!.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('a throwing localStorage.getItem still renders masked (private-mode read fallback)', () => {
    stubLocalStorage({
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {},
    });
    render();
    expect(container!.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(revealButton()).not.toBeNull();
    vi.unstubAllGlobals();
  });

  it('a throwing localStorage.setItem still reveals (persistence is not the source of truth)', async () => {
    stubLocalStorage({
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    render();
    act(() => {
      revealButton()!.click();
    });
    await act(async () => {
      confirmRevealButton()!.click();
    });
    expect(state.revealReport).toHaveBeenCalledTimes(1);
    expect(container!.querySelector('[aria-hidden="false"]')).not.toBeNull();
    expect(container!.textContent).not.toContain('QuotaExceededError');
    vi.unstubAllGlobals();
  });
});
