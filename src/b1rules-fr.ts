/**
 * Plain-language (B1 proxy) rules for French: administrative jargon and
 * buzzwords, wordy phrases, hidden verbs (verbe faible + nom), filler words,
 * idioms, nominalization density, and third-person references to the reader.
 * Same rule-layer design as src/b1rules-en.ts (Unicode word boundaries, plain
 * suggestions, positions); positioned as B1 proxies, not a validated B1
 * verdict. The word lists are original; they follow the advice of:
 *
 * - "Écrire pour être lu" (Fédération Wallonie-Bruxelles, Direction de la
 *   langue française, 2015 edition): use common and concrete words, verbs
 *   rather than nouns in -tion/-ment, address the reader as "vous", cut
 *   useless words and vague formulas ("dans les plus brefs délais").
 * - "Rédiger clairement" (European Commission, Directorate-General for
 *   Translation): prefer verbs to nouns, cut wordy phrases and jargon.
 * - The COSLA "Lexique administratif" (France, 2002) approach: plain
 *   equivalents for administrative words.
 *
 * Every hit is a review hint: a legal or technical text may need the term.
 */

import type { B1Rule } from './b1rules.js';

export type B1CategoryFr = 'jargon' | 'wordy' | 'hidden-verb' | 'filler' | 'idiom';

export interface B1HitFr {
  index: number;
  matched: string;
  plain: string;
  category: B1CategoryFr;
  note?: string;
}

// JavaScript's \b is ASCII-only: \bétant\b never matches. Use Unicode
// lookarounds instead, and accept straight and typographic apostrophes.
const L = '(?<![\\p{L}\\p{N}_])';
// A lookbehind with an open run of spaces walks that run again from every place in it: put a lookahead for the next
// word in front of it. Node 22 needs this (quadratic without it); newer versions find the word first.
// An alternative ending in an apostrophe (d', qu') is followed by a letter.
const R = "(?:(?<=['’])|(?![\\p{L}\\p{N}_]))";
function w(pattern: string): RegExp {
  return new RegExp(`${L}(?:${pattern.replace(/'/g, "['’]")})${R}`, 'giu');
}
const r = (pattern: string, plain: string, note?: string): B1Rule => ({ re: w(pattern), plain, note });

