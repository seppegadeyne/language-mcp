/**
 * Selected French spelling and typography rules for check_french_text.
 * C Hunspell remains the word-check engine; this layer finds errors that a
 * word-by-word dictionary check cannot see because every word is valid on its
 * own: a missing elision (que il), a missing hyphen (c'est à dire, celui ci),
 * a capitalized month or weekday in a date, a nonstandard ordinal (2ème),
 * etc. with dots, and missing spaces before : ; ! ? or inside « ».
 *
 * Same contract as src/dutch-spelling.ts: closed, source-backed patterns,
 * stable rule IDs, original UTF-16 offsets, a confidence, and the source.
 * Code, markup, links, headings, quotations, and protected terms are masked
 * with the same length-preserving barriers. Not a grammar checker.
 */
import { getZipf } from './frequency.js';
import { frenchLexiconAvailable, lookupFrenchWord } from './lexicon-fr.js';
import { bounded, protectText, SPACE, WORD_EDGE, type DutchSpellingIssue } from './dutch-spelling.js';

/** Same shape as the Dutch findings, so the server prints both the same way. */
export type FrenchSpellingIssue = DutchSpellingIssue;

/**
 * Spacing before : ; ! ? and inside « ». France and Belgium put a
 * non-breaking space before all four signs; the OQLF (Quebec) only before
 * the colon. Both put one inside guillemets. Real Belgian web copy is split
 * (measured: 22% of marks glued, most sites internally consistent), so the
 * default "auto" follows the text's own convention and reports only marks
 * that deviate from it.
 */
export type PunctuationSpacing = 'auto' | 'france' | 'quebec' | 'off';

export interface FrenchSpellingOptions {
  /** Case-sensitive names or titles; horizontal whitespace may vary. */
  protectedTerms?: string[];
  punctuationSpacing?: PunctuationSpacing;
}

type Rule = Pick<FrenchSpellingIssue, 'ruleId' | 'explanation' | 'confidence' | 'source'>;
const CHECKED = '2026-12-01';
const OQLF = 'https://vitrinelinguistique.oqlf.gouv.qc.ca/';
const CLES = 'https://nos-langues.canada.ca/fr/cles-de-la-redaction/';

function rule(ruleId: string, name: string, url: string, section: string, explanation: string, confidence: Rule['confidence'] = 'high'): Rule {
  return { ruleId, explanation, confidence, source: { name, url, rule: section, checked: CHECKED } };
}

const BDL = 'OQLF Banque de dépannage linguistique';
const CLES_NAME = 'Clés de la rédaction (Translation Bureau, Canada)';

const ELISION = rule('fr-elision', BDL, OQLF + '21737/lorthographe/elision-et-apostrophe/elision-obligatoire',
  'Cas où l’élision est obligatoire',
  'Elide this word before a vowel: que, jusque, je, ne, and ce drop their final e, and si becomes s\' before il and ils.');
const ELISION_PRONOUN = rule('fr-elision', BDL, OQLF + '21737/lorthographe/elision-et-apostrophe/elision-obligatoire',
  'Pronoms je, me, te, se et ce',
  'Elide me, te, or se before a vowel. Review it when the phrase is not French (English "me", Spanish "se").', 'medium');
const ELISION_CONJ = rule('fr-elision', CLES_NAME, CLES + 'lorsque-puisque-quoique',
  'Élision',
  'Elide lorsque, puisque, and quoique before il(s), elle(s), on, en, un, and une; every reference agrees on these words.');
const HYPHEN_DIRE = rule('fr-hyphen-locution', 'Dictionnaire de l’Académie française, 9th edition',
  'https://www.dictionnaire-academie.fr/article/A9C1443', 'c’est-à-dire',
  'The conjunction c\'est-à-dire takes two hyphens.');
const HYPHEN_CI_LA = rule('fr-hyphen-locution', BDL, OQLF + '23480/la-grammaire/ladverbe/les-particules-adverbiales-ci-et-la',
  'Ceci, et autres constructions formées avec ci / Cela, et autres constructions formées avec là',
  'This adverb formed with ci, là, au, or par takes a hyphen (ci-dessus, là-bas, au-dessus, par-dessus). Without au or par, en dessous stays two words.');
const HYPHEN_DEMONSTRATIVE = rule('fr-hyphen-locution', BDL, OQLF + '23353/la-ponctuation/trait-dunion/le-trait-dunion-comme-lien-grammatical',
  'Ci et là',
  'Join ci or là to the demonstrative pronoun with a hyphen (celui-ci, celle-là).');
const HYPHEN_MEME = rule('fr-hyphen-locution', BDL, OQLF + '23353/la-ponctuation/trait-dunion/le-trait-dunion-comme-lien-grammatical',
  'Même précédé d’un pronom personnel',
  'Join même to the personal pronoun before it with a hyphen; même agrees with a plural pronoun (eux-mêmes). Nous-même and vous-même stay singular for one person.',
  'medium');
