import { describe, it, expect } from 'vitest';
import {
  buildThreads,
  buildThreadPreview,
  getReactionCount,
  countVotes,
  collectVotes,
  resolvePollOptionContents,
  pollOptionsWithinLimit,
  calculateEffectiveRsvps,
  countYesRsvps,
  displayRsvpForProfile,
  getEffectiveRsvp,
  listRsvpCancellations,
  listedRsvps,
  rsvpCancelNotice,
  rsvpCancelWhenLabels,
  instanceRsvpIdsForProfile,
  isCapacityEvent,
  recurringEventHasOpenOccurrence,
  overlaySeriesRsvpEntries,
  seriesYesBlockedByCapacity,
  normalizeEventDataForSave,
  normalizeEventDataFromDb,
  normalizePostDataFromDb,
  eventDataForDbUpdate,
  getJamCapacityJoinBlock,
  canDeletePost,
  canCreatePostTypeIgnoringScopes,
  getPostActionAvailability,
  toHiddenPost,
  isHiddenPost,
  isOneToOneWithBlocked,
  isOneToOneDm,
  isConversationLeavePost,
  HIDDEN_AUTHOR_HANDLE,
  postHasEditHistory,
  postEditVersions,
  postEditVersionKind,
  isPubliclyShareable,
} from '../postHelpers';
import { visibilityTypeValues } from '../../types';
import { groupCapabilityTemplates } from '../groupHelpers';
import {
  getJamUrl,
  jamFromEvent,
  jamRoomName,
  postIdFromJamRoomName,
  uniquePostsById,
} from '../jamHelpers';
import type {
  Event,
  PublicPost,
  PublicProfile,
  Question,
  Answer,
  AuthorizationData,
  ProfileWithMeta,
  CapabilitiesConfig,
  EntryWithPublicProfile,
  PublicRsvp,
  GroupWithMeta,
} from '../../types';

// Mock data for testing
const mockProfile: ProfileWithMeta = {
  id: 'profile1',
  displayName: 'Test User',
  roles: [],
  createdAt: '2023-01-01T00:00:00Z',
  updatedAt: '2023-01-01T00:00:00Z',
  type: 'local',
  handle: 'test-user',
  followers: [],
  following: [],
  controllers: [],
  memberships: [],
  profileStats: {
    posts: 0,
    comments: 0,
    reactions: 0,
    followersCount: 0,
    followingCount: 0,
  },
} as ProfileWithMeta;

const mockPublicProfile = {
  id: 'profile1',
  displayName: 'Test User',
} as PublicProfile;

const mockPost: PublicPost = {
  id: 'post1',
  type: 'note',
  createdAt: '2023-01-01T00:00:00Z',
  updatedAt: '2023-01-01T00:00:00Z',
  data: {
    type: 'note',
  },
  visibility: 'public',
  repostCount: 0,
  replyCount: 0,
  tags: [],
  inReplyToId: null,
  reactions: [
    { reaction: '👍', profile: mockPublicProfile },
    { reaction: '💜', profile: mockPublicProfile },
    { reaction: '👍', profile: mockPublicProfile },
  ],
  reposts: [],
  entries: [],
  rsvps: [],
  group: null,
  profile: mockPublicProfile,
  mentions: [],
} as PublicPost;

const mockEventPost: PublicPost = {
  id: 'event1',
  type: 'event',
  createdAt: '2023-01-01T00:00:00Z',
  inReplyToId: null,
  reactions: [],
  reposts: [],
  entries: [],
  rsvps: [],
  group: null,
  profile: mockPublicProfile,
  mentions: [],
  data: {
    type: 'event',
    jam: {
      id: 'jam1',
      name: 'Test Jam',
      type: 'video-call',
      moderators: [],
      videoEnabled: true,
      speakers: [],
      presenters: [],
      audience: [],
      waitingRoom: false,
    },
    start: '2023-01-01T00:00:00Z',
    wholeDay: false,
  },
  updatedAt: '2023-01-01T00:00:00Z',
  visibility: 'public',
  repostCount: 0,
  replyCount: 0,
  tags: [],
} as PublicPost;

const mockQuestionPost: PublicPost = {
  id: 'question1',
  type: 'question',
  createdAt: '2023-01-01T00:00:00Z',
  inReplyToId: null,
  reactions: [],
  reposts: [],
  entries: [
    {
      type: 'answer',
      profile: mockPublicProfile,
      data: {
        selection: [0, 1],
      } as Answer,
      createdAt: '2023-01-01T00:00:00Z',
    },
    {
      type: 'answer',
      profile: { ...mockPublicProfile, id: 'profile2' },
      data: {
        selection: [1],
      } as Answer,
      createdAt: '2023-01-01T00:00:00Z',
    },
  ],
  rsvps: [],
  group: null,
  profile: mockPublicProfile,
  mentions: [],
  data: {
    type: 'question',
    options: [
      { type: 'note', content: 'Option 1' },
      { type: 'note', content: 'Option 2' },
      { type: 'note', content: 'Option 3' },
    ],
    expiresAt: '2023-01-01T00:00:00Z',
  } as Question,
  updatedAt: '2023-01-01T00:00:00Z',
  visibility: 'public',
  repostCount: 0,
  replyCount: 0,
  tags: [],
} as PublicPost;

const mockCapabilitiesConfig: CapabilitiesConfig = {
  post: {
    local: { add: ['core-posts-delete'], remove: [] },
    none: { add: ['core-posts-delete'], remove: [] },
    self: { add: ['core-posts-delete'], remove: [] },
    mentioned: { add: [], remove: [] },
    attendee: { add: [], remove: [] },
  },
  profile: {
    local: { add: [], remove: [] },
    none: { add: [], remove: [] },
    self: { add: [], remove: [] },
    followedBy: { add: [], remove: [] },
    following: { add: [], remove: [] },
  },
  report: {
    local: { add: [], remove: [] },
    none: { add: [], remove: [] },
    reporter: { add: [], remove: [] },
    reported: { add: [], remove: [] },
  },
  accessToken: {
    none: { add: [], remove: [] },
    local: { add: [], remove: [] },
    owner: { add: [], remove: [] },
  },
};

