// Unit tests for the French spelling rule layer (src/french-spelling.ts):
// every rule has incorrect examples AND accepted alternatives that must stay
// silent, plus offsets, protection, options, and speed.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { findFrenchSpellingIssues } from '../src/french-spelling.js';
import { maskPairedTags } from '../src/dutch-spelling.js';

const one = (text: string, opts = {}) => {
  const hits = findFrenchSpellingIssues(text, opts);
  assert.equal(hits.length, 1, `${text}: ${JSON.stringify(hits.map((h) => h.matched))}`);
  return hits[0];
};
const none = (text: string, opts = {}) => {
  const hits = findFrenchSpellingIssues(text, opts);
  assert.equal(hits.length, 0, `${text}: ${JSON.stringify(hits.map((h) => `${h.ruleId}:${h.matched}`))}`);
};

describe('fr-elision', () => {
  const cases: Array<[string, string, string]> = [
    ['Je pense que il viendra.', 'que il', "qu'il"],
    ['Lorsque elle arrive, on part.', 'Lorsque elle', "Lorsqu'elle"],
    ['Puisque on le dit.', 'Puisque on', "Puisqu'on"],
    ['quoique un peu tard', 'quoique un', "quoiqu'un"],
    ['Si il pleut, restez.', 'Si il', "S'il"],
    ['si ils viennent', 'si ils', "s'ils"],
    ['Jusque à demain.', 'Jusque à', "Jusqu'à"],
    ['Ce est vrai.', 'Ce est', "C'est"],
    ['Je ai faim.', 'Je ai', "J'ai"],
    ['Il ne a rien dit.', 'ne a', "n'a"],
    ['Il ne y a rien.', 'ne y', "n'y"],
    ['plus facile à dire que à faire', 'que à', "qu'à"],
  ];
  for (const [text, matched, suggestion] of cases) {
    it(`flags "${matched}"`, () => {
      const h = one(text);
      assert.equal(h.ruleId, 'fr-elision');
      assert.equal(h.matched, matched);
      assert.equal(h.suggestion, suggestion);
      assert.equal(h.confidence, 'high');
      assert.equal(text.slice(h.index, h.end), matched);
    });
  }
  it('le, la, de before a vowel or a mute h (medium)', () => {
    const cases: Array<[string, string]> = [
      ['la école est fermée', "l'école"], ['le hôtel de ville', "l'hôtel"], ['Il parle de abord', "d'abord"],
      ['huile de olive', "d'olive"], ['la histoire', "l'histoire"], ['lorsqu’il le aime', 'l’aime'], ['Je habite ici', "J'habite"],
    ];
    for (const [text, suggestion] of cases) assert.equal(one(text).suggestion, suggestion, text);
    assert.equal(one('la école').confidence, 'medium');
    for (const t of ['le haricot vert', 'la honte', 'de huit à dix', 'le onze', 'la une du journal', 'de un à trois', 'Je hais ça',
      'le hibou', 'de ce fait', 'Je veux de Anvers', 'la ou le', 'le héros', 'le hasard',
      'op de achterkant en de uitgang', 'Cartas de amor', 'Museo de historia', 'le e muet', 'entre le a et le b', 'de a à z',
      'la ola', 'le one man show', 'le uhlan', 'un la aigu']) none(t);
  });
  it('flags an elision before an aspirated h', () => {
    const h = one("l'haricot vert");
    assert.equal(h.ruleId, 'fr-elision-h-aspire');
    assert.equal(h.suggestion, 'le/la haricot');
    assert.equal(one('L’hasard fait bien').suggestion, 'Le/la hasard');
    assert.equal(one("d'huit heures").suggestion, 'de huit');
    for (const t of ["l'homme", "l'héroïne", "l'hôtel", "d'habitude", "l'huître", "l'huitre", "l'hiver", "d'Haïti", "l'haïtien", "d'haïtiens"]) none(t);
    assert.equal(one('Je les hais, la haine; l’haine.').ruleId, 'fr-elision-h-aspire');
  });
  it('fr-capital-accent: sentence-initial A for the preposition', () => {
    assert.equal(one('A propos de nous').suggestion, 'À');
    assert.equal(one('Bonjour. A partir de lundi, ouvert.').matched, 'A');
    assert.equal(one('A l’heure actuelle, rien.').suggestion, 'À');
    for (const t of ['Plan A pour vous', 'Elle a la voiture', 'À propos de nous', 'A-t-il fini ?', 'Vitamine A']) none(t);
  });
  it('me/te/se are medium confidence (foreign fragments)', () => {
    const h = one('Il se est levé.');
    assert.equal(h.suggestion, "s'est");
    assert.equal(h.confidence, 'medium');
  });
  it('keeps the apostrophe style of the text', () => {
    assert.equal(one('Je pense qu’elle sait que il viendra.').suggestion, 'qu’il');
  });
  it('stays silent on accepted forms', () => {
    for (const t of [
      'Il faut que Yves vienne.', 'Je pense que oui.', 'Puis-je avoir un café ?', 'Prends-le aussi.',
      'Est-ce que vous venez ?', "lorsqu'il arrive", 'Lorsque Anne arrive.', 'Ça se termine.', 'Il ne sait si elle vient.',
      'Il se hâte.', 'Je hais les lundis.', 'Utilisez `que il` en code.', 'Il a dit « que il vienne ».',
    ]) none(t);
  });
});

