/**
 * Georgia GEMSIS compliance Test Cases 6A (Interfacility) and 6B (Medical Transport),
 * transcribed from the official PDFs in NES/georgia Resources (Updated 8/1/2023).
 * Synthetic state test data — no real patient. Coded values are written as the document's
 * display TEXT and resolved to codes only by exact match against the 3.5.0 Defined Lists
 * (see resolve.ts); a code appears directly only where the document prints it.
 * Anything the documents do not state is left out and listed in UNSPECIFIED / NOTES.
 */
export type Txt = { text: string } | { code: string; source: 'document' | 'state-dataset' | 'near-match' } | { nv: string } | { pn: string };
export interface GaTestCase {
  id: '6A' | '6B'; title: string; pdf: string;
  fields: Record<string, Txt | string | (Txt | string)[]>;
  vitals: Record<string, Txt | string>[];
  crew: { license: string; level: Txt; roles: Txt[] }[];
  custom: { elementId: string; values?: string[]; pn?: string }[];
  /** Values the document does not give, or gives only in a form the XML cannot use. */
  notes: string[];
}
const t = (text: string): Txt => ({ text });
const doc = (code: string): Txt => ({ code, source: 'document' });
const sds = (code: string): Txt => ({ code, source: 'state-dataset' });
/** Document wording differs slightly from the 3.5.0 list; closest code used and flagged in notes. */
const near = (code: string): Txt => ({ code, source: 'near-match' });

// Shared crew block printed identically in both cases (eCrew.01–.03, eOther.08).
const paramedic = { license: 'P012345', level: t('Paramedic'), roles: [t('Primary Patient Caregiver-At Scene'), t('Primary Patient Caregiver-Transport')] };

