# Backend validation

Phase 0 started December 24, 2026. Supabase was selected for development. The development probe is deployed. Production code is unchanged.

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
