# Symbology AI service

A Cloudflare Worker behind the demo's **Describe it → Symbology AI** option. It:

- signs visitors in with GitHub or Google,
- keeps the Claude API key on the server, and
- runs each design on the server. The model proposes a style, the library draws it and reads
  it back, and only a verified style goes back to the page, which checks it again.

Each account gets **3 designs a day**. So does each household, counted by internet address, so a
new account on the same connection doesn't get more. Days run on UTC. A design that fails, or
content that can't be encoded, doesn't count.

Until the service is deployed and the site knows its address, the demo hides this option and
offers only "My own key".

## What it stores

- **`users`:** the account id (`github:123` or `google:456`), a display name, and when the
  account was first and last seen.
- **`usage`:** per UTC day, how many designs each account and each household used. A household
  is a keyed hash (HMAC with `IP_SALT`) of the IPv4 address or the IPv6 /64. The address itself
  is never stored.
- **Not stored:** briefs, content and designs. They pass through to Claude and back.

Sessions are signed tokens (30 days), so there is no session table. A visitor signs out by
forgetting the token. Rotating `SESSION_SECRET` signs everyone out.

## Set it up

You need a Cloudflare account, an Anthropic API key, and admin access to the GitHub
organization (for the OAuth app and the repository variable). Run the commands from this
folder unless a step says otherwise.

1. **Tools and login**

   ```sh
   npm install
   npx wrangler login
   ```

2. **Database**

   ```sh
   npx wrangler d1 create symbology-ai
   ```

   Copy the `database_id` it prints into `wrangler.toml`, then create the tables:

   ```sh
   npx wrangler d1 execute symbology-ai --remote --file=schema.sql
   ```

3. **Engine and first deploy.** The Worker bundles the WebAssembly build. From the repository
   root, run `cargo build --release --target wasm32-unknown-unknown`, then back in this folder:

   ```sh
   npx wrangler deploy
   ```

   It prints the service's address, for example `https://symbology-ai.<you>.workers.dev`. The
   steps below call it `SERVICE`.

4. **GitHub sign-in.** Go to GitHub → Settings → Developer settings → OAuth Apps → New OAuth App.
   Use the organization's settings so the app belongs to the organization.
   - **Homepage URL:** `https://journey-to-code-org.github.io/symbology/`
   - **Authorization callback URL:** `SERVICE/auth/github/callback`

   Put the client ID in `wrangler.toml` as `GITHUB_CLIENT_ID`, then generate a client secret and
   store it with `npx wrangler secret put GITHUB_CLIENT_SECRET`.

5. **Google sign-in.** In Google Cloud Console → APIs & Services:
   - Set up the OAuth consent screen: External, an app name, and the scopes `openid` and
     `profile`.
   - Then go to Credentials → Create credentials → OAuth client ID → Web application, with the
     authorized redirect URI `SERVICE/auth/google/callback`.

   Put the client ID in `wrangler.toml` as `GOOGLE_CLIENT_ID`, and store the secret with
   `npx wrangler secret put GOOGLE_CLIENT_SECRET`.

6. **The other secrets.** Each command prompts for its value. Use `openssl rand -hex 32` for the
   two random ones.

   ```sh
   npx wrangler secret put ANTHROPIC_API_KEY
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put IP_SALT
   ```

7. **Deploy again** with the client IDs: `npx wrangler deploy`.

8. **Point the site at it.** In the repository, go to Settings → Secrets and variables → Actions
   → Variables, add `AI_SERVICE_URL` = `SERVICE`, then re-run the Pages workflow (or push to
   `main`).

## Costs and limits

- **Claude:** each design is one to three Messages API calls with `claude-opus-5-5`, the `MODEL`
  variable. Set a monthly spend limit for the key in the Anthropic Console. The daily allowance
  caps use, not price.
- **Cloudflare:** D1 and Workers requests fit the free tier. Drawing and reading a design back
  takes more CPU time per request than the free plan's 10 ms. If designs fail with an
  exceeded-CPU error, move the Worker to the Workers Paid plan.
- **Shared addresses:** offices, universities and mobile carriers often put many people behind
  one address. They share the 3 a day. That is the trade for stopping new-account tricks.

## Try it locally

No Cloudflare account or OAuth app needed. Real designs need a real Claude key, and they cost
money even locally.

```sh
cargo build --release --target wasm32-unknown-unknown          # repository root, once
cp .dev.vars.example .dev.vars                                 # here; set ANTHROPIC_API_KEY
npx wrangler d1 execute symbology-ai --local --file=schema.sql  # local database, once
npx wrangler dev --port 8787
```

In a second terminal, from the repository root:

```sh
SYMBOLOGY_AI_SERVICE=http://localhost:8787 node js/scripts/serve.mjs
```

Open `http://localhost:8000/symbology/`. To sign in without an OAuth app, open
`http://localhost:8787/auth/dev/start`, which returns you to the demo as a test account. Add
`?as=name` to get a separate account; it still shares the household's 3, because it's the same
address. The test sign-in only works when `.dev.vars` sets `DEV_SIGN_IN="true"`.

## Test

```sh
node --test test/*.test.js   # sign-in, sessions, the allowance and designs, against fakes
```
