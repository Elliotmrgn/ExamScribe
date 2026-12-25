# Backend validation

Phase 0 started December 24, 2026. Supabase was selected for development. The development probe is deployed. No production deployment has been made.

## Phase 2 browser accounts

Live Google sign-in passed December 24. After the owner saved the missing web client
secret in Supabase, ExamScribe returned to Your account. An aggregate check found one
Google identity, signed in and enrolled. A 400 missing OAuth secret error means to check
the Google provider secret in Supabase even when the dashboard reports Enabled.
Never save that secret in the browser app or repository.

The development dashboard confirms Google and Email enabled, email confirmation on,
and the exact port 8123 callback saved. The default site remains localhost:3000 for
the probe. Run the server in the same network environment as the browser. A timeout
before the form loads means the local server is unreachable. After a canceled OAuth
flow the account page offers sign-in again. Chrome tests cover this retry and a
refresh-token rotation. Provider status alone does not validate a completed login.

Email registration, login, recovery, Google authorization and profile edits use Supabase
Auth and study_accounts. Google appears when Auth reports it enabled. Open the newest
email link on the requesting browser and origin. A new request replaces the PKCE verifier.
Credentials persist in localStorage and refresh on account access. Sign-out removes local
credentials even if revocation fails. Use a private browser profile on shared computers.
The enrollment flag selects local data offline. Database policies enforce remote permissions.

### Setup and release checks

1. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in the environment or ignored
   .env.phase0.local, one unquoted assignment per line. Run `py -3 tools/serve.py`.
   Only the public pair is returned by /web/cloud-config.json. The standalone desktop
   build has no account configuration. The port 3000 probe is separate.
2. Allow http://127.0.0.1:8123/web/account.html in Supabase Auth redirect URLs. For hosted
   web, allow its exact HTTPS callback and serve the same public JSON beside account.html
   with keys url and key. Keep the Google secret exclusively in provider settings.
3. Configure a Google Web client with https://epnjwcwlfgaztgnludci.supabase.co/auth/v1/callback
   as its authorized redirect URI. Enable Google in Supabase. Live email
   confirmation and password recovery still need verification with a disposable tester.
4. Run `node tests/phase2.cjs` with the local server and playwright-core available. It mocks
   provider responses. Run tests/browser.cjs and tests/distribution.cjs for regressions.
   Set BROWSER_CHANNEL=chrome to run both in Chrome.

## Phase 1 foundation complete in development

Migration 20261224191300 installed on examscribe-dev. The single verified Phase 0 tester was explicitly enrolled by Auth UUID. Its separate two probe results were left untouched. The study library starts empty. The browser app still uses IndexedDB only. No production hosting, automatic account enrollment, credential changes or library transfers occurred.

### Deployment and enrollment

- Apply supabase/migrations in timestamp order to a fresh Supabase development project. The first migration is for the isolated probe. Omit that migration on fresh production provisioning and keep the probe out of the deployed web directory. Never reapply migrations already recorded on the hosted database.
- Install all foundation migrations before enrolling anyone. The sync migration deliberately stops if study_accounts already contains data because historical rows would need cursor backfill.
- Authentication and study membership are separate. After confirming the user's identity, an administrator can run `select study_private.enroll('<verified-auth-uuid>'::uuid)` in the SQL editor. It accepts a confirmed permanent Auth account, is safe to repeat, and grants access only to that user's own data. The browser cannot call it. Do not expose study_private through the Data API or put a privileged key in the frontend.
- Only the project URL and publishable key belong in browser configuration. The Phase 0 launcher is pinned to the development project. No secrets or database passwords belong in source control.
- Signups remain enabled in Supabase Auth. An unapproved signup has no study membership. Leaked password protection is disabled and needs review before broad registration. Do not use account deletion to temporarily suspend access because foreign keys cascade.

### Device sync contract

