// What the server accepts: paths, inline text, words, and answers from websites.
import { after, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { lookupWiktionaryFr } from '../src/lexicon-fr';
import { MolexClient } from '../src/molex';
import { MAX_FILE_BYTES, resolveInput, singleWord } from '../src/source';

const dir = mkdtempSync(path.join(os.tmpdir(), 'language-mcp-input-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const messageOf = (args: Parameters<typeof resolveInput>[0], names?: [string, string]) =>
  resolveInput(args, names).then(() => 'accepted', (e: Error) => e.message);

/** A local website for the duration of `run`. */
async function withSite(handler: http.RequestListener, run: (url: string) => Promise<void>) {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

describe('LANGUAGE_MCP_ROOTS', () => {
  const root = path.join(dir, 'root');
  const outside = path.join(dir, 'outside');
  mkdirSync(root);
  mkdirSync(outside);
  writeFileSync(path.join(outside, 'real.txt'), 'huis');
  writeFileSync(path.join(root, 'in.txt'), 'huis');
  symlinkSync(path.join(outside, 'real.txt'), path.join(root, 'link-to-file'));
  symlinkSync(path.join(outside, 'none.txt'), path.join(root, 'link-to-nothing'));
  symlinkSync(outside, path.join(root, 'link-to-folder'));
  const withRoots = async (value: string, run: () => Promise<void>) => {
    const previous = process.env.LANGUAGE_MCP_ROOTS;
    process.env.LANGUAGE_MCP_ROOTS = value;
    try {
      await run();
    } finally {
      if (previous === undefined) delete process.env.LANGUAGE_MCP_ROOTS;
      else process.env.LANGUAGE_MCP_ROOTS = previous;
    }
  };

  it('gives one error text for every path outside, whether it exists or not', () => withRoots(root, async () => {
    const paths = [
      path.join(outside, 'real.txt'), path.join(outside, 'none.txt'), outside, path.join(outside, 'none', 'none.txt'),
      ...['link-to-file', 'link-to-nothing', 'link-to-folder', 'link-to-folder/real.txt', 'link-to-folder/none.txt'].map((p) => path.join(root, p)),
    ];
    const texts = new Set<string>();
    for (const p of paths) texts.add((await messageOf({ path: p })).replace(p, 'PATH'));
    assert.deepEqual([...texts], ['file not found or not readable, or outside the folders allowed by LANGUAGE_MCP_ROOTS: PATH']);
    assert.equal(await messageOf({ path: path.join(root, 'in.txt') }), 'accepted');
  }));

  it('refuses a relative folder', async () => {
    for (const value of ['root', `${root}${path.delimiter}./x`, '~/texts']) {
      await withRoots(value, async () => assert.match(await messageOf({ path: path.join(root, 'in.txt') }), /relative entry; use absolute paths/));
    }
  });
});

describe('inline text and words', () => {
  it('limits inline text in UTF-8 bytes, like a file', async () => {
    assert.equal(await messageOf({ text: 'a'.repeat(MAX_FILE_BYTES) }), 'accepted');
    assert.match(await messageOf({ text: 'a'.repeat(MAX_FILE_BYTES + 1) }), /^text is larger than 2097152 bytes; split it, or pass smaller files with path/);
    assert.match(await messageOf({ text: 'é'.repeat(MAX_FILE_BYTES / 2 + 1) }, ['source_text', 'source_path']), /^source_text is larger than .* with source_path/);
  });

  it('accepts one word and refuses what cannot be one', () => {
    for (const w of ['huis', 'pomme de terre', 'c’est-à-dire', 'zee\u00adman', 'e\u0301te\u0301', 'a'.repeat(100)]) assert.equal(singleWord(w), w);
    assert.equal(singleWord(' huis\n'), 'huis');
    for (const w of ['', '  ', 'huis\0typpo', 'a\nb', 'a\tb', 'a\u2028b', 'a\u0085b', 'a\ud800', 'a'.repeat(101)]) {
      assert.equal(singleWord(w), null, JSON.stringify(w));
    }
  });
});

describe('Wiktionnaire answers', () => {
  const PAGE = { parse: { wikitext: "== {{langue|fr}} ==\n=== {{S|nom|fr}} ===\n'''mot''' {{pron|mo|fr}} {{m}}\n" } };
  const asFetch = (f: (url: string, init: RequestInit) => Promise<Response>) => f as unknown as typeof fetch;
  const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

  it('follows a redirect on the same site only', async () => {
    const asked: string[] = [];
    const site = (location: string) => asFetch(async (url, init) => {
      asked.push(url);
      assert.equal(init.redirect, 'manual');
      return asked.length === 1 ? redirect(location) : new Response(JSON.stringify(PAGE));
    });
    assert.equal((await lookupWiktionaryFr('mot', site('/w/api.php?moved=1'))).ipa, 'mo');
    assert.equal(asked[1], 'https://fr.wiktionary.org/w/api.php?moved=1');
    for (const other of ['https://example.org/', 'http://fr.wiktionary.org/', 'https://fr.wiktionary.org.example.org/', 'file:///etc/hostname']) {
      asked.length = 0;
      assert.equal((await lookupWiktionaryFr('mot', site(other))).error, 'redirect refused', other);
      assert.equal(asked.length, 1, other);
    }
    assert.equal((await lookupWiktionaryFr('mot', asFetch(async () => redirect('/again')))).error, 'redirect refused');
  });

  it('stops reading a very large answer', async () => {
    let sent = 0;
    const large = asFetch(async () => new Response(new ReadableStream({
      pull(c) {
        if (sent++ < 100) c.enqueue(new Uint8Array(1 << 20).fill(32));
        else c.close();
      },
    })));
    assert.equal((await lookupWiktionaryFr('mot', large)).error, 'answer too large');
    assert.ok(sent < 10, `${sent} MB read`);
  });

  it('has one deadline for the whole answer and sends the version of the package', { timeout: 10_000 }, async () => {
    let agent = '';
    await withSite((req, res) => {
      agent = req.headers['user-agent'] ?? '';
      const timer = setInterval(() => res.write(' '), 20);
      res.on('close', () => clearInterval(timer));
    }, async (local) => {
      const r = await lookupWiktionaryFr('mot', asFetch((_url, init) => fetch(local, init)), 400);
      assert.match(r.error!, /timeout|aborted/i);
    });
    const { version } = JSON.parse(readFileSync(path.resolve(__dirname, '../package.json'), 'utf8'));
    assert.ok(agent.startsWith(`language-mcp/${version} (`), agent);
  });
});

describe('woordenlijst.org answers', () => {
  /** As the site sent it for a word that does not exist (2027-01-02). */
  const NOT_FOUND = '<?xml version="1.0" encoding="UTF-8"?><root><lemma_id></lemma_id><lemma></lemma><wordform>zqxwvbk</wordform><part_of_speech></part_of_speech><pronunciation></pronunciation><gloss></gloss><message>OK</message></root>';
  const FOUND = '<r><found_lemmata><lemma>huis</lemma></found_lemmata></r>';
  /** A client whose requests go to a local site; `answer` decides per request. */
  async function withClient(answer: () => { status?: number; body: string }, run: (client: MolexClient, asked: () => number, urls: string[]) => Promise<void>) {
    let count = 0;
    const urls: string[] = [];
    await withSite((_req, res) => {
      count++;
      const { status = 200, body } = answer();
      res.writeHead(status, status === 302 ? { location: 'https://example.org/' } : {}).end(body);
    }, async (local) => {
      const stub = mock.method(https, 'request', ((url: string, options: http.RequestOptions, cb: (res: http.IncomingMessage) => void) => {
        urls.push(url);
        return http.request(local, options, cb);
      }) as never);
      try {
        await run(new MolexClient(0), () => count, urls);
      } finally {
        stub.mock.restore();
      }
    });
  }

  it('takes only status 200 with XML as an answer, and remembers nothing else', async () => {
    const answers = [{ status: 302, body: '' }, { status: 204, body: '' }, { body: '' }, { body: '<html><body>Onderhoud</body></html>' }, { body: FOUND }];
    await withClient(() => answers.shift()!, async (client) => {
      for (let i = 0; i < 4; i++) await assert.rejects(client.findWordform('huis'), undefined, `answer ${i}`);
      assert.equal((await client.findWordform('huis'))!.lemma, 'huis');
      assert.equal((await client.findWordform('huis'))!.lemma, 'huis'); // remembered: the site has no more answers
    });
  });

  it('takes "not found" only from the answer that the site gives for it', async () => {
    const busy = NOT_FOUND.replace('OK', 'database busy');
    const answers = ['<error>busy</error>', '<error><message>OK</message></error>', busy, NOT_FOUND.replace('<message>OK</message>', ''), FOUND];
    await withClient(() => ({ body: answers.shift()! }), async (client) => {
      for (let i = 0; i < 4; i++) await assert.rejects(client.findWordform('huis'), /no answer for this word/, `answer ${i}`);
      assert.equal((await client.findWordform('huis'))!.lemma, 'huis');
    });
  });

  it('refuses comments, CDATA, and a second declaration, which would hide deep nesting', async () => {
    for (const hidden of ['<!-- </a> -->', '<![CDATA[ > </a> ]]>', '<?x > </a> ?>']) {
      const body = `<root>${`${hidden}<a>`.repeat(60)}${'</a>'.repeat(60)}</root>`;
      await withClient(() => ({ body }), (client) => assert.rejects(client.findWordform('huis'), /comment, CDATA/));
    }
  });

  it('writes nothing about an answer to the console', async () => {
    const said = (['log', 'warn', 'error'] as const).map((name) => mock.method(console, name, () => undefined));
    try {
      await withClient(() => ({ body: FOUND.replace('huis', 'huis&onbekend;') }), async (client) => { await client.findWordform('huis'); });
      assert.deepEqual(said.map((s) => s.mock.callCount()), [0, 0, 0]);
    } finally {
      for (const s of said) s.mock.restore();
    }
  });

  it('sends the word without the spaces around it', async () => {
    await withClient(() => ({ body: FOUND }), async (client, asked, urls) => {
      await client.findWordform('  huis ');
      await client.findWordform('huis');
      assert.equal(asked(), 1);
      assert.equal(new URL(urls[0]).searchParams.get('wordform'), 'huis');
    });
  });

  it('refuses an answer that nests too deep', async () => {
    const n = 11_000;
    await withClient(() => ({ body: `<r>${'<paradigm>'.repeat(n)}${'</paradigm>'.repeat(n)}</r>` }), async (client) => {
      await assert.rejects(client.findWordform('huis'), /nests too deep/);
    });
  });

  it('remembers "not found", for a limited number of words', async () => {
    await withClient(() => ({ body: NOT_FOUND }), async (client, asked) => {
      assert.equal(await client.findWordform('w0'), null);
      assert.equal(await client.findWordform('w0'), null);
      assert.equal(asked(), 1);
      for (let i = 1; i <= 1000; i++) await client.findWordform(`w${i}`);
      await client.findWordform('w1000');
      assert.equal(asked(), 1001);
      await client.findWordform('w0');
      assert.equal(asked(), 1002);
    });
  });
});
