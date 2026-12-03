import { lineView } from '#lib/server/snapshot.js';

export const load = async ({ params }) => lineView(params.line);
