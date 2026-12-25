# Vercel production setup

GitHub Actions deploys `main` to Vercel production after the test suite and the Next.js build succeed. The workflow is `.github/workflows/vercel-production.yml`. It does not deploy until the steps below are done and this change is on `main`.

Do not paste secret values into chat, issues, or pull requests.

Clerk production domain is already `nipponhq.app`. Leave that Clerk domain as it is.

## 1. Create a Vercel Hobby project connected to GitHub

1. Sign in at [https://vercel.com](https://vercel.com) with a Hobby account owned by the same person who owns `JarrodWade/nippon-hq`.
2. Open [https://vercel.com/new](https://vercel.com/new).
3. Import the GitHub repository `github.com/JarrodWade/nippon-hq`.
4. Keep the framework as Next.js. Do not click Deploy if the import screen offers a skip or cancel. If Vercel starts the first Git deploy anyway, cancel that deployment.
5. After this repository change is on `main`, `vercel.json` turns off automatic Git deployments so only GitHub Actions deploys production.

## 2. Attach custom domain `nipponhq.app`

1. Open the Vercel project → **Settings** → **Domains**.
2. Choose **Add Existing** and enter `nipponhq.app`.
3. Copy the DNS records Vercel shows for that project. For the apex domain that is usually an A record. Use the values on that Domains page, not values from another project.
4. In Cloudflare DNS for `nipponhq.app`, add those Vercel records. Leave the existing Clerk records in place:
   - `clerk.nipponhq.app`
   - `accounts.nipponhq.app`
   - `clkmail.nipponhq.app`
   - `clk._domainkey.nipponhq.app`
   - `clk2._domainkey.nipponhq.app`
5. Wait until Vercel shows the domain as valid.

## 3. Add app secrets as Vercel Production environment variables

On the Vercel project, open **Settings** → **Environment Variables**. Add each name below for **Production** only. Use the existing production values. Do not create new Clerk keys unless Clerk asks you to.

| Name | Source |
| --- | --- |
| `CLERK_PUBLISHABLE_KEY` | Clerk production publishable key |
| `CLERK_SECRET_KEY` | Clerk production secret key |
| `CLERK_ENCRYPTION_KEY` | Existing Clerk encryption key |
| `RESEND_API_KEY` | Resend API key |
| `RESEND_WEBHOOK_SECRET` | Resend inbound webhook signing secret |
| `XAI_API_KEY` | xAI API key used by the app |
| `GOOGLE_PLACES_API_KEY` | Google Places API key used by the app |

The GitHub Actions workflow fails before deploy if any of those Production names are missing or empty.

## 4. Add Vercel credentials to GitHub repository secrets

Vercel CLI needs three values in CI: `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, and `VERCEL_ORG_ID`.

1. Create a Vercel access token at [https://vercel.com/account/tokens](https://vercel.com/account/tokens). Scope it to this project if the token page allows that.
2. In the project, open **Settings** → **General**. Copy **Project ID**.
3. Open the Hobby team or account **Settings** → **General**. Copy **Team ID** / account ID. That value is `VERCEL_ORG_ID`. You can also run `vercel link` in a local clone and read `projectId` and `orgId` from `.vercel/project.json`. Do not commit `.vercel/`.
4. On GitHub, open `JarrodWade/nippon-hq` → **Settings** → **Secrets and variables** → **Actions**.
5. Add repository secrets:
   - `VERCEL_TOKEN`
   - `VERCEL_PROJECT_ID`
   - `VERCEL_ORG_ID`

The workflow fails before deploy if any of those GitHub secrets are missing.

## After merge

A push to `main` runs tests, then the Next.js build, then checks the secrets above, then deploys to Vercel production with the Vercel CLI. Until the GitHub secrets and Vercel Production variables exist, that workflow fails and does not deploy.