describe('fr-hyphen-locution', () => {
  const cases: Array<[string, string, string]> = [
    ["Écrivez, c'est à dire envoyez.", "c'est à dire", "c'est-à-dire"],
    ['Voir ci dessus.', 'ci dessus', 'ci-dessus'],
    ['Veuillez trouver ci joint le devis.', 'ci joint', 'ci-joint'],
    ['Il habite là bas.', 'là bas', 'là-bas'],
    ['au dessus de la porte', 'au dessus', 'au-dessus'],
    ['par dessus le mur', 'par dessus', 'par-dessus'],
    ['Prenez celui ci.', 'celui ci', 'celui-ci'],
    ['Ils l’ont fait eux même.', 'eux même', 'eux-mêmes'],
    ['Faites-le vous même.', 'vous même', 'vous-même'],
    ['Quelques uns sont venus.', 'Quelques uns', 'Quelques-uns'],
    ['Prenez rendez vous en ligne.', 'rendez vous', 'rendez-vous'],
    ['Un rendez vous demain.', 'rendez vous', 'rendez-vous'],
  ];
  for (const [text, matched, suggestion] of cases) {
    it(`flags "${matched}"`, () => {
      const h = one(text);
      assert.equal(h.ruleId, 'fr-hyphen-locution');
      assert.equal(h.matched, matched);
      assert.equal(h.suggestion, suggestion);
    });
  }
  it('stays silent on accepted forms', () => {
    for (const t of [
      'Il est en dessous de la moyenne.', 'C’est celle la plus chère.', 'Rendez-vous demain.', 'Elle même si elle pleure, rit.',
      'Nous l’avons fait nous-mêmes.', 'Vous rendez service.', 'Au-delà des mots.', 'au delà des mots', 'Je l’ai vu ce mardi-là.',
      'c’est-à-dire', 'Lui même pas.', 'Nous livrons chez vous même le dimanche.', 'Il travaille pour eux même la nuit.',
    ]) none(t);
  });
});

describe('fr-calendar-lowercase', () => {
  it('flags a capitalized month or weekday with a date cue', () => {
    assert.equal(one('Le 3 Mars 2026, nous ouvrons.').suggestion, 'mars');
    assert.equal(one('Nous fermons le Lundi.').suggestion, 'lundi');
    assert.equal(one('Ouvert en Septembre.').suggestion, 'septembre');
    assert.equal(one('Réunion le Mardi 5 mai.').matched, 'Mardi');
    assert.equal(one('Nous ouvrons le 1er Juillet 2026.').matched, 'Juillet');
  });
  it('keeps holidays, names, sentence starts, and liturgical days', () => {
    for (const t of [
      'Le 14 Juillet est férié.', 'Fête du 1er Mai.', 'Mars est une planète.', 'Lundi 5 mai, réunion.', 'Le Vendredi saint est férié.',
      'Le Mardi gras.', 'Mars 2026 a été froid.', 'Le « Mardi » est un titre.', 'Nous fermons le lundi.', 'La société Mars recrute.',
      'MARS 2026', 'Le Lundi au soleil est une chanson.', 'Il est arrivé en Mai 68.', 'Le Mardi Gras.', 'Le Vendredi Saint.',
      '- Lundi 3 mars : atelier', '* Samedi 12 avril', '<li>Lundi 3 mars</li>', '| Lundi 9 | fermé |', '1. Lundi 3 mars',
    ]) none(t);
  });
});

