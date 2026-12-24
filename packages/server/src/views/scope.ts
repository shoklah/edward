import {
  folderName,
  projectNames,
  SESSION_ID,
  sessionRootOf,
  splitSessionId,
  type ReportAccount,
  type RunEntry,
  type RunFacts,
} from '@cwd/shared';
import { projectKey } from '../keys.ts';
import { trimPaths } from '../text.ts';
import { FAMILIES } from './compliance.ts';

/**
 * Showing mode's scope: the shown project keys, each one's display name (its alias, else its folder name), the shown
 * folder names (`kept`, kept whole where they hold a hidden name), and the folder names of every other root, runs' and
 * sessions' alike, the hidden runs' branches and the goal names none of whose changes' homes is shown, minus any
 * string a shown project also has (as forbiddenStrings), since those reveal nothing, and the account labels
 * (secretLabels); `homes` the home folders of every stored root, for summaryShown.
 */
export type Scope = {
  shown: Set<string>;
  names: Map<string, string>;
  kept: string[];
  hidden: string[];
  branches: string[];
  goals: string[];
  accounts: string[];
  homes: string[];
};

// A session ID, bare or as its `<uuid>.jsonl` file.
const SESSION_IDS = new RegExp(`${SESSION_ID.source}(?:\\.jsonl)?`, 'gi');

// A root's home folder: up to its first `/Users/<name>` or `/home/<name>`, wherever that sits, else its first two
// segments.
const HOME = /^.*?\/(?:Users|home)\/[^/]+|^(?:\/[^/]+){2}/;

// The reporter's own names for who called the advisor (by_role): a main session and a subagent with no agent type, each
// also "on Fable". Any other role is an agent type, which can name anything.
const ROLES = ['main', 'main on Fable', 'subagent', 'subagent on Fable'];

// A name short enough to be part of ordinary words, as dev is of development.
const SHORT_NAME = /^\w{1,4}$/;

