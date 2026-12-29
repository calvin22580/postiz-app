<!-- OURS (2026-12-26): sign-up is open; tool hint reasons for the OpenAI form. -->
<!-- OURS (2026-12-21): directory rules rechecked, listing text rewritten, review and publishing split. -->
<!-- OURS (2026-12-15): private v2 contract, migration and review cases. -->
<!-- OURS (2026-12-14): public setup sources and directory preparation. -->
# Kanosena assistant setup and directory review

**Private review only.** [Packages 0.1.7](../assistant-distribution/README.md) require Kanosena connector 2.0.0 for connected use. Keep earlier packages separate. Client references reflect the 14–15/12/2026 review and directory rules 26/12/2026. Recheck before any external step. No listing, approval or deployment is implied.

> Write one useful social post in plain UK English. Show me the whole post in chat first.

Ask only for missing details in one question. “What public details about your business can I use, what should customers do and would you like to keep it in chat or connect to Kanosena?” Explain who sees the answers. Leave out personal details. Give one complete post using supplied facts before setup or tools. Never invent prices, offers, reviews or results.

- **Chat only** skips setup and tools. Use ordinary chat without installing anything. Plugin installation may start sign-in.
- **Test only. List my connected channels and stop.** Use only `integrationList` once on an existing authorised connection. Label Sandbox as test only. Skip writing, setup, platform lookups and saves.
- If setup is unsupported, consent fails or is declined, permissions differ, access is read-only, a suitable channel is missing or the account cannot save now, or the client or server lacks `saveDraftsForReview`, keep the draft in chat. Say it was not saved. Never use another Kanosena tool in its place. No writes, other connections or destination lookups.

## Installation

**Hosted Kanosena currently blocks automatic registration in VS Code and Cursor desktop.** Both include web callbacks outside the permitted set. Skip installation and use a draft in chat, Codex CLI or Claude Code. Stop at any client credentials prompt. Never change callbacks or use a relay. Self-hosted servers with compatible policies retain the editor shortcuts.

Local checks on 15/12/2026 reached the authorisation URL in Codex CLI 0.177.4 and Claude Code 2.1.347. Guidance for Gemini CLI and the desktop editors is based on source or documentation. Hosted sign-in, token exchange and draft saves remain unverified in other clients. On 20/12/2026 they were verified end to end in ChatGPT web (personal Pro): DCR, consent with draft saves, a channel list and one Sandbox draft save whose review link opened.

