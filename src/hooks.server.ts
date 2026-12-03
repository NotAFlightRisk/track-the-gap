import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { report } from '#lib/server/report.js';

// Our TfL key rides along in the query string of every call we make to them
const scrub = (text: string) => text.replace(/(app_key=)[^&#"\\\s]*/g, '$1…');

export const handle: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  response.headers.set('x-content-type-options', 'nosniff');
  response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  return response;
};

export const handleError: HandleServerError = async ({ kind, error, event }) => {
  if (import.meta.env.PUBLIC_SENTRY_DSN && kind === 'unknown') await report(error, event, scrub);
};
