/**
 * Every check runs in a child process with a time and memory limit, so one text
 * can only stop its own check: the server keeps answering the other chats.
 *
 * Why a process and not a worker thread: killing its process group also ends the
 * hunspell, Voikko, or Grammalecte run that the check started, and memory outside
 * the JavaScript heap goes with it. A child stays alive between calls, because it
 * keeps the dictionaries and tables it loaded.
 */
import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

export type CheckResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };
type Handlers = ReadonlyMap<string, (args: never) => Promise<CheckResult>>;
type Answer = { result: CheckResult } | { error: string };
/** What goes over the channel: the number ties an answer to its job, `rss` is the memory the child keeps. */
type JobMessage = { id: number; version: string; name: string; args: unknown };
type AnswerMessage = Answer & { id: number; rss: number };

export interface PoolOptions {
  /** Script that calls `serveChecks`, and its arguments. */
  entry: string;
  args?: string[];
  /** Children at the same time; each one runs one check at a time. */
  size: number;
  /** Version of the server; a child of another version refuses the job. */
  version: string;
  deadlineMs?: number;
  heapMb?: number;
  maxWaiting?: number;
  /** How long a call may wait for a free child. */
  maxWaitMs?: number;
  /** A child that keeps more memory than this after its answer is replaced. */
  maxKeptMb?: number;
  /** Pause after the end of a child before the next one starts: for a child that spaces its own requests to a website. */
  restartPauseMs?: number;
}

interface Job { id: number; name: string; args: unknown; settle: (a: Answer) => void; timer?: NodeJS.Timeout }
interface Child { proc: ChildProcess; tmp: string; job?: Job; timer?: NodeJS.Timeout }

/** Set in a child only: the process id of the server it works for. */
const PARENT = 'LANGUAGE_MCP_PARENT';

const stopped = (why: string): Answer => ({
  result: { content: [{ type: 'text', text: `Check stopped: ${why}. Nothing was checked; do not count this text as checked. Split the text into smaller parts and check each one.` }], isError: true },
});

/** A cleaner of /tmp removes a folder that nobody used for days; after that anyone can take the name. */
const ownFolder = (dir: string): boolean => {
  try {
    const s = fs.lstatSync(dir);
    if (!s.isDirectory() || s.uid !== process.getuid!() || (s.mode & 0o777) !== 0o700) return false;
    fs.utimesSync(dir, new Date(), new Date()); // young again for the cleaner
    return true;
  } catch {
    return false;
  }
};

const removeFolder = (dir: string) => {
  if (!ownFolder(dir)) return; // gone, or someone else's by now
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) {
    console.error(`language-mcp: could not remove ${dir}: ${(e as Error).message}`);
  }
};

/** An answer to this job, in the shape the server can pass on. */
function isAnswer(a: unknown, id: number): a is AnswerMessage {
  const m = a as Partial<AnswerMessage & { result: CheckResult; error: string }> | null;
  return typeof m === 'object' && m !== null && m.id === id
    && (typeof m.error === 'string' || (Array.isArray(m.result?.content) && m.result.content.every((c) => c?.type === 'text' && typeof c.text === 'string')));
}

export class CheckPool {
  private children: Child[] = [];
  private waiting: Job[] = [];
  private lastId = 0;
  private notBefore = 0;
  private readonly deadlineMs: number;
  private readonly heapMb: number;
  private readonly maxWaiting: number;
  private readonly maxWaitMs: number;
  private readonly maxKept: number;

  constructor(private readonly options: PoolOptions) {
    this.deadlineMs = options.deadlineMs ?? 50_000; // with maxWaitMs below the 120 s a client usually waits
    this.heapMb = options.heapMb ?? 1024;
    this.maxWaiting = options.maxWaiting ?? 50;
    this.maxWaitMs = options.maxWaitMs ?? 65_000; // longer than one check, so a call behind slow ones still gets its turn
    this.maxKept = (options.maxKeptMb ?? 350) * 1024 * 1024; // ordinary pages stay near 300 MB with every dictionary and table loaded
    process.on('exit', () => this.close());
  }

  /** Run one check; an aborted call gives its place back at once. */
  run(name: string, args: unknown, signal?: AbortSignal): Promise<CheckResult> {
    return new Promise((resolve, reject) => {
      const job: Job = {
        id: ++this.lastId,
        name,
        args,
        settle: (a) => {
          clearTimeout(job.timer);
          signal?.removeEventListener('abort', cancel);
          if ('result' in a) resolve(a.result);
          else reject(new Error(a.error));
        },
      };
      const leave = (why: string) => {
        this.waiting = this.waiting.filter((j) => j !== job);
        job.settle(stopped(why));
      };
      const cancel = () => {
        const child = this.children.find((c) => c.job === job);
        if (child) return this.end(child, 'the call was cancelled');
        leave('the call was cancelled');
      };
      if (signal?.aborted) return cancel();
      if (this.waiting.length >= this.maxWaiting) return job.settle(stopped('too many checks are waiting; try again later'));
      signal?.addEventListener('abort', cancel, { once: true });
      this.waiting.push(job);
      job.timer = setTimeout(() => leave(`it waited longer than ${this.maxWaitMs / 1000} seconds for other checks`), this.maxWaitMs);
      this.next();
    });
  }

