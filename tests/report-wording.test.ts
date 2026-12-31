// The reports say what they prove: an unknown word is no verdict, and every class
// on the "Not checked:" line really is unchecked. An issue that adds a rule for a
// class moves its example to a positive test and shortens the line.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const client = new Client({ name: 'report-wording-test', version: '1.0.0' });

async function call(tool: string, args: Record<string, unknown>): Promise<string> {
  const result = await client.callTool({ name: tool, arguments: args });
  const out = (result.content as Array<{ text?: string }>).map((item) => item.text).join('\n');
  assert.ok(!result.isError, out);
  return out;
}

const UNCHECKED: Array<[tool: string, args: Record<string, unknown>, classes: Array<[name: RegExp, example: string]>]> = [
  ['check_dutch_text', {}, [
    [/verb endings/, 'Hij word boos.'],
    [/agreement/, 'De bedrijf groeit.'],
    [/missing or doubled words/, 'Wij helpen graag bij kiezen van een dak.'],
    [/missing or doubled words/, 'Ons team team helpt.'],
    [/separated compounds/, 'Wij bewaren de klant gegevens veilig.'],
  ]],
  ['check_us_english_text', {}, [
    [/grammar/, 'He have two bikes.'],
    [/a\/an/, 'This is a apple.'],
    [/its\/it's/, 'Its a good day.'],
    [/missing or doubled words/, 'We help you with choice of a roof.'],
    [/doubled words/, 'The the end.'],
  ]],
  ['check_french_text', { grammar: 'off' }, [
    [/agreement/, 'Les maison sont belles.'],
    [/conjugation/, 'Nous allez au marché.'],
    [/a\/à/, 'Il va a Paris.'],
    [/missing words/, 'Nous aidons au choix toit.'],
  ]],
  ['check_finnish_text', { grammar: 'off' }, [
    [/grammar/, 'Minä olet täällä.'],
    [/missing words/, 'Me autamme katon.'],
  ]],
];

describe('report wording', { timeout: 60000 }, () => {
  before(async () => {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      env: {
        ...(process.env as Record<string, string>),
        LANGUAGE_MCP_VOIKKO_BIN_DIR: path.resolve(__dirname, 'helpers', 'fake-voikko'),
      },
      stderr: 'pipe',
    }));
  });
  after(async () => { await client.close(); });

  it('names the classes that are not checked, in every language', async () => {
    for (const [tool, args, classes] of UNCHECKED) {
      for (const [name, text] of classes) {
        const out = await call(tool, { ...args, text });
        assert.match(out, /^OK: /m, `${text}: now covered? Update the "Not checked:" line.\n${out}`);
        assert.match(/^Not checked: .*$/m.exec(out)?.[0] ?? '', name, out);
      }
    }
  });

  it('tells in the Dutch group heading not to rewrite a correct word', async () => {
    const out = await call('check_dutch_text', { text: 'Wij bellen Qzxva.' });
    assert.match(out, /^Other unknown words \(1, mostly correct; check quickly, do not rewrite a correct word; .*\):$/m);
  });

  it('gives the other languages the same heading above unknown words', async () => {
    const headings = new Set<string>();
    for (const tool of ['check_us_english_text', 'check_french_text', 'check_finnish_text']) {
      headings.add(/^Unknown words .*$/m.exec(await call(tool, { text: 'Qzxva.' }))?.[0] ?? tool);
    }
    assert.equal(headings.size, 1, [...headings].join('\n'));
    assert.match([...headings][0], /do not rewrite a correct word/);
  });

  it('validate tools do not call a word wrong because the dictionary lacks it', async () => {
    for (const lang of ['dutch', 'us_english', 'french', 'finnish']) {
      const out = await call(`validate_${lang}_word`, { word: 'qzxva' });
      assert.match(out, /^"qzxva" is not in the dictionary\. That is not proof of an error/);
      assert.doesNotMatch(out, /NOT correct/);
    }
  });
});