// ---------------------------------------------------------------------------
// Jargon: administrative words and vague buzzwords with plain alternatives.
// ---------------------------------------------------------------------------
const JARGON_RULES: B1Rule[] = [
  r('nonobstant', 'malgré'),
  r('à l\'instar de', 'comme'),
  r('eu égard à', 'vu, à cause de'),
  r('en l\'espèce', 'ici, dans ce cas'),
  r('ledit|ladite|lesdits|lesdites|susdite?s?|susmentionnée?s?|précitée?s?', 'ce, cette, ces'),
  r('afférente?s?', 'lié à, qui concerne'),
  r('idoines?', 'adapté, qui convient'),
  r('subséquente?s?|subséquemment', 'suivant, ensuite'),
  r('ultérieurement', 'plus tard'),
  r('préalablement|au préalable', 'avant, d\'abord'),
  r('en sus de|en sus', 'en plus (de)'),
  r('aux fins de', 'pour'),
  r('par le biais de|par le truchement de|par l\'intermédiaire de', 'par, avec'),
  r('(?<!(?:est|sont|était|étaient|sera|seront|être|été) )attendu que', 'puisque, comme'),
  r('dès lors que', 'si, puisque'),
  r('conformément à|en application de', 'selon'),
  r('il convient de', 'il faut, vous devez'),
  r('il vous est loisible de|il vous appartient de', 'vous pouvez, vous devez', 'Écrire pour être lu: write "vous pouvez" or use the imperative'),
  r('nous vous saurions gré de', 'merci de, pouvez-vous'),
  r('sollicit(?:er|e|es|ent|ez|ons|é|ée|és|ées|ant|ation|ations)', 'demander, demande'),
  r('octroi(?:e|es|ent|s)?|octroy(?:er|é|ée|és|ées|ez|ons|ant)', 'accorder, donner'),
  r('acquitt(?:er|e|es|ent|ez|é|ée|és|ées)', 'payer', 'for a sum or a fee'),
  r('requér(?:ir|ons|ez)|requier(?:s|t|ent)|requise?s?', 'demander, exiger, nécessaire'),
  r('nécessit(?:er|e|es|ent|ant)', 'demander, exiger'),
  r('obtempér(?:er|ez|é)', 'obéir, suivre'),
  // "La statue sur la place" is a noun: only after a court or a subject pronoun.
  r('statu(?:er|ent|era)|statué|(?<=(?:tribunal|cour|juge|il|elle|on|qui) )statue sur', 'décider'),
  r('notifi(?:er|e|ent|ez|é|ée|és|ées)', 'informer, annoncer'),
  r('s\'avèr(?:e|ent)|s\'avér(?:er|ait|é|ée)', 'être, se révéler'),
  r('optimis(?:er|e|es|ent|ez|é|ée|és|ées|ation)', 'améliorer'),
  r('mise en œuvre|mett(?:re|ons|ez|ent) en œuvre|mis(?:e|es)? en œuvre', 'appliquer, réaliser'),
  r('impact(?:er|e|ent|é|ée|és|ées|ant)', 'toucher, avoir un effet sur'),
  r('finalis(?:er|e|ent|ez|é|ée|és|ées|ation)', 'terminer, achever'),
  r('initi(?:er|e|ent|ez|é|ée|és|ées)', 'commencer, lancer', 'fine in the sense of "introduce someone to"'),
  r('implément(?:er|e|ent|ez|é|ée|és|ées|ation)', 'mettre en place, réaliser'),
  r('solutionn(?:er|e|ent|é|ée)', 'résoudre'),
  r('problématiques?', 'problème, question', 'as a noun'),
  r('thématiques?', 'thème, sujet', 'as a noun'),
  r('méthodologies?', 'méthode'),
  r('fonctionnalités?', 'fonction, ce que l\'outil fait'),
  r('process', 'processus, étapes'),
  r('innovante?s?|innovant', 'nouveau', 'say what is new'),
  r('incontournables?', 'important, indispensable', 'say why'),
  r('disruptive?s?|disruptifs', 'qui change le marché', 'say what changes'),
  r('synergies?', 'collaboration, travail en commun'),
  r('holistiques?', 'global, complet'),
  r('robustes?', 'solide, fiable', 'say what makes it solid'),
  r('performante?s?|performants', 'efficace, rapide', 'say what it does well'),
  r('clés? en main', 'prêt à l\'emploi'),
  r('(?<!(?:heures?|vitesse|période|périodes|pic|trafic|vitesses) )de pointe(?!-)', 'moderne, récent', 'say what is new'),
  r('leviers?', 'moyen, outil'),
  r('écosystèmes?', 'ensemble, réseau', 'outside biology'),
  r('cruciale?s?|cruciaux', 'important'),
  r('primordiale?s?|primordiaux', 'très important'),
  r('parties? prenantes?', '(name the people)', 'say who you mean'),
  r('accompagnement', 'aide, suivi', 'say what you do'),
];

