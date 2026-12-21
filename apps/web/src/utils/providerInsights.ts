import type { PerformanceWindow, ProviderFlag } from '@/types/api/providerInsights';

export const PERFORMANCE_WINDOWS: PerformanceWindow[] = ['7d', '30d', '90d'];
export const DEFAULT_WINDOW: PerformanceWindow = '30d';

export function parseWindow(value: string | null | undefined): PerformanceWindow {
  return (PERFORMANCE_WINDOWS as string[]).includes(value ?? '')
    ? (value as PerformanceWindow)
    : DEFAULT_WINDOW;
}

export function windowDays(window: PerformanceWindow): number {
  if (window === '7d') return 7;
  if (window === '90d') return 90;
  return 30;
}

export const WINDOW_LABEL: Record<PerformanceWindow, string> = {
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
};

export interface ProviderViewParams {
  window: PerformanceWindow;
}

export function parseViewParams(sp: URLSearchParams): ProviderViewParams {
  return {
    window: parseWindow(sp.get('window')),
  };
}

export function buildViewQuery(current: URLSearchParams, patch: Partial<ProviderViewParams>): string {
  const next = new URLSearchParams(current.toString());
  if (patch.window !== undefined) {
    if (patch.window === DEFAULT_WINDOW) next.delete('window');
    else next.set('window', patch.window);
  }
  const query = next.toString();
  return query ? `?${query}` : '';
}

export type RateTone = 'good' | 'warn' | 'bad' | 'none';

/** good: within 1 point of the network; warn: 1–5 points below; bad: more than 5 below. */
export function rateTone(rate: number | null | undefined, network: number | null | undefined): RateTone {
  if (rate === null || rate === undefined) return 'none';
  if (network === null || network === undefined) return 'good';
  const gap = network - rate;
  if (gap <= 1) return 'good';
  if (gap <= 5) return 'warn';
  return 'bad';
}

export const RATE_TONE_CLASS: Record<RateTone, string> = {
  good: 'text-slate-900 dark:text-slate-100',
  warn: 'text-amber-600 dark:text-amber-400',
  bad: 'text-red-600 dark:text-red-400',
  none: 'text-slate-400 dark:text-slate-500',
};

export const RATE_COLOUR_HINT =
  'Colour compares with the network value for the same window: normal = within 1 point, amber = 1–5 points below, red = more than 5 points below.';

export function formatPct(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined) return '—';
  return `${value.toFixed(digits)}%`;
}

const WEI_PER_ETH = 10n ** 18n;


export const FLAG_LABEL: Record<ProviderFlag, string> = {
  new: 'New',
  'stake-over-10': '>10% stake',
  'closed-to-delegation': 'Not open for delegation',
};

export const FLAG_HINT: Record<ProviderFlag, string> = {
  new: 'Registered inside the selected window. Rates cover fewer days.',
  'stake-over-10': 'Holds more than 10% of the active stake on the network.',
  'closed-to-delegation': 'The provider has no sequencer keys in its StakingRegistry queue, so new delegations are not possible now. The provider can be full or leaving the network.',
};

export const RECENT_EPOCHS_HINT =
  'Last 24 epochs, oldest left. Each bar = share of the duties (attestations and proposals) of all sequencers of this provider that were done in that epoch. Green = 98 % or more done, amber = 90–98 %, red = below 90 %, grey = no duties. Few sequencers = few duties per epoch, so one miss moves a small provider more. Hover a bar for the counts.';

export type EpochTone = 'full' | 'warn' | 'bad' | 'none';
export function epochTone(done: number, total: number): EpochTone {
  if (total === 0) return 'none';
  const share = done / total;
  if (share >= 0.98) return 'full';
  if (share >= 0.9) return 'warn';
  return 'bad';
}

/** ETH amount from wei, fixed digits, no conversion to any currency. */
export function formatEth(wei: string | null | undefined, digits = 4): string {
  if (wei === null || wei === undefined) return '—';
  const value = BigInt(wei);
  const whole = value / WEI_PER_ETH;
  const fraction = ((value % WEI_PER_ETH) * 10n ** BigInt(digits)) / WEI_PER_ETH;
  return `${whole.toString()}.${fraction.toString().padStart(digits, '0')} ETH`;
}
