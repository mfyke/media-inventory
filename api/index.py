"""FastAPI backend. On Vercel this file is a serverless function; locally run:

    .venv/Scripts/uvicorn api.index:app --reload --port 8001
"""
import json
import os
import sys
from datetime import date, datetime
from pathlib import Path
from typing import List, Optional
from urllib.parse import quote

sys.path.insert(0, os.path.dirname(__file__))


def _load_dotenv() -> None:
    env = Path(__file__).resolve().parent.parent / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv()

import sqlalchemy as sa  # noqa: E402
from fastapi import FastAPI, HTTPException, Query, Request, Response  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import JSONResponse, PlainTextResponse, Response as RawResponse  # noqa: E402
from pydantic import BaseModel  # noqa: E402

import _amazon  # noqa: E402
import _auth as auth  # noqa: E402
import _db as db  # noqa: E402
import _export  # noqa: E402

app = FastAPI(title="Media Inventory API", docs_url=None, redoc_url=None, openapi_url=None)

PUBLIC_PATHS = {"/api/session", "/api/login", "/api/health", "/api/ingest"}
MEDIA_TYPES = {"book", "dvd", "music", "game", "other"}
CONDITIONS = {"new", "like_new", "very_good", "good", "acceptable"}
CHANNELS = {"amazon", "ebay", "other"}
STATUSES = {"sourced", "listed", "shipped", "sold"}


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    if request.url.path != "/api/photos":
        response.headers["Cache-Control"] = "no-store"
    return response


def _row(mapping) -> dict:
    return dict(mapping) if mapping is not None else None


def current_user(request: Request) -> dict:
    """Cookie-based session user, for the inventory app's own UI."""
    value = request.cookies.get(auth.COOKIE, "")
    uid = auth.cookie_user_id(value)
    if uid is None:
        raise HTTPException(401, "Not logged in.")
    with db.engine().begin() as conn:
        user = conn.execute(db.users.select().where(db.users.c.id == uid)).mappings().first()
    if not user or not auth.check_cookie(value, uid, user["pw_hash"]):
        raise HTTPException(401, "Not logged in.")
    return _row(user)


def api_key_user(request: Request) -> dict:
    """API-key auth, for the pricing app's 'Add to inventory' button."""
    key = request.headers.get("X-API-Key", "")
    if not key:
        raise HTTPException(401, "Missing X-API-Key header.")
    h = auth.hash_key(key)
    with db.engine().begin() as conn:
        user = conn.execute(db.users.select().where(db.users.c.api_key_hash == h)).mappings().first()
    if not user:
        raise HTTPException(401, "Invalid API key.")
    return _row(user)


