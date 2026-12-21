import type { ProviderFlag } from '@/types/api/providerInsights';
import { FLAG_HINT, FLAG_LABEL } from '@/utils/providerInsights';
import { Tooltip } from '@/components/ui/Tooltip';

const FLAG_CLASS: Record<ProviderFlag, string> = {
  new: 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300',
  'stake-over-10': 'bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300',
  'closed-to-delegation': 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
};

export function FlagBadges({ flags, align = 'end' }: {
  flags: ProviderFlag[] | undefined;
  /** 'start' = inline after a name (no wrap); 'end' = right-aligned block */
  align?: 'start' | 'end';
}) {
  if (!flags || flags.length === 0) return <span className="text-slate-300 dark:text-slate-600">—</span>;
  return (
    <div className={`flex gap-1 ${align === 'start' ? 'shrink-0 flex-nowrap' : 'flex-wrap justify-end'}`}>
      {flags.map((f) => (
        <Tooltip key={f} content={FLAG_HINT[f]}>
          <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap ${FLAG_CLASS[f]}`}>{FLAG_LABEL[f]}</span>
        </Tooltip>
      ))}
    </div>
  );
}
