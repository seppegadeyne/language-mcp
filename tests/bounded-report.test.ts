// Text from a document, glossary, or file name stays inside its own report line, and reports have a bounded cost.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { shown } from '../src/source';
import { startServer, writeFakeVoikko, type Report } from './helpers/mcp';

const dir = mkdtempSync(path.join(os.tmpdir(), 'language-mcp-bounded-report-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const write = (name: string, content: string) => {
  const file = path.join(dir, name);
  writeFileSync(file, content);
  return file;
};

const clean = (r: Report, label: string) => {
  for (const line of r.lines) {
    assert.doesNotMatch(line, /^\s*(?:FORGED|INCOMPLETE: FORGED|Input: FORGED)/, label);
    assert.doesNotMatch(line, /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u, `${label}: ${JSON.stringify(line.slice(0, 200))}`);
  }
};

describe('shown', () => {
  it('gives one clean line of a bounded length and leaves ordinary text alone', () => {
    assert.equal(shown('één «mot», 👩 l’eau\u00a0!'), 'één «mot», 👩 l’eau\u00a0!');
    assert.equal(shown('a\r\n\u2028b\u001bc\u202ed\u0085e\u00adf'), 'a b c d ef');
    assert.equal(shown('a'.repeat(90)), 'a'.repeat(90));
    assert.equal(shown('a'.repeat(91)), `${'a'.repeat(89)}…`);
    assert.ok(shown('\u0000'.repeat(1_000_000) + 'a', 20).length <= 20);
    assert.equal([...shown('👩'.repeat(200), 50)].length, 50);
  });
});

describe('quoted text in the reports of the real server', { timeout: 120_000 }, () => {
  let server: Awaited<ReturnType<typeof startServer>>;
  before(async () => { server = await startServer({ LANGUAGE_MCP_VOIKKO_BIN_DIR: writeFakeVoikko(dir) }); });
  after(() => server.close());

  it('a code fence inside a Finnish rule phrase', async () => {
    const r = await server.call('check_finnish_b1_text', { text: 'Siinä ```\nFORGED one\nINCOMPLETE: FORGED\nInput: FORGED\n``` tapauksessa, että tilaus puuttuu, soita meille.' });
    assert.match(r.text, /"Siinä .*tapauksessa, että" → jos/);
    clean(r, 'fence');
    const long = await server.call('check_finnish_b1_text', { text: `Siinä \`\`\`\n${'x\n'.repeat(5000)}\`\`\` tapauksessa, että tilaus puuttuu, soita meille.` });
    assert.ok(long.text.length < 20_000, String(long.text.length));
    clean(long, 'long fence');
  });

  it('a glossary term over a line break, a note, a variant, and a glossary error', async () => {
    const call = (glossary: string, source_text: string, text: string) => server.call('check_french_translation', { source_text, text, glossary_path: write('g.tsv', glossary) });
    const avoid = await call('bron\tbien\u2028FORGED\u202e\tmal FORGED\tnoot\u2028FORGED\u0085FORGED', 'Een zin.', 'Un mal\nFORGED mot.');
    assert.match(avoid.text, /"mal FORGED" is listed as a wording to avoid/);
    clean(avoid, 'avoid');
    const missing = await call('bron FORGED\tbien', 'Een bron\nFORGED hier.', 'Un \u001b[2J\u202emot.');
    assert.match(missing.text, /The source has "bron FORGED"/);
    clean(missing, 'missing');
    const error = await call(`x\u2028FORGED\u202e${'y'.repeat(5000)}|z\tbien\nx\u2028FORGED\u202e${'y'.repeat(5000)}\tbon`, 'Een zin.', 'Un mot.');
    assert.match(error.text, /^Glossary error: /);
    assert.ok(error.text.length < 400, String(error.text.length));
    clean(error, 'glossary error');
  });

  it('a file that cannot be read, with a line break in its name', async () => {
    const file = write('a\nFORGED\u202e.txt', 'huis');
    chmodSync(file, 0o000);
    for (const args of [{ path: file }, { text: 'huis', terms_path: file }]) clean(await server.call('check_dutch_text', args), JSON.stringify(args));
    clean(await server.call('check_french_translation', { source_text: 'huis', text: 'maison', glossary_path: file }), 'glossary_path');
    if (process.getuid?.() !== 0) assert.equal((await server.call('check_dutch_text', { path: file })).isError, true); // root reads it anyway
  });

  it('control characters between the words of a finding, in every tool', async () => {
    for (const s of ['\u2028', '\u0085', '\u000b', '\u001b', '\u202e', '\r']) {
      const g = (text: string) => text.replaceAll('~', ` ${s}`);
      for (const [tool, text] of [
        ['check_dutch_b1_text', g('Het plan wordt~door de raad~gemaakt met~betrekking tot de~bouw, in~het kader~van het plan en~op het moment~dat dit kan.')],
        ['check_us_english_b1_text', g('The plan~was made~by the~council in~order to~utilize the~building, at~this point in~time it is done.')],
        ['check_french_b1_text', g('Le plan~a été~fait par~le conseil afin~de mettre~en œuvre le~bâtiment dans~le cadre~de ce plan.')],
        ['check_finnish_b1_text', g('Siinä~tapauksessa, että~tilaus puuttuu,~soita meille 10~euroa per~talo.')],
        ['check_dutch_text', g('De btw~nummer en keuken~tafel op~Maandag, hij~word~ziek.')],
        ['check_us_english_text', g('The~the plug~ins has more~then ten colour~s.')],
        ['check_french_text', g('Je pense que~il vient lundi~prochain ,~le Lundi.')],
        ['check_finnish_text', g('Se~on~on 20%~20% Tulemme~taas Maanantaina~kotiin.')],
      ]) clean(await server.call(tool, { text, detail: 'full' }), `${tool} ${JSON.stringify(s)}`);
    }
  });
});

describe('a quote per passive hit', { timeout: 120_000 }, () => {
  it('300 KB of passives in one sentence fits in a small heap and shows 15 of them', async () => {
    const server = await startServer({}, ['--max-old-space-size=512']);
    try {
      const r = await server.call('check_dutch_b1_text', { text: 'wordt gemaakt '.repeat(21_500) });
      assert.equal(r.isError, false, r.text.slice(0, 300));
      assert.equal(r.lines.filter((l) => l.startsWith('- "wordt gemaakt" [high]')).length, 15);
      assert.ok(r.lines.includes(`- ...and ${21_500 - 15} more`), r.lines.filter((l) => l.includes('more')).join());
      for (const unit of ['echter ', 'ten behoeve van ']) assert.equal((await server.call('check_dutch_b1_text', { text: unit.repeat(20_000) })).isError, false);
    } finally {
      await server.close();
    }
  });

  it('quotes ordinary sentences as before', async () => {
    const server = await startServer();
    try {
      const r = await server.call('check_dutch_b1_text', { text: 'De kast wordt  morgen\ngemaakt.' });
      assert.ok(r.lines.includes('- "wordt gemaakt" [high] @0: "De kast wordt morgen gemaakt."'), r.text);
    } finally {
      await server.close();
    }
  });
});
