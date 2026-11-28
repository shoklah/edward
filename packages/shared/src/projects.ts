import type { ReportAccount } from './report.ts';

// A worktree's folder under its project's root, as Claude Code makes it.
const WORKTREE = /\/\.claude\/worktrees\/[^/]+$/;

/** A project's root: the record's project with any trailing `/` and any trailing `/.claude/worktrees/<name>` removed. */
export function projectRoot(path: string): string {
  return path.replace(/\/+$/, '').replace(WORKTREE, '');
}

/** A session's project root, from its project; null with no project. */
export function sessionRootOf(project: string | null | undefined): string | null {
  return project ? projectRoot(project) : null;
}

/** A root's folder name. */
export function folderName(root: string): string {
  return root.split('/').filter(Boolean).at(-1) ?? '';
}

/** Each root's display name: its alias, else its folder name, with ` (<parent folder>)` appended where two roots
 * share it. */
export function projectNames(roots: string[], aliases: Record<string, string> = {}): Map<string, string> {
  const unique = [...new Set(roots)];
  const name = (root: string) => aliases[root] ?? folderName(root);
  const parent = (root: string) => root.split('/').filter(Boolean).at(-2) ?? '';
  const count = new Map<string, number>();
  for (const root of unique) count.set(name(root), (count.get(name(root)) ?? 0) + 1);
  return new Map(
    unique.map((root) => [root, count.get(name(root))! > 1 ? `${name(root)} (${parent(root)})` : name(root)]),
  );
}

/** An account as a response names it: its key (null: no account known), its label and its Fable limit (null when
 * not known). */
export type AccountName = { key: string | null; label: string; fableLimit: boolean | null };

/** The accounts a response's estimates name, and whether usage values are named by them (two or more stored
 * accounts). */
export type AccountsView = { accounts: AccountName[]; named: boolean };

/** The distinct keys in the stored list's order, a key the list doesn't hold after (in the order given), null last. */
export function accountOrder(listed: ReportAccount[], keys: Iterable<string | null>): (string | null)[] {
  const rank = (key: string | null) => {
    if (key === null) return listed.length + 1;
    const index = listed.findIndex((account) => account.key === key);
    return index === -1 ? listed.length : index;
  };
  return [...new Set(keys)].sort((a, b) => rank(a) - rank(b));
}

/** Each key's name, in accountOrder: its stored label, "Unknown account" for a key the list doesn't hold, "No
 * account" for null; `masked` (with a scope), a listed account reads "Account N", N its place in the list from 1. */
export function accountNames(
  listed: ReportAccount[],
  keys: Iterable<string | null>,
  masked: boolean,
): AccountName[] {
  return accountOrder(listed, keys).map((key) => {
    const index = listed.findIndex((account) => account.key === key);
    if (key === null) return { key, label: 'No account', fableLimit: null };
    if (index === -1) return { key, label: 'Unknown account', fableLimit: null };
    const account = listed[index];
    return {
      key,
      label: masked ? `Account ${index + 1}` : (account.label ?? 'Unknown account'),
      fableLimit: account.fable_limit ?? null,
    };
  });
}
