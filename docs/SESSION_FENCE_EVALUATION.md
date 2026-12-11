# Cross-document session revocation (evaluation)

An optional browser session fence extends the existing local generation check to cooperating same-origin documents. Each sign-in attempt (including account switch) or explicit sign-out rotates a random marker in localStorage and verifies readback. Every session operation checks that exact marker before and after asynchronous boundaries; unavailable or changed storage fails closed. current() clears an invalid local session. Only the marker is persisted, never a credential, identity or timer record. Storage events are UI invalidation hints, not authorization.

This intentionally uses a single active account-session generation per browser origin. Signing in on another cooperating tab invalidates older sessions even for the same account; tokens are not transferred. A logout cannot undo a request already accepted by the server; server-side credential expiry/revocation remains required. A storage-write failure during logout is reported and cannot guarantee other tabs were notified. Legacy clients without the adapter are not coordinated. It is not a cross-device revocation service, real provider or cross-store transaction. Not mounted into the public timer or Windows.

Tests: deterministic storage failure/readback cases and a real Chrome two-document account switch and signout evaluation with synthetic v3 records.
