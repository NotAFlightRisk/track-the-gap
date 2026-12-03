import { networkView } from '#lib/server/snapshot.js';

export const GET = async ({ setHeaders }) => {
  const view = await networkView();
  setHeaders({
    'cache-control': `public, max-age=0, s-maxage=${Math.round(view.meta.pollSeconds)}`
  });
  return Response.json(view);
};