const HYPHEN_QUELQUES = rule('fr-hyphen-locution', BDL, OQLF + '23437/la-grammaire/les-pronoms/pronoms-indefinis/le-pronom-indefini-quelquun',
  'Quelques-uns, quelques-unes',
  'The pronoun quelques-uns (quelques-unes) takes a hyphen.');
const HYPHEN_RDV = rule('fr-hyphen-locution', 'OQLF Grand dictionnaire terminologique',
  OQLF + 'fiche-gdt/fiche/8404660/rendez-vous', 'rendez-vous',
  'The noun rendez-vous takes a hyphen.');
const T_EUPHONIC = rule('fr-hyphen-locution', BDL, OQLF + '22513/la-prononciation/prononciation-de-certaines-lettres/emploi-du-t-euphonique',
  'Ajout d’un T euphonique lors de l’inversion du verbe et du sujet',
  'The euphonic t between an inverted verb and il, elle, or on takes a hyphen on both sides (a-t-il, y a-t-il, va-t-elle).');
const VIS_A_VIS = rule('fr-hyphen-locution', BDL, OQLF + '23894/la-syntaxe/les-prepositions/preposition-devant-un-nom/la-preposition-vis-a-vis-de',
  'VIS-À-VIS, VIS-À-VIS DE', 'Vis-à-vis is written with two hyphens.');
const EST_CE = rule('fr-hyphen-locution', BDL, OQLF + '23353/la-ponctuation/trait-dunion/le-trait-dunion-comme-lien-grammatical',
  'Trait d’union entre le verbe et le pronom sujet inversé',
  'In a question, the inverted ce is joined to the verb with a hyphen: est-ce que, qu\'est-ce qui.', 'medium');
const QUEL_QUE = rule('fr-locution', BDL, OQLF + '21570/la-grammaire/les-homophones-grammaticaux/les-homophones-quelque-et-quel-que',
  'QUELQUE et QUEL QUE', 'Before the verb être in the subjunctive, write quel que in two words and agree quel with the subject: quel que soit le prix, quelle que soit la date, quels que soient vos choix.', 'medium');
const EN_TERMES = rule('fr-locution', BDL, OQLF + '23438/banque-de-depannage-linguistique/le-vocabulaire/expressions-et-tournures-particulieres/emploi-de-la-locution-en-termes-de',
  'EN TERMES DE', 'In the locution en termes de, termes is always plural.');
const CAL_MONTH = rule('fr-calendar-lowercase', CLES_NAME, CLES + 'mois', 'Majuscule/minuscule',
  'Months are lowercase in French. This date context suggests a month; keep the capital for a holiday name (le 14 Juillet) or a proper name.',
  'medium');
const CAL_DAY = rule('fr-calendar-lowercase', BDL,
  OQLF + '22685/la-grammaire/le-nom/nombre-des-noms-dans-certains-emplois/cas-particuliers-du-nombre-du-nom/pluriel-des-jours-de-la-semaine-et-des-divisions-de-la-journee',
  'Jours de la semaine', 'Weekdays are lowercase in French. This time context suggests a weekday; keep the capital for a name or title.',
  'medium');
const ORDINAL = rule('fr-ordinal-abbreviation', BDL,
  OQLF + '24271/les-abreviations-et-les-symboles/les-abreviations/cas-particuliers-dabreviations/abreviation-de-ladjectif-numeral-ordinal',
  'Finales déconseillées',
  'Abbreviate French ordinals as 1er, 1re, 2e, 3e (plural 1ers, 2es), not with -ème, -ième, -ère, or -ier.');
const ETC = rule('fr-etc-punctuation', CLES_NAME, CLES + 'etc-et-cetera', 'Point final et points de suspension après etc.',
  'Write etc. with one abbreviation period: never etc... or etc… and never etc without its period.');
const SPACING_COLON = rule('fr-punctuation-spacing', BDL,
  OQLF + '22039/la-typographie/espacement/espacement-avant-et-apres-les-signes-de-ponctuation-et-les-symboles',
  'Deux-points', 'Put a non-breaking space before the colon in French (U+00A0).', 'medium');
const SPACING_DOUBLE = rule('fr-punctuation-spacing',
  'Lexique des règles typographiques en usage à l’Imprimerie nationale (France); OQLF spacing table',
  OQLF + '22039/la-typographie/espacement/espacement-avant-et-apres-les-signes-de-ponctuation-et-les-symboles',
  'Point-virgule, point d’exclamation, point d’interrogation',
  'France and Belgium put a non-breaking space (U+00A0, or the narrow U+202F) before ; ! and ?. The OQLF (Quebec) does not; pass punctuation_spacing "quebec" for that convention.',
  'medium');
const ELISION_ARTICLE = rule('fr-elision', BDL, OQLF + '21737/lorthographe/elision-et-apostrophe/elision-obligatoire',
  'Déterminant défini le / la; préposition de',
  'Elide le, la, and de before a vowel or a mute h (l\'école, l\'hôtel, d\'abord). Review it when the next word is a name, a number, or not French.',
  'medium');