1. Resolve membership from study_accounts. Read display_name separately from library changes. Namespace the device database by project and user ID. Do not reuse a cursor across identities. Initial cursor is zero.
2. Read the signed-in user's study_sync_heads.cursor_value as a fixed upper bound. Call `pull_study_changes(p_after, p_through, p_limit)` with the last applied cursor, that upper bound and a limit between 1 and 250 (default 100). Each row has change_id, entity and document. Require owner_id to match the signed-in account. A private trigger assigns change IDs while holding a lock on the account counter through commit.
3. Stage rows by stable composite key. Advance p_after to the last returned change_id, never by the number of rows. Keep fetching until the page is empty or the upper bound is reached. Short pages can result from the approximate 2 MiB document budget, with at least one row returned if available. Missing numbers are normal. Changes made during paging can move a row beyond the current bound. Reconcile dependencies before exposing incomplete banks or quiz history.
4. Persist each cursor with the corresponding local changes in one IndexedDB transaction. At the end of the window checkpoint the upper bound, then re-read the head. Never overwrite pending edits or advance on failure. The feed returns current rows, not every historical mutation. Soft removal uses archived banks, null draft state, null profile settings and false bookmark flags. Do not hard-delete rows behind active devices.
5. Use `publish_study_revision(p_bank,p_question,p_revision,p_content,p_expected_version)` for atomic edits. Expected version zero creates an annotation. Otherwise use the annotation version the editor loaded. Stale updates roll back the new revision. Reload and reconcile on a uniqueness or version conflict. Archived banks reject new dependent writes except historical result imports.

### Private study media

The study-images bucket is private, limited to 5 MiB per PNG or JPEG. Use the Storage API with a signed-in session. Paths take the form `<owner UUID>/<bank UUID>/<new asset UUID>.png` (also .jpg or .jpeg). Insert the bank first. Upload without upsert. Verify the bytes before referencing the path. Store stable paths in question revisions and bank metadata and cache files locally. Never persist expiring signed URLs. Clients may read their own files and upload to active owned banks. They cannot replace or delete files, preserving historical exhibits. Admin cleanup must check all historical references and use the Storage API. Storage is not included in a PostgreSQL backup.

### Verification and release scope

Run tests/phase1-foundation.sql, tests/phase1-library.sql, tests/phase1-sync.sql and tests/phase1-pagination.sql separately on development only. Each uses fixed synthetic identities and rolls back. All four passed on the deployed database. The media suite checks the bucket configuration and exercises the deployed policy expressions on a temporary table. The live network upload test used phase0-images, not study-images. The pagination fixture verifies 1,172 unique questions, a bookmark updated between pages and a byte-limited split. All nine study tables have RLS enabled.

Before release, verify recovery email, real study-image uploads, device handoff, offline conflict resolution and a full independent restore. Assess per-account storage limits and cleanup before opening access beyond the initial testers.

## Earlier Phase 1 migrations

The user reported completing the authenticated retry and image probe. Supabase showed two distinct records and operations, exactly one retry result, and zero remaining images. Storage logs showed POST 200, GET 200, GET 400 and DELETE 200, consistent with the browser checks. The interruption was injected. Real network cuts, separate-device handoff, Google OAuth, password recovery and full off-host recovery remain release checks.

Migration 20261224190334 adds study_accounts, study_banks and study_results. Membership requires explicit administrative enrollment. No probe accounts or content were copied. Clients can edit their display name and insert bank metadata and immutable results under their own identity. Results retain a logical bank ID to preserve history after deletion. Null attempts represent legacy summaries. The database currently checks array length and score bounds. The next migration below adds question revisions, drafts and archive state. Client integration remains open.

tests/phase1-foundation.sql passed with rolled-back synthetic users, including owner isolation, denied spoofing and anonymous reads, duplicate rejection and invalid score rejection. Security Advisor flagged disabled leaked password protection. Review before wider registration.

## Study library migration 20261224190703

Applied to examscribe-dev. Both tests/phase1-foundation.sql and tests/phase1-library.sql passed against the installed schema. Tests use synthetic Auth identities and roll back. All eight study tables have RLS enabled. No accounts were enrolled at that stage.

