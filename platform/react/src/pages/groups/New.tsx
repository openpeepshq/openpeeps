import { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useT, useSetPageHeader } from '../../index';
import {
  GroupForm,
  ProfilesInput,
  useCurrentProfile,
  useToast,
} from '../../components';
import { useNewGroup } from '../../hooks';
import { Button, Label, Toast } from '@openpeepshq/react-ui';

export function NewGroup() {
  const t = useT();
  const toast = useToast();
  const me = useCurrentProfile();
  const {
    groupData,
    setGroupData,
    members,
    setMembers,
    submitting,
    error,
    clearError,
    success,
    clearSuccess,
    fieldErrors,
    canCreate,
    submit,
  } = useNewGroup();

  useEffect(() => {
    if (success) {
      toast.success(success);
      clearSuccess();
    }
  }, [success, toast, clearSuccess]);

  useSetPageHeader(
    canCreate
      ? t('groups.new.title', { defaultValue: 'Create group' })
      : undefined,
    undefined,
    canCreate ? 'groups-create-page-title' : undefined,
  );

  if (!canCreate) {
    return me ? <Navigate to="/groups" replace /> : null;
  }

  return (
    <div className="space-y-4 p-4 pb-12">
      <GroupForm
        groupData={groupData}
        fieldErrors={fieldErrors}
        onChange={setGroupData}
      />

      <div className="space-y-2 px-1">
        <Label htmlFor="group-members">
          {t('common.entities.members', { defaultValue: 'Members' })}
        </Label>
        <ProfilesInput
          value={members}
          onChange={setMembers}
          banlist={me ? [me] : []}
          placeholder={t('groups.form.membersPlaceholder', {
            defaultValue: 'Add members to this group',
          })}
        />
      </div>

      {error && (
        <Toast
          variant="error"
          testId="groups-duplicate-handle-error"
          onDismiss={clearError}
        >
          {error}
        </Toast>
      )}

      <Button
        title="Create group"
        variant="default"
        action={submit}
        disabled={submitting}
        data-testid="groups-create-submit"
      >
        {submitting
          ? t('common.submitting', { defaultValue: 'Creating…' })
          : t('common.submit', { defaultValue: 'Create group' })}
      </Button>
    </div>
  );
}
