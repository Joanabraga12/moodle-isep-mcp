import { isAbsolute, relative, resolve } from 'node:path';

/*
 * Course, section and file names come from Moodle and are NOT trusted: a
 * teacher (or a compromised account) controls them. Every segment is
 * sanitised, and every final path is checked to stay inside the sync root.
 */

/** Max bytes per path segment. Below the usual 255 to leave room for suffixes and temp names. */
const MAX_SEGMENT_BYTES = 200;

const CONTROL = /\p{Cc}/gu; // control characters (C0, DEL, C1)
// Invalid on Windows and/or macOS, plus path separators.
const INVALID = /[<>:"/\\|?*]/g;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export class PathEscapeError extends Error {
  override name = 'PathEscapeError';
}

/** Truncates to `max` UTF-8 bytes without splitting a code point (emojis stay whole). */
function truncateBytes(s: string, max: number): string {
  if (Buffer.byteLength(s) <= max) return s;
  let out = '';
  for (const ch of s) {
    if (Buffer.byteLength(out + ch) > max) break;
    out += ch;
  }
  return out;
}

/**
 * Makes one path segment safe on macOS, Linux and Windows.
 * Never returns '', '.', '..', a hidden name, or a reserved Windows name.
 */
export function sanitizeSegment(name: string, fallback = '_'): string {
  let s = name
    .normalize('NFC')
    .replace(CONTROL, '')
    .replace(INVALID, '-')
    .replace(/\s+/g, ' ')
    // No leading dots (hidden files, "..") and no trailing dots/spaces (Windows).
    .replace(/^[\s.]+/, '')
    .replace(/[\s.]+$/, '');

  if (WINDOWS_RESERVED.test(s)) s = `_${s}`;

  if (Buffer.byteLength(s) > MAX_SEGMENT_BYTES) {
    const dot = s.lastIndexOf('.');
    const ext = dot > 0 && s.length - dot <= 16 ? s.slice(dot) : '';
    const base = truncateBytes(
      s.slice(0, s.length - ext.length),
      MAX_SEGMENT_BYTES - Buffer.byteLength(ext),
    );
    s = (base.replace(/[\s.]+$/, '') || fallback) + ext;
  }
  return s || fallback;
}

/** "ARQCP(85515)" → "ARQCP" */
export function courseFolderName(shortname: string): string {
  return sanitizeSegment(shortname.replace(/\s*\([^)]*\)\s*$/, ''), 'cadeira');
}

/** (1, "Introdução") → "01 - Introdução" */
export function sectionFolderName(numero: number, nome: string): string {
  return `${String(numero).padStart(2, '0')} - ${sanitizeSegment(nome, 'Secção')}`;
}

/** Moodle filepath ("/slides/extra/") → sanitised segments (["slides", "extra"]). */
export function filepathSegments(filepath: string): string[] {
  return filepath
    .split('/')
    .filter((p) => p.trim() !== '')
    .map((p) => sanitizeSegment(p));
}

/** Adds " (tag)" before the extension: ("slides.pdf", "m12") → "slides (m12).pdf". */
export function withSuffix(filename: string, tag: string): string {
  const dot = filename.lastIndexOf('.');
  return dot > 0
    ? `${filename.slice(0, dot)} (${tag})${filename.slice(dot)}`
    : `${filename} (${tag})`;
}

/**
 * Resolves segments under `root` and guarantees the result stays strictly
 * inside it. Throws PathEscapeError otherwise. Segments should already be
 * sanitised; this is the last line of defence.
 */
export function safeJoin(root: string, ...segments: string[]): string {
  const base = resolve(root);
  const target = resolve(base, ...segments);
  const rel = relative(base, target);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    throw new PathEscapeError(`Caminho fora da pasta de sincronização: ${segments.join('/')}`);
  }
  return target;
}