// ---------------------------------------------------------------------------
// Wordy phrases that one or two words can replace.
// ---------------------------------------------------------------------------
const WORDY_RULES: B1Rule[] = [
  r('afin de|afin d\'|dans le but de|dans le but d\'|en vue de|en vue d\'', 'pour'),
  r('afin que|afin qu\'', 'pour que'),
  r('dans le cadre de|dans le cadre d\'', 'pour, dans, lors de'),
  r('en ce qui concerne|pour ce qui est de|pour ce qui concerne|s\'agissant de|s\'agissant d\'', 'pour, sur, à propos de'),
  r('relati(?:f|fs|ve|ves) (?:à|aux|au)', 'sur, qui concerne'),
  r('au niveau de|au niveau du|au niveau des', 'pour, dans, à', 'often removable'),
  r('à l\'heure actuelle|à l\'heure d\'aujourd\'hui|au jour d\'aujourd\'hui|à l\'heure où nous parlons', 'aujourd\'hui, maintenant'),
  r('à ce jour', 'aujourd\'hui, jusqu\'ici'),
  r('dans les (?:plus )?brefs délais|dans les meilleurs délais', '(give a date or a duration)', 'Écrire pour être lu: avoid vague formulas'),
  r('en raison du fait que|en raison du fait qu\'|du fait que|du fait qu\'|compte tenu du fait que|compte tenu du fait qu\'|étant donné que|étant donné qu\'|(?=vu )(?<=(?:^|[.!?;:,(\\n])\\s*)(?:vu que|vu qu\')', 'parce que, comme'),
  r('malgré le fait que|malgré le fait qu\'|en dépit du fait que|en dépit du fait qu\'', 'bien que, même si'),
  r('dans l\'hypothèse où|dans le cas où|dans l\'éventualité où', 'si'),
  r('en l\'absence de|en l\'absence d\'', 'sans'),
  r('à l\'exception de|à l\'exception d\'', 'sauf'),
  r('à proximité de|à proximité du|à proximité des', 'près de'),
  r('un grand nombre de|un grand nombre d\'|un nombre important de|un nombre important d\'', 'beaucoup de'),
  r('un certain nombre de|un certain nombre d\'', 'plusieurs, quelques'),
  r('la (?:grande )?majorité des', 'la plupart des'),
  // Not a vote or seat majority (la majorité de sièges, de voix).
  r('la (?:grande )?majorité de(?! (?:sièges|voix|députés|deux tiers))', 'la plupart de'),
  r('(?:être|est|sont|sera|seront|serez|êtes|sommes) en mesure de|(?:être|est|sont|sera|seront|serez|êtes|sommes) en mesure d\'', 'pouvoir'),
  r('(?:avoir|a|ont|avez|avons|aura|aurez) la possibilité de|(?:avoir|a|ont|avez|avons|aura|aurez) la possibilité d\'', 'pouvoir'),
  r('il (?:est|convient|faut) (?:important |utile )?de (?:noter|souligner|rappeler|préciser) que|il est à noter que|il est à souligner que', '(state the point directly)'),
  r('la question se pose de savoir si', '(ask the question directly)', 'Écrire pour être lu: use a direct question'),
  r('il y a lieu de|il y a lieu d\'', 'il faut'),
  r('au cours de|au cours du|au cours des', 'pendant'),
  r('par voie de(?! conséquence)|par voie d\'', 'par'),
  r('en date du', 'du, le'),
  r('à titre gratuit', 'gratuitement'),
  r('à plusieurs reprises', 'plusieurs fois, souvent'),
  // Closed list: only adjectives whose adverb exists and keeps the meaning.
  r('de (?:façon|manière) (?:rapide|simple|claire|efficace|régulière|automatique|progressive|continue|directe|manuelle|systématique|immédiate|gratuite|personnelle|individuelle|ponctuelle|significative|considérable|importante|temporaire|définitive|permanente|ferme|discrète|sérieuse|précise|active|intensive|exceptionnelle|anonyme|sécurisée)(?![\\p{L}])', '(use an adverb: de manière rapide → rapidement)'),
  r('(?<!(?:de|la|par|fait|faisant|faire|font|sans|pas|donner|donne|donnent) )suite à', 'après, à la suite de'),
];

// ---------------------------------------------------------------------------
// Hidden verbs: a weak verb + a noun where one verb works (procéder à la
// vérification → vérifier; Écrire pour être lu: "employez des verbes plutôt
// que des noms").
// ---------------------------------------------------------------------------
const PROCEDER = 'procéd(?:er|ez|ons|é)|procèd(?:e|es|ent)|procéder(?:a|ai|ons|ez|ont)|procéderai';
const EFFECTUER = 'effectu(?:er|e|es|ent|ez|ons|é|ée|és|ées|era|erez|erons|eront|ant)';
const FAIRE = 'faire|fais|fait|faites|font|faisons|ferai|fera|ferez|ferons|feront|faisant';
const APPORTER = 'apport(?:er|e|es|ent|ez|ons|é|ée|és|ées|era|erons|eront)';
// Not donnée(s): "les données" (data) is a noun.
const DONNER = 'donn(?:er|e|es|ent|ez|ons|é|és|era|erons|eront)';
const PRENDRE = 'prendre|prends|prend|prenez|prenons|prennent|pris|prise|prendra|prendrons|prendront';
const ASSURER = 'assur(?:er|e|es|ent|ez|ons|é|ée|és|ées|era|erons|eront)';
const REALISER = 'réalis(?:er|e|es|ent|ez|ons|é|ée|és|ées|era|erons|eront)';
const ART = "(?:la |le |l'|les |une |un |des |votre |vos |notre |nos |son |sa |ses |leur |leurs |du |au |aux |à la |à l'|d'|de )?";
// Far above any French word; without a limit one endless word makes every phrase lookup slow.
const MAX_NOUN = 100;
const hv = (verb: string, noun: string, plain: string, note?: string): B1Rule => r(`(?:${verb}) ${ART}(?:${noun})`, plain, note);

