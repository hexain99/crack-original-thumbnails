export const MAX_ATTEMPTS = 4;

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** Fetches with retries. `init` is called per attempt because headers can change between them. */
export async function request(
  url: string,
  init: (attempt: number) => RequestInit,
  signal: AbortSignal,
): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    let response: Response | undefined;
    try {
      response = await fetch(url, { ...init(attempt), signal });
    } catch (error) {
      if (signal.aborted || attempt === MAX_ATTEMPTS) {
        throw error;
      }
    }
    if (response) {
      const temporary = [408, 429].includes(response.status) || response.status >= 500;
      if (!temporary || attempt === MAX_ATTEMPTS) {
        return response;
      }
    }
    const retryAfter = Number(response?.headers.get('Retry-After')) || 0;
    await sleep(Math.max(retryAfter * 1000, 1000 * 2 ** attempt * (0.5 + Math.random() / 2)));
    signal.throwIfAborted();
  }
}
