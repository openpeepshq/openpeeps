import { endpoint, z } from '#lib/endpoint';
import { successResponseSchema } from '@openpeepshq/common/types';
import { forbidden, notFound } from '#lib/errors';
import { ensureRoleCapabilities } from '#lib/auth';
import { auditAction } from '#lib/audit';
import { findReport } from '@openpeepshq/core/reports';

export const Output = successResponseSchema;

export const Param = z.object({
  reportId: z.string(),
});

export const Input = z.object({
  /** `post` or `profile` — which content of the report was revealed. */
  contentType: z.enum(['post', 'profile']),
  contentId: z.string().optional(),
});

export const Error = {
  403: forbidden(),
  404: notFound(),
};

export const apiEndpoint = endpoint({ Output, Param, Input, Error }).handle(
  async (input, event) => {
    // Any role that can read the moderation queue (admin, moderator, the
    // reporter of a report) can reveal — reveal is deliberately not
    // restricted beyond read access (issue #441).
    await ensureRoleCapabilities(event, ['core-reports-read']);

    const report = await findReport(input.reportId);
    if (!report) {
      throw notFound();
    }

    if (event.context.currentProfile) {
      void auditAction(event, event.context.currentProfile, {
        action: 'report.content.reveal',
        targetType: 'report',
        targetId: input.reportId,
        targetLabel: report.reportedProfile?.handle,
        metadata: {
          contentType: input.contentType,
          contentId: input.contentId ?? null,
        },
      });
    }

    return { success: true };
  },
);