  close(): void {
    // The waiting calls first: the end of a child would start the next one.
    for (const job of this.waiting.splice(0)) job.settle(stopped('the server stops'));
    for (const child of [...this.children]) this.end(child, 'the server stops');
  }

  private next(): void {
    while (this.waiting.length > 0) {
      let child = this.children.find((c) => !c.job);
      if (child && !ownFolder(child.tmp)) {
        this.end(child, 'its temporary folder is gone'); // also calls next()
        continue;
      }
      if (!child) {
        if (this.children.length >= this.options.size) return;
        const pause = this.notBefore - Date.now();
        if (pause > 0) {
          setTimeout(() => this.next(), pause);
          return;
        }
        try {
          child = this.start();
        } catch (e) {
          // No folder, file, or process for a new child: this costs one call, never the server.
          if (this.children.length > 0) return; // a busy child takes the call when it is done
          this.waiting.shift()!.settle({ error: `could not start a check: ${(e as Error).message}` });
          continue;
        }
      }
      const job = this.waiting.shift()!;
      clearTimeout(job.timer);
      clearTimeout(child.timer);
      child.job = job;
      // Only a busy child keeps the server alive: an idle one must not stop it from exiting.
      child.proc.ref();
      child.proc.channel?.ref();
      child.timer = setTimeout(() => this.end(child, `it took longer than ${this.deadlineMs / 1000} seconds`), this.deadlineMs);
      const message: JobMessage = { id: job.id, version: this.options.version, name: job.name, args: job.args };
      child.proc.send(message, () => {}); // a failed send is followed by 'exit'
    }
  }

  private start(): Child {
    // Whatever script the child runs by mistake, it can never start children of its own.
    if (process.env[PARENT]) throw new Error('a check process cannot start other check processes');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'language-mcp-'));
    let proc: ChildProcess;
    try {
      proc = fork(this.options.entry, this.options.args ?? [], {
        detached: true, // its own process group
        execArgv: [...process.execArgv, `--max-old-space-size=${this.heapMb}`],
        env: { ...process.env, TMPDIR: tmp, [PARENT]: String(process.pid) },
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'], // stdout is the MCP protocol of the server
      });
      if (!proc.connected) { // fork() without a free file returns a process without a channel
        proc.on('error', () => {});
        throw new Error('no free file or process');
      }
    } catch (e) {
      removeFolder(tmp);
      throw e;
    }
    const child: Child = { proc, tmp };
    proc.on('message', (answer: unknown) => {
      const job = child.job;
      if (!job || !isAnswer(answer, job.id)) return;
      clearTimeout(child.timer);
      child.job = undefined;
      proc.unref();
      proc.channel?.unref();
      // Extra children go after a quiet minute; one stays warm, unless a large text left it with too much memory.
      child.timer = setTimeout(() => { if (this.children.length > 1) this.end(child, 'idle'); }, 60_000).unref();
      job.settle(answer);
      if (answer.rss > this.maxKept) this.end(child, 'it kept too much memory');
      this.next();
    });
    const gone = () => this.end(child, 'the check ran out of memory or crashed (after an update of language-mcp, reload the MCP server)');
    proc.on('exit', gone);
    proc.on('error', gone);
    this.children.push(child);
    return child;
  }

  /** Kill a child with everything it started, answer its call, and go on with the next one. */
  private end(child: Child, why: string): void {
    if (!this.children.includes(child)) return;
    this.children = this.children.filter((c) => c !== child);
    this.notBefore = Date.now() + (this.options.restartPauseMs ?? 0);
    clearTimeout(child.timer);
    killGroup(child.proc.pid);
    child.proc.kill('SIGKILL');
    child.proc.unref();
    child.proc.channel?.unref();
    removeFolder(child.tmp);
    child.job?.settle(stopped(why));
    this.next();
  }
}

function killGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ESRCH') console.error(`language-mcp: could not stop a check: ${(e as Error).message}`);
  }
}

/** The child side: answer one check at a time, and never outlive the server. */
export function serveChecks(handlers: Handlers, version: string): void {
  // The thread below removes this folder and kills this process group: never those of someone else.
  if (!process.env[PARENT] || !path.basename(os.tmpdir()).startsWith('language-mcp-')) {
    throw new Error('a check process is started by the server only');
  }
  // A thread, because a busy check blocks every timer and event of the main one.
  new Worker(
    `const fs = require('node:fs');
     const { parent, pid, tmp } = require('node:worker_threads').workerData;
     setInterval(() => {
       if (process.ppid === parent) return;
       try { fs.rmSync(tmp, { recursive: true, force: true }); } finally { process.kill(-pid, 'SIGKILL'); }
     }, 1000);`,
    { eval: true, execArgv: [], workerData: { parent: Number(process.env[PARENT]), pid: process.pid, tmp: os.tmpdir() } },
  ).unref();
  process.on('message', async (job: JobMessage) => {
    let answer: Answer;
    try {
      if (job.version !== version) throw new Error(`language-mcp was updated to ${version} while the server ran; reload the MCP server. Nothing was checked.`);
      answer = { result: await handlers.get(job.name)!(job.args as never) };
    } catch (e) {
      answer = { error: e instanceof Error ? e.message : String(e) };
    }
    process.send!({ ...answer, id: job.id, rss: process.memoryUsage.rss() } satisfies AnswerMessage);
  });
}