- Store chapter order, source details and cover descriptors in study_banks.metadata. Preserve the original source_key and use a stable UUID as bank_id. Archiving hides the bank in clients. It does not erase history or prevent further writes.
- Insert study_revisions in order starting at zero. Put source position, question number, choices and exhibit references in content. Never overwrite a revision. Preserve questions with missing keys. Insert the new revision before switching study_annotations.active_revision. Annotations also hold notes, collection names and review flags. Bookmarks are independent.
- Keep one study_profiles row per named exam configuration and one study_drafts row per bank. Use null settings, false marked and null draft state for removal. Keep the row version. Store the desktop session UUID as session_id and retain deadline, choice order and question revision in draft state.
- For banks, annotations, bookmarks, profiles and drafts, insert without version or owner_id. Updates must filter by the expected version and send version + 1. A zero-row response or SQLSTATE 40001 requires a fresh read and conflict handling. Do not blindly retry against a newer version.
- Call finish_study_quiz with bank UUID, session UUID, expected draft version, fixed completion timestamp, total, correct, attempts and summary. The function locks the draft, inserts one result using the session UUID and clears the draft atomically. Exact retries return the same ID. Direct result inserts remain available for historical imports. This is personal progress, not verified scoring. Validate full nested payloads in the client.
- Performance Advisor flagged two missing four-column foreign key indexes on annotations and bookmarks. Existing primary keys uniquely identify each row by the first three columns. Defer redundant indexes pending workload evidence. An unused index was also reported on the empty schema.
- Enrollment, study media policies and server-side change tracking were subsequently added in migration 20261224191300.

## Repeating Phase 0 checks

1. Stop the old Python server with Ctrl+C. It reads assets once on startup. From the repo root run `py -3 tests/phase0-server.py`, open http://localhost:3000/ and refresh.
2. Sign in with the existing approved account. Click **Test retry and private image** once. This queues one synthetic result, injects a transport failure, reopens IndexedDB, resends the same operation twice and verifies the saved content. It uploads a generated PNG to the account folder, compares downloaded bytes, checks access without a user token and checks the deletion response.
3. Expect **Retry and private image checks passed** and a count of 2 from the one-result baseline. If interrupted, sign in again before starting a new test. Every click creates a new synthetic result. Check records and object counts separately in Supabase. The browser probe stores no password or session on disk.
4. For a true network cut, set the signed-in test tab offline in browser developer tools, click **Save a synthetic quiz result** once, wait for Pending sync, then reconnect. Expect one additional result. A failed or interrupted image cleanup may require checking the private bucket manually.
5. Other open checks include Google OAuth credentials and login, password recovery, separate-host PostgreSQL and object restore, and real device handoff. The probe does not change the installed study app. Do not deploy Phase 1 based solely on simulated HTTP tests.

## Local results

Run from the repository root with Node, playwright-core and Chrome. Set PLAYWRIGHT_CORE to the absolute package directory if needed. The default browser is Edge, which exited during startup here.

~~~powershell
$env:BROWSER_CHANNEL = 'chrome'
node tests/phase0.cjs
node tests/phase0-sync.cjs
~~~

Both scripts intercept browser requests locally and use disposable contexts. The first needs the untracked Example PDFs directory. Only aggregate measurements belong in Git.

| Fixture | Playable | Bank JSON bytes | Without exhibits | Exhibits | Decoded bytes | Attempt JSON bytes |
|---|---:|---:|---:|---:|---:|---:|
| Security+ | 993 | 997538 | 887276 | 7 | 82507 | 118406 |
| CCNA | 1172 | 2414784 | 1045838 | 99 | 1024070 | 139522 |
| CySA+ | 959 | 1350029 | 884217 | 24 | 348721 | 114306 |

The actual scraper, IndexedDB save/read and book validator ran in Chrome. Attempts simulate selecting A once per playable question using buildAttempts. For 15 independent copies of this three-book set, budget about 42.3 MB of text JSON and 21.5 MB of decoded media before history, indexes and metadata. Keep images in private object storage and cache locally.

The second script transfers a synthetic bank across browser contexts, finishes a loaded practice quiz offline, retries after navigation and a lost acknowledgement, restores the result and book into a fresh database, and detects a conflicting note while retaining the pending edit. Owner separation is simulated. The mock remembers only the last operation ID per record. Its localStorage queue and full replacement restore are strictly test fixtures for empty contexts.

