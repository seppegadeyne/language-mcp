// Text that is no code, comment, or domain may not disappear from a check.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { protectText } from '../src/dutch-spelling';
import { stripNonProse } from '../src/prose';
import { extractWords } from '../src/tokenize';
import { inTime } from './helpers/child';

const masked = (text: string, quotes = true) => protectText(text, [], quotes).replace(/\0+/g, '#');

describe('a mask ends at the end of its line, for every kind of line end', () => {
  for (const [name, end] of [['LF', '\n'], ['CRLF', '\r\n'], ['CR', '\r']]) {
    it(name, () => {
      const lines = (...l: string[]) => l.join(end);
      assert.equal(masked(lines('# Kop', 'tekst')), lines('#', 'tekst'));
      assert.equal(masked(lines('Kop', '===', 'tekst')), lines('#', '#', 'tekst'));
      assert.equal(masked(lines('~~~', 'code', '~~~', 'tekst')), lines('#', '#', '#', 'tekst'));
      assert.equal(masked(lines('[id]: a', 'tekst')), lines('#', 'tekst'));
      for (const open of ['een ` a', 'een " a', "een 'a", 'een ‘a', 'een “a', 'een «a', '[a](b', '*a', '_a']) {
        const close = { '`': '`', '"': '"', "'": "'", '‘': '’', '“': '”', '«': '»', '(': ')', '*': '*', _: '_' }[/[`"'‘“«(*_]/.exec(open)![0]]!;
        const text = lines(open, `b${close} c`);
        assert.equal(masked(text), text);
      }
      const ticks = lines('een ` fuot', 'twee ` drie');
      assert.deepEqual(extractWords(ticks).map((t) => t.clean), ['een', 'fuot', 'twee', 'drie']);
      assert.equal(stripNonProse(ticks), ticks);
    });
  }
});

describe('tags and comments end with their paragraph', () => {
  it('without a closing mark before the empty line', () => {
    assert.equal(masked('<em>een\n\ntwee</em> drie'), '#een\n\ntwee# drie');
    assert.equal(masked('een <b twee\n \ndrie > vier'), 'een <b twee\n \ndrie > vier');
    assert.equal(masked('een <!-- twee\ndrie\r\n\r\nvier'), 'een #\n#\r\n\r\nvier');
  });

  it('but code, a closed comment, and a tag over two lines stay whole', () => {
    assert.equal(masked('<pre>een\n\ntwee</pre> drie'), '#\n\n# drie');
    assert.equal(masked('<!-- een\n\ntwee --> drie'), '#\n\n# drie');
    assert.equal(masked('<a\nhref="x">een</a> <em>twee\ndrie</em>'), '#\n#een# #\n#');
  });
});

it('a period without a space after it does not make a domain', () => {
  const words = (t: string) => extractWords(t).map((w) => w.clean);
  assert.deepEqual(words('Dit is fuot.De rest. En fuot.Be goed.'), ['Dit', 'is', 'fuot', 'De', 'rest', 'En', 'fuot', 'Be', 'goed']);
  assert.match(protectText('fuot.De rest', []), /^fuot\.De rest$/);
  assert.match(stripNonProse('fuot.De rest'), /^fuot\.De rest$/);
  assert.deepEqual(words('Zie voorbeeld.de, Booking.Com, VOORBEELD.BE en voorbeeld.be/Pad.'), ['Zie', 'en']);
});

it('the layers of one check share one mask, and each text and term list gets its own answer', async () => {
  await inTime(['dutch-spelling.ts'], `
    const text = ']('.repeat(50_000);
    for (let i = 0; i < 80; i++) m.protectText(text, i % 2 ? ['a' + i] : [], i % 3 > 0);`, 5000);
  for (let i = 0; i < 2; i++) {
    assert.equal(masked('"een" Acme'), '# Acme');
    assert.equal(masked('"een" Acme', false), '"een" Acme');
    assert.equal(protectText('"een" Acme', ['Acme']), '\0\0\0\0\0 \0\0\0\0');
    assert.equal(masked('"twee" Acme'), '# Acme');
  }
});
