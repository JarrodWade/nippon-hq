# Nippon HQ

Shared trip companion for Japan trips. Email sign-in through Clerk, then a Nippon HQ profile.

```bash
npm install
npm run dev
```

People sign in with an allowlisted email and password. After sign-in they claim or create a profile so trips, photos, and forwarding addresses stay on that person. Clerk keeps the Safari home-screen session for up to 10 years, and opening the app slides that window forward.

## Joel's payment tracker

Each member can save their own token for Joel's payment tracker on the Expenses screen. Confirming an expense sends the expense description, amount, payer, and the names and amounts of the people on that expense to Joel's payment tracker. The send creates a draft for review. It does not add a payment.
