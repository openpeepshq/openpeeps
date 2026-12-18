import { useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import type { PublicProfile } from '@openpeepshq/common/types';
import { useOpenpeeps } from '../../contexts/openpeeps';
import { useT } from '../../i18n';
import { useNavigate } from '../../contexts/router';
import { AccessDeniedLoader } from '../layout/AccessDeniedLoader';
import { Feed } from '../post/Feed';
import { useFeedListParams } from '../../hooks';
import { GroupCard } from '../groups/GroupCard';
import { ProfileActivitySummary } from './ProfileActivitySummary';
import { PluginSlot } from '../registry/PluginSlot';
import { usePluginRegistry } from '../registry/PluginRegistryProvider';
import {
  humanizeProfilePluginTabSlug,
  PROFILE_PLUGIN_TAB_SLOT_PREFIX,
  profilePluginTabSlotName,
  profilePluginTabSlug,
} from './profilePluginTabs';

export interface ProfilePostsAndRepliesProps {
  profile: PublicProfile;
  isCurrentProfile?: boolean;
}

type CoreProfileTab = 'posts' | 'activity' | 'groups';
type ProfileTab = CoreProfileTab | { plugin: string };

const isPluginTab = (tab: ProfileTab): tab is { plugin: string } =>
  typeof tab === 'object';

/**
 * Translation of `profilePage/ProfilePostsAndReplies.svelte` with posts,
 * activity, and common-groups tabs.
 */
export function ProfilePostsAndReplies({
  profile,
  isCurrentProfile = false,
}: ProfilePostsAndRepliesProps) {
  const t = useT();
  const navigate = useNavigate();
  const { openpeepsApi } = useOpenpeeps();
  const postsQuery = openpeepsApi.usePostsByProfile(
    profile.id,
    useFeedListParams(),
  );
  const commonGroupsQuery = openpeepsApi.useCommonGroups(profile.id);
  const { listSlots } = usePluginRegistry();
  const pluginTabs = useMemo(
    () =>
      listSlots(PROFILE_PLUGIN_TAB_SLOT_PREFIX).flatMap((slot) => {
        const slug = profilePluginTabSlug(slot);
        if (!slug) return [];
        return [{ slug, label: humanizeProfilePluginTabSlug(slug) }];
      }),
    [listSlots],
  );
  const [tab, setTab] = useState<ProfileTab>('posts');
  const activeTab = tab === 'activity' && !isCurrentProfile ? 'posts' : tab;
  const activePluginSlug = isPluginTab(activeTab) ? activeTab.plugin : null;

  return (
    <div>
      <nav
        aria-label={t('profile.tabs.label', {
          defaultValue: 'Profile sections',
        })}
        className="flex border-b"
      >
        <button
          type="button"
          className={`flex-1 px-4 py-3 text-sm font-medium ${activeTab === 'posts' ? 'border-primary border-b-2' : 'text-muted-foreground'}`}
          onClick={() => setTab('posts')}
        >
          {t('common.entities.posts', { defaultValue: 'Posts' })}
        </button>
        {isCurrentProfile ? (
          <button
            type="button"
            className={`flex-1 px-4 py-3 text-sm font-medium ${activeTab === 'activity' ? 'border-primary border-b-2' : 'text-muted-foreground'}`}
            onClick={() => setTab('activity')}
            data-testid="profile-activity-tab"
          >
            {t('profile.activity.tab', { defaultValue: 'Activity' })}
          </button>
        ) : null}
        <button
          type="button"
          className={`flex-1 px-4 py-3 text-sm font-medium ${activeTab === 'groups' ? 'border-primary border-b-2' : 'text-muted-foreground'}`}
          onClick={() => setTab('groups')}
        >
          {t('common.entities.groups', { defaultValue: 'Groups' })}
        </button>
        {pluginTabs.map(({ slug, label }) => (
          <button
            key={slug}
            type="button"
            className={`flex-1 px-4 py-3 text-sm font-medium ${activePluginSlug === slug ? 'border-primary border-b-2' : 'text-muted-foreground'}`}
            onClick={() => setTab({ plugin: slug })}
          >
            {t(`profile.tabs.plugins.${slug}`, { defaultValue: label })}
          </button>
        ))}
      </nav>

      {activePluginSlug ? (
        <PluginSlot
          name={profilePluginTabSlotName(activePluginSlug)}
          props={{ profile, isCurrentProfile }}
        />
      ) : activeTab === 'posts' ? (
        <Feed query={postsQuery} pinnedPostId={profile.pinnedPostId} />
      ) : activeTab === 'activity' ? (
        <ProfileActivitySummary profile={profile} />
      ) : (
        <AccessDeniedLoader queries={[commonGroupsQuery]}>
          {(commonGroupsQuery.data ?? []).map((group) => (
            <GroupCard
              key={group.id}
              group={group}
              onSelect={() => navigate({ type: 'group', handle: group.handle })}
            />
          ))}
          {!commonGroupsQuery.data?.length ? (
            <div className="flex h-[60vh] w-full flex-col items-center justify-center gap-y-6">
              <Users size={60} />
              <p>
                {t('profile.groups.noCommonGroups', {
                  defaultValue: 'No groups in common',
                })}
              </p>
            </div>
          ) : null}
        </AccessDeniedLoader>
      )}
    </div>
  );
}
