# Media Inventory

Tracks books/DVDs/CDs/games you've sourced to resell, with per-user accounts, photos, and
CSV exports for listing on Amazon and eBay. Pairs with **Media Pricer** (`../pricing-app`):
its "Add to inventory" button pushes a looked-up item here automatically.

Stack: **Vite + React** (`frontend/`) and a **FastAPI** backend (`api/`), deployed together
on Vercel, same shape as `pricing-app`.

## Run locally

```powershell
# 1. Backend (first time: create the venv)
python -m venv .venv
.venv\Scripts\pip install -r requirements-dev.txt
.venv\Scripts\uvicorn api.index:app --reload --port 8001

# 2. Frontend (second terminal)
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. The first login creates your admin account: pick any username
and use `ADMIN_PASSWORD` (set in `.env`, defaults to `local-dev-only` if unset locally) as
the password.

## Connecting the pricing app

1. Here, go to **Settings → Pricing app integration** and generate an API key.
2. In Media Pricer's **Settings → Media Inventory integration**, set this site's URL and
   paste the key.
3. A "+ Add to inventory" button then appears on every lookup result there. It sends the
   title, ASIN/barcode, image, condition, your buy cost, and both marketplaces' reference
   prices here as a new item with status "sourced".

Items created this way (or manually, via **Add**) can be edited anytime — status, channel,
condition, quantity, cost, category, and a **list price override** that wins over the
reference prices when exporting.

## Export

**Export** generates a CSV per marketplace, optionally filtered by status:

- **Amazon**: `sku, asin, upc_ean_isbn, title, price, quantity, condition-type, condition-note, photo-url`
  — paste into Amazon's category-specific flat-file template or a CSV-friendly listing tool.
- **eBay**: `Action, CustomLabel, Title, ConditionID, PicURL, Quantity, Format, Duration, StartPrice, Description`
  — matches the fields Seller Hub's bulk "Add" uploader expects.

Price per row is the item's list-price override if set, else the reference price for that
marketplace (from the pricing app, or blank if added manually).

## Deploy to Vercel (free)

1. Push this folder to a GitHub repo. `.env` is git-ignored, so keys aren't committed.
2. On https://vercel.com, **Add New → Project**, import the repo, keep the defaults
   (`vercel.json` holds the settings).
3. **Settings → Environment Variables**: add `ADMIN_PASSWORD`. Add Postgres (e.g. Neon)
   from the Vercel dashboard to get `DATABASE_URL` set automatically — otherwise it falls
   back to a SQLite file, which doesn't persist on Vercel's serverless filesystem.
4. Redeploy, then open the `https://…vercel.app` URL and log in to create your admin account.

## Security

- Every `/api/*` route needs either the session cookie (the web UI) or an `X-API-Key`
  header (the pricing app's ingest call only).
- Photo URLs (`/api/photos/{key}`) are public but unguessable — intentional, so Amazon/eBay
  can fetch them as listing images.
- The site tells search engines not to index it.

## Project layout

```
api/index.py   FastAPI routes: session/login, items CRUD, categories, photos, ingest, export.csv
api/_db.py     SQLAlchemy tables (users, categories, items, photos) and connection
api/_auth.py   Password hashing, signed session cookie, API-key hashing
api/_export.py Amazon/eBay CSV column mapping
frontend/src/  React app (Items, Add, Export, Settings) — Scanner.jsx shared in spirit with pricing-app
```
