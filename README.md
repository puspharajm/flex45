# FLEX45 SaaS PWA

FLEX45 is an installable daily tracker with Neon Managed Auth, a Neon Function API, and Postgres storage. Tracker entries are scoped to the signed-in user's auth ID. The admin dashboard shows aggregate usage and account access status; it never returns daily tracker content.

## Local development

1. Install Node.js 20.19+ and the Neon CLI.
2. Sign in to Neon and link the existing **Flex-45** project:

   ```powershell
   neon login
   neon link --project-id little-sun-92063990 -y
   ```

3. Configure the environment in `.env.local` (never commit this file):

   ```dotenv
   VITE_NEON_AUTH_URL=https://YOUR_NEON_AUTH_BASE_URL
   VITE_FLEX45_API_URL=https://YOUR_FLEX45_FUNCTION_URL
   FLEX45_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173,https://puspharajm2003.github.io
   ```

   Copy the Auth base URL from the Neon Console's Better Auth settings. The GitHub Pages site is hosted at `https://puspharajm2003.github.io/flex45/`; add its origin, `https://puspharajm2003.github.io` (no repository path or trailing slash), to both `FLEX45_ALLOWED_ORIGINS` and Neon Auth's trusted domains.

4. Install the project packages:

   ```powershell
   npm install
   ```

   [`db/migrations/001_account_controls.sql`](./db/migrations/001_account_controls.sql) is already applied to the production branch; run it only on a separate branch that needs the account-control table. The existing `flex45_profiles` and `flex45_days` tables store tracker records; the legacy custom `flex45_users` and `flex45_sessions` tables are not used for authentication.

5. Deploy the API and start the frontend:

   ```powershell
   neon deploy --env .env.local
   neon functions get flex45
   ```

   Copy the Function's invocation URL into `VITE_FLEX45_API_URL`, then run:

   ```powershell
   npm run dev
   ```

   The auth provider already enabled on the existing project is Managed Better Auth. For local sign-in, `localhost` is allowed by its current settings.

6. Create an account in the app. In the Neon Console, open **Auth → Users** and make the intended owner account an **admin**. Reload the app to show the admin dashboard.

## Production deployment

The included GitHub Actions workflow builds and publishes `dist/` to GitHub Pages on pushes to `main`. Add these repository Actions variables under **Settings → Secrets and variables → Actions → Variables**:

- `VITE_NEON_AUTH_URL` — the Neon Auth base URL.
- `VITE_FLEX45_API_URL` — the deployed FLEX45 Function URL.

These `VITE_` values are included in browser code and are public configuration, not secrets. Never put database credentials, private API keys, or signing secrets in a `VITE_` variable. Keep those only in the Neon Function's server-side environment. `.env.local`, `.env` files, `.neon`, `node_modules`, and `dist/` are excluded from Git.

Add the production origin to Neon Auth's trusted domains and `FLEX45_ALLOWED_ORIGINS` before opening sign-up to users. The app includes code verification and password-reset flows; use a custom SMTP provider and enable required email verification in Neon Auth before public production use.

The Neon Function verifies each short-lived Managed Auth JWT against the branch JWKS and issuer. It uses the token subject—not a request body value—to scope every entry query. Its CORS policy permits only the configured site origins and local development. Admin requests re-check the user's admin role in Postgres; account disablement blocks further API access. The admin API returns account metadata and usage aggregates only.

## Existing local data

Existing browser-local entries are not uploaded automatically because they have no authenticated owner. After signing in to the intended account, use **Import old device data** to move dated records; the original local copy remains on the device. While already signed in, offline edits are cached per account and can be synced later; offline sign-in is not supported.

## Validation

```powershell
npm test
npm run build
```

This is a static PWA plus a separate Neon backend; GitHub Pages hosts only the frontend and cannot enforce user authentication on its own.
