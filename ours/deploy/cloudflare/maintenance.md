# Combined worker maintenance · 16/12/2026

**Offline prototype. Do not deploy.** A normal rollout would close app traffic
on first contact, leave the old pollers running and have no authorised route
back to service. The local deploy script, Wrangler custom build and GitHub
workflow deliberately fail before deployment. There is no override.
The workflow stops before installing tools or reading the secret inventory.
Wrangler types may report the custom build error and still generate fallback
types. Its exit code is never release clearance.

## What works independently

- The controller retains the existing `app-2` container on first use. The
  minute tick renews the inactivity timeout even while held. HTTP and cron
  cannot start, replace or resume a container. A new or missing record, crash,
  changed image, changed size, changed environment or mismatched boot identity
  closes admission. Reverting a change after the hold latches cannot reopen it.
  Admitted HTTP work may still finish. No public HTTP control path exists.
- A managed boot runs the usual schema push and three PM2 apps once, with
  automatic process and Temporal worker restarts disabled. It requires a
  launcher-supplied boot ID. Exclusive directories prevent repeated starts on
  that disk. An unmanaged container has none of these controls.
- A hold persists before requesting a drain. The controller touches
  `/run/kanosena-hold` only on the matching managed boot and repeats on ticks.
  The orchestrator checks before polling and every second, requests SDK
  shutdown for all registered workers and leaves the process alive. Shutdown
  allows 24 hours before SDK cancellation, with no configured force timer.
  `/run/kanosena-stopped` means no local workers started or all reached SDK
  STOPPED. A failed or missing poller acknowledgement blocks managed retirement.
  These files are local signals. The durable hold lives in the Durable Object.
- A hold response acknowledges **ingress closure only**. Polls already granted,
  eager tasks, work during drain, timers, outstanding HTTP calls, detached
  operations and other writers can still act. Local shutdown cannot prove
  receipt, prevent Temporal retry on other workers or recover an accepted
  mutation whose acknowledgement was lost. A host or cron failure can still
  interrupt work. A stopped app will remain offline pending reconciliation.

## Required before the first transition

1. Establish an independent, durable dispatch fence **covering the unmodified
   baseline before any change**, including old Worker revisions, replacements,
   PM2 relaunch, every namespace and caller. Keep it effective through crashes,
   claim expiry and controller replacement. Block new writes and dispatch while
   allowing existing attempts and acknowledgements to finish. Include direct
   API and connector writes, edits, children, schedules, sweeps, delayed
   comments, finalisation, webhooks, plugs, retries, sticky and eager delivery,
   main, every provider prefix and both email queues. Keep external ingress
   closed separately until the replacement has been verified.
2. Require independent accounting from **before** dispatch, keyed by namespace,
   workflow/run, activity, attempt and business occurrence, including prior
   abandoned or timed-out sends. Correlate every possible mutation with
   durable history, organisation-scoped database outcome and provider receipt
   or conclusive non-acceptance. Establish that no queued retry can duplicate
   an effect. An incomplete inventory, pre-heartbeat crash, missing receipt,
   conflicting evidence or unknown outstanding call is a hard stop. Never
   infer success from quiet queues, recent pollers, elapsed time, HTTP health,
   a count, the latest media or an empty new ledger. Never reset or resend.
3. Provision an independently controlled private RPC service binding
   `SETTLEMENT` and a restricted operator with access to the existing
   `APP.getByName('app-2')` namespace. Neither exists in this tree. The service
   must hold the fence, audit approvals and persist the complete evidence.
   It must authorise each exact challenge once, only with explicit change
   approval and no gaps. Validate the account, object, namespace, previous
   and requested identities, settings, source provenance and role of each
   image independently. A missing previous identity requires independent
   recovery of the entire lineage or denial.
4. Produce and rehearse **two distinct immutable digests** outside the live
   deployment. Both must include the main queue fixes through `ca59dae3`,
   provider transport fixes through `8388cc15`, this maintenance protocol,
   hosted trial guard and compatible schema including `ours_calendar_save`.
   Verify schema push against an isolated copy with no destructive changes.
   Neither `6872fc14`, `211ef03d` nor the unguarded `8388cc15` image qualifies.
   The current Dockerfile build config does not establish these pins.
5. Rehearse using isolated Temporal, Postgres, synthetic providers and the
   actual container runtime. Validate retention of the old image and DO
   storage across Worker updates, old revision exclusion, immutable
   `images.base` ending in `@sha256:<64 lowercase hex>`, exact inspect image
   and boot labels, exec availability, inactivity renewal, graceful shutdown,
   crash recovery and rollback. Verify no admissions after the external
   fence, no interrupted mutations and one effect per approved occurrence.
   Require independent review and replace the deployment interlock with
   enforceable preflight checks for this infrastructure before any approved
   rollout. A configured name alone cannot demonstrate provisioning.

If any prerequisite is unavailable, **leave the running deployment unchanged**.
The first controlled Worker change must preserve the running container,
instance name, bindings, storage and settings. Prove that path separately.
Do not use dashboard settings edits, normal image rotation, queue exclusions,
secret changes, PM2 stop or cron removal to bootstrap the fence.

## Private protocol after provisioning

1. With the external fence in force, call `hold()` and then `maintenance()`.
   Read the new epoch, prior boot or baseline fingerprint, observed image,
   local status, target and action. The returned opaque challenge binds this
   snapshot. Never log it publicly. Re-check status after any interruption.
2. For a running instance the only action is `retire`. Wait for local
   `sdk-stopped` on managed boots. For `unmanaged` the external fence and
   evidence are the only way to establish settlement. For `absent`, including
   an unexpected crash, require the same complete evidence before launch.
3. Submit `advance(challenge)` once for the reviewed action. The controller
   calls `SETTLEMENT.claim(challenge)`. The contract in
   [maintenance.ts](src/maintenance.ts) requires an exact echo, expiry in Unix
   milliseconds within 60 seconds, a durable evidence SHA-256, both approved
   image SHA-256s, fenced dispatch, matching attempt and reconciliation counts
   and zero ambiguity. The service must deny unknowns. The controller checks
   the response shape and state again, records the claim reference and consumes
   the epoch durably before the effect. **It cannot verify the underlying
   evidence itself.** Only the offline tests supply a fake service.
4. Retirement leaves the deployment held. Verify all old processes are gone
   and cannot return. Obtain a fresh snapshot and separate launch approval.
   Launch starts the combined image once and enables proxying for that boot.
   Keep the independent ingress and dispatch controls in force. Verify the
   digest, schema, app readiness and every poller identity before releasing
   dispatch once, then ingress. Follow the [publication checks](../../instagram-worker-rollout.md).
5. On a lost response inspect actual state and the authority's journal. An
   interrupted launch may already be running. Never retry blindly. Rollback
   uses the same fence, hold, reconciliation, retirement and launch procedure
   with the approved fallback digest and retained controller. If the managed
   stop marker never arrives or any evidence is missing, stay blocked.
