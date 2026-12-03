import raw from '#lib/data/network.json';
import { packRows } from '#lib/network/rows.js';
import type { LineModel, NetworkModel } from '#lib/network/types.js';

export const network = raw as unknown as NetworkModel;

// Gives every stop its row on the map, from its line's service patterns
for (const line of network.lines) {
  for (const direction of line.directions) {
    const rows = packRows(direction.patterns, direction.layout);
    for (const [stop, place] of Object.entries(direction.layout)) place.row = rows.get(stop) ?? 0;
  }
}

const LINES = new Map(network.lines.map((line) => [line.id, line]));

export const lineModel = (id: string): LineModel | undefined => LINES.get(id);
export const stationName = (id: string): string => network.stations[id]?.name ?? id;

/** Directed segments used by more than one line - the shared-track corridors. */
export const corridors = (() => {
  const owners = new Map<string, Set<string>>();
  for (const line of network.lines) {
    for (const direction of line.directions) {
      for (const segment of direction.segments) {
        const key = `${segment.from}>${segment.to}`;
        owners.set(key, (owners.get(key) ?? new Set()).add(line.id));
      }
    }
  }
  return new Map([...owners].filter(([, lines]) => lines.size > 1));
})();
