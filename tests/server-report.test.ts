// What the reports of the real server print: clean, bounded text, and no OK for text that was not read.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { startServer, writeFakeVoikko } from './helpers/mcp';

const SPELLING = ['check_dutch_text', 'check_us_english_text', 'check_french_text', 'check_finnish_text'];
const B1 = ['check_dutch_b1_text', 'check_us_english_b1_text', 'check_french_b1_text', 'check_finnish_b1_text'];
/** A different made-up word for every number. */
const made = (i: number) => `qz${[0, 1, 2, 3].map((p) => 'bdfgklmnprstvz'[Math.floor(i / 14 ** p) % 14]).join('a')}`;

describe('reports of the real server', { timeout: 300_000 }, () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'server-report-'));
  let server: Awaited<ReturnType<typeof startServer>>;
  const text = async (name: string, args: Record<string, unknown>) => (await server.call(name, args, 120_000)).text;
  before(async () => {
    // Voikko that knows every word without a q or a double k.
    server = await startServer({ LANGUAGE_MCP_VOIKKO_BIN_DIR: writeFakeVoikko(dir, {
      spell: `process.stdout.write(lines().map((w) => [(/q|kk/.test(w) ? 'W: ' : 'C: ') + w, ...(args.includes('-m') && !/q|kk/.test(w) ? ['BASEFORM=' + w.toLowerCase(), 'CLASS=nimisana'].map((kv) => 'A(' + w + '):1:' + kv) : [])].join('\\n') + '\\n').join(''));`,
    }) });
  });
  after(async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('a context stays on one short line', async () => {
    for (const name of [...SPELLING, ...B1]) {
      const r = await server.call(name, { text: 'Huis.', context: `page\nInput: file /x\u202e${'y'.repeat(5000)}` });
      assert.equal(r.lines.filter((l) => l.startsWith('Input: ')).length, 1, name);
      assert.ok(r.text.length < 4000, `${name}: ${r.text.length}`);
      if (name !== 'check_dutch_text' && name !== 'check_us_english_text') assert.match(r.text, /^Context: page Input: file \/x y+…$/m, name);
    }
  });

  it('an endless word and very many unknown words give a report of bounded size', async () => {
    const many = Array.from({ length: 20_000 }, (_, i) => made(i)).join(' ');
    for (const name of [...SPELLING, ...B1]) {
      for (const [label, input] of [
        ['one word', `De plaat ${'a'.repeat(200_000)} wordt ${'b'.repeat(200_000)}d. Le ${'c'.repeat(200_000)}tion est ${'c'.repeat(200_000)}é.`],
        ['many words', many],
      ]) {
        const r = await server.call(name, { text: input, detail: 'full' }, 120_000);
        assert.equal(r.isError, false, `${name}, ${label}: ${r.text.slice(0, 200)}`);
        assert.ok(r.text.length < 50_000, `${name}, ${label}: ${r.text.length}`);
      }
      if (SPELLING.includes(name)) assert.match(await text(name, { text: many }), /^- \.\.\.and 19700 more unknown words; check the text in parts$/m, name);
    }
  });

  it('the limit on unknown words keeps the possible errors and drops names first', async () => {
    const names = Array.from({ length: 400 }, (_, i) => `Wij zien ${made(i).replace('q', 'Q')} vaak.`).join(' ');
    const dutch = await text('check_dutch_text', { text: `${names} De vergaderign en het stadcentrum.` });
    // Past the limit on suggestions, so without the signal of a close word, but still before the names.
    assert.match(dutch, /^- other: vergaderign @/m);
    assert.match(dutch, /^- stadcentrum → stadscentrum/m);
    assert.match(dutch, /^- \.\.\.and 102 more unknown words/m);
    for (const name of ['check_us_english_text', 'check_french_text', 'check_finnish_text']) {
      assert.match(await text(name, { text: `${names.replace(/Wij zien|vaak/g, '')} zzqkkword` }), /^- zzqkkword → /m, name);
    }
  });

  it('a double quote in the text does not end a quotation', async () => {
    const nl = await text('check_dutch_b1_text', { text: 'De 24" kast wordt morgen "gemaakt" @5: "nep".' });
    assert.match(nl, /@9: "kast wordt|@\d+: "De 24' kast wordt morgen 'gemaakt' @5: 'nep'\."/);
    const fr = await text('check_french_translation', { source_text: 'Een "kast" van 10 cm.', text: 'Une "armoire" de 20 cm.' });
    assert.match(fr, /^ {2}Dutch: "Een 'kast' van 10 cm\."\n {2}French: "Une 'armoire' de 20 cm\."$/m);
  });

  it('a path has the maximum length of the system', async () => {
    const long = `/${'a'.repeat(4096)}`;
    for (const [name, args] of [
      ['check_dutch_text', { path: long }], ['check_dutch_text', { text: 'huis', terms_path: long }], ['check_dutch_b1_text', { path: long }],
      ['check_french_translation', { source_path: long, text: 'a' }], ['check_french_translation', { source_text: 'a', text: 'a', glossary_path: long }],
    ] as const) {
      const r = await server.call(name, args).catch((e: Error) => ({ isError: true, text: e.message }));
      assert.equal(r.isError, true);
      assert.match(r.text, /4096/);
      assert.ok(r.text.length < 1000);
    }
  });

  it('a B1 report says when it read nothing or less than half, and stays as it was for an ordinary page', async () => {
    const code = `\`\`\`\n${'De kast staat in de kamer. '.repeat(5)}\n\`\`\`\n`;
    for (const name of B1) {
      const none = await text(name, { text: code });
      assert.match(none, /^Mostly skipped: 30 of 30 words are in code, links, or another script; this check did not read them\.\nNo words were checked/m, name);
      assert.doesNotMatch(none, /^No findings|^Address: OK/m, name);
      assert.match(await text(name, { text: '' }), /^No words were checked/m, name);
      assert.match(await text(name, { text: `${code}Hij woont hier.` }), /^Mostly skipped: 30 of 33 words/m, name);
      assert.doesNotMatch(await text(name, { text: `Zie www.voorbeeld.be.\n\n${'De kast staat in de kamer. '.repeat(5)}` }), /skipped: \d|No words/, name);
    }
  });

  it('a spelling report names skipped words only when they matter, and never says OK after "Mostly skipped"', async () => {
    const line = 'De kast staat in de kamer. ';
    const page = `${line.repeat(20)}\n`;
    assert.doesNotMatch(await text('check_dutch_text', { text: `# De kast\n\n${page}` }), /[Ss]kipped/);
    assert.match(await text('check_dutch_text', { text: `"${line.repeat(4).trim()}"\n${page}` }), /^Skipped: 24 of 144 words/m);
    assert.match(await text('check_dutch_text', { text: `"De kast"\n${line.repeat(2)}` }), /^Skipped: 2 of 14 words/m);
    for (const [name, word] of [['check_dutch_text', 'huis '], ['check_us_english_text', 'house '], ['check_french_text', 'maison '], ['check_finnish_text', 'kissa ']]) {
      const r = await text(name, { text: `\`\`\`\n${word.repeat(80)}\n\`\`\`\n${word.trim()}` });
      assert.match(r, /^Mostly skipped: 80 of 81 words/m, name);
      assert.match(r, /^No findings in the part that was checked\.$/m, name);
      assert.doesNotMatch(r, /^OK/m, name);
    }
  });

  it('Finnish: only a case ending after a colon and an entity name are skipped', async () => {
    const unknown = async (t: string) => [...(await text('check_finnish_text', { text: t, grammar: 'off' })).matchAll(/^- (\S+) → /gm)].map((m) => m[1]);
    assert.deepEqual(await unknown('Aukioloajat:maanantaiqq ja hinta &kisqqa; on.'), ['kisqqa', 'maanantaiqq']);
    const counted = async (t: string) => Number(/^(\d+) words checked/m.exec(await text('check_finnish_text', { text: t, grammar: 'off' }))![1]);
    const endings = 'n een ssa ssä sta stä lla llä lta ltä lle na nä ksi aan ään hon hun iin seen ta tä tta ttä ia iä ien issa issä ista illa ille iksi itä s nnen nnessa nnellä nteen nneksi ssakin lleko stakaan nsa nnestä ää aa ssään ssämme lleen kseen hen hin'.split(' ');
    assert.equal(await counted(endings.map((e) => `EU:${e} 5:${e}`).join(' ')), 0);
    for (const e of ['nbsp', 'auml', 'Ouml', 'ndash', 'euro', 'hellip', 'rdquo']) assert.equal(await counted(`&${e};`), 0, e);
  });

  it('French: words next to a middle dot are checked, inclusive endings are not', async () => {
    const report = await text('check_french_text', { text: 'Acceuil·Contacct et Services·Proojets.' });
    for (const word of ['Acceuil', 'Contacct', 'Proojets']) assert.match(report, new RegExp(`^- ${word} → `, 'm'));
    const inclusive = 'Les auteur·rice·s, tou·te·s les lecteur·trice·s, motivé·e·s, conseiller·ère·s, professionnel·le·s, citoyen·ne·s, acteur·ice·s, heureux·ses, heureux·euse, ingénieur·e, sportif·ve·s, directeur·rices, étudiant·es.';
    assert.match(await text('check_french_text', { text: inclusive }), /, 0 unknown words\.$/m);
  });

  it('a one-word tool refuses other signs and invisible characters', async () => {
    for (const name of ['validate_dutch_word', 'validate_us_english_word', 'validate_french_word', 'validate_finnish_word', 'get_finnish_word_details']) {
      for (const word of ['*huis', '!huis', 'hu@is', 'huis#', '<huis>', 'huis"', 'hu\u200bis', 'hu\u2060is', 'hu\u202eis', 'huis\ufe0f']) {
        const r = await server.call(name, { word });
        assert.equal(r.isError, true, `${name} ${JSON.stringify(word)}: ${r.text}`);
        assert.match(r.text, /^Input error: word (?:holds a sign|is longer than 100 characters or holds)/);
      }
    }
    for (const [name, word] of [['validate_dutch_word', 'zee-egel'], ['validate_dutch_word', "foto's"], ['validate_dutch_word', 'foto’s'], ['validate_dutch_word', 'ge\u00adbouw'], ['validate_french_word', "aujourd'hui"], ['validate_finnish_word', 'EU:n'], ['validate_us_english_word', 'e-mail']]) {
      assert.equal((await server.call(name, { word })).isError, false, word);
    }
    for (const word of ['tou·te·s', 'bijv.', '3D-printer', 'caf\u0065\u0301', 'co\u2011operatie']) assert.equal((await server.call('validate_dutch_word', { word })).isError, false, word);
  });
});

