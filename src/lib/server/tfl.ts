import { TFL_POLL_SECONDS, TFL_APP_KEY } from '$app/env/private';
import { waitUntil } from 'cloudflare:workers';
import { LINE_IDS } from '#lib/config/lines.js';
import { worstFirst } from '#lib/config/severity.js';

const BASE = 'https://api.tfl.gov.uk';
const TTL = Math.max(5, Number(TFL_POLL_SECONDS) || 15) * 1000;
const TIMEOUT = 6_000;
// isolates barely outlive a visit, so the colo cache holds a reading for the next one
const SHELF = 'https://track-the-gap.internal/live';
const SHELF_SECONDS = 600;

export interface Prediction {
  vehicleId: string;
  naptanId: string;
  lineId: string;
  platformName: string;
  direction?: string;
  destinationNaptanId?: string;
  destinationName?: string;
  towards: string;
  expectedArrival: string;
  timeToStation: number;
  currentLocation: string;
}

export interface LineStatus {
  id: string;
  severity: number | null;
  description: string;
  reason: string | null;
}

export interface LiveData {
  fetchedAt: number;
  predictions: Prediction[];
  statuses: LineStatus[];
  stale: boolean;
  error: string | null;
}

async function get<T>(path: string): Promise<T> {
  const url = new URL(BASE + path);
  if (TFL_APP_KEY) url.searchParams.set('app_key', TFL_APP_KEY);
  const res = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT)
  });
  if (!res.ok) throw new Error(`TfL ${res.status} on ${path}`);
  return res.json() as Promise<T>;
}

interface RawStatus {
  id: string;
  lineStatuses?: {
    statusSeverity: number;
    statusSeverityDescription: string;
    reason?: string;
  }[];
}

const readStatuses = (raw: unknown): LineStatus[] =>
  (Array.isArray(raw) ? (raw as RawStatus[]) : []).map((line) => {
    const worst = [...(line.lineStatuses ?? [])].sort((a, b) =>
      worstFirst(a.statusSeverity, b.statusSeverity)
    )[0];
    return {
      id: line.id,
      severity: worst?.statusSeverity ?? null,
      description: worst?.statusSeverityDescription ?? 'Unknown',
      reason: worst?.reason?.trim() || null
    };
  });

// TfL sends 21 fields a prediction and nearly three times the bytes we need
const trim = (p: Prediction): Prediction => ({
  vehicleId: p.vehicleId,
  naptanId: p.naptanId,
  lineId: p.lineId,
  platformName: p.platformName,
  direction: p.direction,
  destinationNaptanId: p.destinationNaptanId,
  destinationName: p.destinationName,
  towards: p.towards,
  expectedArrival: p.expectedArrival,
  timeToStation: p.timeToStation,
  currentLocation: p.currentLocation
});

/** The two feeds settle independently: losing line status must not throw away fresh predictions. */
async function fetchLive(previous: LiveData | null): Promise<LiveData> {
  const [arrivals, status] = await Promise.allSettled([
    get<unknown>(`/Line/${LINE_IDS.join(',')}/Arrivals`),
    get<unknown>('/Line/Mode/tube/Status')
  ]);

  const arrived = arrivals.status === 'fulfilled' && Array.isArray(arrivals.value);
  // Predictions carry the time they were read, so a reused set never looks freshly fetched.
  const read = arrived
    ? { at: Date.now(), predictions: (arrivals.value as Prediction[]).map(trim) }
    : previous && { at: previous.fetchedAt, predictions: previous.predictions };
  if (!read) throw arrivals.status === 'rejected' ? arrivals.reason : new Error('No arrivals');

  const told = status.status === 'fulfilled' && Array.isArray(status.value);
  const statuses = told ? readStatuses(status.value) : (previous?.statuses ?? []);
  const failed = [!arrived && 'arrivals', !told && 'line status'].filter(Boolean);

  return {
    fetchedAt: read.at,
    predictions: read.predictions,
    statuses,
    stale: !arrived,
    error: failed.length ? `TfL ${failed.join(' and ')} unavailable` : null
  };
}

const shelf = () => (globalThis as { caches?: { default?: Cache } }).caches?.default;

// the shelf is a nice-to-have, so a cache hiccup never costs a live reading
async function fromShelf(): Promise<LiveData | null> {
  const hit = await shelf()
    ?.match(SHELF)
    .catch(() => undefined);
  return hit ? hit.json().catch(() => null) : null;
}

const toShelf = async (data: LiveData) =>
  shelf()
    ?.put(
      SHELF,
      new Response(JSON.stringify(data), {
        headers: { 'cache-control': `max-age=${SHELF_SECONDS}` }
      })
    )
    .catch(() => undefined);

let current: LiveData | null = null;
let nextAttempt = 0;

/** One shared snapshot per TTL, so traffic never multiplies calls to TfL. */
export async function live(): Promise<LiveData> {
  current ??= await fromShelf();
  const now = Date.now();
  if (current && (now - current.fetchedAt < TTL || now < nextAttempt)) return current;
  // a fetch dies with the request that made it, so nobody else gets to await it
  nextAttempt = now + TIMEOUT;
  return fetchLive(current)
    .then((data) => {
      nextAttempt = data.stale ? Date.now() + TTL * 4 : 0;
      if (!data.stale) waitUntil(toShelf(data));
      return (current = data);
    })
    .catch((err: Error) => {
      nextAttempt = Date.now() + TTL * 4;
      if (!current) throw err;
      current = { ...current, stale: true, error: err.message };
      return current;
    });
}

export const pollSeconds = TTL / 1000;
