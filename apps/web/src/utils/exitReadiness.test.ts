import { isReadyToFinalize, readyToFinalizeHint } from './exitReadiness';

describe('exit readiness', () => {
  const now = Date.UTC(2026, 11, 15) ; // 2026-12-15
  const past = Date.UTC(2026, 8, 6) / 1000; // 2026-09-06
  const future = Date.UTC(2026, 11, 20) / 1000;

  it('is ready only when Exiting and the exit delay is over', () => {
    expect(isReadyToFinalize('Exiting', past, now)).toBe(true);
    expect(isReadyToFinalize('Exiting', future, now)).toBe(false);
    expect(isReadyToFinalize('Exiting', undefined, now)).toBe(false);
    expect(isReadyToFinalize('Validating', past, now)).toBe(false);
    expect(isReadyToFinalize('Zombie', past, now)).toBe(false);
  });

  it('names the date in the tooltip', () => {
    expect(readyToFinalizeHint(past)).toContain('2026-09-06');
  });
});
