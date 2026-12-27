# Backup and rollback · 18/12/2026

<!-- OURS (2026-12-18): written for the release of 84f61255 over 6872fc14. -->
For the Cloudflare deployment in [README.md](README.md). Production data is in
PlanetScale Postgres (London): database `tidepost`, production branch `main`.

## Why an older commit cannot simply be redeployed

Every image pushes its own schema when the container starts, without
`--accept-data-loss`. An older image therefore tries to drop every table and
column that a later release added.

- While the new tables are empty, the old push drops them without a warning.
- Once any new table has a row, the old push stops with "You are about to drop
  the `ours_calendar_save` table, which is not empty", no app starts and
  visitors stay on the holding page. An ordinary calendar save writes that row.

Both were rehearsed on 18/12/2026 with Prisma 6.5.0 against a scratch local
Postgres (empty apart from one test row, not a copy of production).

So a rollback runs the **old code with the newer schema file**. The push then
finds nothing to change, and the old code ignores tables and nullable columns
it does not know. This only works while the newer schema is additive: new
tables, new enums and new nullable columns. That is true for 84f61255 over
6872fc14. Check it again for every later release, and do not use this recipe
if a release renames, narrows or removes anything.

Never get past a refused push with `--accept-data-loss`, and never empty or
drop tables to make an old image start. Both discard customer records.

## Before every deploy: back up the database

Needs the `pscale` CLI, signed in.

1. Take a named backup and note its ID:
   `pscale backup create tidepost main --name pre-release-YYYYMMDD`
2. Wait until it shows as finished: `pscale backup list tidepost main`.
   If the CLI refuses, take the backup from the database's Backups page in the
   PlanetScale dashboard instead. Do not deploy without a finished backup.
3. Recommended for a release that changes the schema: rehearse the push on a
   copy. `pscale backup restore tidepost release-rehearsal <BACKUP_ID>` creates
   a new branch from the backup. Create a role on that branch, then from the
   repo root at the release commit run
   `DATABASE_URL='<rehearsal branch URL>' bash ours/deploy/cloudflare/prisma-push.sh`.
   It must finish with no data-loss warning. Delete the branch afterwards.

Restoring is a decision for the owner, because it discards everything written
since the backup. `pscale backup restore tidepost <new-branch> <BACKUP_ID>`
restores into a new branch and leaves `main` untouched. Role passwords are
reset on the restored branch, so create a new role there (it needs the
`postgres` permission), put its connection string in the `DATABASE_URL`
repository secret and deploy. A rollback of the code alone, below, needs no
restore.

## Rolling back the code

<!-- OURS (2026-12-19): Standard recognition survives a rollback. -->
**Once Standard is recognised** (an `OURS_STANDARD_LOCK_*` secret is stored
on the Worker), a rollback must not drop it, or paying subscribers stop being
applied. Then:

- keep today's `ours/deploy/cloudflare/wrangler.jsonc` `vars`, the gate files
  (`check-controlled-trial.py`, `deploy.sh`, `package.json` there) and the
  schema file, as well as restoring the rest of
  `<PREVIOUS>`: add them to the second `git restore` below with
  `--source=<RELEASE>`;
- never roll back past the first commit that recognised Standard while a lock
  is held. If that is the only good version, fix forward instead;
- never use `wrangler rollback`, `wrangler versions deploy` or the
  dashboard's Rollback: they skip the gate.

<!-- OURS (2026-12-21): the app moved from instance app-2 (US) to app-3 (EU). -->
**After the move to the EU** (`INSTANCE_NAME = 'app-3'` in `src/index.ts`),
keep today's `ours/deploy/cloudflare/src` as well, as the commands below do.
Older code only knows `app-2`: it would start the app in the US again, while
`app-3` kept publishing beside it for up to 45 minutes.

The gate refuses a rollback deploy whose `vars` don't match the lock, which is
the intended stop.

<!-- OURS (2026-12-27): owners can pause their posts. -->
**Once owners can pause their posts** (`OURS_PAUSE_POSTS`), older code doesn't
know about pauses: it would send what an owner paused. Before going back past
the commit that added `ours_post_pause`, look for pauses that are on:
`select "organizationId", "channelId", "startedAt" from ours_post_pause where "endedAt" is null`.
If there are any, fix forward instead. Posts still waiting for their owner
after a pause (in the queue, with a date that has passed) are at risk too:
older code sends those up to two hours late and marks the others as failed.

