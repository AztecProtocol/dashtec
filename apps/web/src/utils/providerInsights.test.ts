import {
  parseWindow,
  windowDays,
  parseViewParams,
  buildViewQuery,
  rateTone,
  formatPct,
  epochTone,
} from './providerInsights';

describe('providerInsights helpers', () => {
  it('parses the window with a 30d default', () => {
    expect(parseWindow('7d')).toBe('7d');
    expect(parseWindow('90d')).toBe('90d');
    expect(parseWindow(null)).toBe('30d');
    expect(parseWindow('365d')).toBe('30d');
    expect(windowDays('7d')).toBe(7);
    expect(windowDays('30d')).toBe(30);
    expect(windowDays('90d')).toBe(90);
  });

  it('reads view params from the URL', () => {
    const p = parseViewParams(new URLSearchParams('window=90d'));
    expect(p).toEqual({ window: '90d' });
  });

  it('builds a query that keeps unrelated params and drops defaults', () => {
    const cur = new URLSearchParams('rollup=0xabc&window=7d');
    expect(buildViewQuery(cur, { window: '30d' })).toBe('?rollup=0xabc');
    expect(buildViewQuery(cur, { window: '90d' })).toBe('?rollup=0xabc&window=90d');
    expect(buildViewQuery(new URLSearchParams(''), {})).toBe('');
  });

  it('tones a rate against the network value', () => {
    expect(rateTone(null, 99)).toBe('none');
    expect(rateTone(98.6, 99)).toBe('good');
    expect(rateTone(96, 99)).toBe('warn');
    expect(rateTone(90, 99)).toBe('bad');
    expect(rateTone(97, null)).toBe('good');
  });

  it('formats percent', () => {
    expect(formatPct(98.456)).toBe('98.46%');
    expect(formatPct(null)).toBe('—');
  });

  it('colours an epoch by the share of duties done, not by any single miss', () => {
    expect(epochTone(0, 0)).toBe('none');
    expect(epochTone(179, 180)).toBe('full');
    expect(epochTone(3, 3)).toBe('full');
    expect(epochTone(95, 100)).toBe('warn');
    expect(epochTone(2, 3)).toBe('bad');
  });
});
