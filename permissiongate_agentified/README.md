# PermissionGate Agentified

PermissionGate helps you design and review draft permissions for AI actions. Use the
designer or the optional assistant to create a workflow, configure its actions, check the
draft, and save it in the browser.

## What it does

- Creates and validates AI action-permission policy drafts.
- Saves drafts locally in the browser.
- Exports a policy description as a JSON file after visitor confirmation.
- Imports PermissionGate policy JSON as a new editable draft, without overwriting saved workflows.
- Keeps private notes and approval-message text out of the assistant's state.

An exported file describes a policy; it does not install or enforce that policy on a live
agent. Review the draft and export before using it elsewhere. The site remains usable
without the assistant.

## Use it on your device

After the site is deployed, open its HTTPS address in a current desktop or mobile browser.
There is nothing to install. To use the assistant, choose a model provider and configure
your key in the assistant's AI model settings. Provider usage may incur charges. Never put
API keys in this repository.

## Run locally

You need Node.js with npm. In PowerShell, open this folder and run:

```powershell
npx wrangler pages dev .
```

On its first run, `npx` may ask to download Wrangler. Open the local URL printed in the
terminal (usually `http://localhost:8788`). Keep the terminal running while you use the
site. The local URL is for this computer; use the deployed HTTPS address on phones or
other devices.

On Windows, you can instead double-click `run-local.bat` in this folder. It starts the
same local server and may download Wrangler on its first run; keep the window open while
using the site.

## Test

From this folder, run:

```powershell
npm test
```

## Deploy with Cloudflare Pages

Connect this repository to Cloudflare Pages with the repository root as the project root.
Choose no framework preset, leave the build command blank, and set the build output
directory to `.`. Keep the `_headers` file: it enables cross-origin discovery and applies
the restrictive Content Security Policy required by the coded-tool sandbox worker.

This is a static browser app. It does not enforce exported policies or provide a public
MCP server; those require separate infrastructure.
