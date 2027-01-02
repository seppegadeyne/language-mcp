/**
 * Input resolution for the check tools: inline `text`, or a local `path` that
 * the server reads itself, optionally narrowed to a code-point range.
 *
 * Why a path: an agent that reads a file and then retypes its contents into a
 * tool call can drift from the file without anyone noticing. With `path` the
 * server reads the exact bytes, and every check reports the SHA-256 of the
 * text it actually checked, so the caller can reconcile it with a coverage
 * manifest. `expected_sha256` turns that comparison into a hard gate.
 *
 * Conventions (shared with full-coverage language review manifests):
 * - Ranges are half-open `[start, end)` in Unicode code points of the decoded
 *   file, not bytes or UTF-16 units.
 * - Hashes are SHA-256 over the exact UTF-8 bytes; nothing is normalized (no
 *   BOM stripping, no newline conversion). For the full range, input_sha256
 *   equals the file's own SHA-256 (`sha256sum <file>`).
 * - Finding positions stay UTF-16 offsets into the checked text, so with a
 *   range they are relative to the range start.
 * - Inline `text` is hashed as UTF-8 of the JS string; a lone surrogate is
 *   encoded as U+FFFD, so "exact bytes" holds for well-formed text only.
 *   File input cannot contain lone surrogates (the decoder is fatal).
 */
import { createHash } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** PATH_MAX of Linux: a longer path names no file. */
export const MAX_PATH_LENGTH = 4096;
const ROOTS_ENV = 'LANGUAGE_MCP_ROOTS';

export const sourceSchema = {
  path: z.string().min(1).max(MAX_PATH_LENGTH).optional().describe(
    'Absolute path of a local UTF-8 text file to check instead of text. The server reads the file itself, so the content is never retyped. Use either text or path.',
  ),
  start: z.number().int().nonnegative().optional().describe(
    'With path: first code point of the range to check (inclusive, default 0). Ranges are half-open [start, end) in Unicode code points.',
  ),
  end: z.number().int().nonnegative().optional().describe(
    'With path: code point where the range ends (exclusive, default end of file).',
  ),
  expected_sha256: z.string().regex(/^[0-9a-fA-F]{64}$/).optional().describe(
    'SHA-256 (hex) the checked text must have. On a mismatch the check does not run and the tool returns an error. Works with text and path.',
  ),
};

export interface SourceArgs {
  text?: string;
  path?: string;
  start?: number;
  end?: number;
  expected_sha256?: string;
}

export interface ResolvedInput {
  text: string;
  /** One-line provenance summary for the tool output. */
  summary: string;
  inputSha256: string;
  codePoints: number;
  /** The path as shown in reports; `fenceAt` is the closed code block that the range starts in, as [start, end). */
  file?: { path: string; sha256: string; codePoints: number; start: number; end: number; fenceAt?: [number, number] };
}

export class InputError extends Error {}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function codePointLength(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i++;
    }
    n++;
  }
  return n;
}

/** Slice by code points: [start, end). Both must be within 0..length. */
export function sliceCodePoints(text: string, start: number, end: number): string {
  let cp = 0;
  let from = -1;
  let to = -1;
  for (let i = 0; i <= text.length; ) {
    if (cp === start && from < 0) from = i;
    if (cp === end) { to = i; break; }
    if (i === text.length) break;
    const c = text.charCodeAt(i);
    const pair = c >= 0xd800 && c <= 0xdbff && i + 1 < text.length
      && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff;
    i += pair ? 2 : 1;
    cp++;
  }
  if (from < 0 || to < 0) throw new InputError(`range [${start}, ${end}) is outside the text`);
  return text.slice(from, to);
}

/**
 * The closed code block around `from` (UTF-16 offset in), as [first position, first position after it) in code points, or
 * undefined. Both fence readings: word check and rules. Only a block whose closing mark stands at or after `from` counts:
 * that mark would open a block in the range and hide the prose after it. After a block that is never closed nothing turns
 * around, and no start after it exists, so such a range is not refused.
 */
