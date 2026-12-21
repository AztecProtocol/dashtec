'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import { ChevronRightIcon } from '@heroicons/react/24/outline';
import type { ProviderAttester } from '@/types';
import { formatBalance } from '@/utils/formatters';
import { isReadyToFinalize, READY_TO_FINALIZE_LABEL, readyToFinalizeHint } from '@/utils/exitReadiness';
import { AttesterDetail } from '../AttesterDetail';
import { SortableHeader, type SortDirection, type SortField } from '../AttesterTableDense';
import { formatEth, formatPct, rateTone, RATE_TONE_CLASS } from '@/utils/providerInsights';
import type { WindowPerformance } from '@/types/api/providerInsights';
import { CopyButton } from '@/components/ui/CopyButton';
import { Tooltip } from '@/components/ui/Tooltip';
import { useStatusColors } from '@/hooks/useStatusColor';
import { InfoTip } from './InfoTip';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const STATUSES = ['Validating', 'Queue', 'Exiting', 'Zombie', 'None'];

function DutyStrip({ attester }: { attester: ProviderAttester }) {
  const marks = attester.recentDuties ?? [];
  if (marks.length === 0) {
    return (
      <span className="text-[11px] text-slate-400 dark:text-slate-500">
        {attester.isInQueue ? 'In queue: no duties yet' : 'No duties on this rollup'}
      </span>
    );
  }
  return (
    <div className="flex items-end gap-[2px]" aria-label="Recent duties">
      {marks.map((m, i) => (
        <span
          key={i}
          title={
            m.neutral
              ? 'Proposal: valid, but not on L1 (not the proposer’s fault, not counted as missed)'
              : `${m.kind === 'proposal' ? 'Proposal' : 'Attestation'}: ${m.ok ? 'done' : 'missed'}`
          }
          className={`w-[4px] rounded-sm ${m.kind === 'proposal' ? 'h-4' : 'h-2.5'} ${
            m.neutral ? 'bg-green-500/80' : m.ok ? (m.kind === 'proposal' ? 'bg-violet-500' : 'bg-green-500/80') : 'bg-red-500'
          }`}
        />
      ))}
    </div>
  );
}

function toCsv(rows: ProviderAttester[]): string {
  const header = 'sequencer,status,balance_wei,split_contract,attestation_rate,proposal_rate,missed_proposals,l1_gas_wei';
  const lines = rows.map((r) =>
    [r.address, r.status, r.balance ?? '', r.splitContract ?? '', r.windowPerformance?.attestationRate ?? '', r.windowPerformance?.proposalRate ?? '', r.windowPerformance?.missedProposals ?? '', r.l1GasWei ?? ''].join(','),
  );
  return [header, ...lines].join('\n');
}

