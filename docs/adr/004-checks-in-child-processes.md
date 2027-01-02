# ADR 004: every check runs in a child process

Status: accepted (2027-01-01, v0.22.2)

## Context

One server process serves every chat of a client. All checks ran on its event loop, so
one text with a slow pattern stopped the other chats, and running out of memory ended
the server. Bounding each pattern is needed, but it only covers patterns we know.

## Decision

`tool()` in `src/server.ts` sends each call to a child process (`src/isolate.ts`). The
server itself only speaks MCP and never runs a check.

- A child runs one check at a time: 50 seconds, 1 GB of JavaScript heap. A call waits at most
  65 seconds for a free child, so every answer comes within two minutes. Past a limit, or
  when the client cancels, the child and every tool it started are killed as one process
  group, and the call returns an error that starts with `Check stopped:`.
- At most three children check text at the same time. The two lookups on websites share
  one child of their own, which keeps one cache and one request at a time. A new lookup
  child starts 1.2 seconds after the end of the last one, so that the pause between two
  requests stays. A French word from the bundled lexicon is answered between the text checks.
- Children stay alive between calls, because they hold the dictionaries and tables. One
  stays warm; the others stop after a quiet minute. A child that keeps more than 350 MB
  after its answer is replaced.
- A text above 2 MiB is refused in the server, before it waits for a child. A message above
  the 10 MiB limit of the SDK cannot be read or answered, and the SDK closes the connection:
  the server then ends with one line on stderr and exit code 1.
- Each job has a number and the version of the server. The server ignores an answer with
  another number or another shape. A child of another version (the files were updated under a
  running server) refuses the job and says to reload the server.
- When the input of the server closes, running and waiting checks get 5 seconds, because a
  client may write its calls and close the input right away. Then each one that is left is
  stopped and answered, and the server ends. An idle server ends at once.
- Each child has its own temporary folder, removed with it. A child whose folder is gone or
  belongs to someone else gets no further check: a new one takes its place. A thread in the
  child ends the group when the server is gone.

Worker threads were considered: they start faster, but a stopped thread leaves its
hunspell, Voikko, or Grammalecte process running, and memory outside the heap is shared.

## Consequences

- The first call costs a few tenths of a second more; later calls a few milliseconds.
- Measured on 2027-01-02 (Node 24, x64), resident memory of one child: 105 MB after the
  start, 105 to 120 MB after one page, and about 300 MB after many pages in every language with
  the French lexicon loaded. Ordinary text of 2 MB gave peaks of 130 to 500 MB. The limit of
  1 GB covers the JavaScript heap only, so one child can use more than that. Hunspell, Voikko,
  and Grammalecte come on top.
- A busy server has up to four children, three of them for texts. Three very large texts at
  once can take several GB for a short time; between calls each child keeps at most 350 MB.
- A check cannot keep state for the server. Module caches live in one child.
- A slow pattern is still a bug: it costs its caller the report.
  `tests/bounded-shapes.test.ts` fails on a new one.
