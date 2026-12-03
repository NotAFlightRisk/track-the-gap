import { lineView } from '#lib/server/snapshot.js';

export const GET = async ({ params, setHeaders }) => {
  const payload = await lineView(params.line);
  setHeaders({
    'cache-control': `public, max-age=0, s-maxage=${Math.round(payload.meta.pollSeconds)}`
  });
  return Response.json(payload);
};