describe('postHelpers', () => {
  describe('buildThreads', () => {
    it('should build threads from posts', () => {
      const posts: PublicPost[] = [
        { ...mockPost, id: 'root1', inReplyToId: null },
        { ...mockPost, id: 'reply1', inReplyToId: 'root1' },
        { ...mockPost, id: 'reply2', inReplyToId: 'root1' },
        { ...mockPost, id: 'root2', inReplyToId: null },
      ];
      const result = buildThreads(posts);
      expect(result).toHaveLength(2);
      expect(result[0].id).toBe('root1');
      expect(result[0].children).toHaveLength(2);
    });

    it('should handle empty posts array', () => {
      const result = buildThreads([]);
      expect(result).toEqual([]);
    });

    it('should sort threads by date', () => {
      const posts: PublicPost[] = [
        {
          ...mockPost,
          id: 'root2',
          createdAt: '2023-01-02T00:00:00Z',
          inReplyToId: null,
        },
        {
          ...mockPost,
          id: 'root1',
          createdAt: '2023-01-01T00:00:00Z',
          inReplyToId: null,
        },
      ];
      const result = buildThreads(posts);
      expect(result[0].id).toBe('root1');
      expect(result[1].id).toBe('root2');
    });
  });

  describe('buildThreadPreview', () => {
    it('keeps sibling direct replies as separate leaves', () => {
      const groups = buildThreadPreview('root', [
        { id: 'c', createdAt: '2024-01-03T00:00:00Z', inReplyToId: 'root' },
        { id: 'a', createdAt: '2024-01-01T00:00:00Z', inReplyToId: 'root' },
        { id: 'b', createdAt: '2024-01-02T00:00:00Z', inReplyToId: 'root' },
      ]);
      expect(groups).toHaveLength(3);
      expect(groups.map((group) => group.posts.map((post) => post.id))).toEqual(
        [['a'], ['b'], ['c']],
      );
      expect(groups.every((group) => !group.ancestor)).toBe(true);
    });

    it('collapses a single reply chain', () => {
      const groups = buildThreadPreview('root', [
        { id: 'c', createdAt: '2024-01-03T00:00:00Z', inReplyToId: 'b' },
        { id: 'a', createdAt: '2024-01-01T00:00:00Z', inReplyToId: 'root' },
        { id: 'b', createdAt: '2024-01-02T00:00:00Z', inReplyToId: 'a' },
      ]);
      expect(groups).toHaveLength(1);
      expect(groups[0]?.posts.map((post) => post.id)).toEqual(['a', 'b', 'c']);
      expect(groups[0]?.ancestor).toBeUndefined();
      expect(groups[0]?.skippedAncestor).toBe(false);
    });

    it('shows a skipped ancestor when the chain starts below a nested parent', () => {
      const ancestor = {
        id: 'pat',
        createdAt: '2024-01-01T00:00:00Z',
        inReplyToId: 'nested',
      };
      const groups = buildThreadPreview('root', [
        {
          id: 'c',
          createdAt: '2024-01-02T00:00:00Z',
          inReplyToId: 'pat',
          replyTo: ancestor,
        },
        {
          id: 'd',
          createdAt: '2024-01-03T00:00:00Z',
          inReplyToId: 'c',
        },
        {
          id: 'e',
          createdAt: '2024-01-04T00:00:00Z',
          inReplyToId: 'd',
        },
      ]);
      expect(groups).toHaveLength(1);
      expect(groups[0]?.ancestor?.id).toBe('pat');
      expect(groups[0]?.skippedAncestor).toBe(true);
      expect(groups[0]?.posts.map((post) => post.id)).toEqual(['c', 'd', 'e']);
    });

    it('splits a sibling leaf from a nested chain', () => {
      const ancestor = {
        id: 'sam',
        createdAt: '2024-01-02T00:00:00Z',
        inReplyToId: 'nested',
      };
      const groups = buildThreadPreview('root', [
        { id: 'alex', createdAt: '2024-01-01T00:00:00Z', inReplyToId: 'root' },
        {
          id: 'riley',
          createdAt: '2024-01-03T00:00:00Z',
          inReplyToId: 'sam',
          replyTo: ancestor,
        },
        {
          id: 'jordan',
          createdAt: '2024-01-04T00:00:00Z',
          inReplyToId: 'riley',
        },
      ]);
      expect(groups).toHaveLength(2);
      expect(groups[0]?.posts.map((post) => post.id)).toEqual(['alex']);
      expect(groups[1]?.ancestor?.id).toBe('sam');
      expect(groups[1]?.skippedAncestor).toBe(true);
      expect(groups[1]?.posts.map((post) => post.id)).toEqual([
        'riley',
        'jordan',
      ]);
    });
  });

  describe('getJamUrl', () => {
    it('should return jam URL with origin', () => {
      const result = getJamUrl('jam1', 'https://example.com');
      expect(result).toBe('https://example.com/events/jam1/jam');
    });

    it('should return jam URL without origin', () => {
      const result = getJamUrl('jam1', undefined);
      expect(result).toBe('/events/jam1/jam');
    });

    it('appends occurrence query when provided', () => {
      const result = getJamUrl(
        'jam1',
        'https://example.com',
        '2026-09-08T16:00:00.000Z',
      );
      expect(result).toBe(
        'https://example.com/events/jam1/jam?occurrence=2026-09-08T16%3A00%3A00.000Z',
      );
    });

    it('should return empty string for empty id', () => {
      const result = getJamUrl('', 'https://example.com');
      expect(result).toBe('');
    });
  });

  describe('jamRoomName', () => {
    it('uses the event id for every occurrence', () => {
      expect(jamRoomName('abc', '2026-09-08T16:00:00.000Z')).toBe('abc');
      expect(jamRoomName('abc')).toBe('abc');
    });

    it('extracts the post id from a leftover occurrence room name', () => {
      const postId = '11111111-1111-1111-1111-111111111111';
      expect(postIdFromJamRoomName(`${postId}_2026-09-08T16-00-00-000Z`)).toBe(
        postId,
      );
    });
  });

  describe('uniquePostsById', () => {
    it('keeps one post when two occurrence rooms map to the same jam', () => {
      const standup = { id: 'standup' };
      const other = { id: 'other' };
      expect(uniquePostsById([standup, standup, undefined, other])).toEqual([
        standup,
        other,
      ]);
    });
  });

  describe('jamFromEvent', () => {
    it('should return jam from event post', () => {
      const result = jamFromEvent(mockEventPost);
      expect(result).toEqual({
        id: 'jam1',
        name: 'Test Jam',
        type: 'video-call',
        moderators: [],
        videoEnabled: true,
        speakers: [],
        presenters: [],
        audience: [],
        waitingRoom: false,
      });
    });

    it('should return undefined for non-event post', () => {
      const result = jamFromEvent(mockPost);
      expect(result).toBeUndefined();
    });

    it('should return undefined for event without jam', () => {
      const eventWithoutJam = {
        ...mockEventPost,
        data: { ...mockEventPost.data, jam: undefined },
      };
      const result = jamFromEvent(eventWithoutJam);
      expect(result).toBeUndefined();
    });
  });

  describe('getReactionCount', () => {
    it('should count reactions by type', () => {
      const result = getReactionCount(mockPost);
      expect(result).toEqual({
        '👍': 2,
        '💜': 1,
      });
    });

    it('should handle empty reactions', () => {
      const postWithoutReactions = { ...mockPost, reactions: [] };
      const result = getReactionCount(postWithoutReactions);
      expect(result).toEqual({});
    });
  });

  describe('countVotes', () => {
    it('should count votes for options', () => {
      const answers: Answer[] = [
        { selection: [0, 1] },
        { selection: [1] },
        { selection: [0, 2] },
      ];
      const result = countVotes(3, answers);
      expect(result).toEqual([2, 2, 1]);
    });

    it('should handle empty answers', () => {
      const result = countVotes(3, []);
      expect(result).toEqual([0, 0, 0]);
    });

    it('should ignore invalid indices', () => {
      const answers: Answer[] = [
        { selection: [0, 5] }, // 5 is out of bounds
        { selection: [1] },
      ];
      const result = countVotes(3, answers);
      expect(result).toEqual([1, 1, 0]);
    });
  });

  describe('resolvePollOptionContents', () => {
    const fallback = (index: number) => `Option ${index + 1}`;

    it('uses placeholder labels for blank choices', () => {
      expect(resolvePollOptionContents(['', '  '], fallback)).toEqual([
        'Option 1',
        'Option 2',
      ]);
    });

    it('keeps typed labels and trims them', () => {
      expect(resolvePollOptionContents([' Yes ', '', 'No'], fallback)).toEqual([
        'Yes',
        'Option 2',
        'No',
      ]);
    });
  });

  describe('pollOptionsWithinLimit', () => {
    it('accepts choices at the schema cap', () => {
      expect(pollOptionsWithinLimit(['Yes', 'a'.repeat(30)])).toBe(true);
    });

    it('rejects choices over the schema cap', () => {
      expect(pollOptionsWithinLimit(['Yes', 'a'.repeat(31)])).toBe(false);
    });
  });

  describe('collectVotes', () => {
    it('should collect votes from question post', () => {
      const result = collectVotes(mockQuestionPost);
      expect(result.votes).toHaveLength(2);
      expect(result.voteCounts).toEqual([1, 2, 0]);
    });

    it('should return empty for non-question post', () => {
      const result = collectVotes(mockPost);
      expect(result.votes).toEqual([]);
      expect(result.voteCounts).toEqual([]);
    });

    it('should filter out empty selections', () => {
      const postWithEmptyAnswer = {
        ...mockQuestionPost,
        entries: [
          {
            type: 'answer',
            profile: mockPublicProfile,
            data: { selection: [] },
            createdAt: '2023-01-01T00:00:00Z',
          } as EntryWithPublicProfile,
        ],
      };
      const result = collectVotes(postWithEmptyAnswer);
      expect(result.votes).toEqual([]);
    });
  });

  describe('calculateEffectiveRsvps', () => {
    it('should return effective RSVPs', () => {
      const postWithRsvps = {
        ...mockPost,
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes',
            createdAt: '2023-01-01T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile2' },
            response: 'no',
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      const result = calculateEffectiveRsvps(postWithRsvps);
      expect(result).toHaveLength(2);
    });

    it('should handle empty RSVPs', () => {
      const result = calculateEffectiveRsvps(mockPost);
      expect(result).toEqual([]);
    });

    it('should deduplicate RSVPs by profile keeping latest response', () => {
      const postWithDuplicateRsvps = {
        ...mockPost,
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes',
            createdAt: '2023-01-01T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'no',
            createdAt: '2023-01-02T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile2' },
            response: 'tentative',
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      const result = calculateEffectiveRsvps(postWithDuplicateRsvps);
      expect(result).toHaveLength(2);
      expect(result.find((r) => r.profile.id === 'profile1')?.response).toBe(
        'no',
      );
    });

    it('should count yes RSVPs', () => {
      const postWithRsvps = {
        ...mockPost,
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes',
            createdAt: '2023-01-01T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile2' },
            response: 'no',
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(countYesRsvps(postWithRsvps)).toBe(1);
    });

    it('does not let one occurrence fill capacity for another', () => {
      const occurrenceA = '2026-09-08T16:00:00.000Z';
      const occurrenceB = '2026-09-15T16:00:00.000Z';
      const postWithRsvps = {
        ...mockPost,
        data: {
          type: 'event' as const,
          start: occurrenceA,
          wholeDay: false,
          maxAttendees: 1,
        },
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes' as const,
            recurrenceId: occurrenceA,
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(countYesRsvps(postWithRsvps, occurrenceA)).toBe(1);
      expect(countYesRsvps(postWithRsvps, occurrenceB)).toBe(0);
    });

    it('matches RSVP rows stored against pre-fix drifted ids', () => {
      // A weekly LA series whose Nov 4 slot was re-materialized 15:00Z →
      // 16:00Z by the wall-clock fix; the RSVP row predates the fix and
      // keys the drifted id.
      const event = {
        type: 'event' as const,
        start: '2026-10-14T15:00:00.000Z',
        end: '2026-10-14T16:00:00.000Z',
        wholeDay: false,
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'WEEKLY' as const },
        maxAttendees: 1,
      } as Event;
      const post = {
        ...mockPost,
        data: event,
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes' as const,
            recurrenceId: '2026-11-04T15:00:00.000Z',
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      // Capacity must not silently free up for the regenerated slot.
      expect(countYesRsvps(post, '2026-11-04T16:00:00.000Z')).toBe(1);
      // Other slots stay untouched.
      expect(countYesRsvps(post, '2026-11-11T16:00:00.000Z')).toBe(0);
      expect(
        getEffectiveRsvp(post, 'profile1', '2026-11-04T16:00:00.000Z')
          ?.response,
      ).toBe('yes');
    });

    it('groups a drifted-id cancellation into its regenerated-slot history', () => {
      // The guest left via a row keyed pre-fix (drifted id). Grouped under
      // the raw ids the leave would fall back to the series map, record
      // nothing, and a later repeat would double the entry.
      const event = {
        type: 'event' as const,
        start: '2026-10-14T15:00:00.000Z',
        end: '2026-10-14T16:00:00.000Z',
        wholeDay: false,
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'WEEKLY' as const },
      } as Event;
      const post = {
        ...mockPost,
        data: event,
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes' as const,
            recurrenceId: '2026-11-04T16:00:00.000Z',
            createdAt: '2023-01-01T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'no' as const,
            recurrenceId: '2026-11-04T15:00:00.000Z',
            createdAt: '2023-01-02T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'no' as const,
            recurrenceId: '2026-11-04T16:00:00.000Z',
            createdAt: '2023-01-03T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(listRsvpCancellations(post)).toEqual([
        expect.objectContaining({
          recurrenceId: '2026-11-04T15:00:00.000Z',
          canceledAt: '2023-01-02T00:00:00Z',
          series: false,
        }),
      ]);
    });

    it('returns regenerated instance ids for rows keyed pre-fix', () => {
      // The series-RSVP overlay writes instance rows keyed by these ids, so
      // a drifted id leaking through would create rows the expansion no
      // longer carries.
      const event = {
        type: 'event' as const,
        start: '2026-10-14T15:00:00.000Z',
        end: '2026-10-14T16:00:00.000Z',
        wholeDay: false,
        timeZone: 'America/Los_Angeles',
        recurrence: { freq: 'WEEKLY' as const },
      } as Event;
      const post = {
        ...mockPost,
        data: event,
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes' as const,
            recurrenceId: '2026-11-04T15:00:00.000Z',
            createdAt: '2023-01-01T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes' as const,
            recurrenceId: '2026-11-04T16:00:00.000Z',
            createdAt: '2023-01-02T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes' as const,
            recurrenceId: '2026-11-11T15:00:00.000Z',
            createdAt: '2023-01-03T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(instanceRsvpIdsForProfile(post, 'profile1')).toEqual([
        '2026-11-04T16:00:00.000Z',
        '2026-11-11T16:00:00.000Z',
      ]);
    });

    it('collects distinct instance RSVP ids for a profile', () => {
      const occurrenceA = '2026-09-08T16:00:00.000Z';
      const occurrenceB = '2026-09-15T16:00:00.000Z';
      const postWithRsvps = {
        ...mockPost,
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'no' as const,
            recurrenceId: occurrenceA,
            createdAt: '2023-01-01T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes' as const,
            recurrenceId: occurrenceA,
            createdAt: '2023-01-02T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'no' as const,
            recurrenceId: occurrenceB,
            createdAt: '2023-01-01T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes' as const,
            createdAt: '2023-01-03T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile2' },
            response: 'yes' as const,
            recurrenceId: occurrenceA,
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(instanceRsvpIdsForProfile(postWithRsvps, 'profile1')).toEqual([
        occurrenceA,
        occurrenceB,
      ]);
    });

    it('overlays instance rows when writing a series RSVP', () => {
      expect(
        overlaySeriesRsvpEntries('yes', [
          '2026-09-08T16:00:00.000Z',
          '2026-09-15T16:00:00.000Z',
        ]),
      ).toEqual([
        { response: 'yes' },
        { response: 'yes', recurrenceId: '2026-09-08T16:00:00.000Z' },
        { response: 'yes', recurrenceId: '2026-09-15T16:00:00.000Z' },
      ]);
    });

    it('blocks series yes when an upcoming occurrence is full', () => {
      const occurrenceA = '2026-09-08T16:00:00.000Z';
      const occurrenceB = '2026-09-15T16:00:00.000Z';
      const postWithRsvps = {
        ...mockPost,
        type: 'event' as const,
        data: {
          type: 'event' as const,
          start: occurrenceA,
          wholeDay: false,
          maxAttendees: 1,
          recurrence: { freq: 'WEEKLY' as const, count: 3 },
        },
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile2' },
            response: 'yes' as const,
            recurrenceId: occurrenceB,
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(
        seriesYesBlockedByCapacity(
          postWithRsvps,
          'profile1',
          new Date(occurrenceA),
        ),
      ).toBe(true);
    });

    it('keeps Register open when the next date is full but a later date is not', () => {
      const occurrenceA = '2026-09-08T16:00:00.000Z';
      const occurrenceB = '2026-09-15T16:00:00.000Z';
      const postWithRsvps = {
        ...mockPost,
        type: 'event' as const,
        data: {
          type: 'event' as const,
          start: occurrenceA,
          wholeDay: false,
          maxAttendees: 1,
          recurrence: { freq: 'WEEKLY' as const, count: 3 },
        },
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile2' },
            response: 'yes' as const,
            recurrenceId: occurrenceA,
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(countYesRsvps(postWithRsvps, occurrenceA)).toBe(1);
      expect(countYesRsvps(postWithRsvps, occurrenceB)).toBe(0);
      expect(
        recurringEventHasOpenOccurrence(
          postWithRsvps,
          'profile1',
          new Date(occurrenceA),
        ),
      ).toBe(true);
    });

    it('treats the series as full only when no upcoming date has a seat', () => {
      const occurrenceA = '2026-09-08T16:00:00.000Z';
      const occurrenceB = '2026-09-15T16:00:00.000Z';
      const postWithRsvps = {
        ...mockPost,
        type: 'event' as const,
        data: {
          type: 'event' as const,
          start: occurrenceA,
          wholeDay: false,
          maxAttendees: 1,
          recurrence: { freq: 'WEEKLY' as const, count: 2 },
        },
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile2' },
            response: 'yes' as const,
            recurrenceId: occurrenceA,
            createdAt: '2023-01-01T00:00:00Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'other' },
            response: 'yes' as const,
            recurrenceId: occurrenceB,
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(
        recurringEventHasOpenOccurrence(
          postWithRsvps,
          'profile1',
          new Date(occurrenceA),
        ),
      ).toBe(false);
    });

    it('surfaces an instance RSVP on the series page after a partial RSVP', () => {
      const occurrenceA = '2026-09-08T16:00:00.000Z';
      const occurrenceB = '2026-09-15T16:00:00.000Z';
      const postWithRsvps = {
        ...mockPost,
        type: 'event' as const,
        data: {
          type: 'event' as const,
          start: occurrenceA,
          wholeDay: false,
          recurrence: { freq: 'WEEKLY' as const, count: 3 },
        },
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes' as const,
            recurrenceId: occurrenceB,
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(
        displayRsvpForProfile(postWithRsvps, 'profile1', {
          now: new Date(occurrenceA),
        })?.response,
      ).toBe('yes');
    });

    it('does not use another date when lockToOccurrence is set', () => {
      const occurrenceA = '2026-09-08T16:00:00.000Z';
      const occurrenceB = '2026-09-15T16:00:00.000Z';
      const postWithRsvps = {
        ...mockPost,
        type: 'event' as const,
        data: {
          type: 'event' as const,
          start: occurrenceA,
          wholeDay: false,
          recurrence: { freq: 'WEEKLY' as const, count: 3 },
        },
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes' as const,
            recurrenceId: occurrenceB,
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(
        displayRsvpForProfile(postWithRsvps, 'profile1', {
          recurrenceId: occurrenceA,
          lockToOccurrence: true,
          now: new Date(occurrenceA),
        }),
      ).toBeUndefined();
    });

    it('treats a newer unscoped waitlist as current on a one-time event', () => {
      const start = '2026-10-16T13:46:31.000Z';
      const postWithRsvps = {
        ...mockPost,
        type: 'event' as const,
        data: {
          type: 'event' as const,
          start,
          wholeDay: false,
          maxAttendees: 1,
        },
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'no' as const,
            recurrenceId: start,
            createdAt: '2026-10-14T15:08:16.000Z',
          },
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'waitlist' as const,
            createdAt: '2026-10-14T15:09:15.000Z',
          },
        ] as PublicRsvp[],
      };
      expect(displayRsvpForProfile(postWithRsvps, 'profile1')?.response).toBe(
        'waitlist',
      );
    });

    it('allows series yes when the member already occupies the full date', () => {
      const occurrenceA = '2026-09-08T16:00:00.000Z';
      const postWithRsvps = {
        ...mockPost,
        type: 'event' as const,
        data: {
          type: 'event' as const,
          start: occurrenceA,
          wholeDay: false,
          maxAttendees: 1,
          recurrence: { freq: 'WEEKLY' as const, count: 2 },
        },
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes' as const,
            recurrenceId: occurrenceA,
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(
        seriesYesBlockedByCapacity(
          postWithRsvps,
          'profile1',
          new Date(occurrenceA),
        ),
      ).toBe(false);
    });

    it('should get effective RSVP for a profile', () => {
      const postWithRsvps = {
        ...mockPost,
        rsvps: [
          {
            profile: { ...mockPublicProfile, id: 'profile1' },
            response: 'yes',
            createdAt: '2023-01-01T00:00:00Z',
          },
        ] as PublicRsvp[],
      };
      expect(getEffectiveRsvp(postWithRsvps, 'profile1')?.response).toBe('yes');
    });

    it('should detect capacity events', () => {
      expect(isCapacityEvent({ maxAttendees: 10 } as Event)).toBe(true);
      expect(isCapacityEvent({} as Event)).toBe(false);
    });

    it('should clear maxAttendees when normalizing empty capacity', () => {
      const base = {
        type: 'event',
        start: '2023-01-01T00:00:00.000Z',
        wholeDay: false,
      } as Event;

      expect(normalizeEventDataForSave({ ...base, maxAttendees: 10 })).toEqual({
        ...base,
        maxAttendees: 10,
      });
      expect(
        normalizeEventDataForSave({ ...base, maxAttendees: null }),
      ).toEqual(base);
      expect(
        normalizeEventDataForSave({ ...base, maxAttendees: undefined }),
      ).toEqual(base);
    });

    it('should use null maxAttendees when clearing capacity', () => {
      const base = {
        type: 'event',
        start: '2023-01-01T00:00:00.000Z',
        wholeDay: false,
      } as Event;
      const previous = { ...base, maxAttendees: 5 };
      const cleared = normalizeEventDataForSave(base);

      expect(eventDataForDbUpdate(previous, cleared)).toEqual({
        ...base,
        maxAttendees: null,
      });
      expect(eventDataForDbUpdate(cleared, cleared)).toEqual(cleared);
    });

    it('should strip null maxAttendees when reading event data from db', () => {
      const base = {
        type: 'event',
        start: '2023-01-01T00:00:00.000Z',
        wholeDay: false,
      } as Event;

      expect(normalizeEventDataFromDb({ ...base, maxAttendees: null })).toEqual(
        base,
      );
      expect(normalizePostDataFromDb({ ...base, maxAttendees: null })).toEqual(
        base,
      );
    });

    it('should block jam join when capacity event is full', () => {
      const post = {
        ...mockPost,
        type: 'event',
        data: {
          type: 'event',
          start: '2023-01-01T00:00:00.000Z',
          wholeDay: false,
          maxAttendees: 1,
          jam: { moderators: ['mod1'], type: 'video-call' },
        },
        rsvps: [
          {
            response: 'yes',
            profile: { id: 'other' },
            createdAt: '2023-01-01T00:00:00.000Z',
          },
        ],
      } as PublicPost;

      expect(getJamCapacityJoinBlock(post, { id: 'user1' })).toEqual({
        blocked: true,
        reason: 'full',
      });
    });

    it('should require RSVP when capacity event has space', () => {
      const post = {
        ...mockPost,
        type: 'event',
        data: {
          type: 'event',
          start: '2023-01-01T00:00:00.000Z',
          wholeDay: false,
          maxAttendees: 2,
          jam: { moderators: ['mod1'], type: 'video-call' },
        },
        rsvps: [],
      } as PublicPost;

      expect(getJamCapacityJoinBlock(post, { id: 'user1' })).toEqual({
        blocked: true,
        reason: 'rsvp-required',
      });
    });

    it('should allow jam moderators past capacity gate', () => {
      const post = {
        ...mockPost,
        type: 'event',
        data: {
          type: 'event',
          start: '2023-01-01T00:00:00.000Z',
          wholeDay: false,
          maxAttendees: 1,
          jam: { moderators: ['mod1'], type: 'video-call' },
        },
        rsvps: [
          {
            response: 'yes',
            profile: { id: 'other' },
            createdAt: '2023-01-01T00:00:00.000Z',
          },
        ],
      } as PublicPost;

      expect(getJamCapacityJoinBlock(post, { id: 'mod1' })).toEqual({
        blocked: false,
      });
    });
  });

  describe('getJamCapacityJoinBlock co-organizer exemption (issue #383)', () => {
    // Organizers (primary or co-) are not attendees: they join unconditionally,
    // regardless of capacity or their own RSVP (issue #383).
    const event = (co?: string[], max = 1) =>
      ({
        profile: { id: 'organizer' },
        data: { type: 'event', coOrganizers: co, maxAttendees: max, rsvps: [] },
      }) as unknown as PublicPost;

    it('exempts a co-organizer who has not RSVPed (no rsvp-required block)', () => {
      expect(getJamCapacityJoinBlock(event(['co']), { id: 'co' })).toEqual({
        blocked: false,
      });
    });

    it('exempts the primary organizer regardless of capacity', () => {
      expect(
        getJamCapacityJoinBlock(event(['co']), { id: 'organizer' }),
      ).toEqual({
        blocked: false,
      });
    });

    it('still blocks a plain attendee who has not RSVPed', () => {
      expect(
        getJamCapacityJoinBlock(event(['co']), { id: 'stranger' }),
      ).toEqual({
        blocked: true,
        reason: 'rsvp-required',
      });
    });
  });

  describe('rsvp cancellations', () => {
    const guest = { ...mockPublicProfile, id: 'guest' };
    const dateA = '2026-09-08T16:00:00.000Z';
    const dateB = '2026-09-15T16:00:00.000Z';
    const rsvp = (
      response: PublicRsvp['response'],
      createdAt: string,
      recurrenceId?: string,
    ): PublicRsvp =>
      ({
        profile: guest,
        response,
        createdAt,
        ...(recurrenceId ? { recurrenceId } : {}),
      }) as PublicRsvp;

    const singleEvent = (rsvps: PublicRsvp[]) =>
      ({
        ...mockEventPost,
        rsvps,
      }) as PublicPost;

    const seriesEvent = (rsvps: PublicRsvp[]) =>
      ({
        ...mockEventPost,
        data: {
          ...mockEventPost.data,
          type: 'event',
          start: dateA,
          recurrence: { freq: 'WEEKLY', count: 2 },
        },
        rsvps,
      }) as PublicPost;

    it('notifies once when a guest leaves a single event', () => {
      const attending = singleEvent([rsvp('yes', '2026-09-01T00:00:00.000Z')]);
      expect(rsvpCancelNotice(attending, 'guest', 'no')).toEqual({
        occurrenceIds: [],
        series: false,
      });
      expect(rsvpCancelNotice(attending, 'guest', 'yes')).toBeUndefined();
    });

    it('does not notify a second cancellation or a decline', () => {
      const declined = singleEvent([rsvp('no', '2026-09-01T00:00:00.000Z')]);
      const canceled = singleEvent([
        rsvp('yes', '2026-09-01T00:00:00.000Z'),
        rsvp('no', '2026-09-02T00:00:00.000Z'),
      ]);
      expect(rsvpCancelNotice(declined, 'guest', 'no')).toBeUndefined();
      expect(rsvpCancelNotice(canceled, 'guest', 'no')).toBeUndefined();
    });

    it('covers one date, several dates, and a whole series', () => {
      const seriesYes = seriesEvent([rsvp('yes', '2026-09-01T00:00:00.000Z')]);
      expect(rsvpCancelNotice(seriesYes, 'guest', 'no', [dateA])).toEqual({
        occurrenceIds: [dateA],
        series: false,
      });
      expect(
        rsvpCancelNotice(seriesYes, 'guest', 'no', [dateA, dateB]),
      ).toEqual({
        occurrenceIds: [dateA, dateB],
        series: false,
      });
      expect(rsvpCancelNotice(seriesYes, 'guest', 'no')).toEqual({
        occurrenceIds: [],
        series: true,
      });
    });

    it('cancels only the instance dates a guest was attending', () => {
      const instances = seriesEvent([
        rsvp('yes', '2026-09-01T00:00:00.000Z', dateA),
        rsvp('no', '2026-09-01T00:00:00.000Z', dateB),
      ]);
      expect(rsvpCancelNotice(instances, 'guest', 'no')).toEqual({
        occurrenceIds: [dateA],
        series: false,
      });
    });

    it('keeps the cancellation in history after the guest RSVPs again', () => {
      const post = singleEvent([
        rsvp('yes', '2026-09-01T00:00:00.000Z'),
        rsvp('no', '2026-09-02T00:00:00.000Z'),
        rsvp('yes', '2026-09-03T00:00:00.000Z'),
      ]);
      const history = listRsvpCancellations(post);
      expect(history).toHaveLength(1);
      expect(history[0]?.canceledAt).toBe('2026-09-02T00:00:00.000Z');
      expect(history[0]?.series).toBe(false);
      expect(listedRsvps(calculateEffectiveRsvps(post))).toHaveLength(1);
      expect(countYesRsvps(post)).toBe(1);
    });

    it('records a series cancellation without a row per overlaid date', () => {
      const post = seriesEvent([
        rsvp('yes', '2026-09-01T00:00:00.000Z'),
        rsvp('no', '2026-09-02T00:00:00.000Z'),
        rsvp('no', '2026-09-02T00:00:01.000Z', dateA),
      ]);
      const history = listRsvpCancellations(post);
      expect(history).toEqual([
        expect.objectContaining({
          canceledAt: '2026-09-02T00:00:00.000Z',
          series: true,
        }),
      ]);
    });

    it('labels a single event with its start and a series as all dates', () => {
      const single = rsvpCancelWhenLabels(singleEvent([]), {
        occurrenceIds: [],
        series: false,
      });
      expect(single.series).toBe(false);
      expect(single.labels).toHaveLength(1);
      expect(
        rsvpCancelWhenLabels(seriesEvent([]), {
          occurrenceIds: [],
          series: true,
        }).series,
      ).toBe(true);
    });

    it('labels a pre-fix drifted notice id with the regenerated slot time', () => {
      // A notice recorded before the wall-clock fix keys the drifted id
      // (15:00Z); the label must show the real time of the regenerated slot
      // (16:00Z after the fall-back) instead of falling back to series
      // times.
      const zoneSeries = (rsvps: PublicRsvp[]) =>
        ({
          ...mockEventPost,
          data: {
            ...mockEventPost.data,
            type: 'event',
            start: '2026-10-14T15:00:00.000Z',
            timeZone: 'America/Los_Angeles',
            recurrence: { freq: 'WEEKLY' },
          },
          rsvps,
        }) as PublicPost;
      const labels = rsvpCancelWhenLabels(zoneSeries([]), {
        occurrenceIds: ['2026-11-04T15:00:00.000Z'],
        series: false,
      });
      expect(labels.series).toBe(false);
      expect(labels.labels[0]).toContain('08:00');
    });
  });

  describe('canDeletePost', () => {
    it('should return true when profile has delete capability', () => {
      const result = canDeletePost(
        {
          profile: mockProfile,
          scopes: [
            { scopeLevel: 'write', resource: { type: 'posts', id: '*' } },
          ],
        },
        mockPost,
        mockCapabilitiesConfig,
      );
      expect(result).toBe(true);
    });

    it('should return false when profile lacks delete capability', () => {
      const configWithoutDelete = {
        ...mockCapabilitiesConfig,
        post: {
          local: { add: [], remove: [] },
          none: { add: [], remove: [] },
          self: { add: [], remove: [] },
          mentioned: { add: [], remove: [] },
          attendee: { add: [], remove: [] },
        },
      };
      const result = canDeletePost(
        {
          profile: mockProfile,
          scopes: [
            { scopeLevel: 'write', resource: { type: 'posts', id: '*' } },
          ],
        },
        mockPost,
        configWithoutDelete,
      );
      expect(result).toBe(false);
    });
  });

  describe('canCreatePostTypeIgnoringScopes', () => {
    const auth = (
      add: string[],
      memberships: NonNullable<
        AuthorizationData['profile']
      >['memberships'] = [],
    ): AuthorizationData =>
      ({
        scopes: [],
        profile: {
          roles: [{ capabilities: { add, remove: [] } }],
          memberships,
        },
      }) as AuthorizationData;

    const groupMembership = (
      remove: string[],
    ): NonNullable<AuthorizationData['profile']>['memberships'][number] =>
      ({
        roles: ['member'],
        group: {
          id: 'group-1',
          capabilities: {
            member: { add: ['core-posts-create-*'], remove },
          },
        } as GroupWithMeta,
      }) as NonNullable<AuthorizationData['profile']>['memberships'][number];

    it('allows the default member wildcard without scopes', () => {
      expect(
        canCreatePostTypeIgnoringScopes(
          auth(['core-local', 'core-posts-create-*']),
          'event',
        ),
      ).toBe(true);
    });

    it('denies a member role that cannot create events', () => {
      expect(
        canCreatePostTypeIgnoringScopes(
          auth([
            'core-local',
            'core-posts-create-note-*',
            'core-posts-create-question-*',
            'core-posts-create-article-*',
          ]),
          'event',
        ),
      ).toBe(false);
    });

    // Polls are stored as post type `question`, so poll creation is gated by
    // the `core-posts-create-question-*` capability — the same keys the Roles
    // page matrix now lists (it previously listed inert `core-posts-create-poll-*`
    // rows). Regression: the displayed row and the enforced key must agree.
    it('allows a role granted core-posts-create-question-* to create polls', () => {
      expect(
        canCreatePostTypeIgnoringScopes(
          auth(['core-local', 'core-posts-create-question-public']),
          'question',
          ['public'],
        ),
      ).toBe(true);
    });

    it('denies poll creation when the role lacks core-posts-create-question-*', () => {
      expect(
        canCreatePostTypeIgnoringScopes(
          auth(['core-local', 'core-posts-create-note-*']),
          'question',
          ['public'],
        ),
      ).toBe(false);
    });

    it('allows a group membership that grants event creation', () => {
      expect(
        canCreatePostTypeIgnoringScopes(
          auth(['core-local'], [groupMembership([])]),
          'event',
        ),
      ).toBe(true);
    });

    it('denies a group membership that removes event creation', () => {
      expect(
        canCreatePostTypeIgnoringScopes(
          auth(['core-local'], [groupMembership(['core-posts-create-event'])]),
          'event',
        ),
      ).toBe(false);
    });

    it('honors a restricted visibility list', () => {
      const unlistedOnly = auth(['core-posts-create-event-unlisted']);
      expect(canCreatePostTypeIgnoringScopes(unlistedOnly, 'event')).toBe(true);
      expect(
        canCreatePostTypeIgnoringScopes(unlistedOnly, 'event', [
          'public',
          'local',
          'group',
          'direct',
        ]),
      ).toBe(false);
    });
  });

  describe('getPostActionAvailability', () => {
    const writeScopes = [
      {
        scopeLevel: 'admin' as const,
        resource: { type: '*' as const, id: '*' },
      },
    ];

    const groupFromTemplate = (
      id: string,
      template: (typeof groupCapabilityTemplates)[keyof typeof groupCapabilityTemplates],
    ) =>
      ({
        id,
        capabilities: template.capabilities,
      }) as GroupWithMeta;

    const memberProfile = (group: GroupWithMeta) =>
      ({
        ...mockProfile,
        memberships: [
          {
            group,
            roles: ['member'],
          },
        ],
      }) as ProfileWithMeta;

    it('disables all actions for a group post when the viewer is not a member', () => {
      const group = groupFromTemplate(
        'g1',
        groupCapabilityTemplates.defaultGroup,
      );
      const post = {
        ...mockPost,
        visibility: 'group',
        groupId: group.id,
        group,
      } as PublicPost;

      expect(
        getPostActionAvailability(
          { profile: mockProfile, scopes: writeScopes },
          post,
          mockCapabilitiesConfig,
        ),
      ).toEqual({
        canReply: false,
        canRepost: false,
        canReact: false,
      });
    });

    it('allows reply but not repost for locked-group members without create', () => {
      // The locked group grants its members `core-posts-reply` but no
      // `core-posts-create-*`. Reply must therefore stay live (issue #2443)
      // while repost — which still needs `core-posts-create-note` — stays off.
      const group = groupFromTemplate(
        'g-locked',
        groupCapabilityTemplates.lockedGroup,
      );
      const post = {
        ...mockPost,
        visibility: 'group',
        groupId: group.id,
        group,
      } as PublicPost;

      const result = getPostActionAvailability(
        { profile: memberProfile(group), scopes: writeScopes },
        post,
        mockCapabilitiesConfig,
      );
      expect(result.canReply).toBe(true);
      expect(result.canRepost).toBe(false);
    });

    it('allows reply and repost for members who can create group notes', () => {
      const group = groupFromTemplate(
        'g-default',
        groupCapabilityTemplates.defaultGroup,
      );
      const post = {
        ...mockPost,
        visibility: 'group',
        groupId: group.id,
        group,
      } as PublicPost;

      const result = getPostActionAvailability(
        { profile: memberProfile(group), scopes: writeScopes },
        post,
        mockCapabilitiesConfig,
      );
      expect(result.canReply).toBe(true);
      expect(result.canRepost).toBe(true);
    });

    it('disables all actions for a draft, even for its author', () => {
      // The author's `self` relationship grants the full post capabilities,
      // so without the draft short-circuit this would return all-true.
      const draft = { ...mockPost, isDraft: true } as PublicPost;

      const result = getPostActionAvailability(
        { profile: mockProfile, scopes: writeScopes },
        draft,
        mockCapabilitiesConfig,
      );
      expect(result).toEqual({
        canReply: false,
        canRepost: false,
        canReact: false,
      });
    });

    // Global (non-group) posts: reply must follow `core-posts-reply` alone.
    // `mockProfile` carries no instance roles, so it has no `core-posts-create-*`
    // capability; any `canReply: true` below therefore cannot come from a
    // create-capability check (issue #2443).
    const globalReplyConfig: CapabilitiesConfig = {
      ...mockCapabilitiesConfig,
      post: {
        ...mockCapabilitiesConfig.post,
        local: { add: ['core-posts-reply'], remove: [] },
        none: { add: ['core-posts-reply'], remove: [] },
      },
    };

    it('lets a global-post viewer with core-posts-reply but no core-posts-create-* reply', () => {
      const result = getPostActionAvailability(
        { profile: mockProfile, scopes: writeScopes },
        mockPost,
        globalReplyConfig,
      );
      expect(result.canReply).toBe(true);
      // No create capability, so repost stays off.
      expect(result.canRepost).toBe(false);
    });

    it('blocks reply on a global post when core-posts-reply is not granted', () => {
      const result = getPostActionAvailability(
        { profile: mockProfile, scopes: writeScopes },
        mockPost,
        mockCapabilitiesConfig,
      );
      expect(result.canReply).toBe(false);
    });

    // Audience relationship: for a viewer included in the post's `audience`,
    // the `audience` relationship (not `local`/`none`) is what grants
    // `core-posts-reply`, so reply must follow that path alone (issue #2443).
    const audienceReplyConfig: CapabilitiesConfig = {
      ...mockCapabilitiesConfig,
      post: {
        ...mockCapabilitiesConfig.post,
        audience: { add: ['core-posts-reply'], remove: [] },
      },
    };

    it('lets a viewer in the post audience with core-posts-reply (no create) reply', () => {
      const post = {
        ...mockPost,
        audience: [mockPublicProfile],
      } as PublicPost;

      const result = getPostActionAvailability(
        { profile: mockProfile, scopes: writeScopes },
        post,
        audienceReplyConfig,
      );
      expect(result.canReply).toBe(true);
      // No create capability, so repost stays off.
      expect(result.canRepost).toBe(false);
    });
  });

  describe('hidden block tombstones', () => {
    it('clears content and author identity', () => {
      const hidden = toHiddenPost({
        ...mockPost,
        data: { type: 'note', content: 'secret' },
        profile: mockPublicProfile,
      });
      expect(isHiddenPost(hidden)).toBe(true);
      expect(hidden.profile.handle).toBe(HIDDEN_AUTHOR_HANDLE);
      expect(
        hidden.data.type === 'note' ? hidden.data.content : 'missing',
      ).toBe('');
    });

    it('detects 1:1 DMs with a blocked participant', () => {
      const dm = {
        ...mockPost,
        visibility: 'direct' as const,
        profile: { id: 'profile1' } as PublicProfile,
        audience: [
          { id: 'profile1' } as PublicProfile,
          { id: 'blocked' } as PublicProfile,
        ],
      };
      expect(
        isOneToOneWithBlocked(dm, { id: 'profile1' }, new Set(['blocked'])),
      ).toBe(true);
      expect(
        isOneToOneWithBlocked(dm, { id: 'profile1' }, new Set(['other'])),
      ).toBe(false);
    });

    it('detects 1:1 direct messages by participant set', () => {
      const dm = {
        ...mockPost,
        visibility: 'direct' as const,
        profile: { id: 'profile1' } as PublicProfile,
        audience: [
          { id: 'profile1' } as PublicProfile,
          { id: 'profile2' } as PublicProfile,
        ],
      };
      expect(isOneToOneDm(dm)).toBe(true);

      const groupDm = {
        ...dm,
        audience: [
          { id: 'profile1' } as PublicProfile,
          { id: 'profile2' } as PublicProfile,
          { id: 'profile3' } as PublicProfile,
        ],
      };
      expect(isOneToOneDm(groupDm)).toBe(false);

      const soloDm = {
        ...dm,
        audience: [{ id: 'profile1' } as PublicProfile],
      };
      expect(isOneToOneDm(soloDm)).toBe(false);

      const publicPost = {
        ...dm,
        visibility: 'public' as const,
      };
      expect(isOneToOneDm(publicPost)).toBe(false);
    });
  });

  describe('isConversationLeavePost', () => {
    it('detects a leave: a reply that leaves the author out of the audience', () => {
      const leave = {
        ...mockPost,
        visibility: 'direct' as const,
        inReplyToId: 'post0',
        profile: { id: 'profile1' } as PublicProfile,
        audience: [{ id: 'profile2' } as PublicProfile],
      };
      expect(isConversationLeavePost(leave)).toBe(true);
    });

    it('does not treat a root post outside its own audience as a leave', () => {
      const root = {
        ...mockPost,
        visibility: 'direct' as const,
        inReplyToId: null,
        profile: { id: 'profile1' } as PublicProfile,
        audience: [{ id: 'profile2' } as PublicProfile],
      };
      expect(isConversationLeavePost(root)).toBe(false);
    });

    it('does not treat a reply from a participant as a leave', () => {
      const reply = {
        ...mockPost,
        visibility: 'direct' as const,
        inReplyToId: 'post0',
        profile: { id: 'profile1' } as PublicProfile,
        audience: [
          { id: 'profile1' } as PublicProfile,
          { id: 'profile2' } as PublicProfile,
        ],
      };
      expect(isConversationLeavePost(reply)).toBe(false);
    });

    it('treats a reply with no audience as a leave', () => {
      const empty = {
        ...mockPost,
        visibility: 'direct' as const,
        inReplyToId: 'post0',
        profile: { id: 'profile1' } as PublicProfile,
        audience: undefined,
      };
      expect(isConversationLeavePost(empty)).toBe(true);
    });
  });

  describe('edit history', () => {
    const note = (content: string) => ({ type: 'note' as const, content });

    const entries = [
      {
        type: 'create',
        createdAt: '2024-01-01T00:00:00.000Z',
        data: note('original'),
        profile: { id: 'profile1' } as PublicProfile,
      },
      {
        type: 'reaction',
        createdAt: '2024-01-02T00:00:00.000Z',
        data: { reaction: '👍' },
        profile: { id: 'profile2' } as PublicProfile,
      },
      {
        type: 'edit',
        createdAt: '2024-02-01T00:00:00.000Z',
        data: note('first edit'),
        profile: { id: 'profile1' } as PublicProfile,
      },
      {
        type: 'edit',
        createdAt: '2024-03-01T00:00:00.000Z',
        data: note('latest'),
        profile: { id: 'profile3' } as PublicProfile,
      },
    ] as EntryWithPublicProfile[];

    it('hides history until the post has been edited', () => {
      expect(postHasEditHistory(undefined)).toBe(false);
      expect(
        postHasEditHistory([
          { type: 'create' },
          { type: 'reaction' },
        ] as EntryWithPublicProfile[]),
      ).toBe(false);
      expect(
        postEditVersions([
          {
            type: 'create',
            createdAt: '2024-01-01T00:00:00.000Z',
            data: note('only'),
            profile: { id: 'profile1' } as PublicProfile,
          },
        ] as EntryWithPublicProfile[]),
      ).toEqual([]);
    });

    it('lists versions oldest first, then reverses', () => {
      expect(postHasEditHistory(entries)).toBe(true);
      const oldest = postEditVersions(entries);
      expect(oldest.map((version) => version.data)).toEqual([
        note('original'),
        note('first edit'),
        note('latest'),
      ]);
      expect(oldest.map((version) => version.kind)).toEqual([
        'original',
        'edit',
        'edit',
      ]);
      expect(oldest.map(postEditVersionKind)).toEqual([
        'original',
        'edit',
        'current',
      ]);
      expect(
        postEditVersions(entries, 'newest').map((version) =>
          version.data.type === 'note' ? version.data.content : '',
        ),
      ).toEqual(['latest', 'first edit', 'original']);
    });

    it('sorts entries with equal timestamps by their position', () => {
      const tied = [
        {
          type: 'edit',
          createdAt: '2024-02-01T00:00:00.000Z',
          data: note('later'),
          profile: { id: 'profile1' } as PublicProfile,
        },
        {
          type: 'create',
          createdAt: '2024-02-01T00:00:00.000Z',
          data: note('first'),
          profile: { id: 'profile1' } as PublicProfile,
        },
      ] as EntryWithPublicProfile[];
      expect(
        postEditVersions(tied).map(
          (version) => version.data.type === 'note' && version.data.content,
        ),
      ).toEqual(['later', 'first']);
    });

    it('marks the newest-first head as current', () => {
      const newest = postEditVersions(entries, 'newest');
      expect(newest.map(postEditVersionKind)).toEqual([
        'current',
        'edit',
        'original',
      ]);
    });
  });

  describe('toHiddenPost entries', () => {
    const note = (content: string) => ({ type: 'note' as const, content });

    it('drops content snapshots from create/edit entries so hidden text stays hidden', () => {
      const hidden = toHiddenPost({
        data: note('redacted current text'),
        profile: { id: 'profile1', handle: 'alice' } as PublicProfile,
        entries: [
          {
            type: 'create',
            createdAt: '2024-01-01T00:00:00.000Z',
            data: note('redacted original'),
            profile: { id: 'profile1' } as PublicProfile,
          },
          {
            type: 'edit',
            createdAt: '2024-01-02T00:00:00.000Z',
            data: note('redacted current text'),
            profile: { id: 'profile2' } as PublicProfile,
          },
          {
            type: 'reaction',
            createdAt: '2024-01-03T00:00:00.000Z',
            data: { reaction: '👍' },
            profile: { id: 'profile2' } as PublicProfile,
          },
        ] as EntryWithPublicProfile[],
      });
      expect(
        hidden.entries.filter(
          (entry) => entry.type === 'create' || entry.type === 'edit',
        ),
      ).toEqual([]);
      expect(hidden.entries).toHaveLength(1);
    });
  });

  describe('isPubliclyShareable', () => {
    it.each(visibilityTypeValues.filter((v) => v !== 'public'))(
      'is false for %s',
      (visibility) => {
        expect(isPubliclyShareable({ visibility })).toBe(false);
      },
    );

    it('is true for public', () => {
      expect(isPubliclyShareable({ visibility: 'public' })).toBe(true);
    });
  });
});
