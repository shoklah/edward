import { createHash } from 'node:crypto';
import { asc, eq, notInArray, sql } from 'drizzle-orm';
import { SUMMARY_HASH, type ChangeSummary, type SummaryRef } from '@cwd/shared';
import type { Db, Tx } from './open.ts';
import { lastGoodImport } from './read.ts';
import { summaryPages, units } from './schema.ts';

/** The largest page kept, in UTF-8 bytes. */
export const SUMMARY_MAX_BYTES = 4 * 1024 * 1024;

/** What the views read of the summaries: `text` reads one page's text when called, '' for a hash not stored. */
export type SummaryStore = { changes: ChangeSummary[]; stored: Set<string>; text: (hash: string) => string };

/** A page's HTML without its real `data:` URIs (after a quote, `=` or `(`), whose encoded bytes name nothing. */
export function pageText(html: string): string {
  return html.replace(/(?<=["'=(]\s*)data:[\w.+-]+\/[\w.+-]+[;,][^"'\s)>]*/gi, '');
}

/** Every stored run's summary reference, then the last good import's changes'. A run's merged JSON is raw, so a hash
 * the loader would refuse is left out here. */
export function summaryRefs(db: Db | Tx): SummaryRef[] {
  const runs = db
    .select({
      hash: sql<unknown>`json_extract(${units.merged}, '$.summary.hash')`,
      bytes: sql<number | null>`json_extract(${units.merged}, '$.summary.bytes')`,
    })
    .from(units)
    .where(eq(units.kind, 'run'))
    .orderBy(asc(units.key))
    .all()
    .filter(
      (ref): ref is { hash: string; bytes: number | null } =>
        typeof ref.hash === 'string' && SUMMARY_HASH.test(ref.hash),
    );
  return [...runs, ...(lastGoodImport(db)?.changeSummaries ?? [])];
}

/** The hashes to ask the reporter for: each referenced page not stored, unless its reference says it is too large. */
export function missingHashes(db: Db): string[] {
  const stored = storedHashes(db);
  const missing = summaryRefs(db).filter((ref) => !stored.has(ref.hash) && (ref.bytes ?? 0) <= SUMMARY_MAX_BYTES);
  return [...new Set(missing.map((ref) => ref.hash))];
}

/** Stores the missing pages the page command's parsed output holds, each only under its true SHA-256 and within the
 * size limit, and returns how many; anything else in it, whatever its shape, is ignored. */
export function savePages(db: Db, pages: unknown, at: Date): number {
  const given = (pages as { pages?: Record<string, unknown> | null } | null | undefined)?.pages;
  let saved = 0;
  for (const hash of missingHashes(db)) {
    const html = given?.[hash];
    if (typeof html !== 'string') continue;
    const bytes = Buffer.byteLength(html);
    if (bytes > SUMMARY_MAX_BYTES || createHash('sha256').update(html).digest('hex') !== hash) continue;
    db.insert(summaryPages).values({ hash, html, text: pageText(html), bytes, storedAt: at }).run();
    saved += 1;
  }
  return saved;
}

/** Deletes the pages no reference names any more. */
export function prunePages(tx: Db | Tx): void {
  const hashes = summaryRefs(tx).map((ref) => ref.hash);
  tx.delete(summaryPages).where(notInArray(summaryPages.hash, hashes)).run();
}

export function summaryStore(db: Db): SummaryStore {
  return {
    changes: lastGoodImport(db)?.changeSummaries ?? [],
    stored: storedHashes(db),
    text: (hash) =>
      db.select({ text: summaryPages.text }).from(summaryPages).where(eq(summaryPages.hash, hash)).get()?.text ?? '',
  };
}

/** A stored page's HTML, or null. */
export function summaryPage(db: Db, hash: string): string | null {
  return db.select({ html: summaryPages.html }).from(summaryPages).where(eq(summaryPages.hash, hash)).get()?.html ?? null;
}

function storedHashes(db: Db): Set<string> {
  return new Set(db.select({ hash: summaryPages.hash }).from(summaryPages).all().map((row) => row.hash));
}