describe('fr-ordinal-abbreviation', () => {
  it('flags -ème, -ième, -ère, and -ier endings', () => {
    assert.equal(one('Au 2ème étage.').suggestion, '2e');
    assert.equal(one('les 3ièmes places').suggestion, '3es');
    assert.equal(one('Le XXème siècle.').suggestion, 'XXe');
    assert.equal(one('La 1ère fois.').suggestion, '1re');
    assert.equal(one('le 1ier mai').suggestion, '1er');
    assert.equal(one('les 1ères places').suggestion, '1res');
    assert.equal(one('le 3iéme jour').suggestion, '3e');
    assert.equal(one('Elle mêmes, elle sait.').suggestion, 'Elle-même');
  });
  it('accepts the standard forms', () => {
    for (const t of ['le 10e étage', 'Napoléon Ier', 'la 1re fois', 'le 1er mai', 'le XXe siècle', 'les 2es', 'nième fois']) none(t);
  });
});

describe('fr-etc-punctuation', () => {
  it('flags etc. with extra dots or without its period', () => {
    assert.equal(one('Pommes, poires, etc...').matched, 'etc...');
    assert.equal(one('Pommes, poires, etc…').matched, 'etc…');
    assert.equal(one('Pommes, poires, etc, et autres.').matched, 'etc');
  });
  it('accepts etc. and Unix paths', () => {
    for (const t of ['Pommes, poires, etc. Et autres.', 'Copiez le fichier dans /etc/hosts maintenant.', 'Ouvrez etc/nginx ici.']) none(t);
  });
});

describe('fr-punctuation-spacing', () => {
  it('flags missing spaces before : ; ! ? and inside « » (france)', () => {
    const hits = findFrenchSpellingIssues('Attention: danger. Vraiment? Oui; non! Il a dit «bonjour» hier.', { punctuationSpacing: 'france' });
    assert.deepEqual(hits.map((h) => h.matched), ['Attention:', 'Vraiment?', 'Oui;', 'non!', '«', '»']);
    assert.ok(hits.every((h) => h.ruleId === 'fr-punctuation-spacing' && h.confidence === 'medium'));
    assert.equal(hits[0].suggestion, 'Attention\u00a0:');
    assert.equal(hits[1].suggestion, 'Vraiment\u00a0?');
    // The narrow space only when the text already uses it.
    assert.equal(findFrenchSpellingIssues('Oui\u202f! Non?', { punctuationSpacing: 'france' })[0].suggestion, 'Non\u202f?');
  });
  it('auto (default) follows the text\'s own convention', () => {
    none('Bonjour! Ça va? Oui: bien.');
    none('Bonjour ! Ça va? Super!');
    const hits = findFrenchSpellingIssues('Bonjour ! Ça va ? Oui : bien. Vraiment!');
    assert.deepEqual(hits.map((h) => h.matched), ['Vraiment!']);
    assert.match(hits[0].explanation, /in 2 of 3 places/);
    // Guillemets follow the majority too: Swiss romand papers and some French
    // dailies glue them as house style.
    none('Il a dit «bonjour» et «merci».');
    const q = findFrenchSpellingIssues('Il a dit « bonjour » et « merci », puis «salut».');
    assert.deepEqual(q.map((h) => h.suggestion), ['«\u00a0', '\u00a0»']);
    assert.match(q[0].explanation, /in 4 of 6 places/);
    assert.equal(findFrenchSpellingIssues('Il a dit «bonjour».', { punctuationSpacing: 'france' }).length, 2);
  });
  it('quebec checks only the colon and guillemets; off checks nothing', () => {
    assert.deepEqual(findFrenchSpellingIssues('Vraiment? Note: oui.', { punctuationSpacing: 'quebec' }).map((h) => h.matched), ['Note:']);
    none('Vraiment? Note: oui. «x»', { punctuationSpacing: 'off' });
  });
  it('accepts spaces, times, URLs, emoticons, and code', () => {
    for (const t of [
      'Attention : danger.', 'Vraiment ?', 'Vraiment\u202f?', 'Il est 14:30 maintenant.', 'Voir https://exemple.fr/a?b=c pour plus.',
      'Super ;)', 'Lancez `npm run test:unit` maintenant.', 'Il a dit « bonjour » hier.', 'Il a dit «\u00a0bonjour\u00a0» hier.',
    ]) none(t);
  });
});

