import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
const load = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ga-facilities', () => ({ loadGaFacilities: load }));
import { GaDestinationPicker } from './GaDestinationPicker';
beforeEach(() => {
  cleanup(); vi.resetAllMocks();
  global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  Element.prototype.scrollIntoView = vi.fn();
  load.mockResolvedValue([{ code: 'OEMS0104', name: 'AnMed Health Medical Center', address: '800 North Fant Street', state_fips: '45', zip: '29621' }, { code: 'TEST-GA', name: 'Georgia Reference Hospital' }]);
});
describe('Georgia destination selection', () => {
  it('searches out-of-state facilities and sends the selected exact GA code', async () => {
    const onChange = vi.fn();
    render(<GaDestinationPicker companyId="company-A" value="" disabled={false} onChange={onChange} />);
    await waitFor(() => expect(screen.getByRole('combobox', { name: /Georgia destination/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('combobox', { name: /Georgia destination/ }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search Georgia facilities' }), { target: { value: '29621' } });
    fireEvent.click(screen.getByRole('option', { name: /AnMed Health Medical Center/ }));
    expect(onChange).toHaveBeenCalledWith('OEMS0104');
    expect(load).toHaveBeenCalledWith('company-A');
  });
  it('cannot change a read-only PCR destination', async () => {
    const onChange = vi.fn();
    render(<GaDestinationPicker companyId="company-A" value="OEMS0104" disabled onChange={onChange} />);
    await waitFor(() => expect(load).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('combobox', { name: /Georgia destination/ }));
    expect(onChange).not.toHaveBeenCalled();
  });
});