import { keepProviderDetail } from './useProviderDetail';
import { keepProviderList } from './useProviders';

const query = (queryKey: unknown[]) => ({ queryKey }) as never;

describe('data kept while the next request runs', () => {
  it('keeps a provider page for another window, not for another provider or rollup', () => {
    const data = { identifier: '7' } as never;
    const previous = query(['provider-detail', '7', 30, 'v6', '30d']);
    expect(keepProviderDetail('7', 'v6')(data, previous)).toBe(data);
    expect(keepProviderDetail('8', 'v6')(data, previous)).toBeUndefined();
    expect(keepProviderDetail('7', 'v5')(data, previous)).toBeUndefined();
    expect(keepProviderDetail('7', 'v6')(undefined, undefined)).toBeUndefined();
  });

  it('keeps the list for another page, sort or window, not for another rollup', () => {
    const data = { data: [] } as never;
    const previous = query(['providers', { page: 1, limit: 10, rollup: 'v6', window: '30d' }]);
    expect(keepProviderList('v6')(data, previous)).toBe(data);
    expect(keepProviderList(undefined)(data, previous)).toBeUndefined();
  });
});
