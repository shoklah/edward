import { and, asc, eq, ne, notInArray, sql } from 'drizzle-orm';
import { SummaryRefSchema, type ChangeSummary, type SummaryRef } from '@cwd/shared';
import { sha256 } from '../keys.ts';
import type { Db, Tx } from './open.ts';
import { lastGoodImport } from './read.ts';
import { summaryPages, units } from './schema.ts';

/** The largest page kept, in UTF-8 bytes. */
export const SUMMARY_MAX_BYTES = 4 * 1024 * 1024;

/** What the views read of the summaries: `text` reads one page's text when called, '' for a hash not stored. */
export type SummaryStore = { changes: ChangeSummary[]; stored: Set<string>; text: (hash: string) => string };

const DATA_HEAD = String.raw`data:[\w.+-]+\/[\w.+-]+[;,]`;
// A comment (matched so that what it holds opens nothing), a `<style>` block or a tag. One never closed runs to the
// end, as a browser reads it, so no text is scanned twice and the time stays linear.
const MARKUP = /<!--[\s\S]*?(?:-->|$)|<style(?:\s[^>]*)?>[\s\S]*?(?:<\/style|$)|<[a-z][^>]*(?:>|$)/gi;
// An attribute's name, then its `=` and value when it has one; a quote the tag doesn't close runs to its end.
const ATTRIBUTE = /([^\s=/>]+)(?:(\s*=\s*)("[^"]*"?|'[^']*'?|[^\s>"'][^\s>]*))?/g;
const AT_START = new RegExp(`^(["']?\\s*)${DATA_HEAD}[^"'\\s)>]*`, 'i');
// `url(` with a data: URI, quoted or not, or a whole CSS string, so that a `url(` written inside one is kept.
const IN_CSS = new RegExp(
  `(url\\(\\s*)(?:(["'])\\s*${DATA_HEAD}[\\s\\S]*?\\2|${DATA_HEAD}[^"'\\s)>]*)|"[^"]*"|'[^']*'`,
  'gi',
);

/**
 * A page's HTML without the `data:` URIs its markup loads, whose encoded bytes name nothing: a `src` or `href` value,
 * or a `url(` in a `style` attribute or a `<style>` block. Any other `data:` stays, since a reader can see it, and so
 * does one in doubt: this text decides who may read the page.
 */
export function pageText(html: string): string {
  return html.replace(MARKUP, (markup) => {
    if (markup.startsWith('<!--')) return markup;
    if (/^<style[\s>]/i.test(markup)) return cssText(markup);
    return markup.replace(ATTRIBUTE, (attribute, name: string, equals: string, value?: string) => {
      if (!value) return attribute;
      if (/^(?:src|(?:xlink:)?href)$/i.test(name)) return name + equals + value.replace(AT_START, '$1');
      // The value's own opening quote is no CSS string's.
      if (/^style$/i.test(name)) return name + equals + value[0] + cssText(value.slice(1));
      return attribute;
    });
  });
}

function cssText(css: string): string {
  return css.replace(IN_CSS, (match, open?: string, quote = '') =>
    open === undefined ? match : open + quote + quote,
  );
}

/** Every stored run's summary reference, then the last good import's changes'. A run's merged JSON is raw, so a
 * reference the loader would refuse is left out here. */
export function summaryRefs(db: Db | Tx): SummaryRef[] {
  const runs = db
    .select({ summary: sql<string | null>`${units.merged} -> '$.summary'` })
    .from(units)
    .where(eq(units.kind, 'run'))
    .orderBy(asc(units.key))
    .all()
    .flatMap(({ summary }) => {
      const ref = SummaryRefSchema.safeParse(JSON.parse(summary ?? 'null'));
      return ref.success ? [ref.data] : [];
    });
  return [...runs, ...(lastGoodImport(db)?.changeSummaries ?? [])];
}

/** The hashes to ask the reporter for: each referenced page not stored, unless its reference says it is too large. */
export function missingHashes(db: Db): string[] {
  const stored = storedHashes(db);
  const missing = summaryRefs(db).filter((ref) => !stored.has(ref.hash) && (ref.bytes ?? 0) <= SUMMARY_MAX_BYTES);
  return [...new Set(missing.map((ref) => ref.hash))];
}

/** A page of the page command's parsed output, whatever its shape; null when it holds none under the hash or one over
 * the size limit. */
export function pageIn(output: unknown, hash: string): string | null {
  const html = (output as { pages?: Record<string, unknown> | null } | null | undefined)?.pages?.[hash];
  return typeof html === 'string' && Buffer.byteLength(html) <= SUMMARY_MAX_BYTES ? html : null;
}

/** Stores the missing pages the page command's parsed output holds (pageIn), each only under its true SHA-256. */
export function savePages(db: Db, output: unknown, at: Date): void {
  for (const hash of missingHashes(db)) {
    const html = pageIn(output, hash);
    if (html === null || sha256(html) !== hash) continue;
    db.insert(summaryPages)
      .values({ hash, html, text: pageText(html), bytes: Buffer.byteLength(html), storedAt: at })
      .run();
  }
}

/** Recomputes the stored pages' text, so a change to pageText reaches the pages already stored. */
export function rebuildPageTexts(tx: Tx): void {
  for (const hash of storedHashes(tx)) {
    const text = pageText(summaryPage(tx, hash)!);
    tx.update(summaryPages).set({ text }).where(and(eq(summaryPages.hash, hash), ne(summaryPages.text, text))).run();
  }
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
export function summaryPage(db: Db | Tx, hash: string): string | null {
  return db.select({ html: summaryPages.html }).from(summaryPages).where(eq(summaryPages.hash, hash)).get()?.html ?? null;
}

function storedHashes(db: Db | Tx): Set<string> {
  return new Set(db.select({ hash: summaryPages.hash }).from(summaryPages).all().map((row) => row.hash));
}
