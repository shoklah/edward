import { useState } from 'react';
import type { CheckedSkill, FindingsQuery, SkillPair, SkillsCheckView, SkillsResponse } from '@cwd/shared';
import { useLiveQuery } from '../api.ts';
import { DataList, type ListColumn, type ListFact } from '../components/DataList.tsx';
import { Num, Text, Unknown } from '../components/Num.tsx';
import { Details, Line, PageTitle, Pairs, Section, State } from '../components/Panel.tsx';
import { Time } from '../layout/StatusBanner.tsx';
import { countName, formatWhole, shortSha, skillKindLabel, upstreamLabel } from '../lib/format.ts';
import { ListFilters, listPath } from '../runs/RunsPage.tsx';

/** A list of pairs' length, null when the list isn't known. */
const count = (list: SkillPair[] | null) => list?.length ?? null;

const COLUMNS: ListColumn<CheckedSkill>[] = [
  {
    id: 'skill',
    header: 'Skill',
    value: (s) => s.name,
    cell: (s) => <Text value={s.name} unknown="no name" />,
    text: (s) => s.name,
    textClass: () => 'whitespace-normal',
    names: true,
  },
  { id: 'role', header: 'Role', value: (s) => s.role, cell: (s) => <Text value={s.role} />, wide: true, fold: true },
  {
    id: 'upstream',
    header: 'Upstream',
    value: (s) => upstreamLabel(s.kind, s.upstreamChanged),
    cell: (s) => <Text value={upstreamLabel(s.kind, s.upstreamChanged)} />,
    fold: true,
  },
  {
    id: 'decision',
    header: 'Decision',
    value: (s) => s.decision && countName(s.decision),
    cell: (s) => <Text value={s.decision && countName(s.decision)} unknown="no decision" />,
    fold: true,
  },
  {
    id: 'overlaps',
    header: 'Overlaps',
    value: (s) => count(s.overlaps),
    cell: (s) => <Num value={count(s.overlaps)} />,
    num: true,
    fold: true,
  },
  {
    id: 'conflicts',
    header: 'Conflicts',
    value: (s) => count(s.conflicts),
    cell: (s) => <Num value={count(s.conflicts)} />,
    num: true,
    fold: true,
  },
  { id: 'runs', header: 'Runs and sessions', value: (s) => s.runs, cell: (s) => <Num value={s.runs} />, num: true },
];

/** Overlaps or conflicts, one line per pair ("<skill>: <reason>"), null when there are none or they aren't known. */
function pairLines(list: SkillPair[] | null) {
  if (!list?.length) return null;
  return list.map((p, i) => (
    <div key={i}>
      <Text value={p.skill} />: <Text value={p.reason} />
    </div>
  ));
}

/** A version, shortened, only for a lock file skill (the dash when not known); null for any other kind. */
const version = (s: CheckedSkill, sha: string | null) => (s.kind === 'lock' ? <Text value={shortSha(sha)} /> : null);

const FACTS: ListFact<CheckedSkill>[] = [
  ['Summary', (s) => s.description],
  ['Kind', (s) => skillKindLabel(s.kind)],
  ['Source', (s) => s.source],
  ['Redirect', (s) => s.redirect],
  ['Version before', (s) => version(s, s.versionBefore)],
  ['Version after', (s) => version(s, s.versionAfter)],
  ['Lock updated', (s) => s.lockUpdatedAt && <Time iso={s.lockUpdatedAt} />],
  ['Overlaps', (s) => pairLines(s.overlaps)],
  ['Conflicts', (s) => pairLines(s.conflicts)],
  ['Required but missing', (s) => <Num value={s.missing} />],
  ['Last loaded', (s) => (s.lastLoaded === null ? <Unknown label="not loaded" /> : <Time iso={s.lastLoaded} />)],
];

/** How many skills before `index` in `skills` share `skill`'s name, so a repeated name's rows keep their keys when a
 * skill of another name joins the list. */
const sameName = (skills: CheckedSkill[], skill: CheckedSkill, index: number) =>
  skills.slice(0, index).filter((s) => s.name === skill.name).length;

/** The Skills page: the last skills check's skills, each with what the check found and the period's usage. */
export function SkillsPage() {
  const [query, setQuery] = useState<FindingsQuery>({ weeks: 4 });
  const skills = useLiveQuery<SkillsResponse>(listPath('/api/skills', query));
  const check = skills.data?.check;
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Skills</PageTitle>
      {/* The Period select stays while loading and after an error, so a failed period can be undone; only an export
          without the check (`check` null) leaves it out. */}
      <Section
        title="Last check"
        aside={
          check !== null && (
            <ListFilters
              query={query}
              projects={undefined}
              paths={false}
              projectFilter={false}
              onChange={(change) => setQuery({ ...query, ...change })}
            />
          )
        }
      >
        {skills.isPending && <State>Loading the skills…</State>}
        {skills.isError && (
          <State error>Couldn't load the skills. Check that the dashboard server is running, then refresh.</State>
        )}
        {check && <LastCheck check={check} />}
        {check === null && (
          <Line>No skills check facts: the export is from before the reporter exported the skills check.</Line>
        )}
      </Section>
      {check && (
        <Details summary="How usage is counted">
          <p className="max-w-prose">
            The period chooses the runs and sessions counted in Runs and sessions, Required but missing and Last loaded.
            Every other fact is the last check's.
          </p>
        </Details>
      )}
    </div>
  );
}

/** The last check's facts, then its skills. */
function LastCheck({ check }: { check: SkillsCheckView }) {
  const { skills } = check;
  return (
    <>
      <Pairs
        inline="over"
        backdrop
        pairs={[
          ['Ran', check.last === null ? 'No check yet' : <Time iso={check.last} />],
          ['Due', check.due === null ? <Unknown backdrop /> : check.due ? 'Yes' : 'No'],
          ['Skills', skills === null ? <Unknown backdrop /> : formatWhole(skills.length)],
        ]}
      />
      {skills === null ? (
        <Line>The last check's skills couldn't be read.</Line>
      ) : (
        <DataList
          rows={skills}
          rowKey={(s, i) => JSON.stringify([s.name, sameName(skills, s, i)])}
          name={(s) => s.name ?? 'no name'}
          columns={COLUMNS}
          facts={FACTS}
          label="Last check table"
          empty={
            check.last === null ? 'The skills show here after the first skills check.' : 'The last check listed no skills.'
          }
        />
      )}
    </>
  );
}
