import { GA_CUSTOM_FIELDS, GA_NATIONAL_FIELDS } from './ui-schema';

/** DOM id prefixes rendered by GaPcrFields; elements captured elsewhere on the PCR return null. */
export function gaFieldTargetPrefix(element: string): string | null {
  if (element === 'eDisposition.02') return 'ga-destination';
  if (element === 'eCrew.01') return 'ga-license-';
  if (element === 'eVitals.25') return 'ga-temp-';
  if (element === 'eVitals.02') return 'ga-prior-';
  if (GA_NATIONAL_FIELDS.some(f => f.tag === element)) return `ga-national-${element}`;
  if (GA_CUSTOM_FIELDS.some(f => f.id === element)) return `ga-${element}-`;
  return null;
}
/** First element of a finding that the Georgia section can scroll to. */
export function gaFirstLinkableElement(elements: string[]): string | null {
  return elements.find(e => gaFieldTargetPrefix(e) !== null) ?? null;
}
