import { networkView } from '#lib/server/snapshot.js';

export const load = async () => ({ view: await networkView() });
