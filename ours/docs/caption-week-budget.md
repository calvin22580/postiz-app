# One guarded caption week

Review only, 14/12/2026. This is a single-use application guard for an isolated run. **Keep real calls off unless an independent provider or payment control can enforce the total USD 10 ceiling.** A spend alert, an estimate or a limit that can overshoot is insufficient. No provider control has been configured or verified here.

## Before any real use

- Keep Autumn simulation separate. The guard refuses `OURS_BILLING_MODE=autumn-sandbox` and any outstanding Autumn ticket. The sandbox refuses any defined `OURS_CAPTION_WEEK_BUDGET`, including an empty value.
- Independently confirm the approved fictional organisation ID and next Monday in its time zone. Ensure an already prepared profile is available. No extra work to prepare it is covered by this approval.
- Verify the exact model IDs, current first-party standard prices, any surcharges, token accounting, SDK behaviour and remaining all-in allowance. Use an isolated provider budget with a proven hard stop, including any concurrent, delayed or outstanding charges. If any of these are uncertain, stop.
- Check the provider workspace permits global inference at standard prices. Keep its data residency policy intact. Stop if it needs regional pricing. The adapters inherit that policy and refuse a custom SDK base URL or custom headers before reserving a call.
- Use one explicit non-blank API key belonging to that isolated workspace. Leave `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_PROFILE` and `ANTHROPIC_LOG` unset so the SDK cannot substitute a different account or print request details. Guarded provider errors retain only the failure status.
- Isolate the instance, the database and provider spend from other callers. Drain old workers and prevent other jobs, public traffic, proxies that replay requests, old builds and unguarded processes from using the allowance. No profile builds, search, blog generation, evaluation runs or other paid work. Test the database race and crash cases on disposable synthetic PostgreSQL before use.
- On every participating server, the single opt-in setting is `OURS_CAPTION_WEEK_BUDGET=<organisation-id>@<YYYY-MM-DD>`. Use the exact Monday, without spaces. Absence restores the ordinary unguarded behaviour. Empty, malformed or mismatched values deny the guarded week. Require the real writer and `OURS_CAPTION_CHECKER=true`, with the model pair below. Keep the setting fixed throughout the run. Never remove it to recover from a failure.
- Confirm the one intended invocation only. Any failure requires manual reconciliation against provider records. Never delete claims, reset the database, switch organisations or retry to regain capacity. Shut down the isolated instance afterwards. This change grants no publishing permission.

## What the guard enforces

Each real adapter needs the server-created week context. Only the writer (`claude-opus-5-5`) followed by the checker (`claude-sonnet-5-5`) can dispatch. Rewrites and direct calls are refused. The week skips paid memory learning. Checker errors stop the week. The unguarded path keeps its existing defaults.

Each step permits one stream, no SDK retries, no redirects, no fallback chain, no requested caching or tools, standard tier only. The full serialised request including system, schema and stream flag must fit in 64,000 UTF-8 bytes. Output is capped at 16,000 tokens. The input estimate assumes at most one token per byte plus 32,000 tokens of overhead. It is **not** an enforced provider input-token cap.

The application reserves USD 1.36 per step, assuming at most USD 10 per million input tokens and USD 25 per million output tokens. The writer needs room for both steps (USD 2.72) under a stricter **USD 3** local ceiling. At most USD 0.28 of earlier spend can be present. The calculation includes the organisation's entire recorded history across features, without monthly resets. Missing or negative costs deny admission. The checker rechecks spend and requires the row count to have increased by exactly one.

Each short serializable Prisma transaction verifies the active week attempt and inserts an organisation-scoped usage row before dispatch. The primary key `caption-budget:<organisation-id>:<feature>` permanently consumes that step for this organisation, across workers, restarts, retries and date changes. There is no schema change. Uniqueness and transaction failures stop dispatch. The provider call runs outside the transaction.

The initial row carries the requested model, zero placeholder token counts and **null cost**. A verified single response updates that row once at the repository's model prices, including a billed refusal or unreadable JSON. Interrupted streams, multiple messages or iterations, unexpected models or ambiguous usage leave an unresolved claim. Treat any unresolved claim as fully committed until reconciled. Never infer zero spend from a null cost.

The cost summary separates unresolved costs from the known subtotal. For a rejected response, the guard records the requested model, whether it matched and any valid input and output counts in the log. It leaves the organisation's cost unresolved in the database. A normal single iteration can have a null model when the top-level model and token counts match. Unexpected cache writes, regional charges or a container stop the run.

## Limits for public trials

This guard only coordinates these two caption adapters. Existing plan sums ignore nulls. Other paid paths can start before recording usage, or race after the last check. The row count only detects intervening committed inserts. Existing plan allowances, account controls and deployed settings are unchanged. A shared public ceiling would require **all** paid paths to reserve against the same atomic ledger before dispatch and retain unknown charges. A database restore, erasure or separate database can also remove the single-use guarantee.

The local tests exercise fictional in-memory Prisma and stream doubles, including concurrent reads at USD 2.99, ambiguous writes, duplicate claims, invalid usage and interrupted streams. They do not establish provider pricing, live SDK behaviour or database isolation.
