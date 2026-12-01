# DormPay — Student payment page

A public page with no login, where residents pay the monthly dormitory fee with an ABA PayWay KHQR.

1. The resident chooses their **Room** and **Month**, types their **Name**, and chooses their **Grade** and **School**.
2. The server creates a one-time KHQR for exactly the monthly fee and saves it in `payway_transactions` as `pending`.
3. The resident scans it with any KHQR banking app and pays.
4. While the QR is shown, the page checks the payment every few seconds. Once PayWay reports `APPROVED`, the payment is saved in `payment_submissions` as `approved` and a receipt is shown. It appears right away in the admin app (`../admin`).

A payment is only ever confirmed by asking PayWay (Check Transaction), never by trusting a request body. It is also recorded when the page was closed too early, by any of these:

- the PayWay callback `/api/payway/callback` (needs a public https `APP_URL`),
- the daily job `/api/cron/sync-payments` (Vercel Cron, see `vercel.json`),
- the admin's **Payments → Unconfirmed QRs → Check with ABA** button, which calls `/api/payway/recheck`.

If the amount received differs from the fee, the payment is saved as `pending` for the office to review.

## Run locally

The database is set up by the admin app's migrations (`../admin/supabase/migrations`). Apply those first.

```bash
cp .env.example .env.local   # fill it in (all values are server-only)
npm install
npm run dev
```

On localhost, PayWay cannot call the callback, so only the page's own checking is used. That is enough.

**Testing without paying:** set `PAYMENT_TEST_MODE=true` in `.env.local`. The QR screen then shows a **Simulate payment** button, which records the QR as paid and marks it TEST. Test mode is always off in production builds.

## Going live (Vercel)

Set these in Vercel → Project → Settings → Environment Variables (Production), then redeploy:

| Variable | Value |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | The same Supabase project as the admin app |
| `PAYWAY_BASE_URL` | ABA's **production** host (the sandbox host is refused in production) |
| `PAYWAY_MERCHANT_ID`, `PAYWAY_API_KEY` | **Production** credentials from ABA, not the sandbox ones |
| `APP_URL` | This app's public https address, e.g. `https://pay.example.com` |
| `PAYWAY_CALLBACK_TOKEN` | Random secret: `openssl rand -hex 32` |
| `CRON_SECRET` | Random secret |
| `ADMIN_RECHECK_SECRET` | Random secret, the **same** value as in the admin app |
| `PAYWAY_QR_LIFETIME_MINUTES` | Optional (default 15) |

Do not set `PAYMENT_TEST_MODE`, `PAYMENT_TEST_TODAY` or `PAYWAY_ALLOW_SANDBOX` in production.

Then make one real payment with a small fee (set in admin Settings), check that the receipt, the admin Payments page and the ABA merchant account all show it, and set the fee back.

## Safety

- The service-role key and PayWay key are used only on the server (`server-only`). They never reach the browser.
- Every PayWay request is signed (HMAC-SHA512). The callback needs a secret token, and the callback, cron and recheck endpoints all re-check with PayWay before recording anything.
- Starting payments and checking them are rate-limited, and a hidden honeypot field drops simple bots.
