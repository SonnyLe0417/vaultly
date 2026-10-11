# Vaultly

Vaultly stores private receipts and user-entered warranty dates. Its optional GPT-6 Luna scan suggests merchant, item summary, USD total, and purchase date for review before saving. Scheduled warranty reminders are not implemented.

## Local development

Requires Node.js 24.14.1. Run `npm ci`, then `npm start` and open http://localhost:3000. Authentication and receipt storage use Supabase project `tmhqnurgdlanqicfclvq`. The browser uses only its publishable key. The server uses a separate Supabase secret exclusively for scan quota functions.

The server reads `.env.local`; existing process environment variables take precedence. `.env.example` lists supported variables. Set `SCAN_ENABLED=true` and supply `OPENAI_API_KEY` and `SUPABASE_SECRET_KEY` privately. Any verified, non-anonymous account can scan while scanning is enabled. Never commit or paste secrets in chat. The separate hosted OpenAI key is staged in ignored `.env.beta.local`; the app does not load that file automatically. Both setup keys were created with three-day lifetimes, so verify access before testing or deployment and rotate through the secure Platform setup flow.

Manual receipt entry remains available when scanning is disabled, keys are missing, quota storage is unavailable, or a scan fails. Clicking Scan sends the selected file to OpenAI. `store:false` disables response storage but is not a promise that all provider retention is eliminated.

## Scanning contract

`POST /api/receipts/scan` requires `Authorization: Bearer <Supabase access token>` and multipart form data containing exactly one `file`. It accepts JPEG, PNG, WebP, and unencrypted PDFs up to 10 MB; images are limited to 20 megapixels and PDFs to three pages. User identity is verified by Supabase Auth; every verified, non-anonymous account is eligible, subject to the shared quotas.

The JSON success response contains `draft` (merchant, item, total, tax, savings, purchased_on, currency, category, line_items, warnings), `remaining`, `reset_at`, and `request_id`. Each line item has a name and nullable quantity, unit_price, and line_total. Uncertain fields are null. Currency outside confirmed USD clears all monetary suggestions and requires manual USD confirmation. Error responses contain a sanitized `error.code`, `error.message`, and request ID, with reset metadata for quotas. Warranty and return dates are user-confirmed. Receipt bytes and drafts are never stored by the scan endpoint.

Saved receipts can be edited without uploading a replacement file. Updates use the current session token and filter by receipt ID and owner; Supabase ownership policies remain authoritative. New item details and categories are optional, and old receipts remain unchanged. Apply `supabase/migrations/20261011043237_receipt_details_and_deadlines.sql` after initial schema setup. Item totals prefer recorded line totals; when only unit price and quantity are present, the displayed calculated total uses exact cents. Item amounts never change final spending automatically.

The Reminders tab and Overview show confirmed return and warranty deadlines within separately configurable windows (30 calendar days by default), highlighting the next seven days. These are in-app reminders when Vaultly is open; no email or background notification service is configured. Past return deadlines remain marked on receipt details. `node scripts/evaluate-receipt-details.cjs` verifies the extended extraction using six synthetic cases and the same persistent 50-call/$1 ledger. Summary results are stored in `verification/receipt-details-summary.json`.

The additive migration in `supabase/migrations` creates server-only quota tables/functions without changing receipt storage or ownership policies. Limits are 10 submitted scans per user and 100 app-wide per UTC day, one active scan per user, and three app-wide. Leases expire after 90 seconds. Requests invalidated before OpenAI submission are released; submitted failures count. A server crash between reservation and submission conservatively retains a count until the next day. Quota reservations are serialized through a PostgreSQL advisory transaction lock. No fallback to memory limits is allowed.

## Spending, tax, and savings

The overview calculates total USD spending (final amounts, tax included), receipt count, recorded sales tax, recorded discounts/coupons, spending this month, and a breakdown by purchase month. Decimal amounts are summed in integer cents. Receipt loading is paginated so totals include every saved receipt in the signed-in account.

Luna suggests clearly printed tax and discount savings in addition to the final total. Review/edit these optional fields before saving. Tax is included in the final amount; savings are already applied, so neither is added to or subtracted from spending again. Tax cannot exceed the total. Foreign/uncertain currency clears all suggested monetary fields. Missing tax/savings remain null, including on older receipts; enter zero only when confirmed. Each summary shows how many receipts have recorded tax/savings, rather than presenting missing values as zero. These figures summarize receipt amounts; they do not calculate tax obligations or deductions.

