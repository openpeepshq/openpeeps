import { useState } from 'react';
import {
  HANDLE_RESERVED_MESSAGE,
  isForbiddenHandle,
  type GroupData,
  type PublicProfile,
} from '@openpeepshq/common/types';
import {
  applySimpleGroupTemplate,
  canCreateGroup,
  defaultSimpleGroupTemplate,
} from '@openpeepshq/common/lib';
import { useOpenpeeps } from '../../contexts/openpeeps';
import { useNavigate } from '../../contexts/router';
import { useT } from '../../i18n/context';
import { useCurrentProfile } from '../../components/layout/IdentityContext';
import { useServerInfo } from '../../components/server-data/context';
import { apiErrorKey, apiErrorMessage } from '../../lib/apiErrorMessage';
import {
  duplicateHandleMessage,
  groupFormFieldErrors,
  hasGroupFormFieldErrors,
  isDuplicateHandleError,
  type GroupFormFieldErrors,
} from '../../lib/groupFormErrors';

// `useNewGroup` is shared by the web group page and the RN group screen, so
// it must never call the web `useToast()` itself (the RN app never mounts the
// web ToastProvider — it would throw on native). Instead each platform passes
// an `onSuccess` callback (its own toast: web `useToast()`, RN native
// `Toast.show`) that the hook invokes before `navigate()`, mirroring the
// `error`/`clearError` state the hook still owns for the inline error Toast.
const handleFromDisplayName = (displayName: string) =>
  displayName
    .toLowerCase()
    .replaceAll(' ', '_')
    .replace(/[^a-zA-Z0-9_]/g, '')
    .trim()
    .slice(0, 16);

export const useNewGroup = (onSuccess?: (message: string) => void) => {
  const t = useT();
  const navigate = useNavigate();
  const profile = useCurrentProfile();
  const canCreate = !!profile && canCreateGroup(profile.roles);
  const { openpeepsApi } = useOpenpeeps();
  const createGroup = openpeepsApi.createGroupAction();
  const serverInfo = useServerInfo();
  const { publicContent } = serverInfo;
  const additionalForbiddenHandles =
    serverInfo.communityConfig?.settings?.additionalForbiddenHandles;
  const [members, setMembers] = useState<PublicProfile[]>([]);
  const [groupData, setGroupData] = useState<GroupData>(() => ({
    displayName: '',
    handle: '',
    description: '',
    rules: '',
    capabilities: applySimpleGroupTemplate(
      defaultSimpleGroupTemplate(publicContent),
    ),
  }));
  const [submitting, setSubmitting] = useState(false);
  // Inline error Toast state (see module note): owned here so the shared hook
  // stays toast-free. Error toasts are inline because they do not navigate
  // away; success toasts delegate to `onSuccess` because `navigate()` unmounts
  // the page.
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<GroupFormFieldErrors>({});

  const submit = async () => {
    if (!canCreate) return;
    setError(null);
    const nextFieldErrors = groupFormFieldErrors(groupData, t, {
      additionalForbiddenHandles,
    });
    if (hasGroupFormFieldErrors(nextFieldErrors)) {
      setFieldErrors(nextFieldErrors);
      return;
    }
    setFieldErrors({});
    const data =
      groupData.handle.length === 0
        ? {
            ...groupData,
            handle: handleFromDisplayName(groupData.displayName!),
          }
        : groupData;
    if (isForbiddenHandle(data.handle, additionalForbiddenHandles)) {
      const msg = t('profile.form.handleReserved', {
        defaultValue: 'That handle is reserved. Please choose another.',
      });
      setFieldErrors({ handle: msg });
      return;
    }
    setSubmitting(true);
    try {
      const group = (await createGroup({ ...data, members })) as {
        handle: string;
      };
      // Fire the platform's success toast before navigating: navigation
      // unmounts the group-creation page, so a toast driven by a post-navigation
      // effect would be lost. The hook itself stays toast-free (platform safety).
      onSuccess?.(
        t('groups.create.successToast', { defaultValue: 'Group created' }),
      );
      navigate({ type: 'group', handle: group.handle });
    } catch (err) {
      if (apiErrorKey(err) === HANDLE_RESERVED_MESSAGE) {
        const msg = t('profile.form.handleReserved', {
          defaultValue: 'That handle is reserved. Please choose another.',
        });
        setFieldErrors({ handle: msg });
        setError(msg);
        return;
      }
      if (isDuplicateHandleError(err)) {
        const msg = duplicateHandleMessage(t);
        setFieldErrors({ handle: msg });
        setError(msg);
        return;
      }
      setError(
        apiErrorMessage(
          err,
          t,
          t('groups.create.error', { defaultValue: 'Failed to create group' }),
        ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return {
    groupData,
    setGroupData,
    members,
    setMembers,
    submitting,
    error,
    clearError: () => setError(null),
    fieldErrors,
    canCreate,
    submit,
  };
};
