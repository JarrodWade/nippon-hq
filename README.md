# Nippon HQ

Shared trip companion for Japan trips. Public web app with personal PIN sign-in.

```bash
npm install
npm run dev
```

People sign in with a name and an 8-digit PIN. During the 30-day claim window, `ADMIN_PASSWORD` still lets current members claim their names.

## Joel's payment tracker

Each member can save their own token for Joel's payment tracker on the Expenses screen. Confirming an expense sends the expense description, amount, payer, and the names and amounts of the people on that expense to Joel's payment tracker. The send creates a draft for review. It does not add a payment.
