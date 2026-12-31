# Translation workflow template (Dutch to French)

Copy this into the guidelines of a project where an AI agent translates Dutch pages
into French, and adapt the paths. It combines the deterministic checks of language-mcp
with two reviews. The tools catch what can be counted. The French-only review catches
what cannot: French that is correct and still reads as translated Dutch.

## 1. Translate the meaning, not the words

- Keep the content: every claim, number, and sentence of the source, and no new ones.
- Write each sentence the way a French-speaking professional in the sector would write
  it. Before you translate a block, mark the Dutch turns of phrase that do not carry
  over word for word, such as `van X tot Y`, `denk aan`, `dat geeft`, `bij` plus a
  customer name, `nog`, `zo`, an object at the start of the sentence, and a brand name
  used as a material.
- A search keyword is a query, not a sentence. Give it the articles and prepositions
  that French needs.
- Use the glossary: the `target` form, never an `avoid` form.

## 2. Write both texts as aligned blocks

Write the Dutch source and the French translation to two UTF-8 files with the same
blocks in the same order, separated by blank lines. One block is one heading,
paragraph, list item, metadata field, or alt text. Build the files from the stored
content (the CMS), not from memory, so the check covers what readers will get.

## 3. Run the checks on the whole text

1. `check_french_text` with `path`: spelling and typography.
2. `check_french_b1_text` with `path`: readability and the address form.
3. `check_french_translation` with `source_path`, `path`, and `glossary_path`:
   glossary terms, banned wordings, numbers, and sentence counts.

A missing tool or an `INCOMPLETE:` report blocks publication. Fix the cause first.

## 4. Judge every finding

A finding is a review prompt, not an error.

- Fix it when the French uses another term than the agreed one, a banned wording, a
  wrong number, or drops a sentence.
- Leave it when the French is right (a pronoun, a short form after the first mention,
  two merged sentences), and note why in the work log.
- Never paste the glossary form into a sentence just to silence a finding. If a short
  form is always fine, add it to the glossary as a target variant.

## 5. French-only review

Start a separate reviewer that gets only the French file. Do not give it the Dutch
source, the glossary, or the fact that the text is a translation of a specific page.
Use the strongest model available. A brief that worked:

> You are a French-speaking copy editor from Belgium who works for companies in
> [sector]. Read this website text block by block. List every sentence that a native
> reader would notice as awkward, vague, or translated: unusual word order, a
> preposition or connector that French would not use here, a noun string that reads as
> a search query, or a term a professional would not use. For each one, give the block
> number, the sentence, what is wrong in one line, and a rewrite. Do not comment on
> blocks that read well. Do not change facts, numbers, names, or the address form.

Apply the rewrites you agree with, within the glossary and the content rules. Then run
step 3 again. Two rounds are enough; more rounds polish without improving.

## 6. Bilingual review

A second read-only reviewer compares source and translation for content: completeness,
claims, glossary, and structure. Give it the reports from step 3.

Do not skip this review when step 3 reports nothing. The check stays silent on a
dropped sentence when the French block is still as long as the Dutch one, and a number
word with another meaning can cover a missing digit.

## 7. Feed corrections back

A correction from a native reader is worth more than any check here. Turn each one
into a glossary row (the accepted rendering as `target`, the rejected wording as
`avoid` when it is wrong everywhere), then run step 3 on every translated page, not
only the page that was corrected.

## Limits

These steps lower the number of literal translations; they do not replace a native
reader for copy that matters. The deterministic check cannot see coordination,
conjugated verbs, or idiom (see docs/translation.md), and a model that reviews French
can miss what a native reader sees or doubt a sentence that is fine.
