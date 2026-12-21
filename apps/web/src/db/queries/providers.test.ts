jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));
jest.mock('@/lib/contracts', () => ({ getContracts: () => ({}) }));

import { createNetworkActiveQuery, createProvidersWithAttestersQuery } from './providers';

const sqlOf = (q: { strings: readonly string[] }) => q.strings.join('?').replace(/\s+/g, ' ');

describe('createProvidersWithAttestersQuery', () => {
  it.each(['takeRate', 'totalAttesters', 'activeStaked'])('has a unique last sort key for %s, so pages do not overlap', (sortBy) => {
    expect(createProvidersWithAttestersQuery({ sortBy, limit: 20, offset: 20 }).sql.replace(/\s+/g, ' ')).toMatch(/ORDER BY .+ DESC, p\."providerIdentifier" LIMIT/);
  });
});

describe('createNetworkActiveQuery', () => {
  it('counts every sequencer, with or without a provider', () => {
    expect(sqlOf(createNetworkActiveQuery({ isActiveRollup: true }))).not.toContain('Provider');
    const old = createNetworkActiveQuery({ isActiveRollup: false, rollupAddresses: ['0x00000000000000000000000000000000000000a1'] });
    expect(sqlOf(old)).not.toContain('Provider');
    expect(sqlOf(old)).toContain('"ValidatorRollup"');
  });
});
