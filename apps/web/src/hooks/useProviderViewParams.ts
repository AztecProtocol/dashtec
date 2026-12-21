'use client';

import { useCallback, useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { PerformanceWindow } from '@/types/api/providerInsights';
import { buildViewQuery, parseViewParams, type ProviderViewParams } from '@/utils/providerInsights';

/** The window lives in the URL, so list ↔ detail keep it. */
export function useProviderViewParams() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const current = useMemo(() => new URLSearchParams(searchParams?.toString() ?? ''), [searchParams]);
  const view = useMemo(() => parseViewParams(current), [current]);

  const update = useCallback(
    (patch: Partial<ProviderViewParams>) => {
      router.replace(`${pathname}${buildViewQuery(current, patch)}`, { scroll: false });
    },
    [router, pathname, current],
  );

  const hrefWithView = useCallback(
    (path: string) => `${path}${buildViewQuery(current, {})}`,
    [current],
  );

  return {
    ...view,
    setWindow: (window: PerformanceWindow) => update({ window }),
    hrefWithView,
  };
}
