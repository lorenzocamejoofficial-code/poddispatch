# src/lib rules
- Crew extension preview and writes share crewExtensionRange's selected seven-day source and contiguous destination — why: Sunday snapping and independent date labels can misrepresent the copied range.
- Leg/trip origin and destination location types come only from `src/lib/leg-location-types.ts` (actual sites + transport kind); unknown sites stay null — why: a hard-coded default produced wrong CMS O/D modifiers, and a blank lets the readiness gate block instead.
- 837P UTN: `selectClaimUtn` (affirmed PA covering DOS, else chart) — why: PA tab is the record.
- Dialysis O/D letters come only from `locationTypeCode` (G/J, never D; unknown subtype → J and `dialysisSubtypeUnconfirmed` drives the biller flag); `derive_ambulance_modifier_letter` in SQL mirrors it, and the Billing board passes facility meta via `matchDialysisFacilityMeta` — why: a bare dialysis type billed D and board/emitter letters disagreed.
- Pages open during an incomplete setup wizard are listed only in `onboarding-routes.ts` (App.tsx renders that list; wizard buttons use `ONBOARDING_STEP_ROUTES`) — why: a wizard button to an unlisted page deadlocks onboarding.
- Charge-master rate saves go through `saveChargeMasterRate` (company-scoped, returns the written row, zero rows = error) — why: an unchecked write toasted success while nothing was stored.
