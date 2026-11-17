import { vi } from 'vitest';

export interface RecordedRequest {
  url: string;
  method: string;
  body: URLSearchParams;
}

type Responder = (req: RecordedRequest) => Response | Promise<Response>;

export const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/**
 * A fetch mock that records requests (with a parsed form body) and answers
 * each one with the next responder in the queue, or with `fallback`.
 */
export function mockFetch(responders: Responder[] = [], fallback?: Responder) {
  const requests: RecordedRequest[] = [];
  const queue = [...responders];
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const req: RecordedRequest = {
      url: String(input),
      method: init?.method ?? 'GET',
      body: new URLSearchParams(init?.body instanceof URLSearchParams ? init.body : undefined),
    };
    requests.push(req);
    const next = queue.shift() ?? fallback;
    if (!next) throw new Error('mockFetch: unexpected request');
    return next(req);
  });
  return { fetch: fn as unknown as typeof fetch, requests };
}
