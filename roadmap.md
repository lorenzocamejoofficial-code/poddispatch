# Roadmap — Georgia NEMSIS 3.5.0
- [x] Phase 1: target registry, GA formats, crew rules, pre-submit validator, state dataset/facility loader (pure + tests)
- [x] Phase 2: per-company export target setting (migration) + 3.5.0 XML emission + authoritative GA state dataset/custom section
- [x] Phase 3: state-driven GA NEMT PCR capture; assignment guard/flags; company target selector; pre-submit UI with all 16 FATAL + 56 ERROR rules and 3.5.0 XSD (authenticated walkthrough not verified)
- [x] Phase 4: company-scoped GA facility directory, atomic refresh/import, searchable PCR destination binding, and tests (initializes all 2,950 rows on first Georgia use; authenticated import/readback not verified: temporary test account authentication refused; role-execution database tests require a privileged test connection)
- State-file discrepancy: OEMS0520, OEMS0682, OEMS0691 exist in the StateDataSet but not the bundled destination assertion; retained and flagged, not bypassed. Updated matching state rules are required before these destinations can finalize.
- [x] Phase 5: all 326 GA rules run in-app (254 warnings in separate non-blocking units), severity-split report with field links, estimated score ≥95 guidance; destination discrepancies surfaced as warnings. Open: live signed-in run not verified; official GA score formula unpublished; GA test cases 6A/6B not yet generated