const H_ASPIRE_RULE = rule('fr-elision-h-aspire', BDL, OQLF + '22203/la-prononciation/prononciation-de-certaines-lettres/la-prononciation-du-h-aspire',
  'Liste des principaux mots qui commencent par un h aspiré',
  'This word starts with an aspirated h (h aspiré): no elision before it (le haricot, la honte, de hasard, je hais). Use le or la according to the gender.');
const CAPITAL_A = rule('fr-capital-accent', BDL, OQLF + '21438/la-typographie/majuscules/regles-generales-demploi-de-la-majuscule/accents-tremas-et-cedilles-aux-lettres-majuscules',
  'Majuscules : accents, trémas et cédilles',
  'Capitals keep their accents in French: the preposition à is À at the start of a sentence (À propos, À partir de).',
  'medium');
const SPACING_GUILLEMET = rule('fr-punctuation-spacing', BDL,
  OQLF + '22039/la-typographie/espacement/espacement-avant-et-apres-les-signes-de-ponctuation-et-les-symboles',
  'Guillemets français', 'Put a non-breaking space inside French guillemets: « texte ».', 'medium');

// (?=x) before a lookbehind with SPACE: see the note on lookbehinds in src/b1rules-fr.ts.
const NOT_EDGE = `(?!${WORD_EDGE})`;
const NOT_AFTER = `(?<!${WORD_EDGE})`;
const VOWEL_WORD = '[aàâäeéèêëiîïoôöuùûüyœæ][\\p{Ll}]*';
const PRONOUNS_AFTER_CONJ = 'il|ils|elle|elles|on|en|un|une';
// Que always elides before a vowel; the list is closed for precision (que oui, que onze).
const AFTER_QUE = 'il|ils|elle|elles|on|en|un|une|à|au|aux|avec|ainsi|alors|aucun|aucune|eux';
const AFTER_JUSQUE = 'à|au|aux|ici|où|alors|en';

// Aspirated h (OQLF list of the main h aspiré words, with derivatives).
// héros is aspirated, héroïne and héroïque are not; huître (also huitre) is not.
const H_ASPIRE = /^(?:hâbl|hach|hackers?$|hackeuses?$|hashtags?$|handball(?:eur|eurs|euse|euses)?$|hobbys?$|hobbies$|hooligans?$|halet|hèle|hél(?:er|ez|ons|é)$|hayon|hussard|hagard|haie|haill|hain|haï(?!t)|hais$|hait$|hâl|halte|halls?$|halos?$|hamac|hamburger|hameau|hampe|hamster|hanche|handica|hangar|hanneton|hant|happ|harang|haras|harass|harc[eè]l|hardi|harem|hareng|harfang|hargn|haricot|harnach|harnais|harpe|harpes$|harpiste|harpon|harpie|harpagon|hasard|hât|hauss|haut|havre|henni|héros$|hériss|hernie|héron|hêtre|heurt|hibou|hic$|hideu|hiérarch|hippie|hiss|hoch|hockey|holland|homard|hongr|hont|hoquet|horde|hors$|hotte|houblon|houill|houle|houpp|hourra|housse|houx|huard|hublot|huche|hu(?:e|ée|ées|és|er|ent|ait)$|hugueno|hum(?:e|es|er|ent|é)$|hurl(?!ub)|huron|husky|hutte|huit(?:ième|ièmes|aine|aines|s)?$)/i;
// Common words with a mute h (h muet): the only h-words the missing-elision
// rule reports, so a gap in the aspirated list never produces a wrong l'.
const H_MUET = /^(?:habil|habit|haleine|hallucin|haltère|harmoni|hébe?rg|hect|hélice|hélicopt|hémi|hémorr|hépat|herb|hérédit|hérit|héroï|hésit|heure|heureu|hexagon|hier$|hippo|hirondel|histoi|histor|hiver|hommage|homme|homolog|honnêt|honneu|honor|hôpita|horair|horizon|horlog|hormon|horreu|horribl|horticul|hospital|hôte|hôtel|huil|huissier|huîtr|humain|humani|humbl|humeu|humid|humili|humou|hydr|hygièn|hymne|hyper|hypno|hypoth|hystér)/i;
// After le, la, de: words that start with a vowel but do not elide (le onze,
// la une, de un à trois) or are not nouns, adjectives, or verbs (et, ou, à).
const NO_ARTICLE_ELISION = new Set(['et', 'ou', 'où', 'à', 'au', 'aux', 'onze', 'onzième', 'onzièmes', 'oui', 'un', 'une', 'uns', 'unes', 'ouate', 'ouistiti', 'ouf', 'ululement', 'en', 'y', 'avec', 'après', 'avant', 'entre', 'est', 'ainsi', 'alors', 'aussi', 'encore', 'il', 'ils', 'on', 'énième', 'énièmes', 'ola', 'one', 'uhlan', 'oh', 'ah', 'euh', 'aigu',
  // Spanish, Portuguese, and Italian words that French subtitles use often enough
  // to be in the frequency table (Cartas de amor, Casa de agua).
  'amor', 'amore', 'amigo', 'amigos', 'amiga', 'alma', 'agua', 'ahora', 'aqui', 'eso', 'esta', 'este', 'ella', 'ello', 'uno', 'una', 'ora', 'oro', 'anno', 'arte', 'esperanza']);

