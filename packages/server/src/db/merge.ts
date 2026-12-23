function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type Whole = { [key: string]: true | Whole };

// The reporter's per-version maps, a unit's and its advisor's: each replaces the stored one whole when non-null, so a
// key a new version lacks no longer counts (its rows moved to another unit), sparse or fixed-key (notes, tokens) alike.
// A run's summary reference replaces whole too, so a new page's reference keeps no field of the old one.
const COUNT_MAPS: Whole = {
  summary: true,
  refusals: true,
  models: true,
  efforts: true,
  notes: true,
  context: true,
  tool_results: true,
  sweeps: true,
  advisor: { tokens: true, by_role: true, failed: true },
};

/**
 * The known facts after a new export: a null or missing value in `next` keeps the value in `prev`, since the
 * reporter's null means it couldn't read the fact, not that the fact changed. Objects merge key by key, but the
 * count maps in `COUNT_MAPS` and any other non-null value in `next`, arrays included, replace. A version whose
 * `tool_results` isn't null read the transcript, so its `context`, `goal`, `spec`, `fable_pct`, `all_pct`, `accounts`
 * and `pct_by_account` replace the stored ones, null included; a version that didn't read it keeps the stored
 * `accounts` and `pct_by_account` whatever it sends (the reporter sends `[]` parts for a unit it couldn't read).
 */
export function mergeKnown(prev: unknown, next: unknown): unknown {
  const merged = merge(prev, next, COUNT_MAPS);
  if (!isObject(merged) || !isObject(next)) return merged;
  if (next.tool_results == null) {
    return isObject(prev) ? { ...merged, accounts: prev.accounts, pct_by_account: prev.pct_by_account } : merged;
  }
  return {
    ...merged,
    context: next.context ?? null,
    goal: next.goal,
    spec: next.spec,
    fable_pct: next.fable_pct,
    all_pct: next.all_pct,
    accounts: next.accounts,
    pct_by_account: next.pct_by_account,
  };
}

function merge(prev: unknown, next: unknown, whole: Whole | true): unknown {
  if (next === null || next === undefined) return prev ?? next;
  if (whole === true || !isObject(prev) || !isObject(next)) return next;
  const out: Record<string, unknown> = { ...prev };
  for (const [key, value] of Object.entries(next)) out[key] = merge(prev[key], value, whole[key] ?? {});
  return out;
}
