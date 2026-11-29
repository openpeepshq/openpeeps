import { useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  MessageSquareText,
  MoreVertical,
  PencilIcon,
  Trash2,
} from 'lucide-react';
import { groupName, truncateText } from '@openpeepshq/common/lib';
import type { GroupMember, GroupWithMeta } from '@openpeepshq/common/types';
import { useT, useOpenpeeps, useSetPageHeader } from '../../index';
import {
  Avatar,
  ChangeGroupRolesModal,
  useCreateNewConversation,
  useCurrentProfile,
} from '../../components';
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogHeader,
  DialogTitle,
  LoadingSpinner,
  PopupMenu,
  PopupMenuButton,
} from '@openpeepshq/react-ui';
import { routeHandleParam } from '../../lib/routeHandles';
import { apiErrorMessage } from '../../lib/apiErrorMessage';

export function AdminGroupMembers() {
  const t = useT();
  const { handle: handleParam = '' } = useParams<{ handle: string }>();
  const handle = routeHandleParam(handleParam);
  const { openpeepsApi } = useOpenpeeps();
  const groupQuery = openpeepsApi.useGroupByHandle(handle);
  const membersQuery = openpeepsApi.useGroupMembers(groupQuery.data?.id ?? '');

  const group = groupQuery.data;
  const headerTitle = group
    ? `${groupName(group)} - ${t('common.entities.members', { defaultValue: 'Members' })}`
    : t('common.entities.members', { defaultValue: 'Members' });
  useSetPageHeader(headerTitle);

  if (groupQuery.isLoading || membersQuery.isLoading) {
    return (
      <div className="text-muted-foreground flex h-32 items-center justify-center text-sm">
        <LoadingSpinner />
      </div>
    );
  }

  if (!group) {
    return (
      <div className="p-8 text-center text-2xl">
        {t('groups.notFound', { defaultValue: 'Group not found' })}
      </div>
    );
  }

  const members = membersQuery.data ?? [];

  return (
    <div className="p-4">
      <div className="rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-surface">
            <tr>
              <th className="p-2 text-left">
                {t('admin.members.profileColumn', { defaultValue: 'Profile' })}
              </th>
              <th className="p-2 text-left">
                {t('common.labels.handle', { defaultValue: 'Handle' })}
              </th>
              <th className="p-2 text-left">
                {t('admin.members.rolesColumn', { defaultValue: 'Roles' })}
              </th>
              <th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.profile.id} className="border-t">
                <td className="p-2">
                  <div className="flex items-center gap-2">
                    <Avatar profile={m.profile} size={2} />
                    <span>
                      {m.profile.displayName || `@${m.profile.handle}`}
                    </span>
                  </div>
                </td>
                <td className="text-muted-foreground p-2">
                  @{m.profile.handle}
                </td>
                <td className="p-2 text-xs">
                  {(m.roles ?? [])
                    .map((r) =>
                      t(`groups.roles.${r}`, { defaultValue: r as string }),
                    )
                    .join(', ') || '—'}
                </td>
                <td className="p-2 text-right">
                  <MemberRowActions group={group} member={m} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type ActiveModal = 'roles' | 'remove' | null;

function MemberRowActions({
  group,
  member,
}: {
  group: GroupWithMeta;
  member: GroupMember;
}) {
  const t = useT();
  const me = useCurrentProfile();
  const { openCreateConversation } = useCreateNewConversation();
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);

  return (
    <>
      <PopupMenu placement="bottom-end" width="w-56" icon={MoreVertical}>
        {me?.id !== member.profile.id ? (
          <PopupMenuButton
            icon={MessageSquareText}
            title={`Message @${member.profile.handle}`}
            text={t('conversations.newMessage', {
              defaultValue: `Message @${truncateText(member.profile.handle, 10)}`,
              handle: truncateText(member.profile.handle, 10),
            })}
            action={() =>
              openCreateConversation({
                profiles: [member.profile],
                skipProfileSelection: true,
              })
            }
          />
        ) : null}
        <PopupMenuButton
          icon={PencilIcon}
          title={t('groups.changeRoles.title', {
            defaultValue: 'Change Roles',
          })}
          text={t('groups.changeRoles.title', { defaultValue: 'Change Roles' })}
          action={() => setActiveModal('roles')}
        />
        <PopupMenuButton
          icon={Trash2}
          title={t('groups.removeMember.title', {
            defaultValue: 'Remove Member',
          })}
          text={t('common.actions.remove', { defaultValue: 'Remove' })}
          action={() => setActiveModal('remove')}
          danger
        />
      </PopupMenu>

      {activeModal === 'roles' ? (
        <ChangeGroupRolesModal
          group={group}
          member={member}
          onClose={() => setActiveModal(null)}
        />
      ) : null}
      {activeModal === 'remove' ? (
        <RemoveMemberModal
          group={group}
          member={member}
          onClose={() => setActiveModal(null)}
        />
      ) : null}
    </>
  );
}

function RemoveMemberModal({
  group,
  member,
  onClose,
}: {
  group: GroupWithMeta;
  member: GroupMember;
  onClose: () => void;
}) {
  const t = useT();
  const { openpeepsApi } = useOpenpeeps();
  const removeMember = openpeepsApi.removeGroupMemberAction();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await removeMember({ id: group.id, memberId: member.profile.id });
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, t));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {t('groups.removeMember.title', { defaultValue: 'Remove Member' })}
          </DialogTitle>
        </DialogHeader>
        <p className="px-1 text-sm">
          {t('groups.removeMember.description', {
            defaultValue:
              'Are you sure you want to remove @{{handle}} from group?',
            handle: member.profile.handle,
          })}
        </p>
        {error ? (
          <p className="border-error/40 text-error rounded-md border p-2 text-sm">
            {error}
          </p>
        ) : null}
        <DialogActions
          cancelLabel={t('common.actions.cancel', { defaultValue: 'Cancel' })}
          onCancel={onClose}
          actionLabel={t('common.actions.remove', {
            defaultValue: 'Remove',
          })}
          onAction={submit}
          actionVariant="destructive"
          disabled={submitting}
        />
      </DialogContent>
    </Dialog>
  );
}
