import { describe, expect, it } from 'vitest';
import type { PublicProfile } from '@openpeepshq/common/types';
import { applyAudienceSetting, withAuthorInAudience } from '../audienceSetting';

const profile = (id: string) => ({ id, handle: id }) as PublicProfile;

const me = profile('me');
const other = profile('other');

describe('withAuthorInAudience', () => {
  it('adds the author when the audience omits them', () => {
    expect(withAuthorInAudience([other], me)).toEqual([other, me]);
  });

  it('does not duplicate the author when already present', () => {
    expect(withAuthorInAudience([me, other], me)).toEqual([me, other]);
  });

  it('returns the audience unchanged when the author is unknown', () => {
    const audience = [other];
    expect(withAuthorInAudience(audience, null)).toBe(audience);
    expect(withAuthorInAudience(audience, undefined)).toBe(audience);
  });

  it('does not mutate the input', () => {
    const audience = [other];
    withAuthorInAudience(audience, me);
    expect(audience).toEqual([other]);
  });
});

describe('applyAudienceSetting', () => {
  it('includes the author in direct posts', () => {
    const result = applyAudienceSetting(
      { type: 'note', data: { type: 'note', content: '' } },
      { visibility: 'direct', audience: [other] },
      me,
    );
    expect(result.audience).toEqual([other, me]);
  });

  it('drops the audience for non-direct posts', () => {
    const result = applyAudienceSetting(
      { type: 'note', data: { type: 'note', content: '' } },
      { visibility: 'local', audience: [other] },
      me,
    );
    expect(result.audience).toBeUndefined();
  });
});
