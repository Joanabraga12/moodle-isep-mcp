import type { z } from 'zod';
import { logger } from '../util/logger.js';
import { redactError } from '../util/redact.js';
import {
  FunctionNotAllowedError,
  MoodleApiError,
  MoodleUnavailableError,
  TokenInvalidError,
} from './errors.js';
import { MoodleErrorPayload } from './schemas.js';

/**
 * The only Web Service functions this server may call. This list is what makes
 * the server read-only *in code*: anything else is rejected before a request is
 * made. Do not add a function without confirming it is read-only and present in
 * core_webservice_get_site_info.functions.
 */
export const ALLOWED_FUNCTIONS = Object.freeze([
  'core_webservice_get_site_info',
  'core_enrol_get_users_courses',
  'core_course_get_contents',
  'mod_assign_get_assignments',
  'core_calendar_get_action_events_by_timesort',
  // Forums, read-only. mod_forum_view_* are excluded on purpose: they log views.
  'mod_forum_get_forums_by_courses',
  'mod_forum_get_forum_discussions',
  'mod_forum_get_discussion_posts',
] as const);

export type AllowedFunction = (typeof ALLOWED_FUNCTIONS)[number];

const ALLOWED = new Set<string>(ALLOWED_FUNCTIONS);
const FILE_PATH_PREFIX = '/webservice/pluginfile.php/';

export interface RateLimiter {
  acquire(): Promise<void>;
}

export interface MoodleClientOptions {
  baseUrl: string;
  token: string;
  timeoutMs: number;
  rateLimiter?: RateLimiter;
  maxRetries?: number;
  retryBaseMs?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export type ParamValue = string | number | boolean | ParamValue[] | { [k: string]: ParamValue };
export type Params = Record<string, ParamValue>;

/**
 * Encodes params the way Moodle's REST server expects:
 * `courseids[0]=1&courseids[1]=2`, `options[0][name]=x`.
 */
export function encodeParams(params: Params, form = new URLSearchParams()): URLSearchParams {
  const add = (key: string, value: ParamValue): void => {
    if (Array.isArray(value)) {
      value.forEach((v, i) => add(`${key}[${i}]`, v));
    } else if (typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) add(`${key}[${k}]`, v);
    } else {
      form.append(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
    }
  };
  for (const [k, v] of Object.entries(params)) add(k, v);
  return form;
}

class RetryableError extends Error {}

export class MoodleClient {
  private readonly endpoint: string;
  private readonly origin: string;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxRetries: number;
  private readonly retryBaseMs: number;

  constructor(private readonly opts: MoodleClientOptions) {
    const base = new URL(opts.baseUrl);
    this.origin = base.origin;
    this.endpoint = `${this.origin}/webservice/rest/server.php`;
    this.fetchFn = opts.fetch ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.maxRetries = opts.maxRetries ?? 2;
    this.retryBaseMs = opts.retryBaseMs ?? 500;
  }

  /**
   * Calls a Web Service function and validates the response with `schema`.
   * The token travels in the POST body, never in the URL.
   */
  async call<S extends z.ZodType>(fn: string, params: Params, schema: S): Promise<z.output<S>> {
    if (!ALLOWED.has(fn)) throw new FunctionNotAllowedError(fn);

    const body = encodeParams(params);
    body.set('wstoken', this.opts.token);
    body.set('wsfunction', fn);
    body.set('moodlewsrestformat', 'json');

    const res = await this.withRetries(fn, () =>
      this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(this.opts.timeoutMs),
      }),
    );

    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new MoodleApiError(`Resposta inválida do Moodle em ${fn} (não é JSON).`, 'invalidjson');
    }

    // Moodle reports errors with HTTP 200 and an {exception, errorcode, message} body.
    const err = MoodleErrorPayload.safeParse(json);
    if (err.success) {
      if (err.data.errorcode === 'invalidtoken') throw new TokenInvalidError();
      throw new MoodleApiError(
        `Erro do Moodle em ${fn}: ${err.data.message || err.data.errorcode}`,
        err.data.errorcode,
      );
    }

    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('; ');
      throw new MoodleApiError(
        `Resposta inesperada do Moodle em ${fn}: ${issues}`,
        'invalidresponse',
      );
    }
    return parsed.data;
  }

  /**
   * Fetches a file URL returned by core_course_get_contents. Only URLs on the
   * configured Moodle host under /webservice/pluginfile.php/ are accepted, so
   * the token is never sent anywhere else.
   */
  async fetchFile(fileurl: string): Promise<Response> {
    let url: URL;
    try {
      url = new URL(fileurl);
    } catch {
      throw new MoodleApiError('URL de ficheiro inválido.', 'invalidfileurl');
    }
    if (url.origin !== this.origin || !url.pathname.startsWith(FILE_PATH_PREFIX)) {
      throw new MoodleApiError(
        `URL de ficheiro fora do Moodle configurado: ${url.origin}${url.pathname}`,
        'invalidfileurl',
      );
    }
    url.searchParams.set('token', this.opts.token);

    const res = await this.withRetries('pluginfile', () =>
      this.fetchFn(url, { signal: AbortSignal.timeout(this.opts.timeoutMs) }),
    );
    // pluginfile.php also returns Moodle JSON errors (e.g. invalidtoken) with HTTP 200.
    // But a material can itself be a .json file, so only a body that *is* an error
    // payload counts as an error. We peek at a copy, leaving the original stream intact.
    const type = res.headers.get('content-type') ?? '';
    if (type.includes('application/json')) {
      const err = MoodleErrorPayload.safeParse(
        parseJson(await peekText(res.clone(), ERROR_PEEK_BYTES)),
      );
      if (err.success) {
        if (err.data.errorcode === 'invalidtoken') throw new TokenInvalidError();
        throw new MoodleApiError(
          `Erro do Moodle ao descarregar ficheiro: ${err.data.errorcode}`,
          err.data.errorcode,
        );
      }
    }
    if (!res.ok) {
      throw new MoodleApiError(`Download falhou com HTTP ${res.status}.`, `http${res.status}`);
    }
    return res;
  }

  /** Retries only network errors, timeouts and HTTP 5xx — never Moodle errors. */
  private async withRetries(label: string, send: () => Promise<Response>): Promise<Response> {
    let lastDetail = '';
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0) {
        const delay = this.retryBaseMs * 2 ** (attempt - 1);
        logger.warn(`retrying ${label}`, { attempt, delayMs: delay, reason: lastDetail });
        await this.sleep(delay);
      }
      await this.opts.rateLimiter?.acquire();
      try {
        const res = await send();
        if (res.status >= 500) throw new RetryableError(`HTTP ${res.status}`);
        return res;
      } catch (e) {
        lastDetail = describeFailure(e);
      }
    }
    throw new MoodleUnavailableError(lastDetail);
  }
}

/** Moodle error payloads are tiny; a body bigger than this is a real file. */
const ERROR_PEEK_BYTES = 64 * 1024;

/** Reads at most `max` bytes of a response body as text, then cancels the rest. */
async function peekText(res: Response, max: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < max) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
    }
  } finally {
    // Not awaited: cancelling one branch of a tee() only settles once both branches
    // are cancelled, and the other branch is the file we are about to stream.
    void reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function describeFailure(e: unknown): string {
  if (e instanceof RetryableError) return e.message;
  if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError'))
    return 'timeout';
  return `erro de rede: ${redactError(e)}`;
}
