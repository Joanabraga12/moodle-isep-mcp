import { redact } from '../util/redact.js';

/**
 * Typed errors. Messages are written for the model/user and are always
 * passed through redact() on construction, so they are safe to surface.
 */
export class MoodleError extends Error {
  override name = 'MoodleError';
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(redact(message));
  }
}

/** errorcode = invalidtoken: token wrong, revoked or expired. */
export class TokenInvalidError extends MoodleError {
  override name = 'TokenInvalidError';
  constructor() {
    super(
      'Token inválido ou expirado. Corre `npm run get-token` para obter um novo.',
      'invalidtoken',
    );
  }
}

/** A function outside the allowlist was requested. Raised before any network call. */
export class FunctionNotAllowedError extends MoodleError {
  override name = 'FunctionNotAllowedError';
  constructor(fn: string) {
    super(`Operação não permitida (servidor só de leitura): ${fn}`, 'notallowed');
  }
}

/** Network failure, timeout or HTTP 5xx after all retries. */
export class MoodleUnavailableError extends MoodleError {
  override name = 'MoodleUnavailableError';
  constructor(detail: string) {
    super(`Moodle inacessível, tenta mais tarde (${detail}).`, 'unavailable');
  }
}

/** Any other Moodle error payload ({exception, errorcode, message}) or unusable response. */
export class MoodleApiError extends MoodleError {
  override name = 'MoodleApiError';
}
