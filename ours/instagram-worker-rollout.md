# Publishing worker upgrade · 16/12/2026

<!-- OURS (2026-12-16): combined deployment takes precedence. -->
**Hosted combined image blocked.** Follow the [maintenance prerequisites](deploy/cloudflare/maintenance.md)
before any hosted change. There is no independent dispatch fence, settlement
service or verified rollback pair here. The split-queue sequence below applies
only to separately controlled fleets and cannot bootstrap the combined worker.

<!-- OURS (2026-12-18): state of the tree, not a clearance. -->
Since 18/12/2026 the maintenance controller is out of the deploy path and the
hosted image deploys by replacing the container, as before 16/12/2026 (see
[deploy/cloudflare/README.md](deploy/cloudflare/README.md)). That path has no
dispatch fence, drain or settlement check. The gaps named above remain open.

The two queues can run different binaries. The provider queue runs `postComment`,
while `main` runs `updatePost` and `changeState`. A missing parent ID now raises the
existing terminal comment error. No new skipped result crosses queues. An old
`updatePost` would save every successful result, and an old `changeState` would
fail the live parent on a comment error. **Never deploy 211ef03d**. It emits
synthetic comment IDs. Keep the consumer for histories that already contain one.

## Split fleets and publication checks

1. Inventory all pollers, namespaces, autoscaling templates and rollback images.
   Use the commit **Preserve published parents when comment activities fail**
   as the minimum compatible `main` build (`ca59dae3`). Pin the image digest. Pause provider
   polling and drain started mutations before switching. Do not interrupt a
   publish, reset a workflow or resubmit an ambiguous result.
2. Replace every `main` poller with the compatible build or its successor. Use
   `EXCLUDE_QUEUE` to exclude provider queues on main-only workers and `main` on
   provider-only workers. For combined workers, fully drain and stop the old
   fleet before starting the upgraded fleet. Check Temporal poller identities
   against the image inventory and confirm no old worker can restart.
3. Only after that check, enable the corrected provider build on every provider
   queue, including `instagram` for both login types. Confirm no old pollers
   remain. Resume normal processing. No schema change or workflow reset is needed.
4. Verify a confirmed unlinked root remains PUBLISHED with empty ID and URL.
   Queued comments become ERROR. Check failed activities and failed workflows
   for storage errors. A terminal comment error stops that occurrence before
   later plugs and repeat scheduling. Reconcile outstanding comments and future
   repeats with the owner. Never automatically retry publication.

## Split fleet rollback

Stop and drain provider pollers first. Keep the compatible `main` floor above
even after queues appear empty. Timers, retries and replay can still deliver
old results. Keep the corrected provider transport or keep affected queues
paused until fixed. Do not restore the older Instagram publisher, which can
retry a publish or guess its identity. If the main floor cannot be kept, leave
both queues paused. Inspect histories and stored state before resuming. Never
treat historical synthetic IDs as evidence of publication or backfill by
matching the latest media.
