import { POSTHOG_HOST, POSTHOG_TOKEN, SUBMISSION_FLAG, USER_ID_SALT } from './config.ts';
import { MAX_ATTEMPTS, request, sleep } from './http.ts';
import type { Work } from './collect.ts';

const WORKS_PER_EVENT = 100;

interface CaptureResponse {
  results: Record<string, { result: string; details?: string }>;
}

interface FlagsResponse {
  flags: Record<string, { enabled: boolean }>;
  errorsWhileComputingFlags: boolean;
}

type CaptureEvent = ReturnType<typeof buildEvents>[number] | ReturnType<typeof buildSubmittedEvent>;

export async function hashUserId(userId: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${USER_ID_SALT}:${userId}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Whether the user needs to submit, or undefined when PostHog has no answer. */
export async function needsSubmission(
  distinctId: string,
  signal: AbortSignal,
): Promise<boolean | undefined> {
  const response = await request(
    `${POSTHOG_HOST}/flags/?v=2`,
    () => ({
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: POSTHOG_TOKEN, distinct_id: distinctId }),
    }),
    signal,
  );
  if (!response.ok) {
    throw new Error(`PostHog flags ${response.status}: ${await response.text()}`);
  }
  const { flags, errorsWhileComputingFlags } = (await response.json()) as FlagsResponse;
  return errorsWhileComputingFlags ? undefined : flags[SUBMISSION_FLAG]?.enabled;
}

/** Records on the user's person profile that they submitted, which the flag's conditions read. */
export function buildSubmittedEvent(distinctId: string) {
  const timestamp = new Date().toISOString();
  return {
    event: '$set',
    uuid: crypto.randomUUID(),
    distinct_id: distinctId,
    timestamp,
    properties: { $geoip_disable: true, $set: { last_submitted_at: timestamp } },
  };
}

export function buildEvents(distinctId: string, works: Array<Work>, adultIncluded: boolean) {
  const runId = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const chunks: Array<Array<Work>> = [];
  for (let i = 0; i < works.length; i += WORKS_PER_EVENT) {
    chunks.push(works.slice(i, i + WORKS_PER_EVENT));
  }
  return chunks.map((chunk, index) => ({
    event: 'crack_original_thumbnails',
    uuid: crypto.randomUUID(),
    distinct_id: distinctId,
    timestamp,
    properties: {
      $geoip_disable: true,
      run_id: runId,
      chunk_index: index,
      chunk_count: chunks.length,
      work_count: works.length,
      adult_included: adultIncluded,
      works: chunk,
    },
  }));
}

export async function sendEvents(events: Array<CaptureEvent>, signal: AbortSignal): Promise<void> {
  let pending = events;
  for (let round = 1; pending.length; round++) {
    const requestId = crypto.randomUUID();
    const body = JSON.stringify({ created_at: new Date().toISOString(), batch: pending });
    const response = await request(
      `${POSTHOG_HOST}/i/v1/analytics/events`,
      (attempt) => ({
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: {
          Authorization: `Bearer ${POSTHOG_TOKEN}`,
          'Content-Type': 'application/json',
          'PostHog-Sdk-Info': `crack-original-thumbnails/${GM_info.script.version}`,
          'PostHog-Request-Id': requestId,
          'PostHog-Attempt': String(attempt),
          'PostHog-Request-Timestamp': new Date().toISOString(),
        },
        body,
      }),
      signal,
    );
    if (!response.ok) {
      throw new Error(`PostHog ${response.status}: ${await response.text()}`);
    }
    const { results } = (await response.json()) as CaptureResponse;
    const dropped = pending.find((event) => results[event.uuid]?.result === 'drop');
    if (dropped) {
      throw new Error(`PostHog dropped: ${results[dropped.uuid]?.details}`);
    }
    pending = pending.filter((event) => results[event.uuid]?.result === 'retry');
    if (pending.length && round === MAX_ATTEMPTS) {
      throw new Error('PostHog did not store all events');
    }
    if (pending.length) {
      await sleep(1000 * 2 ** round);
    }
  }
}