export const GA_TEST_CASE_6A: GaTestCase = {
  id: '6A', title: 'Case 6-A - Interfacility Test', pdf: 'GA Test Case 6A - Interfacility.pdf',
  fields: {
    'eRecord.01': 'fd291f48784e422cad06f027a7e8d5df',
    'ePatient.02': 'Tester', 'ePatient.03': 'Testy', 'ePatient.15': '76', 'ePatient.16': t('Years'), 'ePatient.17': '1947-01-01',
    'ePatient.09': '30349', 'ePatient.25': t('Male'), 'ePatient.13': near('9906003'), 'ePatient.14': [t('Native Hawaiian or Other Pacific Islander')],
    'eExam.01': '99.8',
    'eResponse.03': 'Interfacility Test', 'eResponse.04': 'Test Case 6-A',
    'eDispatch.01': near('2301071'), 'eResponse.05': near('2205005'), 'eDispatch.05': t('Emergent'), 'ePatient.08': sds('13'),
    'eTimes.03': '2023-04-04T12:01:00', 'eTimes.04': '2023-04-04T12:01:00', 'eTimes.05': '2023-04-04T12:08:00', 'eTimes.06': '2023-04-04T12:15:00',
    'eTimes.07': '2023-04-04T12:20:00', 'eTimes.09': '2023-04-04T12:45:00', 'eTimes.11': '2023-04-04T16:45:00', 'eTimes.12': '2023-04-04T17:20:00', 'eTimes.13': '2023-04-04T22:50:00',
    'eResponse.07': doc('2207015'), 'eResponse.10': [t('Staff Delay')],
    'eResponse.13': '01234', 'eResponse.14': 'Test1', 'eResponse.20': '2.5', 'eResponse.21': '497', 'eResponse.22': '497', 'eResponse.23': t('Non-Emergent'),
    'eSituation.19': 'Transferring the patient to an a higher level of care.', 'eSituation.20': t('Medical Specialty Care (Other, Not Listed)'),
    'eScene.01': t('Yes'), 'eScene.06': t('Single'), 'eScene.07': t('No'),
    'eScene.10': 'Test Hospital', 'eScene.13': 'Test Hospital', 'eScene.15': '1234 Phoenix Blvd', 'eScene.17': sds('351615'), 'eScene.18': sds('13'), 'eScene.19': '30349', 'eScene.21': sds('13121'),
    'eDisposition.27': t('Patient Contact Made'), 'eDisposition.28': t('Patient Evaluated and Care Provided'), 'eDisposition.29': t('Initiated and Continued Primary Care'),
    'eDisposition.30': t('Transport by This EMS Unit (This Crew Only)'), 'eDisposition.32': t('ALS - Paramedic'),
    'eDisposition.13': [t('Stretcher')], 'eDisposition.14': [t('Semi-Fowlers')], 'eDisposition.15': [t('Stretcher')], 'eDisposition.16': t('Ground-Ambulance'),
    'eDisposition.17': t('Non-Emergent'), 'eDisposition.19': t('Emergent (Yellow)'), 'eDisposition.20': [t("Patient's Physician's Choice")],
    'eDisposition.21': t('Hospital-Non-Emergency Department Bed'), 'eDisposition.22': t('Hospital-ICU'), 'eDisposition.23': [t('Cancer Center')], 'eDisposition.24': t('No'),
    'eDisposition.01': 'Test Hospital', 'eDisposition.02': 'OEMS9999', 'eDisposition.03': '1234 Phoenix Blvd', 'eDisposition.04': sds('351615'), 'eDisposition.05': sds('13'),
    'eDisposition.06': sds('13121'), 'eDisposition.07': '30349', 'eDisposition.08': sds('US'), 'eDisposition.11': '1',
    'eHistory.01': [t('None Noted')], 'eHistory.06': [{ pn: '8801013' }], 'eHistory.08': ['C61'], 'eHistory.17': [{ pn: '8801015' }],
    'eSituation.01': '2023-03-10T05:00:00', 'eSituation.02': t('No'), 'eSituation.03': t('Chief (Primary)'), 'eSituation.04': 'Abdominal Pain', 'eSituation.05': '20', 'eSituation.06': t('Days'),
    'eSituation.09': 'R14.0', 'eSituation.11': 'K92.0', 'eSituation.12': ['R69'], 'eSituation.13': t('Emergent (Yellow)'),
    'eArrest.01': t('No'), 'eNarrative.01': 'Interfacility Test Case', 'eOther.08': 'P012345',
  },
  vitals: [{ 'eVitals.01': '2023-04-04T12:47:41', 'eVitals.02': t('No'), 'eVitals.06': '120', 'eVitals.07': '80', 'eVitals.08': t('Cuff-Automated'), 'eVitals.09': '93',
    'eVitals.10': '88', 'eVitals.11': t('Electronic Monitor - Cardiac'), 'eVitals.12': '99', 'eVitals.13': t('Regular'), 'eVitals.14': '20', 'eVitals.15': t('Normal'),
    'eVitals.19': doc('4'), 'eVitals.20': doc('5'), 'eVitals.21': doc('6'), 'eVitals.22': t('Initial GCS has legitimate values without interventions such as intubation and sedation'), 'eVitals.23': '15', 'eVitals.26': t('Alert') }],
  crew: [paramedic, { license: 'E012345', level: t('Emergency Medical Technician (EMT)'), roles: [t('Driver/Pilot-Transport'), t('Other Patient Caregiver-At Scene')] }],
  custom: [{ elementId: 'eHistory.901', values: ['9922005'] }, { elementId: 'eHistory.903', values: ['9922001'] },
    { elementId: 'itExam.072', values: ['2023-03-30'] }, { elementId: 'itExam.071', values: ['2023-04-01'] }],
  notes: [
    'eDispatch.01: document prints "Transfer/Interfacility/Palliative Care/Discharged"; the 3.5.0 list has "Transfer/Interfacility/Palliative Care" (2301071) and Georgia has no custom value with that text — 2301071 used as the closest match; confirm with Georgia OEMS.',
    'eResponse.05: document prints "Hospital-to-Hospital Transport"; the 3.5.0 list has "Hospital-to-Hospital Transfer" (2205005) — used as the closest match; confirm with Georgia OEMS.',
    'eScene.09: document gives text only ("Hospital-Patient room"); the code from the NEMSIS ICD-10 Y92 suggested list is not printed.',
    'eHistory.12: current medications are given as names only (Abstral; Acetaminophen/butalbital/Caffeine/Codeine; Aspirin/Caffeine/Orphenadrine); RxNorm codes are not printed.',
    'eHistory.902: Recent Travel is Yes; the line after it prints only ":" with no label or value, so no Travel Location is given (left blank).',
    'eDisposition.24: page 3 prints "Destination Team Pre-Arrival Alert or Activation - eDisposition.24" with "No" as its table value; resolved to "No" (4224001).',
    'ePatient home address: street "123 My House", College Park GA — city/county codes are not printed and College Park is not confirmable from the state file.',
    'eVitals.01: time printed without a date; the incident date was used.',
    'eCrew.02 for E012345: document prints "EMT"; resolved to "Emergency Medical Technician (EMT)".',
    'ePatient.13: document prints "Gender: Male"; Georgia Rule_3619 requires ePatient.13, whose 3.5.0 value is "Male (DEPRECATED)" (9906003).',
  ],
};

