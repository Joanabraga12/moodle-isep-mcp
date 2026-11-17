import { describe, expect, it } from 'vitest';
import {
  PathEscapeError,
  courseFolderName,
  filepathSegments,
  safeJoin,
  sanitizeSegment,
  sectionFolderName,
  withSuffix,
} from '../../src/sync/paths.js';

const ROOT = '/tmp/moodle-root';

describe('sanitizeSegment', () => {
  it('neutralises path traversal', () => {
    expect(sanitizeSegment('../../etc/passwd')).toBe('-..-etc-passwd');
    expect(sanitizeSegment('..')).toBe('_');
    expect(sanitizeSegment('.')).toBe('_');
    expect(sanitizeSegment('..\\..\\Windows')).toBe('-..-Windows');
  });

  it('replaces separators and characters invalid on macOS/Windows', () => {
    expect(sanitizeSegment('Aula 1/2')).toBe('Aula 1-2');
    expect(sanitizeSegment('Teste: parte A?')).toBe('Teste- parte A-');
    expect(sanitizeSegment('a<b>c"d|e*f')).toBe('a-b-c-d-e-f');
  });

  it('removes control characters and collapses whitespace', () => {
    expect(sanitizeSegment('aula\u0000\u0007 01\n\t.pdf')).toBe('aula 01.pdf');
  });

  it('keeps accents (NFC) and emojis', () => {
    const decomposed = 'Introdução';
    expect(sanitizeSegment(decomposed)).toBe('Introdução');
    expect(sanitizeSegment('📚 Slides 🚀.pdf')).toBe('📚 Slides 🚀.pdf');
  });

  it('strips hidden-file dots and trailing dots/spaces', () => {
    expect(sanitizeSegment('.moodle-sync.json')).toBe('moodle-sync.json');
    expect(sanitizeSegment('relatorio. . ')).toBe('relatorio');
  });

  it('prefixes reserved Windows names', () => {
    expect(sanitizeSegment('CON')).toBe('_CON');
    expect(sanitizeSegment('nul.txt')).toBe('_nul.txt');
    expect(sanitizeSegment('console.txt')).toBe('console.txt');
  });

  it('uses a fallback for empty names', () => {
    expect(sanitizeSegment('')).toBe('_');
    expect(sanitizeSegment('   ')).toBe('_');
    expect(sanitizeSegment('\u0000', 'ficheiro')).toBe('ficheiro');
  });

  it('truncates long names by bytes, keeping the extension and whole emojis', () => {
    const long = `${'😀'.repeat(80)}.pdf`; // 320 bytes + 4
    const out = sanitizeSegment(long);
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(200);
    expect(out.endsWith('.pdf')).toBe(true);
    expect(out).not.toContain('�');
    expect([...out.slice(0, -4)].every((c) => c === '😀')).toBe(true);
  });
});

describe('folder names', () => {
  it('drops the course code', () => {
    expect(courseFolderName('ARQCP(85515)')).toBe('ARQCP');
    expect(courseFolderName('LAPR3 (2026)')).toBe('LAPR3');
    expect(courseFolderName('(123)')).toBe('cadeira');
  });

  it('numbers sections', () => {
    expect(sectionFolderName(1, 'Introdução')).toBe('01 - Introdução');
    expect(sectionFolderName(12, 'A/B')).toBe('12 - A-B');
    expect(sectionFolderName(0, '')).toBe('00 - Secção');
  });

  it('splits and sanitises Moodle filepaths', () => {
    expect(filepathSegments('/')).toEqual([]);
    expect(filepathSegments('/slides/extra/')).toEqual(['slides', 'extra']);
    expect(filepathSegments('/../x/')).toEqual(['_', 'x']);
  });

  it('adds a suffix before the extension', () => {
    expect(withSuffix('slides.pdf', 'm12')).toBe('slides (m12).pdf');
    expect(withSuffix('README', 'm3')).toBe('README (m3)');
  });
});

describe('safeJoin', () => {
  it('joins inside the root', () => {
    expect(safeJoin(ROOT, 'ARQCP', '01 - Intro', 'a.pdf')).toBe(`${ROOT}/ARQCP/01 - Intro/a.pdf`);
  });

  it('rejects anything that escapes the root', () => {
    expect(() => safeJoin(ROOT, '..', 'etc', 'passwd')).toThrow(PathEscapeError);
    expect(() => safeJoin(ROOT, 'a', '../../..', 'x')).toThrow(PathEscapeError);
    expect(() => safeJoin(ROOT, '/etc/passwd')).toThrow(PathEscapeError);
    expect(() => safeJoin(ROOT, '.')).toThrow(PathEscapeError);
    expect(() => safeJoin(ROOT, '../moodle-root-evil/x')).toThrow(PathEscapeError);
  });
});
