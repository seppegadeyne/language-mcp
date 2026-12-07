# Voikko recordings

`recorded.json` holds output of an installed Voikko (`voikkospell`, `voikkohyphenate`,
`voikkogc`) for the words and paragraphs the tests use, and nothing else. The fake tools in
`tests/helpers/fake-voikko/` replay it, so `npm test` needs no Voikko install. `meta` names
the libvoikko version and dictionary that produced the recording.

Re-record on a machine with Voikko: add the new words to a test, then run
`npm run test:record`. The fake runs the real tool for each missing item and merges the
result into `recorded.json`. Without that variable a missing item fails with exit code 3.

Compare the recording with the installed Voikko: `npx tsx tests/eval/voikko-live.ts`. It
prints every difference and exits 1 when anything differs or Voikko is missing.

The fake `voikkospell` mirrors the real 4.3.3 pipe defect: with stdin that is not a regular file,
the second word is corrupted and the last block is printed twice, so the wrapper passes only
when it feeds stdin from a file. `FAKE_VOIKKO_MODE=dup-last` prints the last block twice for any
stdin; `master` prints it once.
