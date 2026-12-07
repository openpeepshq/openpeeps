import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useT, useOpenpeeps, useSetPageHeader } from '../../index';
import { useCurrentAccount, useToast } from '../../components';
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Toast,
} from '@openpeepshq/react-ui';
import { useAccountExport } from '../../hooks/settings/useAccountExport';
import type { SettingsStatus } from '../../hooks/settings/useTimezonePreference';
import { apiErrorMessage } from '../../lib/apiErrorMessage';

export function AccountSettings() {
  const t = useT();
  const { openpeepsApi, client } = useOpenpeeps();
  const { success, error: toastError } = useToast();
  const account = useCurrentAccount();
  const updateAccount = openpeepsApi.updateCurrentAccountAction();

  useSetPageHeader(t('settings.account.title', { defaultValue: 'Account' }));

  const [email, setEmail] = useState(account?.email ?? '');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<SettingsStatus>(null);
  const {
    exporting,
    status: exportStatus,
    startExport,
    clearExportStatus,
  } = useAccountExport({ client, t });
  // The account-update and export flows share one toast slot; show whichever
  // is active (they are never set together in practice).
  const toast = status ?? exportStatus;
  const dismissToast = () => {
    if (status) setStatus(null);
    else clearExportStatus();
  };

  const submit = async () => {
    setStatus(null);
    if (newPassword && newPassword !== confirmPassword) {
      setStatus({
        type: 'error',
        message: t('validation.password.mismatch', {
          defaultValue: 'Passwords do not match',
        }),
      });
      return;
    }
    if (!oldPassword) {
      setStatus({
        type: 'error',
        message: t('settings.account.oldPasswordRequired', {
          defaultValue: 'Current password is required',
        }),
      });
      return;
    }
    setSubmitting(true);
    try {
      await updateAccount({
        email,
        oldPassword,
        newPassword: newPassword || undefined,
        confirmPassword: confirmPassword || undefined,
      });
      setStatus({
        type: 'success',
        message: t('settings.account.updateSuccess', {
          defaultValue: 'Account updated',
        }),
      });
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setStatus({
        type: 'error',
        message: t('settings.account.updateFailed', {
          defaultValue: 'Password update failed: {{error}}',
          error: apiErrorMessage(err, t),
        }),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const validateEmail = openpeepsApi.validationEmailAction();
  const [verifying, setVerifying] = useState(false);

  const handleVerifyEmail = async () => {
    setVerifying(true);
    try {
      await validateEmail();
      success(
        t('settings.account.verifyEmailSent', {
          defaultValue: 'Verification email sent',
        }),
      );
    } catch {
      toastError(
        t('settings.account.verifyEmailError', {
          defaultValue: 'Failed to send verification email',
        }),
      );
    } finally {
      setVerifying(false);
    }
  };

  const deleteAccount = openpeepsApi.deleteCurrentAccountAction();
  const logout = openpeepsApi.logoutAction();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const closeDeleteDialog = () => {
    if (deleting) return;
    setDeleteDialogOpen(false);
    setDeletePassword('');
    setDeleteConfirmed(false);
    setDeleteError(null);
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteAccount({ password: deletePassword });
      // Clear local credentials and leave the signed-out state; the
      // account no longer exists, so there is nothing to sign back into.
      // This is best-effort: the server has already hard-deleted the account
      // and its session, so any authenticated cleanup inside `logout` can
      // 401. The redirect below is what actually signs the user out — a
      // post-delete logout failure must not surface as "Failed to delete
      // account" (the delete already succeeded).
      await logout().catch(() => {});
      // `replace` (not an href assignment) so the signed-out settings
      // page does not linger in back-history.
      window.location.replace('/auth/login');
    } catch (err) {
      setDeleteError(
        t('settings.account.deleteError', {
          defaultValue: 'Failed to delete account: {{error}}',
          error: apiErrorMessage(err, t),
        }),
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4 p-4">
      <div className="space-y-2">
        <Label htmlFor="oldPassword">
          {t('settings.account.oldPassword', {
            defaultValue: 'Current password',
          })}
        </Label>
        <Input
          id="oldPassword"
          type="password"
          autoComplete="current-password"
          value={oldPassword}
          placeholder={t('settings.account.oldPasswordPlaceholder', {
            defaultValue: 'Enter your current password',
          })}
          onChange={(e) => setOldPassword(e.target.value)}
          data-testid="settings-current-password-input"
        />
        <p className="text-muted-foreground text-xs">
          {t('settings.account.oldPasswordDescription', {
            defaultValue: 'Required to change your email or password.',
          })}
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="email">
          {t('common.labels.email', { defaultValue: 'Email' })}
        </Label>
        <Input
          id="email"
          type="email"
          value={email}
          placeholder={t('settings.account.emailPlaceholder', {
            defaultValue: 'Enter your email',
          })}
          onChange={(e) => setEmail(e.target.value)}
          data-testid="settings-email-input"
        />
      </div>

      {!account?.emailValidated ? (
        <div className="space-y-2">
          <p className="text-muted-foreground text-sm">
            {t('settings.account.verifyEmailDescription', {
              defaultValue:
                'Your email is not verified. Resend a verification email.',
            })}
          </p>
          <Button
            title={t('settings.account.verifyEmailButton', {
              defaultValue: 'Verify email',
            })}
            variant="outline"
            action={handleVerifyEmail}
            loading={verifying}
            data-testid="settings-verify-email-button"
          >
            {verifying
              ? t('common.submitting', { defaultValue: 'Sending...' })
              : t('settings.account.verifyEmailButton', {
                  defaultValue: 'Verify email',
                })}
          </Button>
        </div>
      ) : null}

      <div className="space-y-2">
        <Label htmlFor="newPassword">
          {t('settings.account.newPassword', {
            defaultValue: 'New password',
          })}
        </Label>
        <Input
          id="newPassword"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          placeholder={t('settings.account.newPasswordPlaceholder', {
            defaultValue: 'Enter your new password',
          })}
          onChange={(e) => setNewPassword(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="confirmPassword">
          {t('settings.account.confirmPassword', {
            defaultValue: 'Confirm new password',
          })}
        </Label>
        <Input
          id="confirmPassword"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          placeholder={t('settings.account.confirmPasswordPlaceholder', {
            defaultValue: 'Confirm your new password',
          })}
          onChange={(e) => setConfirmPassword(e.target.value)}
        />
      </div>

      {toast && (
        <Toast variant={toast.type} onDismiss={dismissToast}>
          {toast.message}
        </Toast>
      )}

      <Button
        title="Save"
        variant="default"
        action={submit}
        disabled={submitting}
        data-testid="settings-save-button"
      >
        {submitting
          ? t('common.submitting', { defaultValue: 'Submitting…' })
          : t('common.submit', { defaultValue: 'Submit' })}
      </Button>

      <div className="border-border mt-6 border-t pt-4">
        <h3 className="text-sm font-medium">
          {t('settings.account.exportData', {
            defaultValue: 'Download my content',
          })}
        </h3>
        <p className="text-muted-foreground mt-1 text-sm">
          {t('settings.account.exportDataDescription', {
            defaultValue:
              'Download a copy of your data: your posts (with their thread context), posts you reacted to, and your profile and media, as a zip archive.',
          })}
        </p>
        <Button
          title={t('settings.account.downloadData', {
            defaultValue: 'Download',
          })}
          variant="outline"
          action={startExport}
          loading={exporting}
          className="mt-2"
          data-testid="settings-account-export"
        >
          {exporting
            ? t('settings.account.exportPreparing', {
                defaultValue: 'Preparing your export…',
              })
            : t('settings.account.downloadData', {
                defaultValue: 'Download',
              })}
        </Button>
      </div>

      <div className="border-destructive/50 mt-6 rounded-md border p-4">
        <div className="flex items-center gap-2">
          <AlertTriangle size={16} className="text-destructive" aria-hidden />
          <h3 className="text-sm font-medium">
            {t('settings.account.dangerZone', {
              defaultValue: 'Danger zone',
            })}
          </h3>
        </div>
        <p className="text-muted-foreground mt-1 text-sm">
          {t('settings.account.deleteAccountDescription', {
            defaultValue:
              'Deleting your account permanently removes your login and your profile. Posts and messages you sent are kept. This cannot be undone.',
          })}
        </p>
        <Button
          title={t('settings.account.deleteAccount', {
            defaultValue: 'Delete my account',
          })}
          variant="destructive"
          className="mt-2"
          action={() => setDeleteDialogOpen(true)}
          data-testid="settings-delete-account-button"
        >
          {t('settings.account.deleteAccount', {
            defaultValue: 'Delete my account',
          })}
        </Button>

        <Dialog
          open={deleteDialogOpen}
          onOpenChange={(open) => !open && closeDeleteDialog()}
        >
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>
                {t('settings.account.deleteAccountTitle', {
                  defaultValue: 'Delete my account',
                })}
              </DialogTitle>
            </DialogHeader>
            <p className="px-1 text-sm">
              {t('settings.account.deleteAccountConfirm', {
                defaultValue:
                  'This permanently deletes your account and profile. You will be signed out and cannot log in again.',
              })}
            </p>
            <div className="space-y-2 px-1">
              <Label htmlFor="deletePassword">
                {t('settings.account.oldPassword', {
                  defaultValue: 'Current password',
                })}
              </Label>
              <Input
                id="deletePassword"
                type="password"
                autoComplete="current-password"
                value={deletePassword}
                placeholder={t('settings.account.oldPasswordPlaceholder', {
                  defaultValue: 'Enter your current password',
                })}
                onChange={(e) => setDeletePassword(e.target.value)}
                data-testid="settings-delete-password-input"
              />
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={deleteConfirmed}
                  onCheckedChange={(checked) =>
                    setDeleteConfirmed(checked === true)
                  }
                  data-testid="settings-delete-confirm-checkbox"
                />
                {t('settings.account.deleteAccountAcknowledge', {
                  defaultValue:
                    'I understand my account will be permanently deleted',
                })}
              </label>
            </div>
            {deleteError ? (
              <p className="border-error/40 text-error px-1 rounded-md border p-2 text-sm">
                {deleteError}
              </p>
            ) : null}
            <DialogActions
              cancelLabel={t('common.actions.cancel', {
                defaultValue: 'Cancel',
              })}
              onCancel={closeDeleteDialog}
              actionLabel={
                deleting
                  ? t('common.submitting', { defaultValue: 'Submitting…' })
                  : t('settings.account.deleteAccount', {
                      defaultValue: 'Delete my account',
                    })
              }
              onAction={handleDeleteAccount}
              actionVariant="destructive"
              disabled={!deletePassword || !deleteConfirmed || deleting}
            />
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
