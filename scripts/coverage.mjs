/** The day types a line has timetabled headways for, across both of its directions. */
const dayTypesOf = (line) =>
  new Set(line.directions.flatMap((d) => Object.values(d.expected).flatMap(Object.keys)));

const sameDirection = (line, direction) =>
  line?.directions.find((d) => d.direction === direction.direction);

/** Lines or directions TfL has stopped sending a route for, which nothing can stand in for. */
export function lostRoutes(before, after) {
  const now = new Map(after.map((line) => [line.id, line]));
  return before.flatMap((line) => {
    if (!now.has(line.id)) return [`${line.id} went missing`];
    return line.directions
      .filter((direction) => !sameDirection(now.get(line.id), direction))
      .map((direction) => `${line.id} lost ${direction.direction}`);
  });
}

/** Copies a day type TfL left out back in from the old model, and says which. */
export function keepLostDays(before, after) {
  const old = new Map(before.map((line) => [line.id, line]));
  return after.flatMap((line) => {
    const was = old.get(line.id);
    const now = dayTypesOf(line);
    const gone = [...(was ? dayTypesOf(was) : [])].filter((day) => !now.has(day)).sort();
    if (!gone.length) return [];
    for (const direction of line.directions) {
      const hours = sameDirection(was, direction)?.expected ?? {};
      for (const { from, to } of direction.segments) {
        const key = `${from}>${to}`;
        for (const day of gone) {
          if (hours[key]?.[day]) (direction.expected[key] ??= {})[day] = hours[key][day];
        }
      }
    }
    return [{ line: line.id, days: gone }];
  });
}

/** Segments that had hours for a day and don't now, for a human to look over. */
export function lostSegments(before, after) {
  const old = new Map(before.map((line) => [line.id, line]));
  return after.flatMap((line) =>
    line.directions.flatMap((direction) => {
      const hours = sameDirection(old.get(line.id), direction)?.expected ?? {};
      return direction.segments.flatMap(({ from, to }) => {
        const key = `${from}>${to}`;
        const gone = Object.keys(hours[key] ?? {})
          .filter((day) => !direction.expected[key]?.[day])
          .sort();
        return gone.length
          ? [{ line: line.id, direction: direction.direction, from, to, days: gone }]
          : [];
      });
    })
  );
}
