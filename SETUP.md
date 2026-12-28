# Connect Forge to an account and reminders

Without this, Forge works as before and saves in one browser. With it you get your projects on every
device, a daily GitHub check, and a weekly email when something goes quiet. Run commands in this folder.

## 1. Database and login (Supabase)

1. Create a project at https://supabase.com. Sign up with the email you want Forge to use: the built-in
   mailer only sends sign-in links to members of your Supabase team, and only about 2 per hour.
2. Create the tables:

   ```powershell
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase db push
   ```

   (Or paste `supabase/migrations/20261228000000_forge.sql` into the SQL editor and run it.)
3. Copy `.env.example` to `.env.local` and fill in the project URL and the **publishable** key.
   Never put a secret key there.

## 2. Put Forge online

Email links and your phone need a public address. On Vercel, Netlify or similar: build command
`npm run build`, output folder `dist`, plus the two values from `.env.local` as environment variables.

Then in Supabase, under **Authentication > URL Configuration**, set the Site URL to that address and add
`http://localhost:5173` and `http://localhost:5181` to the redirect URLs.

## 3. Daily check and weekly email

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

## 4. Check it

Sign in to Forge, connect GitHub, then run this. `force` skips the once-a-week wait.

```powershell
Invoke-RestMethod -Method Post -Uri "https://YOUR-PROJECT-REF.supabase.co/functions/v1/forge-daily" -Headers @{ "x-forge-secret" = "YOUR-FORGE-CRON-SECRET" } -ContentType "application/json" -Body '{"force":true}' | ConvertTo-Json -Depth 5
```

`"email": "sent"` means it is on its way; `"nothing to say"` means no project is quiet.

Private repos: on **Account & reminders**, save your read-only GitHub token so the daily check can use it.
This is worth doing even for public repos, because GitHub limits anonymous checks heavily.

## Changing the job

Edit files in `server/`, then `npm test`, `npm run build:server`, and deploy again. Don't edit
`supabase/functions/forge-daily/index.ts` directly; it is generated.
