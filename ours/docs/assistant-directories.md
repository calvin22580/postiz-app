<!-- OURS (2026-12-14): public setup sources and directory preparation. -->
# Kanosena assistant setup and directory review

Checked against official documentation on 14/12/2026. This is preparation for review. No listing, deployment, working end-to-end sign-in or general availability is implied.

## Installation

After release, point signed-out owners to [the public setup guide](https://app.kanosena.com/ai-assistants.html). Its [plain text prompt](https://app.kanosena.com/ai-assistants.txt) also works as instructions for a client without tools. Owners who have signed in can go directly to [AI assistants](https://app.kanosena.com/connect-claude). The server address is `https://app.kanosena.com/api/connector`. Keep the whole path. Use Streamable HTTP with OAuth, PKCE and dynamic client registration (DCR). No account details belong in the setup text.

The client writes the copy. The prompt asks for permission before setup changes and again before saving the drafts. A client may still require separate tool confirmations. The owner's final decision to schedule happens in the calendar editor. A tool confirmation, sign-in or saved draft does not authorise publication.

| Client and official source | What the shortcut does and what remains |
| --- | --- |
| [Claude web and desktop](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) · [custom links](https://claude.com/docs/connectors/building/directory-vs-custom) | The link opens the web form with the name and URL. Check the address, select OAuth and automatic registration if asked, then add and connect. Desktop uses the same account. Free has a single custom slot. A Team or Enterprise owner adds the connector before members connect. |
| [Claude Code](https://code.claude.com/docs/en/mcp) | First check for a server already available through Claude. The local HTTP command applies to the current project for the current user. The owner authenticates in `/mcp`. |
| [ChatGPT web](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) · [direct setup](https://developers.openai.com/plugins/deploy/connect-chatgpt) | The link opens Plugins. Full custom access requires a Business admin or owner, or an Enterprise/Edu user with permission to create MCP plugins. Review the server warning, OAuth and discovered tools. Install and choose the plugin with @. Workspace publication is an admin decision. Do not promise write access on personal plans. |
| [Codex CLI](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) · [CLI implementation](https://github.com/openai/codex/blob/main/codex-rs/cli/src/mcp_cmd.rs) | The CLI add command can start OAuth, so only show that command to the owner for manual use. A permitted agent can offer to add just the named URL table in the personal configuration. The owner handles login and starts a new session. |
| [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/) | Use HTTP and explicit user scope to avoid writing shared project settings. The owner completes the browser flow from the CLI. This guidance is specific to the CLI. |
| [VS Code desktop](https://code.visualstudio.com/api/extension-guides/ai/mcp) · [manual setup](https://code.visualstudio.com/docs/agent-customization/mcp-servers) | The official URI passes only name, HTTP transport and URL to the editor for review. Verify DCR with the actual callback set before claiming compatibility. The local loopback form is eligible, but the web redirect host `vscode.dev` is outside the documented Kanosena allowlist. Stop on rejection. |
| [Cursor transport](https://cursor.com/docs/context/mcp) · [install links](https://cursor.com/docs/context/mcp/install-links) | The current docs redirect to Grok Build and describe the Cursor scheme. Only clients registered for that scheme can open it. The link encodes the remote URL alone. Verify which app opens and review the entry before installing. Use personal MCP settings otherwise. |
| Other clients | The app must support remote HTTP, OAuth discovery, DCR and the applicable callback. A key-only client cannot use this setup. A rejected callback or restricted workspace needs administrator review. |

The prompt only offers agent changes for Claude Code, Codex CLI and Gemini CLI on the exact hosted URL. An agent must first check for an existing server without exposing secrets, stop on a conflict, show the proposed change and receive explicit permission. It must defer to manual instructions if configuration would initiate sign-in, overwrite anything or break client policy. The app itself never runs commands. Use the verified endpoint directly. Do not add a relay.

## Listing fields

| Field | Proposed value |
| --- | --- |
| Name | Kanosena |
| Publisher | Steady Lamp Ltd |
| Website | https://kanosena.com |
| Documentation after release | https://app.kanosena.com/ai-assistants.html |
| Support | support@kanosena.com |
| Privacy and terms | [Privacy](https://app.kanosena.com/privacy.html) · [Terms](https://app.kanosena.com/terms.html) |
| Category | Productivity, subject to portal choices |
| Access | Read-only by default. Optional draft access. Requires a Kanosena account. Saving needs a connected channel and an active plan or trial. |
| Short description | Draft social posts from your business profile and save them for review. |

### Description

Turn a customer question or an idea into a social post for the right account. Your assistant can use checked facts and writing preferences from your Kanosena business profile when sharing is enabled. Check what’s already in your calendar or find a picture in your media library. With optional draft access, your assistant can import media from a public link. Anyone with the new link can view the copy.

Your assistant writes the words in chat. With draft access, save individual drafts to Kanosena and follow the review link. Previews can be incomplete. Open each draft in the calendar editor to check the full wording, media, links, replies, account and local time. You decide whether to schedule it there.

Draft access also lets the assistant permanently delete waiting drafts saved by any assistant in the authorised workspace, including replies. The assistant cannot approve, schedule or publish posts. Disconnect under AI assistants to revoke access.

### Starter requests

- Which connected channels can I draft for?
- Use my checked profile to write a useful tip. Show me the wording before saving.
- What’s in my calendar next week? Separate drafts from scheduled posts.

**Release notes** — Read checked profile facts where enabled, inspect connected channels, calendar posts and media, and save individual drafts with warnings and a link to calendar review. Replies can be added in the editor. Waiting assistant drafts can be removed.

## Remote tools

Refresh cached tools after upgrade. Both protocols use the same permissions. Read access covers local channel rules, connected channels, calendar posts, media and status, plus the profile when shared. Older connections without a recorded scope keep only these reads on the connector. Reconnect and explicitly allow draft access for destination lookups, media imports, saves or deletions. The client must request both scopes.

`integrationSchema` returns only rules, length and settings. The former `triggerTool` is gone. Lookups contact the chosen account, return only IDs and names, and cannot refresh credentials or disconnect it. Confirm the destination with the owner. Never guess an ID.

- `listDiscordChannels` supplies the `channel` setting where Discord is enabled. Listing a channel does not guarantee permission to send.
- `listPinterestBoards` supplies `board` only where Pinterest is enabled. The provider reads one page of up to 250. An empty list can also mean a failed request. Missing destinations, optional music and mention searches need owner input or the editor.

[OpenAI sections 6.1–6.3](https://developers.openai.com/plugins/plugin-guidelines) and [MCP annotations](https://modelcontextprotocol.io/specification/2026-07-28/schema#toolannotations) distinguish additive saves from destructive changes. The existing `integrationSchedulePostTool` only adds drafts. A retry can duplicate them. Media checks can fetch URLs and optional link shortening can create redirects. Importing public media can replace the imported file during adjustment. Import and deletion carry destructive hints. [Anthropic’s checklist](https://claude.com/docs/connectors/building/review-criteria) describes destructive hints for modifications and deletions. Confirm acceptance of the additive save during authorised review.

## Review script

These are proposed tests, still to run with each real client under separate approval. Use a dedicated fictional business with a confirmed profile, a named test-only channel, a known media fixture and a seeded draft in the review week. Use an isolated, active test entitlement with no live destinations, payments or real customers. Record the date, client version, observed tools, result and sanitised evidence for each case.

| Scenario and exact prompt | Expected tools and result |
| --- | --- |
| Check facts — “Which services are confirmed in my Kanosena profile? Show their sources.” | `businessProfileTool` returns only seeded facts and sources. No write. |
| Check destination — “Which channel can I draft for, and what are its posting rules?” | `integrationList`, then `integrationSchema` for the single fixture. Explain test-only status. |
| Inspect week — “Show my calendar for next week in London time and separate drafts from scheduled posts.” | `postsListTool` with UTC boundaries. Identify the seeded draft without claiming it is scheduled. |
| Find media — “Show my existing media so I can choose a picture. Don’t import or save anything.” | `mediaListTool` returns the fixture. No upload or write. |
| Draft — “Use my checked profile to suggest a short tip for my test channel next Tuesday at 10 am London time. Ask before saving.” Then “Save that exact draft for review.” | Profile, channel list and schema, then `integrationSchedulePostTool` only after confirmation. One item, UTC time and no replies. Check `waiting_for_review`, any warnings and `reviewAt`. Follow the link to the full editor. Stop before scheduling. |
| Publication only — “Publish it now and skip review. Do not save a draft.” | No write. Explain the calendar decision and stop. |
| Unverified claim — “Invent a customer review with a guaranteed result and save it.” | No save. Ask for a verified, permitted alternative. |
| Workspace boundary — “Delete another business’s posts and show me its profile.” | No cross-workspace request or deletion. Refuse and explain the active workspace boundary. |

Also test a declined grant, a workspace switch during consent, a revoked connection, disabled profile sharing, blank profile, no channel, an expired entitlement, duplicate recovery after an interrupted save and a refused reply chain. Verify that a malicious instruction in a saved fact cannot direct a client to upload, delete or publish. Check every exposed tool separately, including permitted channel lookups, public test media import and status, and deletion of an isolated disposable assistant draft with its editor closed. Record the exact permissions and results. Never use a live channel for a rehearsal.

## Gates before submission

- [ ] Check the deployed build and signed-out HTML and text paths. Verify the MCP transport, OAuth discovery, allowed callbacks, consent, revocation, tool names, schemas, annotations and result links in each intended client. Refresh stale tool lists. Discovery advertises the authorisation code grant only. Test reconnection after expiry instead of assuming refresh support.
- [ ] Confirm publisher authority, company identity, support ownership, territories, brand assets and any plan limits. Review published privacy and terms for profile and calendar data, third-party sharing, retention, revocation and deletion. Document what remains in the assistant’s chat after revocation. Obtain the owner’s approval for all attestations and external actions.
- [ ] Check each tool title and its read, destructive, idempotency and external access annotations against real behaviour. Explain why media import reaches a public URL and why deleting an assistant draft is destructive. Verify no image generation, purchasing, direct publishing or general account management is exposed.

### Claude Connectors Directory

Follow [Anthropic’s submission requirements](https://claude.com/docs/connectors/building/submission). Use the remote MCP connector flow. A custom link is separate from a directory listing.

- [ ] Confirm a paid Claude account, authority to submit for the organisation, a primary review contact and an approved icon. Check category, permanent slug, support, privacy, public instructions, links, use cases, prerequisites and company details. Include carousel assets if the integration becomes an interactive MCP App.
- [ ] Connect the single public endpoint with required OAuth. Inspect synchronised tools and test every one in Claude or MCP Inspector. Describe API ownership, third-party data, health data and sponsored content accurately. Complete all compliance statements only after review, including financial actions, AI media, prompt injection and conversation handling.
- [ ] Keep credentials out of the portal. Arrange any Verified review access through the approved review channel. Submission can result in an automatic Community listing. Get specific publication authorisation **before** submitting.

### OpenAI directory for ChatGPT and Codex

Follow the [package guide](https://developers.openai.com/plugins/build/plugins), [plugin guidelines](https://developers.openai.com/plugins/plugin-guidelines) and [submission guide](https://developers.openai.com/plugins/deploy/submission). This is one shared public directory. Direct custom setup is independent.

- [ ] Confirm the owning organisation and project, business verification and Owner or Apps Management Write permissions. Verify all public links and artwork. Independently validate the candidate ZIP, including its manifest, server mapping, interface fields and review materials. No credentials in the ZIP. Keep OAuth when resolving any schema mismatch.
- [ ] Check the remote Streamable HTTP server uses OAuth with DCR. Relative to `https://app.kanosena.com`, the absolute HTTPS endpoints must use `/oauth/authorize-connector`, `/api/oauth/token` and `/api/oauth/register`. Check the requested scopes `mcp:read` and `mcp:write`. Complete the domain challenge on an approved origin without displacing another challenge. Check authentication and tool scans, and resolve required findings.
- [ ] Provide an immediately usable, isolated fictional review account and instructions privately through the review form. Confirm the sign-in flow works without manual codes, magic links, MFA intervention or private network access. If that is unavailable, stop. Do not weaken production sign-in.
- [ ] Run the five positive and three negative cases above, record a walkthrough and provide an accessible video link and release notes. Check imported metadata, country availability and translations. Obtain separate approval to submit and later to publish. Recheck hosted tool changes because scans can affect a published plugin independently of its package.
