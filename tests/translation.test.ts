import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseGlossary, splitBlocks, checkTranslation, GlossaryError } from '../src/translation.js';
import { inTime } from './helpers/child';

describe('parseGlossary', () => {
  it('parses variants split by |, trimmed and empties dropped', () => {
    const entries = parseGlossary('woord 1 |woord 2 |\tfinland |\n');
    assert.equal(entries.length, 1);
    assert.deepEqual(entries[0].source, ['woord 1', 'woord 2']);
    assert.deepEqual(entries[0].target, ['finland']);
    assert.deepEqual(entries[0].avoid, []);
    assert.equal(entries[0].note, '');
    assert.equal(entries[0].line, 1);
  });

  it('accepts a valid avoid-only row without a source', () => {
    const entries = parseGlossary('\t\ttoit-terrasse');
    assert.equal(entries.length, 1);
    assert.deepEqual(entries[0].source, []);
    assert.deepEqual(entries[0].target, []);
    assert.deepEqual(entries[0].avoid, ['toit-terrasse']);
  });

  it('skips blank lines, comments, and the first header row; accepts BOM and CRLF', () => {
    const tsv = '\uFEFF# comment\nsource\ttarget\tavoid\tnote\n\nplaatsbezoek\tvisite sur place\n# another comment\ndakrand\trive de toiture\t\tnote text\n';
    const entries = parseGlossary(tsv);
    assert.equal(entries.length, 2);
    assert.equal(entries[0].source[0], 'plaatsbezoek');
    assert.equal(entries[0].target[0], 'visite sur place');
    assert.equal(entries[1].source[0], 'dakrand');
    assert.equal(entries[1].note, 'note text');
    assert.equal(entries[1].line, 6);
  });

  it('names the line in a bad row error', () => {
    assert.throws(() => parseGlossary('geldig\tvalide\n\nplaatsbezoek\t'), (err) => {
      assert.ok(err instanceof GlossaryError);
      assert.match(err.message, /glossary line 3/);
      return true;
    });
  });

  it('throws on a variant shorter than two characters, with the line number', () => {
    assert.throws(() => parseGlossary('woord1\tplaats\n\n\na\tplaats'), (err) => {
      assert.ok(err instanceof GlossaryError);
      assert.match(err.message, /glossary line 4/);
      return true;
    });
  });

  it('throws when the row has neither a source variant nor a target or avoid variant', () => {
    assert.throws(() => parseGlossary('woord'), (err) => {
      assert.ok(err instanceof GlossaryError);
      assert.match(err.message, /glossary line 1/);
      return true;
    });
  });
});

describe('the starter glossary in templates/', () => {
  it('parses, and its example rows behave as their notes say', () => {
    const glossary = parseGlossary(fs.readFileSync(path.resolve(__dirname, '../templates/translation-glossary.tsv'), 'utf8'));
    assert.equal(glossary.length, 6);
    const report = checkTranslation(
      'We halen het weg na een plaatsbezoek in de hal.',
      'Nous l’enlevons après une visite dans le hall, sans sous-traitant.',
      glossary,
    );
    assert.deepEqual(report.findings.map((f) => f.ruleId), ['tr-term-missing', 'tr-term-avoid']);
    assert.match(report.findings[0].explanation, /"plaatsbezoek"/);
  });
});

