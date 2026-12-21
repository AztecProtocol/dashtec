import type { ProviderLifecycle, PerformanceWindow } from '@/types/api/providerInsights';
import { WINDOW_LABEL } from '@/utils/providerInsights';
import { InfoTip } from './InfoTip';

export function LifecycleStrip({ life, window }: { life: ProviderLifecycle; window: PerformanceWindow }) {
  const items = [
    { label: 'Active', value: life.active, cls: 'bg-green-500' },
    { label: 'Queued', value: life.queued, cls: 'bg-orange-500' },
    { label: 'Exiting', value: life.exiting, cls: 'bg-amber-400' },
    { label: 'Zombie', value: life.zombie, cls: 'bg-red-500' },
    { label: 'Exited', value: life.exited, cls: 'bg-slate-400' },
  ];
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
      <div className="flex items-center gap-1 text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
        Sequencer lifecycle
        <InfoTip text="Current status of every sequencer registered to this provider. Zombie = ejected from the set but still holding stake." />
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {items.map((i) => (
          <div key={i.label} className="flex items-center gap-2 text-sm">
            <span className={`h-2.5 w-2.5 rounded-full ${i.cls}`} />
            <span className="text-slate-500 dark:text-slate-400">{i.label}</span>
            <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{i.value}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
        Last {WINDOW_LABEL[window]}: <span className="font-semibold text-slate-700 dark:text-slate-200">+{life.joinedInWindow}</span> joined ·{' '}
        <span className="font-semibold text-slate-700 dark:text-slate-200">−{life.leftInWindow}</span> started to exit or were ejected
      </p>
    </div>
  );
}
