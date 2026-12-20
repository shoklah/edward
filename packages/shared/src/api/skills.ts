/** A skill over the units, as the reporter's skill_totals: the units (runs and sessions alike) that loaded it, its
 * latest load's time, its loads by skillOutcomeLabel's label, and `missing`, the times it was required and missing (a
 * run's missing skill, or a unit's typed trigger never met). */
export type SkillRow = {
  name: string;
  runs: number;
  last: string | null;
  outcomes: Record<string, number>;
  missing: number;
};

/** A checked skill's overlap or conflict: the other skill and why. */
export type SkillPair = { skill: string | null; reason: string | null };

/** A skill of the last skills check: the check's facts (null when not known), then the period's usage, as `SkillRow`'s
 * runs, missing and last load (0, 0 and null with no usage row; runs and missing null for a nameless skill). */
export type CheckedSkill = {
  name: string | null;
  description: string | null;
  role: string | null;
  kind: string | null;
  source: string | null;
  versionBefore: string | null;
  versionAfter: string | null;
  upstreamChanged: boolean | null;
  decision: string | null;
  redirect: string | null;
  overlaps: SkillPair[] | null;
  conflicts: SkillPair[] | null;
  lockUpdatedAt: string | null;
  runs: number | null;
  missing: number | null;
  lastLoaded: string | null;
};

/** The last skills check: when it ran, whether the next is due, and its skills by name, a null name last (null when its
 * result couldn't be read, none when no check ran). */
export type SkillsCheckView = { last: string | null; due: boolean | null; skills: CheckedSkill[] | null };

/** `GET /api/skills`: the last good import's skills check joined with the period's usage, null with none. */
export type SkillsResponse = { check: SkillsCheckView | null };
