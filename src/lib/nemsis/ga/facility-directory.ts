import { parseGaStateDataset, type GaFacility } from './state-dataset';
import type { GaPcrSnapshot } from './pcr';

/** Reject unsafe or incomplete files before any directory write. No XML is retained. */
export function loadGaFacilityDirectory(xml: string): GaFacility[] {
  if (xml.length > 8_000_000 || /<!DOCTYPE|<!ENTITY/i.test(xml) ||
      !/<StateDataSet(?:\s|>)/.test(xml) || !/<sState\.01>\s*13\s*<\/sState\.01>/.test(xml) ||
      !xml.trim().endsWith('</StateDataSet>')) throw Error('A Georgia StateDataSet XML file is required.');
  const facilities = parseGaStateDataset(xml).facilities;
  const groups = [...xml.matchAll(/<sFacility\.FacilityGroup(?:\s|>)/g)].length;
  if (!facilities.length || facilities.length > 20_000 || groups !== facilities.length ||
      new Set(facilities.map(f => f.code)).size !== facilities.length)
    throw Error('Facility list is empty, incomplete, or contains duplicate codes.');
  return facilities;
}

/** Keep the original coordinate string even when it cannot be interpreted. */
export function facilityCoordinates(geocode?: string): { latitude: number | null; longitude: number | null } {
  if (!geocode || !/^\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*$/.test(geocode))
    return { latitude: null, longitude: null };
  const [latitude, longitude] = geocode.split(',').map(Number);
  return Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
    ? { latitude, longitude } : { latitude: null, longitude: null };
}

export function facilityDirectoryRows(facilities: GaFacility[]) {
  return facilities.map(f => ({ code: f.code, name: f.name, facility_type: f.type ?? null,
    address: f.address ?? null, state_fips: f.stateFips ?? null, zip: f.zip ?? null,
    county_fips: f.county ?? null, country: f.country ?? null, geocode: f.geocode ?? null,
    ...facilityCoordinates(f.geocode), phone: f.phone ?? null, cms_provider_number: f.cmsNumber ?? null }));
}

/** Only the Georgia snapshot changes; scheduling destination text and 3.5.1 stay untouched. */
export function bindGaDestination(snapshot: GaPcrSnapshot, code: string): GaPcrSnapshot {
  const national = { ...snapshot.national };
  if (code) national['eDisposition.02'] = code;
  else delete national['eDisposition.02'];
  return { ...snapshot, national };
}

export function gaDestinationFindings(code: unknown, present: boolean, available: boolean) {
  if (typeof code !== 'string' || !code.trim()) return [];
  if (available && present) return [];
  return [{ level: 'ERROR' as const, source: 'Georgia facility directory',
    message: available ? 'FATAL: eDisposition.02: Destination Code is not in the current Georgia facility directory.'
      : 'FATAL: eDisposition.02: Georgia facility lookup could not complete; finalization remains blocked.',
    location: 'eDisposition.02', elements: ['eDisposition.02'], rule_id: 'GA.DIRECTORY.eDisposition.02' }];
}