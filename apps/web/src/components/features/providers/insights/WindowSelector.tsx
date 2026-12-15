'use client';

import type { PerformanceWindow } from '@/types/api/providerInsights';
import { PERFORMANCE_WINDOWS } from '@/utils/providerInsights';

export function WindowSelector({ value, onChange }: { value: PerformanceWindow; onChange: (w: PerformanceWindow) => void }) {
  return (
    <div role="group" aria-label="Time window" className="inline-flex items-center gap-1 bg-slate-100/60 dark:bg-slate-800/60 rounded-lg p-1 border border-slate-200 dark:border-slate-700">
      {PERFORMANCE_WINDOWS.map((w) => (
        <button
          key={w}
          type="button"
          aria-pressed={value === w}
          onClick={() => onChange(w)}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
            value === w
              ? 'bg-brand-violet text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-white/60 dark:hover:bg-slate-700/50'
          }`}
        >
          {w.replace('d', ' d')}
        </button>
      ))}
    </div>
  );
}
