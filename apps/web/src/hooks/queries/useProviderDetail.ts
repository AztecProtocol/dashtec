import { useQuery, type Query } from '@tanstack/react-query';
import { ProviderDetail, ProviderDetailApiResponse } from '@/types';
import type { PerformanceWindow } from '@/types/api/providerInsights';

interface ProviderDetailOptions {
  window?: PerformanceWindow;
}

async function fetchProviderDetail(
  identifier: string,
  epochLimit?: number,
  rollupParam?: string,
  opts?: ProviderDetailOptions,
): Promise<ProviderDetail> {
  const url = new URL(`/api/providers/${encodeURIComponent(identifier)}`, window.location.origin);
  if (epochLimit) url.searchParams.set('epochLimit', epochLimit.toString());
  if (rollupParam) url.searchParams.set('rollup', rollupParam);
  if (opts?.window) url.searchParams.set('window', opts.window);
  const response = await fetch(url.toString());
  if (!response.ok) {
    throw new Error('Failed to fetch provider detail');
  }
  const data: ProviderDetailApiResponse = await response.json();
  return data.data;
}

/** Keeps the page on screen while another window loads; not for another provider or rollup. */
export function keepProviderDetail(identifier: string, rollupParam?: string) {
  return (previous: ProviderDetail | undefined, query: Pick<Query, 'queryKey'> | undefined) =>
    query?.queryKey[1] === identifier && query.queryKey[3] === rollupParam ? previous : undefined;
}

/**
 * Hook to fetch provider detail by identifier, scoped to a rollup version
 */
export function useProviderDetail(
  identifier: string,
  epochLimit?: number,
  rollupParam?: string,
  opts?: ProviderDetailOptions,
) {
  return useQuery({
    queryKey: ['provider-detail', identifier, epochLimit, rollupParam, opts?.window],
    queryFn: () => fetchProviderDetail(identifier, epochLimit, rollupParam, opts),
    staleTime: 1000 * 60 * 5,
    placeholderData: keepProviderDetail(identifier, rollupParam),
  });
}
