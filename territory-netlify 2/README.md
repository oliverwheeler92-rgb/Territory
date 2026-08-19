# Territory App — Netlify Deployment

A sales dashboard for accounts, meetings, pipeline, and Gmail outreach.

```
territory-netlify 2/
├── index.html                        ← The app
├── netlify.toml                      ← Netlify config + schedules
├── package.json                      ← Dependencies
├── .env.example                      ← Env var names (no secrets)
└── netlify/
    ├── lib/                          ← Shared Gmail helpers
    └── functions/
        ├── notetaker-sync.mjs        ← 8am AEST monday.com Notetaker
        ├── data.mjs                  ← Read/write API
        ├── ai-summary.mjs            ← Account AI summaries
        ├── gmail-auth.mjs            ← Google OAuth connect
        ├── gmail-status.mjs          ← Connection status
        ├── gmail-sync.mjs            ← Inbox sync (manual + every 4h)
        ├── gmail-send.mjs            ← Send mail through Gmail
        ├── gmail-message.mjs         ← Read a full message
        └── gmail-disconnect.mjs      ← Revoke tokens
```

If you deploy from GitHub, set the Netlify **base directory** to `territory-netlify 2`.

---

## Deployment steps (do this once)

### Step 1 — Create Netlify account
Go to netlify.com and sign up (free). GitHub login is easiest.

### Step 2 — Deploy the folder
1. In Netlify dashboard, click **Add new site → Deploy manually**
2. Drag and drop the entire `territory-netlify 2` folder onto the upload area
3. Netlify gives you a URL like `https://random-name-123.netlify.app`
4. Optional: rename it under Site settings → Site name (e.g. `oliver-territory`)

### Step 3 — Add environment variables
In Netlify: **Site configuration → Environment variables → Add variable**

| Key | Value |
|-----|-------|
| `MONDAY_API_TOKEN` | Your monday.com personal API token |
| `ANTHROPIC_API_KEY` | Your Anthropic API key |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID (Gmail) |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `GOOGLE_REDIRECT_URI` | `https://YOUR-SITE.netlify.app/api/gmail-auth` |

**monday.com API token:** avatar (bottom left) → Administration → API → Personal API Token

**Anthropic API key:** [console.anthropic.com](https://console.anthropic.com) → API Keys

### Step 4 — Connect Gmail (Google Cloud)

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project (or pick an existing one).
2. Enable the **Gmail API**.
3. APIs & Services → **OAuth consent screen**
   - User type: **External** (or Internal if this is a monday.com Workspace app you admin)
   - App name: Territory
   - Add yourself (`oliverwh@monday.com`) as a test user if the app is in Testing
4. Scopes to add:
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/userinfo.email`
5. **Create credentials → OAuth client ID → Web application**
   - Authorized JavaScript origins: `https://YOUR-SITE.netlify.app`
   - Authorized redirect URIs: `https://YOUR-SITE.netlify.app/api/gmail-auth`
6. Copy the client ID and secret into the Netlify env vars above.

Workspace (monday.com) inboxes sometimes need an admin to allow the app. If Google blocks the consent screen, ask IT to allow the OAuth client or keep the app in Testing with your user added.

### Step 5 — Redeploy with the env vars
After adding the environment variables, go to **Deploys → Trigger deploy → Deploy site**.

### Step 6 — Connect your inbox
Open the app → **Outreach → Connect Gmail**. After Google consent, Territory syncs the last 30 days of mail, matches it to accounts by contact email / company domain, and then refreshes every 4 hours.

---

## How it works from here

**Data:** Accounts, meetings, tasks, and outreach save to the browser's
localStorage and sync to Netlify Blob Storage in the background.
The bundled snapshot is **last ~30 days only** (as of 19 Aug 2026). Opening
the app after this update clears older March history from local storage.

**Gmail outreach (last 30 days):**
- Connect Gmail once → Territory syncs the last month of inbox/sent mail
- Matches external mail to accounts (skips monday.com-internal threads)
- Mail older than 30 days is dropped from the dashboard
- Seed/demo outreach is replaced by your real mail after the first successful sync
- **Needs reply** = latest message in the thread is inbound
- **Compose** sends through Gmail when connected, or opens a Gmail compose window locally
- Unmatched threads can be linked to an account by hand

**Notetaker sync:** Every morning at 8am AEST, Netlify fetches monday.com
Notetaker meetings from the last 30 days, processes them with Claude, and stores
them ready to import.

---

## Updating the app

Drag the new folder to Netlify (or push to GitHub). Data in Blob Storage is untouched.

## Running locally

Open `index.html` directly in Chrome. Falls back to localStorage and sample outreach.
Gmail connect / send / sync need a Netlify deploy plus the Google env vars.

```bash
npm test
```