const HIDDEN_VERB_RULES: B1Rule[] = [
  // procéder à + any noun: always a weak construction.
  r(`(?<!(?:le|un|ce|du|au|son|sa|notre|votre|leur|nouveau|même) )(?:${PROCEDER}) (?:à la |à l'|au |aux |à )[\\p{L}-]{1,${MAX_NOUN}}`, '(use the verb: procéder à la vérification → vérifier)'),
  hv(EFFECTUER, 'paiements?|versements?', 'payer, verser'),
  hv(EFFECTUER, 'achats?', 'acheter'),
  hv(EFFECTUER, 'réservations?', 'réserver'),
  hv(EFFECTUER, 'demandes?', 'demander'),
  hv(EFFECTUER, 'recherches?', 'chercher'),
  hv(EFFECTUER, 'contrôles?|vérifications?', 'contrôler, vérifier'),
  hv(EFFECTUER, 'modifications?|changements?', 'modifier, changer'),
  hv(EFFECTUER, 'virements?', 'virer'),
  hv(EFFECTUER, 'livraisons?', 'livrer'),
  hv(EFFECTUER, 'commandes?', 'commander'),
  hv(EFFECTUER, 'inscriptions?', 's\'inscrire'),
  hv(EFFECTUER, 'installations?', 'installer'),
  hv(EFFECTUER, 'analyses?', 'analyser'),
  hv(EFFECTUER, 'réparations?', 'réparer'),
  hv(EFFECTUER, 'envois?', 'envoyer'),
  hv(EFFECTUER, 'dépôts?', 'déposer'),
  hv(EFFECTUER, 'travaux', 'travailler, faire les travaux', 'judge in context'),
  hv(FAIRE, "demande de|demande d'", 'demander'),
  hv(FAIRE, "acquisition de|acquisition d'", 'acheter'),
  hv(FAIRE, "usage de|usage d'|utilisation de|utilisation d'", 'utiliser'),
  hv(FAIRE, 'part de|part d\'', 'dire, annoncer'),
  hv(FAIRE, "promotion de|promotion d'", 'promouvoir'),
  hv(FAIRE, "choix de|choix d'", 'choisir'),
  hv(FAIRE, "mention de|mention d'", 'mentionner'),
  hv(FAIRE, 'propositions?', 'proposer'),
  hv(FAIRE, 'réservations?', 'réserver'),
  hv(FAIRE, 'achats?', 'acheter'),
  hv(FAIRE, 'paiements?', 'payer'),
  hv(FAIRE, 'analyses?', 'analyser'),
  hv(FAIRE, "vérification de|vérification d'", 'vérifier'),
  hv(PRENDRE, "décision de|décision d'", 'décider'),
  hv(PRENDRE, 'contact avec', 'contacter'),
  hv(PRENDRE, "connaissance de|connaissance d'", 'lire, apprendre'),
  hv(PRENDRE, 'part à|part au|part aux', 'participer à'),
  hv(APPORTER, 'modifications?|changements?', 'modifier, changer'),
  hv(APPORTER, 'réponses?', 'répondre'),
  hv(APPORTER, 'aide|soutien|assistance', 'aider, soutenir'),
  hv(APPORTER, 'améliorations?', 'améliorer'),
  hv(APPORTER, 'précisions?', 'préciser'),
  hv(APPORTER, 'corrections?', 'corriger'),
  hv(DONNER, 'accord', 'accepter'),
  hv(DONNER, 'réponses?', 'répondre'),
  hv(DONNER, 'explications?', 'expliquer'),
  hv(DONNER, 'autorisation', 'autoriser'),
  hv(DONNER, 'suite à', 'répondre à, traiter'),
  hv(ASSURER, "suivi de|suivi d'|suivi", 'suivre'),
  hv(ASSURER, "gestion de|gestion d'|gestion du|gestion des", 'gérer'),
  hv(ASSURER, "livraison de|livraison d'|livraison", 'livrer'),
  hv(ASSURER, "maintenance de|maintenance d'|maintenance|entretien", 'entretenir'),
  hv(ASSURER, "coordination de|coordination d'|coordination", 'coordonner'),
  hv(ASSURER, "formation de|formation d'|formation des|formation", 'former'),
  hv(REALISER, 'études?|analyses?', 'étudier, analyser'),
  hv(REALISER, 'économies', 'économiser'),
  r('mett(?:re|ons|ez|ent|ra|rons|ront) fin à|mis fin à|met fin à', 'arrêter, finir'),
  r('(?:être|est|sont|êtes|sera|seront|serez) en possession de|(?:être|est|sont|êtes|sera|seront|serez) en possession d\'', 'avoir'),
  r('(?:être|est|sont|êtes|sera|seront|serez) tenue?s? de|(?:être|est|sont|êtes|sera|seront|serez) tenue?s? d\'', 'devoir'),
  r('(?:être|est|sont|êtes|sera|seront|serez) dans l\'obligation de|(?:être|est|sont|êtes|sera|seront|serez) dans l\'obligation d\'', 'devoir'),
  r('(?:avoir|a|ont|avez|avons|aura|aurez) recours à|(?:avoir|a|ont|avez|avons|aura|aurez) recours au|(?:avoir|a|ont|avez|avons|aura|aurez) recours aux', 'utiliser, recourir à'),
];

