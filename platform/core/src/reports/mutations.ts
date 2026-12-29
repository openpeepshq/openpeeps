import {
  PostWithMeta,
  ReportData,
  ReportResolution,
  ReportWithMeta,
} from '@openpeepshq/common/types';
import { ProfileWithMeta } from '@openpeepshq/common/types';
import { isActionTakenReportResolution } from '@openpeepshq/common/lib';
import { allpeepDb } from '../db';
import { findReport } from './finders';
import { reportsMapping } from './mapping';
import {
  createdReportConnector,
  reportedPostsConnector,
  reportedProfileConnector,
  transformReport,
} from './helpers';
import { throwIfUndefined } from '../lib/utils';
import { hub } from '../events';

export const createReport = async (
  reportData: ReportData,
  reporter: ProfileWithMeta,
  reportedProfile: ProfileWithMeta,
  reportedPosts: PostWithMeta[],
) => {
  const { db } = await allpeepDb();
  const report = await reportsMapping.create(db, reportData);
  await createdReportConnector(db, reporter, report);
  await reportedProfileConnector(db, report, reportedProfile);
  await Promise.all(
    reportedPosts.map((post) => reportedPostsConnector(db, report, post)),
  );
  const created = throwIfUndefined(
    await reportsMapping
      .find(db, report.id)
      .then((loaded) => (loaded ? transformReport(loaded) : undefined)),
  );
  // Moderator-facing fan-out for the new report (#146). The reporter is the
  // actor; recipients come from the notification handler's capability filter.
  await hub.emit('reportCreated', created);
  return created;
};

export const resolveReport = async (
  report: ReportWithMeta,
  resolution: ReportResolution,
  actor?: ProfileWithMeta,
) => {
  const previousResolution = report.resolution;
  const updatedReport = await allpeepDb()
    .then(({ db }) => reportsMapping.update(db, report.id, { resolution }))
    .then(() => {
      // Close the loop for the person who filed the report: they get a
      // neutral outcome notice (never the reporter's comment, the moderator's
      // note, or the moderator's identity). Reopening is deliberate silence —
      // a re-review is not an outcome to announce.
      if (report.reporterProfile) {
        return hub.emit('reportResolved', report.reporterProfile, {
          actionTaken: isActionTakenReportResolution(resolution),
        });
      }
    })
    // Re-read so the moderator-facing notice carries the persisted
    // resolution; emitting the stale pre-write `report` would read as a
    // no-op transition and notify nobody (#146).
    .then(() =>
      findReport(report.id).then(
        (loaded) => loaded ?? { ...report, resolution },
      ),
    );
  // Moderator-facing notice for the resolution transition itself (#146). The
  // handler gates on `previousResolution` so re-resolving an already-resolved
  // report does not re-announce the close.
  return hub.emit('reportUpdated', updatedReport, previousResolution, actor);
};

export const reopenReport = async (
  report: ReportWithMeta,
  actor?: ProfileWithMeta,
) => {
  const previousResolution = report.resolution;
  await allpeepDb().then(({ db }) =>
    reportsMapping.update(db, report.id, { resolution: undefined }),
  );
  const updatedReport = (await findReport(report.id)) ?? {
    ...report,
    resolution: undefined,
  };
  // Moderator-facing notice for the reopen transition (#146). The handler
  // gates on `previousResolution` so reopening an open report emits nothing.
  return hub.emit('reportUpdated', updatedReport, previousResolution, actor);
};
