// Must be the FIRST import of every test file: imports run in order, so the database module
// that is imported later opens this throw-away file instead of the real one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'draftlab-test-')), 'test.db');