describe('protection and performance', () => {
  it('skips protected terms (case-sensitive)', () => {
    none('Contactez Lorsque il pleut SA.', { protectedTerms: ['Lorsque il pleut'] });
    assert.equal(findFrenchSpellingIssues('Contactez Lorsque il pleut SA.').length, 1);
    // A capitalized next word is a name or title, not a missing elision.
    none('Il dit que Elle est un magazine.');
    // French words on the foreign list do not silence French text.
    assert.equal(one('Je ai dit non.').matched, 'Je ai');
    assert.equal(one('Le 1er avril, il dit que le enfant dort.').matched, 'le enfant');
  });
  it('reports original UTF-16 offsets after astral characters', () => {
    const text = '😀 Je pense que il viendra.';
    const h = one(text);
    assert.equal(text.slice(h.index, h.end), 'que il');
  });
  it('stays linear on long runs', () => {
    const t0 = Date.now();
    findFrenchSpellingIssues('a'.repeat(200000) + ' que il');
    findFrenchSpellingIssues('Note: oui. '.repeat(20000));
    findFrenchSpellingIssues('«'.repeat(50000));
    assert.ok(Date.now() - t0 < 3000, `took ${Date.now() - t0} ms`);
  });
});

describe('review round 3: precision on real web copy', () => {
  it('stays silent on Dutch and English fragments (bilingual pages)', () => {
    for (const t of ['Heb je een vraag over de auto?', 'Wat kan je ons vertellen over de app?', 'Please tell me about the index.',
      'Bekijk de info en de agenda op onze website.', 'Ze willen te eten hebben.']) none(t);
    // French in the same text is still checked.
    assert.equal(one('Heb je een vraag? Je ai une question.').matched, 'Je ai');
  });
  it('skips list bullets, event names, and street names in the calendar rule', () => {
    for (const t of ['• Lundi 3 mars : ouverture.', '– Mardi 4 mars : visite.', '· Mercredi 5 mars', '• Mars 2026 : lancement',
      'Le Vendredi fou commence le 28 novembre.', 'Un Jeudi noir à la bourse le 24 octobre.',
      'Rendez-vous rue du 8 Mai 1945.', 'Place du 18 Juin 1940, à Paris.', 'Fête nationale le 1er Août à Berne.', 'La Saint-Jean, le 24 Juin au Québec.']) none(t);
    assert.equal(one('Nous serons fermés le Lundi 3 mars.').suggestion, 'lundi');
  });
  it('narrows the aspirated-h prefixes (hurluberlu, harpastum) and keeps the true ones', () => {
    none("C'est l'hurluberlu du quartier et l'harpastum romain.");
    none("Le berceau de l'hooliganisme.");
    for (const t of ["l'hurlement", "l'harpe", "l'hacker", "l'hashtag", "l'handball", "l'hooligan", "l'hayon", "l'hussard"]) {
      assert.equal(one(t).ruleId, 'fr-elision-h-aspire', t);
    }
  });
  it('does not elide before énième', () => none('Pour la énième fois, merci.'));
  it('reports one-letter Roman ordinals with ème', () => {
    assert.equal(one('Sous la Vème République.').suggestion, 'Ve');
    assert.equal(one('Au Xème siècle.').suggestion, 'Xe');
    none('Le Ve siècle et la Ve République.');
  });
  it('treats HTML entities as markup and &nbsp; as a space', () => {
    none('Bonjour&nbsp;! Merci&nbsp;! Ça va&nbsp;?');
    assert.deepEqual(findFrenchSpellingIssues('Bonjour&nbsp;! Merci&nbsp;! Salut!').map((h) => h.matched), ['Salut!']);
    none('Caf&eacute; ou th&eacute;&nbsp;? Oui&#160;!', { punctuationSpacing: 'france' });
  });
  it('keeps the style of English titles in a spaced text', () => {
    none('Il a gagné à Jeopardy! Ensuite ? Il a crié : Goal! Bravo !');
  });
  it('skips condition lists, the verb rendre, and pronoun + même before a possessive', () => {
    for (const t of ['- A la nationalité belge', 'Si vous le rendez vous aurez un bon.', 'Pour elle même son mari était fier.']) none(t);
  });
});

