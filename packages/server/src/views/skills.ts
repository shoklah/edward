import {
  parseTime,
  weekOf,
  type RunEntry,
  type SessionEntry,
  type SkillRow,
  type SkillsCheck,
  type SkillsResponse,
} from '@cwd/shared';
import type { StoredUnit } from '../db/read.ts';
import { byName } from './kits.ts';
import { addCount, periodUnits, skillOutcomeLabel } from './runs.ts';
import { maskText, type Scope } from './scope.ts';

type SkillUnit = { skills?: RunEntry['skills']; missing_skills?: RunEntry['missing_skills']; typed?: RunEntry['typed'] };

/** The skill a slash command names: `x:y` (a plugin skill's command) names `y`, any other its own name. */
export function commandSkill(name: string | null | undefined): string {
  return (name ?? '').split(':').at(-1) ?? '';
}

/** Whether `typed` holds a trigger of `skill` at `time`: the reporter records a typed command of a skill as one too. */
export function typedAt(typed: RunEntry['typed'], skill: string, time: string | null | undefined): boolean {
  return (typed ?? []).some((t) => t.skill === skill && t.time === time);
}

/**
 * Each skill by name, as the reporter's skill_totals: the units (runs and sessions alike) that loaded it, its latest
 * load and its loads by skillOutcomeLabel, from `units`; and the times it was required and missing, a run's missing
 * skill or a typed trigger never met, from `missingFrom` (`units` unless given), a skill only missing getting a row
 * with no loads.
 */
export function skillSums(units: SkillUnit[], missingFrom: SkillUnit[] = units): SkillRow[] {
  const rows = new Map<string, SkillRow>();
  const row = (name: string) => {
    if (!rows.has(name)) rows.set(name, { name, runs: 0, last: null, outcomes: {}, missing: 0 });
    return rows.get(name)!;
  };
  for (const unit of units) {
    const skills = unit.skills ?? [];
    for (const name of new Set(skills.map((s) => s.name ?? ''))) row(name).runs += 1;
    for (const s of skills) {
      const entry = row(s.name ?? '');
      if (s.time && (entry.last === null || parseTime(s.time) > parseTime(entry.last))) entry.last = s.time;
      const label = skillOutcomeLabel(s.outcome);
      addCount(entry.outcomes, label);
    }
  }
  for (const unit of missingFrom) {
    for (const name of unit.missing_skills ?? []) row(name).missing += 1;
    for (const t of unit.typed ?? []) if (t.met === false) row(t.skill ?? '').missing += 1;
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The Skills page: the last good import's skills check (null with none), each checked skill by its (masked) name, a
 * null name last, with its facts and the period's usage row of its name's commandSkill (runs 0, missing 0 and no last
 * load without one; runs and missing null for a null or empty name, whose usage isn't known).
 * The usage is skillSums over every run's and session's loads in the period's weeks (by each load's time), with each
 * skill's missing count over the period's runs and sessions (periodUnits); the period takes only `weeks`. Every name
 * goes through commandSkill, so `x:name` counts under `name`, then, with a scope, through maskText, as does every text
 * of the check, so names that mask alike join and the sums still count every project.
 */
export function skillsView(input: {
  runs: StoredUnit<RunEntry>[];
  sessions: StoredUnit<SessionEntry>[];
  skillsCheck: SkillsCheck | null;
  weeks: number;
  now: Date;
  scope: Scope | null;
}): SkillsResponse {
  const check = input.skillsCheck;
  if (!check) return { check: null };
  const { scope } = input;
  const units = periodUnits(input.runs, input.sessions, { weeks: input.weeks }, input.now, scope);
  const { weeks } = units;
  const text = (value: string | null | undefined) => maskText(scope, value) ?? null;
  const skill = (name: string | null | undefined) => maskText(scope, commandSkill(name));
  const loads = [...input.runs, ...input.sessions].map(({ merged }) => ({
    skills: (merged.skills ?? [])
      .filter((s) => s.time && weeks.includes(weekOf(parseTime(s.time))))
      .map((s) => ({ ...s, name: skill(s.name) })),
  }));
  const inUnits: SkillUnit[] = [...units.runs, ...units.sessions];
  const missing = inUnits.map((unit) => ({
    missing_skills: unit.missing_skills?.map(skill),
    typed: unit.typed?.map((t) => ({ ...t, skill: skill(t.skill) })),
  }));
  const usage = new Map(skillSums(loads, missing).map((row) => [row.name, row]));
  const pairs = (list: { skill?: string | null; reason?: string | null }[] | null | undefined) =>
    list?.map((pair) => ({ skill: text(pair.skill), reason: text(pair.reason) })) ?? null;
  return {
    check: {
      last: check.last ?? null,
      due: check.due ?? null,
      skills:
        check.skills?.map((s) => {
          const name = text(s.name);
          const known = !!s.name;
          const row = known ? usage.get(skill(s.name)) : undefined;
          return {
            name,
            description: text(s.description),
            role: text(s.role),
            kind: s.kind ?? null,
            source: text(s.source),
            versionBefore: s.version_before ?? null,
            versionAfter: s.version_after ?? null,
            upstreamChanged: s.upstream_changed ?? null,
            decision: s.decision ?? null,
            redirect: text(s.redirect),
            overlaps: pairs(s.overlaps),
            conflicts: pairs(s.conflicts),
            lockUpdatedAt: s.lock_updated_at ?? null,
            runs: known ? (row?.runs ?? 0) : null,
            missing: known ? (row?.missing ?? 0) : null,
            lastLoaded: row?.last ?? null,
          };
        }).sort((a, b) => byName(a.name, b.name)) ?? null,
    },
  };
}
