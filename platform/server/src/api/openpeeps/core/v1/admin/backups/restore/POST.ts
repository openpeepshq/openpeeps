import { endpoint, z } from '#lib/endpoint';
import type { RequestEvent } from '@riddl/core';
import { forbidden, badRequest } from '#lib/errors';
import { ensureRoleCapabilities } from '#lib/auth';
import { ZOD_MESSAGE_CODES } from '@openpeepshq/common';
import { restoreBackups } from '@openpeepshq/core/backups';
import { successResponseSchema } from '@openpeepshq/common/types';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { uuidv7 } from 'uuidv7';

export const Input = z.object({});

export const Output = successResponseSchema;
export const Error = {
  403: forbidden(),
  400: badRequest(),
};

export const apiEndpoint = endpoint({ Input, Error, Output }).handle(
  async (input, event: RequestEvent) => {
    await ensureRoleCapabilities(event, ['core-backups-restore']);

    if (!event.request.body) {
      throw badRequest(ZOD_MESSAGE_CODES.fileRequired, {
        errorKey: ZOD_MESSAGE_CODES.fileRequired,
      });
    }

    const restoreFileName = 'allpeep-restore-' + uuidv7();
    const destPath = join(tmpdir(), restoreFileName);

    const writeStream = createWriteStream(destPath);
    await pipeline(event.request.body as ReadableStream, writeStream);

    await restoreBackups(restoreFileName);

    setTimeout(() => {
      console.log('Restarting server after successful restore...');
      process.exit(0);
    }, 5000);

    return Output.parse({ success: true });
  },
);
