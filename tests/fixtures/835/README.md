# Synthetic 835 fixtures

Hand-built X12 005010X221A1 files with made-up payers, providers and patients
(see docs/TEST_DATA_PATTERN.md). No real Office Ally 835 has been received yet,
so these follow the published 5010 structure, not an observed Office Ally file:

- Loop 1000A payer: `N1*PR` (+ N3/N4/REF*2U)
- Loop 1000B payee: `N1*PE*<name>*XX*<NPI>` with `REF*TJ*<Tax ID>`, or
  `N1*PE*<name>*FI*<Tax ID>` when the payer identifies the payee by Tax ID
- one ST..SE per payment (BPR/TRN), claims under LX → CLP

`two-payees.835` holds two payments for two different providers in ONE file,
which is how a shared (aggregator) inbox is expected to deliver them.