describe('splitBlocks', () => {
  it('splits runs of non-blank lines on blank lines and keeps offsets', () => {
    const blocks = splitBlocks('Eén.\n\nTwee.');
    assert.equal(blocks.length, 2);
    assert.equal(blocks[0].text, 'Eén.');
    assert.equal(blocks[0].start, 0);
    assert.equal(blocks[0].end, 4);
    assert.equal(blocks[1].text, 'Twee.');
    assert.equal(blocks[1].start, 6);
    assert.equal(blocks[1].end, 11);
  });

  it('keeps multi-line blocks together, trims each block, and indexes from 1', () => {
    const blocks = splitBlocks('  Eén regel\nmet twee regels  \n\n   Twee blok\n');
    assert.equal(blocks.length, 2);
    assert.equal(blocks[0].text, 'Eén regel\nmet twee regels');
    assert.equal(blocks[0].start, 2);
    assert.equal(blocks[0].end, 27);
    assert.equal(blocks[0].index, 1);
    assert.equal(blocks[1].text, 'Twee blok');
    assert.equal(blocks[1].index, 2);
  });

  it('treats space, tab and NBSP-only lines as blank and returns no blocks for whitespace text', () => {
    assert.equal(splitBlocks('   \n\t\n\u00A0\n').length, 0);
    const blocks = splitBlocks('Eén.\n\u00A0\nTwee.');
    assert.equal(blocks.length, 2);
  });
});

describe('checkTranslation: the real case', () => {
  const source = 'Wij plaatsen ze op bedrijfsdaken in heel België, van plaatsbezoek tot afgewerkte dakrand.';
  const glossary = parseGlossary('plaatsbezoek\tvisite sur place\ndakrand\trive de toiture');

  it('flags both missing glossary terms', () => {
    const target = "Nous les posons sur des toits d'entreprise partout en Belgique, de la visite à la rive finie.";
    const report = checkTranslation(source, target, glossary);
    assert.equal(report.aligned, true);
    assert.equal(report.sourceBlocks, 1);
    assert.equal(report.targetBlocks, 1);
    const hits = report.findings.filter((f) => f.ruleId === 'tr-term-missing');
    assert.equal(hits.length, 2);
    assert.equal(hits[0].block, 1);
    assert.equal(hits[0].confidence, 'medium');
    assert.equal(hits[0].glossaryLine, 1);
    assert.match(hits[0].explanation, /The source has "plaatsbezoek"/);
    assert.match(hits[0].explanation, /"visite sur place"/);
    assert.match(hits[0].explanation, /A shortened or pronominal rendering can be fine; check it\.$/);
    assert.equal(hits[0].index, 0);
    assert.equal(hits[0].end, target.length);
    assert.equal(hits[1].glossaryLine, 2);
    assert.equal(hits[1].index, hits[0].index);
    assert.equal(report.termOccurrences, 2);
  });

  it('reports no findings when the translation carries both terms', () => {
    const target = "Nous les posons sur des toits d'entreprise partout en Belgique, de la visite sur place à la rive de toiture.";
    const report = checkTranslation(source, target, glossary);
    assert.deepEqual(report.findings, []);
    assert.equal(report.termOccurrences, 2);
  });
});

