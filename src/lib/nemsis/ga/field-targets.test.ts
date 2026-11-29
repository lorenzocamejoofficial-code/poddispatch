import { describe, expect, it } from 'vitest';
import { gaFieldTargetPrefix, gaFirstLinkableElement } from './field-targets';
import { GA_CUSTOM_FIELDS } from './ui-schema';
describe('Georgia finding deep links', () => {
  it('targets the destination picker and GA custom fields, not elements entered elsewhere', () => {
    expect(gaFieldTargetPrefix('eDisposition.02')).toBe('ga-destination');
    const custom = GA_CUSTOM_FIELDS[0].id;
    expect(gaFieldTargetPrefix(custom)).toBe(`ga-${custom}-`);
    expect(gaFieldTargetPrefix('eTimes.03')).toBeNull();
    expect(gaFirstLinkableElement(['eTimes.03', 'eDisposition.02'])).toBe('eDisposition.02');
    expect(gaFirstLinkableElement(['eTimes.03'])).toBeNull();
  });
});
