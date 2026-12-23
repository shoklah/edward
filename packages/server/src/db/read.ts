import { and, asc, desc, eq } from 'drizzle-orm';
import {
  RunEntrySchema,
  SessionEntrySchema,
  type CategoryList,
  type ChangeSummary,
  type ReportAccount,
  type RunEntry,
  type SessionEntry,
  type SkillsCheck,
} from '@cwd/shared';
import type { Db, Tx } from './open.ts';
import { imports, state, units, warnings } from './schema.ts';

export type StoredUnit<T> = { key: string; merged: T; firstSeenAt: Date; missingSince: Date | null; readable: boolean };
// warningKind and stepKind are the warning object's kind and step.step, null when no export gave one; kind is the
// unit's.
export type StoredWarning = {
  kind: 'run' | 'session';
  key: string;
  text: string;
  firstSeenAt: Date;
  warningKind: string | null;
  stepKind: string | null;
};

const SEEN_AT = 'seenAt';
const SHOWING = 'showing';
const SHOWN_PROJECTS = 'shownProjects';
const CURSOR = 'cursor';

/** Every stored run or session, its merged facts parsed with the loader's schema. */
export function listUnits(db: Db, kind: 'run'): StoredUnit<RunEntry>[];
export function listUnits(db: Db, kind: 'session'): StoredUnit<SessionEntry>[];
export function listUnits(db: Db, kind: 'run' | 'session'): StoredUnit<RunEntry | SessionEntry>[] {
  const schema = kind === 'run' ? RunEntrySchema : SessionEntrySchema;
  return db
    .select()
    .from(units)
    .where(eq(units.kind, kind))
    .orderBy(asc(units.key))
    .all()
    .map((row) => stored(row, schema));
}

/** One stored run by its key, or null: a primary-key read, for the run page. */
export function getRun(db: Db, key: string): StoredUnit<RunEntry> | null {
  const row = db.select().from(units).where(and(eq(units.kind, 'run'), eq(units.key, key))).get();
  return row ? stored(row, RunEntrySchema) : null;
}

function stored<T>(row: typeof units.$inferSelect, schema: { parse(value: unknown): T }): StoredUnit<T> {
  return {
    key: row.key,
    merged: schema.parse(row.merged),
    firstSeenAt: row.firstSeenAt,
    missingSince: row.missingSince,
    readable: row.readable,
  };
}

export function listWarnings(db: Db): StoredWarning[] {
  return db
    .select()
    .from(warnings)
    .orderBy(asc(warnings.firstSeenAt), asc(warnings.kind), asc(warnings.key), asc(warnings.text))
    .all();
}

/** The "mark all seen" time: the feed shows what came after it. */
export function getSeenAt(db: Db): Date | null {
  const row = db.select().from(state).where(eq(state.name, SEEN_AT)).get();
  return row ? new Date(row.value) : null;
}

export function setSeenAt(db: Db | Tx, at: Date): void {
  db.insert(state)
    .values({ name: SEEN_AT, value: at.toISOString() })
    .onConflictDoUpdate({ target: state.name, set: { value: at.toISOString() } })
    .run();
}

/** The reporter's cursor from the last good import, or null when it returned none. */
export function getCursor(db: Db): string | null {
  return db.select().from(state).where(eq(state.name, CURSOR)).get()?.value ?? null;
}

export function setCursor(db: Db | Tx, cursor: string): void {
  db.insert(state)
    .values({ name: CURSOR, value: cursor })
    .onConflictDoUpdate({ target: state.name, set: { value: cursor } })
    .run();
}

/** Forgets the stored cursor, so the next import sends `0` and gets a full export. */
export function clearCursor(db: Db | Tx): void {
  db.delete(state).where(eq(state.name, CURSOR)).run();
}

/** Showing mode's picked project keys, or null while it is off. */
export function getShowing(db: Db): string[] | null {
  const row = db.select().from(state).where(eq(state.name, SHOWING)).get();
  return row ? (JSON.parse(row.value) as string[]) : null;
}

/** Showing mode's kept project list, which outlives its switch: the `shownProjects` row, else (a database written
 * before it) the `showing` row, else none. */
export function getShownProjects(db: Db): string[] {
  const row = db.select().from(state).where(eq(state.name, SHOWN_PROJECTS)).get();
  return row ? (JSON.parse(row.value) as string[]) : (getShowing(db) ?? []);
}

/** Replaces the kept project list, and the shown projects too while showing mode is on, an empty list turning it off. */
export function setShownProjects(db: Db, projects: string[]): void {
  const on = getShowing(db) !== null;
  writeState(db, SHOWN_PROJECTS, projects);
  if (on && projects.length > 0) writeState(db, SHOWING, projects);
  else if (on) db.delete(state).where(eq(state.name, SHOWING)).run();
}

/** Turns showing mode on with the given project keys, kept as its list, or off with null, keeping its list. */
export function setShowing(db: Db, projects: string[] | null): void {
  if (projects === null) {
    writeState(db, SHOWN_PROJECTS, getShownProjects(db));
    db.delete(state).where(eq(state.name, SHOWING)).run();
    return;
  }
  writeState(db, SHOWN_PROJECTS, projects);
  writeState(db, SHOWING, projects);
}

function writeState(db: Db, name: string, projects: string[]): void {
  const value = JSON.stringify(projects);
  db.insert(state).values({ name, value }).onConflictDoUpdate({ target: state.name, set: { value } }).run();
}

export function lastImport(db: Db): { at: Date; ok: boolean; error: string | null } | null {
  const row = db.select().from(imports).orderBy(desc(imports.id)).limit(1).get();
  return row ? { at: row.at, ok: row.ok, error: row.error } : null;
}

/**
 * The last successful import, with the export's totals as received and its category list, accounts, skills check
 * and change summaries, each null when it had none.
 */
export function lastGoodImport(db: Db | Tx): {
  at: Date;
  totals: unknown;
  categories: CategoryList | null;
  accounts: ReportAccount[] | null;
  skillsCheck: SkillsCheck | null;
  changeSummaries: ChangeSummary[] | null;
} | null {
  const row = db.select().from(imports).where(eq(imports.ok, true)).orderBy(desc(imports.id)).limit(1).get();
  return row
    ? {
        at: row.at,
        totals: row.totals,
        categories: row.categories ?? null,
        accounts: row.accounts ?? null,
        skillsCheck: row.skillsCheck ?? null,
        changeSummaries: row.changeSummaries ?? null,
      }
    : null;
}

/** The last good import's Claude accounts, [] when there are none. */
export function storedAccounts(db: Db): ReportAccount[] {
  return lastGoodImport(db)?.accounts ?? [];
}