// Dutch and English function words that are not French words. A sentence with
// two of them (or one in a very short sentence) is treated as foreign text, so
// the elision rules stay silent on bilingual pages.
// Not listed: words that are also French (dit, met, van, er from 1er, for, are).
const FOREIGN_FUNCTION_WORDS = new Set([
  'een', 'het', 'wat', 'kan', 'heb', 'hebt', 'hebben', 'zijn', 'niet', 'voor', 'ook', 'maar', 'bij', 'naar', 'uit',
  'dat', 'deze', 'wij', 'jij', 'ons', 'onze', 'uw', 'wordt', 'worden', 'kunnen', 'moet', 'zal', 'hoe', 'waar', 'wie', 'welke', 'jullie', 'meer', 'geen', 'om', 'als', 'op', 'aan', 'tot', 'door', 'ze', 'zij', 'hij', 'wil', 'willen',
  'zet', 'neem', 'raadpleeg', 'bekijk', 'verleng', 'vergeet', 'bereken', 'klik', 'lees', 'vul', 'stuur', 'vraag', 'kom', 'ga',
  'doe', 'mee', 'in', 'graag', 'daar', 'wel', 'nog', 'alle', 'mijn', 'jouw', 'heeft', 'bent', 'zo',
  'download', 'verbeter', 'staat', 'klaar', 'vol', 'is', 'was',
  'the', 'and', 'of', 'to', 'with', 'you', 'your', 'this', 'that', 'about', 'is', 'be', 'have', 'has', 'will', 'can', 'our', 'we', 'they', 'it', 'not', 'from', 'by', 'tell', 'what', 'how',
]);

