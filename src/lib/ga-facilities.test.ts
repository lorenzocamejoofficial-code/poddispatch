import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), from: vi.fn(), company: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: mocks.invoke }, from: mocks.from } }));
vi.mock('@/lib/company-scope', () => ({ getActiveCompanyId: mocks.company, NO_COMPANY: '00000000-0000-0000-0000-000000000000' }));
import { loadGaFacilities, refreshGaFacilities } from './ga-facilities';
beforeEach(() => { vi.resetAllMocks(); mocks.company.mockResolvedValue('company-A'); });
describe('company-scoped Georgia directory reads and imports', () => {
  it('fetches every row beyond the API limit with company scope on every page', async () => {
    mocks.invoke.mockResolvedValue({ data: { count: 2950 }, error: null });
    const scopes: unknown[][] = [], ranges: unknown[][] = [];
    mocks.from.mockImplementation(() => {
      const q = { select: vi.fn(() => q), eq: vi.fn((...args) => { scopes.push(args); return q; }), order: vi.fn(() => q),
        range: vi.fn((start: number, end: number) => { ranges.push([start, end]); return Promise.resolve({ data: Array.from({ length: Math.min(500, 2950-start) }, (_, i) => ({ code: `code-${start+i}` })), error: null }); }) };
      return q;
    });
    expect(await loadGaFacilities('company-A')).toHaveLength(2950);
    expect(ranges).toEqual([[0,499],[500,999],[1000,1499],[1500,1999],[2000,2499],[2500,2999]]);
    expect(scopes.filter(s => s[0] === 'company_id')).toEqual(Array.from({ length: 6 }, () => ['company_id', 'company-A']));
  });
  it('never reads or imports for a different or missing active company', async () => {
    await expect(loadGaFacilities('company-B')).rejects.toThrow();
    mocks.company.mockResolvedValue(null);
    await expect(refreshGaFacilities()).rejects.toThrow();
    expect(mocks.invoke).not.toHaveBeenCalled(); expect(mocks.from).not.toHaveBeenCalled();
  });
  it('does not claim import success on an explicit server error', async () => {
    mocks.invoke.mockResolvedValue({ data: { error: 'Forbidden' }, error: null });
    await expect(refreshGaFacilities()).rejects.toThrow();
  });
  it('sends XML only to the company-scoped import path', async () => {
    mocks.invoke.mockResolvedValue({ data: { count: 2950 }, error: null });
    expect(await refreshGaFacilities('<StateDataSet/>')).toBe(2950);
    expect(mocks.invoke).toHaveBeenCalledWith('ga-facilities', { body: { action: 'refresh', company_id: 'company-A', xml: '<StateDataSet/>' } });
  });
});