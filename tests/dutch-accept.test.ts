import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { reviewDutchWords } from '../src/dutch-accept';
import { extractWords } from '../src/tokenize';

const client = new Client({ name: 'dutch-accept-test', version: '1.0.0' });

async function call(tool: string, args: Record<string, unknown>): Promise<string> {
  const result = await client.callTool({ name: tool, arguments: args });
  const out = (result.content as Array<{ text?: string }>).map((item) => item.text).join('\n');
  assert.ok(!result.isError, out);
  return out;
}
const check = (text: string, protected_terms?: string[]) =>
  call('check_dutch_text', { text, ...(protected_terms ? { protected_terms } : {}) });

/** Reported spelling words, from the "- word → ..." lines. */
const reported = (out: string) => [...out.matchAll(/^- (?!\[)(.+?)(?: \[\d+x\])? → /gm)].map((m) => m[1]).sort();

/** Every good sentence is silent; every bad sentence reports exactly its word. */
async function rule(good: string[], bad: Array<[sentence: string, word: string]>) {
  const quiet = await check(good.join('\n'));
  assert.deepEqual(reported(quiet), [], quiet);
  for (const [sentence, word] of bad) {
    const loud = await check(sentence);
    assert.deepEqual(reported(loud), [word], `${sentence}\n${loud}`);
  }
}

describe('correct Dutch forms the dictionary check used to report', { timeout: 120000 }, () => {
  before(async () => {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      stderr: 'pipe',
    }));
  });
  after(async () => { await client.close(); });

  it('accent left off a capital', async () => {
    await rule(
      ['Eén fiets is genoeg.', 'Eénmalig betaal je.', 'Eénjarige planten bloeien.', 'Eénrichtingsverkeer geldt hier.', 'Eénduidig is dat niet.', 'Daar staat Eén boom.'],
      [['Eeén fiets.', 'Eeén'], ['Eénn boom.', 'Eénn'], ['Wij zien eén boom.', 'eén'], ['Eénvormig is het.', 'Eénvormig'], ['Eénfietz staat hier.', 'Eénfietz']],
    );
    assert.doesNotMatch(await check('Eén fiets.'), /Één/);
  });

  it('abbreviation with its dot', async () => {
    await rule(
      ['Dat is excl. btw.', 'Neem bijv. de trein.', 'Dat kost tien euro incl.', 'Zie resp. de bijlage.', 'Kom evt. later.', 'Fruit, groenten enz.', 'Excl. btw is dat.'],
      [['Dat is excll. btw.', 'excll'], ['Ik zie een fietz.', 'fietz'], ['Dat is excl btw.', 'excl'], ['Neem bijv de trein.', 'bijv'], ['Zie blzz. vier.', 'blzz']],
    );
  });

  it('digits before the word', async () => {
    await rule(
      ['Een 3D-illustratie.', 'Een 24-uurs economie.', 'Een 2-persoons tafel.', 'Een 10-jarig kind.', 'Een 4K-scherm.', 'Een 3-daagse reis.', 'Een 2-persoonsbed.'],
      [['Een 3D-ilustratie.', '3D-ilustratie'], ['Een 24-uurz dienst.', '24-uurz'], ['Een 2-persoonz tafel.', '2-persoonz'], ['Een 4K-schermm.', '4K-schermm'], ['Een 3D-x.', '3D-x'],
        ['Een 3D-klassefoto.', 'klassefoto'], ['Een 4K-account-manager.', '4K-account-manager']],
    );
    assert.match(await check('Een 3D-ilustratie.'), /3D-ilustratie → 3D-illustratie \(position 4\)/);
  });

  it('suspended hyphen', async () => {
    await rule(
      ['Een annulerings- en reisverzekering.', 'De beveiligings- en bewakingscamera.', 'Het scholings- en opleidingsplan.', 'Onze arbeids- en loonvoorwaarden.', 'De herstellings-, onderhouds- en ontwikkelingskosten.', 'Een verwarmings- of koelinstallatie.', 'De in- en uitgang, een voor- of nadeel.', 'Zonnepanelen en -boilers.', 'Annulerings- en bijstandsverzekering.'],
      [['Een annulerins- en reisverzekering.', 'annulerins'], ['Een annulerings- en de.', 'annulerings'], ['De annulerings en reisverzekering.', 'annulerings'], ['Een beveiligings- en zo.', 'beveiligings'], ['Een scholings-. Het opleidingsplan.', 'scholings'], ['De arbeids- en de en de en de en de loonvoorwaarden.', 'arbeids'], ['Een ambulanc- en brandweerwagen hier.', 'ambulanc'],
        // Listed as wrong in the dictionary, but accepted inside a compound.
        ['Een onderdrukd- en reisverzekering.', 'onderdrukd'], ['Tweepersoonssuites en -persoonskamers.', 'persoonskamers']],
    );
  });

  it('file names', async () => {
    await rule(
      ['Zie photo.jpg hier.', 'Open robots.txt nu.', 'Lees de-xqzt-gids.pdf eens.', 'Staat in img/qzx_foto.WEBP klaar.', 'Zie ../assets/hdr.xqzt.svg nu.', 'Start xqzt.php dan.', 'Een vidz.mp4, een xqzt.docx.'],
      [['Het is klaar.Hett is zo.', 'Hett'], ['Zie qzxv.Zie nu.', 'qzxv'], ['Alles klaar.Zipp.', 'Zipp'], ['Zie bqzk hier.', 'bqzk'], ['Alles is klaar.Vrzk dan.', 'Vrzk']],
    );
    // An extension outside the list is not a file name.
    assert.deepEqual(reported(await check('Zie photoz.jpgx hier.')), ['jpgx', 'photoz']);
  });

  it('a capital at the start of a sentence, heading, or list item', async () => {
    await rule(
      ['Oktober is nat.', '# Januari', '- Juni wordt warm.', '1. September begint.', '“November was koud.”', '(December ook.)', '## 2. Maart', 'Het regent. Februari is kort.', '> * Oktober', 'Zie ca. tien fietsen. Juni komt.', 'a) Oktober is nat.', '<h2>Oktober</h2>', '☀️ Oktober is nat.'],
      [['Wij komen op Oktober.', 'Oktober'], ['Dat is ca. Januari.', 'Januari'], ['Het is nu Juni.', 'Juni'], ['Kom in 3 September.', 'September'], ['Wij zien, Novembr is koud.', 'Novembr'], ['Ijzer is sterk.', 'Ijzer']],
    );
  });

  it('initialism and hyphen', async () => {
    await rule(
      ['Onze AI-agent werkt.', 'De CO2-uitstoot daalt.', 'Een HR-afdeling.', 'Het MKB-bedrijf groeit.', 'Een HR-medewerker.', 'Een AI-toepassing.', 'Een chatbot-AI helpt.'],
      [['Een AI-agnet.', 'AI-agnet'], ['Een AI-Agent.', 'AI-Agent'], ['Een HR-SaaS.', 'HR-SaaS'], ['Een A-agnet.', 'A-agnet'], ['Een AI-x.', 'AI-x'], ['Een Ai-agent.', 'Ai-agent'], ['De AI-agents.', 'AI-agents']],
    );
  });

  it('keeps positions in a later sentence, with a soft hyphen and NFD text', async () => {
    const text = 'Eén fiets is genoeg. Daarna komt een 3D-ilustratie op Oktober. Tot slot een AI-agnet.';
    const out = await check(text);
    for (const word of ['3D-ilustratie', 'Oktober', 'AI-agnet']) {
      assert.match(out, new RegExp(`- ${word} → .*\\(position ${text.indexOf(word)}\\)`), out);
    }
    assert.match(out, /3 unknown words/);
    const odd = 'E\u00e9n AI-\u00adagent, excl\u00ad. btw en een 3D-il\u00adlustratie.'.normalize('NFD');
    assert.deepEqual(reported(await check(odd)), []);
    const soft = 'Een 3D-il\u00adustratie.';
    assert.match(await check(soft), /3D-ilustratie → 3D-illustratie \(position 4\)/);
  });

  it('keeps protected terms working and counts accepted words as checked', async () => {
    const out = await check('Eén Qzxv-dak voor Oktobra.', ['Qzxv']);
    assert.deepEqual(reported(out), ['Oktobra'], out);
    assert.match(out, /3 words checked, 1 unknown words\./);
    assert.match(out, /1 words skipped inside protected terms/);
  });

  it('validate_dutch_word', async () => {
    const validate = (word: string) => call('validate_dutch_word', { word });
    for (const word of ['Eén', 'Eénmalig', 'AI-agent', '3D-illustratie', 'CO2-uitstoot', '24-uurs']) {
      assert.equal(await validate(word), `"${word}" is spelled correctly.`);
    }
    assert.equal(await validate('Oktober'), '"Oktober" is written with a lowercase letter: oktober. A capital is correct only at the start of a sentence.');
    // The Dutch second look stays out of the other languages.
    for (const word of ['Traffic', 'Eén', '3D-illustratie']) {
      assert.match(await call('validate_french_word', { word }), /is not in the dictionary\./, word);
    }
    for (const word of ['Ijzer', 'AI-agnet', 'excll.', 'excl', 'eén', '3D-ilustratie', 'Oktobr', 'photo.jpg']) {
      assert.match(await validate(word), /is not in the dictionary\./, word);
    }
  });

  it('stays fast on 200,000 characters of unknown words and on one long hyphenated word', async () => {
    const letters = 'bcdfghjklmnpqrstvwxz';
    const word = (i: number) => `q${letters[i % 20]}${letters[(i / 20 | 0) % 20]}${letters[(i / 400 | 0) % 20]}${letters[(i / 8000 | 0) % 20]}`;
    const units: Array<(i: number) => string> = [
      (i) => `${word(i)} `,
      (i) => `${word(i)}- en ${word(i + 7)}verzekering. `,
      (i) => `3D-${word(i)}.jpx Oktober `,
    ];
    const repeated = `qzx- en ${`${'abcdefghij'.repeat(6)} `.repeat(3)}`.repeat(1100).slice(0, 200_000);
    const long = [repeated, `Qzxv-${'a-'.repeat(100_000)}`, `${'qzx-'.repeat(30_000)} en verzekering.`, `3${'a1'.repeat(90_000)}`, `${'a.'.repeat(90_000)}jpx`];
    // Straight to the module: in the tool, hunspell's suggestions (capped, same as before) dominate the time.
    for (const unit of units) {
      let text = '';
      for (let i = 0; text.length < 200_000; i++) text += unit(i);
      const start = performance.now();
      await reviewDutchWords(text, extractWords(text, 20_000));
      assert.ok(performance.now() - start < 5000, `${text.slice(0, 20)}: ${Math.round(performance.now() - start)} ms`);
    }
    for (const text of long) {
      const start = performance.now();
      const result = await client.callTool({ name: 'check_dutch_text', arguments: { text } });
      assert.ok((result.content as Array<{ text?: string }>)[0].text?.startsWith('Dutch spell check'), text.slice(0, 40));
      assert.ok(performance.now() - start < 10000, `${text.slice(0, 20)}: ${Math.round(performance.now() - start)} ms`);
    }
  });

  it('leaves the shared tokenizer unchanged for the other languages', () => {
    const words = (text: string) => extractWords(text).map((t) => t.clean);
    assert.deepEqual(words('The 3D-printer costs 10 excl. VAT in October.'), ['The', 'D-printer', 'costs', 'excl', 'in', 'October']);
    assert.deepEqual(words("L'agent IA coûte 3D-euros excl. TVA."), ["L'agent", 'IA', 'coûte', 'D-euros', 'excl', 'TVA'].filter((w) => w !== 'IA' && w !== 'TVA'));
    assert.deepEqual(words('Lue robots.txt ja 24-vuotias EU:n asia.'), ['Lue', 'robots', 'txt', 'ja', 'vuotias', 'asia']);
  });
});
