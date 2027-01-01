import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { collectAndSend } from '../src/collect.ts';
import type { Work } from '../src/collect.ts';
import { POSTHOG_HOST, SUBMISSION_FLAG } from '../src/config.ts';

const MD5 = '0123456789abcdef0123456789abcdef';
const IMAGE = 'https://cdn.test/a_origin.webp';

const token = (secondsLeft: number) =>
  `h.${btoa(JSON.stringify({ exp: Date.now() / 1000 + secondsLeft }))}.s`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const story = (id: string) => ({
  _id: id,
  name: id,
  isAdult: false,
  updatedAt: '2027-01-01T00:00:00.000Z',
  portraitImage: { origin: IMAGE },
});

interface SentEvent {
  event: string;
  uuid: string;
  distinct_id: string;
  properties: { adult_included: boolean; works: Array<Work>; $set?: object };
}

let batches: Array<Array<SentEvent>>;
let routes: {
  profile: () => Response;
  list: (query: URLSearchParams) => Response;
  detail: (id: string) => Response;
  capture: (batch: Array<SentEvent>) => Response;
  flags: (distinctId: string) => Response;
};

const capture = (result: (index: number) => string) => (batch: Array<SentEvent>) =>
  json({ results: Object.fromEntries(batch.map((e, i) => [e.uuid, { result: result(i) }])) });

const flag = (enabled: boolean) =>
  json({ flags: { [SUBMISSION_FLAG]: { enabled } }, errorsWhileComputingFlags: false });

const run = () => collectAndSend(new AbortController().signal, () => {});

beforeEach(() => {
  // Waits between requests and retries end at once.
  vi.stubGlobal('setTimeout', (callback: () => void) => queueMicrotask(callback));
  batches = [];
  routes = {
    profile: () => json({ data: { wrtnUid: 'user-a', isSafetyFilterEnabled: true } }),
    list: () => json({ data: { stories: [story('one')] } }),
    detail: (id) => json({ data: story(id) }),
    capture: capture(() => 'ok'),
    flags: () => flag(true),
  };
  vi.stubGlobal('document', { cookie: `access_token=${token(3600)}` });
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('GM_info', { script: { version: '0.0.0' } });
  vi.stubGlobal('GM_xmlhttpRequest', (details: Tampermonkey.Request) =>
    details.onload?.call(
      undefined as never,
      {
        status: 200,
        responseHeaders: `content-type: image/webp\r\nETag: "${MD5}"\r\n`,
      } as Tampermonkey.Response<object>,
    ),
  );
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.origin === POSTHOG_HOST && url.pathname === '/flags/') {
      const { distinct_id } = JSON.parse(init.body as string) as { distinct_id: string };
      return routes.flags(distinct_id);
    }
    if (url.origin === POSTHOG_HOST) {
      const { batch } = JSON.parse(init.body as string) as { batch: Array<SentEvent> };
      batches.push(batch);
      return routes.capture(batch);
    }
    const path = url.pathname.replace('/crack-api', '');
    if (path === '/profiles') {
      return routes.profile();
    }
    if (path === '/stories') {
      return routes.list(url.searchParams);
    }
    return routes.detail(path.replace('/stories/', ''));
  });
});

afterEach(() => vi.unstubAllGlobals());

test('sends each work with its checksums and a hashed user ID', async () => {
  routes.list = (query) =>
    query.get('cursor')
      ? json({ data: { stories: [story('two')] } })
      : json({ data: { stories: [story('one')], nextCursor: 'next' } });

  const { userId, sent } = await run();
  expect(sent).toBe(2);
  expect(userId).toMatch(/^[0-9a-f]{64}$/);
  const event = batches[0]![0]!;
  expect(event.distinct_id).toBe(userId);
  expect(JSON.stringify(batches)).not.toContain('user-a');
  expect(event.properties.works).toMatchObject([
    {
      id: 'one',
      portrait_image: { origin: IMAGE },
      portrait_image_md5: { origin: MD5, gif: null },
    },
    { id: 'two', profile_image: null, profile_image_md5: { origin: null, gif: null } },
  ]);
});

