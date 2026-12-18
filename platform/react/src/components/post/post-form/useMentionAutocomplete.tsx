import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PublicProfile } from '@openpeepshq/common';
import { useOpenpeeps } from '../../../contexts/openpeeps';
import { ProfileCard } from '../../profile';

const SEARCH_LIMIT = 8;
const SEARCH_DEBOUNCE_MS = 250;

export interface MentionTriggerState {
  query: string;
  caretRect: DOMRect;
}

export interface MentionAutocompleteApi {
  query: string;
  profiles: PublicProfile[];
  open: boolean;
  selectedIndex: number;
  caretRect: DOMRect | null;
  /** Feed the active surface's trigger state (null closes the dropdown). */
  setTriggerState: (state: MentionTriggerState | null) => void;
  moveSelection: (delta: number) => void;
  pickSelected: () => void;
  pick: (profile: PublicProfile) => void;
  close: () => void;
}

interface UseMentionAutocompleteOptions {
  /** Replaces the partial `@token` with the picked profile's handle. */
  insert: (profile: PublicProfile) => void;
}

/**
 * Shared trigger/query/selection state for the web `@`-mention dropdown on
 * top of the rich editor (both surfaces feed it through `setTriggerState`).
 * The search only runs while the dropdown is open; results and selection
 * keyboard handling are shared by the rich and source surfaces.
 *
 * The returned API object is referentially stable: `setTriggerState` is the
 * raw `useState` setter and every callback is memoized, so a bridge `useEffect`
 * that depends on `setTriggerState` subscribes once per mount instead of
 * re-subscribing on every render (which previously fed a render loop).
 */
