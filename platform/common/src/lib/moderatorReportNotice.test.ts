import { describe, expect, it } from 'vitest';
import { isModeratorReportNotice } from './moderatorReportNotice';

const valid = {
  reportId: 'report-1',
  resolution: undefined,
};

describe('isModeratorReportNotice', () => {
  it('accepts a notice with a report id', () => {
    expect(isModeratorReportNotice(valid)).toBe(true);
  });

  it('accepts a notice without the optional resolution', () => {
    expect(isModeratorReportNotice({ reportId: 'report-1' })).toBe(true);
  });

  it('accepts a resolution on a reportClosed notice', () => {
    expect(
      isModeratorReportNotice({ reportId: 'report-1', resolution: 'remove' }),
    ).toBe(true);
  });

  it('accepts extra unrelated fields', () => {
    expect(
      isModeratorReportNotice({
        reportId: 'report-1',
        reportedHandle: 'reported-one',
        comment: 'spam',
        fromProfileId: 'reporter-1',
      }),
    ).toBe(true);
  });

  it('rejects a notice missing the report id', () => {
    expect(isModeratorReportNotice({})).toBe(false);
  });

  it('rejects wrong-typed fields', () => {
    expect(isModeratorReportNotice({ reportId: 17 })).toBe(false);
    expect(isModeratorReportNotice({ reportId: null })).toBe(false);
  });

  it('rejects non-objects and null', () => {
    expect(isModeratorReportNotice(undefined)).toBe(false);
    expect(isModeratorReportNotice(null)).toBe(false);
    expect(isModeratorReportNotice('report-1')).toBe(false);
    expect(isModeratorReportNotice(42)).toBe(false);
  });
});
