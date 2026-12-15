# Ramen Radar

The ramen places we have tried around Tel Aviv, with everyone's scores, and the ones still to try. Anyone can read it. People an owner has added sign in with Google to change it, from the site or through an assistant such as Claude.

Every place is drawn as a bowl of ramen made from its scores. Rich broth, a soft egg and plenty of toppings mean it scored well. A grey bowl with one sad egg means it didn't.

## Run it

```powershell
npm install
Copy-Item .dev.vars.example .dev.vars
npm run dev
```

Open http://localhost:5180. Put your own address in `OWNER_EMAILS` in `.dev.vars`, then sign in with it on the page; no Google account is needed on your own computer.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests against a real local copy of the backend |
| `npm run build` | Checks the types and builds the site |
| `npm run deploy` | Puts it online, including database changes |

Putting it online for the first time is in [SETUP.md](SETUP.md).

## How it fits together

One Cloudflare Worker serves the website, the API and the assistants' entrance. Places, visits and reviews are in D1 (a database), photos and weekly backups in R2 (file storage).

| Where | What |
| --- | --- |
| `worker/actions.ts` | Everything a person can do, each written once. The website and assistants both use this list. |
| `worker/` | Signing in, photos, looking up places, backups |
| `web/` | The website (React) |
| `shared/` | Scores and types used by both |
| `migrations/` | The database tables |

To add a feature, add an action to `worker/actions.ts`. It is then available at `/api/do/<name>` and to assistants, with the same checks on who may use it.

Things worth knowing:

- A score is the average of the categories someone filled in. Categories they left out don't count.
- Deleting hides things. They can be restored from the Activity page.
- Photos are shrunk in the browser before uploading, which also removes where they were taken.
- Every Sunday night all the data is copied to `backups/` in the photo storage.
