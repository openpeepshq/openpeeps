import { useState, type ReactNode } from 'react';
import { Eye } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@openpeepshq/react-ui';
import { useT, useOpenpeeps } from '../../index';
import { apiErrorMessage } from '../../lib/apiErrorMessage';

export type MaskedContentType = 'post' | 'profile';

export interface MaskableContentProps {
  /** The report the revealed content belongs to. */
  reportId: string;
  /** `post` or `profile` — sent with the reveal audit entry. */
  contentType: MaskedContentType;
  /** The reported post id, for post content (profile id for profiles). */
  contentId?: string;
  children: ReactNode;
}

/**
 * Client-side content mask for the moderation report views (issue #441):
 * renders the content blurred until the moderator confirms "Reveal", which
 * unblurs it and posts a `report.content.reveal` audit entry. Reveal state
 * is persisted per content id in localStorage so a reload of the queue
 * doesn't re-mask content the moderator already consciously unmasked.
 *
 * The blur is a guardrail against unprepared exposure, not a security
 * boundary: the full content is already in the queue payload and the reveal
 * is available to every role that can read the queue.
 *
 * Storage keys are keyed by content id only (no community/host namespace),
 * matching the `openpeeps:jam-settings` precedent — fine for the
 * single-tenant deployment, but revealed content in one community would
 * pre-reveal the same post id in another.
 */
export function MaskableContent({
  reportId,
  contentType,
  contentId,
  children,
}: MaskableContentProps) {
  const t = useT();
  const { openpeepsApi } = useOpenpeeps();
  // Reveal state is persisted per content (post/profile id) for the current
  // moderator session so a reload of the queue doesn't re-mask content the
  // moderator already consciously unmasked (plan: per-content tracking +
  // localStorage persistence). Keyed by content id (not report id) so the
  // same post revealed under one report stays revealed under another.
  const storageKey = contentKey(contentType, contentId);
  const [revealed, setRevealed] = useState(() => readRevealed(storageKey));
  const [dialogOpen, setDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);

  const onRevealConfirmed = async () => {
    setRevealing(true);
    setError(null);
    try {
      await openpeepsApi.admin.revealReportAction({ reportId })({
        contentType,
        contentId,
      });
    } catch (err) {
      // Reveal still shows locally: the mask is a UX guardrail, not a
      // server gate — a failed audit write must not keep the content hidden.
      setError(apiErrorMessage(err, t));
    } finally {
      setRevealed(true);
      setDialogOpen(false);
      writeRevealed(storageKey);
      setRevealing(false);
    }
  };

  return (
    <div className="relative">
      <div
        aria-hidden={!revealed}
        className={
          revealed ? undefined : 'pointer-events-none select-none blur-sm'
        }
      >
        {children}
      </div>
      {!revealed ? (
        <div className="absolute inset-0 flex items-center justify-center">
          <Button
            size="sm"
            variant="secondary"
            title={t('admin.moderation.mask.reveal', {
              defaultValue: 'Reveal content',
            })}
            action={() => setDialogOpen(true)}
            className="gap-1"
          >
            <Eye size={14} aria-hidden />
            {t('admin.moderation.mask.reveal', {
              defaultValue: 'Reveal content',
            })}
          </Button>
        </div>
      ) : null}
      {error ? (
        <p className="border-error/40 text-error mt-1 rounded-md border p-2 text-xs">
          {error}
        </p>
      ) : null}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => !revealing && setDialogOpen(open)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {t('admin.moderation.mask.revealTitle', {
                defaultValue: 'Reveal content',
              })}
            </DialogTitle>
          </DialogHeader>
          <p className="px-1 text-sm">
            {t('admin.moderation.mask.revealDescription', {
              defaultValue:
                'This content was reported and is hidden by default. Reveal it to take a look?',
            })}
          </p>
          <DialogActions
            cancelLabel={t('common.actions.cancel', {
              defaultValue: 'Cancel',
            })}
            onCancel={() => setDialogOpen(false)}
            actionLabel={t('admin.moderation.mask.reveal', {
              defaultValue: 'Reveal content',
            })}
            onAction={() => void onRevealConfirmed()}
            disabled={revealing}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

const STORAGE_PREFIX = 'openpeeps-admin-mask-revealed-';

const contentKey = (
  contentType: MaskedContentType,
  contentId?: string,
): string => `${STORAGE_PREFIX}${contentType}:${contentId ?? 'unknown'}`;

const readRevealed = (key: string): boolean => {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    // localStorage can be unavailable (private mode, SSR) — fall back to
    // masked, the safe default.
    return false;
  }
};

const writeRevealed = (key: string): void => {
  try {
    window.localStorage.setItem(key, '1');
  } catch {
    // Non-fatal: persistence is a convenience, not the source of truth.
  }
};
