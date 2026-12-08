import {
  successResponseSchema,
  deleteAccountRequestSchema,
} from '@openpeepshq/common/types';
import { authNeeded, badRequest, forbidden, notFound } from '#lib/errors';
import { deleteCurrentAccountHandler } from '#lib/handlers/accounts/deleteCurrent';
import { endpoint } from '#lib/endpoint';

export const Input = deleteAccountRequestSchema;
export const Output = successResponseSchema;

export const Error = {
  400: badRequest(),
  401: authNeeded(),
  403: forbidden(),
  404: notFound(),
};

export const apiEndpoint = endpoint({ Input, Output, Error }).handle(
  deleteCurrentAccountHandler,
);
