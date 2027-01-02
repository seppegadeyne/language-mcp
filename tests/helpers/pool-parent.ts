/** Stands in for the server in tests/isolate.test.ts: one check that hangs. Argument: the note file. */
import path from 'node:path';
import { CheckPool } from '../../src/isolate.js';

void new CheckPool({ entry: path.join(__dirname, 'pool-child.ts'), size: 1, version: '1' }).run('hang', { file: process.argv[2] });
