# Facebook Page scheduling pilot

**17/12/2026 · Local candidate only. Keep live use on hold.** The worker can send real requests when enabled. Local tests use fictional businesses, disposable PostgreSQL and simulated Graph and Temporal. No live permission, approval or delivery has been established.

## Before enabling

1. Stop new writes and dispatch, including the sweep, and drain in-flight work. Establish that the connection and Page have no earlier or competing work. Exclude parallel integrations to that Page, weekly jobs, direct senders, channel mutation, erasure and administrative changes. Verify the owner's authority and the exact user, organisation, connection and numeric Page IDs independently.
2. Start from the verified renewal schema. Regenerate Prisma and apply the three new tables and constraints to the same authoritative database used by all participants. The experimental rehearsal branch has incompatible tables with overlapping names. Stop if they exist. Use only compatible writers, workers and fallback images. Even with activation off, shared writes and Facebook activities query the new tables. Missing storage can block unrelated work.
3. A trusted operator enrols one destination using Prisma with the verified values. No public provisioning endpoint exists.

```ts
await db.oursFacebookPilot.create({
  data: { organizationId, integrationId, pageId, ownerId },
});
```

4. The row immediately fences the destination. Activation is off by default. Only the exact compact JSON string produced by `JSON.stringify([organizationId, integrationId, pageId, ownerId])` in `OURS_FACEBOOK_PILOT` on the API and workers permits matching work. All four values are strings. For photos also set `OURS_FACEBOOK_PHOTO_ORIGIN` to the exact HTTPS origin of the approved immutable uploads, without a trailing slash. Text works with this unset. Keep AI spending disabled separately. These controls do not disable normal publishing on unrelated connections.
5. Verify reviewer access and pilot entitlement separately. Confirm Meta access for the intended independent Page admin. Require a separately authorised supervised test for each offered format. Check the provider ID, public copy, time and usage after each test.

## Calendar

The enrolled owner schedules a future post in the normal signed-in Calendar, with one Page selected. No URL fragment or per-post operator approval is required. Use plain paragraphs and optionally one ready JPEG or PNG from the same workspace. A photo can have an empty caption. An image must have an exact approved URL and media record. Signed URLs, local files, alt text, thumbnail attachments, stories, background presets, rich text, link cards, AI labelling, automation, repeats, replies, tags and short links are excluded. Do not use this path for content requiring an unsupported disclosure.

The editor sends UTC seconds. The server normalises the text, validates the active membership and saves the Calendar marker, generated post and approval revision together. Each revision keeps the approved message, time and photo path as a digest. Reusing temporary identities or recreating the same occurrence on that Page conflicts, including after cancellation or supersession. A genuinely different time or message with all fresh IDs can represent new work. After a lost save response, check Calendar before composing anything else.

Before the due time, reopen the queued post to edit text, image or time. The private session check pins the opened revision and lets the existing editor preserve the root ID across text replacement. Saving a change rotates the group and supersedes the old revision. Deletion competes with dispatch on the queued revision. Draft conversion, Post Now, date-only moves, retry buttons, replacement and direct upserts cannot repurpose the approved post. Unchanged resubmissions can conflict. Calendar saves precede asynchronous workflow start, so a save alone does not prove dispatch.

## Delivery and recovery

V112 and activity signatures are unchanged. Only the matching due V112 root can claim. A single transaction changes the intent from `QUEUED` to `HELD`, reserves the Page with `heldPostId`, and inserts the unique organisation and post claim. No HTTP occurs inside the transaction. A photo uses one unpublished upload, records its ID, then includes it in one feed request. The transport follows no redirects and retries neither request. A valid scoped post ID and permalink commit with `CONFIRMED` and clear the Page reservation. A matching retry can replay that receipt. Other due posts on a reserved Page can be held too.

On interruption, provider error, incomplete response, or a missing receipt, **stop and reconcile**. An unresolved claim can mean the sender is still active, nothing reached Graph, a private upload exists, or a public post exists. There is no automatic expiry or takeover. Pause dispatch before changes. Preserve the pilot row, Calendar marker, all revisions and claim. Check the Page, workflow and run IDs, upload ID, provider receipt and allowance together. Never clear a claim or recreate a post on the strength of a timeout, an empty search or a Calendar error. Removing activation cannot cancel an in-flight request. Operator resolution and retention of these records need a reviewed procedure before launch.

The receipt and Calendar publication update are separate. A late confirmation can coexist with Calendar ERROR or QUEUE. A failed workflow can also record a hold without making a request. Keep both views under review. No automatic guarantee covers old workers, independent senders, inconsistent restores, mutable media bytes, other businesses connected to the same Page, concurrent administrative changes or loss of durable records.
