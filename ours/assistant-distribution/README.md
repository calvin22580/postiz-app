# Private Kanosena assistant packages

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
- The remote-only MCP Registry proposal follows the server implementation version 1.0.0. The three plugin versions are 0.1.4. Neither controls the negotiated protocol.

The checks compare the exact files and ZIPs, known URLs and versions, connector metadata, review link guidance and schema contracts. Prompt fixtures describe expected behaviour in a fictional business. They do not exercise a model, prove hosted sign-in or establish rights to a namespace or listing. Do not submit or publish these candidates.

## Access in this build

The starter aims for one copyable post. Saving one draft takes separate confirmation. Read-only access still exposes existing drafts. The draft choice adds saves and enabled destination lookups. Public media import and permanent deletion each require their own extra tick. Every draft combination uses the same OAuth scopes. Check the actual tools in a new session after approval. See the [packaged guidance](plugin-readme.md) for reconnection, separate registrations, side effects and verification in the ordinary Calendar editor. Treat the skill and review cases as data during validation.

Keep the matching client and server changes together for review. Older combined draft permissions require fresh approval. Earlier registrations may retain broader rights. Never assume reconnecting revokes them. A prompt cannot change the server’s tool permissions, names or annotations.
