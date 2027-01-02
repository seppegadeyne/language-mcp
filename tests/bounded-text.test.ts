// The shared text layers (tokens, sentences, masks, NFC) take linear time, and ordinary text gives the same result.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findNominalizations } from '../src/b1rules';
import { reviewDutchWords } from '../src/dutch-accept';
import { protectText } from '../src/dutch-spelling';
import { nfc } from '../src/nfc';
import { analyzeProse, splitSentences, wordTokens } from '../src/prose';
import { protectedForms } from '../src/protected-forms';
import { extractWords } from '../src/tokenize';
import { inTime } from './helpers/child';

describe('sentences', () => {
  const list = `'houten tafel, witte stoel, grote kast, '.repeat(5200) + ' meer?nee'`;
  it('a long line that ends in a sign without a space is scanned once', async () => {
    assert.equal(await inTime(['prose.ts'], `return m.analyzeProse(${list}, 'nl').sentences.map((s) => s.text.slice(-8)).join()`), 'meer?nee');
    assert.equal(await inTime(['dutch-accept.ts', 'tokenize.ts'], `
      const text = ${list} + ' tafell';
      const { unknown } = await m.reviewDutchWords(text, m.extractWords(text, 1e6));
      return unknown.map((t) => t.clean).join();`, 4000), 'tafell');
  });

  it('keeps the sentences of ordinary text, also around a mark that is no boundary', () => {
    const sentences = (t: string) => splitSentences(t).map((s) => [s.text, s.start, s.end]);
    assert.deepEqual(sentences('Eén. Twee?  “Drie!” Vier'), [['Eén.', 0, 4], ['Twee?', 5, 10], ['“Drie!”', 12, 19], ['Vier', 20, 24]]);
    assert.deepEqual(sentences('Node.js werkt.\nKop zonder punt\nEinde…'), [['Node.js werkt.', 0, 14], ['Kop zonder punt', 15, 30], ['Einde…', 31, 37]]);
    assert.deepEqual(sentences('Meer?nee. Goed.'), [['Meer?nee.', 0, 9], ['Goed.', 10, 15]]);
  });
});

describe('runs of hyphens and apostrophes inside a word', () => {
  for (const sign of ['-', "'", '’']) {
    it(`${sign} x 200,000 in the token, prose, second-look, and protected-name layers`, async () => {
      await inTime(['tokenize.ts', 'prose.ts'], `
        const text = 'a' + ${JSON.stringify(sign)}.repeat(200_000) + 'b';
        if (m.extractWords(text).length !== 1 || m.wordTokens(text).length !== 1) throw new Error('one word expected');`);
      if (sign === '’') return; // same patterns as ', but hunspell itself needs seconds for a word with that many
      await inTime(['protected-forms.ts', 'dutch-accept.ts'], `
        const run = ${JSON.stringify(sign)}.repeat(200_000);
        await m.protectedForms('Voltiq-a' + run + 'b', ['Voltiq'], 'nl');
        await m.reviewDutchWords('kapott' + run + 'b', [{ word: 'kapott' + run + 'b', clean: 'kapott', index: 0 }]);`, 4000);
    });
  }

  it('the nominalization count reads a hyphenated run once', async () => {
    assert.equal(await inTime(['b1rules.ts'], `return m.findNominalizations('a-'.repeat(100_000), 1).total`), 0);
    assert.deepEqual(findNominalizations('Mens-heid, de verwerking- en re-integratie.', 6).top.map((t) => [t.word, t.firstIndex]), [['mens-heid', 0], ['re-integratie', 29], ['verwerking', 14]]);
  });

  it('keeps the tokens of ordinary text', async () => {
    const text = "'s morgens koel-vries- 'huis' auto's'' -- e-mail-- rock-’n-roll";
    assert.deepEqual(extractWords(text).map((t) => [t.clean, t.index]), [['morgens', 3], ['koel-vries', 11], ['huis', 24], ["auto's", 30], ['e-mail', 42], ['rock-’n-roll', 51]]);
    assert.deepEqual(wordTokens(text).map((t) => t.clean), ['s', 'morgens', 'koel-vries', 'huis', "auto's", 'e-mail', 'rock-’n-roll']);
    const { spans } = await protectedForms("Voltiq-dak'' en Voltiq-dakk", ['Voltiq'], 'nl');
    assert.deepEqual(spans, [[0, 6], [0, 12], [16, 22]]);
    const suspended = 'annulerings- en reisverzekering';
    assert.deepEqual((await reviewDutchWords(suspended, extractWords(suspended))).unknown, []);
  });
});

