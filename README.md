# Nippon HQ

Shared trip companion for Japan trips. Email sign-in through Clerk, then a Nippon HQ profile.

```bash
npm install
npm run dev
```

People sign in with an allowlisted email and password. After sign-in they claim or create a profile so trips, photos, and forwarding addresses stay on that person. Clerk keeps the Safari home-screen session for up to 10 years, and opening the app slides that window forward.

## Production

Vercel production deploys from `main` through GitHub Actions. Manual Vercel, domain, and secret steps are in [docs/vercel-production.md](docs/vercel-production.md).

## Joel's payment tracker

Confirming an expense logs it in Nippon HQ. Copy JSON if you want to paste the expense into Joel's payment tracker yourself. The app does not send expense details to that tracker.
