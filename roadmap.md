# Roadmap — Georgia NEMSIS 3.5.0
- [x] Phase 1: target registry, GA formats, crew rules, pre-submit validator, state dataset/facility loader (pure + tests)
- [x] Phase 2: per-company export target setting (migration) + 3.5.0 XML emission + authoritative GA state dataset/custom section
- [x] Phase 3: state-driven GA NEMT PCR capture; assignment guard/flags; company target selector; pre-submit UI with all 16 FATAL + 56 ERROR rules and 3.5.0 XSD (authenticated walkthrough not verified)
- [x] Phase 4: company-scoped GA facility directory, atomic refresh/import, searchable PCR destination binding, and tests (initializes all 2,950 rows on first Georgia use; authenticated import/readback not verified: temporary test account authentication refused; role-execution database tests require a privileged test connection)
- [ ] Phase 5: load all 326 GA Schematron rules into in-app validation; warnings score ≥95 (deferred by request; blocking-only subset is active)
