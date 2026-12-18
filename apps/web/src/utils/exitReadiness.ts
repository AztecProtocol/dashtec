/** Status text for a sequencer whose exit delay has ended but whose withdrawal is not finalized yet. */
export const READY_TO_FINALIZE_LABEL = 'Exiting · ready to finalize';

/** True when the sequencer is Exiting and its exit delay is over. `nowMs` for tests. */
export function isReadyToFinalize(status: string | undefined, exitableAt: number | undefined, nowMs = Date.now()): boolean {
  return status?.toLowerCase() === 'exiting' && exitableAt !== undefined && exitableAt * 1000 <= nowMs;
}

/** Tooltip for the ready-to-finalize status: data only. */
export function readyToFinalizeHint(exitableAt: number): string {
  const date = new Date(exitableAt * 1000).toISOString().slice(0, 10);
  return `The exit delay ended on ${date}. The stake is still held by the rollup until the withdrawal is finalized.`;
}
