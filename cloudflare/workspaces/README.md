# CatKeu Multi-Workspace — separate preview

## Current status

Implemented an isolated preview Worker for self-service workspace creation, using the existing CatKeu ledger UI. The production deployment and existing Danny/Sissy ledger are **not migrated**. The preview is not an upgrade to the production URL; it creates independent Google files and stores data independently. Local automated tests use simulated Google APIs and SQLite, not real Google or Cloudflare accounts. Real account tests and separate deployment are required before inviting real users.

## Isolation

- Authentication verifies Google subject and verified email using OAuth state and PKCE. A viewer does not choose storage via a request parameter. Each workspace has its own SQLite-backed Durable Object, staging, categories, subcategories, membership, and attachment metadata.
- The preview requires explicit consent to create Google files through the narrow `drive.file` scope. Each owner has one personal workspace; an account may also join other workspaces by invitation. Each new workspace provisions a Google spreadsheet and photo folder owned by that account, not Danny's Drive. No existing spreadsheet is selected or overwritten. Provisioning records resource IDs and unresolved creation attempts to avoid duplicates (an ambiguous failed creation without a discoverable file requires operator review).
- Tokens are encrypted using AES-GCM with an independent secret and workspace-specific authenticated data. All Google API access uses the selected workspace owner's token; no production service account or spreadsheet is inherited. Revoked members are blocked at the tenant, not just the invitation directory.
- Staging synchronizes through a per-workspace hourly alarm. Pending or conflicting rows are retained. The workspace chooser requires a new page context; stale tabs are rejected with HTTP 409 instead of writing into the newly selected workspace.
- The preview refuses production DB, writer, spreadsheet, service account and attachment-folder bindings. Verify the *actual database ID* independently in deployment. The preview build omits service worker registration to avoid caching the workspace-specific HTML shell; offline install behavior is not part of this preview.

## Deploy to an independent test environment only

1. In Cloudflare create a NEW Worker named `catkeu-workspace-preview`, connected to this repository's `multi-workspace-dev` branch. Do not edit or deploy the existing `catat-pengeluaran` Worker. Build command: `node cloudflare/workspaces/build-preview.mjs`; deploy command: `npx wrangler@4 deploy --config wrangler.workspace-preview.jsonc`. When provisioning bindings, verify the new D1 database `catkeu-workspace-preview-registry` is distinct and the Durable Object namespace is new. No existing production secret or database is allowed.
2. Create a separate Google Cloud OAuth web client for this preview (Google Drive API and Google Sheets API enabled). Authorized JavaScript origin: `https://catkeu-workspace-preview.setyo-danny95.workers.dev`; redirect URI: `https://catkeu-workspace-preview.setyo-danny95.workers.dev/auth/callback`. If the actual workers.dev URL differs, update APP_ORIGIN and the OAuth configuration together. Add test Google accounts to the OAuth consent audience if in Testing mode. OAuth requests `openid email profile`, then `https://www.googleapis.com/auth/drive.file` when creating the owner's files.
3. In the NEW Worker only, configure encrypted secrets `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `WORKSPACE_ENCRYPTION_KEY` (32 random bytes encoded as base64, e.g. `openssl rand -base64 32`). Never copy production credentials or send secrets in chat/Git. Keep the encryption key securely backed up; changing it without a migration makes existing stored credentials unreadable.
4. Deploy and open `/workspace`. Test with two disposable Google accounts and verify independent file ownership and distinct IDs, new transactions, photo upload/download, categories, sharing and revocation, both workspace switching and stale tab errors, hourly synchronization and token refresh. Confirm old production app still works with existing accounts and has the same deployment/bindings. If preview OAuth is in Testing, permission refresh may expire; verify publishing/consent requirements before wider rollout.
5. Only after live testing and approval, plan a separate rollout if the existing URL should also support new workspaces. Keep existing Danny/Sissy data and their current app working; no automatic migration or merge is included here.

## Local tests (no network)

```sh
npm test
node cloudflare/build.mjs
for f in cloudflare/test-*.mjs; do node "$f" || exit 1; done
node cloudflare/workspaces/test-registry.mjs
node cloudflare/workspaces/test-preview.mjs
node cloudflare/workspaces/build-preview.mjs
```

The preview test uses independent mocked accounts and files, local SQLite, OAuth code exchange, limited consent, lost creation acknowledgment recovery, private photo access, cross-workspace denial, stale tab guards, invite/revoke, refresh, CSRF and production-binding guard. It does not verify Google Cloud settings, real Cloudflare runtime behavior or Google consent with live test users.

### Connect a personal existing Google Sheet (preview only)

New workspace owners can choose a new spreadsheet or their own existing native
Google Sheet. For the existing-file option, configure Google Picker API on the
same OAuth project, create a browser API key restricted to the exact preview
origin and Google Picker API, and set `GOOGLE_PICKER_API_KEY` on the preview Worker.
The Picker gets a short-lived owner access token using `drive.file`; no refresh
token is exposed. The optional link must match the Picker-selected file.
No file is modified before the owner confirms a read-only validation result.
Only owner-editable native Google Sheets with a compatible nine-column
Pengeluaran table, or a single empty tab, are accepted. Existing rows and
creator values are retained, except missing Transaction IDs are filled on
activation. Existing formulas, invalid rows, or data below the table are rejected.
Close other spreadsheet editors during setup. The file is reserved uniquely
before attachment; a failed activation can be retried with the same sheet.
An activated workspace cannot be rebound to a different spreadsheet.
The original ledger is blocked, and additional protected ID can be supplied
as `WORKSPACE_PROTECTED_SHEET_ID` (never the production SPREADSHEET_ID binding).


### Personal workspace deletion (preview only)

Owner: Workspace → Hapus workspace pribadi → Verifikasi akun Google → type HAPUS.
A fresh, single-use five-minute proof is required, tied to the current session and
the owner's workspace. A workspace ID sent by the client is not authority. Pending
or conflicting transactions, pending attachments and incomplete receipt photo links
block deletion. The registry closes the workspace before the serialized tenant purge,
which erases its active SQL and KV storage, including encrypted tokens, and stops
the alarm. The registry removes the workspace, invites, owner membership, setup
choice, deletion proof, and owner sessions, clearing other sessions' selection.
No Google API deletion or mutation is performed; Google files remain. Category and
attachment links previously stored only on the server are no longer available.
Other workspaces' data are not deleted. Google grants may still appear in the
account's connection list; the owner may revoke them independently.

If the request fails after locking, the owner may retry with fresh verification
after ten minutes. Access remains closed; never manually remove a closing lock
after an ambiguous failure. The retry will recheck ownership, repeat the tenant
purge if necessary, then remove the registry records. Do not use an existing
production ledger for a live destructive test; use a disposable test account and
copy of a spreadsheet. Verify synced Drive rows/photos unchanged, owner sessions
invalid, other workspaces still accessible, and deleted workspace unable to
resurrect from an old setup flow. Platform backups/PITR are governed by the
provider's retention rules: this is application-level active-data deletion, not
a claim of immediate physical backup erasure. Requests involving records in
someone else's workspace need operator review after public contact is configured.