/** Length-preserving mask: space entities end in \x01 (a space), others become NUL. */
function maskEntities(t: string): string {
  return t.replace(/&(?:[a-zA-Z]{2,8}|#\d{2,6}|#x[\da-fA-F]{2,5});/g, (e) =>
    /^&(?:nbsp|#160|#xa0|#8239|#x202f|thinsp|#8201|ensp|emsp);$/i.test(e) ? '\0'.repeat(e.length - 1) + '\x01' : '\0'.repeat(e.length));
}

/**
 * je, ne, me, te, se are followed by a verb, a pronoun, or an adverb, never by a
 * noun: Dutch "verleng je abonnement" stays silent. Without the lexicon: true.
 */
function verbLike(w: string, clitic: string): boolean {
  const entries = lookupFrenchWord(w);
  if (entries.length === 0) return !frenchLexiconAvailable();
  // je needs a first-person form (Dutch "je agenda" is a past form of agender);
  // a bare participle never follows a clitic (Dutch "je offerte").
  const je = /^je$/i.test(clitic);
  return entries.some((e) => /^(?:PRON|ADV)$/.test(e.upos) || (/^(?:VERB|AUX)$/.test(e.upos)
    && !e.feats.some((f) => f.includes('VerbForm=Part'))
    && (!je || e.feats.some((f) => f.includes('Person=1')))));
}

function foreignSentence(t: string, index: number): boolean {
  const lo = Math.max(0, index - 300);
  const hi = Math.min(t.length, index + 300);
  const before = t.slice(lo, index);
  const start = lo + Math.max(...['.', '!', '?', '\n'].map((c) => before.lastIndexOf(c))) + 1;
  const rest = t.slice(index, hi).search(/[.!?\n]/);
  const words = t.slice(start, rest < 0 ? hi : index + rest).toLowerCase().match(/[\p{L}]+/gu) ?? [];
  const hits = words.filter((w) => FOREIGN_FUNCTION_WORDS.has(w)).length;
  return hits >= 2 || (hits === 1 && words.length <= 4);
}

const WEEKDAYS = 'lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche';
const MONTHS = 'janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre';
// Holiday names keep their capital (Clés de la rédaction, "mois").
// France, Belgium, Switzerland (1er Août), and Quebec (24 Juin, 1er Juillet).
const HOLIDAYS = new Set(['1er mai', '8 mai', '14 juillet', '21 juillet', '15 août', '11 novembre', '1er août', '24 juin', '1er juillet']);

/** Return review findings without modifying the caller's source text. */
export function findFrenchSpellingIssues(text: string, options: FrenchSpellingOptions = {}): FrenchSpellingIssue[] {
  const terms = options.protectedTerms ?? [];
  const t = protectText(text, terms);
  const hits: FrenchSpellingIssue[] = [];
  const add = (definition: Rule, index: number, end: number, suggestion: string) =>
    hits.push({ ...definition, matched: text.slice(index, end), suggestion, index, end });
  // Suggest the apostrophe the text already uses most.
  const curly = (text.match(/’/g)?.length ?? 0) > (text.match(/'/g)?.length ?? 0);
  const apos = curly ? '’' : "'";

  // --- Elision -----------------------------------------------------------
  const elide = (re: RegExp, definition: Rule, keep: number) => {
    for (const m of t.matchAll(re)) {
      const [first, next] = [m[1], m[2]];
      add(definition, m.index, m.index + m[0].length, first.slice(0, first.length - keep) + apos + next);
    }
  };
  elide(new RegExp(`${NOT_AFTER}(lorsque|Lorsque|LORSQUE|puisque|Puisque|PUISQUE|quoique|Quoique|QUOIQUE)${SPACE}(${PRONOUNS_AFTER_CONJ})${NOT_EDGE}`, 'gu'), ELISION_CONJ, 1);
  elide(new RegExp(`${NOT_AFTER}(que|Que|QUE)${SPACE}(${AFTER_QUE})${NOT_EDGE}`, 'gu'), ELISION, 1);
  elide(new RegExp(`${NOT_AFTER}(jusque|Jusque|JUSQUE)${SPACE}(${AFTER_JUSQUE})${NOT_EDGE}`, 'gu'), ELISION, 1);
  elide(new RegExp(`${NOT_AFTER}(si|Si|SI)${SPACE}(ils?)${NOT_EDGE}`, 'gu'), ELISION, 1);
  elide(new RegExp(`${NOT_AFTER}(ce|Ce|CE)${SPACE}(est|était|étaient)${NOT_EDGE}`, 'gu'), ELISION, 1);
  // After a hyphen the pronoun is inverted and does not elide: puis-je aller.
  // Open word classes need a French next word: Dutch "heb je een vraag",
  // "te eten", and English "tell me about" stay silent.
  const french = (w: string) => w.length > 1 && getZipf(w, 'fr') !== null;
  for (const [re, definition] of [
    // Not the noun "le je" (le je est un autre).
    [new RegExp(`(?=[jJnN]e)${NOT_AFTER}(?<!(?:le|Le|un|du)${SPACE})(je|ne|Je|Ne)${SPACE}(${VOWEL_WORD})${NOT_EDGE}`, 'gu'), ELISION],
    [new RegExp(`${NOT_AFTER}(me|te|se|Me|Se)${SPACE}(${VOWEL_WORD})${NOT_EDGE}`, 'gu'), ELISION_PRONOUN],
  ] as const) {
    for (const m of t.matchAll(re)) {
      // "a" only after ne (English "give me a"); y after any of them (j'y, s'y).
      const short = m[2] === 'y' || (m[2] === 'a' && /^ne$/i.test(m[1]));
      if (!(short || (french(m[2]) && verbLike(m[2], m[1]))) || foreignSentence(t, m.index)) continue;
      add(definition, m.index, m.index + m[0].length, m[1].slice(0, -1) + apos + m[2]);
    }
  }
  // A mute h elides like a vowel; only words on the mute-h list are reported.
  for (const m of t.matchAll(new RegExp(`${NOT_AFTER}(je|ne|que|me|te|se|Je|Ne|Que|Me|Se)${SPACE}(h[\\p{Ll}]*)${NOT_EDGE}`, 'gu'))) {
    if (!H_MUET.test(m[2]) || H_ASPIRE.test(m[2])) continue;
    // Dutch "je hypotheek", "te hydrateren": the clitics need a French verb after them.
    if (!french(m[2]) || foreignSentence(t, m.index) || (!/^que$/i.test(m[1]) && !verbLike(m[2], m[1]))) continue;
    add(/^[mts]e$/i.test(m[1]) ? ELISION_PRONOUN : ELISION, m.index, m.index + m[0].length, m[1].slice(0, -1) + apos + m[2]);
  }
  // le, la, de before a vowel or a mute h (medium: names, numbers, foreign text).
  for (const m of t.matchAll(new RegExp(`${NOT_AFTER}(le|la|de|Le|La|De)${SPACE}([\\p{Ll}]+)${NOT_EDGE}`, 'gu'))) {
    const next = m[2];
    // Single letters (le e muet, de a à z) and words outside the French frequency
    // table (Dutch "de uitgang", Spanish "de amor") are not reported.
    if (!french(next) || foreignSentence(t, m.index)) continue;
    const vowel = /^[aàâäeéèêëiîïoôöuùûüœæ]/.test(next) && !NO_ARTICLE_ELISION.has(next);
    const muteH = /^h/.test(next) && H_MUET.test(next) && !H_ASPIRE.test(next);
    if (!vowel && !muteH) continue;
    add(ELISION_ARTICLE, m.index, m.index + m[0].length, m[1][0] + apos + next);
  }
  // The reverse error: an elision before an aspirated h (l'haricot, d'hasard).
  for (const m of t.matchAll(new RegExp(`${NOT_AFTER}(l|d|qu|j|n|m|t|s|L|D|Qu|J|N)['’](h[\\p{Ll}]*)${NOT_EDGE}`, 'gu'))) {
    if (!H_ASPIRE.test(m[2])) continue;
    const full: Record<string, string> = { l: 'le', d: 'de', qu: 'que', j: 'je', n: 'ne', m: 'me', t: 'te', s: 'se' };
    const cap = (w: string) => (/^\p{Lu}/u.test(m[1]) ? w[0].toUpperCase() + w.slice(1) : w);
    const fix = `${cap(full[m[1].toLowerCase()])} ${m[2]}`;
    // The gender is unknown here, so l' gets both articles as one suggestion.
    add(H_ASPIRE_RULE, m.index, m.index + m[0].length, m[1].toLowerCase() === 'l' ? `${cap('le')}/la ${m[2]}` : fix);
  }

  // --- Accent on a capital A ---------------------------------------------
  // Sentence-initial "A" + a word that only follows the preposition à.
  for (const m of t.matchAll(new RegExp(`(?=A)(?<=(?:^|[.!?\\n\\0])[ \\t\\u00a0]*(?:(?:[-*+>]|\\d+[.)])[ \\t\\u00a0]+)?)A${SPACE}(?=(?:(?:propos|partir|bientôt|noter|savoir|retenir|découvrir|lire|voir|venir|travers|cause|côté|présent|condition|domicile|la|votre|vos|nous|vous|cette|ce|cet|ces|chaque|tout|toute|tous|toutes|quoi|qui|quel|quelle|moins|peine|nouveau|jamais|bientôt|demain)${NOT_EDGE}|l['’]))`, 'gu'))) {
    // "- A la nationalité belge": a condition list with an elided verb (il a).
    if (/^la\b/.test(t.slice(m.index + 2, m.index + 5)) && /[-*+•·–—▪◦][ \t\u00a0]*$/.test(t.slice(Math.max(0, m.index - 4), m.index))) continue;
    add(CAPITAL_A, m.index, m.index + 1, 'À');
  }

  // --- Hyphenated locutions -----------------------------------------------
  const hyphen = (re: RegExp, definition: Rule, fix: (parts: string[]) => string) => {
    for (const m of t.matchAll(re)) {
      const parts = m[0].split(/[ \t\u00a0]+/);
      add(definition, m.index, m.index + m[0].length, fix(parts));
    }
  };
  const join = (parts: string[]) => parts.join('-');
  hyphen(bounded(`c['’]est${SPACE}à${SPACE}dire`, 'giu'), HYPHEN_DIRE, join);
  hyphen(bounded(`(?:ci${SPACE}(?:dessus|dessous|après|contre|joint|jointe|joints|jointes|inclus|incluse|incluses)|là${SPACE}(?:bas|haut|dessus|dessous|dedans)|(?:au|par)${SPACE}(?:dessus|dessous))`, 'giu'), HYPHEN_CI_LA, join);
  hyphen(new RegExp(`${NOT_AFTER}(?:celui|celle|ceux|celles)${SPACE}(?:ci|là)${NOT_EDGE}(?!${SPACE}où${NOT_EDGE})`, 'giu'), HYPHEN_DEMONSTRATIVE, join);
  hyphen(new RegExp(`${NOT_AFTER}(?:moi|toi|lui|elle|elles|nous|vous|eux)${SPACE}mêmes?${NOT_EDGE}(?!${SPACE}(?:(?:si|quand|lorsque|que|pas|le|la|les|un|une|des|du|son|sa|ses|mon|ma|mes|ton|ta|tes|notre|votre|leur|leurs|au|aux|à|en|dans|sans|chez|pour|après|avant|pendant|ce|cette|ces|demain|hier|ici|là|quand|encore|avec|sur|sous|par|entre|contre|vers|dès|depuis|plus|très)${NOT_EDGE}|(?:lorsqu|qu|s|l|aujourd)['’]))`, 'giu'),
    HYPHEN_MEME, ([pronoun, meme]) => `${pronoun}-${/^(?:eux|elles)$/i.test(pronoun) ? 'mêmes' : /^(?:moi|toi|lui|elle)$/i.test(pronoun) ? 'même' : meme}`);
  hyphen(bounded(`quelques${SPACE}(?:uns|unes)`, 'giu'), HYPHEN_QUELQUES, join);
  hyphen(new RegExp(`(?=rendez)(?<=${NOT_AFTER}(?:un|(?<!vous${SPACE})le|(?<!vous${SPACE})les|des|du|au|aux|ce|ces|votre|vos|notre|nos|mon|ton|son|(?<!vous${SPACE})leur|leurs|prendre|prenez|prends|prenons|prend|pris|prise)${SPACE})rendez${SPACE}vous${NOT_EDGE}`, 'giu'), HYPHEN_RDV, join);

  // Euphonic t: "a t il", "a-t'il", "va t-elle" (the correct form a-t-il is skipped).
  for (const m of t.matchAll(new RegExp(`${NOT_AFTER}(\\p{L}*[aeAE])([ \\t\\u00a0]+|-)t([ \\t\\u00a0]+|['’]|-)(il|elle|on)${NOT_EDGE}`, 'gu'))) {
    if (m[2] === '-' && m[3] === '-') continue;
    // Spaces on both sides ("la lettre t il"): only in a question.
    // Bounded window: an unbounded scan of the rest of the text is quadratic.
    if (m[2] !== '-' && /^[ \t\u00a0]+$/.test(m[3]) && !/^[^.!?\n]*\?/.test(t.slice(m.index + m[0].length, m.index + m[0].length + 300))) continue;
    add(T_EUPHONIC, m.index, m.index + m[0].length, `${m[1]}-t-${m[4]}`);
  }
  hyphen(bounded(`vis${SPACE}à${SPACE}vis`, 'giu'), VIS_A_VIS, join);
  // Only in questions: sentence start, or after qu', pourquoi, comment, quand,
  // combien ("c'est ce que" and "le problème est ce que" are correct).
  for (const m of t.matchAll(new RegExp(`(?=[Ee]st)(?:(?<=(?:^|[.!?:\\n«"“]|\\0)[ \\t\\u00a0]*)(Est)|(?<=(?:(?<![Cc]e${SPACE})[Qq]u['’]|(?:[Pp]ourquoi|[Cc]omment|[Qq]uand|[Cc]ombien)${SPACE}))(est))${SPACE}ce${SPACE}(?=qu(?:e|i|['’])${NOT_EDGE}|qu['’])`, 'gu'))) {
    const verb = m[1] ?? m[2];
    add(EST_CE, m.index, m.index + m[0].trimEnd().length, `${verb}-ce`);
  }
  for (const m of t.matchAll(new RegExp(`${NOT_AFTER}([Qq]uelques?)${SPACE}(soit|soient)${NOT_EDGE}`, 'gu'))) {
    const plural = /nt$/.test(m[2]);
    const q = m[1][0] + 'uel';
    add(QUEL_QUE, m.index, m.index + m[0].length, plural ? `${q}s que ${m[2]} or ${q}les que ${m[2]}` : `${q} que ${m[2]} or ${q}le que ${m[2]}`);
  }
  for (const m of t.matchAll(new RegExp(`${NOT_AFTER}([Ee]n)${SPACE}terme(?=${SPACE}d(?:e|u|es)${NOT_EDGE}|${SPACE}d['’])`, 'gu'))) {
    add(EN_TERMES, m.index, m.index + m[0].length, `${m[1]} termes`);
  }

  // --- Calendar capitals --------------------------------------------------
  for (const m of t.matchAll(bounded(`${WEEKDAYS}|${MONTHS}`, 'giu'))) {
    if (!/^\p{Lu}\p{Ll}+$/u.test(m[0])) continue;
    const before = t.slice(Math.max(0, m.index - 40), m.index);
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 30);
    const isMonth = new RegExp(`^(?:${MONTHS})$`, 'i').test(m[0]);
    let cue = false;
    if (isMonth) {
      const day = new RegExp(`(?<![\\p{L}\\p{N}.,])(1er|0?[1-9]|[12][0-9]|3[01])${SPACE}$`, 'u').exec(before);
      const year = new RegExp(`^${SPACE}(?:1[89]|20)\\d\\d(?![\\p{L}\\p{N}])`, 'u').test(after);
      // Mai 68: a named historical event.
      if (new RegExp(`^${SPACE}\\d\\d(?![\\p{L}\\p{N}])`, 'u').test(after)) continue;
      const word = new RegExp(`${NOT_AFTER}(?:en|depuis|dès|fin|début|courant|jusqu['’]en)${SPACE}$`, 'u').test(before);
      if (day && !year && HOLIDAYS.has(`${day[1]} ${m[0].toLowerCase()}`)) continue;
      // Street and place names keep the date as written: rue du 8 Mai 1945.
      if (day && new RegExp(`(?:rue|place|avenue|boulevard|bd|quai|pont|square|allée|chaussée|cours|esplanade|parvis|carrefour|rond-point)${SPACE}du${SPACE}$`, 'iu').test(before.slice(0, day.index))) continue;
      // Mars is also the planet (depuis Mars, la mission Mars 2020): only a day counts.
      cue = m[0].toLowerCase() === 'mars' ? Boolean(day) : Boolean(day) || year || word;
    } else {
      // Vendredi saint, Mardi gras: names of days in the liturgical calendar.
      // Vendredi fou (Black Friday, OQLF), Jeudi noir: names of events.
      if (new RegExp(`^${SPACE}(?:saint|gras|fou|noir)${NOT_EDGE}`, 'iu').test(after)) continue;
      const word = new RegExp(`${NOT_AFTER}(?:le|les|chaque|ce|dès|depuis|du|au|jusqu['’]au|tous${SPACE}les)${SPACE}$`, 'u').test(before);
      const date = new RegExp(`^${SPACE}(?:1er|0?[1-9]|[12][0-9]|3[01])(?![\\p{L}\\p{N}])`, 'u').test(after);
      // Le Journal du Dimanche, le Club du Mardi: a title, not a date.
      if (new RegExp(`\\p{Lu}\\p{Ll}*${SPACE}du${SPACE}$`, 'u').test(before)) continue;
      cue = word || date;
    }
    if (!cue) continue;
    // Sentence start: the capital is regular ("Mars 2026 a été...").
    const lead = t.slice(Math.max(0, m.index - 10), m.index);
    // Also the start of a list item, table cell, or masked HTML tag (NUL).
    const tail = '[ \\t\\u00a0]*(?:(?:[-*+>•·–—▪◦]|\\d+[.)])[ \\t\\u00a0]+)?$';
    if (new RegExp(`[.!?\\n|\\0]${tail}`).test(lead) || (m.index <= 10 && new RegExp(`^${tail}`).test(lead))) continue;
    add(isMonth ? CAL_MONTH : CAL_DAY, m.index, m.index + m[0].length, m[0].toLowerCase());
  }

  // --- Ordinals ------------------------------------------------------------
  for (const m of t.matchAll(/(?<![\p{L}\p{N}])(\d+|[IVXLC]{2,6}|[IVXLC](?=i?[èé]mes?))(ièmes?|iémes?|iemes?|èmes?|emes?|émes?|è)(?![\p{L}\p{N}])/gu)) {
    const plural = /s$/.test(m[2]) ? 's' : '';
    add(ORDINAL, m.index, m.index + m[0].length, m[1] === '1' ? `1er${plural} or 1re${plural}` : `${m[1]}e${plural}`);
  }
  for (const m of t.matchAll(/(?<![\p{L}\p{N}])1(ères?|eres?|iers?)(?![\p{L}\p{N}])/gu)) {
    const plural = /s$/.test(m[1]) ? 's' : '';
    add(ORDINAL, m.index, m.index + m[0].length, /^i/.test(m[1]) ? `1er${plural}` : `1re${plural}`);
  }

  // --- etc. ---------------------------------------------------------------
  for (const m of t.matchAll(/(?<![\p{L}\p{N}\/\\._-])etc(?:\.{2,}|\.?…|(?![\p{L}\p{N}.\/\\_-]))/gu)) {
    add(ETC, m.index, m.index + m[0].length, 'etc.');
  }

  // --- Punctuation spacing (option) ----------------------------------------
  const spacing = options.punctuationSpacing ?? 'auto';
  if (spacing !== 'off') {
    // HTML entities: &nbsp; and friends count as a space (\x01), others are masked.
    const te = maskEntities(t);
    // The word (or closing mark) right before the sign, then the sign glued to
    // it, then whitespace or the end: "14:30", "http:", and ";)" never match.
    // Any space kind (normal, U+00A0, U+202F) counts as spaced.
    for (const [signs, definition] of [[':', SPACING_COLON], ['[;!?]+', SPACING_DOUBLE]] as const) {
      if (spacing === 'quebec' && signs !== ':') continue;
      const glued = [...te.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])[\\p{L}\\p{N}]+[)»”]?(?:${signs})(?=[\\s\\u00a0]|$)`, 'gu'))];
      if (glued.length === 0) continue;
      const spaced = [...te.matchAll(new RegExp(`[\\p{L}\\p{N})»”\\0]([ \\u00a0\\u202f\\x01])(?:${signs})(?=[\\s\\u00a0]|$)`, 'gu'))];
      let used: Rule = definition;
      if (spacing === 'auto') {
        // Report only when the text itself mostly spaces this sign.
        if (spaced.length <= glued.length) continue;
        const what = signs === ':' ? 'the colon' : '; ! and ?';
        used = { ...definition, explanation: `This text puts a space before ${what} in ${spaced.length} of ${spaced.length + glued.length} places; this one is glued to the word. ${definition.explanation}` };
      }
      // Copy the text's own space kind; U+202F only when the text already uses it.
      const space = signs !== ':' && spaced.some((x) => x[1] === '\u202f') ? '\u202f' : '\u00a0';
      for (const m of glued) {
        // English or other non-French titles (Jeopardy!, Goal!) keep their style.
        const word = /[\p{L}]+/u.exec(m[0])?.[0] ?? '';
        if (/^\p{Lu}/u.test(word) && getZipf(word, 'fr') === null) continue;
        const sign = /[;!?]+$|:$/.exec(m[0])![0];
        add(used, m.index, m.index + m[0].length, `${m[0].slice(0, m[0].length - sign.length)}${space}${sign}`);
      }
    }
    // Guillemets are masked as quotations above; check them on a copy that keeps them.
    const tq = maskEntities(protectText(text, terms, false));
    const gluedQ = [...tq.matchAll(/«(?=[^\s\u00a0\u202f\0\x01])|(?<=[^\s\u00a0\u202f\0\x01])»/gu)];
    const spacedQ = tq.match(/«[\s\u00a0\u202f\x01]|[\s\u00a0\u202f\x01]»/gu)?.length ?? 0;
    // Swiss romand papers and some French dailies glue guillemets as house style:
    // in auto mode, report only when the text mostly spaces them.
    if (spacing !== 'auto' || spacedQ > gluedQ.length) {
      const used = spacing === 'auto'
        ? { ...SPACING_GUILLEMET, explanation: `This text spaces guillemets in ${spacedQ} of ${spacedQ + gluedQ.length} places; this one is glued. ${SPACING_GUILLEMET.explanation}` }
        : SPACING_GUILLEMET;
      for (const m of gluedQ) add(used, m.index, m.index + 1, m[0] === '«' ? '«\u00a0' : '\u00a0»');
    }
  }

  return hits.sort((a, b) => a.index - b.index || a.ruleId.localeCompare(b.ruleId));
}