// The strings as one regex alternation, escaped and longest first, so a longer string wins where two start together;
// with `shortAsWords`, a short name (SHORT_NAME) as a whole word only.
function anyOf(strings: string[], shortAsWords = false): string {
  const escaped = [...strings]
    .sort((a, b) => b.length - a.length)
    .map((s) => (shortAsWords && SHORT_NAME.test(s) ? asWords([s]) : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  return `(?:${escaped.join('|')})`;
}

// The strings as whole words only: a word holds letters, digits and `_`, so `-` ends one.
function asWords(strings: string[]): string {
  return `(?<!\\w)${anyOf(strings)}(?!\\w)`;
}

/** The account labels showing mode hides: every label but a plan name, its account's `plan` alone or followed by a
 * space and a number, which says nothing personal. */
export function secretLabels(accounts: ReportAccount[]): string[] {
  return accounts.flatMap(({ label, plan }) => {
    if (!label) return [];
    const isPlan = plan && new RegExp(`^${anyOf([plan])}(?: \\d+)?$`, 'i').test(label);
    return isPlan ? [] : [label];
  });
}

/**
 * The scope of showing mode's picked keys over the stored runs' branches by root, the stored sessions' roots and each
 * goal's changes' homes (goalHomes in views/work.ts) and the stored accounts; null while showing mode is off.
 */
export function scopeOf(
  showing: string[] | null,
  branches: Map<string, string[]>,
  aliases: Record<string, string>,
  sessionRoots: string[],
  goalHomes: Map<string, string[]> = new Map(),
  accounts: ReportAccount[] = [],
): Scope | null {
  if (showing === null) return null;
  const roots = [...branches.keys()];
  const isShown = (root: string) => showing.includes(projectKey(root));
  const shownRoots = roots.filter(isShown);
  const hiddenRoots = roots.filter((root) => !isShown(root));
  const names = projectNames(shownRoots, aliases);
  const strings = forbiddenStrings(roots, branches, shownRoots, [], sessionRoots, goalHomes, accounts);
  const forbidden = new Set(strings.forbidden);
  const hiddenOnly = (strings: string[]) => [...new Set(strings)].filter((s) => forbidden.has(s));
  return {
    shown: new Set(shownRoots.map(projectKey)),
    names: new Map(shownRoots.map((root) => [projectKey(root), names.get(root)!])),
    kept: strings.shown,
    hidden: hiddenOnly([...hiddenRoots, ...sessionRoots].map(folderName)),
    branches: hiddenOnly(hiddenRoots.flatMap((root) => branches.get(root) ?? [])),
    goals: hiddenOnly([...goalHomes.keys()]),
    accounts: hiddenOnly(secretLabels(accounts)),
    homes: [...new Set([...roots, ...sessionRoots].flatMap((root) => root.match(HOME) ?? []))],
  };
}

/**
 * A text as showing mode lets it out: its paths trimmed (trimPaths), each session ID, bare or as `<uuid>.jsonl`,
 * written "a session", and each whole-word hidden branch, project name, goal name and account label, in any case,
 * written "another branch", "another project", "another goal" and "another account", unless it is part of a whole-word shown folder name (kept), which stays as it is. A word holds
 * letters, digits and `_`, so `-` ends one, as in a transcript folder's `-Users-me-Work-<name>`. With no scope, or no
 * text, the text as it is.
 */
export function maskText<T extends string | null | undefined>(scope: Scope | null, text: T): T {
  if (!scope || !text) return text;
  const masked = trimPaths(text).replace(SESSION_IDS, 'a session');
  // By lower case, a mask wins over a kept string, and a branch's over a name's.
  const masks = new Map<string, string | null>([
    ...scope.kept.map((word): [string, null] => [word.toLowerCase(), null]),
    ...scope.goals.map((word): [string, string] => [word.toLowerCase(), 'another goal']),
    ...scope.accounts.map((word): [string, string] => [word.toLowerCase(), 'another account']),
    ...scope.hidden.map((word): [string, string] => [word.toLowerCase(), 'another project']),
    ...scope.branches.map((word): [string, string] => [word.toLowerCase(), 'another branch']),
  ]);
  if (masks.size === 0) return masked as T;
  const words = new RegExp(asWords([...masks.keys()]), 'gi');
  return masked.replace(words, (word) => masks.get(word.toLowerCase()) ?? word) as T;
}

/** A run's offers with each skill masked (maskText), for the Steps page's sums and the run page alike. */
export function maskOffers(scope: Scope | null, offers: RunEntry['offers']): RunEntry['offers'] {
  return offers?.map((o) => ({ ...o, skill: maskText(scope, o.skill) }));
}

/** An advisor role's name as a view shows it: the reporter's own (ROLES) as it is, any other masked (maskText). */
export function maskRole(scope: Scope | null, role: string): string {
  return ROLES.includes(role) ? role : maskText(scope, role);
}

/**
 * A run's facts as a view shows them: with a scope, null for a hidden project's run, else named by the scope, with its
 * branch and headline masked (maskText).
 */
export function showFacts(scope: Scope | null, facts: RunFacts): RunFacts | null {
  if (!scope) return facts;
  if (!scope.shown.has(facts.projectKey)) return null;
  const branch = maskText(scope, facts.branch);
  const headline = maskText(scope, facts.headline);
  return { ...facts, project: scope.names.get(facts.projectKey)!, branch, headline };
}

/**
 * Whether a view lists a session, or its warning, by its project: with a scope, only in a shown root (sessionRootOf).
 */
export function showSession(scope: Scope | null, project: string | null | undefined): boolean {
  const root = sessionRootOf(project);
  return !scope || (root !== null && scope.shown.has(projectKey(root)));
}

/** A warning as a view shows it: with a scope, its masked text and no session ID; else split by splitSessionId. */
export function showWarning(scope: Scope | null, text: string): { text: string; sessionId: string | null } {
  return scope ? { text: maskText(scope, text), sessionId: null } : splitSessionId(text);
}

/**
 * The forbidden strings found in any key or string value of the JSON as it is sent, in any case as maskText masks, and
 * inside words included but for a short name (SHORT_NAME), found as a whole word only; but not those found only inside a
 * shown string (forbiddenStrings) nor the app's own words (textsOf): the leak check of the views' tests and check:real.
 * With `words`, only those found as whole words, by maskText's word rule, which check:real counts apart. Each is named
 * as given.
 */
export function leaks(json: unknown, forbidden: string[], shown: string[], words = false): string[] {
  if (forbidden.length === 0) return [];
  // By lower case, a forbidden string winning over a shown one, as in maskText.
  const original = new Map([...shown, ...forbidden].map((s) => [s.toLowerCase(), s]));
  const hidden = new Set(forbidden.map((s) => s.toLowerCase()));
  const strings = [...original.keys()];
  const pattern = new RegExp(words ? asWords(strings) : anyOf(strings, true), 'gi');
  const found = textsOf(JSON.parse(JSON.stringify(json))).flatMap((text) => text.match(pattern) ?? []);
  const named = found.map((s) => s.toLowerCase()).filter((s) => hidden.has(s));
  return [...new Set(named)].map((s) => original.get(s)!);
}

// A tag, a comment or a doctype, one never closed running to the end; a `<` before anything else is text, as a browser
// reads it.
const TAG = /<[a-z/!?][^>]*(?:>|$)/gi;
// A numeric entity or one of the names a UTF-8 page still writes, its `;` optional as in a browser.
const ENTITY = /&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos|nbsp));?/gi;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/**
 * A page's HTML as a reader sees it, near enough for summaryShown: each tag written `tag`, or kept without one, then
 * the entities decoded (an unknown one kept), then each run of whitespace one space.
 */