export const useMentionAutocomplete = ({
  insert,
}: UseMentionAutocompleteOptions): MentionAutocompleteApi => {
  const { openpeepsApi } = useOpenpeeps();
  const [trigger, setTrigger] = useState<MentionTriggerState | null>(null);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const insertRef = useRef(insert);
  insertRef.current = insert;

  const open = trigger !== null;
  // Gate: only run search when dropdown is open AND query has at least 1 char
  // (matches RN and old web behavior: bare @ does not search)
  const shouldSearch = open && debouncedQuery.length >= 1;

  useEffect(() => {
    if (!trigger) return;
    const timer = setTimeout(
      () => setDebouncedQuery(trigger.query),
      SEARCH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [trigger]);

  // `enabled: false` closes the dropdown, so the query must not run — passing
  // the empty string alone would still fetch on mount and window focus.
  const profilesQuery = openpeepsApi.useSearchProfiles(
    shouldSearch ? debouncedQuery : '',
    SEARCH_LIMIT,
    { enabled: shouldSearch },
  );

  const profiles = useMemo(
    () =>
      open
        ? (profilesQuery.data?.pages ?? [])
            .flat()
            .map((item) => item.data)
            .slice(0, SEARCH_LIMIT)
        : [],
    [open, profilesQuery.data],
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [debouncedQuery]);

  const close = useCallback(() => setTrigger(null), []);

  const pick = useCallback((profile: PublicProfile) => {
    insertRef.current(profile);
    setTrigger(null);
  }, []);

  const moveSelection = useCallback(
    (delta: number) => {
      setSelectedIndex((index) => {
        if (profiles.length === 0) return 0;
        return (index + delta + profiles.length) % profiles.length;
      });
    },
    [profiles.length],
  );

  const pickSelected = useCallback(() => {
    const profile = profiles[selectedIndex];
    if (profile) pick(profile);
  }, [profiles, selectedIndex, pick]);

  return useMemo(
    () => ({
      query: trigger?.query ?? '',
      profiles,
      open,
      selectedIndex,
      caretRect: trigger?.caretRect ?? null,
      setTriggerState: setTrigger,
      moveSelection,
      pickSelected,
      pick,
      close,
    }),
    [
      trigger,
      profiles,
      open,
      selectedIndex,
      moveSelection,
      pickSelected,
      pick,
      close,
    ],
  );
};

export interface MentionPopoverProps {
  open: boolean;
  /** The editor's popup container (`.op-rich-markdown-popups`). */
  container: HTMLElement | null;
  /**
   * The element that owns keyboard focus on the active surface (rich
   * contenteditable or source CodeMirror). Carries `aria-activedescendant`
   * pointing at the highlighted option while the dropdown is open.
   * This is the *active surface*, not a single editor element —
   * it switches between the rich contenteditable and the source CodeMirror.
   */
  comboboxElement: HTMLElement | null;
  /** i18n copy for the listbox's `aria-label`. */
  label: string;
  /** Caret position in viewport coordinates, captured when the trigger opened. */
  caretRect: {
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
    height: number;
  } | null;
  profiles: PublicProfile[];
  selectedIndex: number;
  onPick: (profile: PublicProfile) => void;
}

/**
 * The shared results dropdown, positioned at the caret inside the editor's
 * popup portal (`.op-rich-markdown-popups`). Styling mirrors the old
 * textarea popover: `bg-surface z-[100] max-h-48 … shadow-md`.
 *
 * The caret rect is in viewport coordinates while the popover is
 * `position: absolute` inside a `position: relative` container, so the
 * container's rect is subtracted. The flip threshold uses the popover's
 * *measured* height (re-checked after every render), and the position is
 * recomputed on scroll (captured, so any ancestor scroller counts) and
 * resize while the dropdown is open.
 *
 * Semantics follow the ARIA 1.2 combobox/listbox autocomplete pattern: the
 * popover is a labelled `listbox`, its options are `role="option"` rows
 * whose `aria-selected` carries the highlighted index, and the focused
 * active surface (`comboboxElement` — the rich contenteditable or source
 * CodeMirror) gets
 * `aria-activedescendant=<listboxId>-option-<selectedIndex>` so screen
 * readers announce the active option; the attribute is cleaned up when the
 * dropdown closes.
 */
export const MentionPopover = ({
  open,
  container,
  comboboxElement,
  label,
  caretRect,
  profiles,
  selectedIndex,
  onPick,
}: MentionPopoverProps) => {
  const [position, setPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const measuredHeightRef = useRef(0);
  const listboxId = useId();
  const optionId = `${listboxId}-option-${selectedIndex}`;

  // ARIA 1.2 combobox autocomplete: the focused editor element announces
  // the active option through `aria-activedescendant`; dropped on close.
  useEffect(() => {
    if (!comboboxElement || !open) return;
    comboboxElement.setAttribute('aria-activedescendant', optionId);
    return () => {
      comboboxElement.removeAttribute('aria-activedescendant');
    };
  }, [open, comboboxElement, optionId]);

  const compute = useCallback(() => {
    if (!caretRect || !container) return;
    const containerRect = container.getBoundingClientRect();
    const height = measuredHeightRef.current;
    const flip =
      height > 0 && caretRect.bottom + height + 20 > window.innerHeight;
    const left = Math.max(0, caretRect.left - containerRect.left);
    const top = flip
      ? caretRect.top - containerRect.top - height - 4
      : caretRect.bottom - containerRect.top + 4;
    setPosition({ left, top });
  }, [caretRect, container]);

  useEffect(() => {
    compute();
  }, [compute]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener('scroll', compute, true);
    window.addEventListener('resize', compute);
    return () => {
      window.removeEventListener('scroll', compute, true);
      window.removeEventListener('resize', compute);
    };
  }, [open, compute]);

  // Re-measure after layout so the flip decision and the above-caret
  // placement use the rendered height, not a stale guess.
  useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    const height = el.offsetHeight;
    if (height !== measuredHeightRef.current) {
      measuredHeightRef.current = height;
      compute();
    }
  });

  if (!open || !caretRect || profiles.length === 0) return null;

  return (
    <div
      ref={popoverRef}
      role="listbox"
      id={listboxId}
      aria-label={label}
      className="bg-surface border-border absolute z-[100] max-h-48 overflow-y-auto rounded-md border shadow-md"
      style={{
        left: position?.left ?? caretRect.left,
        top: position?.top ?? caretRect.bottom + 4,
        minWidth: 240,
      }}
      data-testid="mention-autocomplete"
    >
      {profiles.map((profile, index) => (
        <button
          key={profile.id}
          type="button"
          role="option"
          id={`${listboxId}-option-${index}`}
          aria-selected={index === selectedIndex}
          className="hover:bg-surface w-full text-left data-[highlighted]:bg-surface-2"
          onMouseDown={(e) => {
            // Prevent the editor blur from closing the list before the
            // pick lands.
            e.preventDefault();
            onPick(profile);
          }}
          data-highlighted={index === selectedIndex ? true : undefined}
        >
          <ProfileCard profile={profile} showAction={false} />
        </button>
      ))}
    </div>
  );
};
