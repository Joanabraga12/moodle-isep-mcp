/**
 * Token redaction. Every string that leaves the process (logs, error messages,
 * tool outputs) goes through `redact()`, so the token never needs to be
 * scrubbed case by case.
 */

const MASK = '***';

// Known secret values (the real token). Matched literally, wherever they appear.
const secrets = new Set<string>();

// Query/body parameters that carry credentials, matched even when the value is unknown.
const SECRET_PARAM = /\b((?:ws|private)?token)=([^&\s"'#]+)/gi;

export function registerSecret(value: string | undefined): void {
  // Very short values would mask unrelated text; real tokens are 32 hex chars.
  if (value && value.length >= 8) secrets.add(value);
}

/** Test helper: forget all registered secrets. */
export function clearSecrets(): void {
  secrets.clear();
}

export function redact(text: string): string {
  let out = text;
  for (const secret of secrets) {
    out = out.split(secret).join(MASK);
  }
  return out.replace(SECRET_PARAM, `$1=${MASK}`);
}

/** Redacts an arbitrary thrown value into a safe message string. */
export function redactError(error: unknown): string {
  if (error instanceof Error) return redact(error.message);
  return redact(String(error));
}