<!-- OURS (2026-12-22): posts now run on our own workflow. -->
**Once posts run on our own workflow** (`oursPostWorkflowV1`), fix forward
instead of going back past the commit that added it. Older code doesn't know
that workflow, so every post saved since stays unsent until newer code is
live again, and its hourly search doesn't help while the run exists. Posts
then more than two hours late are held back, and their owners are told.

If going back can't be avoided, hand the posts over once the old code is live
(tried on a test copy on 22/12/2026, each post went out once):

1. List the posts whose sending had begun:
   `select p.id, s.state from ours_post_send s join "Post" p on p.id = s."postId" where p.state = 'QUEUE' and s.state <> 'PREPARING'`.
   Look for each on its channel. Move it to draft if it is there, because the
   old code would send it again.
2. End the runs the old code can't read:
   `temporal workflow terminate --query 'WorkflowType="oursPostWorkflowV1" AND ExecutionStatus="Running"' --reason "rolled back" --yes`.
3. The old hourly search then sends each post up to an hour after its time.
   One that is moved or saved again in the calendar goes out on time. The
   search only reaches back two days, so list the posts it can't see:
   `select id, "publishDate" from "Post" where state = 'QUEUE' and "deletedAt" is null and "parentPostId" is null and "publishDate" < now() - interval '2 days'`.
   Those stay unsent until they are saved with a new time.
4. A repeating post that has already gone out once stops. It starts again when
   it is next saved.

<!-- OURS (2026-12-24): plans older code can't read. -->
**Once anyone has bought or booked a bigger or yearly plan** (`planId` or
`nextPlanId` in `ours_autumn_customer` is anything but `standard`), never go back
past the commit that added them: older code reads those plans as none and pauses
paying customers. Fix forward. Setting `OURS_BIGGER_PLANS` back to `false` is safe:
it only stops new sales.

`<PREVIOUS>` is the commit production ran before (6872fc14 for this release).
`<RELEASE>` is the commit being backed out (84f61255, or the merge that put it
on `main`).

1. Build the rollback tree on a branch. It is exactly `<PREVIOUS>` plus the
   release's schema file and Worker code (and the Standard files above, once a
   lock is stored):

   ```bash
   git fetch origin
   git switch -c rollback/YYYYMMDD origin/main
   git restore --source=<PREVIOUS> --staged --worktree -- .
   git restore --source=<RELEASE> --staged --worktree -- libraries/nestjs-libraries/src/database/prisma/schema.prisma ours/deploy/cloudflare/src
   git diff --cached --stat <PREVIOUS>     # must list only the files kept from <RELEASE>
   git commit -m "Roll back to <PREVIOUS> code and keep the <RELEASE> schema and Worker"
   git push -u origin rollback/YYYYMMDD
   ```

2. Merge that branch into `main` with an ordinary pull request. Do not
   force-push `main`.
3. Deploy `main` from a Mac with Docker and a Wrangler login, with no
   confirmation variable: `cd ours/deploy/cloudflare && pnpm install && pnpm run deploy`.
   (GitHub Actions has been disabled for this fork since 18/12/2026. When it
   works, "Deploy to Cloudflare (ours)" on `main` with every confirmation
   unticked does the same; the workflow file is the previous release's again,
   so its inputs may differ from today's.)
4. Within about 10 minutes the cron replaces the container. Wait for the cold
   start (2 to 5 minutes), then check that you can sign in, the calendar opens,
   a Sandbox post publishes and an image uploads. The apps start only once the
   schema push has succeeded, so signing in also shows that it did. A
   `<PREVIOUS>` whose `start.sh` writes `schema-push.log` shows it too, in the
   app logs (README.md, "Logs"): "The database is already in sync with the
   Prisma schema". An older one leaves no copy of that message.
5. To release again later, revert the rollback commit on a branch and merge it.

What the rollback keeps: every row the release wrote, in the new tables and in
the new nullable columns. The old code neither reads nor updates them. Rows the
old code writes meanwhile leave the new columns empty, which the release treats
as legacy records.

What it does not undo: posts published, emails sent and Temporal workflows
already started by the release. Wrangler's own version rollback is not a
substitute: it has not been rehearsed with the container image, and on
20/11/2026 it did not recover the site.
