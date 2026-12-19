# Unified preview 0.6.18

Owner direction (2026-12-19 JST): consolidate preview lines and deploy implemented features without new service costs. Cloud connection remains disabled pending independent provider preflight. This is not general availability.

- Prior public v0.6.17 app + Setup remain available and untouched.
- Integrates animation PR #92, client #93, normal desktop bundle #94, server gate #95 and synthetic-only acceptance #96. #97 isolated package remains historical; no separate profile/build is distributed.
- One normal Windows x64 preview identity, same installer GUID, same record storage. Shared locked SDK is built once in CI for Web/Windows. Actual provider URL/key unset, no authentication or record transmission.
- One workflow checks browser SDK, browser app, disposable database, source-only Setup, prior public update, rollback and synthetic data preservation. Public app-only and Setup releases require all jobs successful, matching artifact hashes, notices and both draft inventories. No frozen vendor-runtime redistribution.
- Reverting the Windows preview uses the existing retained version rollback (0.6.17) or existing Setup after rollback if necessary. Do not delete data/profile. If deployment fails, leave the previous release intact; do not replace tagged files.
- Supabase changes prohibited in this phase: no project resume, upgrade, DB mutation, function activation, or real user-record upload. Before activation, after Dot preflight, review existing configuration, exact owner subject + dedicated origins, gate and rollback, and use only a fictional record for the two-device check. Turn the gate off to stop sync; do not delete records.
- Physical Windows, smartphone and actual provider acceptance remain pending. Mock browser and disposable DB success are not live sync success.
