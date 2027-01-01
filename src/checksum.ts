import type { CrackImage } from './crack.ts';

export interface ImageChecksums {
  origin: string | null;
  gif: string | null;
}

function readHeaders(url: string): Promise<string> {
  return new Promise((resolve) => {
    const fail = () => resolve('');
    GM_xmlhttpRequest({
      method: 'HEAD',
      url,
      anonymous: true,
      timeout: 20_000,
      onload: (response) => resolve(response.status === 200 ? response.responseHeaders : ''),
      onerror: fail,
      ontimeout: fail,
      onabort: fail,
    });
  });
}

/** Reads a file's MD5 from its ETag, which needs no download. Null when it cannot be read. */
async function md5(url: string | undefined, signal: AbortSignal): Promise<string | null> {
  if (!url) {
    return null;
  }
  for (let attempt = 1; attempt <= 2; attempt++) {
    signal.throwIfAborted();
    const hash = (await readHeaders(url)).match(/^etag:\s*"([0-9a-f]{32})"/im)?.[1];
    if (hash) {
      return hash;
    }
  }
  return null;
}

export async function imageChecksums(
  image: CrackImage | null,
  signal: AbortSignal,
): Promise<ImageChecksums> {
  const [origin, gif] = await Promise.all([md5(image?.origin, signal), md5(image?.gif, signal)]);
  return { origin, gif };
}
