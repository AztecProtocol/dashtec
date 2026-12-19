import { useState, useEffect } from 'react';
import { ProviderListItem } from '@/types';
import { useProviders } from './queries/useProviders';
import { useDebounce } from './useDebounce';
import type { PerformanceWindow } from '@/types/api/providerInsights';

/**
 * Sort keys: list fields plus the provider-view metrics.
 */
export type ProviderSortKey =
  | keyof ProviderListItem
  | 'attestationRate'
  | 'proposalRate'
  | 'slashes';

type SortConfig = {
  key: ProviderSortKey | null;
  direction: 'ascending' | 'descending';
};

/**
 * Map frontend sort keys to backend sort keys
 */
function mapSortKeyToBackend(key: ProviderSortKey | null): string {
  if (!key) return 'timestamp';
  const mapping: Record<string, string> = {
    identifier: 'identifier',
    totalAttesters: 'totalAttesters',
    activeAttesters: 'activeAttesters',
    activeStaked: 'activeStaked',
    takeRate: 'takeRate',
    attestationRate: 'attestationRate',
    proposalRate: 'proposalRate',
    slashes: 'slashes',
  };
  return mapping[key] || 'timestamp';
}

/**
 * Custom hook for managing provider table state with server-side pagination
 */
export function useProviderTable(
  rollupParam?: string,
  view?: { window: PerformanceWindow },
) {
  // Search state
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearchTerm = useDebounce(searchTerm, 300);

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  // Sort state
  const [sortConfig, setSortConfig] = useState<SortConfig>({
    key: 'totalAttesters',
    direction: 'descending',
  });

  // Reset page when search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchTerm]);

  // Fetch data with server-side pagination
  const { data: response, isLoading, isPlaceholderData, error } = useProviders({
    page: currentPage,
    limit: itemsPerPage,
    search: debouncedSearchTerm || undefined,
    sortBy: mapSortKeyToBackend(sortConfig.key),
    sortOrder: sortConfig.direction === 'ascending' ? 'asc' : 'desc',
    rollup: rollupParam,
    window: view?.window,
  });

  const providers = response?.data || [];
  const pagination = response?.pagination;
  const aggregates = response?.aggregates;
  const network = response?.network;

  // Handle sort
  const handleSort = (key: ProviderSortKey) => {
    setSortConfig((current) => {
      if (current.key === key) {
        return {
          key,
          direction: current.direction === 'ascending' ? 'descending' : 'ascending',
        };
      }
      return { key, direction: 'ascending' };
    });
    setCurrentPage(1);
  };

  // Handle pagination
  const handlePageChange = (page: number) => {
    setCurrentPage(page);
  };

  const handleItemsPerPageChange = (items: number) => {
    setItemsPerPage(items);
    setCurrentPage(1);
  };

  return {
    // Data
    providers,
    allProviders: providers,
    isLoading,
    /** the rows are those of the previous request while the next one runs */
    isPlaceholderData,
    error,
    aggregates,
    network,

    // Search
    searchTerm,
    setSearchTerm,

    // Pagination
    currentPage,
    totalPages: pagination?.totalPages || 1,
    itemsPerPage,
    handlePageChange,
    handleItemsPerPageChange,
    totalItems: pagination?.totalCount || 0,

    // Sorting
    sortConfig,
    handleSort,
  };
}
