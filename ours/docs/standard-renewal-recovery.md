# Standard payment reconciliation

<!-- OURS (2026-12-17): offline checks for missing first payments and renewals. -->

Assign a billing operator and a backup. Run this check at least daily and
after a delivery outage, even when there are no errors. The 24-hour retry
window starts at signed event creation. A reconciliation error at or after
the cutoff requires another delivery. No timer or background job runs here.

1. Record the sweep time in UTC and use approved, read-only snapshots for
   one account and mode. Include all open Checkout reservations, current
   Standard subscriptions, and invoices paid since the last completed sweep
   with a day of overlap. Carry forward unresolved cases. Start with a full
   comparison if there is no previous sweep.
2. Match both ways by workspace, customer and subscription. Flag aged open
   pages, paid invoices without local confirmation, and periods ending within
   24 hours or already expired. Include settled pages. Until paid-through is
   integrated, compare the provider period with the last verified period in
   the operator record. Treat missing evidence as unresolved. A local active
   flag, billing anchor or revision alone cannot confirm a renewal.
3. For each discrepancy check the signed page link, current plan and unique
   billing owner, customer and subscription tags, mode, nonterminal status,
   pinned Standard price, quantity, currency, full paid allocation and
   matching invoice line and item dates. Escalate ownership conflicts,
   cancellations and replaced subscriptions. Never grant manually.
4. Where authorised, request redelivery of the missing signed Checkout
   completion first, then the matching paid invoice. Verify settlement,
   the precise paid-through date once available, access, management and
   unchanged usage for the same period. Confirm a new period only once.
5. Record safe case references, owner, next check and resolution. Escalate
   unavailable replay or a paid customer without access immediately. Keep
   unresolved cases on the next sweep. Exclude payloads, signatures, keys
   and customer details from the record.
