import type { ProviderListItem } from '@/types';

/** Sort keys that need the window performance of every provider (sorted in code, not SQL). */
export const PERFORMANCE_SORT: Partial<Record<string, (p: ProviderListItem) => number | null>> = {
  attestationRate: (p) => p.performance?.attestationRate ?? null,
  proposalRate: (p) => p.performance?.proposalRate ?? null,
  slashes: (p) => p.performance?.slashes ?? 0,
};

/** Providers without data in the window go last in both directions; ties by name. */
export function comparePerformance(get: (p: ProviderListItem) => number | null, dir: 1 | -1) {
  return (a: ProviderListItem, b: ProviderListItem) => {
    const va = get(a);
    const vb = get(b);
    if (va === null && vb === null) return a.name.localeCompare(b.name);
    if (va === null) return 1;
    if (vb === null) return -1;
    return (va - vb) * dir || a.name.localeCompare(b.name);
  };
}
