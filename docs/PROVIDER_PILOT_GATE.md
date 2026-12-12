# Isolated provider pilot gate

The candidate server composition uses the existing v3 Fetch gateway and restricted PostgreSQL role. The exact provider HTTPS origin, issuer and JWKS URL are fixed by trusted configuration, only 1–10 pre-provisioned verified UUIDs are permitted, and a separately configured dedicated HTTPS frontend origin is required. The frontend origin is not identity/authentication, and an HTTP client can forge the header. JWT verification and server-side allowlist remain authoritative. The pilot limits pull pages to 8 records to stay below the current 10MB client response limit for validated operations. No server is started, no provider requests outside synthetic tests and no secrets or project IDs are committed.

## Approval boundary before real staging

- Owner approves isolated staging only: free-tier project in Tokyo if available, test users explicitly provisioned, synthetic task history only; no production data, paid plan, public registration or production deployment.
- Verify actual account/project availability, current terms and costs, regional storage, email OTP template/rate limits, SMTP constraints, and asymmetric signing keys. Do not reuse admin or service-role keys in the browser.
- Choose a dedicated frontend origin rather than sharing other Pages apps' storage. Bundle the reviewed SDK locally, configure provider publishable key and API origin in staging only.
- Configure restricted database login/role grants; deploy schema to disposable staging database, no public RPC grants. Verify TLS and least privilege from actual driver connection. Configure trusted gateway runtime, limits at edge (unauthenticated and per-account), timeouts, monitoring without tokens or task text, response size and quota, backup/retention/deletion and rollback. A driver and host are not supplied here.
- Verify actual OTP delivery, sign-in/refresh/logout, expired/revoked token behavior, two-device test, lost responses, conflicting corrections, active timer preservation, no cross-account access, database restore and teardown. Record evidence before considering a production release.

The Node tests and disposable PostgreSQL CI are evaluation evidence, not real hosted staging. Immediate revocation, rate limits across instances, old uncoordinated tabs, and production privacy/operations requirements are not proven. No cloud allocation or cost has been approved or performed.
