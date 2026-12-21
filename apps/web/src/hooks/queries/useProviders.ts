import { useQuery, type Query } from '@tanstack/react-query';
import { ProvidersApiResponse } from '@/types';

/**
 * Fetch providers from API with pagination and filtering
 */
async function fetchProviders(params: {
  page: number;
  limit: number;
  search?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  rollup?: string;
  window?: string;
}): Promise<ProvidersApiResponse> {
  const searchParams = new URLSearchParams({
    page: params.page.toString(),
    limit: params.limit.toString(),
  });

  if (params.search) searchParams.append('search', params.search);
  if (params.sortBy) searchParams.append('sortBy', params.sortBy);
  if (params.sortOrder) searchParams.append('sortOrder', params.sortOrder);
  if (params.rollup) searchParams.append('rollup', params.rollup);
  if (params.window) searchParams.append('window', params.window);

  const response = await fetch(`/api/providers?${searchParams.toString()}`);
  if (!response.ok) {
    throw new Error('Failed to fetch providers');
  }
  return response.json();
}

/** Keeps the list on screen while another page, sort, search or window loads; not for another rollup. */
export function keepProviderList(rollup?: string) {
  return (previous: ProvidersApiResponse | undefined, query: Pick<Query, 'queryKey'> | undefined) =>
    query && (query.queryKey[1] as { rollup?: string }).rollup === rollup ? previous : undefined;
}

/**
 * Hook to fetch providers with server-side pagination, filtering, and rollup scoping
 */
export function useProviders(params: {
  page: number;
  limit: number;
  search?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  rollup?: string;
  window?: string;
}) {
  return useQuery({
    queryKey: ['providers', params],
    queryFn: () => fetchProviders(params),
    staleTime: 1000 * 60 * 5,
    placeholderData: keepProviderList(params.rollup),
  });
}
