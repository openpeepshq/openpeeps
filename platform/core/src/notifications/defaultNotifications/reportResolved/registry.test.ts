import { describe, expect, it } from 'vitest';
import { defaultNotificationTypes } from '../index';
import { default as reportResolved } from './index';

describe('defaultNotificationTypes registration', () => {
  it('registers the reportResolved handler in the default notification list', () => {
    // The registry in index.ts maps every handler into defaultNotificationTypes,
    // which backs GET /notifications/types and the default settings lookup. If
    // a refactor drops the handler from that list, the notification silently
    // stops existing for users — pin it here.
    expect(
      defaultNotificationTypes.some((t) => t.type === 'reportResolved'),
    ).toBe(true);
  });

  it('carries the handler defaultSettings into the exported type list', () => {
    const entry = defaultNotificationTypes.find(
      (t) => t.type === 'reportResolved',
    );
    expect(entry?.defaultSettings).toEqual(reportResolved.defaultSettings);
  });
});
