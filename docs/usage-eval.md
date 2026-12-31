# Usage evaluation (private corpus of real tool input)

`tests/eval/usage-corpus.ts` shows what a change does to real reports: how much
noise it removes, and whether a known error is still reported. Run it before and
after every change to a spelling, rule, or B1 layer.

## The data stays private

The corpus is text that agents checked for real websites, so it holds client copy.
It is not in this repository and never will be. The default folder is
`~/.local/share/language-mcp-eval/usage-2026-12`; override it with
`LANGUAGE_MCP_USAGE_EVAL`. Put only totals in code, docs, issues, and commits:
no sentence, name, or file name from the corpus. `--hits` prints corpus text, so
its output belongs in your terminal only.

Without the corpus the script prints one line and exits 0. `npm test` does not
need it.

## Usage

```
npx tsx tests/eval/usage-corpus.ts --heldout --save new.json
npx tsx tests/eval/usage-corpus.ts --heldout --compare <data>/baseline-v0.16.1.json
npx tsx tests/eval/usage-corpus.ts --lang nl --hits nl-compound-spacing
npx tsx tests/eval/usage-corpus.ts --lang nl --dir <data>/data/independent/wiki-nl.jsonl
npx tsx tests/eval/usage-corpus.ts --calls
```

- The script starts the real server (`src/cli.ts`) and calls the spelling tool and
  the B1 tool of each language. A full run takes about ten minutes; `--limit 40`
  gives a first impression in one.
- Each text goes to the tools as a whole, minus the paragraphs that already occurred
  in an earlier file. Pages were checked many times, and repeats inflate the counts.
- `--calls` replays old calls with their original parameters, when the call held the
  text itself or the file still exists.
- Since 0.18.0 the output also counts the likely errors of the Dutch report, per
  language and for each gold and held-out list (`...Likely` in the saved JSON).
- `--dir` reads a folder of `.txt` files or a `.jsonl` file with independent text.
- `python3 tests/eval/build-usage-gold.py` rebuilds the Dutch gold lists.

## Baseline (v0.16.1)

| | Dutch | US English | French | Finnish |
|---|---|---|---|---|
| Texts | 2,799 | 497 | 132 | 107 |
| Words checked | 1,075,493 | 229,774 | 92,805 | 56,930 |
| Unknown-word lines | 25,511 | 3,627 | 611 | 2,603 |
| Texts with unknown words | 2,418 | 427 | 105 | 99 |
| Rule and grammar findings | 3 | 0 | 133 | 6 |
| Report characters, spelling | 2,120,616 | 349,159 | 141,529 | 169,016 |
| Report characters, B1 | 5,156,200 | 642,224 | 314,590 | 406,082 |

Gold lists and held-out words:

| | Reported |
|---|---|
| Dutch words with an error (should be reported) | 273 of 273 |
| Dutch fragments with an error (should be reported) | 76 of 250 |
| Correct Dutch words the dictionary lacks (should not be reported) | 138 of 138 |
| Independent Dutch misspellings (OpenTaal corrections) | 3,831 of 3,849 |
| Independent US English misspellings (Wikipedia list) | 4,054 of 4,071 |

French grammar findings need a local Grammalecte, and all Finnish numbers need
Voikko. Compare runs from the same machine only.

## Limits

- Two runs on the same build give the same counts. Report characters can differ by
  about 0.02%: hunspell has a time limit per word, so a busy machine sometimes gets
  other suggestions.
- The corpus is input to the tools, so part of it is text from before a correction.
- One reader made the gold lists. They are a lower bound, not a complete list.
- A fragment counts as reported when the tool reports anything in it, also a name
  next to the real error. The true number is therefore lower than 76.
- A rule with no hits here is not proven safe: a pattern that never fires cannot
  fail. Write correct sentences that could trigger it as tests.
