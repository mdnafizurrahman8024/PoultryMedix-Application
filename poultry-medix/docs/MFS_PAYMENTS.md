# Personal MFS & bank auto-verification payments

PoultryMedix takes consultation fees and paid course (workshop) enrolments by **Send Money** to the
team's own bKash / Nagad / Rocket numbers or by **bank transfer**. No gateway is involved: an
Android **SMS forwarder** on the receiving phone posts each incoming payment SMS to the server, and
the server matches it with the TrxID the payer entered. No one approves payments by hand.

External gateways (bKash tokenized checkout, SSLCommerz) stay out of the checkout for now; the
server adapter keeps one place to plug them in later (`server/services/paymentAdapter.js`).

## Approval by hand (what signed-in people use, migration 202701050001)

The owner approves payments in the PraniMedix admin panel (`pranimedix.app/admin/`, "পেমেন্ট"); neither the
SMS forwarder nor this server is needed.

1. The receiving numbers, the bank line and the consultation fee are in `payment_settings`, edited in the
   panel ("নম্বর ও ফি"). An empty number hides that method. Every change is emailed to the owner.
2. The apps call `list_payment_methods()`, `submit_payment(p)` and `my_payment(id)`. The answers have the
   shape described below, or `{error, code}`. The fee is decided in the database.
