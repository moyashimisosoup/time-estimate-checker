# Live timer writer coordination

All six mutation entry points (normal start, pause/resume/complete, retrospective record, edit, prediction start, additive import) now execute their synchronous validation and save under one origin-scoped exclusive Web Lock when available in an ordinary browser. No queued action is replayed: if another cooperating document owns the lock, the attempted operation is rejected with a retry notice. Local re-entry is rejected and save() itself requires the mutation guard. The existing raw-value check still refuses stale documents. The update backup is refused while a writer is busy.

The isolated Windows virtual origin retains the synchronous writer under the host's existing single-process mutex. Browsers without Web Locks retain local-only offline operation. Neither is evidence of multi-tab sync safety. Older deployed tabs do not acquire this lock; this is coordination among upgraded cooperating documents, not a universal CAS. No automatic sync write is enabled. No changes to the v1 archive format or first-screen controls. No production provider, deployment or real data.

Browser CI exercises ordinary start/pause/resume/complete, prediction, import, temporary quota failure, a held lock and competing same-origin app documents. Existing Windows smoke checks retain synchronous host behavior.
