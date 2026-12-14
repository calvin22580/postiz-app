# Kanosena assistant packages

Build private review copies from the repository root with Node 26 and the existing pnpm dependency tree. The scripts use fflate 0.8.2 for archives, Ajv 8 and ajv-formats for validation. A separate checkout can point NODE_PATH at the existing node_modules. No account, service, build server or network connection is used.

Set OUT to a new directory outside the checkout under an existing parent. Set SCHEMAS to a directory containing these unmodified schema files. The validator pins their SHA-256 digests.

- [plugin.schema.json](https://agent-plugins.org/schemas/1.0.0/plugin.schema.json)
- [mcp.schema.json](https://agent-plugins.org/schemas/1.0.0/mcp.schema.json)
- [server.schema.json](https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json)

```sh
node ours/assistant-distribution/generate.mjs "$OUT"
node ours/assistant-distribution/validate.mjs "$OUT" "$SCHEMAS"
node ours/assistant-distribution/test.mjs "$SCHEMAS"
```

Keep output outside git. Each release contains separate Claude Code and Codex marketplaces, a portable plugin directory, three ZIPs with the plugin files at their root, a remote Registry record and checksums. Only the Codex compatibility ZIP includes OpenAI's submission metadata. The portable MCP schema leaves OAuth discovery to the client. Its ZIP is for transport between machines. Extract the directory before use.

The plugin version follows package changes. The Registry record follows the server implementation version. Update the release checks when either changes. The checks compare the packaged OAuth configuration with the connector source, verify the portable and Registry schemas, exercise rejected fixtures and check exact archive contents. They cannot establish live OAuth compatibility, directory acceptance or rights to a namespace.
