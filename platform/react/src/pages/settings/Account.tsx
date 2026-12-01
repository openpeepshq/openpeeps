import { useState } from 'react';
import { useT, useOpenpeeps, useSetPageHeader } from '../../index';
import { useCurrentAccount, useToast } from '../../components';
import { Button, Input, Label, Toast } from '@openpeepshq/react-ui';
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
    </div>
  );
}