@app.middleware("http")
async def require_auth(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api") and path not in PUBLIC_PATHS and not path.startswith("/api/photos/"):
        has_cookie = bool(request.cookies.get(auth.COOKIE))
        has_key = bool(request.headers.get("X-API-Key"))
        if not has_cookie and not has_key:
            return JSONResponse({"detail": "Not logged in."}, status_code=401)
    return await call_next(request)


# The pricing app's "Add to inventory" button calls /api/ingest cross-origin, authenticated
# by API key rather than cookie, so it's safe to allow any origin here. Added after the
# middleware above (Starlette wraps middleware in reverse-registration order) so CORS
# preflight (OPTIONS) requests are answered before require_auth would otherwise 401 them.
app.add_middleware(
    CORSMiddleware, allow_origins=["*"], allow_methods=["POST", "OPTIONS"], allow_headers=["Content-Type", "X-API-Key"],
)


@app.get("/api/session")
async def session(request: Request):
    with db.engine().begin() as conn:
        any_users = conn.execute(db.users.select().limit(1)).first() is not None
    value = request.cookies.get(auth.COOKIE, "")
    uid = auth.cookie_user_id(value)
    user = None
    if uid is not None:
        with db.engine().begin() as conn:
            row = conn.execute(db.users.select().where(db.users.c.id == uid)).mappings().first()
        if row and auth.check_cookie(value, uid, row["pw_hash"]):
            user = {"username": row["username"], "is_admin": row["is_admin"]}
    return {
        "authenticated": user is not None,
        "user": user,
        "needs_setup": not any_users,
        "misconfigured": auth.misconfigured(),
    }


class LoginIn(BaseModel):
    username: str
    password: str


@app.post("/api/login")
async def login(body: LoginIn, response: Response, request: Request):
    username = body.username.strip()
    if not username or not body.password:
        raise HTTPException(400, "Username and password are required.")

    with db.engine().begin() as conn:
        any_users = conn.execute(db.users.select().limit(1)).first() is not None
        user = conn.execute(db.users.select().where(db.users.c.username == username)).mappings().first()

        if user is None and not any_users:
            if auth.misconfigured():
                raise HTTPException(503, "Server is missing ADMIN_PASSWORD.")
            if body.password != auth.admin_password():
                raise HTTPException(401, "First login must use ADMIN_PASSWORD.")
            pw_hash = auth.hash_password(body.password)
            result = conn.execute(db.users.insert().values(
                username=username, pw_hash=pw_hash, is_admin=True,
            ))
            uid = result.inserted_primary_key[0]
        elif user is None or not auth.verify_password(body.password, user["pw_hash"]):
            raise HTTPException(401, "Wrong username or password.")
        else:
            uid, pw_hash = user["id"], user["pw_hash"]

    response.set_cookie(
        auth.COOKIE, auth.make_cookie(uid, pw_hash), max_age=auth.MAX_AGE, httponly=True,
        secure=request.url.scheme == "https" or auth.on_vercel(), samesite="lax", path="/",
    )
    return {"ok": True}


@app.post("/api/logout")
async def logout(response: Response):
    response.delete_cookie(auth.COOKIE, path="/")
    return {"ok": True}


@app.get("/api/health")
async def health():
    return {"ok": True}


class UserIn(BaseModel):
    username: str
    password: str
    is_admin: bool = False


@app.post("/api/users")
async def create_user(body: UserIn, request: Request):
    me = current_user(request)
    if not me["is_admin"]:
        raise HTTPException(403, "Only an admin can add users.")
    username = body.username.strip()
    if not username or not body.password:
        raise HTTPException(400, "Username and password are required.")
    with db.engine().begin() as conn:
        existing = conn.execute(db.users.select().where(db.users.c.username == username)).first()
        if existing:
            raise HTTPException(409, "That username is already taken.")
        conn.execute(db.users.insert().values(
            username=username, pw_hash=auth.hash_password(body.password), is_admin=body.is_admin,
        ))
    return {"ok": True}


# --- categories ---------------------------------------------------------

class CategoryIn(BaseModel):
    name: str


@app.get("/api/categories")
async def list_categories(request: Request):
    me = current_user(request)
    with db.engine().begin() as conn:
        rows = conn.execute(
            db.categories.select().where(db.categories.c.user_id == me["id"]).order_by(db.categories.c.name)
        ).mappings().all()
    return {"categories": [_row(r) for r in rows]}


@app.post("/api/categories")
async def create_category(body: CategoryIn, request: Request):
    me = current_user(request)
    with db.engine().begin() as conn:
        existing = conn.execute(
            db.categories.select().where(
                db.categories.c.user_id == me["id"], db.categories.c.name == body.name.strip()
            )
        ).mappings().first()
        if existing:
            return _row(existing)
        result = conn.execute(db.categories.insert().values(user_id=me["id"], name=body.name.strip()))
        cid = result.inserted_primary_key[0]
        row = conn.execute(db.categories.select().where(db.categories.c.id == cid)).mappings().first()
    return _row(row)


@app.delete("/api/categories/{category_id}")
async def delete_category(category_id: int, request: Request):
    me = current_user(request)
    with db.engine().begin() as conn:
        conn.execute(db.categories.delete().where(
            db.categories.c.id == category_id, db.categories.c.user_id == me["id"]
        ))
    return {"ok": True}


# --- items ---------------------------------------------------------------

def _new_sku() -> str:
    import secrets
    return "INV-" + secrets.token_hex(3).upper()


class ItemIn(BaseModel):
    category_id: Optional[int] = None
    sku: Optional[str] = None
    title: str
    code: Optional[str] = None
    asin: Optional[str] = None
    image_url: Optional[str] = None
    media: str = "other"
    condition: str = "good"
    condition_note: Optional[str] = None
    quantity: int = 1
    cost: float = 0
    source: Optional[str] = None
    purchased_on: Optional[str] = None
    channel: str = "amazon"
    list_price: Optional[float] = None
    amazon_price: Optional[float] = None
    amazon_fee_fixed: Optional[float] = None
    ebay_price: Optional[float] = None
    shipping_cost: float = 0
    status: str = "sourced"
    sold_price: Optional[float] = None
    sold_gross_price: Optional[float] = None
    sold_on: Optional[str] = None
    notes: Optional[str] = None


class ItemPatch(BaseModel):
    category_id: Optional[int] = None
    sku: Optional[str] = None
    title: Optional[str] = None
    code: Optional[str] = None
    asin: Optional[str] = None
    image_url: Optional[str] = None
    media: Optional[str] = None
    condition: Optional[str] = None
    condition_note: Optional[str] = None
    quantity: Optional[int] = None
    cost: Optional[float] = None
    source: Optional[str] = None
    purchased_on: Optional[str] = None
    channel: Optional[str] = None
    list_price: Optional[float] = None
    amazon_price: Optional[float] = None
    amazon_fee_fixed: Optional[float] = None
    ebay_price: Optional[float] = None
    shipping_cost: Optional[float] = None
    status: Optional[str] = None
    sold_price: Optional[float] = None
    sold_gross_price: Optional[float] = None
    sold_on: Optional[str] = None
    notes: Optional[str] = None


def _validate(media: str, condition: str, channel: str, status: str) -> None:
    if media not in MEDIA_TYPES:
        raise HTTPException(400, f"media must be one of {sorted(MEDIA_TYPES)}")
    if condition not in CONDITIONS:
        raise HTTPException(400, f"condition must be one of {sorted(CONDITIONS)}")
    if channel not in CHANNELS:
        raise HTTPException(400, f"channel must be one of {sorted(CHANNELS)}")
    if status not in STATUSES:
        raise HTTPException(400, f"status must be one of {sorted(STATUSES)}")


def _with_photo(conn, item: dict) -> dict:
    photo = conn.execute(
        db.photos.select()
        .where(db.photos.c.item_id == item["id"])
        .order_by(db.photos.c.position)
        .limit(1)
    ).mappings().first()
    item = dict(item)
    item["photo_key"] = photo["key"] if photo else None
    return item


def _items_filter(me: dict, status, channel, media, q, ids):
    cond = [db.items.c.user_id == me["id"]]
    if status:
        cond.append(db.items.c.status == status)
    if channel:
        cond.append(db.items.c.channel == channel)
    if media:
        cond.append(db.items.c.media == media)
    if q:
        needle = f"%{q}%"
        cond.append(sa.or_(
            db.items.c.title.ilike(needle), db.items.c.sku.ilike(needle), db.items.c.code.ilike(needle),
        ))
    if ids:
        id_list = [int(i) for i in ids.split(",") if i.strip().isdigit()]
        cond.append(db.items.c.id.in_(id_list))
    return cond


@app.get("/api/items")
async def list_items(
    request: Request,
    status: Optional[str] = None,
    channel: Optional[str] = None,
    media: Optional[str] = None,
    q: Optional[str] = None,
    ids: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
):
    me = current_user(request)
    cond = _items_filter(me, status, channel, media, q, ids)

    stmt = (
        db.items.select().where(*cond)
        .order_by(db.items.c.created_at.desc())
        .limit(page_size).offset((page - 1) * page_size)
    )
    count_stmt = sa.select(sa.func.count()).select_from(db.items).where(*cond)
    stats_stmt = sa.select(
        sa.func.coalesce(sa.func.sum(db.items.c.cost * db.items.c.quantity), 0),
        sa.func.coalesce(sa.func.sum(sa.case(
            (db.items.c.sold_price.isnot(None), (db.items.c.sold_price - db.items.c.cost) * db.items.c.quantity),
            else_=0,
        )), 0),
        sa.func.count(sa.case((db.items.c.sold_price.isnot(None), 1))),
    ).select_from(db.items).where(*cond)

    with db.engine().begin() as conn:
        rows = conn.execute(stmt).mappings().all()
        items = [_with_photo(conn, _row(r)) for r in rows]
        total = conn.execute(count_stmt).scalar_one()
        invested, realized, sold_count = conn.execute(stats_stmt).one()

    return {
        "items": items, "total": total, "page": page, "page_size": page_size,
        "stats": {"invested": invested, "realized_profit": realized, "sold_count": sold_count},
    }


def _sku_taken(conn, user_id: int, sku: str, exclude_id: Optional[int] = None) -> bool:
    cond = [db.items.c.user_id == user_id, db.items.c.sku == sku]
    if exclude_id is not None:
        cond.append(db.items.c.id != exclude_id)
    return conn.execute(sa.select(db.items.c.id).where(*cond).limit(1)).first() is not None


@app.post("/api/items")
async def create_item(body: ItemIn, request: Request):
    me = current_user(request)
    _validate(body.media, body.condition, body.channel, body.status)
    values = body.dict()
    with db.engine().begin() as conn:
        # SKUs must be unique per user: a future Amazon push keys listings off this value,
        # so two items silently sharing one would make them fight over the same listing.
        sku = values["sku"] or _new_sku()
        while _sku_taken(conn, me["id"], sku):
            if values["sku"]:
                raise HTTPException(409, f"SKU '{sku}' is already in use.")
            sku = _new_sku()
        values["sku"] = sku
        values["user_id"] = me["id"]
        result = conn.execute(db.items.insert().values(**values))
        iid = result.inserted_primary_key[0]
        row = conn.execute(db.items.select().where(db.items.c.id == iid)).mappings().first()
        item = _with_photo(conn, _row(row))
    return item


@app.get("/api/items/{item_id}")
async def get_item(item_id: int, request: Request):
    me = current_user(request)
    with db.engine().begin() as conn:
        row = conn.execute(
            db.items.select().where(db.items.c.id == item_id, db.items.c.user_id == me["id"])
        ).mappings().first()
        if not row:
            raise HTTPException(404, "Item not found.")
        item = _with_photo(conn, _row(row))
        photos = conn.execute(
            db.photos.select().where(db.photos.c.item_id == item_id).order_by(db.photos.c.position)
        ).mappings().all()
    item["photos"] = [{"id": p["id"], "key": p["key"]} for p in photos]
    return item


@app.patch("/api/items/{item_id}")
async def update_item(item_id: int, body: ItemPatch, request: Request):
    me = current_user(request)
    values = {k: v for k, v in body.dict(exclude_unset=True).items()}
    if not values:
        raise HTTPException(400, "No fields to update.")
    if any(k in values for k in ("media", "condition", "channel", "status")):
        with db.engine().begin() as conn:
            current = conn.execute(
                db.items.select().where(db.items.c.id == item_id, db.items.c.user_id == me["id"])
            ).mappings().first()
        if not current:
            raise HTTPException(404, "Item not found.")
        _validate(
            values.get("media", current["media"]), values.get("condition", current["condition"]),
            values.get("channel", current["channel"]), values.get("status", current["status"]),
        )
    with db.engine().begin() as conn:
        if "sku" in values and not values["sku"]:
            raise HTTPException(400, "SKU can't be blank.")
        if "sku" in values and _sku_taken(conn, me["id"], values["sku"], exclude_id=item_id):
            raise HTTPException(409, f"SKU '{values['sku']}' is already in use.")
        result = conn.execute(
            db.items.update()
            .where(db.items.c.id == item_id, db.items.c.user_id == me["id"])
            .values(**values)
        )
        if result.rowcount == 0:
            raise HTTPException(404, "Item not found.")
        row = conn.execute(db.items.select().where(db.items.c.id == item_id)).mappings().first()
        item = _with_photo(conn, _row(row))
    return item


@app.delete("/api/items/{item_id}")
async def delete_item(item_id: int, request: Request):
    me = current_user(request)
    with db.engine().begin() as conn:
        result = conn.execute(
            db.items.delete().where(db.items.c.id == item_id, db.items.c.user_id == me["id"])
        )
    if result.rowcount == 0:
        raise HTTPException(404, "Item not found.")
    return {"ok": True}


class BulkPatchIn(BaseModel):
    ids: List[int]
    patch: ItemPatch


@app.post("/api/items/bulk")
async def bulk_update_items(body: BulkPatchIn, request: Request):
    me = current_user(request)
    values = body.patch.dict(exclude_unset=True)
    if not body.ids or not values:
        raise HTTPException(400, "Provide at least one id and one field to update.")
    for key, allowed in (
        ("media", MEDIA_TYPES), ("condition", CONDITIONS), ("channel", CHANNELS), ("status", STATUSES),
    ):
        if key in values and values[key] not in allowed:
            raise HTTPException(400, f"{key} must be one of {sorted(allowed)}")
    with db.engine().begin() as conn:
        result = conn.execute(
            db.items.update()
            .where(db.items.c.id.in_(body.ids), db.items.c.user_id == me["id"])
            .values(**values)
        )
        rows = conn.execute(
            db.items.select().where(db.items.c.id.in_(body.ids), db.items.c.user_id == me["id"])
        ).mappings().all()
        items = [_with_photo(conn, _row(r)) for r in rows]
    return {"updated": result.rowcount, "items": items}


# --- photos ----------------------------------------------------------------
# Upload is intentionally not offered: storing uploaded images in Postgres eats into
# storage fast. GET/DELETE stay in case any photos already exist from testing, so they
# can still be served or cleared out — nothing can add a new one.

@app.delete("/api/photos/{photo_id}")
async def delete_photo(photo_id: int, request: Request):
    me = current_user(request)
    with db.engine().begin() as conn:
        result = conn.execute(
            db.photos.delete().where(db.photos.c.id == photo_id, db.photos.c.user_id == me["id"])
        )
    if result.rowcount == 0:
        raise HTTPException(404, "Photo not found.")
    return {"ok": True}


@app.get("/api/photos/{key}")
async def get_photo(key: str):
    with db.engine().begin() as conn:
        row = conn.execute(db.photos.select().where(db.photos.c.key == key)).mappings().first()
    if not row:
        raise HTTPException(404, "Photo not found.")
    return RawResponse(content=row["data"], media_type=row["content_type"])


# --- ingest from the pricing app -------------------------------------------

class IngestIn(BaseModel):
    title: str
    sku: Optional[str] = None
    code: Optional[str] = None
    asin: Optional[str] = None
    image_url: Optional[str] = None
    media: str = "other"
    condition: str = "good"
    condition_note: Optional[str] = None
    quantity: int = 1
    cost: float = 0
    source: str = "pricing-app"
    channel: str = "amazon"
    list_price: Optional[float] = None
    amazon_price: Optional[float] = None
    amazon_fee_fixed: Optional[float] = None
    ebay_price: Optional[float] = None
    notes: Optional[str] = None


@app.post("/api/ingest")
async def ingest(body: IngestIn, request: Request):
    me = api_key_user(request)
    media = body.media if body.media in MEDIA_TYPES else "other"
    condition = body.condition if body.condition in CONDITIONS else "good"
    channel = body.channel if body.channel in CHANNELS else "amazon"
    with db.engine().begin() as conn:
        result = conn.execute(db.items.insert().values(
            user_id=me["id"], sku=body.sku or _new_sku(), title=body.title, code=body.code, asin=body.asin,
            image_url=body.image_url, media=media, condition=condition, condition_note=body.condition_note,
            quantity=max(1, body.quantity), cost=body.cost,
            source=body.source, purchased_on=date.today().isoformat(), channel=channel,
            list_price=body.list_price, amazon_price=body.amazon_price,
            amazon_fee_fixed=body.amazon_fee_fixed, ebay_price=body.ebay_price,
            status="sourced", notes=body.notes,
        ))
        iid = result.inserted_primary_key[0]
        row = conn.execute(db.items.select().where(db.items.c.id == iid)).mappings().first()
    return _row(row)


# --- account / api key ------------------------------------------------------

@app.post("/api/account/api-key")
async def regenerate_api_key(request: Request):
    me = current_user(request)
    key = auth.new_api_key()
    with db.engine().begin() as conn:
        conn.execute(
            db.users.update().where(db.users.c.id == me["id"]).values(api_key_hash=auth.hash_key(key))
        )
    return {"api_key": key}


@app.get("/api/account")
async def account(request: Request):
    me = current_user(request)
    return {"username": me["username"], "is_admin": me["is_admin"], "has_api_key": bool(me["api_key_hash"])}


def _load_settings(user: dict) -> dict:
    try:
        return json.loads(user["settings"]) if user["settings"] else {}
    except (TypeError, ValueError):
        return {}


@app.get("/api/account/settings")
async def get_export_defaults(request: Request):
    return _load_settings(current_user(request))


@app.patch("/api/account/settings")
async def update_export_defaults(body: dict, request: Request):
    me = current_user(request)
    current = _load_settings(me)
    current.update(body)
    with db.engine().begin() as conn:
        conn.execute(db.users.update().where(db.users.c.id == me["id"]).values(settings=json.dumps(current)))
    return current


# --- export ------------------------------------------------------------------

@app.get("/api/export.csv")
async def export_csv(
    request: Request,
    channel: str = Query(..., pattern="^(amazon|ebay)$"),
    status: Optional[str] = None,
    ids: Optional[str] = None,
):
    me = current_user(request)
    stmt = db.items.select().where(db.items.c.user_id == me["id"])
    if status:
        stmt = stmt.where(db.items.c.status == status)
    if ids:
        id_list = [int(i) for i in ids.split(",") if i.strip().isdigit()]
        stmt = stmt.where(db.items.c.id.in_(id_list))
    with db.engine().begin() as conn:
        rows = conn.execute(stmt).mappings().all()
        items = [_with_photo(conn, _row(r)) for r in rows]

    base_url = str(request.base_url).rstrip("/")
    defaults = _load_settings(me)
    body = (
        _export.amazon_csv(items, base_url, defaults) if channel == "amazon"
        else _export.ebay_csv(items, base_url, defaults)
    )
    return PlainTextResponse(
        body, media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{channel}-listings.csv"'},
    )


@app.get("/api/export/amazon-listing-loader.xlsm")
async def export_amazon_listing_loader(
    request: Request,
    status: Optional[str] = None,
    ids: Optional[str] = None,
):
    me = current_user(request)
    stmt = db.items.select().where(db.items.c.user_id == me["id"], db.items.c.channel == "amazon")
    if status:
        stmt = stmt.where(db.items.c.status == status)
    if ids:
        id_list = [int(i) for i in ids.split(",") if i.strip().isdigit()]
        stmt = stmt.where(db.items.c.id.in_(id_list))
    with db.engine().begin() as conn:
        rows = conn.execute(stmt).mappings().all()
        items = [_row(r) for r in rows]

    defaults = _load_settings(me)
    body, warnings = _export.amazon_listing_loader_xlsm(items, defaults)
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
    headers = {"Content-Disposition": f'attachment; filename="amazon-listing-loader-{stamp}.xlsm"'}
    if warnings:
        headers["X-Skipped-Count"] = str(len(warnings))
        headers["X-Skipped-Detail"] = quote("; ".join(warnings))
    return RawResponse(
        content=body,
        media_type="application/vnd.ms-excel.sheet.macroEnabled.12",
        headers=headers,
    )


class PushToAmazonIn(BaseModel):
    ids: List[int]


@app.post("/api/items/push-to-amazon")
async def push_to_amazon(request: Request, body: PushToAmazonIn):
    me = current_user(request)
    if not _amazon.configured():
        raise HTTPException(400, "Amazon SP-API is not configured (missing SPAPI_* env vars).")
    defaults = _load_settings(me)
    fulfillment = defaults.get("amazon_fulfillment_channel") or "DEFAULT"

    with db.engine().begin() as conn:
        rows = conn.execute(
            db.items.select().where(
                db.items.c.user_id == me["id"],
                db.items.c.channel == "amazon",
                db.items.c.id.in_(body.ids),
            )
        ).mappings().all()
    items = {r["id"]: _row(r) for r in rows}

    results = []
    for item_id in body.ids:
        item = items.get(item_id)
        if item is None:
            results.append({"id": item_id, "ok": False, "issues": [{"message": "Not found or not an Amazon item."}]})
            continue
        if not item.get("asin") and not item.get("code"):
            results.append(
                {"id": item_id, "sku": item["sku"], "ok": False, "issues": [{"message": "No ASIN or barcode to match an existing listing."}]}
            )
            continue
        try:
            outcome = await _amazon.push_listing(item, fulfillment)
        except _amazon.AmazonError as e:
            results.append({"id": item_id, "sku": item["sku"], "ok": False, "issues": [{"message": str(e)}]})
            continue
        results.append({"id": item_id, "sku": item["sku"], **outcome})
    return {"results": results}
