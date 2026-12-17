# Founder feedback check-ins

Production uses the Next.js Node runtime, the existing Firebase Admin Auth and Firestore project, and Zoho SMTP. No production route reads local files. The repo's Firestore client rules deny access by default; verify those rules are deployed. Give the server identity permission to list/get Auth users and read/write the private campaign documents.

## Configuration

Use server-only production settings; never prefix these names with `NEXT_PUBLIC_`. Keep sending off until the import and preview have been reviewed.

```dotenv
FEEDBACK_CAMPAIGN_ENABLED=false
INCLUDE_UNVERIFIED=false
FEEDBACK_COOLDOWN_DAYS=14
FEEDBACK_MAX_PER_RUN=5
FEEDBACK_MAX_DAILY=25
FEEDBACK_UNSUBSCRIBE_SECRET=
CRON_SECRET=
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=
ZOHO_SMTP_HOST=smtp.zoho.eu
ZOHO_SMTP_PORT=465
ZOHO_SMTP_USER=
ZOHO_SMTP_PASS=
SENDER_EMAIL=dogus.yilmaz@turaen.com
```

Keep the existing cron secret (at least 16 characters). Use a separate random signing secret of at least 32 bytes for unsubscribe; keep it stable for old emails. Firebase service account fields can be omitted when application default credentials for the intended project are available. Use the actual Zoho region and authorized sender alias; 465 uses implicit TLS and 587 requires STARTTLS. Enable domain DKIM in Zoho and confirm its signature covers the two List-Unsubscribe headers before relying on inbox-provider one-click UI. The message itself always includes a confirmation link and reply opt-out.

## Migration and rollout

Retire the manual sender first. From a checkout containing the complete `.feedback-campaign/exclusions.txt` and `tracking.json`, with local dependencies installed and `.env.local` targeting the same Firebase project as the audit:

```powershell
node --env-file=.env.local --import tsx .\scripts\import-feedback.cjs --dry-run
node --env-file=.env.local --import tsx .\scripts\import-feedback.cjs --apply
```

Check that the first command reports the expected five non-preview sends. Dry-run performs local validation only. Apply imports durable suppressions, previous template index zero and actual send timestamps, held attempts, and recent attempts including founder previews for quota accounting. Reapplying does not count an attempt twice. Only a completed full import opens the live-send prerequisite. Back up the private ledger; never commit or upload it to the public repo.

After deployment, load `CRON_SECRET` privately into your PowerShell environment:

```powershell
Invoke-RestMethod -Method Get -Uri 'https://turaen.com/api/cron/feedback-checkin?dryRun=1' -Headers @{ Authorization = "Bearer $env:CRON_SECRET" }
```

This reports aggregate counts for the bounded scan, not the size of the entire user base. It cannot send or advance the cursor. No SMTP connection is made. When ready, the owner must separately enable `FEEDBACK_CAMPAIGN_ENABLED` in the Production environment and apply the Vercel configuration change. Non-production environments always run dry.

## Scheduling and state

`0 14 * * 2,5` runs Tuesday and Friday in the 14:00 UTC hour. This is below [Vercel Hobby's once-per-day maximum per cron](https://vercel.com/docs/cron-jobs/usage-and-pricing); Hobby start times are not minute-precise. If the project's cron quota or host does not support this, remove **only** the feedback entry from `vercel.json`. In a GitHub Actions workflow use `on.schedule` with the same five-field cron, `permissions: {}`, and a step with `CRON_SECRET` mapped from Actions secrets calling `curl --fail --silent --show-error --output /dev/null --header "Authorization: Bearer $CRON_SECRET" https://turaen.com/api/cron/feedback-checkin`. Use one scheduler, not both.

The admin-only Firestore document `feedbackCampaigns/founder-checkin-v1` stores the page cursor, UTC run lock and rolling attempt window. Subcollections `members`, `suppressed` and `attempts` use hashed email/UID identifiers. Each live run reads Firebase Auth pages, rechecks current eligibility before reserving a delivery, and resumes from its cursor on the next run, wrapping to include new signups. Failed or interrupted SMTP attempts keep both identity holds. Inspect Zoho delivery records before manually resolving a hold; never clear it just to rerun a timed-out send. SMTP acceptance is not a delivery receipt.

Caps are 1–10 per run, at most 15 attempts per rolling hour, and 1–25 per rolling day. The cooldown is 14 days by default, minimum 3. A short per-send budget and a 300 ms pause replace the local sender's 20–45 second sleep. A crash after a claim holds that user rather than replaying the message. A same-day second invocation skips. Quotas only cover this campaign.

## Opt-outs

GET on the signed link displays confirmation and does not unsubscribe a user on a link scanner's visit. POST writes permanent suppression for the email and UID. Treat signed URLs as bearer credentials: do not copy them into analytics, logs or support tickets.

For a manual Gmail or Zoho reply saying “unsubscribe”, append the address to your private `.feedback-campaign/exclusions.txt` and immediately run:

```powershell
node --env-file=.env.local --import tsx .\scripts\import-feedback.cjs --suppress-only
```

This writes suppressions without sending, importing attempts or enabling the campaign. It does not monitor your mailbox. Do not run the legacy local sender again after migration: it does not consult Firestore opt-outs.
