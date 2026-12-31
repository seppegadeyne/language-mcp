import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { checkTranslation } from '../src/translation.js';
import { analyzeProse } from '../src/prose.js';

const hits = (rule: string, source: string, target: string) =>
  checkTranslation(source, target, []).findings.filter((f) => f.ruleId === rule);

describe('sentence prompts need fewer sentences and fewer words', () => {
  const cases: Array<[string, number, string, string]> = [
    ['a merge that keeps the words', 0, 'Het dak lekt. Wij komen snel.', 'La toiture fuit et nous venons très vite.'],
    ['a merge with as many words as the source', 0, 'Het dak lekt. Wij komen.', 'La toiture fuit, nous venons.'],
    ['a merge with elisions, one word each', 0, 'Het water staat er. Dat is erg.', 'L’eau y est, c’est très grave aujourd’hui.'],
    ['as many sentences with fewer words', 0, 'Wij komen heel snel langs. Dat kost u niets extra.', 'Nous venons. C’est gratuit.'],
    ['a one-sentence source', 0, 'Wij komen heel snel bij u langs.', 'Nous venons.'],
    ['a dropped sentence', 1, 'Het dak lekt al weken. Wij komen morgen langs.', 'La toiture fuit.'],
    ['a dropped sentence out of three', 1, 'Meet het dak. Bel ons daarna. Wij komen langs.', 'Mesurez le toit. Appelez-nous.'],
    ['a merge that loses words', 1, 'Het dak is nat en vuil. Wij maken het helemaal schoon.', 'Toit sale, nous nettoyons.'],
    ['one word short', 1, 'Het dak lekt. Wij komen.', 'Toiture abîmée, venons.'],
    ['an elided answer that is shorter', 1, 'Is er water op het dak? Dan komen wij.', 'S’il y a de l’eau, j’arrive.'],
  ];
  for (const [name, count, source, target] of cases) {
    it(`${count ? 'reports' : 'accepts'} ${name}`, () => {
      assert.equal(hits('tr-sentence-count', source, target).length, count);
    });
  }
});

describe('small numbers written as words explain digits', () => {
  const cases: Array<[string, number, string, string]> = [
    // accepted
    ['a French word for a digit', 0, 'Wij plaatsen 2 koepels.', 'Nous posons deux coupoles.'],
    ['a Dutch word for a digit', 0, 'Wij plaatsen twee koepels.', 'Nous posons 2 coupoles.'],
    ['a capital at the start', 0, '2 koepels volstaan. 12 ankers ook.', 'Deux coupoles suffisent. Douze ancrages aussi.'],
    ['a Dutch capital at the start', 0, 'Twee koepels volstaan.', '2 coupoles suffisent.'],
    ['an elision before the word', 0, 'Om 11 uur.', 'Pas avant qu’onze heures sonnent.'],
    ['neuf before a plural', 0, 'Een garantie van 9 jaar op 9 daken.', 'Une garantie de neuf ans sur neuf toits.'],
    ['NFD text', 0, 'Drie daken en 12 ramen in België.'.normalize('NFD'), '3 toits et douze fenêtres en Belgique.'.normalize('NFD')],
    ['a word on one side only', 0, 'Wij hebben twee ploegen.', 'Nous avons plusieurs équipes.'],
    ['neuf meaning new', 0, 'Een nieuw dak.', 'Un toit neuf.'],
    ['words on both sides', 0, 'Geef acht op de elf ramen.', 'Attention aux fenêtres.'],
    ['two equal digits, two words', 0, 'Van 2 naar 2.', 'De deux à deux.'],
    ['a word and a digit for two digits', 0, 'Van 2 naar 2.', 'De 2 à deux.'],
    // reported
    ['another number in words', 1, 'Wij plaatsen 3 koepels.', 'Nous posons deux coupoles.'],
    ['two equal digits, one word', 1, 'Van 2 naar 2.', 'Deux fois.'],
    ['neuf meaning new for a digit 9', 1, 'Er zijn 9 koepels.', 'Le dôme est neuf.'],
    ['vingt-deux for 2', 1, 'Er zijn 2 koepels.', 'Il y a vingt-deux coupoles.'],
    ['soixante-dix for 10', 1, 'Na 10 jaar.', 'Après soixante-dix ans.'],
    ['tweeëntwintig for 2', 1, 'Er zijn tweeëntwintig ramen.', 'Il y a 2 fenêtres.'],
    ['NFD tweeëntwintig for 2', 1, 'Er zijn tweeëntwintig ramen.'.normalize('NFD'), 'Il y a 2 fenêtres.'],
    ['part of a longer word', 1, 'Na 6 en 10 dagen.', 'Le sixième et le dixième jour.'],
    ['un for 1', 1, 'Er is 1 koepel.', 'Il y a une coupole.'],
    ['een and één for 1', 1, 'Er is een, ja één koepel.', 'Il y a 1 coupole.'],
  ];
  for (const [name, count, source, target] of cases) {
    it(`${count ? 'reports' : 'accepts'} ${name}`, () => {
      assert.equal(hits('tr-number-mismatch', source, target).length, count);
    });
  }
});

describe('Dutch art. before a number is an abbreviation', () => {
  const cases: Array<[string, number]> = [
    ['Zie art. 5 van het besluit.', 1],
    ['Art. 12 geldt hier.', 1],
    ['Volgens art.\u00A07 mag dat.', 1],
    ['De regel (art. 3) blijft.', 1],
    ['Lees ART. 9 eerst.', 1],
    ['Wij houden van art. Kom kijken.', 2],
    ['Dit is pop art. 5 werken hangen er.', 1], // known limit: a number next reads as an article number
    ['De start. 5 ploegen wachten.', 2],
    ['Een mooie kwart. 3 blijven over.', 2],
    ['Zijn vak is art. De rest volgt.', 2],
  ];
  for (const [text, count] of cases) {
    it(`splits ${JSON.stringify(text)} into ${count}`, () => {
      assert.equal(analyzeProse(text, 'nl').sentences.length, count);
    });
  }
});