describe('fixed locutions (OQLF)', () => {
  it('euphonic t', () => {
    assert.equal(one('Y a t il un problème ?').suggestion, 'a-t-il');
    assert.equal(one("A-t'il compris ?").suggestion, 'A-t-il');
    assert.equal(one('Va t-elle venir ?').suggestion, 'Va-t-elle');
    for (const t of ['Mange-t-on ici ? Va-t-en. Méfie-t’en.', 'La lettre t il faut l’écrire.', 'Y a-t-il un problème ?']) none(t);
  });
  it('vis-à-vis', () => {
    assert.equal(one('Vis à vis de la loi.').suggestion, 'Vis-à-vis');
    none('Vis-à-vis de la loi, une vis à bois.');
  });
  it('est-ce que only in questions', () => {
    assert.deepEqual(findFrenchSpellingIssues("Est ce que tu viens ? Qu'est ce qui se passe ? Pourquoi est ce qu'il part ?").map((h) => h.suggestion),
      ['Est-ce', 'est-ce', 'est-ce']);
    none("C'est ce que je veux. Le problème est ce que tu dis. Est-ce que tu viens ?");
    none("Ce qu'est ce que nous appelons la liberté reste flou.");
  });
  it('quel que soit', () => {
    assert.equal(one('Quelque soit le prix.').suggestion, 'Quel que soit or Quelle que soit');
    assert.equal(one('quelques soient vos choix').suggestion, 'quels que soient or quelles que soient');
    none('Quel que soit le prix, quelque temps après, quelques soirs. Le vin vieillit en quelque fût de chêne.');
  });
  it('en termes de', () => {
    assert.equal(one('En terme de qualité.').suggestion, 'En termes');
    assert.equal(one('en terme d’emploi').suggestion, 'en termes');
    none('En termes de qualité, à long terme de nouveaux défis, au terme de la loi.');
  });
});

describe('review round 4', () => {
  it('euphonic t stays linear on 200k characters', () => {
    const t0 = Date.now();
    findFrenchSpellingIssues('a t il '.repeat(30000));
    assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
  });
  it('unclosed tags stay linear (shared protectText)', () => {
    const t0 = Date.now();
    findFrenchSpellingIssues('<i>'.repeat(70000));
    assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
    none('Voir <i>que il</i> et <em>la école</em> ici.');
  });
  it('Dutch and English after je/me/te/se stay silent', () => {
    for (const t of ['Bereken je hypotheek online.', 'Hoe is je humeur vandaag?', 'Vergeet je horloge niet.', 'Ze willen te hydrateren.',
      'Verleng je abonnement.', 'Neem je auto mee.', 'Zet de auto in de garage.', 'Give me a break.', 'Show Me a Hero']) none(t);
    assert.equal(one('Je habite à Liège.').suggestion, "J'habite");
    assert.equal(one('Il ne a rien dit.').matched, 'ne a');
    assert.equal(one('Je y vais.').matched, 'Je y');
  });
  it('même as an adverb, rendez after vous les/leur, calendar titles and the planet', () => {
    for (const t of ['Chez vous même avec un petit budget.', 'Chez vous même sur mobile.', 'Si vous les rendez vous serez remboursé.',
      'Le service que vous leur rendez vous honore.', 'Lisez le Journal du Dimanche.', 'Le Club du Mardi se réunit.',
      'Depuis Mars, la sonde envoie des images.', 'La mission Mars 2020 a réussi.']) none(t);
    assert.equal(one('Le 3 Mars, nous fermons.').suggestion, 'mars');
  });
});

describe('review round 5', () => {
  it('paired-tag masking matches the old lazy regex (fuzz)', () => {
    const OLD = /<(h[1-6]|pre|code|script|style|title|cite|q|em|i)\b[^>]*>[^]*?<\/\1\s*>/gi;
    const parts = ['<i>', '</i>', '<em>', '</em>', '<i title="', '">', '<q ', '</q>', '<I>', '</EM >', '<h2>', '</h2>', 'x', ' ', '>', '<', 'que il'];
    const mask = (m: string) => '#'.repeat(m.length);
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let n = 0; n < 20000; n++) {
      const s = Array.from({ length: 1 + Math.floor(rnd() * 14) }, () => parts[Math.floor(rnd() * parts.length)]).join('');
      assert.equal(maskPairedTags(s, mask), s.replace(OLD, mask), s);
    }
    none('<i title="<em>">Je ai le 3 Mars</em> x');
  });
  it('opening tags without > stay linear', () => {
    const t0 = Date.now();
    findFrenchSpellingIssues('<i a'.repeat(50000));
    assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
  });
  it('Dutch nouns after je that LeXiK knows as participles or rare verbs stay silent', () => {
    for (const t of ['Download je offerte.', 'Je agenda staat vol.', 'Verbeter je expertise.', 'Le je est un autre.']) none(t);
    assert.equal(one('Je aime le café.').suggestion, "J'aime");
  });
  it('keeps capitalized French names in the spacing rule', () => {
    const hits = findFrenchSpellingIssues('Voyage en France : oui. Visite en Italie : oui. Retour en Espagne: non.');
    assert.deepEqual(hits.map((h) => h.matched), ['Espagne:']);
  });
});
