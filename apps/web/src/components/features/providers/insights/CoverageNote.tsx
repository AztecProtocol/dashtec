import type { WindowCoverage } from '@/types/api/providerInsights';

export function CoverageNote({ coverage, subject = 'this window' }: { coverage: WindowCoverage | undefined; subject?: string }) {
  if (!coverage) return null;
  if (coverage.complete) {
    return (
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Data for {subject} ({coverage.from} → {coverage.to}): complete.
      </p>
    );
  }
  return (
    <p className="text-xs text-amber-700 dark:text-amber-300">
      Data for {subject} ({coverage.from} → {coverage.to}): partial. No data for{' '}
      {coverage.gaps.map((g) => `${g.from} → ${g.to}`).join(', ')}. Rates use the days with data.
    </p>
  );
}
