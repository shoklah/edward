import type { CheckedSkill, SkillsResponse } from '@cwd/shared';

// Invented answers of GET /api/skills for the Skills page's stories.

const LAST = '2026-11-10T09:20:00Z';

/** An export from before the reporter exported the skills check. */
export const skillsNoFacts: SkillsResponse = { check: null };

/** No check has run yet: the reporter exports an empty list then. */
export const skillsNoCheck: SkillsResponse = { check: { last: null, due: true, skills: [] } };

/** A check that listed no skills. */
export const skillsEmpty: SkillsResponse = { check: { last: LAST, due: false, skills: [] } };

/** A check whose result couldn't be read. */
export const skillsUnreadable: SkillsResponse = { check: { last: LAST, due: false, skills: null } };

/** A skill with every fact unknown and no usage, for each skill below to fill in. */
export const skill = (fields: Partial<CheckedSkill>): CheckedSkill => ({
  name: null,
  description: null,
  role: null,
  kind: null,
  source: null,
  versionBefore: null,
  versionAfter: null,
  upstreamChanged: null,
  decision: null,
  redirect: null,
  overlaps: null,
  conflicts: null,
  lockUpdatedAt: null,
  runs: 0,
  missing: 0,
  lastLoaded: null,
  ...fields,
});

/** The captures' nine skills, in name order as the API sends them, plus a second simplify (a local one), so a name
 * repeats. */
export const skillsFull: SkillsResponse = {
  check: {
    last: LAST,
    due: false,
    skills: [
      skill({
        name: 'brainstorming',
        description: 'Use before any creative work: features, components, new behaviour.',
        role: 'Opens every Full and Small design; the plan rules redirect its plan step.',
        kind: 'lock',
        source: 'acme/superskills',
        versionBefore: '3f9a1c2e7b5d4a6f8e0c1b2d3a4f5e6d7c8b9a01',
        versionAfter: '8b04e7d1c2a3f4e5d6c7b8a9f0e1d2c3b4a5f617',
        upstreamChanged: true,
        decision: 'updated',
        overlaps: [{ skill: 'grill-me', reason: 'both question a design before approval' }],
        conflicts: [],
        lockUpdatedAt: '2026-11-10T09:12:00Z',
        runs: 14,
        lastLoaded: '2026-11-09T17:40:00Z',
      }),
      skill({
        name: 'executing-plans',
        description: 'Works through a written plan inline, with checkpoints for review.',
        kind: 'lock',
        source: 'acme/superskills',
        versionBefore: '9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d',
        versionAfter: '1f2e3d4c5b6a7f8e9d0c1b2a3f4e5d6c7b8a9f0e',
        upstreamChanged: true,
        decision: 'turned_off',
        overlaps: [],
        conflicts: [{ skill: 'subagent-driven-development', reason: 'both run a plan, one inline and one through agents' }],
        lockUpdatedAt: '2026-10-14T10:00:00Z',
      }),
      skill({
        name: 'find-skills',
        description: 'Helps users discover and install agent skills.',
        kind: 'lock',
        source: 'example/skills',
        versionBefore: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0',
        versionAfter: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0',
        overlaps: [],
        conflicts: [],
        lockUpdatedAt: '2026-10-30T08:30:00Z',
      }),
      skill({
        name: 'grill-me',
        description: 'Interview the user relentlessly about a plan or design.',
        role: 'Offered once on every Full design, before approval.',
        kind: 'lock',
        source: 'pat/grill-me',
        versionBefore: 'a4b6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a0b2',
        versionAfter: 'a4b6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a0b2',
        upstreamChanged: false,
        overlaps: [{ skill: 'brainstorming', reason: 'both question a design before approval' }],
        conflicts: [],
        lockUpdatedAt: '2026-09-21T11:40:00Z',
        runs: 3,
        lastLoaded: '2026-11-03T10:15:00Z',
      }),
      skill({
        name: 'karpathy-guidelines',
        description: 'Keeps a change small, direct and checked against its goal.',
        role: 'Loaded at every session start; its "ask if uncertain" is narrowed by the rules.',
        kind: 'plugin',
        source: 'karpathy-skills@example-market',
        overlaps: [],
        conflicts: [],
        runs: 22,
        lastLoaded: '2026-11-10T08:55:00Z',
      }),
      skill({
        name: 'session-summary',
        description: 'Writes a short summary of the session for the next one.',
        role: 'Offered at stopping points as context grows.',
        kind: 'local',
        overlaps: [],
        conflicts: [],
        runs: 4,
        lastLoaded: '2026-11-07T18:30:00Z',
      }),
      skill({
        name: 'simplify',
        description: 'Reviews changed code for reuse, quality and efficiency, then fixes what it finds.',
        role: 'Runs once over the branch before the final review.',
        kind: 'builtin',
        overlaps: [],
        conflicts: [],
        runs: 9,
        lastLoaded: '2026-11-09T16:02:00Z',
      }),
      skill({
        name: 'simplify',
        description: 'A local copy of simplify, kept for its own checklist.',
        role: 'Not used by the workflow.',
        kind: 'local',
        overlaps: [],
        conflicts: [],
        runs: 9,
        lastLoaded: '2026-11-09T16:02:00Z',
      }),
      skill({
        name: 'skills-check',
        description: 'Checks the installed skills against their sources and the workflow.',
        role: 'Offered every 30 days, and searched with before a new kit.',
        kind: 'local',
        overlaps: [],
        conflicts: [],
        runs: 1,
        lastLoaded: '2026-11-10T09:05:00Z',
      }),
      skill({
        name: 'subagent-driven-development',
        description: 'Use when executing implementation plans with independent tasks.',
        role: 'Runs every Full plan; its general-purpose dispatches are redirected to named agents.',
        kind: 'lock',
        source: 'acme/superskills',
        versionBefore: 'c71d0a9e2b4f6a8c0e2b4d6f8a0c2e4b6d8f0a2c',
        versionAfter: 'c71d0a9e2b4f6a8c0e2b4d6f8a0c2e4b6d8f0a2c',
        upstreamChanged: true,
        decision: 'held',
        redirect: 'Waits for the Agents rule to name its new review step.',
        overlaps: [],
        conflicts: [{ skill: 'executing-plans', reason: 'both run a plan, one inline and one through agents' }],
        lockUpdatedAt: '2026-10-14T10:00:00Z',
        runs: 6,
        missing: 1,
        lastLoaded: '2026-11-08T12:05:00Z',
      }),
    ],
  },
};
