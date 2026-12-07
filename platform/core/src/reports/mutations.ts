import {
  PostWithMeta,
  ReportData,
  ReportResolution,
  ReportWithMeta,
} from '@openpeepshq/common/types';
import { ProfileWithMeta } from '@openpeepshq/common/types';
import { isActionTakenReportResolution } from '@openpeepshq/common/lib';
import { allpeepDb } from '../db';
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
  return throwIfUndefined(
    await reportsMapping
      .find(db, report.id)
      .then((loaded) => (loaded ? transformReport(loaded) : undefined)),
  );
};

export const resolveReport = async (
  report: ReportWithMeta,
  resolution: ReportResolution,
) =>
  allpeepDb()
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
    });

export const reopenReport = async (report: ReportWithMeta) =>
  allpeepDb().then(({ db }) =>
    reportsMapping.update(db, report.id, { resolution: undefined }),
  );
