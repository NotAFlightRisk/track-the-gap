import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const READ_AT = new Date('2026-08-29T01:00:00Z');
const LATER = new Date('2026-08-29T01:05:00Z');

const prediction = {
  vehicleId: '101',
  naptanId: '940GZZLUKSX',
  lineId: 'victoria',
  platformName: 'Northbound - Platform 1',
  direction: 'inbound',
  towards: 'Walthamstow Central',
  expectedArrival: '2026-08-29T01:02:00Z',
  timeToStation: 120,
  currentLocation: 'At Euston'
};

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
const arrivals = (url: URL | string) => String(url).includes('/Arrivals');

const answering = (url: URL) => Promise.resolve(ok(arrivals(url) ? [prediction] : []));
const arrivalsDown = (url: URL) =>
  arrivals(url) ? Promise.reject(new Error('TfL 503 on /Arrivals')) : Promise.resolve(ok([]));

const fetching = async (responder: (url: URL) => Promise<unknown>) => {
  const mock = vi.fn(responder);
  vi.stubGlobal('fetch', mock);
  return mock;
};

const tflDown = () => Promise.reject(new Error('TfL is having a moment'));

const colo = () => {
  const stored = new Map<string, string>();
  vi.stubGlobal('caches', {
    default: {
      match: async (key: string) => stored.has(key) && new Response(stored.get(key)),
      put: async (key: string, res: Response) => void stored.set(key, await res.text())
    }
  });
};

