import type { EpochDuties } from '@/types/api/providerInsights';
import { epochTone, type EpochTone } from '@/utils/providerInsights';
import { Tooltip } from '@/components/ui/Tooltip';

const TONE_CLASS: Record<EpochTone, string> = {
  full: 'bg-emerald-500',
  warn: 'bg-amber-400',
  bad: 'bg-red-500',
  none: 'bg-slate-200 dark:bg-slate-700',
};

const fmt = (n: number) => n.toLocaleString('en-US');

/** One bar per recent epoch: share of the provider's duties done. */
export function RecentEpochsStrip({ epochs }: { epochs: EpochDuties[] | undefined }) {
  if (!epochs || epochs.length === 0) return <span className="text-slate-300 dark:text-slate-600">—</span>;
  const done = epochs.reduce((t, e) => t + e.done, 0);
  const total = epochs.reduce((t, e) => t + e.total, 0);
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-end gap-[2px] h-4" aria-label="Recent duties per epoch">
        {epochs.map((e) => {
          const tone = epochTone(e.done, e.total);
          const label =
            e.total === 0
              ? `Epoch ${fmt(e.epoch)}: no duties`
              : `Epoch ${fmt(e.epoch)}: ${fmt(e.done)} of ${fmt(e.total)} duties done (${((e.done / e.total) * 100).toFixed(1)}%)`;
          return (
            <Tooltip key={e.epoch} content={label}>
              <span className={`block w-[4px] h-4 rounded-sm ${TONE_CLASS[tone]}`} />
            </Tooltip>
          );
        })}
      </div>
      <div className="text-[11px] text-slate-400 dark:text-slate-500 leading-tight tabular-nums">
        {total > 0 ? `${fmt(done)} / ${fmt(total)} done` : 'no duties'}
      </div>
    </div>
  );
}
