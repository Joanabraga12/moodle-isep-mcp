import { describe, expect, it } from 'vitest';
import { htmlToText, truncate } from '../../src/util/html.js';

describe('htmlToText', () => {
  it('keeps text structure and drops tags', () => {
    expect(htmlToText('<p>Olá <b>turma</b>,</p><p>linha 1<br>linha 2</p>')).toBe(
      'Olá turma,\nlinha 1\nlinha 2',
    );
  });

  it('renders lists as dashes', () => {
    expect(htmlToText('<ul><li>um</li><li>dois</li></ul>')).toBe('- um\n- dois');
  });

  it('removes scripts, styles and comments entirely', () => {
    expect(
      htmlToText('<style>p{}</style><p>ok</p><script>alert("x")</script><!-- hidden -->'),
    ).toBe('ok');
  });

  it('keeps link text but not the URL, and drops images', () => {
    expect(htmlToText('Ver <a href="https://evil.test">aqui</a> <img src="x" alt="y">')).toBe(
      'Ver aqui',
    );
  });

  it('decodes named and numeric entities', () => {
    expect(htmlToText('a&nbsp;&amp;&lt;b&gt; &quot;c&quot; &#233; &#x1F600; &euro; &bogus;')).toBe(
      'a &<b> "c" é 😀 € &bogus;',
    );
  });

  it('does not let decoded entities become tags or control characters', () => {
    expect(htmlToText('&lt;script&gt;x&lt;/script&gt;')).toBe('<script>x</script>');
    expect(htmlToText('a&#7;b&#0;c')).toBe('a bc');
  });

  it('collapses whitespace and blank lines', () => {
    expect(htmlToText('<p>a</p>\n\n\n<p>   b   </p><p></p><p></p><p>c</p>')).toBe('a\n\nb\n\nc');
  });
});

describe('truncate', () => {
  it('leaves short text alone', () => {
    expect(truncate('curto', 10)).toBe('curto');
  });

  it('cuts on a word boundary with an ellipsis', () => {
    expect(truncate('uma frase bastante comprida aqui', 20)).toBe('uma frase bastante…');
  });

  it('hard-cuts when there is no good boundary', () => {
    expect(truncate('a'.repeat(30), 10)).toBe(`${'a'.repeat(10)}…`);
  });
});
