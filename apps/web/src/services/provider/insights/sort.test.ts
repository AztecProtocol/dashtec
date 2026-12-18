import type { ProviderListItem } from '@/types';
import { comparePerformance, PERFORMANCE_SORT } from './sort';

const item = (name: string, attestationRate: number | null, slashes = 0): ProviderListItem =>
  ({ name, performance: { attestationRate, proposalRate: attestationRate, slashes } } as unknown as ProviderListItem);

describe('provider performance sort', () => {
  const rows = [item('B', 99.5), item('A', null), item('C', 97), item('D', 99.5), item('E', null)];
  const names = (dir: 1 | -1) => [...rows].sort(comparePerformance(PERFORMANCE_SORT.attestationRate!, dir)).map((r) => r.name);

  it('sorts ascending with providers without data last', () => {
    expect(names(1)).toEqual(['C', 'B', 'D', 'A', 'E']);
  });

  it('sorts descending with providers without data still last', () => {
    expect(names(-1)).toEqual(['B', 'D', 'C', 'A', 'E']);
  });

  it('breaks ties by name', () => {
    expect(names(-1).slice(0, 2)).toEqual(['B', 'D']);
  });

  it('treats a provider without performance as no data, but counts 0 slashes', () => {
    const none = { name: 'Z' } as unknown as ProviderListItem;
    expect(PERFORMANCE_SORT.attestationRate!(none)).toBeNull();
    expect(PERFORMANCE_SORT.slashes!(none)).toBe(0);
  });

  it('has no sort for keys that SQL handles', () => {
    expect(PERFORMANCE_SORT.totalAttesters).toBeUndefined();
  });
});