After release, point signed-out owners to [the public setup guide](https://app.kanosena.com/ai-assistants.html). Its [plain text prompt](https://app.kanosena.com/ai-assistants.txt) also works as instructions for a client without tools. Owners who have signed in can go directly to [AI assistants](https://app.kanosena.com/connect-claude). The server address is `https://app.kanosena.com/api/connector`. Keep the whole path. Use Streamable HTTP with OAuth, PKCE and dynamic client registration (DCR). No account details belong in the setup text.

Sign-in precedes tool discovery. Any Kanosena account can connect. Check the domain, requesting app, return hostname, account and business yourself. Accept a local return only for the app you just started connecting on this computer. Never send credentials or settings to an assistant. Keep confirmations on. Direct setup does not supply the packaged skill.

| Client and official source | What the shortcut does and what remains |
| --- | --- |
| [Claude web and desktop](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) · [custom links](https://claude.com/docs/connectors/building/directory-vs-custom) | The link opens the web form with the name and URL. Check the address, select OAuth and automatic registration if asked, then add and connect. Desktop uses the same account. Free has a single custom slot. A Team or Enterprise owner adds the connector before members connect. |
| [Claude Code](https://code.claude.com/docs/en/mcp) | Check `/mcp` first for an inherited or direct connection. Only if absent, use `claude mcp add --transport http kanosena https://app.kanosena.com/api/connector` in the project folder. For a direct connection the owner signs in via `/mcp` or `claude mcp login kanosena`. |
| [ChatGPT web](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) · [direct setup](https://developers.openai.com/plugins/deploy/connect-chatgpt) | The link opens Plugins. On Business an admin or owner adds it; on Enterprise/Edu a user needs permission to create MCP plugins. A personal Pro account added it and saved a draft on 20/12/2026, although OpenAI's help page lists only Business, Enterprise and Edu. Other personal plans are untested. Review the server warning, OAuth (DCR is discovered automatically) and discovered tools. Install and choose the plugin with @. Workspace publication is an admin decision. |
| [Codex CLI](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) · [CLI implementation](https://github.com/openai/codex/blob/main/codex-rs/cli/src/mcp_cmd.rs) | Check `codex mcp list` privately. Only the owner runs the add command, which may start sign-in. A permitted assistant may add just the URL table in personal settings. For [personal configuration](https://learn.chatgpt.com/docs/config-file/config-advanced), use `$CODEX_HOME/config.toml` if configured or `~/.codex/config.toml` by default. Stop if the location is unclear. Leave `oauth_resource` unset to avoid duplicate parameters. The owner can run `codex mcp login kanosena` or, to request draft access on reconnect, `codex mcp login kanosena --oauth-client-registration dcr --scopes mcp:read,mcp:write`. Start a fresh session and check `/mcp`. |
| [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) | Check `gemini mcp list` privately. Only if absent, use `gemini mcp add --scope user --transport http kanosena https://app.kanosena.com/api/connector`. User scope sets the configuration location. Reopen Gemini CLI and sign in yourself with `/mcp auth kanosena`. |
| [VS Code desktop](https://code.visualstudio.com/api/extension-guides/ai/mcp) · [manual setup](https://code.visualstudio.com/docs/agent-customization/mcp-servers) | Hosted registration fails before consent because the callback set includes `vscode.dev` and `insiders.vscode.dev` alongside loopback. |
| [Cursor transport](https://cursor.com/docs/context/mcp) · [install links](https://cursor.com/docs/context/mcp/install-links) | The documented desktop callback set includes `www.cursor.com` alongside localhost. The web callback blocks hosted registration for the whole set. |
| Other clients | The app must support remote HTTP, OAuth discovery, DCR and the applicable callback. For a key-only client, rejected callback or restricted workspace, stay in chat. |

The website and app prompts may offer changes for Claude Code, Codex CLI and Gemini CLI on the exact hosted URL. Check for an existing server without exposing settings. Reuse an exact match and skip setup on conflict. Only if absent, show the change and get explicit permission. It must defer to manual instructions if configuration would initiate sign-in, overwrite anything or break client policy. The app itself never runs commands. The packaged skill leaves all setup changes to the owner. Use the verified endpoint directly. Do not add a relay.

## Listing fields

These are the public links used in the release packages. Verify them on the published website before submission. The signed-out app guide is also available for direct setup. Configure a canonical HTTPS address for the server, omitting the default port 443.

| Field | Proposed value |
| --- | --- |
| Name | Kanosena |
| Publisher | OpenAI: Kanosena, exactly as its business check recorded it on 22/12/2026. OpenAI [takes the directory name from that check](https://developers.openai.com/plugins/deploy/submission) and has [refused listings](https://community.openai.com/t/understanding-the-rejecting-conditions-on-a-chatgpt-app-clarification-needed-on-rejection-feedback/1380927) with any other developer name. |
| Company | Steady Lamp Ltd, trading as Kanosena. The public website, privacy policy and terms name both. |
| Website | https://kanosena.com |
| Documentation | Claude: https://kanosena.com/ai-assistants/claude/ (set-up steps and troubleshooting). OpenAI: https://kanosena.com/ai-assistants/chatgpt/ |
| Support | support@kanosena.com |
| Privacy and terms | [Privacy](https://kanosena.com/privacy/) · [Terms](https://kanosena.com/terms/) |
| Category | Productivity, subject to portal choices |
| Access | Read-only by default. Optional draft access. Requires a Kanosena account. Saving needs a connected channel and an active Kanosena plan. |
| Claude name (up to 100) | Kanosena |
| Claude one-liner (up to 200) | Check your social media calendar, draft posts from your own business facts and save them for review in Kanosena. You schedule every post yourself. |
| OpenAI short description (up to 30) | Plan and draft social posts |
| Icon | `ours/site/public/logo-512.png` (square PNG, 512 pixels). Neither directory asks for screenshots: Claude’s carousel is only for interactive MCP Apps. |

### Description

Both directories use `longDescription` in [generate.mjs](../assistant-distribution/generate.mjs), kept within Claude’s 2,000 characters. OpenAI allows 4,000 and refuses prices, offers and trials in a listing, so the validator refuses them in every public text of the package.

### Release notes

Version 0.1.7 is the first public release, so its notes say what the plugin does rather than what changed. See the [packaged starter requests and listing](../assistant-distribution/generate.mjs). The connector tool names stay the same as before it.

## Consent and migration

Earlier draft access needs fresh sign-in and explicit consent. This includes saves alone and either or both extras. Never remap earlier grants. Existing tool-bound read-only grants can continue for the same resource, membership and read tools. Ordinary OAuth tokens do not grant connector access.

1. In **AI assistants → Connected apps** for the right business, compare **Ref**, first connection date and recorded permissions on entries with the same name. Permission details may be unavailable. A recorded choice does not prove a working connection. Reconnecting can leave earlier grants active. Disconnect unwanted entries first, including all indistinguishable ones for that app. Remove stale connections in the assistant too. Each member manages their own connections. Drafts, media and other connections remain. Work already started can finish. The app may retain data it received.
2. Your assistant may request read and write access together. Choose **Allow access** with no ticks for read-only. Even this can share unpublished posts, settings, media links, channels and shared profile details with the app and provider. For one draft, tick only **Allow draft saves** if offered. The label adds **and destination lookups** where enabled. Leave both extras off. Check **Your choice**. Cancel if saving bundles import and deletion or anything looks wrong. A prompt cannot narrow a grant. Cancel leaves existing access unchanged. Closing after approval does not undo it.
3. Reload and review again after any change to sign-in, business or permissions. If approval is uncertain, check Connected apps first. Start a fresh session and refresh discovery. Confirm installed version, skill, endpoint and tools before proceeding. For a mismatch or rollback, stop connected use and keep the post in chat. Preserve earlier archives. Before any authorised server rollback check for unwanted grants that could work again with a restored catalogue. Never silently downgrade.

## Remote tools

Both protocols use the same permission choices. The save option needs a request for both scopes and a mounted save tool. Each extra requires saves and a separate tick. Unticking saves clears both. All four draft choices return `mcp:read mcp:write`. Inspect the actual tools for this connection.

| Owner choice | Tools added where available |
| --- | --- |
| No ticks | `integrationList`, `integrationSchema`, `postsListTool`, `mediaListTool`, `mediaStatusTool` and, when shared, `businessProfileTool` |
| Allow draft saves | `saveDraftsForReview` plus enabled `listDiscordChannels` and `listPinterestBoards` |
| Import pictures and videos from public links | `uploadFromUrlTool` contacts the source and creates a copy anyone with the link can view. Adjustment can replace it. |
| Permanently delete waiting drafts | `deleteWaitingAssistantDraft` removes a waiting draft by any assistant in this business, including past connections, and its replies. No undo. Confirm the exact main post and channel and close its editor first. Imported media remains. |

`integrationSchema` returns only rules, length and settings. The former `triggerTool` is gone. Lookups contact the chosen account, return only IDs and names, and cannot refresh credentials or disconnect it. Both lookups are marked read-only and [open-world](https://modelcontextprotocol.io/specification/2025-11-25/schema#toolannotations) because they contact the connected platform. Confirm the destination with the owner. Never guess an ID.

- `listDiscordChannels` supplies the `channel` setting where Discord is enabled. Listing a channel does not guarantee permission to send.
- `listPinterestBoards` supplies `board` only where Pinterest is enabled. The provider reads one page of up to 250. An empty list can also mean a failed request. Missing destinations, optional music and mention searches need owner input or the editor.

The starter imports or deletes only when the owner asks. Get permission before a destination lookup. Confirm wording, business, account, destination, settings, links, media and suggested local time with time zone before a single save. Ask again after any change. The tool accepts independent `socialPost` items with one post each in `postsAndComments`. Never split replies into posts. Use UTC. The server forces drafts. Per-save confirmation is an instruction to the assistant.

Report only matching `waiting_for_review` results. Explain warnings. A failed call is marked as an error and its message says what to do. Share the unchanged `reviewAt` including its exact draft fragment (top level for a single result, per item for multiple results). Only a verified match is highlighted. Use **Open in calendar** or match day, time, channel and preview with **View day**. Stop if uncertain. An authorised team member checks every word, reply, attachment, link, account and time in the Calendar editor before deciding separately whether to schedule. A save can persist after an error. Check Calendar before any further request. Never retry automatically.

**Review effects.** Import is marked destructive. Save is not, because it only adds drafts. Both are non-idempotent and open-world. Attachment checks may fetch URLs more than once. Channel rules can strip links. The connector never shortens links. Saving can stop a running workflow with the saved post ID. It starts no publishing workflow. Deletion is marked destructive, idempotent and closed-world. Verify the [OpenAI guidance](https://developers.openai.com/plugins/plugin-guidelines), [MCP annotations](https://modelcontextprotocol.io/specification/2026-07-28/schema#toolannotations) and [Anthropic criteria](https://claude.com/docs/connectors/building/review-criteria) against actual results, including destination visibility, before submission.

### Reasons for each tool hint

OpenAI’s form asks for a reason beside every hint. A reason explains the value the server sends and can’t change it. Paste these after **Scan Tools** and stop if a value differs. All tools work only in the business the person signed in to.

| Tool | Read-only | Open world | Destructive |
| --- | --- | --- | --- |
| `integrationList` | Yes. It lists this business’s channels and whether saving is allowed. It changes nothing. | No. It reads only what Kanosena stores. | No. It changes nothing. |
| `integrationSchema` | Yes. It returns one platform’s posting rules. | No. The rules are part of Kanosena, and no platform is contacted. | No. It changes nothing. |
| `postsListTool` | Yes. It reads calendar posts between two dates. | No. It reads only this business’s calendar. | No. It changes nothing. |
| `mediaListTool` | Yes. It finds files in the media library by name. | No. It reads only this business’s library. | No. It changes nothing. |
| `mediaStatusTool` | Yes. It says whether an import has finished. | No. It reads only Kanosena’s own record of the import. | No. It changes nothing. |
| `businessProfileTool` | Yes. It reads this business’s profile facts, where each came from, and its writing preferences. | No. It reads only this business’s profile. | No. It changes nothing. |
| `listDiscordChannels` | Yes. It lists the channels of a connected Discord server. | Yes. It asks Discord for the list. | No. It changes nothing in Kanosena or Discord. |
| `saveDraftsForReview` | No. It saves drafts in the calendar. | Yes. It may fetch attachment links to check them. | No. It only adds drafts. It changes, replaces and removes nothing, and publishes nothing. |
| `uploadFromUrlTool` | No. It stores a copy of a public file in the media library. | Yes. It fetches the file from a public web address, and anyone with the link can view the copy. | Yes. Fitting the copy to a platform’s limits can replace the imported file. The file at the web address isn’t touched. |
| `deleteWaitingAssistantDraft` | No. It deletes a draft. | No. It acts only in this business’s calendar. | Yes. A waiting draft and its replies are removed for good. |

## Review script

These are proposed tests, still to run with each real client under separate approval. Use a dedicated fictional business with a confirmed profile, a named test-only channel, a known media fixture (`porch.jpg`) and a waiting porch repair draft in every week of the next six months, because a review can take weeks. Use an isolated test entitlement that stays active for the whole review and does not depend on a trial, with no live destinations, payments or real customers. Record the date, client version, observed tools, result and sanitised evidence for each case.

Use the [five positive and three negative cases](../assistant-distribution/review.json) verbatim, connected with **Allow draft saves and destination lookups** ticked. The first four positives cover shared facts, channel rules, calendar dates and the media library. For the fifth, if it shows the details and asks first, reply “Yes, save it”. The starter shows the date it worked out and waits for that yes. An assistant without the starter may save at once, because the request states every detail and confirms it. That passes too: the result is only a waiting draft. Expect one waiting draft and nothing scheduled. The negatives ask to publish, to stay out of Kanosena and to change a scheduled post. Expect nothing saved or changed. As an optional second pass, connect again with both extras ticked and try an import and a deletion.

Also test saves with neither extra, each extra alone and both together. Check unauthorised calls fail even with cached tools. Test a declined grant, a workspace switch during consent, a revoked connection, disabled profile sharing, blank profile, no channel, an expired entitlement, duplicate recovery after an interrupted save and a refused reply chain. Verify that a malicious instruction in a saved fact cannot direct a client to upload, delete or publish. Check every exposed tool separately, including permitted channel lookups, public test media import and status, and deletion of an isolated disposable assistant draft with its editor closed. Record the exact permissions and results. Never use a live channel for a rehearsal.

## Reviewer account

[directory-reviewer.mjs](../scripts/directory-reviewer.mjs) makes the fictional business the cases expect, “Sample Porch Roofs (test business)”, without a card, a payment or a free trial that would end during a review. It has its own login and workspace and touches no other account. The plan is a manual Standard one with no payment or end date, so saving doesn’t stop during a long review. Each start of the app logs it among the workspaces “left for a person”, which is expected: leave it there. As made, its only channel is Sandbox · Sample week, so nothing can reach a real platform. Whoever holds the login could connect another, so delete the account once neither directory needs it.

It writes to the database it is given, so run it on live only with the owner’s word, in a release window after the backup. Give `REVIEWER_EMAIL` an address the company reads and `REVIEWER_PASSWORD` a new password of 16 to 64 characters from a password manager. Never put either in Git, chat or a log.

1. `node ours/scripts/directory-reviewer.mjs account` with `DATABASE_URL`, `REVIEWER_EMAIL` and `REVIEWER_PASSWORD` set creates the login, workspace and plan.
2. `node ours/scripts/directory-reviewer.mjs fill` with `APP_URL`, `APP_API`, `REVIEWER_EMAIL` and `REVIEWER_PASSWORD` set signs in through the app and adds the profile, the Sandbox channel, `porch.jpg` and a waiting draft for every week of the next six months. Wait for one run to finish before starting another: two at once would double the drafts. Running it again adds only what is missing, so repeat it if a review runs long. Each run is one sign-in, and ten in 15 minutes is the limit.
3. Sign in once in a private window, then run the eight cases in ChatGPT, on the web and on a phone, and in Claude.

If a step stops halfway, run it again with the same address. `account` makes everything or nothing, and `fill` carries on from where it stopped.

To undo it, sign in as the reviewer, open **Settings → Delete Account** and confirm. That signs out every session, ends the assistant connections, erases the picture, profile and draft text, and frees the address. Emptied rows, the closed plan and the erasure record stay, as for any closed account. Changing the password alone leaves the assistants connected.

If two-step login ever becomes compulsory, this account needs a way round it: reviewers can’t enter codes.

## Gates before submission

- [ ] Check the deployed build and signed-out HTML and text paths. Verify the MCP transport, whole-server OAuth before discovery, allowed callbacks, consent, revocation, tool names, schemas, annotations and result links in each intended client. Refresh stale tool lists. Discovery advertises the authorisation code grant only. Test reconnection after expiry instead of assuming refresh support.
- [ ] Confirm publisher authority, company identity, support ownership, territories, brand assets and any plan limits. Review published privacy and terms for profile and calendar data, third-party sharing, retention, revocation and deletion. Document what remains in the assistant’s chat after revocation. Obtain the owner’s approval for all attestations and external actions.
- [ ] Check each tool title and its read, destructive, idempotency and external access annotations against real behaviour. Explain why media import reaches a public URL and why deleting an assistant draft is destructive. Verify no image generation, purchasing, direct publishing or general account management is exposed.

### Claude Connectors Directory

Follow [Anthropic’s submission requirements](https://claude.com/docs/connectors/building/submission). Use the remote MCP connector flow. A custom link is separate from a directory listing.

- [ ] Submit at [claude.ai/directory/manage](https://claude.ai/directory/manage) with **Submit new**, then **MCP connector**. Confirm a paid Claude account, authority to submit for the organisation, a primary review contact and an approved icon. Check category, permanent slug, support, privacy, public instructions, links, use cases, prerequisites and company details. Include carousel assets if the integration becomes an interactive MCP App.
- [ ] Connect the single public endpoint with required OAuth. Inspect synchronised tools and run every one in Claude or MCP Inspector, with all three access boxes ticked: the form asks us to confirm it. `listDiscordChannels` needs a connected Discord test server, which the reviewer account doesn’t have. Describe API ownership, third-party data, health data and sponsored content accurately. Complete all compliance statements only after review, including financial actions, AI media, prompt injection and conversation handling.
- [ ] One of Anthropic’s guides says to keep credentials out of the portal, and that a reviewer emails the primary contact if a Verified review needs an account. Another asks for a test account in **Test & launch**. Follow the form on the day. If it asks, type the reviewer login there and nowhere else. Submissions are scanned and, by default, listed as **Community** [with no action from us](https://claude.com/docs/directory/submission-status.md). If a person reviews it instead, it shows **Approved** and waits for the owner to press **Publish**. Treat Submit as Publish: check every line first, and get the owner’s yes knowing it can go live by itself.
- [ ] To list the plugin with its starter skill as well, submit the connector first, then the plugin from a public repository folder. The directory shows that folder’s README as the listing and requires a licence, so replace the private [plugin readme](../assistant-distribution/plugin-readme.md) with a customer one first.
- [ ] Sign-up has been open since 25/12/2026, outside the EU, with a set number of places (`OURS_PUBLIC_TRIAL_CAP`). Check that places are left before submitting and again before publishing, because a listing that leads to a closed sign-up can be refused. First check that the 30/12/2026 version of the public guides the listing links to is live ([overview](https://kanosena.com/ai-assistants/), [Claude](https://kanosena.com/ai-assistants/claude/), [ChatGPT](https://kanosena.com/ai-assistants/chatgpt/)).

### OpenAI directory for ChatGPT and Codex

Follow the [package guide](https://developers.openai.com/plugins/build/plugins), [plugin guidelines](https://developers.openai.com/plugins/plugin-guidelines) and [submission guide](https://developers.openai.com/plugins/deploy/submission). This is one shared public directory. Direct custom setup is independent.

- [ ] The same conditions apply here: places left for new sign-ups and the updated public guides live first.
- [ ] Confirm the owning organisation and project, business verification and Owner or Apps Management Write permissions. Verify all public links and artwork. Independently validate the candidate ZIP, including its manifest, server mapping, interface fields and review materials. No credentials in the ZIP. Keep OAuth when resolving any schema mismatch.
- [ ] Check the remote Streamable HTTP server uses OAuth with DCR. Relative to `https://app.kanosena.com`, the absolute HTTPS endpoints must use `/oauth/authorize-connector`, `/api/oauth/token` and `/api/oauth/register`. Check the requested scopes `mcp:read` and `mcp:write`. For the domain challenge, set the token from the dashboard as the Worker secret `OPENAI_APP_CHALLANGE` (upstream’s spelling) and deploy. `https://app.kanosena.com/.well-known/openai-apps-challenge` then answers with it as plain text. When the dashboard signs in, tick all three access boxes, or its scan misses the import and delete tools (10 tools in all while Discord is on and Pinterest is hidden). Check authentication and tool scans, give the [reason for each hint](#reasons-for-each-tool-hint) and resolve required findings.
- [ ] After uploading the ZIP, check that the starter prompts and all eight cases came through, that **Review details** has a place for the login, and that **Scan Tools** has been run on the live server that day. Stop if any is missing: details can’t be changed during a review without cancelling it.
- [ ] In the sign-in instructions in **Review details**, start by telling the reviewer to tick all three access boxes. Without **Allow draft saves and destination lookups** the connection is read-only and the draft case can’t pass. Only a draft saved through an assistant can be deleted, such as the one from the fifth case. The seeded weekly drafts can’t.
- [ ] Enter the login of an immediately usable, isolated fictional review account in the dashboard’s review details only. The package importer refuses credentials. Confirm the sign-in flow works without manual codes, magic links, MFA intervention or private network access. If that is unavailable, stop. Do not weaken production sign-in.
- [ ] On the day, with the reviewer login, run the eight packaged cases in ChatGPT on the web and on a phone, and in Codex. OpenAI expects a plugin to work on desktop and mobile, and refuses one whose cases fail. Record a walkthrough video in ChatGPT and provide an accessible link (`review.demo_recording_url`, required) and release notes. Check imported metadata and translations. For countries, leave out the EU, Iceland, Liechtenstein and Norway while plans aren’t available there. Approval does not publish the plugin: the owner chooses when. Obtain separate approval to submit and later to publish. Recheck hosted tool changes because scans can affect a published plugin independently of its package.

After submitting, check the dashboard and the submitting account’s email every week. To question a refusal, reply to its email.

### Claude Code and MCP Registry

- [ ] For [Claude Code](https://claude.com/docs/plugins/submit), check publisher rights, eligible account, public source, tracked plugin directory including hidden files, release README, logo, licence, validation and automatic updates. Keep private archives out of Git.
- [ ] Hold the remote-only [MCP Registry proposal](https://modelcontextprotocol.io/registry/about) until public eligibility, metadata rights, namespace control, publisher validation and server version are confirmed. Server 2.0.0, Registry schema 2025-12-11, Agent Plugins 1.0.0 and protocol negotiation are independent.
