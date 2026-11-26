import {
  AnalyticsLineChart,
  AnalyticsStackedBarChart,
  MetricCard,
  Table,
  analyticsChartColor,
} from '@openpeepshq/react-ui';
import { useNavigate } from '../../../contexts/router';
import type {
  AnalyticsMemberRow,
  AnalyticsPostRow,
  AnalyticsPostTypeKey,
  AnalyticsProfileRow,
} from '@openpeepshq/common/types';
import { useOpenpeeps, useT } from '../../../index';
import { AnalyticsLoading, AnalyticsSection } from './AnalyticsLayout';
import { useAnalyticsRangeContext } from './AnalyticsRangeContext';
import { columnHeader } from './analyticsInfo';
import { topProfilesCsvRows } from './topProfilesCsv';

const POST_TYPE_SERIES: Array<{
  key: AnalyticsPostTypeKey;
  label: string;
  color: string;
}> = [
  { key: 'jam', label: 'Jams', color: analyticsChartColor(0) },
  { key: 'article', label: 'Articles', color: analyticsChartColor(1) },
  { key: 'note', label: 'Notes', color: analyticsChartColor(2) },
  { key: 'poll', label: 'Polls', color: analyticsChartColor(3) },
  { key: 'event', label: 'Events', color: analyticsChartColor(4) },
  { key: 'resource', label: 'Resources', color: analyticsChartColor(5) },
];

