import { describe, expect, it } from 'vitest';
import { defaultNotificationTypes } from '../index';
import { default as reportCreated } from './index';
import { default as reportReopened } from '../reportReopened';
import { default as reportClosed } from '../reportClosed';

describe('defaultNotificationTypes registration', () => {
  // The registry in index.ts maps every handler into defaultNotificationTypes,
  // which backs GET /notifications/types and the default settings lookup. If
  // a refactor drops a handler from that list, the notification silently
  // stops existing for users — pin all three here (#146).
  it.each(['reportCreated', 'reportReopened', 'reportClosed'])(
    'registers the %s handler in the default notification list',
    (type) => {
      expect(defaultNotificationTypes.some((t) => t.type === type)).toBe(true);
    },
  );

  it('carries each handler defaultSettings into the exported type list', () => {
    for (const handler of [reportCreated, reportReopened, reportClosed]) {
      const entry = defaultNotificationTypes.find(
        (t) => t.type === handler.type,
      );
      expect(entry?.defaultSettings).toEqual(handler.defaultSettings);
      expect(entry?.requiredCapabilities).toEqual(handler.requiredCapabilities);
    }
  });

  it('registers every moderator report notice exactly once', () => {
    const registered = defaultNotificationTypes.map((n) => n.type);
    for (const type of ['reportCreated', 'reportReopened', 'reportClosed']) {
      expect(registered.filter((t) => t === type)).toHaveLength(1);
    }
  });
});