describe('checkTranslation: plural tolerance', () => {
  it('matches plural source and target variants', () => {
    const glossary = parseGlossary('plaatsbezoek\tvisite sur place\ndakrand\trive de toiture');
    const source = 'We doen plaatsbezoeken elke maand en het dakranden is volledig klaar.';
    const target = 'Nous réalisons des visites sur place chaque mois et les rives de toiture sont prêtes.';
    const report = checkTranslation(source, target, glossary);
    assert.equal(report.findings.length, 0);
  });

  it('reports a plural source with a non-plural target as missing', () => {
    const glossary = parseGlossary('plaatsbezoek\tvisite sur place');
    const report = checkTranslation('Wij doen plaatsbezoeken elke maand.', 'Nous réalisons une visite.', glossary);
    const hits = report.findings.filter((f) => f.ruleId === 'tr-term-missing');
    assert.equal(hits.length, 1);
    assert.match(hits[0].explanation, /The source has "plaatsbezoek/);
  });

  it('matches an ending after a word that closes with a sign', () => {
    const row = { line: 1, source: [], target: [], avoid: ['employé(e) qualifié(e)'], note: '' };
    const n = (text: string, entry: object) => checkTranslation('Goed.', text, [{ ...row, ...entry }]).findings.length;
    assert.equal(n('Nos employé(e)s qualifié(e)s.', {}), 1);
    assert.equal(n('Nos employé(e) s qualifié(e).', {}), 0);
    assert.equal(n('Nos client(e)s fidèles.', { source: ['goed'], target: ['client(e) fidèle'], avoid: [] }), 0);
  });
});

describe('checkTranslation: word edges', () => {
  it('does not match inside a longer word', () => {
    const glossary = parseGlossary('dakrand\trive de toiture');
    const source = 'We plaatsen dakrandbeveiliging en EPDM-dakbedekking op het dak.';
    const target = 'Nous installons une protection sur le toit.';
    const report = checkTranslation(source, target, glossary);
    assert.equal(report.findings.filter((f) => f.ruleId === 'tr-term-missing').length, 0);
  });

  it('matches the accented French target in l\'acrotère and l’acrotère', () => {
    const glossary = parseGlossary('dakrand\tacrotère');
    for (const target of ["l'acrotère est percé", 'l’acrotère est percé']) {
      const report = checkTranslation('We plaatsen het dakrand.', target, glossary);
      assert.equal(report.findings.length, 0, target);
    }
  });

  it('matches point d\'ancrage in points d’ancrage', () => {
    const glossary = parseGlossary('anker\tpoint d\'ancrage');
    const report = checkTranslation('We gebruiken anker hier.', 'Les points d’ancrage sont solides.', glossary);
    assert.equal(report.findings.length, 0);
  });

});

describe('checkTranslation: longest variant first', () => {
  it('masks a longer match so the shorter variant does not also fire', () => {
    const glossary = parseGlossary('collectieve valbeveiliging\tprotection collective\nvalbeveiliging\tprotection');
    const source = 'De collectieve valbeveiliging is verplicht.';
    const target = 'La protection collective est obligatoire.';
    const report = checkTranslation(source, target, glossary);
    assert.equal(report.findings.length, 0);
    assert.equal(report.termOccurrences, 1);
  });
});

describe('checkTranslation: avoid', () => {
  it('finds the exact occurrences, including offsets', () => {
    const glossary = parseGlossary('\t\ttoit-terrasse');
    const target = 'toit-terrasse\ntoit terrasse\ntoits-terrasses';
    const source = 'Wettelijke regels.';
    const report = checkTranslation(source, target, glossary);
    const hits = report.findings.filter((f) => f.ruleId === 'tr-term-avoid');
    assert.equal(hits.length, 3);
    const matched = hits.map((f) => target.slice(f.index, f.end));
    assert.deepEqual(matched, ['toit-terrasse', 'toit terrasse', 'toits-terrasses']);
    assert.equal(hits[0].confidence, 'high');
    assert.equal(hits[0].glossaryLine, 1);
    assert.match(hits[0].explanation, /^"toit-terrasse" is listed as a wording to avoid\.$/);
  });

  it('does not hit inside another word', () => {
    const glossary = parseGlossary('\t\ttoit-terrasse');
    const target = 'toit-terrassen';
    const report = checkTranslation('Wettelijke regels.', target, glossary);
    assert.equal(report.findings.length, 0);
  });

  it('marks off a note on avoid-only rows and skips the use: part', () => {
    const glossary = parseGlossary('\t\ttoit-terrasse\tUse the standard.');
    const target = 'toit-terrasse';
    const report = checkTranslation('Wettelijke regels.', target, glossary);
    const hits = report.findings.filter((f) => f.ruleId === 'tr-term-avoid');
    assert.equal(hits.length, 1);
    assert.match(hits[0].explanation, /Note: "Use the standard\."$/);
    assert.doesNotMatch(hits[0].explanation, /use:/);
  });

  it('includes a use: part when the entry has target variants', () => {
    const glossary = parseGlossary('plaatsbezoek\tvisite sur place\ttoit-terrasse');
    const target = 'toit-terrasse';
    const report = checkTranslation('Wettelijke regels.', target, glossary);
    const hits = report.findings.filter((f) => f.ruleId === 'tr-term-avoid');
    assert.equal(hits.length, 1);
    assert.match(hits[0].explanation, /^"toit-terrasse" is listed as a wording to avoid; use: "visite sur place"\.$/);
    assert.equal(hits[0].glossaryLine, 1);
  });
});

describe('checkTranslation: avoid offsets with surrogate pairs', () => {
  it('reports exact UTF-16 offsets after an emoji', () => {
    const glossary = parseGlossary('\t\ttoit-terrasse');
    const target = '🙂 toit-terrasse 🙂';
    const report = checkTranslation('Wettelijke regels.', target, glossary);
    const hits = report.findings.filter((f) => f.ruleId === 'tr-term-avoid');
    assert.equal(hits.length, 1);
    assert.equal(target.slice(hits[0].index, hits[0].end), 'toit-terrasse');
  });
});

describe('checkTranslation: numbers', () => {
  const numberHits = (source: string, target: string) =>
    checkTranslation(source, target, []).findings.filter((f) => f.ruleId === 'tr-number-mismatch');

  it('treats 2.500 and 2 500, 1.000.000 and 1 000 000, and 0,5 and 0,50, as equal', () => {
    assert.equal(numberHits('EN 13374-1 en 2.500 m² met 0,5 dosering op 1.000.000.', 'EN 13374-1 et 2 500 m² avec 0,50 dose sur 1 000 000.').length, 0);
  });

  it('reads a no-break, narrow, or thin space as a thousands separator', () => {
    assert.equal(numberHits('2.500 m² en 12.000 stuks en 1.250 euro.', '2\u00A0500 m² et 12\u202F000 pièces et 1\u2009250 euros.').length, 0);
    assert.equal(numberHits('2.500 m².', '2,500 m².').length, 1);
  });

  it('accepts a time written as 14.30 uur and 14 h 30, and a date with or without a leading zero', () => {
    assert.equal(numberHits('Open tot 14.30 uur op 04.12.2026.', 'Ouvert jusqu’à 14 h 30 le 4/12/2026.').length, 0);
  });

  it('does not join a year and the number after it', () => {
    assert.equal(numberHits('In 2026 120 woningen.', 'En 2026, 120 logements.').length, 0);
    const hits = numberHits('In 2026 120 woningen.', 'En 2026, 12 logements.');
    assert.equal(hits.length, 1);
    assert.match(hits[0].explanation, /missing in the translation: 120; only in the translation: 12\./);
  });

  it('does not count a superscript as a number', () => {
    assert.equal(numberHits('Een dak van 300 m².', 'Une toiture de 300 m2.').length, 1);
    assert.equal(numberHits('Een dak van 300 m².', 'Une toiture de 300 m².').length, 0);
  });

  it('reports a missing and an extra number', () => {
    const glossary = parseGlossary('plaatsbezoek\tvisite sur place');
    const source = 'Er zijn 12 en 20 stuks.';
    const target = 'Il y a 20 en 2 stuks.';
    const report = checkTranslation(source, target, glossary);
    const hits = report.findings.filter((f) => f.ruleId === 'tr-number-mismatch');
    assert.equal(hits.length, 1);
    assert.match(hits[0].explanation, /missing in the translation: 12/);
    assert.match(hits[0].explanation, /only in the translation: 2/);
    assert.match(hits[0].explanation, /A number written out in words is fine; check it\.$/);
  });

  it('reports two missing numbers without an extra half', () => {
    const glossary = parseGlossary('plaatsbezoek\tvisite sur place');
    const source = '12 en 20';
    const target = '5';
    const report = checkTranslation(source, target, glossary);
    const hits = report.findings.filter((f) => f.ruleId === 'tr-number-mismatch');
    assert.equal(hits.length, 1);
    assert.match(hits[0].explanation, /missing in the translation: 12, 20/);
    assert.match(hits[0].explanation, /only in the translation: 5/);
    assert.doesNotMatch(hits[0].explanation, /;;/);
  });
});

describe('checkTranslation: sentence count', () => {
  const glossary = parseGlossary('plaatsbezoek\tvisite sur place');

  it('flags fewer sentences in the target than in the source', () => {
    const source = 'Eén zin. Tweede zin. Derde zin.';
    const target = 'Première phrase. Deuxième phrase.';
    const report = checkTranslation(source, target, glossary);
    const hits = report.findings.filter((f) => f.ruleId === 'tr-sentence-count');
    assert.equal(hits.length, 1);
    assert.match(hits[0].explanation, /source block has 3 sentences/);
    assert.match(hits[0].explanation, /translation has 2/);
    assert.equal(hits[0].confidence, 'low');
    assert.equal(hits[0].index, 0);
    assert.equal(hits[0].end, target.length);
  });

  it('does not flag equal counts', () => {
    const source = 'Eén zin. Tweede zin.';
    const target = 'Première phrase. Deuxième phrase.';
    assert.equal(checkTranslation(source, target, glossary).findings.filter((f) => f.ruleId === 'tr-sentence-count').length, 0);
    const one = checkTranslation('Een zin.', 'Une phrase.', glossary);
    assert.equal(one.findings.filter((f) => f.ruleId === 'tr-sentence-count').length, 0);
  });

  it('does not split on o.a. or etc.', () => {
    const source = 'Hij is o.a. een student en we kochten alles, etc. Op de zolder.';
    const target = 'Il est p.ex. un étudiant et nous avons acheté tout, etc. Au grenier.';
    const report = checkTranslation(source, target, glossary);
    assert.equal(report.findings.filter((f) => f.ruleId === 'tr-sentence-count').length, 0);
  });
});

describe('checkTranslation: misaligned blocks', () => {
  it('skips sentence count, keeps glossary and numbers, and reports aligned=false', () => {
    const glossary = parseGlossary('plaatsbezoek\tvisite sur place');
    const source = 'Block een plaatsbezoek.\n\nBlock twee en 12.';
    const target = 'Alleen een blok met 12.';
    const report = checkTranslation(source, target, glossary);
    assert.equal(report.aligned, false);
    assert.equal(report.sourceBlocks, 2);
    assert.equal(report.targetBlocks, 1);
    assert.equal(report.termOccurrences, 1);
    assert.ok(report.findings.some((f) => f.ruleId === 'tr-term-missing'));
    assert.equal(report.findings.filter((f) => f.ruleId === 'tr-sentence-count').length, 0);
    assert.equal(report.findings.filter((f) => f.ruleId === 'tr-number-mismatch').length, 0);
    const missing = report.findings.find((f) => f.ruleId === 'tr-term-missing')!;
    assert.equal(missing.block, 1);
    assert.equal(missing.index, 0);
    assert.equal(missing.end, target.length);
  });
});

describe('checkTranslation: review cases', () => {
  it('does not report an avoid form inside an accepted rendering', () => {
    const glossary = parseGlossary('plaatsbezoek\tvisite sur place\tvisite');
    const source = 'Vraag een plaatsbezoek aan.';
    assert.deepEqual(checkTranslation(source, 'Demandez une visite sur place.', glossary).findings, []);
    const target = 'Demandez une visite.';
    const report = checkTranslation(source, target, glossary);
    assert.deepEqual(report.findings.map((f) => f.ruleId), ['tr-term-missing', 'tr-term-avoid']);
    const avoid = report.findings[1];
    assert.equal(target.slice(avoid.index, avoid.end), 'visite');
  });

  it('gives avoid forms plural endings only, and treats a hyphen as part of a French word', () => {
    const glossary = parseGlossary('\t\tport | terrasse');
    assert.equal(checkTranslation('Tekst.', 'La porte du toit-terrasse.', glossary).findings.length, 0);
    assert.equal(checkTranslation('Tekst.', 'Les ports et la terrasse.', glossary).findings.length, 2);
  });

  it('rejects a source variant that is on two rows, naming both lines', () => {
    assert.throws(() => parseGlossary('opstand\tacrotère\n# comment\nOpstand\tcostière'), /glossary line 3: a source variant is already on line 1/);
  });

  it('matches a variant that ends with "!" exactly, without the ending tolerance', () => {
    const tolerant = parseGlossary('hal\thall');
    const exact = parseGlossary('hal! | hallen\thall! | halls');
    const source = 'We halen het asbest weg.';
    assert.equal(checkTranslation(source, 'Nous retirons l’amiante.', tolerant).findings.length, 1);
    assert.deepEqual(checkTranslation(source, 'Nous retirons l’amiante.', exact).findings, []);
    assert.deepEqual(checkTranslation('De hal en de hallen.', 'Le hall et les halls.', exact).findings, []);
    const hits = checkTranslation('In de hal.', 'Dans la halle.', exact).findings;
    assert.equal(hits.length, 1);
    assert.match(hits[0].explanation, /The source has "hal", .* renderings: "hall", "halls"\./);
    assert.throws(() => parseGlossary('hal!\thall\nHal\thalle'), /a source variant is already on line 1/);
    assert.throws(() => parseGlossary('a!\thall'), /shorter than 2 characters/);
  });

  it('rejects a variant that is both a target and an avoid form, on one row or on two', () => {
    assert.throws(() => parseGlossary('dakrand\trive de toiture\tRive de  toiture'), /glossary line 1: the same form is both a target and an avoid variant; hyphens never count/);
    assert.throws(() => parseGlossary('dakrand\trive\n\t\trive!'), /glossary line 2: the same form is both a target and an avoid variant \(see line 1\); hyphens never count/);
    assert.throws(() => parseGlossary('\t\trive\ndakrand\trive'), /glossary line 2: the same form is both a target and an avoid variant \(see line 1\); hyphens never count/);
  });

  it('reports an avoid form that is longer than an accepted rendering inside it', () => {
    const glossary = parseGlossary('dakrand\trive de toiture | rive\trive de toit\ndak\ttoit\n\t\ttoit-terrasse');
    const target = 'La rive de toit est finie.\n\nUn toit terrasse sur le toit.';
    const report = checkTranslation('De dakrand is klaar.\n\nEen terras op het dak.', target, glossary);
    const hits = report.findings.filter((f) => f.ruleId === 'tr-term-avoid');
    assert.deepEqual(hits.map((f) => [target.slice(f.index, f.end), f.block]), [['rive de toit', 1], ['toit terrasse', 2]]);
    assert.equal(report.findings.length, 2);
  });

  it('does not match a term across a masked longer term', () => {
    const glossary = parseGlossary('plat dak\ttoiture plate\ngeïsoleerd\tisolé');
    const report = checkTranslation('Een plat geïsoleerd dak.', 'Un toit isolé.', glossary);
    assert.deepEqual(report.findings, []);
    assert.equal(report.termOccurrences, 1);
  });

  it('matches a term that continues on the next line of a block, not across a blank line', () => {
    const glossary = parseGlossary('plat dak\ttoiture plate\tactes simples');
    const wrapped = checkTranslation('Een plat\ndak.', 'Une toiture\r\nplate, sans actes\nsimples.', glossary);
    assert.deepEqual(wrapped.findings.map((f) => f.ruleId), ['tr-term-avoid']);
    const split = checkTranslation('Een plat\n\ndak.', 'Une toiture\n\nplate, sans actes\n\nsimples.', glossary);
    assert.equal(split.termOccurrences, 0);
    assert.deepEqual(split.findings, []);
  });

  it('accepts the Dutch endings, a hyphen for a space in the source, and capitals with accents', () => {
    const glossary = parseGlossary('foto\tphoto\nlang dak\tlongue toiture\nopstand\tacrotère\nEPDM dak\ttoiture EPDM');
    const source = "De foto's van de lange daken, de opstanden en het EPDM-dak.";
    assert.equal(checkTranslation(source, 'Texte.', glossary).termOccurrences, 3);
    assert.equal(checkTranslation('Het lange dak.', 'Texte.', glossary).termOccurrences, 0, 'only the last word takes an ending');
    assert.deepEqual(checkTranslation(source, 'LES PHOTOS DE L’ACROTÈRE ET DE LA TOITURE-EPDM.', glossary).findings, []);
  });

  it('aligns texts with a BOM, CRLF line ends, and a narrow no-break space on the blank line', () => {
    const glossary = parseGlossary('dakrand\trive de toiture');
    const source = '\uFEFFEerste blok.\r\n\r\nDe dakrand is klaar.\r\n';
    const target = '\uFEFFPremier bloc.\r\n\u202F\r\nLa rive est prête.\r\n';
    const report = checkTranslation(source, target, glossary);
    assert.equal(report.aligned, true);
    assert.equal(report.sourceBlocks, 2);
    assert.deepEqual(report.findings.map((f) => [f.ruleId, f.block]), [['tr-term-missing', 2]]);
    assert.equal(target.slice(report.findings[0].index, report.findings[0].end), 'La rive est prête.');
  });

  it('does not count a hard line break inside a block as a sentence end', () => {
    const report = checkTranslation('Een zin die op de volgende regel\ndoorloopt. Tweede zin.', 'Une phrase. Deuxième phrase.', []);
    assert.deepEqual(report.findings, []);
  });

  it('stays fast in whole-text mode: 2 MiB without blank lines and 2,000 entries', () => {
    const glossary = parseGlossary(Array.from({ length: 2000 }, (_, i) => `begrip${i}\tterme${i}\tinterdit${i}`).join('\n'));
    const line = 'Dit is een gewone regel tekst zonder een enkele glossariumterm erin, alleen woorden.\n';
    const source = line.repeat(Math.ceil((2 * 1024 * 1024) / line.length));
    const target = `${source}\n\nDeuxième bloc.`;
    const start = performance.now();
    const report = checkTranslation(source, target, glossary);
    const elapsed = performance.now() - start;
    assert.equal(report.aligned, false);
    assert.ok(elapsed < 10000, `took ${elapsed}ms`);
  });
});

describe('checkTranslation: speed', () => {
  it('handles 2,000 entries x 300 blocks within 5 seconds', () => {
    const tsv = Array.from({ length: 2000 }, (_, i) => `begrip${i}\tterme${i}`).join('\n');
    const glossary = parseGlossary(tsv);
    const sourceBlocks: string[] = [];
    const targetBlocks: string[] = [];
    for (let i = 0; i < 300; i++) {
      sourceBlocks.push(`Blokje ${i} begrip${i % 2000} en nog wat woorden`);
      targetBlocks.push(`Bloc ${i} terme${i % 2000} quelques mots`);
    }
    const source = sourceBlocks.join('\n\n');
    const target = targetBlocks.join('\n\n');
    const start = performance.now();
    const report = checkTranslation(source, target, glossary);
    const elapsed = performance.now() - start;
    assert.ok(report.aligned, 'should be aligned in the speed case');
    assert.ok(elapsed < 5000, `took ${elapsed}ms`);
  });
});

describe('glossary input that could never match', () => {
  const found = (glossary: string, nl: string, fr: string) => checkTranslation(nl, fr, parseGlossary(glossary)).findings;

  it('takes a lone CR as a line end, in the glossary and in the texts', () => {
    const glossary = parseGlossary('source\ttarget\tavoid\r# comment\rplat dak\ttoit plat\ttoiture plate\r');
    assert.deepEqual(glossary.map((e) => [e.line, e.source]), [[3, ['plat dak']]]);
    assert.deepEqual(splitBlocks('Een.\r\rTwee\rdrie.').map((b) => [b.text, b.start, b.end]), [['Een.', 0, 4], ['Twee\rdrie.', 6, 16]]);
    const r = checkTranslation('Een plat\rdak.\r\rNog een plat\r\rdak.', 'Un toit\rplat.\r\rUn autre\r\rtoit.', glossary);
    assert.deepEqual([r.sourceBlocks, r.targetBlocks, r.termOccurrences, r.findings.length], [3, 3, 1, 0]);
  });

  it('refuses a glossary without rows and a variant of hyphens only', () => {
    for (const empty of ['', 'source\ttarget', '# comment\n\n']) assert.throws(() => parseGlossary(empty), /^Error: the glossary has no rows; nothing was checked$/);
    assert.throws(() => parseGlossary('dak\ttoit\n\t\t--\tno hyphens'), /glossary line 2: a variant has only hyphens$/);
  });

  it('refuses an avoid form that an accepted rendering always covers', () => {
    for (const [target, avoid] of [['toit plat', 'toit-plat'], ['toit plat', 'toits plats'], ["point d'ancrage", 'point d’ancrage'], ['isolé', 'isolée'], ['µm', 'μm']]) {
      assert.throws(() => parseGlossary(`bron\t${target}\t${avoid}`), /^Error: glossary line 1: the same form is both a target and an avoid variant; hyphens never count/, avoid);
      assert.throws(() => parseGlossary(`\t\t${avoid}\nbron\t${target}`), /^Error: glossary line 2: .* \(see line 1\); hyphens/, avoid);
    }
    // These can still be reported, so they stay.
    for (const [target, avoid] of [['toits plats', 'toit plat'], ['visite sur place', 'visite'], ['rive', 'rive de toit'], ['hall!', 'halle'], ['toiture-terrasse', 'terrasse']]) {
      assert.equal(parseGlossary(`bron\t${target}\t${avoid}`).length, 1);
    }
    assert.throws(() => parseGlossary('plat dak\ttoit plat\nplat-dak\ttoiture'), /glossary line 2: a source variant is already on line 1/);
  });

  it('matches letters whatever way they are encoded', () => {
    const avoid = (form: string, text: string) => found(`\t\t${form}`, 'Bron.', text).filter((f) => f.ruleId === 'tr-term-avoid').map((f) => text.slice(f.index, f.end));
    assert.deepEqual(avoid('İstanbul', 'À İstanbul.'), ['İstanbul']);
    assert.deepEqual(avoid('10 µm', 'Une couche de 10 \u03bcm.'), ['10 \u03bcm']);
    const nfd = 'L’été, la sécurité et l’étanchéité du toit.'.normalize('NFD');
    assert.deepEqual(avoid('étanchéité', nfd), ['étanchéité'.normalize('NFD')]);
    assert.deepEqual(avoid('étanchéité'.normalize('NFD'), 'L’étanchéité.'), ['étanchéité']);
    assert.deepEqual(avoid('toit', nfd), ['toit']);
    const r = found('dak\ttoit', 'Een dak.\n\nEen dak.', `${nfd}\n\nRien.`);
    assert.deepEqual(r.map((f) => [f.block, f.index, f.end]), [[2, nfd.length + 2, nfd.length + 7]]);
  });

  it('takes an underscore and a quote around a term as an edge, but not inside a word', () => {
    const hits = (text: string) => found('\t\tterrasse', 'Bron.', text).length;
    assert.deepEqual(['Une _terrasse_ ici.', '__terrasse__', 'toit_terrasse', 'terrasse_nord', 'toit-terrasse'].map(hits), [1, 1, 0, 0, 0]);
    const asked = (text: string) => checkTranslation(text, 'Rien.', parseGlossary('dakrand\trive')).termOccurrences;
    assert.deepEqual(['De ‘dakrand’ hier.', "De 'dakrand' hier.", '_dakrand_', "dakrand's", 'dak’dakrand', 'dakrand’je', 'dakrand_x'].map(asked), [1, 1, 1, 1, 0, 0, 0]);
  });

  it('counts the steps of all blocks together', async () => {
    const message = await inTime(['translation.ts'], `
      const nested = Array.from({ length: 50 }, (_, i) => Array(i + 2).fill('a').join(' ') + '\\tbb').join('\\n');
      const block = 'a '.repeat(5000);
      try { m.checkTranslation(Array(50).fill(block).join('\\n\\n'), Array(50).fill('b').join('\\n\\n'), m.parseGlossary(nested)); return 'no error'; } catch (e) { return e.message; }`, 8000);
    assert.match(message, /too many overlapping places/);
  });
});
