import { MainScreenProps } from '../../components/navigation/types/index';
import { useOpenpeeps, useAccountExport } from '@openpeepshq/react';
import { HeaderActionButton, useSetPageHeader } from '../../components/layout';
import React, { useCallback, useEffect, useState } from 'react';
import { ThemedText } from '../../components/ui/themed-text';
import { ThemedView } from '../../components/ui/themed-view';
import { useForm } from 'react-hook-form';
import { Form, FormField, FormInput } from '../../components/ui/form';
import Toast from 'react-native-toast-message';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Account } from '@openpeepshq/common';
import { ActivityIndicator, Modal, Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { downloadDocument } from '../../lib/downloadFile';
import { unregisterPushForLogout } from '../../lib/push-notifications';

type AccountSettingsProps = MainScreenProps<'AccountSettings'>;

type AccountFormValues = {
  email: string;
  oldPassword: string;
  newPassword: string | undefined;
  confirmPassword: string | undefined;
};

export const AccountSettings: React.FC<AccountSettingsProps> = () => {
  const { openpeepsApi, queryClient, client } = useOpenpeeps();
  const { data: currentAccount } = openpeepsApi.useCurrentAccount();
  const logout = openpeepsApi.logoutAction();
  const [isOldPasswordVisible, setIsOldPasswordVisible] = React.useState(false);
  const [isNewPasswordVisible, setIsNewPasswordVisible] = React.useState(false);
  const [isConfirmPasswordVisible, setIsConfirmPasswordVisible] =
    React.useState(false);
  const updateCurrentAccount = openpeepsApi.updateCurrentAccountAction();
  const validateEmail = openpeepsApi.validationEmailAction();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const { t } = useTranslation();

  // RN has no fetch/blob, so the shared hook's web download step is replaced
  // with an external handler. `download` must stay stable across renders:
  // the hook closes over it in its memoized run callback.
  const download = useCallback(
    async (url: string) => {
      const opened = await downloadDocument(url);
      if (!opened) {
        throw new Error(
          t('settings.account.exportDownloadFailed', {
            defaultValue:
              'No app was found to download the file. Please try again.',
          })
        );
      }
    },
    [t]
  );
  const { exporting, status, startExport } = useAccountExport({
    client,
    t,
    download,
  });

  // The hook reports export failures through its `status` (the web page
  // renders it as an inline toast); RN has no such surface, so mirror the
  // change to the imperative toast.
  useEffect(() => {
    if (!status) return;
    Toast.show({
      type: status.type,
      text1: status.message,
    });
  }, [status]);

  const form = useForm<AccountFormValues>({
    defaultValues: {
      email: (currentAccount as Account)?.email ?? '',
      oldPassword: '',
      newPassword: undefined,
      confirmPassword: undefined,
    },
  });

  const onSubmit = async (values: AccountFormValues) => {
    setIsSubmitting(true);
    const parsedValues: {
      email?: string | undefined;
      oldPassword: string;
      newPassword: string | undefined;
      confirmPassword: string | undefined;
    } = {
      email: values.email,
      oldPassword: values.oldPassword,
      newPassword: values.newPassword,
      confirmPassword: values.confirmPassword,
    };

    if (values.oldPassword === '') {
      Toast.show({
        type: 'error',
        text1: t('settings.account.updateError'),
        text2: t('settings.account.oldPasswordRequired'),
      });
      setIsSubmitting(false);
      return;
    }
    if (values.oldPassword === values.newPassword) {
      Toast.show({
        type: 'error',
        text1: t('settings.account.updateError'),
        text2: t('settings.account.samePasswordError'),
      });
      setIsSubmitting(false);
      return;
    }

    if (values.newPassword === '' || values.newPassword === ' ') {
      parsedValues.newPassword = undefined;
      parsedValues.confirmPassword = undefined;
    }

    if (
      values.newPassword !== '' &&
      values.newPassword === values.confirmPassword
    ) {
      Toast.show({
        type: 'error',
        text1: t('settings.account.updateError'),
        text2: t('settings.account.samePasswordError'),
      });
    }

    updateCurrentAccount(parsedValues)
      .then(async () => {
        Toast.show({
          type: 'success',
          text1: t('settings.account.updateSuccess'),
          text2: t('settings.account.updateSuccessMessage'),
        });
        await queryClient.invalidateQueries({
          queryKey: ['profile'],
        });
        // Best-effort cleanup (never throws); logout always follows. The RN
        // side owns FCM cleanup, so this outcome — not the web pushCleanup
        // flag — is what the logout toast reflects on native.
        const pushResult = await unregisterPushForLogout(client);
        await logout();
        if (pushResult === 'failed') {
          Toast.show({
            type: 'error',
            text1: t('settings.notifications.pushCleanupFailed', {
              defaultValue:
                'Could not remove push notifications for this device.',
            }),
          });
        }
      })
      .catch((err) => {
        console.log('response', err);
        Toast.show({
          type: 'error',
          text1: t('settings.account.updateError'),
          text2: err.message,
        });
      })
      .finally(() => {
        setIsSubmitting(false);
      });
  };
  const handleVerifyEmail = async () => {
    setVerifying(true);
    try {
      await validateEmail();
      Toast.show({
        type: 'success',
        text1: t('settings.account.verifyEmailSent', {
          defaultValue: 'Verification email sent',
        }),
      });
    } catch {
      Toast.show({
        type: 'error',
        text1: t('settings.account.verifyEmailError', {
          defaultValue: 'Failed to send verification email',
        }),
      });
    } finally {
      setVerifying(false);
    }
  };

  const deleteCurrentAccount = openpeepsApi.deleteCurrentAccountAction();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const openDeleteDialog = () => {
    setDeletePassword('');
    setDeleteConfirmed(false);
    setDeleteError(null);
    setDeleteDialogOpen(true);
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      // Run FCM cleanup *before* the destructive delete, while the auth token
      // and the server subscription row are still valid — the same invariant
      // the logout helper documents for the password-update path. After
      // `deleteCurrentAccount` the account (and its push rows) are gone, so the
      // helper's authenticated list call would fail and surface a spurious
      // "could not remove push notifications" toast.
      await unregisterPushForLogout(client);
      await deleteCurrentAccount({ password: deletePassword });
      // Clear credentials and switch the app to the signed-out state.
      // Best-effort: the server has already hard-deleted the account and its
      // session, so any authenticated cleanup inside `logout` can 401. The
      // client state reset below is what signs the user out — a post-delete
      // logout failure must not surface as "Failed to delete account" (the
      // delete already succeeded).
      await logout().catch(() => {});
    } catch (err) {
      setDeleteError(
        t('settings.account.deleteError', {
          defaultValue: 'Failed to delete account: {{error}}',
          error: err instanceof Error ? err.message : String(err),
        })
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleSubmit = async () => {
    const values = form.getValues();
    await onSubmit(values);
  };

  useEffect(() => {
    form.setValue('email', (currentAccount as Account)?.email ?? '');
  }, [currentAccount, form]);

  useSetPageHeader(
    t('settings.account.title', { defaultValue: 'Account' }),
    <HeaderActionButton
      title={
        isSubmitting ? t('common.states.loading') : t('common.actions.save')
      }
      onPress={() => void handleSubmit()}
      disabled={isSubmitting}
      loading={isSubmitting}
    />
  );

  return (
    <ThemedView className="flex-1">
      <ThemedView className="flex-1">
        <KeyboardAwareScrollView
          contentContainerClassName="grow"
          className="w-full flex p-2"
        >
          <Form {...form}>
            {/* {isLoading && <ActivityIndicator size={'small'} />} */}

            <ThemedText className="text-lg text-muted-foreground">
              {t('settings.account.description')}
            </ThemedText>
            <ThemedView className=" gap-7 py-4 w-full  items-center rounded-md">
              <View className="relative w-full">
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormInput
                      label={t('common.labels.email')}
                      placeholder={t('settings.account.emailPlaceholder')}
                      {...field}
                      value={field.value || ''}
                      className="rounded-md"
                      autoCapitalize="none"
                    />
                  )}
                />
              </View>
              {!(currentAccount as Account)?.emailValidated ? (
                <View className="w-full gap-y-2">
                  <ThemedText className="text-sm text-muted-foreground">
                    {t('settings.account.verifyEmailDescription')}
                  </ThemedText>
                  <Button
                    variant="outline"
                    onPress={() => void handleVerifyEmail()}
                    disabled={verifying}
                  >
                    {verifying ? (
                      <ActivityIndicator size={16} />
                    ) : (
                      <ThemedText className="text-sm">
                        {t('settings.account.verifyEmailButton')}
                      </ThemedText>
                    )}
                  </Button>
                </View>
              ) : null}

              <View className="relative w-full">
                <Button
                  variant="link"
                  className="absolute -top-3 -right-2 z-10"
                  onPress={() => setIsNewPasswordVisible(!isNewPasswordVisible)}
                >
                  <ThemedText className="text-sm text-muted-foreground">
                    {isNewPasswordVisible
                      ? t('common.form.password.hide')
                      : t('common.form.password.show')}
                  </ThemedText>
                </Button>
                <FormField
                  control={form.control}
                  name="newPassword"
                  render={({ field }) => (
                    <FormInput
                      label={t('settings.account.newPassword')}
                      placeholder={t('settings.account.newPasswordPlaceholder')}
                      {...field}
                      secureTextEntry={!isNewPasswordVisible}
                      autoComplete="password"
                      value={field.value || ''}
                      className="rounded-md"
                      autoCapitalize="none"
                    />
                  )}
                />
              </View>
              <View className="relative w-full">
                <Button
                  variant="link"
                  className="absolute -top-3 -right-2 z-10"
                  onPress={() =>
                    setIsConfirmPasswordVisible(!isConfirmPasswordVisible)
                  }
                >
                  <ThemedText className="text-sm text-muted-foreground">
                    {isConfirmPasswordVisible
                      ? t('common.form.password.hide')
                      : t('common.form.password.show')}
                  </ThemedText>
                </Button>
                <FormField
                  control={form.control}
                  name="confirmPassword"
                  render={({ field }) => (
                    <FormInput
                      label={t('settings.account.confirmPassword')}
                      placeholder={t(
                        'settings.account.confirmPasswordPlaceholder'
                      )}
                      {...field}
                      secureTextEntry={!isConfirmPasswordVisible}
                      autoComplete="password"
                      value={field.value || ''}
                      className="rounded-md"
                      autoCapitalize="none"
                    />
                  )}
                />
              </View>
              <View className="relative w-full my-4" />
              <View className="relative w-full">
                <Button
                  variant="link"
                  className="absolute -top-3 -right-2 z-10"
                  onPress={() => setIsOldPasswordVisible(!isOldPasswordVisible)}
                >
                  <ThemedText className="text-sm text-muted-foreground">
                    {isOldPasswordVisible
                      ? t('common.form.password.hide')
                      : t('common.form.password.show')}
                  </ThemedText>
                </Button>
                <FormField
                  control={form.control}
                  name="oldPassword"
                  render={({ field }) => (
                    <FormInput
                      label={t('settings.account.oldPassword')}
                      placeholder={t('settings.account.oldPasswordPlaceholder')}
                      secureTextEntry={!isOldPasswordVisible}
                      autoComplete="password"
                      {...field}
                      value={field.value || ''}
                      className="rounded-md"
                      autoCapitalize="none"
                    />
                  )}
                />
              </View>
              <View className="relative w-full">
                <ThemedText>
                  {t('settings.account.oldPasswordReason')}
                </ThemedText>
              </View>
              <ThemedText className="text-sm text-muted-foreground">
                {t('settings.account.exportData', {
                  defaultValue: 'Download my content',
                })}
              </ThemedText>
              <ThemedText className="text-xs text-muted-foreground">
                {t('settings.account.exportDataDescription', {
                  defaultValue:
                    'Download a copy of your data: your posts (with their thread context), posts you reacted to, and your profile and media, as a zip archive.',
                })}
              </ThemedText>
              <View className="w-full">
                <Button
                  variant="outline"
                  onPress={() => void startExport()}
                  disabled={exporting}
                >
                  {exporting ? (
                    <ThemedText className="text-sm">
                      {t('settings.account.exportPreparing', {
                        defaultValue: 'Preparing your export…',
                      })}
                    </ThemedText>
                  ) : (
                    <ThemedText className="text-sm">
                      {t('settings.account.downloadData', {
                        defaultValue: 'Download',
                      })}
                    </ThemedText>
                  )}
                </Button>
              </View>
              <View className="mt-2 w-full rounded-md border border-destructive p-4">
                <ThemedText className="text-sm font-medium">
                  {t('settings.account.dangerZone', {
                    defaultValue: 'Danger zone',
                  })}
                </ThemedText>
                <ThemedText className="mt-1 text-sm text-muted-foreground">
                  {t('settings.account.deleteAccountDescription', {
                    defaultValue:
                      'Deleting your account permanently removes your login and your profile. Posts and messages you sent are kept. This cannot be undone.',
                  })}
                </ThemedText>
                <Button
                  variant="destructive"
                  className="mt-3"
                  testID="settings-delete-account-button"
                  onPress={openDeleteDialog}
                >
                  <ThemedText className="text-sm">
                    {t('settings.account.deleteAccount', {
                      defaultValue: 'Delete my account',
                    })}
                  </ThemedText>
                </Button>
              </View>
            </ThemedView>
          </Form>
        </KeyboardAwareScrollView>
      </ThemedView>

      <Modal
        visible={deleteDialogOpen}
        transparent
        animationType="fade"
        onRequestClose={() => !deleting && setDeleteDialogOpen(false)}
      >
        <Pressable
          onPress={() => !deleting && setDeleteDialogOpen(false)}
          className="bg-black/60 flex-1 items-center justify-center"
        >
          <Pressable
            onPress={() => undefined}
            className="w-11/12 max-w-lg rounded-lg bg-background p-4"
          >
            <ThemedText className="text-base font-medium">
              {t('settings.account.deleteAccountTitle', {
                defaultValue: 'Delete my account',
              })}
            </ThemedText>
            <ThemedText className="mt-2 text-sm text-muted-foreground">
              {t('settings.account.deleteAccountConfirm', {
                defaultValue:
                  'This permanently deletes your account and profile. You will be signed out and cannot log in again.',
              })}
            </ThemedText>
            <View className="mt-4 gap-y-3">
              <Label>
                {t('settings.account.oldPassword', {
                  defaultValue: 'Current password',
                })}
              </Label>
              <Input
                value={deletePassword}
                onChangeText={setDeletePassword}
                placeholder={t('settings.account.oldPasswordPlaceholder', {
                  defaultValue: 'Enter your current password',
                })}
                secureTextEntry
                autoComplete="password"
                testID="settings-delete-password-input"
              />
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: deleteConfirmed }}
                onPress={() =>
                  !deleting && setDeleteConfirmed(!deleteConfirmed)
                }
                className="flex-row items-center gap-x-2"
                testID="settings-delete-confirm-checkbox"
              >
                <View
                  className={`h-4 w-4 items-center justify-center rounded-sm border ${
                    deleteConfirmed
                      ? 'border-primary bg-primary'
                      : 'border-border'
                  }`}
                >
                  {deleteConfirmed ? (
                    <ThemedText className="text-xs text-primary-foreground">
                      ✓
                    </ThemedText>
                  ) : null}
                </View>
                <ThemedText className="text-sm">
                  {t('settings.account.deleteAccountAcknowledge', {
                    defaultValue:
                      'I understand my account will be permanently deleted',
                  })}
                </ThemedText>
              </Pressable>
            </View>
            {deleteError ? (
              <ThemedText className="mt-3 text-sm text-error">
                {deleteError}
              </ThemedText>
            ) : null}
            <View className="mt-4 flex-row justify-end gap-x-2">
              <Button
                variant="outline"
                testID="settings-delete-cancel-button"
                disabled={deleting}
                onPress={() => setDeleteDialogOpen(false)}
              >
                <ThemedText className="text-sm">
                  {t('common.actions.cancel', { defaultValue: 'Cancel' })}
                </ThemedText>
              </Button>
              <Button
                variant="destructive"
                testID="settings-delete-confirm-button"
                disabled={!deletePassword || !deleteConfirmed || deleting}
                onPress={() => void handleDeleteAccount()}
              >
                {deleting ? (
                  <ActivityIndicator size={16} />
                ) : (
                  <ThemedText className="text-sm">
                    {t('settings.account.deleteAccount', {
                      defaultValue: 'Delete my account',
                    })}
                  </ThemedText>
                )}
              </Button>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </ThemedView>
  );
};
