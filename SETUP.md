# Putting Ramen Radar online

Do this once. Afterwards every push to `master` goes online by itself, through Cloudflare's own connection to GitHub.

## 1. Turn on R2

Photos are kept in R2, which has to be turned on by hand: [Cloudflare dashboard](https://dash.cloudflare.com), then **R2 Object Storage**. It asks for a payment card. The first 10 GB are free, which is roughly 20,000 photos here.

## 2. Create the storage

```powershell
npx wrangler d1 create ramen-radar
```

```powershell
npx wrangler kv namespace create OAUTH_KV
```

```powershell
npx wrangler r2 bucket create ramen-radar-photos
```

The first two print an id. Put them in `wrangler.jsonc`: `"database_id"` next to `"database_name"`, and `"id"` next to `"OAUTH_KV"`. They aren't secret.

## 3. Google sign-in

1. Open [Google Cloud credentials](https://console.cloud.google.com/apis/credentials) and choose **Create credentials**, **OAuth client ID**, **Web application**.
2. Under **Authorized JavaScript origins** add `https://ramen.eyalhl.com`. No redirect address is needed.
3. Put the client ID in `wrangler.jsonc` as `GOOGLE_CLIENT_ID`. It isn't secret.
4. On the **Audience** page choose **Publish app**. Otherwise only people listed there as testers can sign in.

## 4. Deploy

```powershell
npm run deploy
```

Then say who the owner is. It asks for the address; separate several with commas.

```powershell
npx wrangler secret put OWNER_EMAILS
```

## 5. Bring the old data

Needs the `backup/` folder, which is only on the computer the data was saved on.

```powershell
npm run import -- --remote
```

Running it again is safe: it only adds what is missing.

## 6. Deploy by pushing

Cloudflare watches the repository itself, so no Cloudflare token is kept in GitHub.

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), open **Workers & Pages**, then **ramen-radar**, **Settings**, **Build**, and choose **Connect** next to Git repository. Pick `eyal-hl/ramen-radar`; Cloudflare asks to install its GitHub app on that repository.
2. Set the branch to `master`, leave **Build command** empty and set **Deploy command** to `npm run deploy`. That builds, applies database changes and deploys.
3. Turn off builds for other branches. They would share the real database.

GitHub still runs the tests on every push and pull request; Cloudflare's build shows under the commit as its own check. If the deploy fails on the database step with a permission error, edit the build's API token in the same settings page and give it **Account, D1, Edit**.

## Afterwards

- **Add people**: sign in, then **People**. Reviewers who came from the old site are already there; add their Google address so they can sign in.
- **Connect Claude**: copy the address from **Assistants** and add it as a custom connector in Claude's settings.
- **Turn off the old site** once you're happy: in the GitHub repository, **Settings**, **Pages**, **Unpublish site**.
