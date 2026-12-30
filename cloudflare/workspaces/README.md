# CatKeu Multi-Workspace — development only

Status: phase 1, workspace registry and access-control prototype. **Not a deployable multi-workspace application.** The existing production Worker does not import the module. No deployment config, main branch, live D1 schema, Google credentials, spreadsheet, member account or folder is modified.

## Invariants

- Existing Danny/Sissy access and the configured legacy spreadsheet/folder remain exactly as they are, including all queued D1 changes.
- A verified Google identity uses the stable OAuth subject (not a user-supplied email or name). A server-side check against the existing allowlist routes legacy members to the existing workspace first.
- New accounts can reserve independent workspaces only after explicit consent. A pending workspace cannot access a ledger; the eventual provisioning endpoint must authenticate before any resource creation.
- The isolated registry uses a separate binding; resource IDs must be verified as belonging to the new owner, not accepted from arbitrary client input. No resource IDs or access tokens should be exposed to other users.
- Each workspace will have separate storage and an isolated write coordinator. Do not share the existing D1 rows or the existing service-account token with new workspaces. The binding identity check in the prototype is not a substitute for verifying actual Cloudflare database IDs during setup.

## Before a preview is deployed

1. Create a **separate preview Worker and new D1 registry database**, with separate URL/bindings/secrets. Keep production name, database, Durable Object, secrets, and cron untouched. Do not deploy this branch with the production wrangler configuration.
2. Implement and test Google OAuth identity/session routing with PKCE, state, account selection and per-workspace authorization. Keep legacy session fallback confined to the legacy Worker. Use a separate test OAuth client (or carefully add a preview callback without removing production callback), and an authorized test account outside Danny/Sissy. Do not use production secrets or spreadsheet as fixtures.
3. After explicit user confirmation of a new personal workspace, create a new Google Spreadsheet and folder under their own Google account via least-privilege Google Drive/Sheets authorization, verify ownership and required CatKeu schema. Store provisioning progress so retries do not create duplicate resources. Store encrypted refresh tokens per workspace, never in the browser or Git.
4. Implement isolated ledger, categories, subcategories, users and attachment metadata for each tenant; use a per-workspace SQLite-backed Durable Object with serialized transaction writes and bounded retries/alarms, or another separately tested storage design. All API operations must resolve the workspace from authenticated server membership before choosing storage; nothing may default to the Danny spreadsheet.
5. Reuse current UI, with onboarding and workspace chooser. Preserve data privacy for export/import, search, charts, attachments, sync and category renames. Add owner-managed invitations; a member in one workspace has no automatic access to another.
6. Test against two independent test accounts and two disposable Sheets/folders. Verify attempts at cross-workspace reads/writes, photo/download, import/export, forged cookie/IDs, revocation and concurrent setup; test Google token refresh, lost acknowledgement, offline sync, retry and rollback; run full existing CatKeu regression suite. Test Google OAuth availability/consent for intended external users.
7. Only after reviewing preview and obtaining go-ahead, take backup of production Sheet and D1, ensure pending synchronization/conflicts are clear, then plan rollout on same URL. Existing users must continue to resolve to the unchanged legacy storage. A failed new workspace must not prevent existing workspace operation.

## Run phase 1 tests (no network)

```sh
node cloudflare/workspaces/test-registry.mjs
npm test
node cloudflare/test-members.mjs
```

The registry prototype includes owner-idempotent reservation, pending/ready gate, duplicate resource guards, verified-identity membership checks, revocation and failure on legacy resources. It does not create Google resources or expose any new API yet. This intentionally prevents untested changes from going live.
