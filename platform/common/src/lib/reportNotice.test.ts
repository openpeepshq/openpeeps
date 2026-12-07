import { describe, expect, it } from 'vitest';
import {
  isReportResolutionNotice,
  isActionTakenReportResolution,
} from './reportNotice';

describe('isReportResolutionNotice', () => {
  it('accepts a neutral actionTaken flag', () => {
    expect(isReportResolutionNotice({ actionTaken: true })).toBe(true);
    expect(isReportResolutionNotice({ actionTaken: false })).toBe(true);
  });

  it('rejects non-objects and missing/wrong-typed flags', () => {
    expect(isReportResolutionNotice(undefined)).toBe(false);
    expect(isReportResolutionNotice(null)).toBe(false);
    expect(isReportResolutionNotice({})).toBe(false);
    expect(isReportResolutionNotice({ actionTaken: 'yes' })).toBe(false);
  });
});

describe('isActionTakenReportResolution', () => {
  it('treats content-affecting resolutions as action taken', () => {
    expect(isActionTakenReportResolution('remove')).toBe(true);
    expect(isActionTakenReportResolution('warn')).toBe(true);
    expect(isActionTakenReportResolution('ban')).toBe(true);
  });

  it('treats reviewed-no-action resolutions as no action', () => {
    expect(isActionTakenReportResolution('ignore')).toBe(false);
    expect(isActionTakenReportResolution('other')).toBe(false);
  });

  it('defaults an unknown resolution to reviewed (no action claimed)', () => {
    // Set.has() returns false for anything outside the enum, so a typo'd or
    // future resolution must claim "no action was taken" — the safe wording.
    expect(isActionTakenReportResolution('remvoe' as never)).toBe(false);
  });
});
