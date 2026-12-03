/** The day types a direction has timetabled headways for. */
const dayTypesOf = (direction) =>
  new Set(Object.values(direction?.expected ?? {}).flatMap(Object.keys));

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
  return after.flatMap((line) =>
    line.directions.flatMap((direction) => {
      const was = sameDirection(old.get(line.id), direction);
      const now = dayTypesOf(direction);
      const gone = [...dayTypesOf(was)].filter((day) => !now.has(day)).sort();
      if (!gone.length) return [];
      for (const { from, to } of direction.segments) {
        const key = `${from}>${to}`;
        for (const day of gone) {
          const hours = was.expected[key]?.[day];
          if (hours) (direction.expected[key] ??= {})[day] = hours;
        }
      }
      return [{ line: line.id, direction: direction.direction, days: gone }];
    })
  );
}

/** Segments that had hours for a day and don't now, for a human to look over. */
export function lostSegments(before, after) {
  const now = new Map(after.map((line) => [line.id, line]));
  return before.flatMap((line) =>
    line.directions.flatMap((direction) => {
      const expected = sameDirection(now.get(line.id), direction)?.expected ?? {};
      return Object.entries(direction.expected).flatMap(([key, hours]) => {
        const gone = Object.keys(hours)
          .filter((day) => !expected[key]?.[day])
          .sort();
        const [from, to] = key.split('>');
        return gone.length
          ? [{ line: line.id, direction: direction.direction, from, to, days: gone }]
          : [];
      });
    })
  );
}
