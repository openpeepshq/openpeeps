import { DEFAULT_ZOD_MESSAGES, isZodMessageCode } from '@openpeepshq/common';
import type { TFunction } from 'i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import type { FieldValues, Resolver } from 'react-hook-form';

/**
 * Localize a single validation message.
 *
 * Language-neutral validation codes (see
 * `platform/common/src/i18n/zodMessageCodes.ts`) are translated through `t`,
 * falling back to the English copy when the key is missing — the same fallback
 * semantics as `apiErrorMessage`. Any other message (a screen-composed `t()`
 * string, a zod default, server text) passes through unchanged, so screens that
 * already localize keep working.
 */
export const localizeValidationMessage = (
  message: string,
  t: TFunction,
): string => {
  if (!isZodMessageCode(message)) return message;
  return t(message, { defaultValue: DEFAULT_ZOD_MESSAGES[message] });
};

type FieldErrorLike = {
  message: string;
  type?: string;
  types?: Record<string, unknown>;
};
const isFieldError = (value: unknown): value is FieldErrorLike =>
  !!value &&
  typeof value === 'object' &&
  'message' in (value as Record<string, unknown>);

const localizeErrorTree = (
  tree: Record<string, unknown>,
  t: TFunction,
): Record<string, unknown> => {
  const next: Record<string, unknown> = {};
  for (const [key, node] of Object.entries(tree)) {
    if (isFieldError(node)) {
      next[key] = {
        ...node,
        message: localizeValidationMessage(node.message, t),
      };
    } else if (node && typeof node === 'object') {
      next[key] = localizeErrorTree(node as Record<string, unknown>, t);
    }
  }
  return next;
};

/**
 * A `zodResolver` that translates the language-neutral validation codes in the
 * resulting field errors. It reuses `zodResolver` for parsing and normalization,
 * so the only added behavior is the message mapping — the code-to-text step
 * happens at the issue-to-message boundary, leaving `FormMessage` (which renders
 * `error.message`) untouched. `TFieldValues` is inferred from the schema's
 * output so `useForm<T>` gets a `Resolver<T>` matching the form's value type.
 */
export const localizingZodResolver = <TFieldValues extends FieldValues>(
  schema: { parse: (input: unknown) => TFieldValues },
  t: TFunction,
): Resolver<TFieldValues> => {
  const base = zodResolver(schema as never);
  const resolve = (values: unknown, context: unknown, options: unknown) =>
    Promise.resolve(base(values as never, context as never, options as never));
  return async (values, context, options) => {
    const result = await resolve(values, context, options);
    return {
      values: result.values as TFieldValues,
      errors: localizeErrorTree(
        result.errors as unknown as Record<string, unknown>,
        t,
      ) as never,
    };
  };
};
