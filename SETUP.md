# Connect Forge to an account and reminders

Without this, Forge works as before and saves in one browser. With it you get your projects on every
device, a daily GitHub check, and a weekly email when something goes quiet. Run commands in this folder.

## 1. Database and login (Supabase)

1. Create a project at https://supabase.com.
2. Create the tables:

   ```powershell
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push --remote
   ```

   (Or paste `supabase/migrations/20261228000000_forge.sql` into the SQL editor and run it.)
3. Copy `.env.example` to `.env.local` and fill in the project URL and the **publishable** key.
   Never put a secret key there.

### Sign in with GitHub

1. At https://github.com/settings/developers, open **OAuth Apps** and register a new application:
   - Homepage URL: `http://localhost:5181` for now, your public address later
   - Redirect URI (older forms say Authorization callback URL): `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`
   - Leave **Allow wildcard matching** and **Enable Device Flow** off
   - Untick **Expire user access tokens**: Forge can't renew them, so the GitHub connection would stop working
     until you sign in again
2. Copy the **Client ID**, then click **Generate a new client secret** and copy that too.
3. In Supabase, open **Authentication > Sign In / Providers > GitHub**, turn it on, paste both and save.
   The secret goes only there, never in this project's files.
4. Under **Authentication > URL Configuration**, make sure the address you open Forge at is in the redirect URLs.

Signing in also connects the person's public repos. Forge doesn't ask GitHub for access to private ones; for
those, add a read-only token on Forge's GitHub page.

Email links are still there under "or use an email link", but Supabase's built-in mailer only sends to members
of your Supabase team, about 2 an hour. Friends should use GitHub.

## 2. Let Forge read your repos (AI)

Forge collects excerpts of a repo's commits, recent code changes, README, file list and issues, and an AI model on
Groq (`openai/gpt-oss-120b`) works out the stage, progress, focus, next step and milestones. It runs when a repo
has new pushes, at most once an hour per project.

1. Create an API key at https://console.groq.com (the free plan is enough).
2. In Supabase, open **Edge Functions > Secrets** and add it as `GROQ_API_KEY`.
3. Update the database and upload the reader:

   ```powershell
   npx supabase db push --remote
   npx supabase functions deploy forge-read --use-api
   ```
4. Sign in to Forge with GitHub. (If you connect by username alone, GitHub allows only 60 requests an hour, and one
   reading uses up to 13.)
5. Everyone who signs in shares your Groq allowance. Once you and your friends have signed in, turn off new
   sign-ups in Supabase under **Authentication**.

Limits: a repo is read once when you add it. After that it is read only when there is new work (not just dependency
bumps or merges), half an hour after your last push, and at most every 12 hours. Each person gets 15 automatic
readings a day and 25 in total, about one a minute. When the main model's day is used up, a smaller one takes over.

Groq's own limits are shared by everyone who signs in: https://console.groq.com/settings/limits. They count per
organization, so more keys from the same account don't add anything.

What is sent to Groq: the excerpts above, including code from private repos you link. `.env`, key and credential
files are left out, and anything that looks like a key or password is removed, but that filter can't catch
everything. Groq says it doesn't keep requests by default, apart from temporary logs for faults or abuse; you can
turn on Zero Data Retention under Data Controls in its settings.

## 3. Put Forge online

Friends and your phone need a public address. On Cloudflare (free), push this repo to GitHub, then:

1. **Workers & Pages > Create application**, and pick the repo. Project name `forge` (it must match
   `wrangler.jsonc`), build command `npm run build`, deploy command `npx wrangler deploy`, preview builds off.
2. Add the two values from `.env.local` as **build** variables. They are baked in when the app is built, so
   after changing one, build again.
3. In Supabase, under **Authentication > URL Configuration**, set the Site URL to the new address and add it to the
   redirect URLs with a `/` at the end. Keep `http://localhost:5181/` there too.
4. In your GitHub OAuth app, change the Homepage URL to the new address.

## 4. Daily check and weekly email

1. Create an account at https://resend.com with the same email address and make an API key. Without your own
   domain, Resend only delivers to your own address, which is all Forge needs.
2. Create `supabase/.env` (git ignores it):

   ```
   APP_URL=https://your-forge-address
   RESEND_API_KEY=your key
   FORGE_CRON_SECRET=a long random string
   ```

   To make the random string: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
3. Upload the settings and the job:

   ```powershell
   npx supabase secrets set --env-file supabase/.env
   npx supabase functions deploy forge-daily --use-api
   ```
4. Open `supabase/schedule.sql`, replace the two placeholders in the SQL editor (not in the file, so the
   secret isn't saved with your code), and run it.

## 5. Check it

Sign in to Forge, connect GitHub, then run this. `force` skips the once-a-week wait.

```powershell
Invoke-RestMethod -Method Post -Uri "https://YOUR-PROJECT-REF.supabase.co/functions/v1/forge-daily" -Headers @{ "x-forge-secret" = "YOUR-FORGE-CRON-SECRET" } -ContentType "application/json" -Body '{"force":true}' | ConvertTo-Json -Depth 5
```

`"email": "sent"` means it is on its way; `"nothing to say"` means no project is quiet.

On **Account & reminders**, save your GitHub access so the daily check can use it.
This is worth doing even for public repos, because GitHub limits anonymous checks heavily.

## Changing the job

Edit files in `server/`, then `npm test`, `npm run build:server`, and deploy again. Don't edit
`supabase/functions/forge-daily/index.ts` directly; it is generated.