3. A new payment is `pending`, keeps its slot until the consultation begins, and is emailed to the owner
   with a link to it (`send_payment_alert` → the academy's `/api/review-alert`, one-time token).
4. `decide_payment(id, approve, note)`: approving confirms the booking (or opens the course); refusing
   needs a reason, which the payer reads in the app, and frees the slot. If the slot was taken in the
   meantime, approving is refused so that the money can be returned.

The local Dev Guest still uses the server flow below. If the SMS forwarder is ever set up, a payment whose
SMS has already arrived is verified at once, without the owner.

## Flow

1. Checkout loads `GET /api/payments/methods` and shows the configured methods only.
2. The payer picks bKash / Nagad / Rocket / Bank, sees the recipient number (or bank details) and the
   amount, sends the money from their own app, then enters **their sender number** and the **TrxID**.
3. The app calls `POST /api/payments/verify-mfs`. The server creates a `telemedicine_payments` row
   (`pending`) and immediately looks for an unclaimed `verified_mfs_inbox` row with the same TrxID and
   amount (and the same sender number when the SMS names one).
   - Match → the inbox row is claimed and the payment becomes `verified` in one database transaction
     (`claim_mfs_payment`). The booking / enrolment goes ahead; the receipt shows "Verified".
   - No SMS yet → the payment stays `pending`. As soon as the SMS arrives the webhook claims it.
     The app shows "Waiting for the payment SMS" with a **Re-check TrxID** button (and re-checks by
     itself every 10 s for 2 minutes).
   - Same TrxID with a different amount or sender → `failed` (`amount_mismatch` / `sender_mismatch`).
   - TrxID already used by another payment → `409 trx_already_used`.
4. For a course, a verified payment enrols the payer (`workshop_enrollments`, type `paid`).

## Configuration (`poultry-medix/.env`, never committed)

| Key | Meaning |
| --- | --- |
| `MFS_BKASH_NUMBER` | bKash personal number that receives Send Money, e.g. `01XXXXXXXXX`. Empty = bKash hidden. |
| `MFS_NAGAD_NUMBER` | Nagad personal number. Empty = hidden. |
| `MFS_ROCKET_NUMBER` | Rocket number (12 digits with check digit, as shown in Rocket). Empty = hidden. |
| `MFS_BANK_DETAILS` | One line shown to bank payers: bank, branch, account name, account number. Empty = hidden. |
| `MFS_ACCOUNT_NAME` | Optional account holder name shown under the numbers. |
| `MFS_WEBHOOK_SECRET` | Long random secret; the SMS forwarder sends it in the `x-mfs-webhook-secret` header. |
| `MFS_CONSULTATION_FEE_BDT` | Optional; consultation fee when the vet has none on their profile (default 500). |
| `SUPABASE_SERVICE_ROLE_KEY` | Already used by the server; needed to write payments and the inbox. |

## API contract

All JSON. Amounts are whole taka (integers). `method` / `provider` ∈ `bkash | nagad | rocket | bank`.

### `GET /api/payments/methods` (no sign-in)

```json
{
  "currency": "BDT",
  "autoVerify": true,
  "accountName": "PoultryMedix",
  "methods": [
    { "id": "bkash", "label": "bKash", "kind": "mfs", "account": "01XXXXXXXXX", "action": "Send Money" },
    { "id": "nagad", "label": "Nagad", "kind": "mfs", "account": "01XXXXXXXXX", "action": "Send Money" },
    { "id": "rocket", "label": "Rocket", "kind": "mfs", "account": "01XXXXXXXXXX", "action": "Send Money" },
    { "id": "bank", "label": "Bank transfer", "kind": "bank", "account": "<MFS_BANK_DETAILS>", "action": "Transfer" }
  ]
}
```

Only methods with a configured account are listed. `autoVerify` is false when the webhook secret or the
service key is missing (payments then stay `pending`). `Cache-Control: no-store`.

### `POST /api/payments/verify-mfs` (signed in: `Authorization: Bearer <Supabase access token>`; local Dev Guest: `x-pm-dev-guest: 1`)

New payment:

```json
{
  "purpose": "telemedicine",
  "bookingId": "PMX-BK-1A2B3C",
  "doctorId": "optional vet profile id (telemedicine)",
  "amountBdt": 500,
  "method": "bkash",
  "senderNumber": "01712345678",
  "transactionId": "9BC4D7XYZ1"
}
```

- `purpose`: `telemedicine` (bookingId = the app's booking reference), `course` (bookingId = the
  `poultry_workshops.id`) or `workshop` (a Farm Blueprint workshop seat; bookingId =
  `<seat id>:<booking ref>`, e.g. `ws-fcr-amr:PMX-WS-1A2B3C`; the server charges the seat's listed fee).
- `senderNumber`: MFS = Bangladeshi mobile number (`01` + 9 digits; `+880` / `880` accepted and
  normalised); Rocket may have a 12th check digit; bank = account number or its last 4+ digits / name
  (3–40 characters).
- `transactionId`: 6–30 letters/digits, stored upper-case.
- The server decides the amount it expects (course: the workshop's `fee_bdt`; telemedicine: the vet's
  `consultation_fee_bdt` or `MFS_CONSULTATION_FEE_BDT`) and refuses another amount (`400 amount_invalid`).

Re-check an existing payment: `{ "paymentId": "<uuid>" }` (only the payer's own payment).

Response `200`:

```json
{
  "payment": {
    "id": "uuid", "purpose": "telemedicine", "bookingId": "PMX-BK-1A2B3C", "amountBdt": 500,
    "method": "bkash", "senderNumber": "01712345678", "transactionId": "9BC4D7XYZ1",
    "status": "verified", "verifiedAt": "2026-12-15T10:00:00Z", "createdAt": "2026-12-15T09:59:40Z"
  },
  "matched": true,
  "code": "verified"
}
```

`code` ∈ `verified | pending_sms | amount_mismatch | sender_mismatch`. Errors:
`400 invalid_input | amount_invalid`, `401 auth_required`, `404 not_found`, `409 trx_already_used`,
`429 burst_limited`, `503 not_configured`.

### `GET /api/payments/mfs/:paymentId` (same auth) → `{ "payment": { … } }`

### `POST /api/payments/sms-webhook` (header `x-mfs-webhook-secret`)

Accepts the JSON most SMS-forwarder apps send; any of these fields is read:

```json
{ "from": "bKash", "text": "You have received Tk 500.00 from 01712345678. Fee Tk 0.00. Balance Tk 1,234.00. TrxID 9BC4D7XYZ1 at 15/12/2026 10:00", "receivedAt": "2026-12-15T10:00:05Z" }
```

(`from` | `sender` | `address`; `text` | `message` | `body` | `sms` | `content`; `receivedAt` | `sentStamp` | `timestamp`.)
The server recognises bKash, Nagad, Rocket and bank credit SMS (English and common Bangla wording), keeps
only provider, TrxID, amount, sender number and a SHA-256 hash of the SMS (never the SMS text), upserts
`verified_mfs_inbox` by TrxID and claims a matching pending payment at once.

Responses: `200 { "ok": true, "provider": "bkash", "transactionId": "9BC4D7XYZ1", "matchedPaymentId": "uuid|null" }`,
`202 { "ok": true, "ignored": true, "reason": "not_a_payment_sms" }`, `401` wrong secret (constant-time
compare), `503` secret not set. Max 60 calls a minute.

### Local testing (Dev Guest, development server only)

Dev Guest payments live in server memory (nothing written to the database) and
`POST /api/local-test/mfs-sms` (`{ "text": "...", "from": "bKash" }`, Dev Guest + local-test bypass only)
feeds a test SMS through the same parser, so the whole flow can be tried without real money. The
checkout shows a "Dev: simulate payment SMS" button for Dev Guests.

## Database

Migration `supabase/migrations/202612200001_mfs_payments.sql`:

- `telemedicine_payments` (all app payments; `purpose` says telemedicine, course or Farm Blueprint workshop seat). Users can insert
  and read only their own rows, and only as `pending`; status changes are server-only.
- `verified_mfs_inbox`: no client access at all (RLS on, no policies; service role only).
- `claim_mfs_payment(payment_id)`: service-role-only function that claims the inbox row and verifies the
  payment atomically.
- Workshops gain `access_mode = 'paid'` and enrolments `enrollment_type = 'paid'`.

## Setting up the SMS forwarder (receiving phone)

1. Install an SMS-forwarding app that can POST JSON to a URL with a custom header (for example
   "SMS Forwarder" / "Forward SMS to URL"; any app that sends the fields above works).
2. URL: `https://<your server>/api/payments/sms-webhook`; header `x-mfs-webhook-secret: <MFS_WEBHOOK_SECRET>`.
3. Filter: senders `bKash`, `NAGAD`, `16216` (Rocket) and your bank's SMS sender.
4. Send yourself a small test payment and check the server log line `MFS SMS received`.