describe('masks', () => {
  const MB2 = 2 * 1024 * 1024;
  for (const [name, code] of [
    ['lines that end in CR only', `'a\\r'.repeat(${MB2 / 2})`],
    ['open link labels with CR', `'[a\\r'.repeat(${Math.floor(MB2 / 3)})`],
    ['one run of backticks and a tail as long', `'a' + '\`'.repeat(${MB2 / 2}) + 'b'.repeat(${MB2 / 2})`],
    ['opening tags without an end', `'<i '.repeat(${Math.floor(MB2 / 3)}) + '>'`],
  ]) {
    it(`2 MiB of ${name}`, () => inTime(['dutch-spelling.ts'], `if (m.protectText(${code}, []).length < ${MB2 - 3}) throw new Error('length changed');`, 4000));
  }

  it('masks the same parts of ordinary markup', () => {
    const shown = (t: string) => protectText(t, []).replace(/\0+/g, '#');
    assert.equal(shown('Kop\n===\ntekst\r\nKop twee\r\n---\r\nna'), '#\n#\ntekst\r\n#\r\n#\r\nna');
    assert.equal(shown('a `code` b ``x y`` c'), 'a # b # c');
    assert.equal(shown('[id]: https://a.be "titel"\nna'), '#\nna');
    assert.equal(shown('<i title="<em>">schuin</i> en <em>nadruk</em> en <b>vet</b>'), '# en # en #vet#');
    assert.equal(shown('een\rtwee\rdrie'), 'een\rtwee\rdrie');
  });
});

describe('combining marks', () => {
  const marks = `'a' + '\\u0301'.repeat(200_000) + '\\u0323'.repeat(200_000)`;
  it('a word with 400,000 marks does not reach the sort of NFC', () => inTime(
    ['tokenize.ts', 'prose.ts', 'syllables-fi.ts', 'frequency.ts', 'lexicon-fr.ts', 'voikko.ts', 'noun-string-fi.ts', 'name-compound-fi.ts', 'dutch-accept.ts'], `
    const word = ${marks};
    m.extractWords(word); m.wordTokens(word); m.countSyllablesFi(word); m.getZipf(word, 'fr'); m.getZipf(word, 'fi'); m.lookupFrenchWord(word);
    m.canSendToVoikko(word); m.nounStringPairs('talo ' + word + ' talo'); m.nameCandidates('Voltiq ' + word); await m.reviewDutchWord(word);`, 4000));

  it('composes decomposed text, up to 30 marks in a row', () => {
    const nfd = 'één reünie, Ångström'.normalize('NFD');
    assert.deepEqual(extractWords(nfd).map((t) => t.clean), ['één', 'reünie', 'Ångström']);
    assert.deepEqual(analyzeProse(nfd, 'nl').sentences[0].words.map((w) => w.clean), ['één', 'reünie', 'ångström']);
    const word = (n: number) => `e${'\u0323\u0301'.repeat(n / 2)}`;
    assert.equal(nfc(word(30)), word(30).normalize('NFC'));
    assert.equal(nfc(word(32)), word(32));
  });

  it('no module sorts marks on its own: nfc() is the only way to NFC', () => {
    const src = path.resolve(__dirname, '../src');
    const direct = readdirSync(src).filter((f) => f !== 'nfc.ts' && /\.normalize\(\s*(?:\)|['"]NFK?C)/.test(readFileSync(path.join(src, f), 'utf8')));
    assert.deepEqual(direct, []);
  });
});
