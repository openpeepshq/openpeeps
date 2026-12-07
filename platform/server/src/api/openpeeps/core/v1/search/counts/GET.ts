import { ensureLocalProfile } from '#lib/auth';
import {
  searchResultCountsQuerySchema,
  searchResultCountsSchema,
} from '@openpeepshq/common';
import { searchResultCounts } from '@openpeepshq/core/search';
import { endpoint } from '#lib/endpoint';

export const Query = searchResultCountsQuerySchema;

export const Output = searchResultCountsSchema;

export const apiEndpoint = endpoint({ Output, Query }).handle(
  async (query, event) => {
    await ensureLocalProfile(event);

    return searchResultCounts(query.q, event.context.authData);
  },
);
