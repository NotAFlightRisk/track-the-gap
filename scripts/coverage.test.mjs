import { describe, expect, it } from 'vitest';
import { keepLostDays, lostRoutes, lostSegments } from './coverage.mjs';

const hours = (days, headway = 120) => Object.fromEntries(days.map((day) => [day, [headway]]));

const direction = (name, expected) => ({
  direction: name,
  segments: Object.keys(expected).map((key) => {
    const [from, to] = key.split('>');
    return { from, to };
  }),
  expected
});

const line = (id, ...directions) => ({ id, directions });

const allWeek = ['mon-thu', 'fri', 'sat', 'sun'];

describe('lostRoutes', () => {
  it('names a line that has gone altogether', () => {
    const before = [line('central', direction('inbound', { 'A>B': hours(allWeek) }))];
    expect(lostRoutes(before, [])).toEqual(['central went missing']);
  });

  it('names a direction that has gone', () => {
    const inbound = direction('inbound', { 'A>B': hours(allWeek) });
    const outbound = direction('outbound', { 'B>A': hours(allWeek) });
    expect(lostRoutes([line('central', inbound, outbound)], [line('central', inbound)])).toEqual([
      'central lost outbound'
    ]);
  });

  it('has nothing to say about a line it has not seen before', () => {
    expect(lostRoutes([], [line('elizabeth', direction('inbound', {}))])).toEqual([]);
  });
});

describe('keepLostDays', () => {
  it('copies a lost day back in for the segments that are still there', () => {
    const before = [
      line('central', direction('inbound', { 'A>B': hours(allWeek), 'B>C': hours(allWeek) }))
    ];
    const after = [
      line('central', direction('inbound', { 'A>B': hours(['fri', 'sat', 'sun'], 90) }))
    ];

    expect(keepLostDays(before, after)).toEqual([
      { line: 'central', direction: 'inbound', days: ['mon-thu'] }
    ]);
    expect(after[0].directions[0].expected).toEqual({
      'A>B': { 'mon-thu': [120], fri: [90], sat: [90], sun: [90] }
    });
  });

  it('keeps a day one direction lost while the other still has it', () => {
    const outbound = direction('outbound', { 'B>A': hours(allWeek) });
    const before = [line('circle', direction('inbound', { 'A>B': hours(allWeek) }), outbound)];
    const after = [
      line('circle', direction('inbound', { 'A>B': hours(['mon-thu', 'fri']) }), outbound)
    ];

    expect(keepLostDays(before, after)).toEqual([
      { line: 'circle', direction: 'inbound', days: ['sat', 'sun'] }
    ]);
    expect(after[0].directions[0].expected['A>B'].sun).toEqual([120]);
  });

  it('leaves a line that gained a day alone', () => {
    const before = [line('piccadilly', direction('inbound', { 'A>B': hours(['fri', 'sat']) }))];
    const after = [line('piccadilly', direction('inbound', { 'A>B': hours(allWeek, 90) }))];

    expect(keepLostDays(before, after)).toEqual([]);
    expect(after[0].directions[0].expected['A>B'].fri).toEqual([90]);
  });

  it('leaves a line that never ran at weekends alone', () => {
    const weekdays = () => [
      line('waterloo-city', direction('inbound', { 'A>B': hours(['mon-thu', 'fri']) }))
    ];
    expect(keepLostDays(weekdays(), weekdays())).toEqual([]);
  });
});

describe('lostSegments', () => {
  it('lists a segment that lost its hours while the line kept the day', () => {
    const before = [
      line('metropolitan', direction('outbound', { 'W>C': hours(allWeek), 'C>M': hours(allWeek) }))
    ];
    const after = [line('metropolitan', direction('outbound', { 'C>M': hours(allWeek) }))];
    after[0].directions[0].segments.unshift({ from: 'W', to: 'C' });

    expect(lostSegments(before, after)).toEqual([
      {
        line: 'metropolitan',
        direction: 'outbound',
        from: 'W',
        to: 'C',
        days: ['fri', 'mon-thu', 'sat', 'sun']
      }
    ]);
  });

  it('lists a segment that dropped out of the route', () => {
    const before = [
      line('central', direction('inbound', { 'A>B': hours(allWeek), 'B>C': hours(allWeek) }))
    ];
    const after = [line('central', direction('inbound', { 'A>B': hours(allWeek) }))];

    expect(lostSegments(before, after)).toEqual([
      {
        line: 'central',
        direction: 'inbound',
        from: 'B',
        to: 'C',
        days: ['fri', 'mon-thu', 'sat', 'sun']
      }
    ]);
  });

  it('lists a segment that lost only its weekend', () => {
    const before = [line('metropolitan', direction('outbound', { 'H>P': hours(allWeek) }))];
    const after = [
      line('metropolitan', direction('outbound', { 'H>P': hours(['mon-thu', 'fri']) }))
    ];

    expect(lostSegments(before, after)).toEqual([
      { line: 'metropolitan', direction: 'outbound', from: 'H', to: 'P', days: ['sat', 'sun'] }
    ]);
  });

  it('has nothing to say once the lost days are kept', () => {
    const before = [line('central', direction('inbound', { 'A>B': hours(allWeek) }))];
    const after = [line('central', direction('inbound', { 'A>B': hours(['fri', 'sat', 'sun']) }))];

    keepLostDays(before, after);
    expect(lostSegments(before, after)).toEqual([]);
  });
});