describe('live', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(READ_AT);
    vi.resetModules();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.doUnmock('$app/env/private');
  });

  it('keeps the reading time of predictions it had to reuse', async () => {
    await fetching(answering);
    const { live } = await import('./tfl');
    const fresh = await live();
    expect(fresh.stale).toBe(false);

    vi.setSystemTime(LATER);
    await fetching(arrivalsDown);
    const reused = await live();

    expect(reused.predictions).toEqual(fresh.predictions);
    expect(reused.stale).toBe(true);
    expect(reused.fetchedAt).toBe(fresh.fetchedAt);
  });

  it('stamps predictions that did arrive with the time they arrived', async () => {
    await fetching(answering);
    const { live } = await import('./tfl');
    const fresh = await live();

    vi.setSystemTime(LATER);
    await fetching(answering);
    const again = await live();

    expect(again.stale).toBe(false);
    expect(again.fetchedAt).toBe(LATER.getTime());
    expect(again.fetchedAt).toBeGreaterThan(fresh.fetchedAt);
  });

  it('treats an answer that is not a list of arrivals as no answer at all', async () => {
    await fetching(answering);
    const { live } = await import('./tfl');
    const fresh = await live();

    vi.setSystemTime(LATER);
    await fetching((url) => Promise.resolve(ok(arrivals(url) ? { message: 'nope' } : [])));
    const malformed = await live();

    expect(malformed.predictions).toEqual(fresh.predictions);
    expect(malformed.fetchedAt).toBe(fresh.fetchedAt);
    expect(malformed.stale).toBe(true);
    expect(malformed.error).toContain('arrivals');
  });

  it('keeps the last line status rather than blanking it on a malformed answer', async () => {
    const running = [
      {
        id: 'victoria',
        lineStatuses: [{ statusSeverity: 10, statusSeverityDescription: 'Good Service' }]
      }
    ];
    await fetching((url) => Promise.resolve(ok(arrivals(url) ? [prediction] : running)));
    const { live } = await import('./tfl');
    const fresh = await live();
    expect(fresh.statuses).toHaveLength(1);

    vi.setSystemTime(LATER);
    await fetching((url) => Promise.resolve(ok(arrivals(url) ? [prediction] : { fault: 'nope' })));
    const malformed = await live();

    expect(malformed.statuses).toEqual(fresh.statuses);
    expect(malformed.stale).toBe(false);
    expect(malformed.error).toContain('line status');
  });

  it('shows the worst of a line status rather than the lowest code', async () => {
    const mixed = [
      {
        id: 'victoria',
        lineStatuses: [
          { statusSeverity: 10, statusSeverityDescription: 'Good Service' },
          { statusSeverity: 11, statusSeverityDescription: 'Part Closed' }
        ]
      },
      {
        id: 'district',
        lineStatuses: [
          { statusSeverity: 16, statusSeverityDescription: 'Not Running' },
          { statusSeverity: 6, statusSeverityDescription: 'Severe Delays' }
        ]
      },
      { id: 'circle', lineStatuses: [] }
    ];
    await fetching((url) => Promise.resolve(ok(arrivals(url) ? [prediction] : mixed)));
    const { live } = await import('./tfl');
    const { statuses } = await live();

    expect(statuses.map(({ description }) => description)).toEqual([
      'Part Closed',
      'Not Running',
      'Unknown'
    ]);
    expect(statuses[2].severity).toBeNull();
  });

  it('keeps fresh arrivals fresh when only line status fails', async () => {
    await fetching(answering);
    const { live } = await import('./tfl');
    await live();

    vi.setSystemTime(LATER);
    await fetching((url) =>
      arrivals(url) ? Promise.resolve(ok([prediction])) : Promise.reject(new Error('TfL 500'))
    );
    const half = await live();

    expect(half.stale).toBe(false);
    expect(half.error).toContain('line status');
    expect(half.fetchedAt).toBe(LATER.getTime());
  });

  it('never waits on a refresh another request walked away from', async () => {
    await fetching(answering);
    const { live } = await import('./tfl');
    const fresh = await live();

    vi.setSystemTime(LATER);
    const stuck = await fetching(() => new Promise(() => {}));
    void live();
    expect(await live()).toBe(fresh);
    expect(stuck).toHaveBeenCalledTimes(2);

    vi.setSystemTime(LATER.getTime() + 6_000);
    await fetching(answering);
    expect((await live()).fetchedAt).toBe(Date.now());
  });

  it('falls back to the last reading another isolate shelved when TfL is down', async () => {
    colo();
    await fetching(answering);
    const fresh = await (await import('./tfl')).live();

    vi.resetModules();
    vi.setSystemTime(LATER);
    await fetching(tflDown);
    const cold = await (await import('./tfl')).live();

    expect(cold.predictions).toEqual(fresh.predictions);
    expect(cold.fetchedAt).toBe(fresh.fetchedAt);
    expect(cold.stale).toBe(true);
  });

  it('shelves a reading that only lost line status', async () => {
    colo();
    await fetching((url) =>
      arrivals(url) ? Promise.resolve(ok([prediction])) : Promise.reject(new Error('TfL 500'))
    );
    const half = await (await import('./tfl')).live();

    vi.resetModules();
    vi.setSystemTime(LATER);
    await fetching(tflDown);
    const cold = await (await import('./tfl')).live();

    expect(cold.predictions).toEqual(half.predictions);
    expect(cold.fetchedAt).toBe(half.fetchedAt);
  });

  it('keeps only the fields it reads from each prediction', async () => {
    await fetching((url) =>
      Promise.resolve(ok(arrivals(url) ? [{ ...prediction, bearing: '', modeName: 'tube' }] : []))
    );
    const { live } = await import('./tfl');

    expect((await live()).predictions).toEqual([prediction]);
  });

  it.each([
    ['15s', 15],
    ['', 15],
    ['2', 5],
    ['30', 30]
  ])('polls every %j as %i seconds', async (raw, seconds) => {
    vi.doMock('$app/env/private', () => ({ TFL_POLL_SECONDS: raw }));
    const { pollSeconds } = await import('./tfl');

    expect(pollSeconds).toBe(seconds);
  });

  it('still throws on a cold isolate with nothing shelved', async () => {
    colo();
    await fetching(tflDown);
    const { live } = await import('./tfl');

    await expect(live()).rejects.toThrow('TfL is having a moment');
  });
});