export function SequencerInsightsTable({
  attesters,
  allAttesters,
  network,
  fileName,
  expandedRow,
  onToggleRow,
  sortField,
  sortDirection,
  onSort,
  stakingTokenDecimals,
  stakingTokenSymbol,
  epochLimit,
}: {
  /** rows of the current page */
  attesters: ProviderAttester[];
  /** every managed sequencer: used by the CSV */
  allAttesters: ProviderAttester[];
  network: WindowPerformance | undefined;
  fileName: string;
  expandedRow: string | null;
  onToggleRow: (address: string) => void;
  sortField?: SortField;
  sortDirection?: SortDirection;
  onSort?: (field: SortField) => void;
  stakingTokenDecimals: number;
  stakingTokenSymbol: string;
  /** epochs shown in the opened row's history chart */
  epochLimit: number;
}) {
  const statusColors = useStatusColors(STATUSES);
  // L1 gas exists for the active rollup only.
  const hasGas = allAttesters.some((a) => a.l1GasWei != null);
  const colSpan = hasGas ? 9 : 8;
  const sortProps = { sortField, sortDirection, onSort };
  const download = () => {
    const blob = new Blob([toCsv(allAttesters)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-center justify-end gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-700">
        <button type="button" onClick={download} className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700">
          Download CSV
        </button>
      </div>
      <div className="overflow-x-auto custom-scrollbar">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-700 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <th className="px-3 py-2 text-left">Sequencer</th>
              <SortableHeader field="status" {...sortProps}>Status</SortableHeader>
              <SortableHeader field="balance" {...sortProps} align="right">Balance</SortableHeader>
              <SortableHeader field="attestationRate" {...sortProps} align="right">Attestation</SortableHeader>
              <SortableHeader field="blockSuccessRate" {...sortProps} align="right">
                <span className="inline-flex items-center gap-1">Proposals <InfoTip text="Checkpoints that landed / proposer slots in the selected window. One sequencer gets few slots, so a single miss moves its rate a lot." /></span>
              </SortableHeader>
              {hasGas && (
                <th className="px-3 py-2 text-right"><span className="inline-flex items-center gap-1">L1 gas <InfoTip text="ETH this sequencer paid for its proposal transactions on L1 in the selected window." /></span></th>
              )}
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Recent duties <InfoTip text="Last 24 duties, oldest left. Short bar = attestation, tall bar = proposal. Red = missed. Green tall bar = valid proposal that did not land on L1 for a reason that is not the proposer's fault (not counted as missed)." /></span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Split contract <InfoTip text="The coinbase split contract registered for this sequencer's delegation." /></span></th>
              <th className="w-8" aria-hidden />
            </tr>
          </thead>
          <tbody>
            {attesters.map((a) => {
              const p = a.windowPerformance;
              const st = statusColors.get(a.status);
              const isExpanded = expandedRow === a.address;
              return (
                <Fragment key={a.address}>
                <tr
                  onClick={() => onToggleRow(a.address)}
                  className={`border-b border-slate-100 dark:border-slate-700/50 cursor-pointer hover:bg-slate-50/60 dark:hover:bg-slate-700/30 ${isExpanded ? 'bg-slate-50/60 dark:bg-slate-700/30' : ''}`}
                >
                  <td className="px-3 py-2 font-mono text-xs" onClick={(e) => e.stopPropagation()}>
                    <span className="inline-flex items-center gap-1">
                      <Link href={`/validators/${a.address}`} className="hover:text-brand-violet">{short(a.address)}</Link>
                      <CopyButton textToCopy={a.address} size="xs" />
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {isReadyToFinalize(a.status, a.exitableAt) ? (
                      <Tooltip content={readyToFinalizeHint(a.exitableAt!)}>
                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded-md whitespace-nowrap cursor-help ${st?.bg ?? ''} ${st?.text ?? ''}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${st?.dot ?? 'bg-slate-400'}`} />
                          {READY_TO_FINALIZE_LABEL}
                        </span>
                      </Tooltip>
                    ) : (
                      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded-md ${st?.bg ?? ''} ${st?.text ?? ''}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${st?.dot ?? 'bg-slate-400'}`} />
                        {a.status}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                    {a.balance ? formatBalance(a.balance, stakingTokenDecimals, stakingTokenSymbol, true) : '—'}
                  </td>
                  <td className={`px-3 py-2 text-right tabular-nums ${RATE_TONE_CLASS[rateTone(p?.attestationRate, network?.attestationRate)]}`}>{formatPct(p?.attestationRate)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {p && p.proposerDuties > 0 ? (
                      <>
                        <span className="text-slate-900 dark:text-slate-100">{p.checkpointsMined} / {p.proposerDuties}</span>
                        {p.missedProposals > 0 && <span className="ml-1 text-[11px] text-red-600 dark:text-red-400">{p.missedProposals} missed</span>}
                      </>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  {hasGas && <td className="px-3 py-2 text-right tabular-nums text-xs whitespace-nowrap">{formatEth(a.l1GasWei, 5)}</td>}
                  <td className="px-3 py-2"><DutyStrip attester={a} /></td>
                  <td className="px-3 py-2 font-mono text-xs" onClick={(e) => e.stopPropagation()}>
                    {a.splitContract ? (
                      <span className="inline-flex items-center gap-1">{short(a.splitContract)}<CopyButton textToCopy={a.splitContract} size="xs" /></span>
                    ) : '—'}
                  </td>
                  <td className="pl-1 pr-3 py-2 text-slate-400">
                    <ChevronRightIcon className={`h-4 w-4 transition-transform duration-200 ${isExpanded ? 'rotate-90' : ''}`} />
                  </td>
                </tr>
                {isExpanded && (
                  <tr>
                    <td colSpan={colSpan} className="p-0">
                      <div className="bg-slate-50 dark:bg-slate-900/50 border-t border-slate-200 dark:border-slate-700">
                        <AttesterDetail
                          attester={a}
                          stakingTokenDecimals={stakingTokenDecimals}
                          stakingTokenSymbol={stakingTokenSymbol}
                          epochLimit={epochLimit}
                        />
                      </div>
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