## Production requirements

- Keep guest data separate. Commit each change and its account-specific queue record in one IndexedDB transaction.
- Retain local numeric result IDs for backup compatibility. Add a stable UUID per completed quiz and enforce uniqueness per owner remotely. Compare revisions for mutable records. Never silently discard a stale draft.
- Keep vendor calls behind an adapter. Preserve bank-scoped question IDs and historical revisions. Test migration with two devices that both have local result 1.

## Remaining validation before choosing a host

1. Synthetic PostgreSQL sizing and candidate access policy passed. See live results below. Repeat against the eventual application schema.
2. Use a separate Supabase test project with synthetic data. Verify email confirmation, recovery and Google sign-in. Test anonymous access and two users against database and private object policies for reads, inserts, updates and deletes.
3. Repeat the browser scenarios against real authenticated requests. Include simultaneous drafts, deleted records, cold offline restart, account switching and interrupted media transfers. Test project downtime and recovery.
4. Export application tables and private objects separately. Restore into clean PostgreSQL and file storage. Compare row counts, file checksums and historical quiz reviews. Document identity mappings and access policies.
5. Revisit the free-plan pause risk before launch. If manual recovery between exam seasons is unacceptable, evaluate a host with automatic wake-up.

## Live connection probe

Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in the ignored root file .env.phase0.local. Run node --env-file=.env.phase0.local tests/phase0-connect.mjs with Node 22+. This reads Auth settings only. The first workspace run failed at DNS resolution, before key validation.

## Live PostgreSQL checks, December 24, 2026

The Supabase connector confirmed that the local URL and publishable key match examscribe-dev (PostgreSQL 17, us-east-2). This does not verify a client login. Local DNS still prevented the Auth settings probe.

Each SQL fixture uses temporary tables and rollback. The public schema had no tables before or after the tests.

| Fixture | Question bytes incl. indexes | Result bytes incl. indexes |
| --- | ---: | ---: |
| tests/phase0-sizing.sql | 3,547,136 | 106,496 |
| tests/phase0-sizing-varied.sql | 3,547,136 | 131,072 |

Both use 3,123 synthetic question rows and 100 quizzes of 30 attempts. The second varies question references, revisions, chapters and answer choices. Fifteen times the second footprint gives about 55.2 MB, excluding exhibits, other tables and operational overhead. Treat this as a sizing scenario only.

tests/phase0-access.sql passed on the hosted database. Two synthetic JWT subjects under the authenticated role tested owner writes, blocked cross-owner reads, inserts, updates and deletes, and revision checks. Anonymous reads returned no rows. The original row remained intact. This tests a candidate policy only. Real sign-in, API grants, object permissions, network sync and independent restore remain open.

## Development migration 20261224171840

Applied phase0_sync_probe to examscribe-dev only. The public schema now has phase0_testers and phase0_records. The phase0-images bucket is private, limited to PNG/JPEG up to 2 MiB per object. Use paths starting with the authenticated user UUID and a slash. Approve test users by inserting their verified Auth UUID into phase0_testers using the dashboard. Client accounts cannot enroll themselves. This restricts data access, not account creation.

The probe uses immutable records. Clients send kind, stable record_id, next revision, operation_id and JSON object payload without owner_id. On a uniqueness error read back the operation ID and compare the full proposed record before acknowledging a retry. A different operation at the same revision is a conflict. Clients must enforce contiguous revisions for this experiment. Keep exhibits out of the 2 MiB JSON limit. This append-only experiment needs retention and quota controls before production.

tests/phase0-live.sql passed using simulated JWT claims against the deployed policies. Verified no users, testers or records remained. Security advisor reported no findings. Pending real email/Google login, Storage API tests, end-to-end client sync and independent recovery.

## Phase 0 email client

Dashboard inspection found email signups and confirmation enabled, anonymous sign-ins off, Google disabled and the default site URL http://localhost:3000 with no other redirects. No settings changed.