export function readable(text: string, tag?: string): string {
  return (tag === undefined ? text : text.replace(TAG, tag))
    .replace(ENTITY, (entity: string, decimal?: string, hex?: string, name?: string) => {
      if (name) return ENTITIES[name.toLowerCase()]!;
      const code = decimal ? Number(decimal) : parseInt(hex!, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replace(/\s+/g, ' ');
}

// A text with its links read: each `+` a space, then each run of percent escapes decoded, one that isn't UTF-8 kept.
function unescaped(text: string): string {
  return text
    .replaceAll('+', ' ')
    .replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run;
      }
    })
    .replace(/\s+/g, ' ');
}

/**
 * Whether a scope may read a summary's page, from its text (pageText): with no scope always, else only when it holds no
 * hidden project, goal or account name as a whole word (leaks, a shown folder name excepted), no home folder and no
 * session ID, in any case. The text is tested as a reader sees it (readable), its tags kept for the attributes a reader
 * sees, with and without its links read (unescaped), then each joining the words around it, then parting them; and as
 * written, for a name holding two spaces. Hidden branches are not tested, so a page may say "merged into main".
 */
export function summaryShown(scope: Scope | null, text: string): boolean {
  if (!scope) return true;
  const names = [...scope.hidden, ...scope.goals, ...scope.accounts];
  const passes = (form: string) =>
    leaks(form, names, scope.kept, true).length === 0 &&
    leaks(form, scope.homes, []).length === 0 &&
    !SESSION_ID.test(form);
  // As written first, since the other forms cost more to make.
  if (!passes(text)) return false;
  const tagged = readable(text);
  return [tagged, unescaped(tagged), readable(text, ''), readable(text, ' ')].every(passes);
}

// Every key and string value of a parsed JSON value, `under` the key it is at, but the app's own words: a byRole's keys
// among ROLES, which maskRole keeps, a `kits` list's key and a `family` among Compliance's FAMILIES.
function textsOf(value: unknown, under = ''): string[] {
  if (typeof value === 'string') return under === 'family' && FAMILIES.some((f) => f.family === value) ? [] : [value];
  if (Array.isArray(value)) return value.flatMap((item) => textsOf(item));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => [
      ...((under === 'byRole' && ROLES.includes(key)) || (key === 'kits' && Array.isArray(item)) ? [] : [key]),
      ...textsOf(item, key),
    ]);
  }
  return [];
}

/**
 * What no showing-mode response may hold (`forbidden`): the hidden roots, runs' and sessions' alike, their folder
 * names and their branches (by root), and the goal names none of whose homes (goalHomes) is shown, minus any string a
 * shown root or a shown run also has, plus the account labels (secretLabels) and the session IDs. `shown` is the shown roots' folder names, which may hold a
 * forbidden string without revealing it. `kinds` names what each forbidden string is (a project path, a project
 * folder name, a branch, a goal name, an account label, a session ID), for check:real's lines.
 */
export function forbiddenStrings(
  roots: string[],
  branches: Map<string, string[]>,
  shownRoots: string[],
  sessionIds: string[],
  sessionRoots: string[],
  goalHomes: Map<string, string[]> = new Map(),
  accounts: ReportAccount[] = [],
): { forbidden: string[]; shown: string[]; kinds: Map<string, string[]> } {
  const strings = (root: string): [string, string][] => [
    [root, 'project path'],
    [folderName(root), 'project folder name'],
    ...(branches.get(root) ?? []).map((branch): [string, string] => [branch, 'branch']),
  ];
  const shown = new Set(shownRoots.flatMap(strings).map(([s]) => s));
  const hidden = [
    ...[...roots, ...sessionRoots].filter((root) => !shownRoots.includes(root)).flatMap(strings),
    ...[...goalHomes]
      .filter(([, homes]) => !homes.some((home) => shownRoots.includes(home)))
      .map(([goal]): [string, string] => [goal, 'goal name']),
    ...secretLabels(accounts).map((label): [string, string] => [label, 'account label']),
    ...sessionIds.map((id): [string, string] => [id, 'session ID']),
  ].filter(([s, kind]) => s && (kind === 'session ID' || !shown.has(s)));
  const kinds = new Map<string, string[]>();
  for (const [s, kind] of hidden) kinds.set(s, [...new Set([...(kinds.get(s) ?? []), kind])]);
  return {
    forbidden: [...kinds.keys()],
    shown: [...new Set(shownRoots.map(folderName))].filter(Boolean),
    kinds,
  };
}
