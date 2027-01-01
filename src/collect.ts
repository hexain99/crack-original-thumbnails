import { imageChecksums } from './checksum.ts';
import type { ImageChecksums } from './checksum.ts';
import { CrackError, crackGet, UserError } from './crack.ts';
import type { CrackImage, Profile, StoryDetail, StoryPage, ThumbnailVideo } from './crack.ts';
import {
  buildEvents,
  buildSubmittedEvent,
  hashUserId,
  needsSubmission,
  sendEvents,
} from './posthog.ts';

const PARALLEL_WORKS = 12;

interface ListedWork {
  id: string;
  name: string;
  is_adult: boolean;
  updated_at: string;
  portrait_image: CrackImage | null;
  profile_image: CrackImage | null;
}

interface WorkVideo {
  thumbnail_video: ThumbnailVideo | null;
  /** Null when Crack did not return the work's details. */
  video_shown: boolean | null;
}

/** A work as PostHog stores it. */
export interface Work extends ListedWork, WorkVideo {
  portrait_image_md5: ImageChecksums;
  profile_image_md5: ImageChecksums;
}

const count = (value: number) => value.toLocaleString('ko-KR');

async function listOriginals(
  filter: Record<string, string>,
  works: Map<string, ListedWork>,
  signal: AbortSignal,
  report: (text: string) => void,
): Promise<void> {
  let cursor: string | null | undefined;
  do {
    const query = new URLSearchParams({ isOriginal: 'true', limit: '50', ...filter });
    if (cursor) {
      query.set('cursor', cursor);
    }
    const page = await crackGet<StoryPage>(`/stories?${query}`, signal);
    for (const story of page.stories) {
      works.set(story._id, {
        id: story._id,
        name: story.name,
        is_adult: story.isAdult,
        updated_at: story.updatedAt,
        portrait_image: story.portraitImage ?? null,
        profile_image: story.profileImage ?? null,
      });
    }
    report(`오리지널 작품 ${count(works.size)}개 확인`);
    cursor = page.stories.length ? page.nextCursor : undefined;
  } while (cursor);
}

// Only a work's detail response carries its video. Crack plays the video in place of the image
// when it has renditions.
async function workVideo(workId: string, signal: AbortSignal): Promise<WorkVideo> {
  try {
    const { thumbnailVideo: video } = await crackGet<StoryDetail>(`/stories/${workId}`, signal);
    return { thumbnail_video: video ?? null, video_shown: Boolean(video?.renditions?.length) };
  } catch (error) {
    if (error instanceof CrackError && (error.status === 403 || error.status === 404)) {
      return { thumbnail_video: null, video_shown: null };
    }
    throw error;
  }
}

async function addMediaDetails(
  listed: Array<ListedWork>,
  signal: AbortSignal,
  report: (text: string) => void,
): Promise<Array<Work>> {
  const works: Array<Work> = [];
  const queue = listed.entries();
  let done = 0;
  let failed = false;
  const worker = async () => {
    for (const [index, work] of queue) {
      if (failed) {
        return;
      }
      try {
        const [video, portraitMd5, profileMd5] = await Promise.all([
          workVideo(work.id, signal),
          imageChecksums(work.portrait_image, signal),
          imageChecksums(work.profile_image, signal),
        ]);
        works[index] = {
          ...work,
          ...video,
          portrait_image_md5: portraitMd5,
          profile_image_md5: profileMd5,
        };
      } catch (error) {
        failed = true;
        throw error;
      }
      report(`영상과 이미지 확인 ${count(++done)} / ${count(listed.length)}`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_WORKS }, worker));
  return works;
}

export async function currentUserId(signal: AbortSignal): Promise<string> {
  return hashUserId((await crackGet<Profile>('/profiles', signal)).wrtnUid);
}

/**
 * Collects every Original as the signed-in user sees it and sends it. Returns the user's hashed ID
 * and how many works were sent, which is 0 when PostHog says the user does not need to submit.
 */
export async function collectAndSend(
  signal: AbortSignal,
  report: (text: string) => void,
): Promise<{ userId: string; sent: number }> {
  const profile = await crackGet<Profile>('/profiles', signal);
  const userId = await hashUserId(profile.wrtnUid);
  if ((await needsSubmission(userId, signal)) === false) {
    return { userId, sent: 0 };
  }
  const listed = new Map<string, ListedWork>();
  const listAdult = async () => {
    if (profile.isSafetyFilterEnabled !== false) {
      return false;
    }
    try {
      await listOriginals({ isAdultOnly: 'true' }, listed, signal, report);
      return true;
    } catch (error) {
      // Crack refuses the adult list to accounts it does not show adult works to.
      if (error instanceof CrackError && error.status === 403) {
        return false;
      }
      throw error;
    }
  };
  const [adultIncluded] = await Promise.all([
    listAdult(),
    listOriginals({}, listed, signal, report),
  ]);
  if (!listed.size) {
    throw new Error('Crack returned no Originals');
  }
  const works = await addMediaDetails([...listed.values()], signal, report);
  const profileAfter = await crackGet<Profile>('/profiles', signal);
  if (profileAfter.wrtnUid !== profile.wrtnUid) {
    throw new UserError('수집 중에 계정이 바뀌어 보내지 않았어요. 다시 실행해 주세요.');
  }
  await sendEvents(buildEvents(userId, works, adultIncluded), signal);
  // Sent last, so a run that fails partway leaves the user still needing to submit.
  await sendEvents([buildSubmittedEvent(userId)], signal);
  return { userId, sent: works.length };
}