const PostTypesList = ({
  items,
}: {
  items: Array<{ type: AnalyticsPostTypeKey; count: number }>;
}) => {
  const max = Math.max(1, ...items.map((i) => i.count));
  const colors = Object.fromEntries(
    POST_TYPE_SERIES.map((s) => [s.key, s.color]),
  ) as Record<AnalyticsPostTypeKey, string>;
  const labels = Object.fromEntries(
    POST_TYPE_SERIES.map((s) => [s.key, s.label]),
  ) as Record<AnalyticsPostTypeKey, string>;

  return (
    <div className="space-y-4">
      {items.map((item) => (
        <div key={item.type}>
          <div className="mb-1 flex items-center justify-between text-xs font-semibold uppercase tracking-wide">
            <span>{labels[item.type]}</span>
            <span className="tabular-nums">{item.count.toLocaleString()}</span>
          </div>
          <div className="bg-surface h-2 overflow-hidden rounded-full">
            <div
              className="h-full rounded-full"
              style={{
                width: `${(item.count / max) * 100}%`,
                backgroundColor: colors[item.type],
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
};

export const AnalyticsOverviewPage = () => {
  const t = useT();
  const navigate = useNavigate();
  const { openpeepsApi } = useOpenpeeps();
  const { queryParams } = useAnalyticsRangeContext();
  const query = openpeepsApi.admin.useAnalyticsOverview(queryParams);

  if (query.isLoading) return <AnalyticsLoading />;
  const data = query.data;
  if (!data) return null;

  const stackedData = data.postsOverTime.map((p) => ({
    label: p.label,
    value: p.jam + p.article + p.note + p.poll + p.event + p.resource,
    jam: p.jam,
    article: p.article,
    note: p.note,
    poll: p.poll,
    event: p.event,
    resource: p.resource,
  }));

  const activeUsersChart = data.activeUsersSeries.map((p) => ({
    label: p.label,
    value: p.value,
  }));

  const info = (key: string, defaultValue: string) =>
    t(`admin.analytics.info.${key}`, { defaultValue });

  return (
    <div className="min-w-0 space-y-5">
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label={t('admin.analytics.metrics.totalPosts', {
            defaultValue: 'Total posts',
          })}
          value={data.metrics.totalPosts.value}
          deltaPct={data.metrics.totalPosts.deltaPct}
          subtitle={t('admin.analytics.period.thisPeriod', {
            defaultValue: 'This period',
          })}
          info={info(
            'totalPostsPeriod',
            'Posts created during the selected range (excluding direct messages). Delta compares to the previous period.',
          )}
        />
        <MetricCard
          label={t('admin.analytics.metrics.totalMembers', {
            defaultValue: 'Total members',
          })}
          value={data.metrics.totalMembers.value}
          deltaPct={data.metrics.totalMembers.deltaPct}
          subtitle={t('admin.analytics.period.allTime', {
            defaultValue: 'All-time',
          })}
          info={info(
            'totalMembers',
            'Count of non-deleted member profiles created on or before the end of the selected range (all-time cumulative).',
          )}
        />
        <MetricCard
          label={t('admin.analytics.metrics.activeMembers', {
            defaultValue: 'Active members',
          })}
          value={data.metrics.activeMembers.value}
          deltaPct={data.metrics.activeMembers.deltaPct}
          subtitle={t('admin.analytics.period.thisPeriod', {
            defaultValue: 'This period',
          })}
          info={info(
            'activeMembers',
            'Distinct members who posted, liked, replied, reposted, or bookmarked at least once in the selected range. A member active on multiple days is counted once. Counts live local members only — activity by federated or guest actors still counts toward the activity and post series but not in active members.',
          )}
        />
        <MetricCard
          label={t('admin.analytics.metrics.totalGroups', {
            defaultValue: 'Total groups',
          })}
          value={data.metrics.totalGroups.value}
          deltaPct={data.metrics.totalGroups.deltaPct}
          subtitle={t('admin.analytics.period.allTime', {
            defaultValue: 'All-time',
          })}
          info={info(
            'totalGroups',
            'Count of non-deleted groups existing on or before the end of the selected range.',
          )}
        />
      </div>

      <AnalyticsSection
        title={t('admin.analytics.jams', { defaultValue: 'Jams' })}
        info={info(
          'jams',
          'Jam activity in the selected range. Sessions are distinct (jam, occurrence) starts, participants are distinct (member, jam) pairings, minutes are session durations attributed to the day the session started, and unique attendees are distinct members who joined at least one jam. The time series counts sessions per bucket. Note: session and participant counts are live distinct counts, while the chart and CSV re-bucket the daily rollup — a bucket can hold a session whose duration or attendees span multiple days, so the two views can legitimately disagree on the edges.',
        )}
      >
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <MetricCard
            label={t('admin.analytics.metrics.jamSessions', {
              defaultValue: 'Jam sessions',
            })}
            value={data.metrics.jamSessions.value}
            deltaPct={data.metrics.jamSessions.deltaPct}
            subtitle={t('admin.analytics.period.thisPeriod', {
              defaultValue: 'This period',
            })}
            info={info(
              'jamSessions',
              'Distinct (jam, occurrence) sessions started in the selected range. A recurring jam that met in 12 occurrences counts as 12 sessions.',
            )}
          />
          <MetricCard
            label={t('admin.analytics.metrics.jamParticipants', {
              defaultValue: 'Jam participants',
            })}
            value={data.metrics.jamParticipants.value}
            deltaPct={data.metrics.jamParticipants.deltaPct}
            subtitle={t('admin.analytics.period.thisPeriod', {
              defaultValue: 'This period',
            })}
            info={info(
              'jamParticipants',
              'Distinct (member, jam) pairings from attended joins in the selected range. The same member attending three different jams counts as three pairings.',
            )}
          />
          <MetricCard
            label={t('admin.analytics.metrics.jamMinutes', {
              defaultValue: 'Jam minutes',
            })}
            value={data.metrics.jamMinutes.value}
            deltaPct={data.metrics.jamMinutes.deltaPct}
            subtitle={t('admin.analytics.period.thisPeriod', {
              defaultValue: 'This period',
            })}
            info={info(
              'jamMinutes',
              'Total minutes of jam sessions that started in the selected range (close minus start per occurrence, clamped at zero).',
            )}
          />
          <MetricCard
            label={t('admin.analytics.metrics.jamUniqueAttendees', {
              defaultValue: 'Unique attendees',
            })}
            value={data.metrics.jamUniqueAttendees.value}
            deltaPct={data.metrics.jamUniqueAttendees.deltaPct}
            subtitle={t('admin.analytics.period.thisPeriod', {
              defaultValue: 'This period',
            })}
            info={info(
              'jamUniqueAttendees',
              'Distinct members who joined at least one jam in the selected range, regardless of how many jams they attended.',
            )}
          />
          <MetricCard
            label={t('admin.analytics.metrics.jamPeakConcurrent', {
              defaultValue: 'Peak concurrent',
            })}
            value={data.metrics.jamPeakConcurrent.value}
            deltaPct={data.metrics.jamPeakConcurrent.deltaPct}
            subtitle={t('admin.analytics.period.thisPeriod', {
              defaultValue: 'This period',
            })}
            info={info(
              'jamPeakConcurrent',
              'Highest number of jam sessions overlapping at the same moment in the selected range.',
            )}
          />
          <MetricCard
            label={t('admin.analytics.metrics.jamRecordings', {
              defaultValue: 'Completed recordings',
            })}
            value={data.metrics.jamRecordings.value}
            deltaPct={data.metrics.jamRecordings.deltaPct}
            subtitle={t('admin.analytics.period.thisPeriod', {
              defaultValue: 'This period',
            })}
            info={info(
              'jamRecordings',
              'Jam recordings that reached the completed state in the selected range.',
            )}
          />
        </div>
      </AnalyticsSection>

      <AnalyticsSection
        title={t('admin.analytics.jamsOverTime', {
          defaultValue: 'Jam sessions over time',
        })}
        info={info(
          'jamsOverTime',
          'Jam sessions started in each time bucket of the range (sessions whose start fell in the bucket).',
        )}
        csvFilename="jam-sessions-over-time.csv"
        csvRows={[
          ['bucket', 'label', 'jam_sessions'],
          ...data.jamsOverTime.map((p) => [p.day, p.label, p.value]),
        ]}
      >
        <AnalyticsLineChart
          data={data.jamsOverTime.map((p) => ({
            label: p.label,
            value: p.value,
          }))}
        />
      </AnalyticsSection>

      <div className="grid min-w-0 gap-4 lg:grid-cols-3">
        <AnalyticsSection
          className="lg:col-span-2"
          title={t('admin.analytics.postsOverTime', {
            defaultValue: 'Posts made over time',
          })}
          info={info(
            'postsOverTime',
            'Posts created in each time bucket of the range, stacked by type (jams, articles, notes, polls, events, resources).',
          )}
          csvFilename="posts-over-time.csv"
          csvRows={[
            [
              'bucket',
              'label',
              'jam',
              'article',
              'note',
              'poll',
              'event',
              'resource',
            ],
            ...data.postsOverTime.map((p) => [
              p.day,
              p.label,
              p.jam,
              p.article,
              p.note,
              p.poll,
              p.event,
              p.resource,
            ]),
          ]}
        >
          <AnalyticsStackedBarChart
            data={stackedData}
            series={POST_TYPE_SERIES}
          />
          <div className="mt-3 flex flex-wrap gap-3 text-xs">
            {POST_TYPE_SERIES.map((s) => (
              <span
                key={s.key}
                className="text-muted-foreground inline-flex items-center gap-1.5"
              >
                <span
                  className="inline-block size-2.5 rounded-full"
                  style={{ backgroundColor: s.color }}
                />
                {s.label}
              </span>
            ))}
          </div>
        </AnalyticsSection>
        <AnalyticsSection
          title={t('admin.analytics.postTypes', {
            defaultValue: 'Post types',
          })}
          info={info(
            'postTypes',
            'Total posts in the range broken down by type.',
          )}
          csvFilename="post-types.csv"
          csvRows={[
            ['type', 'count'],
            ...data.postTypes.map((p) => [p.type, p.count]),
          ]}
        >
          <PostTypesList items={data.postTypes} />
        </AnalyticsSection>
      </div>

      <AnalyticsSection
        title={t('admin.analytics.activeUsers', {
          defaultValue: 'Active users',
        })}
        info={info(
          'activeUsers',
          'Active members per time bucket in the selected range.',
        )}
        csvFilename="active-users.csv"
        csvRows={[
          ['bucket', 'label', 'active_members'],
          ...data.activeUsersSeries.map((p) => [p.day, p.label, p.value]),
        ]}
      >
        <AnalyticsLineChart data={activeUsersChart} />
      </AnalyticsSection>

      <div className="min-w-0 space-y-4">
        <AnalyticsSection
          collapsible
          title={t('admin.analytics.topMembers', {
            defaultValue: 'Top members',
          })}
          info={info(
            'topMembers',
            'Members ranked by contributions in the range: posts created plus reactions and replies given.',
          )}
          csvFilename="top-members.csv"
          csvRows={[
            ['handle', 'display_name', 'role', 'joined_at', 'contributions'],
            ...data.topMembers.map((m) => [
              m.handle,
              m.displayName ?? '',
              m.role ?? '',
              m.joinedAt,
              m.contributions,
            ]),
          ]}
        >
          {data.topMembers.length > 0 ? (
            <Table
              data={data.topMembers}
              columnDefinitions={[
                {
                  id: 'member',
                  type: 'text',
                  header: columnHeader(
                    t('admin.analytics.table.member', {
                      defaultValue: 'Member',
                    }),
                    info(
                      'tableMember',
                      'Display name (or handle) of the member.',
                    ),
                  ),
                  render: (m: AnalyticsMemberRow) => m.displayName ?? m.handle,
                },
                {
                  id: 'role',
                  type: 'text',
                  header: columnHeader(
                    t('admin.analytics.table.role', { defaultValue: 'Role' }),
                    info(
                      'tableRole',
                      'Primary community or group role for the member when available.',
                    ),
                  ),
                  render: (m: AnalyticsMemberRow) => m.role ?? 'member',
                },
                {
                  id: 'joinedAt',
                  type: 'text',
                  header: columnHeader(
                    t('admin.analytics.table.dateJoined', {
                      defaultValue: 'Date joined',
                    }),
                    info(
                      'tableDateJoined',
                      'Date the member profile was created.',
                    ),
                  ),
                  render: (m: AnalyticsMemberRow) => m.joinedAt.slice(0, 10),
                },
                {
                  id: 'contributions',
                  type: 'property',
                  header: columnHeader(
                    t('admin.analytics.table.contributions', {
                      defaultValue: 'Contributions',
                    }),
                    info(
                      'tableContributions',
                      'Posts created plus reactions and replies given by the member in the selected range.',
                    ),
                  ),
                },
              ]}
            />
          ) : (
            <p className="text-muted-foreground text-sm">No data yet</p>
          )}
        </AnalyticsSection>

        <AnalyticsSection
          collapsible
          title={t('admin.analytics.topPosts', { defaultValue: 'Top posts' })}
          info={info(
            'topPosts',
            'Posts with the most unique viewers in the selected range.',
          )}
          csvFilename="top-posts.csv"
          csvRows={[
            ['post_id', 'snippet', 'creator', 'type', 'unique_viewers'],
            ...data.topPosts.map((p) => [
              p.postId,
              p.snippet ?? '',
              p.authorDisplayName ?? p.authorHandle ?? '',
              p.postType ?? '',
              p.uniqueViewers,
            ]),
          ]}
        >
          {data.topPosts.length > 0 ? (
            <Table
              data={data.topPosts}
              columnDefinitions={[
                {
                  id: 'post',
                  type: 'text',
                  header: columnHeader(
                    t('admin.analytics.table.post', { defaultValue: 'Post' }),
                    info('tablePost', 'Short snippet of the post body.'),
                  ),
                  render: (p: AnalyticsPostRow) => p.snippet ?? p.postId,
                },
                {
                  id: 'creator',
                  type: 'text',
                  header: columnHeader(
                    t('admin.analytics.table.creator', {
                      defaultValue: 'Creator',
                    }),
                    info('tableCreator', 'Author of the post.'),
                  ),
                  render: (p: AnalyticsPostRow) =>
                    p.authorDisplayName ?? p.authorHandle ?? '—',
                },
                {
                  id: 'type',
                  type: 'text',
                  header: columnHeader(
                    t('admin.analytics.table.type', { defaultValue: 'Type' }),
                    info(
                      'tableType',
                      'Post type (note, article, jam, poll, or event).',
                    ),
                  ),
                  render: (p: AnalyticsPostRow) => p.postType ?? '—',
                },
                {
                  id: 'uniqueViewers',
                  type: 'property',
                  header: columnHeader(
                    t('admin.analytics.metrics.uniqueViewers', {
                      defaultValue: 'Views',
                    }),
                    info(
                      'tableViews',
                      'Unique viewers of the post in the selected range.',
                    ),
                  ),
                },
              ]}
            />
          ) : (
            <p className="text-muted-foreground text-sm">No data yet</p>
          )}
        </AnalyticsSection>

        <AnalyticsSection
          collapsible
          title={t('admin.analytics.topProfiles', {
            defaultValue: 'Top profiles',
          })}
          info={info(
            'topProfiles',
            'Profiles with the most unique viewers of their profile pages in the selected range. Counts only — viewer identities are never surfaced.',
          )}
          csvFilename="top-profiles.csv"
          csvRows={topProfilesCsvRows(data.topProfiles)}
        >
          {data.topProfiles.length > 0 ? (
            <Table
              data={data.topProfiles}
              columnDefinitions={[
                {
                  id: 'profile',
                  type: 'text',
                  header: columnHeader(
                    t('admin.analytics.table.profile', {
                      defaultValue: 'Profile',
                    }),
                    info('tableProfile', 'Profile that was viewed.'),
                  ),
                  render: (p: AnalyticsProfileRow) => (
                    <button
                      type="button"
                      className="cursor-pointer hover:underline"
                      onClick={() =>
                        navigate({ type: 'profile', handle: p.handle })
                      }
                    >
                      {p.displayName ?? `@${p.handle}`}
                    </button>
                  ),
                },
                {
                  id: 'handle',
                  type: 'text',
                  header: columnHeader(
                    t('admin.analytics.table.handle', {
                      defaultValue: 'Handle',
                    }),
                    info('tableHandle', 'Profile handle.'),
                  ),
                  render: (p: AnalyticsProfileRow) => `@${p.handle}`,
                },
                {
                  id: 'uniqueViewers',
                  type: 'property',
                  header: columnHeader(
                    t('admin.analytics.metrics.uniqueViewers', {
                      defaultValue: 'Views',
                    }),
                    info(
                      'tableViewers',
                      'Unique viewers of the profile page in the selected range.',
                    ),
                  ),
                },
              ]}
            />
          ) : (
            <p className="text-muted-foreground text-sm">No data yet</p>
          )}
        </AnalyticsSection>
      </div>
    </div>
  );
};