## Personalization

Use **Personalize** in the header to name your vault, choose initials/an icon/a private cropped photo, preview one of four themes in light/dark/device mode, reorder or hide all nine Overview blocks, manage categories, and set separate return/warranty reminder windows. Preferences use explicit Save/Cancel; category actions save individually. Changing settings preserves the open receipt editor and selected file. Archived categories remain on existing receipts and can be restored; Luna's fixed built-in suggestions map to stable category keys after scanning. Custom category names are never sent to OpenAI.

Apply `supabase/migrations/20261011155115_vault_personalization.sql` after the existing migrations. It backfills owner-specific built-ins and receipt category IDs, preserves the legacy category field for older clients, creates owner-only preference/category policies, serializes the 50-active-category limit, and creates a private `avatars` bucket accepting WebP up to 512 KB. Future accounts initialize with the authenticated, invoker-only `initialize_vault()` RPC. Preference updates compare revisions; stale writes require canceling and reopening settings. Photos accept JPEG/PNG/WebP up to 5 MB and 20 megapixels, crop to 512×512, and re-encode to remove original metadata. Signed avatar URLs renew while the app is open. Photo replacements delete the old file after the preference save succeeds; failed-save uploads are cleaned up. Failed cleanup retries when settings reopen in the same session.

Settings reload on login, page reload, app focus, and opening the drawer. Without available settings storage, receipt entry retains built-in categories and default appearance. Browser writes use the verified current session token; account changes discard the drawer and appearance preview. Only in-app reminders are supported. Existing scan beta eligibility and quotas are unchanged.

`npm run test:browser` also runs personalization scenarios: all eight theme combinations and text contrast, mobile/reduced-motion support, draft preservation, preference errors/revision conflicts, photo encoding/cleanup, category matching/archiving, dashboard customization, persistence, and account isolation. No live OpenAI requests are made.

## Test commands

- `npm test`: currency aggregation, server validation, authenticated routing, secret-file access, and error-handling tests with mocked upstream services.
- `npm run test:browser`: headless Edge checks of the real app with mocked auth/storage and scanning. Requires Microsoft Edge; these tests use synthetic receipts and do not touch user data.
- `npm run check:openai`: authentication and configured model visibility without inference.
- `npm run fixtures`: generates 20 labeled synthetic images and PDFs.
- `npm run evaluate:scans`: live GPT-6 Luna extraction evaluation using the beta key. The persistent ledger in ignored `output/extraction-report.json` caps the run at 50 calls and $1 estimated usage, reserving $0.02 before each call. Unknown failed usage retains its reservation. It stops on provider failure, with no automatic retry; use `-- --retry-failed` only for an intentional retry under the same ledger.

The synthetic gate requires 95% exact accuracy on clearly readable merchant, total, and date fields, all expected ambiguity/currency warnings, and correct item summaries. Passing synthetic tests does not establish accuracy on all real-world receipts. Do not invite testers until deployed authentication, scan, review, save, and ownership checks also pass.

## Render beta deployment

The private source repository is https://github.com/SonnyLe0417/vaultly. `render.yaml` provisions a free Node web service with `npm ci && npm test`, `npm start`, Node 24.14.1, and `/healthz`. The service binds `0.0.0.0:$PORT`. Auto-deploy is off and scanning starts disabled.

Connect Render to the private GitHub repository, deploy the Blueprint, and supply the separate hosted OpenAI key and Supabase server secret via Render environment secrets. Set `SCAN_ENABLED=true` to allow all verified accounts to scan. Never put secrets in the Blueprint. In Supabase Authentication URL Configuration, use the deployed HTTPS Site URL and allow both the deployed origin and localhost callbacks. The first free-tier request after 15 idle minutes may take about a minute to wake the service; show this expectation to testers.

The configured beta service is https://vaultly-wnsq.onrender.com. Supabase allows this origin and http://localhost:3000. Hosted release checks must still pass before inviting testers.

To stop scanning, set `SCAN_ENABLED=false` and use Render's **Save and deploy** option, or save and deploy the latest commit. A service restart preserves the previous deployment's environment values and does not apply newly saved variables. Manual receipts remain available. Roll back to a previously tested Render deploy if necessary; the additive migration may remain. Check logs for sanitized statuses, duration, token usage, and estimated cost. Do not log receipts, extracted fields, tokens, or keys.