From the repository root run `py -3 tests/phase0-server.py` (Python standard library only) or, with Node 24.2+, `node --env-file=.env.phase0.local tests/phase0-server.mjs` and visit http://localhost:3000/ on the same computer. Use a Supabase project team email for default mail delivery. Confirm the link locally, then sign in. After tester approval sign in again and save one synthetic result. Check the count in a separate browser profile. This app keeps tokens in memory only. Close the tab and stop the server with Ctrl+C when finished.

node --env-file=.env.phase0.local tests/phase0-client.cjs passed with Chrome and PLAYWRIGHT_CORE set. It mocks both HTTP routes and Supabase responses. Live DNS and loopback access failed in the workspace. No client authentication has been verified yet.

## Live email test, December 24, 2026

One confirmed email account was enrolled. The user confirmed the client count after signing in and saving. An independent database query found exactly one result for the approved owner with revision 1, synthetic true, total 1 and correct 1. Retain it for the second-browser read test. This supersedes the earlier pending email and client-write status. Google sign-in, independent browser reads, live offline replay, private media and recovery remain unverified.

## Independent browser read, December 24, 2026

The user confirmed that a fresh private browser session showed one result after signing in. A follow-up database query still found exactly one matching synthetic result for the same owner. Cross-browser persistence passed for the standalone probe. Next test offline replay against the live backend, including a lost acknowledgement and duplicate prevention. Separate physical devices and the main application remain untested.


## Offline and recovery checks, December 24

- tests/phase0-cold.cjs launches a fresh Chrome profile, imports a synthetic question, stops the server, restarts Chrome offline and verifies a quiz score after navigation. Passed. The long sandbox temp path failed cache installation, so this test creates and removes a short ignored profile under tests.
- tests/phase0-sync.cjs now includes real JSON export, restore into a fresh browser with PNG and answer history, and rejection of duplicate IDs without overwriting good data. Passed. The remote endpoint is simulated.
- tests/phase0-client.cjs exercises the development client against simulated HTTP including disconnection, reconnect, account switching, lost response, duplicate reconciliation, mismatched readback retention, and image transfer. Passed. The queue stores synthetic records only, isolated by user ID. Production will need atomic study writes, token renewal and bounded retries.
- tests/phase0-recovery.sql passed against development PostgreSQL. It rejected a repeated operation, restored three rows exactly into a temporary table, and tested the deployed image policy expressions against a disposable table. It never modifies Storage metadata. All synthetic rows rolled back.
- Separately, one existing synthetic result without its owner ID was exported through the connector and reimported into a temporary plain table in another transaction. Fields matched exactly. This is not a full disaster recovery exercise. The project retained one account, one tester, one result and no images.

Run the two original browser scripts above plus `node tests/phase0-cold.cjs` and `node --env-file=.env.phase0.local tests/phase0-client.cjs`. Repeat analytics, adaptive and asset checks with `node tests/analytics.mjs`, `node tests/adaptive.mjs` and `py -3 desktop/build.py --check`.

## Backend Phase 3

IndexedDB v4 keeps the original keys and adds a changes store keyed by entity and local ID. Account upgrades queue existing rows. Guest libraries never queue uploads. Each edit replaces the pending operation UUID while preserving the record UUID. Deletions retain markers. Read bounded snapshots with pendingChanges and acknowledge only after remote verification. JSON backups omit sessions and sync bookkeeping. Full restore replaces local data and queues changes. No network sync is active in this phase.

Run node tests/phase3.cjs with tools/serve.py. Chrome passed the v3 upgrade, guest copy cancellation, transactional rollback, offline editing, stale acknowledgement, deletion with retained history and account isolation. Phase 2, browser and distribution suites also passed.

## Backend Phase 4 development checkpoint

Migration 20261225024743 adds save_study_library as an authenticated invoker. The SQL rollback suite tests immutable revision insertion, retry, changed notes, stale versions and archival. Run tests/phase4.sql against development. Chrome tests/phase4.cjs exercises two isolated databases against simulated HTTP including image readback, lost replies and concurrent edits.

Use App tools > Sync books now on each signed-in browser. Confirm the account and use authorized materials only. The client scans ordered bank metadata in pages, skips incomplete staging rows and downloads changed revisions and annotations. It verifies the bank version again before committing locally. The cursor feed remains available for incremental sync. Image names use a content-derived UUID-shaped key per bank. Only private Storage paths enter cloud records. Local copies embed exhibits for offline study. No raw PDF is uploaded.

