# Territory App — Netlify Deployment

## What's in this folder

```
territory-netlify/
├── index.html                        ← The app
├── netlify.toml                      ← Netlify config + 8am sync schedule
├── package.json                      ← Dependencies
└── netlify/functions/
    ├── notetaker-sync.mjs            ← Runs every morning at 8am AEST
    ├── data.mjs                      ← Read/write API for the app
    └── ai-summary.mjs                ← Account AI summaries
```

---

## Deployment steps (do this once)

### Step 1 — Create Netlify account
Go to netlify.com and sign up (free). GitHub login is easiest.

### Step 2 — Deploy the folder
1. In Netlify dashboard, click **Add new site → Deploy manually**
2. Drag and drop the entire `territory-netlify` folder onto the upload area
3. Netlify gives you a URL like `https://random-name-123.netlify.app`
4. Optional: rename it under Site settings → Site name (e.g. `oliver-territory`)

### Step 3 — Add environment variables
In Netlify: **Site configuration → Environment variables → Add variable**

Add these two:

| Key | Value |
|-----|-------|
| `MONDAY_API_TOKEN` | Your monday.com personal API token |
| `ANTHROPIC_API_KEY` | Your Anthropic API key |

**Getting your monday.com API token:**
Click your avatar (bottom left in monday.com) → Administration → API → copy Personal API Token

**Getting your Anthropic API key:**
Go to console.anthropic.com → API Keys → Create new key

### Step 4 — Redeploy with the env vars
After adding the environment variables, go to **Deploys → Trigger deploy → Deploy site**.
This picks up the new env vars.

### Step 5 — Done
Open your Netlify URL and bookmark it. That's your permanent app URL.

---

## How it works from here

**Data:** Everything you add (accounts, meetings, tasks) saves instantly to your browser's
localStorage AND syncs to Netlify Blob Storage in the background. If you open the app on
a new browser or device, it pulls your data from the cloud automatically.

**Notetaker sync:** Every morning at 8am AEST, Netlify runs the sync function automatically.
It fetches your latest monday.com Notetaker meetings, processes them with Claude, and stores
them ready to import. When you open the app, new meetings appear in the Notetaker Sync view.

**Updates:** When you want a new version of the app, drag and drop the updated folder onto
Netlify again. Your data is in Blob Storage — it's completely separate from the app code.
Nothing is lost.

---

## Updating the app

Drag the new folder to Netlify → it redeploys in ~30 seconds. Data untouched.

## Running locally

Open `index.html` directly in Chrome. Falls back to localStorage automatically.
No Netlify account needed for local testing.
