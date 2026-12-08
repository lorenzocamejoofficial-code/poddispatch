# src/lib rules
- Crew extension preview and writes share crewExtensionRange's selected seven-day source and contiguous destination — why: Sunday snapping and independent date labels can misrepresent the copied range.
- Leg/trip origin and destination location types come only from `src/lib/leg-location-types.ts` (actual sites + transport kind); unknown sites stay null — why: a hard-coded default produced wrong CMS O/D modifiers, and a blank lets the readiness gate block instead.
- 837P UTN: `selectClaimUtn` (affirmed PA covering DOS, else chart) — why: PA tab is the record.
- Dialysis O/D letters come only from `locationTypeCode` (G/J, never D; unknown subtype → J and `dialysisSubtypeUnconfirmed` drives the biller flag); `derive_ambulance_modifier_letter` in SQL mirrors it, and the Billing board passes facility meta via `matchDialysisFacilityMeta` — why: a bare dialysis type billed D and board/emitter letters disagreed.
