# PermissionGate Agentified

PermissionGate's existing policy designer is unchanged in theme and remains usable
without the assistant. The assistant can create, configure, validate, and save local
policy drafts. Exporting downloads a policy description only; it does not enforce that
policy on an agent. Export requires a current draft version and a visitor confirmation.
Private notes and approval-message text are not included in assistant state.

## Run and test

Serve this folder with the official `serve_site.mjs` from the Open Agentic Web
`agentify-website` skill. Use that server's static-hosting headers for runtime workers and
discovery files. Configure the assistant's model in its settings; do not put provider
keys in source files or publish them.

For Cloudflare Pages, use this folder as the project root, leave the build command blank,
and set the output directory to `.`. Keep `_headers`: it enables cross-origin discovery
and applies the required restrictive CSP to the coded-tool sandbox worker.

Run the focused page-action tests from this folder:

```powershell
npm test
```

Rebuild or check `permissiongate.network.json` from `permissiongate.hocon` with the
official `build_network.mjs` script. Do not hand-edit generated network or discovery
files.
