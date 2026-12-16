// OURS (2026-12-16): this tree has no production settlement authority,
// independent baseline fence or validated digest-pinned release pair.
// A binding name or a local approval flag cannot establish any of those.
// Replace this interlock only with the reviewed provisioning and evidence
// checks in maintenance.md. There is deliberately no deploy override.
console.error(
  'Deployment blocked. SETTLEMENT and the independent publishing hold are ' +
  'unprovisioned. Deploying this prototype would close app traffic. See maintenance.md.'
);
process.exitCode = 1;