function openFence(text: string, from: number): [number, number] | undefined {
  if (from === 0) return undefined;
  let found: [number, number] | undefined; // the two readings can differ: take the part that both leave behind
  const add = (start: number, after: number) => { found = found ? [Math.min(found[0], start), Math.max(found[1], after)] : [start, after]; };
  for (const m of text.matchAll(/```[\s\S]*?```/g)) {
    if (m.index >= from) break;
    if (from < m.index + m[0].length) add(m.index, m.index + m[0].length);
  }
  let open: { close: RegExp; at: number } | undefined;
  let at = 0;
  for (const line of text.split(/(?<=\n)/)) {
    if (!open && at >= from) break;
    if (open) {
      if (open.close.test(line)) {
        // The closing mark counts only when all of it stands before the cut.
        if (at >= from || !open.close.test(line.slice(0, from - at))) { add(open.at, at + line.length); break; }
        open = undefined;
      }
    } else {
      const marker = /^[ \t]*(?:>[ \t]?)*(`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[1];
      if (marker) open = { close: new RegExp(`^[ \\t]*(?:>[ \\t]?)*${marker[0]}{${marker.length},}[ \\t\\r\\n]*$`), at };
    }
    at += line.length;
  }
  return found && [codePointLength(text.slice(0, found[0])), codePointLength(text.slice(0, found[1]))];
}

/** null = no restriction (variable unset); a set variable without any folder fails closed. */
function allowedRoots(): string[] | null {
  const raw = process.env[ROOTS_ENV];
  if (raw === undefined) return null;
  const roots = raw.split(path.delimiter).map((r) => r.trim()).filter(Boolean);
  if (roots.length === 0) throw new InputError(`${ROOTS_ENV} is set but names no folder; refusing to read files`);
  // A relative folder would depend on where the server was started.
  if (!roots.every((r) => path.isAbsolute(r))) throw new InputError(`${ROOTS_ENV} has a relative entry; use absolute paths only; refusing to read files`);
  return roots;
}

function inside(child: string, root: string): boolean {
  const rel = path.relative(root, child);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

/** A file name can hold line breaks and control characters: escaped, it cannot fake a report line. */
const shownPath = (file: string) => file.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`);

/** Text of a document, glossary or website inside a report: one line, no control or format characters, bounded. */
export const shown = (s: string, max = 90): string => {
  const head = s.slice(0, max * 8); // bounded before the cleaning: a cell or note can be 2 MiB and is quoted per finding
  const t = [...head.replace(/\u00AD/g, '').replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ')];
  return t.length > max || head.length < s.length ? `${t.slice(0, max - 1).join('')}…` : t.join('');
};
/** Error texts of Node hold raw paths: escape them like a file name. */
export const errorText = (e: unknown) => shownPath((e as Error).message);

async function readTextFile(filePath: string): Promise<{ real: string; text: string; sha256: string }> {
  if (!path.isAbsolute(filePath)) throw new InputError(`path must be absolute: ${shownPath(filePath)}`);
  const roots = allowedRoots();
  // With folders set, one text for both cases: the answer must not tell whether a path outside them exists.
  const refused = `file not found or not readable${roots ? `, or outside the folders allowed by ${ROOTS_ENV}` : ''}: ${shownPath(filePath)}`;
  let real: string;
  try {
    real = await fs.realpath(filePath);
  } catch {
    throw new InputError(refused);
  }
  const realRoots = roots && await Promise.all(roots.map((r) => fs.realpath(r).catch(() => path.resolve(r))));
  const checkRoots = (file: string) => {
    if (realRoots && !realRoots.some((r) => inside(file, r))) throw new InputError(refused);
  };
  checkRoots(real);
  const stat = await fs.stat(real);
  if (!stat.isFile()) throw new InputError(`not a regular file: ${shownPath(filePath)}`);
  const tooLarge = `file is larger than ${MAX_FILE_BYTES} bytes; split it into smaller files`;
  if (stat.size > MAX_FILE_BYTES) throw new InputError(tooLarge);
  // A link can change between the check and the read, so check the file that is open.
  const handle = await fs.open(real, constants.O_RDONLY | constants.O_NONBLOCK);
  let bytes: Buffer;
  try {
    if (realRoots) checkRoots(await fs.readlink(`/proc/self/fd/${handle.fd}`).catch(() => fs.realpath(real)));
    if (!(await handle.stat()).isFile()) throw new InputError(`not a regular file: ${shownPath(filePath)}`);
    // Read at most the limit: stat.size can lie (pseudo-files report 0, a file can grow).
    const buffer = Buffer.allocUnsafe(MAX_FILE_BYTES + 4096); // whole pages: /proc/self/pagemap wants multiples of 8
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size, null);
      if (bytesRead === 0) break;
      size += bytesRead;
    }
    bytes = buffer.subarray(0, size);
  } finally {
    await handle.close();
  }
  // stat.size can lie (pseudo-files report 0, a file can grow): check what was read.
  if (bytes.length > MAX_FILE_BYTES) throw new InputError(tooLarge);
  if (bytes.includes(0)) throw new InputError(`file looks binary (contains NUL bytes): ${shownPath(filePath)}`);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new InputError(`file is not valid UTF-8: ${shownPath(filePath)}`);
  }
  return { real, text, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** Second argument: what the caller's tool calls the text and path parameters, for the messages. */
export async function resolveInput(args: SourceArgs, [textName, pathName] = ['text', 'path']): Promise<ResolvedInput> {
  const hasText = typeof args.text === 'string';
  const hasPath = typeof args.path === 'string';
  if (!hasText && !hasPath) throw new InputError(`no ${textName} and no ${pathName} were passed; pass one of them.`);
  if (hasText && hasPath) throw new InputError(`both ${textName} and ${pathName} were passed; pass exactly one.`);
  if (hasText && (args.start !== undefined || args.end !== undefined)) {
    throw new InputError('start and end only apply to path');
  }

  let resolved: ResolvedInput;
  if (hasText) {
    const text = args.text as string;
    if (Buffer.byteLength(text, 'utf8') > MAX_FILE_BYTES) {
      throw new InputError(`${textName} is larger than ${MAX_FILE_BYTES} bytes; split it, or pass smaller files with ${pathName}; nothing was checked`);
    }
    const inputSha256 = sha256Hex(text);
    const codePoints = codePointLength(text);
    resolved = {
      text,
      inputSha256,
      codePoints,
      summary: `Input: inline text, ${codePoints} code points, input_sha256 ${inputSha256}`,
    };
  } else {
    const file = await readTextFile(args.path as string);
    const total = codePointLength(file.text);
    const start = args.start ?? 0;
    const end = args.end ?? total;
    if (start > end || end > total) {
      throw new InputError(`range [${start}, ${end}) is outside the file (${total} code points)`);
    }
    const text = start === 0 && end === total ? file.text : sliceCodePoints(file.text, start, end);
    const inputSha256 = sha256Hex(text);
    if (start === 0 && end === total && inputSha256 !== file.sha256) {
      throw new InputError('decoded file does not re-encode to its own bytes; refusing to report a hash');
    }
    const codePoints = end - start;
    resolved = {
      text,
      inputSha256,
      codePoints,
      file: { path: shownPath(file.real), sha256: file.sha256, codePoints: total, start, end, fenceAt: openFence(file.text, file.text.length - sliceCodePoints(file.text, start, total).length) },
      summary: `Input: file ${shownPath(file.real)}, range [${start}, ${end}) of ${total} code points, `
        + `${codePoints} code points checked, input_sha256 ${inputSha256}, file_sha256 ${file.sha256}`
        + (start > 0 ? ' (positions below are relative to the range start)' : ''),
    };
  }

  const expected = args.expected_sha256?.toLowerCase();
  if (expected && expected !== resolved.inputSha256) {
    const { file } = resolved;
    throw new InputError(file && expected === file.sha256
      ? `expected_sha256 ${expected} is the hash of the whole file, but the call asks for range [${file.start}, ${file.end}), which has input_sha256 ${resolved.inputSha256}; pass that hash, or leave out start and end; nothing was checked`
      : `expected_sha256 ${expected} does not match input_sha256 ${resolved.inputSha256}; nothing was checked`);
  }
  return resolved;
}

/**
 * The word of a one-word tool without the spaces around it, or null when it cannot be a word:
 * empty, longer than 100 characters, or with a control character, a line break, half a surrogate pair, or an
 * invisible character other than the soft hyphen.
 * Spaces and soft hyphens inside are fine ("pomme de terre").
 */
export function singleWord(word: string): string | null {
  const w = word.trim();
  return w.length > 0 && w.length <= 100 && !/(?!\u00AD)[\p{C}\p{Zl}\p{Zp}\p{DI}]/u.test(w) ? w : null;
}

/** Tool result for an input that could not be resolved. */
export function inputErrorResult(e: unknown) {
  const message = e instanceof InputError ? e.message : `could not read input: ${errorText(e)}`;
  return { content: [{ type: 'text' as const, text: `Input error: ${message}` }], isError: true };
}