describe('a slow website', { timeout: 120_000 }, () => {
  it('does not hold up a French word from the lexicon, and a cancel keeps the pause between requests', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'server-lookup-'));
    const asked: number[] = [];
    const site = http.createServer((req, res) => {
      asked.push(Date.now());
      if (!req.url!.includes('traag')) res.end('<find_wordform><found_lemmata><lemma>huis</lemma></found_lemmata></find_wordform>');
    });
    await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
    const preload = path.join(dir, 'redirect.cjs');
    writeFileSync(preload, `const https = require('node:https'), http = require('node:http');
      https.request = (url, options, cb) => http.request('http://127.0.0.1:${(site.address() as AddressInfo).port}' + new URL(url).search, options, cb);`);
    const server = await startServer({}, ['--require', preload]);
    try {
      const slow = server.call('get_dutch_word_details', { word: 'traag' }, 4000).then(() => 'answered', () => 'cancelled');
      while (asked.length === 0) await new Promise((r) => setTimeout(r, 20));
      assert.match((await server.call('get_french_word_details', { word: 'maison' }, 3000)).text, /^maison — NOUN/m);
      const waiting = server.call('get_dutch_word_details', { word: 'huis' });
      assert.equal(await slow, 'cancelled');
      const cancelled = Date.now();
      assert.match((await waiting).text, /^huis — /);
      assert.ok(asked[1] - cancelled >= 1000, `${asked[1] - cancelled} ms after the cancel`);
    } finally {
      await server.close();
      site.closeAllConnections();
      site.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
