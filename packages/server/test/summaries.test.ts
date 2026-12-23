import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { loadReport } from '@cwd/shared';
import { fixture } from '../../shared/test/fixture.ts';
import { importReport } from '../src/db/import.ts';
import { openDb, type Db } from '../src/db/open.ts';
import {
  missingHashes,
  pageText,
  savePages,
  SUMMARY_MAX_BYTES,
  summaryPage,
  summaryRefs,
  summaryStore,
} from '../src/db/summaries.ts';

const AT = new Date('2026-11-10T18:00:00Z');
const LATER = new Date('2026-11-12T10:00:00Z');

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const HTML1 = '<p>Lantern notes, été</p><img src="data:image/png;base64,AAA">';
const HTML2 = '<p>The lantern change</p>';
const H1 = sha256(HTML1);
const H2 = sha256(HTML2);
const H3 = '3'.repeat(64);
const H4 = '4'.repeat(64);
const CHANGE = { spec: { project: '/invented/lantern', path: 'docs/specs/notes-design.md' }, hash: H2 };

let dir: string;
let db: Db;

/** Imports report-full with its first runs' `summary` set in order, and the export's `change_summaries`. */
function importSummaries(at: Date, summaries: unknown[], changes?: unknown[]): void {
  const raw = fixture('report-full');
  summaries.forEach((summary, i) => (raw.runs[i].summary = summary));
  raw.change_summaries = changes;
  const loaded = loadReport(JSON.parse(JSON.stringify(raw)));
  if (!loaded.ok) throw new Error('the fixture does not load');
  importReport(db, loaded.report, { runs: raw.runs, sessions: raw.sessions, totals: raw.totals }, at);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cwd summaries '));
  db = openDb(join(dir, 'dashboard.sqlite'));
  importSummaries(AT, [{ hash: H1, bytes: 10 }, { hash: H3, bytes: SUMMARY_MAX_BYTES + 1 }, { hash: 5 }], [CHANGE]);
});

afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('the summary references', () => {
  test("are the runs' then the changes', a malformed one left out", () => {
    const hashes = summaryRefs(db).map((ref) => ref.hash);
    expect(hashes.slice(0, 2).sort()).toEqual([H1, H3].sort());
    expect(hashes.slice(2)).toEqual([H2]);
  });

  test('are missing until their page is stored, one over the size limit never asked for', () => {
    expect(missingHashes(db)).toEqual([H1, H2]);
  });

  test('a hash two references share is missing once', () => {
    importSummaries(LATER, [{ hash: H1 }], [{ ...CHANGE, hash: H1 }]);
    expect(missingHashes(db)).toEqual([H1]);
  });
});

describe('savePages', () => {
  test('stores only a missing page whose content is its hash', () => {
    const pages = { [H1]: HTML1, [H2]: 'tampered', other: HTML1, [H3]: 5 };
    expect(savePages(db, { pages }, AT)).toBe(1);
    expect(missingHashes(db)).toEqual([H2]);
    expect(summaryPage(db, H1)).toBe(HTML1);
    expect(summaryPage(db, H2)).toBeNull();
    expect(savePages(db, { pages }, LATER)).toBe(0);
  });

  test('stores a page of the size limit in UTF-8 bytes, and none over it', () => {
    const most = 'é'.repeat(SUMMARY_MAX_BYTES / 2);
    const over = `${most}x`;
    importSummaries(LATER, [{ hash: sha256(most) }, { hash: sha256(over) }]);
    expect(savePages(db, { pages: { [sha256(most)]: most, [sha256(over)]: over } }, LATER)).toBe(1);
    expect(missingHashes(db)).toEqual([sha256(over)]);
  });

  test.each([['nonsense'], [{ pages: [] }], [{ pages: 5 }], [{ pages: null }], [null], [undefined]])(
    'stores nothing of %j',
    (pages) => {
      expect(savePages(db, pages, AT)).toBe(0);
    },
  );
});

describe('summaryStore', () => {
  test("holds the change summaries, the stored hashes and each page's text", () => {
    savePages(db, { pages: { [H1]: HTML1 } }, AT);
    const store = summaryStore(db);
    expect(store.changes).toEqual([CHANGE]);
    expect(store.stored).toEqual(new Set([H1]));
    expect(store.text(H1)).toBe('<p>Lantern notes, été</p><img src="">');
    expect(store.text(H2)).toBe('');
  });

  test('has no change summaries when the last good import had none', () => {
    importSummaries(LATER, []);
    expect(summaryStore(db).changes).toEqual([]);
  });
});

describe('pageText', () => {
  test('drops a real data: URI and keeps the text around it', () => {
    expect(pageText('<img src="data:image/png;base64,AAA/lantern/BBB"> lantern')).toBe('<img src=""> lantern');
    expect(pageText('a { background: url(data:image/svg+xml,AAA) }')).toBe('a { background: url() }');
  });

  test('keeps data: in prose', () => {
    const html = '<td>data:lantern-notes</td> metadata:x';
    expect(pageText(html)).toBe(html);
  });
});

test('an import drops the pages nothing names any more and keeps the others', () => {
  savePages(db, { pages: { [H1]: HTML1, [H2]: HTML2 } }, AT);
  importSummaries(LATER, [{ hash: H1 }], [CHANGE]);
  expect(summaryStore(db).stored).toEqual(new Set([H1, H2]));
  importSummaries(LATER, [{ hash: H4 }]);
  expect(summaryStore(db).stored).toEqual(new Set());
});