A failure leaves unacknowledged changes pending. Other books may have completed already. Reopen the dashboard before retrying. Independent imports of the same source, concurrent edits, or stale restores can conflict. Keep backups from both devices. There is no automatic merge. A large book can exceed the single RPC request or timeout budget. Interrupted writes can leave staging rows or unreferenced images. Archiving retains historical media. Do not treat this as a backup service.

For the live check restart tools/serve.py and open http://127.0.0.1:8123/tests/phase4.html in the signed-in browser. Run library check writes a single synthetic sample to examscribe-dev, verifies the PNG and question, and archives the bank. It skips all user books. The server permits only this specific test HTML under tests.

## Phase 4 live verification

The browser returned to Your account and the authenticated Phase 4 check passed. Private image and question readback matched. The test archived its synthetic bank. This does not verify two physical devices.

## Backend Phase 5

Manual sync now pulls completed history by result UUID and preserves local numeric keys. New quiz sessions supply stable result IDs. Existing history uses ledger UUIDs. Server results are append-only. Restoring a backup does not erase cloud history. Profile and bookmark sync compares each entry against its last acknowledged value and checks remote versions. Simultaneous edits to one profile stop sync rather than choosing a winner. The client currently scans all history in pages. The live SQL rollback suite tests/phase5.sql and Chrome's simulated two-device tests/phase4.cjs passed. Real device progress transfer is still unverified.

## Backend Phase 6

Manual sync compares the saved draft with the local and remote copies before applying changes. Identical edits converge. Independent edits to the same quiz stop sync. Moving an answer or bookmark across devices invalidates stale open quiz tabs. Each draft retains its absolute deadline, session UUID, flags, answers, question revisions and choice order. Completed results sync first. If a network interruption leaves a completed session in the draft table, a retry clears it. The result and remote draft writes are separate requests. Verify on physical devices before release. Chrome handoff simulation in tests/phase4.cjs and the hosted rollback suite tests/phase6.sql passed.

## Backend Phase 7

Signed-in dashboard status reports pending local records, offline state and the last successful manual sync on this device. No automatic uploads. Chrome verified reconnect, sync, results and timestamp display, account flows, study regressions and offline launch.

## Backend Phase 8 packaging

The development ZIP has been tested locally. No public URL, production project, paid service or hosting account has been created. The site is static. The ZIP root contains index.html, not a web subfolder. The bundle contains the public project URL and publishable key. Never publish the repository root, development probes, local server, sample PDFs or environment files.

1. Choose an authorized HTTPS origin dedicated to the study app. For production, use an explicitly designated project and apply the study migrations in order, excluding the Phase 0 probe. Review enrollment, Storage limits and Auth settings before allowing signups.
2. Provide SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY as build environment variables. Run `py -3 desktop/build_web.py` without --dev. The output is bins/ExamScribe-web.zip. Publish its extracted contents only. Serve JavaScript modules with JavaScript MIME types and the OCR .gz asset as a file. Revalidate sw.js, assets.js, HTML and cloud-config.json on updates. Do not rewrite missing files to HTML.
3. Set Auth Site URL to the final HTTPS site and allow the exact account.html callback. Use the Supabase project's Auth callback in the Google web client. Keep the secret in Supabase. Retain the previous static artifact for rollback and avoid switching projects on the same origin without signing out first.
4. Verify real email confirmation, recovery, Google login and access isolation. Use a disposable enrolled account to sync one synthetic book and a timed quiz on two physical devices, complete it offline, reconnect and verify one result. Back up existing local data before migrating origins. Browser data on 127.0.0.1 will not automatically move to a hosted domain.
5. For rollback, restore the prior static build and preserve local data. Do not drop tables, remove historical media or clear browser storage. Older bundles may not read a newer IndexedDB schema.

The package test rejects a secret-style key, checks ZIP integrity and public config fields, then runs simulated sign-in, installation, OCR and offline quiz tests from the extracted root. It does not verify a hosting provider or live recovery.