// ---------------------------------------------------------------------------
// Filler words and empty openers.
// ---------------------------------------------------------------------------
const FILLER_RULES: B1Rule[] = [
  r('vraiment|réellement|véritablement', '(remove)', 'judge in context'),
  r('littéralement', '(remove)'),
  r('totalement|absolument|complètement', '(remove or be specific)', 'judge in context'),
  r('tout à fait', '(remove)', 'judge in context'),
  // Only the discourse marker: at a clause start or between commas ("En fait,",
  // ", en fait,"), never "il en fait", "personne n'en fait", "Marie en fait autant".
  r('(?=en fait)(?<=(?:^|[.!?;:,(]\\s*|\\n\\s*))en fait(?=\\s*[,.;:!?]|\\s+(?:je|tu|il|elle|on|nous|vous|ils|elles|c\'est|ce|cela|ça|le|la|les))|au final', '(remove)'),
  r('bien évidemment|bien entendu|évidemment', '(remove)', 'if it is obvious, readers do not need to be told'),
  r('il va sans dire que|il va sans dire qu\'|force est de constater que|force est de constater qu\'|il faut savoir que|il faut savoir qu\'', '(state the point directly)'),
  r('très (?:unique|essentiel|essentielle|primordial|primordiale|crucial|cruciale|indispensable)s?', '(drop "très")'),
  r('le fait que|le fait qu\'', 'que, (rewrite)'),
];

// ---------------------------------------------------------------------------
// Idioms and metaphors: hard for readers of French as a second language.
// ---------------------------------------------------------------------------
const IDIOM_RULES: B1Rule[] = [
  r('mett(?:re|ons|ez|ent|ait) la charrue avant les bœufs', 'faire les choses dans le mauvais ordre'),
  r('du pain sur la planche', 'beaucoup de travail'),
  r('c\'est du gâteau|c\'est du tout cuit', 'c\'est facile'),
  r('tir(?:er|e|ent|é) son épingle du jeu', 's\'en sortir, réussir'),
  r('mett(?:re|ons|ez|ent) la main à la pâte', 'participer, aider'),
  r('(?:jet(?:er|ons|ez)|jette(?:nt)?|jeté) l\'éponge', 'abandonner'),
  r('mont(?:er|e|ent|é) au créneau', 'intervenir, défendre'),
  r('d\'une pierre deux coups', 'deux résultats en une fois'),
  r('le vent en poupe', 'du succès'),
  r('tomb(?:er|e|ent|é|ée)s? à l\'eau', 'échouer, être annulé'),
  r('mett(?:re|ons|ez|ent) les bouchées doubles', 'aller plus vite'),
  r('carte blanche', 'liberté totale'),
  r('(?:sortir|sort|sortent|sortez|sortons) des sentiers battus', 'faire autrement, innover'),
  r('sur la même longueur d\'onde', 'd\'accord'),
  r('le nerf de la guerre', 'l\'élément essentiel'),
  r('la cerise sur le gâteau', 'le petit plus'),
  r('prendre le taureau par les cornes', 'agir directement'),
  r('pierres? angulaires?', 'base'),
  r('fers? de lance', 'acteur principal'),
  r('clés? de voûte', 'élément essentiel'),
  r('coup de pouce', 'aide'),
  r('chang(?:er|e|ent|é) la donne', 'changer la situation'),
  r('en un clin d\'œil', 'très vite'),
  r('au pied de la lettre', 'littéralement'),
  r('tenir la route|tient la route|tiennent la route', 'être solide, convaincre'),
  r('au bout du compte|en fin de compte', 'finalement'),
  r('fai(?:re|t|tes|s) la part belle à', 'donner beaucoup de place à'),
  r('mett(?:re|ons|ez|ent) l\'accent sur|met l\'accent sur|mis l\'accent sur', 'insister sur'),
  r('à la pointe (?:de la technologie|de la technique|de l\'innovation|du progrès)', 'moderne, en avance'),
];