test('looks the user up by hashed ID and sends nothing when they need not submit', async () => {
  const lookedUp: Array<string> = [];
  routes.flags = (distinctId) => {
    lookedUp.push(distinctId);
    return flag(false);
  };

  const { userId, sent } = await run();
  expect(userId).toMatch(/^[0-9a-f]{64}$/);
  expect(lookedUp).toEqual([userId]);
  expect(sent).toBe(0);
  expect(batches).toEqual([]);
});

test('still sends when PostHog has no answer', async () => {
  routes.flags = () => json({ flags: {}, errorsWhileComputingFlags: false });

  expect((await run()).sent).toBe(1);
});

test('marks the user as submitted only after every work is stored', async () => {
  const { userId } = await run();
  expect(batches.map((batch) => batch.map((e) => e.event))).toEqual([
    ['crack_original_thumbnails'],
    ['$set'],
  ]);
  expect(batches[1]![0]).toMatchObject({
    distinct_id: userId,
    properties: { $set: { last_submitted_at: expect.any(String) as string } },
  });

  batches = [];
  routes.capture = capture(() => 'drop');
  await expect(run()).rejects.toThrow('dropped');
  expect(batches.flat().map((e) => e.event)).toEqual(['crack_original_thumbnails']);
});

test('reports a video as shown only when it has renditions', async () => {
  const video = { durationMs: 1, thumbnailUrl: 'p', renditions: [{ name: '720p', url: 'v' }] };
  const details: Record<string, () => Response> = {
    plays: () => json({ data: { ...story('plays'), thumbnailVideo: video } }),
    empty: () =>
      json({ data: { ...story('empty'), thumbnailVideo: { ...video, renditions: [] } } }),
    none: () => json({ data: story('none') }),
    removed: () => json({}, 404),
  };
  routes.list = () => json({ data: { stories: Object.keys(details).map(story) } });
  routes.detail = (id) => details[id]!();

  await run();
  expect(batches[0]![0]!.properties.works).toMatchObject([
    { id: 'plays', video_shown: true, thumbnail_video: video },
    { id: 'empty', video_shown: false, thumbnail_video: { renditions: [] } },
    { id: 'none', video_shown: false, thumbnail_video: null },
    { id: 'removed', video_shown: null, thumbnail_video: null },
  ]);
});

test('sends nothing when the login expires during the run', async () => {
  routes.detail = (id) => {
    document.cookie = `access_token=${token(-1)}`;
    return json({ data: story(id) });
  };

  await expect(run()).rejects.toThrow('로그인이 만료됐어요');
  expect(batches).toEqual([]);
});

test('sends nothing when the account changes during the run', async () => {
  const users = ['user-a', 'user-b'];
  routes.profile = () => json({ data: { wrtnUid: users.shift() } });

  await expect(run()).rejects.toThrow('계정이 바뀌어');
  expect(batches).toEqual([]);
});

test('still sends the rest when Crack refuses the adult list', async () => {
  routes.profile = () => json({ data: { wrtnUid: 'user-a', isSafetyFilterEnabled: false } });
  const list = routes.list;
  routes.list = (query) => (query.has('isAdultOnly') ? json({}, 403) : list(query));

  expect((await run()).sent).toBe(1);
  expect(batches[0]![0]!.properties.adult_included).toBe(false);
});

test('resends only the events PostHog asks to retry', async () => {
  const ids = Array.from({ length: 150 }, (_, i) => `work-${i}`);
  routes.list = () => json({ data: { stories: ids.map(story) } });
  routes.capture = (batch) =>
    capture((index) => (batches.length === 1 && index === 1 ? 'retry' : 'ok'))(batch);

  expect((await run()).sent).toBe(150);
  expect(batches.map((batch) => batch.length)).toEqual([2, 1, 1]);
  expect(batches[1]![0]!.uuid).toBe(batches[0]![1]!.uuid);
});
