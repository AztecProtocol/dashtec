import { formatPct, rateTone, RATE_TONE_CLASS } from '@/utils/providerInsights';

export function RateCell({ rate, network, sub, align = 'right' }: {
  rate: number | null | undefined;
  network: number | null | undefined;
  sub?: React.ReactNode;
  align?: 'left' | 'right';
}) {
  const tone = rateTone(rate, network);
  return (
    <div className={`leading-tight ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <div className={`text-sm font-semibold tabular-nums ${RATE_TONE_CLASS[tone]}`}>{formatPct(rate)}</div>
      {sub && <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">{sub}</div>}
    </div>
  );
}