// ---------------------------------------------------------------------------
// Nominalization suffixes (density diagnostic, not per-word verdicts).
// Écrire pour être lu: avoid abstract nouns, especially in -tion and -ment.
// A -ment word only counts after a determiner: rapidement is an adverb,
// le changement a noun.
// ---------------------------------------------------------------------------
const NOMINAL_RE = new RegExp(`${L}[\\p{L}]+(?:tions?|sions?|ances?|ences?|ités?)${R}`, 'giu');
const MENT_RE = new RegExp(`${L}(?:le|la|les|l['’]|un|une|des|du|au|aux|ce|cet|ces|son|sa|ses|votre|vos|notre|nos|leur|leurs|chaque|tout le)\\s+([\\p{L}]+ments?)${R}`, 'giu');

// Frequent concrete or everyday nouns with these suffixes: not style issues.
const NOMINALIZATION_ALLOW = new Set([
  'question', 'questions', 'section', 'sections', 'options', 'fonction', 'fonctions', 'position', 'positions',
  'station', 'stations', 'location', 'locations', 'nations', 'condition', 'conditions', 'collection', 'collections',
  'édition', 'éditions', 'version', 'versions', 'session', 'sessions', 'mission', 'missions', 'pension', 'pensions',
  'émission', 'émissions', 'télévision', 'passion', 'passions', 'information', 'informations', 'formation',
  'formations', 'attention', 'association', 'associations', 'éducation', 'population', 'tradition', 'traditions',
  'commission', 'occasion', 'occasions', 'émotion', 'émotions', 'solution', 'solutions', 'appartement', 'appartements',
  'département', 'départements', 'gouvernement', 'document', 'documents', 'élément', 'éléments', 'équipement',
  'équipements', 'vêtement', 'vêtements', 'bâtiment', 'bâtiments', 'logement', 'logements', 'moments', 'instrument',
  'instruments', 'médicament', 'médicaments', 'aliment', 'aliments', 'monument', 'monuments', 'paiement', 'paiements',
  'établissement', 'établissements', 'enseignement', 'environnement', 'événement', 'événements', 'évènement',
  'évènements', 'chances', 'distance', 'distances', 'assurance', 'assurances', 'naissance', 'enfance', 'vacance',
  'vacances', 'finance', 'finances', 'confiance', 'ambiance', 'séances', 'présence', 'science', 'sciences',
  'expérience', 'expériences', 'différence', 'différences', 'conférence', 'conférences', 'agences', 'licence',
  'licences', 'urgence', 'urgences', 'référence', 'références', 'résidence', 'résidences', 'sécurité', 'qualité',
  'qualités', 'activité', 'activités', 'université', 'universités', 'électricité', 'quantité', 'quantités', 'identité',
  'publicité', 'réalité', 'majorité', 'priorité', 'priorités', 'nationalité', 'spécialité', 'spécialités', 'gestion',
  'direction', 'directions', 'application', 'applications', 'situation', 'situations', 'réservation', 'réservations',
  'inscription', 'inscriptions', 'connaissance', 'connaissances', 'possibilité', 'possibilités', 'télévisions',
  'prévention',
]);

export interface NominalizationReportFr {
  total: number;
  words: number;
  per100: number;
  top: Array<{ word: string; count: number; firstIndex: number }>;
}

