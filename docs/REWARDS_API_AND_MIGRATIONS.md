# SAYOL AI – Community Contributions, Points, Wallet & Rewards Architecture

## 1. PostgreSQL Schema & Drizzle Migrations (14 Core Rewards Tables)
All rewards, wallet, contribution, and audit tables are defined in `src/db/schema.ts` with UUID primary keys:

1. `contributions` — All 10 Manipuri contribution types (`word_romanized`, `word_meitei`, `english_meaning`, `sentence`, `sentence_translation`, `word_audio`, `sentence_audio`, `dialect_variation`, `dictionary_correction`, `pronunciation_example`), language/dialect metadata, duplicate/similarity scores, quality warnings, consent flags, and moderation status (`pending`, `under_review`, `approved`, `rejected`, `needs_correction`, `duplicate`).
2. `contribution_audio` — Private object keys for `original`, `flac_16k`, and `opus_playback` variants plus duration, silence ratio, clipping count, noise floor, SHA-256 checksum, and explicit AI training consent flag.
3. `contribution_reviews` — Reviewer decisions, feedback, manual point overrides, edited fields, and publish-to-dictionary status.
4. `contribution_points_rules` — Admin-configurable base points, audio bonus, and quality bonus per contribution type plus global conversion rate (default `100 points = ₹10 INR`), minimum withdrawal threshold, daily points cap, and max single withdrawal.
5. `user_points_wallets` — Strict separation of `pending_points`, `approved_points`, `redeemed_points`, and `reversed_points`. Pending points are never redeemable.
6. `points_transactions` — Immutable append-only ledger (`pending_credit`, `approval_credit`, `redemption_debit`, `admin_adjustment`, `reversal_debit`, `bonus_credit`) with idempotency keys.
7. `cash_reward_wallets` — Contributor INR cash balance (`balance_inr`, `total_earned_inr`, `total_withdrawn_inr`, `pending_withdrawal_inr`).
8. `cash_reward_transactions` — Immutable cash ledger tracking point conversions, withdrawal holds, payout debits, and refunds.
9. `withdrawal_requests` — Contributor UPI redemption requests with masked UPI (`mo***@okicici`), server-protected UPI storage, compliance verification, and status lifecycle (`pending_approval` → `approved` → `paid` / `rejected`).
10. `payout_records` — Manual administrator UPI settlement records requiring verified compliance and UTR / bank reference (`>= 6` chars) before marking `paid`.
11. `reward_budget` — Dedicated financial pool (`total_budget_inr`, `allocated_inr`, `paid_inr`, `remaining_inr`, `frozen`) blocking withdrawals above available budget.
12. `fraud_flags` — Automated duplicate/spam/burst/budget signals for reviewer inspection.
13. `contributor_consent` — Separate contributor consent preferences (`allow_public_dictionary`, `allow_ai_training`, `allow_original_audio_retention`) and data-deletion requests.
14. `reward_audit_logs` — Security audit trail recording approvals, point changes, UPI disclosures, budget adjustments, and payouts.

### Running Schema Migrations
```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts --force
```

---

## 2. REST API Endpoints (`/api/rewards/*`)

### Public & Configuration
- `GET /api/rewards/config` — Active point rules, INR conversion rate, min withdrawal threshold, budget pause state, and manual UPI settlement mode indicator.

### Contributor Endpoints (Firebase Auth Bearer Token Required)
- `GET /api/rewards/me` — Contributor wallet balances (`pendingPoints`, `approvedPoints`, `cashBalanceInr`), immutable points/cash ledgers, contribution history, withdrawals, payouts, and consent settings.
- `POST /api/rewards/contributions` — Validates and checks duplicate/script/translation/spam signals, inserts contribution into PostgreSQL, and atomically records `pending_points` ledger entry (non-withdrawable until admin approval).
- `POST /api/rewards/contributions/:id/audio` — Multipart/audio upload pipeline storing private Original + FLAC (`flac_16k`) + Opus (`opus_playback`) variants, acoustic QA metrics, and explicit AI training consent.
- `GET /api/rewards/contributions/:id/audio-url` — Issues short-lived signed playback URL after contributor ownership or reviewer/admin authorization check.
- `POST /api/rewards/wallet/convert` — Atomically converts `approved_points` into INR in `cash_reward_wallets` (never accepts `pending_points`).
- `POST /api/rewards/withdrawals` — Validates UPI format (`handle@bank`), cash balance, withdrawal thresholds, and `reward_budget.remainingInr`, placing INR hold cleanly inside a DB transaction.
- `PATCH /api/rewards/consent` — Updates contributor AI training & dictionary consent preferences or submits account audio deletion request.

### Administrator & Reviewer Endpoints (RBAC Enforced)
- `GET /api/rewards/admin/overview` — Full governance snapshot (queue, rules, contributors, withdrawals, payouts, budget, fraud flags, audit logs).
- `POST /api/rewards/admin/reviews/:id` — Approve (credits `approved_points` idempotently + publishes to verified dictionary), Edit & Approve, Request Correction, Reject, or Mark Duplicate (removes `pending_points` hold).
- `PATCH /api/rewards/admin/rules` — Configure contribution point rules & global conversion/limits (`administrator` / `super_administrator`).
- `POST /api/rewards/admin/wallet/reverse` — Reverse fraudulently earned points or cash with documented audit reason.
- `POST /api/rewards/admin/withdrawals/:id/decision` — Approve or reject withdrawal (rejected holds are refunded atomically to `cash_reward_wallets`).
- `POST /api/rewards/admin/withdrawals/:id/reveal-upi` — Logged compliance reveal of protected UPI ID for manual bank/UPI transfer.
- `POST /api/rewards/admin/withdrawals/:id/mark-paid` — Records manual UPI settlement (`paid`) only after compliance verification and UTR/transaction reference (`>= 6` characters).
- `POST /api/rewards/admin/budget/adjust` — Adds or reduces INR reward budget with explicit confirmation and audit log.
- `PATCH /api/rewards/admin/fraud/:id` — Resolves or dismisses automated fraud alerts.
- `PATCH /api/rewards/admin/contributors/:userId/role` — Grants/updates RBAC roles (`super_administrator` only; `datamousham@gmail.com` is seeded as `super_administrator`).
- `GET /api/rewards/admin/reports/export` — Exports CSV report of contributions, rewards, and payouts.

---

## 3. Running Unit Tests
```bash
npx --yes tsx --test src/server/*.test.ts
```
