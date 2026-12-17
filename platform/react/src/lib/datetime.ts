/**
 * Shared admin date formatting, localized with the active UI language
 * (`i18n.language`) rather than the browser locale, so a timestamp renders in
 * the language the rest of the page is rendered in. Falls back to the raw
 * value when it does not parse as a date.
 */
export const formatDateTime = (iso: string, language?: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(language);
};

/**
 * Date-only companion to `formatDateTime` for columns that must not show a
 * time of day (e.g. a subscription period end).
 */
export const formatDate = (iso: string, language?: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString(language);
};
