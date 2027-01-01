import { request } from './http.ts';

const CRACK_API = 'https://crack-api.wrtn.ai/crack-api';

/** An uploaded image: as uploaded, scaled to a width, and animated. */
export interface CrackImage {
  origin?: string;
  w600?: string;
  w200?: string;
  gif?: string;
  gif600?: string;
}

export interface ThumbnailVideo {
  durationMs: number;
  thumbnailUrl: string;
  renditions: Array<{ name: string; url: string }>;
}

export interface Story {
  _id: string;
  name: string;
  isAdult: boolean;
  updatedAt: string;
  portraitImage?: CrackImage | null;
  profileImage?: CrackImage | null;
}

export interface StoryPage {
  stories: Array<Story>;
  nextCursor?: string | null;
}

export interface StoryDetail extends Story {
  thumbnailVideo?: ThumbnailVideo | null;
}

export interface Profile {
  wrtnUid: string;
  isSafetyFilterEnabled?: boolean;
}

/** An error whose message is shown to the user as it is. */
export class UserError extends Error {}

export class CrackError extends Error {
  readonly status: number;

  constructor(status: number, path: string) {
    super(`Crack ${status}: ${path}`);
    this.status = status;
  }
}

function cookie(name: string): string | undefined {
  const entry = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return entry && decodeURIComponent(entry.slice(name.length + 1));
}

export const hasSession = () => Boolean(cookie('access_token'));

// Crack answers a request with an expired token as if it came from a guest, so an expired
// session has to be caught here or guest thumbnails would be recorded as the user's.
function accessToken(): string {
  const token = cookie('access_token');
  const payload = token?.split('.')[1];
  if (token && payload) {
    try {
      const { exp } = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/'))) as {
        exp: number;
      };
      if (exp * 1000 > Date.now()) {
        return token;
      }
    } catch {
      // Unreadable: handled like an expired token.
    }
  }
  throw new UserError('로그인이 만료됐어요. 페이지를 새로고침하고 로그인한 뒤 다시 실행해 주세요.');
}

function mixpanelDeviceId(): string | undefined {
  const name = document.cookie.match(/(?:^|; )(mp_[^=]+_mixpanel)=/)?.[1];
  try {
    const { $device_id } = JSON.parse((name && cookie(name)) || '{}') as { $device_id?: string };
    return $device_id;
  } catch {
    return undefined;
  }
}

// The headers Crack's own web client sends, so the server picks the thumbnails the user sees.
function headers(): Record<string, string> {
  const values = {
    Authorization: `Bearer ${accessToken()}`,
    platform: 'web',
    'wrtn-locale': 'ko-KR',
    'x-wrtn-id': cookie('__w_id'),
    'Customer-Id': localStorage.getItem('wrtn_customer_id'),
    'Device-Id': mixpanelDeviceId(),
  };
  return Object.fromEntries(
    Object.entries(values).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
}

export async function crackGet<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await request(CRACK_API + path, () => ({ headers: headers() }), signal);
  if (response.status === 401) {
    throw new UserError('로그인을 확인하지 못했어요. 다시 로그인한 뒤 실행해 주세요.');
  }
  if (!response.ok) {
    throw new CrackError(response.status, path);
  }
  return ((await response.json()) as { data: T }).data;
}
