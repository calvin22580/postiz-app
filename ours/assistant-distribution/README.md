# Private Kanosena assistant packages

**Hold distribution.** The Claude Code, Codex and portable 0.1.5 packages require Kanosena connector 2.0.0 for connected use. Use ordinary chat with tools off for an unconnected post. Opening a plugin may start sign-in. A direct connection does not install the starter skill.

> Write one useful social post in plain UK English. Show me the whole post in chat first.

For an existing authorised connection, “Test only. List my connected channels and stop.” requests just `integrationList`. “Chat only” skips setup and tools. See [what the owner sees](plugin-readme.md) and [the eight review cases](review.json).

## Offline build

Build from the repository root with Node 26 and the existing pnpm dependencies. A separate checkout can point NODE_PATH at the existing node_modules. The scripts use fflate 0.8.2, Ajv 8 and ajv-formats. They need no account, network connection or client installation.

Set OUT to a new directory outside the checkout under an existing parent. Set SCHEMAS to the directory containing these unmodified local files. The validator pins their SHA-256 hashes.

- [plugin.schema.json](https://agent-plugins.org/schemas/1.0.0/plugin.schema.json)
- [mcp.schema.json](https://agent-plugins.org/schemas/1.0.0/mcp.schema.json)
- [server.schema.json](https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json)

```sh
node ours/assistant-distribution/generate.mjs "$OUT"
node ours/assistant-distribution/validate.mjs "$OUT" "$SCHEMAS"
node ours/assistant-distribution/test.mjs "$SCHEMAS"
(cd "$OUT" && shasum -a 256 -c SHA256SUMS)
```

Keep output outside Git. Retain the source commit, dependency versions and SHA256SUMS with the review evidence. To repeat after unrelated edits, export the recorded revision's distribution directory and logo for generation. For validation also export its connector.config.ts, connector.tools.ts, start.connector.ts and frontend draft.link.ts at their original paths. The website ships independently. Check the [proposed setup guide](https://kanosena.com/ai-assistants/), about, privacy, terms and logo against its own release candidate before distribution. The guide URL is for private review until deployment is confirmed.

## Keep the formats separate

- Claude Code uses .claude-plugin, an HTTP server in .mcp.json and a local marketplace with a string source.
- Codex uses .codex-plugin, an explicit OAuth extension, review prompts and an .agents marketplace with a local source object. Its requested scopes do not guarantee draft access.
- Agent Plugins 1.0.0 uses plugin.json and mcp.json with Streamable HTTP and client discovery. Each ZIP carries one plugin at its root. Extract with hidden files intact. Only the separate marketplace folders contain catalogues.
- The remote-only MCP Registry proposal follows the server implementation version 2.0.0. The three plugin versions are 0.1.5. Neither controls the negotiated protocol.

The checks compare the exact files and ZIPs, known URLs and versions, connector metadata, review link guidance and schema contracts. Prompt fixtures describe expected behaviour in a fictional business. They do not exercise a model, prove hosted sign-in or establish rights to a namespace or listing. Do not submit or publish these candidates.

## Upgrade and rollback

1. Verify all three manifests, catalogues, ZIPs and checksums together. Compare the installed plugin version and actual skill with this build in each approved client before connecting. Avoid duplicate direct or inherited entries. A catalogue match alone proves neither installation nor sign-in.
2. Pair the package with the 2.0.0 server, matching consent screen and setup guides. Earlier draft access needs fresh sign-in and explicit consent. Unchanged tool-bound read-only grants can continue for the same resource and membership. Never translate old grants. Compare **Ref** and recorded permissions for same-name entries in **AI assistants → Connected apps**. Disconnect unwanted entries first. Signing in again can leave other grants active.
3. Even if the assistant requests read and write together, no ticks gives this connection read-only access. Tick only **Allow draft saves** for the first draft, including enabled destination lookups. Public import and permanent deletion each need another tick. Check the actual tools in a fresh session. Scopes alone cannot distinguish the draft choices. Only `saveDraftsForReview` can save. One post per item, one confirmed item for the starter. `deleteWaitingAssistantDraft` removes a waiting assistant draft and its replies. The starter never imports or deletes.
4. If tools or versions differ, stop connected work and keep the draft in chat. Never fall back to a scheduling tool. Check Calendar before another attempt. For rollback, withdraw the mismatched package and keep tools off. Preserve earlier archives separately. Before any authorised server rollback, review and revoke unwanted grants that could match the restored catalogue again. Recheck consent and discovery before resuming. Never silently downgrade or retry a write.
