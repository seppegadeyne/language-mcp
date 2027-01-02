// Dutch layers take linear time, and the limits that make them so do not touch ordinary text.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isStrongParticiple, SEPARABLE_PREFIX_RE, STRONG_PARTICIPLE_BASES } from '../src/dutch-participles';
import { findDutchSpellingIssues } from '../src/dutch-spelling';
import { detectPassives } from '../src/passive';
import { analyzeProse } from '../src/prose';
import { inTime } from './helpers/child';

const passives = async (text: string) => (await detectPassives(analyzeProse(text, 'nl').sentences)).map((h) => [h.aux, h.participle, h.withDoor]);

describe('strong participles', () => {
  it('repeated prefixes take no time, in the word check and in the passive check', async () => {
    assert.equal(await inTime(['dutch-participles.ts'], `
      return ['vooruit', 'voorbij', 'achterna', 'terug'].some((p) => [8, 40, 20_000].some((n) => m.isStrongParticiple(p.repeat(n) + 'xen')));`, 1000), false);
    assert.equal(await inTime(['passive.ts', 'prose.ts'], `
      return (await m.detectPassives(m.analyzeProse('Het plan wordt ' + 'vooruit'.repeat(40) + 'xen door de raad.', 'nl').sentences)).length;`), 0);
  });

  it('no text can be read as two different chains of prefixes', () => {
    // Two readings of one chain double the matching time at each repeat (voorbij = voor + bij).
    // Sardinas-Patterson: follow what is left over when one reading is ahead of another.
    const entries = /\(\?:(.*)\)/.exec(SEPARABLE_PREFIX_RE.source)![1].split('|');
    assert.ok(entries.length > 50);
    assert.equal(new Set(entries).size, entries.length);
    const rests = (a: string[], b: string[]) => a.flatMap((x) => b.filter((y) => y !== x && y.startsWith(x)).map((y) => y.slice(x.length)));
    const ambiguous = (list: string[]): string | undefined => {
      const seen = new Set<string>();
      for (let open = rests(list, list); open.length > 0;) {
        const closed = open.find((r) => list.includes(r));
        if (closed) return closed;
        for (const r of open) seen.add(r);
        open = [...new Set([...rests(list, open), ...rests(open, list)])].filter((r) => !seen.has(r));
      }
      return undefined;
    };
    for (const chain of ['voorbij', 'vooruit', 'achterna']) assert.ok(ambiguous([...entries, chain]), chain);
    assert.equal(ambiguous(entries), undefined, 'an entry of SEPARABLE is a chain of other entries: leave it out, the loop builds it');
  });

  it('still knows the prefixes that are built from two others, and long real words', () => {
    for (const word of ['voorbijgegaan', 'vooruitgegaan', 'achternagelopen', 'vooruitgeschoven', 'tegemoetgekomen', 'gebroken']) assert.ok(isStrongParticiple(word), word);
    for (const word of ['voorbij', 'vooruit', 'huizen', 'terugxen']) assert.ok(!isStrongParticiple(word), word);
    assert.ok(Math.max(...STRONG_PARTICIPLE_BASES.map((w) => w.length)) + 2 * 'tegemoet'.length <= 64);
  });
});

describe('the passive window', () => {
  it('one sentence with very many forms of worden', async () => {
    for (const unit of ['de tafel wordt groot en ', 'word ', 'wordt gemaakt ']) {
      const hits = await inTime(['passive.ts', 'prose.ts'], `
        return (await m.detectPassives(m.analyzeProse(${JSON.stringify(unit)}.repeat(${Math.floor(1_000_000 / unit.length)}), 'nl').sentences)).length;`, 5000);
      assert.equal(hits > 0, unit.includes('gemaakt'), unit);
    }
  });

  it('finds a participle and an agent far behind the auxiliary, up to the window', async () => {
    const filler = (n: number) => 'heel '.repeat(n);
    assert.deepEqual(await passives('De kast wordt door Jan morgen in de grote werkplaats achter het huis met veel zorg gemaakt.'), [['wordt', 'gemaakt', true]]);
    assert.deepEqual(await passives(`De kast wordt ${filler(50)}snel gemaakt door Jan.`), [['wordt', 'gemaakt', true]]);
    assert.deepEqual(await passives(`De kast wordt ${filler(80)}snel gemaakt.`), []);
  });
});

describe('the calendar rule', () => {
  it('2 MiB of capitalized cues', async () => {
    assert.ok(await inTime(['dutch-spelling.ts'], `return m.findDutchSpellingIssues('Op Maandag '.repeat(190_000)).length`, 4000) >= 1);
  });

  it('judges the sentence start by the text right before the cue', () => {
    const words = (t: string) => findDutchSpellingIssues(t).map((h) => h.matched);
    const long = 'Wij werken elke week aan het huis van de buren en aan de tuin van de school. '.repeat(3);
    assert.deepEqual(words(`${long}Op Maandag zijn we dicht.`), ['Maandag']);
    assert.deepEqual(words(`${long}Dat zei mevrouw Elke Maandag ook.`), []);
    assert.deepEqual(words('Op Maandag zijn we dicht.'), ['Maandag']);
    // The cut itself is no sentence start.
    for (let n = 95; n < 106; n++) assert.deepEqual(words(`huis${' '.repeat(n)}Elke Maandag`), [], String(n));
  });
});
