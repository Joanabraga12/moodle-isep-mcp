import { afterEach, describe, expect, it } from 'vitest';
import { clearSecrets, redact, redactError, registerSecret } from '../../src/util/redact.js';

const TOKEN = 'abcdef0123456789abcdef0123456789';

describe('redact', () => {
  afterEach(() => clearSecrets());

  it('masks ?token= in file URLs', () => {
    const url = `https://moodle.example.test/webservice/pluginfile.php/1/a.pdf?token=${TOKEN}`;
    expect(redact(url)).toBe(
      'https://moodle.example.test/webservice/pluginfile.php/1/a.pdf?token=***',
    );
  });

  it('masks &token= and keeps the following params', () => {
    const url = `https://x.test/f.pdf?forcedownload=1&token=${TOKEN}&x=1`;
    expect(redact(url)).toBe('https://x.test/f.pdf?forcedownload=1&token=***&x=1');
  });

  it('masks wstoken= in request bodies', () => {
    const body = `wstoken=${TOKEN}&wsfunction=core_webservice_get_site_info`;
    expect(redact(body)).toBe('wstoken=***&wsfunction=core_webservice_get_site_info');
  });

  it('masks privatetoken=', () => {
    expect(redact('privatetoken=SECRETVALUE123')).toBe('privatetoken=***');
  });

  it('masks a registered token anywhere, even outside a parameter', () => {
    registerSecret(TOKEN);
    expect(redact(`Invalid token: ${TOKEN} (twice: ${TOKEN})`)).toBe(
      'Invalid token: *** (twice: ***)',
    );
  });

  it('masks the token inside error messages', () => {
    registerSecret(TOKEN);
    expect(redactError(new Error(`fetch failed for ${TOKEN}`))).toBe('fetch failed for ***');
    expect(redactError(`plain ${TOKEN}`)).toBe('plain ***');
  });

  it('ignores very short secrets to avoid masking ordinary text', () => {
    registerSecret('abc');
    expect(redact('abc def')).toBe('abc def');
  });

  it('leaves text without secrets untouched', () => {
    expect(redact('core_course_get_contents ok')).toBe('core_course_get_contents ok');
  });
});
