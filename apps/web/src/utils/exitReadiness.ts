/** Status text for a sequencer whose withdrawal delays have ended but whose withdrawal is not finalized yet. */
export const READY_TO_FINALIZE_LABEL = 'Exiting · ready to finalize';

/** True when the sequencer is Exiting and its withdrawal can be finalized. `nowMs` for tests. */
export function isReadyToFinalize(status: string | undefined, exitableAt: number | undefined, nowMs = Date.now()): boolean {
  return status?.toLowerCase() === 'exiting' && exitableAt !== undefined && exitableAt * 1000 <= nowMs;
}

/** Tooltip for the ready-to-finalize status: data only. */
export function readyToFinalizeHint(exitableAt: number): string {
  const date = new Date(exitableAt * 1000).toISOString().slice(0, 10);
  return `The withdrawal can be finalized since ${date}. The stake is not paid out until then.`;
}