export const GA_TEST_CASE_6B: GaTestCase = {
  id: '6B', title: 'Case 6-B - Medical Transport', pdf: 'GA Test Case 6B - Medical Transport.pdf',
  fields: {
    'eRecord.01': '17da115858dd4e638dcf60c54f93e565',
    'ePatient.02': 'Renal', 'ePatient.03': 'Chronic', 'ePatient.15': '81', 'ePatient.16': t('Years'), 'ePatient.17': '1942-01-01',
    'ePatient.09': '30066', 'ePatient.25': t('Female'), 'ePatient.13': near('9906001'), 'ePatient.14': [t('Hispanic or Latino')],
    'eResponse.03': 'Medical Transport - Dialysis user', 'eResponse.04': 'Test Case 6-B',
    'eDispatch.01': sds('2301051'), 'eDispatch.02': t('No'), 'ePatient.08': sds('13'), 'eDispatch.05': t('Non-Acute [e.g., Scheduled Transfer or Standby]'),
    'eTimes.03': '2023-04-26T14:24:50', 'eTimes.04': '2023-04-26T14:25:15', 'eTimes.05': '2023-04-26T14:26:51', 'eTimes.06': '2023-04-26T14:28:23',
    'eTimes.07': '2023-04-26T14:29:37', 'eTimes.09': '2023-04-26T14:31:53', 'eTimes.11': '2023-04-26T14:35:01', 'eTimes.13': '2023-04-26T14:38:24',
    'eResponse.05': doc('2205007'), 'eResponse.07': doc('2207023'), 'eResponse.08': [t('None/No Delay')], 'eResponse.09': [t('None/No Delay')],
    'eResponse.13': '01234', 'eResponse.14': 'Test1', 'eResponse.20': '5', 'eResponse.21': '8', 'eResponse.23': t('Non-Emergent'),
    'eSituation.20': t('Dialysis'),
    'eScene.01': t('No'), 'eScene.06': t('Single'), 'eScene.15': '123 Their House', 'eScene.18': sds('13'), 'eScene.19': '31793', 'eScene.21': sds('13277'),
    'eDisposition.27': t('Patient Contact Made'), 'eDisposition.28': t('Patient Evaluated and Care Provided'), 'eDisposition.29': t('Initiated and Continued Primary Care'),
    'eDisposition.30': t('Transport by This EMS Unit (This Crew Only)'), 'eDisposition.32': t('BLS - All Levels'),
    'eDisposition.13': [t('Stretcher')], 'eDisposition.14': [t('Semi-Fowlers')], 'eDisposition.15': [t('Stretcher')], 'eDisposition.16': t('Ground-Ambulance'),
    'eDisposition.17': t('Non-Emergent'), 'eDisposition.19': t('Non-Acute/Routine'), 'eDisposition.20': [t("Patient's Physician's Choice")], 'eDisposition.21': t('Dialysis Center'),
    'eDisposition.01': 'Dialysis Care Center Gwinnett', 'eDisposition.02': 'ESRD001430', 'eDisposition.03': '558 Old Norcross Road', 'eDisposition.04': sds('316699'),
    'eDisposition.05': sds('13'), 'eDisposition.06': sds('13135'), 'eDisposition.07': '30046', 'eDisposition.08': sds('US'), 'eDisposition.11': '1',
    'eHistory.01': [t('Obesity')], 'eHistory.08': ['E11.8', 'N18.6'], 'eHistory.17': [{ pn: '8801015' }],
    'eSituation.02': t('No'), 'eSituation.03': t('Chief (Primary)'), 'eSituation.04': 'ESRD - Transport for Dialysis',
    'eSituation.09': 'Z00.00', 'eSituation.11': 'E66.9', 'eSituation.12': [{ nv: '7701001' }], 'eSituation.13': t('Non-Acute/Routine'),
    'eArrest.01': t('No'), 'eNarrative.01': 'Test case of dialysis transport.', 'eOther.08': 'P012345',
  },
  vitals: [{ 'eVitals.01': '2023-04-26T14:30:00', 'eVitals.02': t('No'), 'eVitals.06': '160', 'eVitals.07': '96', 'eVitals.08': t('Cuff-Automated'), 'eVitals.09': '117',
    'eVitals.10': '88', 'eVitals.11': t('Electronic Monitor - Cardiac'), 'eVitals.12': '97', 'eVitals.13': t('Regular'), 'eVitals.14': '20', 'eVitals.15': t('Normal'),
    'eVitals.19': doc('4'), 'eVitals.20': doc('5'), 'eVitals.21': doc('6'), 'eVitals.22': t('Initial GCS has legitimate values without interventions such as intubation and sedation'), 'eVitals.23': '15', 'eVitals.26': t('Alert') }],
  crew: [paramedic, { license: 'E012345', level: t('Emergency Medical Technician (EMT)'), roles: [t('Driver/Pilot-Transport')] }],
  custom: [{ elementId: 'eDispatch.01', values: ['it2301.123'] }, { elementId: 'eHistory.901', values: ['9922001'] }, { elementId: 'eHistory.903', values: ['9922001'] }],
  notes: [
    'eHistory.06: "Allergy to Penicillin" is given as text; the ICD-10 code is not printed.',
    'eHistory.12: current medication "insulin Lispro (Humalog)" is given as a name only; the RxNorm code is not printed.',
    'eScene.09: document gives text only ("Private Residence-Single-family non-institutional house"); the ICD-10 Y92 code is not printed.',
    'eScene.17: Tifton is a name only; the GNIS city code is not printed and not confirmed from the state file.',
    'eScene.21: Tift County resolved to ANSI/FIPS 13277 (state 13 + county 277), the sFacility.11 county code of Tift Regional Medical Center in GA_StateDataSet.xml.',
    'eScene.07 (Mass Casualty Incident), eResponse.10 (scene delay), eTimes.12 (transfer of care time) are not given.',
    'ePatient.13: document prints "Gender: Female"; Georgia Rule_3619 requires ePatient.13, whose 3.5.0 value is "Female (DEPRECATED)" (9906001).',
    'ePatient home city: Marietta GA 30066 — city/county codes are not printed.',
    'eVitals.01: time printed without a date; the incident date was used.',
    'eCrew.02 for E012345: document prints "EMT"; resolved to "Emergency Medical Technician (EMT)".',
  ],
};
export const GA_TEST_CASES = [GA_TEST_CASE_6A, GA_TEST_CASE_6B];

/** Never in the PDFs: issued by Georgia OEMS after the Testing Application, or vendor-owned. */
export const GA_TEST_CASE_EXTERNAL_INPUTS = [
  'dAgency.01 State Unique ID / dAgency.02 Agency Number and eResponse.01 — issued by Georgia OEMS with the web-service credentials after the Testing Application is approved.',
  'eRecord.02–.04 software creator/name/version stamp — vendor (PodDispatch) values; the form also asks for product version and NEMSIS compliant-since date.',
  'Time zone offset — times are printed without one; -04:00 (US Eastern daylight time on the incident dates) was applied and must be confirmed.',
  'ePayment.01 Primary Method of Payment and ePayment.50 CMS Service Level — required by Georgia blocking rules but not in either document.',
  'PCR UUID attribute — not printed; eRecord.01 is reused as a deterministic UUID-shaped value.',
];
