import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@openpeepshq/react-ui';
import { useT } from '../../i18n';

export interface StopRecordingConfirmDialogProps {
  open: boolean;
  onSettle: (confirmed: boolean) => void;
  t: ReturnType<typeof useT>;
}

/** In-app replacement for `window.confirm` on the stop-recording gate. */
export const StopRecordingConfirmDialog = ({
  open,
  onSettle,
  t,
}: StopRecordingConfirmDialogProps) => (
  // Escape / backdrop close settles as a cancel, so the gate cannot be
  // bypassed by dismissing the dialog without a choice.
  <Dialog
    open={open}
    onOpenChange={(isOpen) => {
      if (!isOpen) onSettle(false);
    }}
  >
    <DialogContent className="max-w-sm">
      <DialogHeader>
        <DialogTitle>
          {t('jams.recording.stopTitle', {
            defaultValue: 'Stop recording',
          })}
        </DialogTitle>
      </DialogHeader>
      <p className="px-1 text-sm">
        {t('jams.recording.stopConfirm', {
          defaultValue: 'Do you really want to stop recording?',
        })}
      </p>
      <DialogActions
        cancelLabel={t('common.actions.cancel', { defaultValue: 'Cancel' })}
        onCancel={() => onSettle(false)}
        actionLabel={t('jams.recording.stopTitle', {
          defaultValue: 'Stop recording',
        })}
        onAction={() => onSettle(true)}
        actionVariant="destructive"
      />
    </DialogContent>
  </Dialog>
);