export interface ReaderReportFr {
  readerRefs: number;
  readerFirstIndex: number | null;
  readerTop: Array<{ word: string; count: number }>;
}

// Third-person references that usually mean the reader in web and service
// copy (Écrire pour être lu: "Les personnes intéressées peuvent..." → "Si
// vous êtes intéressé...").
const READER_RE = new RegExp(
  `${L}(?:(?:(?:le|la|les|chaque|tout|tous les|toute|toutes les) |l['’])(?:utilisateurs?|utilisatrices?|usagers?|clients?|clientes?|visiteurs?|visiteuses?|lecteurs?|lectrices?|demandeurs?|demandeuses?|requérants?|requérantes?|bénéficiaires?|candidats?|candidates?|destinataires?|internautes?|acheteurs?|acheteuses?)|les personnes intéressées|toute personne intéressée)${R}`,
  'giu',
);

export function findB1HitsFr(text: string): B1HitFr[] {
  const hits: B1HitFr[] = [];
  const layers: Array<{ rules: B1Rule[]; category: B1CategoryFr }> = [
    { rules: JARGON_RULES, category: 'jargon' },
    { rules: WORDY_RULES, category: 'wordy' },
    { rules: HIDDEN_VERB_RULES, category: 'hidden-verb' },
    { rules: FILLER_RULES, category: 'filler' },
    { rules: IDIOM_RULES, category: 'idiom' },
  ];
  for (const layer of layers) {
    for (const rule of layer.rules) {
      for (const m of text.matchAll(new RegExp(rule.re.source, rule.re.flags))) {
        hits.push({ index: m.index, matched: m[0], plain: rule.plain, category: layer.category, note: rule.note });
      }
    }
  }
  // A phrase hit already explains its span; drop single-word hits inside it.
  const phrases = hits.filter((h) => h.category === 'hidden-verb' || h.category === 'wordy' || h.category === 'idiom').sort((a, b) => a.index - b.index);
  const maxLen = phrases.reduce((max, p) => Math.max(max, p.matched.length), 0);
  const inside = (h: B1HitFr, p: B1HitFr) => p !== h && h.index >= p.index && h.index + h.matched.length <= p.index + p.matched.length;
  // Only phrases that start at most maxLen before the hit can contain it (binary search, not all pairs).
  const covered = (h: B1HitFr) => {
    let lo = 0;
    let hi = phrases.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (phrases[mid].index < h.index - maxLen) lo = mid + 1;
      else hi = mid;
    }
    for (let k = lo; k < phrases.length && phrases[k].index <= h.index; k++) {
      const p = phrases[k];
      if (inside(h, p) && (h.category === 'jargon' || h.category === 'filler' || p.matched.length > h.matched.length)) return true;
    }
    return false;
  };
  return hits.filter((h) => !covered(h)).sort((a, b) => a.index - b.index);
}

export function findNominalizationsFr(text: string, wordCount: number): NominalizationReportFr {
  const seen = new Map<string, { count: number; firstIndex: number }>();
  let total = 0;
  const count = (word: string, index: number) => {
    const key = word.toLowerCase();
    if (key.length < 7 || NOMINALIZATION_ALLOW.has(key)) return;
    const entry = seen.get(key) ?? { count: 0, firstIndex: index };
    entry.count++;
    seen.set(key, entry);
    total++;
  };
  for (const m of text.matchAll(NOMINAL_RE)) count(m[0], m.index);
  for (const m of text.matchAll(MENT_RE)) count(m[1], m.index + m[0].length - m[1].length);
  const top = [...seen.entries()]
    .map(([word, e]) => ({ word, ...e }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, 10);
  return { total, words: wordCount, per100: wordCount > 0 ? Math.round((total / wordCount) * 1000) / 10 : 0, top };
}

export function findReaderRefsFr(text: string): ReaderReportFr {
  let readerRefs = 0;
  let readerFirstIndex: number | null = null;
  const counts = new Map<string, number>();
  for (const m of text.matchAll(READER_RE)) {
    readerRefs++;
    if (readerFirstIndex === null) readerFirstIndex = m.index;
    const k = m[0].toLowerCase().replace(/\s+/g, ' ');
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const readerTop = [...counts.entries()]
    .map(([word, c]) => ({ word, count: c }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, 5);
  return { readerRefs, readerFirstIndex, readerTop };
}
