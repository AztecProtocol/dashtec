import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useAttesterTable } from './useAttesterTable';

const attester = (name: string, rate: string, windowRate: number) =>
  ({ name, address: name, attestationRate: rate, blockSuccessRate: rate, windowPerformance: { attestationRate: windowRate, proposalRate: windowRate } }) as never;
const attesters = [attester('A', '80', 99), attester('B', '100', 95)];

function order(options: Partial<Parameters<typeof useAttesterTable>[0]>) {
  const Probe = () => React.createElement('p', null, useAttesterTable({ attesters, ...options }).paginatedAttesters.map((a) => a.name).join(''));
  return renderToStaticMarkup(React.createElement(Probe));
}

describe.each(['attestationRate', 'blockSuccessRate'] as const)('useAttesterTable sorted by %s', (initialSortField) => {
  it('sorts by the rates that the table shows', () => {
    expect(order({ initialSortField })).toBe('<p>BA</p>');
    expect(order({ initialSortField, sortByWindowRates: true })).toBe('<p>AB</p>');
  });
});
