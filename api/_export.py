"""CSV/XLSM builders for Amazon and eBay bulk-listing uploads.

eBay's Seller Hub bulk editor accepts a plain CSV. Amazon doesn't: its real bulk upload
is the "Listing Loader" .xlsm (Inventory → Add Products via Upload in Seller Central),
whose exact column layout is reproduced in amazon_listing_loader_xlsm() below, filled
from a stored copy of that template (api/templates/amazon_listing_loader.xlsm) so its
formatting/validation stays intact. amazon_csv() remains as a human-readable reference
only — it is NOT uploadable anywhere; Amazon's old flat-file CSV feed type was fully
deprecated and removed in 2025.
"""
import csv
import io
from pathlib import Path
from typing import Optional

import openpyxl

# Real values from the Listing Loader's "Valid Values" sheet (Item Condition). The old
# flat-file feed type (removed 2025) used different values like "UsedLikeNew" — don't
# reuse those here.
AMAZON_CONDITION = {
    "new": "New",
    "like_new": "Used - Like New",
    "very_good": "Used - Very Good",
    "good": "Used - Good",
    "acceptable": "Used - Acceptable",
}

EBAY_CONDITION_ID = {
    "new": "1000",
    "like_new": "3000",
    "very_good": "3000",
    "good": "3000",
    "acceptable": "3000",
}


def _price(item: dict, channel: str) -> Optional[float]:
    if item.get("list_price") is not None:
        return item["list_price"]
    return item.get(f"{channel}_price")


def _photo_url(item: dict, base_url: str) -> str:
    key = item.get("photo_key")
    if key:
        return f"{base_url}/api/photos/{key}"
    return item.get("image_url") or ""


def amazon_csv(items: list[dict], base_url: str, defaults: Optional[dict] = None) -> str:
    defaults = defaults or {}
    fulfillment = defaults.get("amazon_fulfillment_channel") or "DEFAULT"  # DEFAULT = merchant-fulfilled, AMAZON_NA = FBA
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([
        "sku", "asin", "upc_ean_isbn", "title", "price", "quantity",
        "condition-type", "condition-note", "photo-url", "fulfillment-channel",
    ])
    for item in items:
        w.writerow([
            item["sku"], item.get("asin") or "", item.get("code") or "", item["title"],
            _price(item, "amazon") or "", item["quantity"],
            AMAZON_CONDITION.get(item["condition"], "Used - Good"), item.get("condition_note") or "",
            _photo_url(item, base_url), fulfillment,
        ])
    return buf.getvalue()


def ebay_csv(items: list[dict], base_url: str, defaults: Optional[dict] = None) -> str:
    defaults = defaults or {}
    category = defaults.get("ebay_category_id") or ""
    location = defaults.get("ebay_location") or ""
    payment = defaults.get("ebay_payment_profile") or ""
    returns = defaults.get("ebay_return_profile") or ""
    shipping = defaults.get("ebay_shipping_profile") or ""

    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([
        "Action", "CustomLabel", "Category", "Title", "ConditionID", "PicURL", "Quantity",
        "Format", "Duration", "StartPrice", "Description", "Location",
        "PaymentProfileName", "ReturnProfileName", "ShippingProfileName",
    ])
    for item in items:
        desc = item.get("notes") or item.get("condition_note") or item["title"]
        w.writerow([
            "Add", item["sku"], category, item["title"][:80], EBAY_CONDITION_ID.get(item["condition"], "3000"),
            _photo_url(item, base_url), item["quantity"], "FixedPrice", "GTC",
            _price(item, "ebay") or "", desc, location, payment, returns, shipping,
        ])
    return buf.getvalue()


# --- Amazon Listing Loader (.xlsm) ------------------------------------------

LISTING_LOADER_TEMPLATE = Path(__file__).resolve().parent / "templates" / "amazon_listing_loader.xlsm"
LISTING_LOADER_SHEET = "Template"
LISTING_LOADER_DATA_ROW = 7  # the template's own embedded settings specify dataRow=7

# 1-indexed openpyxl column numbers, read off the template's row 4/5 header pair.
LISTING_LOADER_COLS = {
    "sku": 1,
    "listing_action": 2,
    "id_type": 3,
    "id_value": 4,
    "asin": 5,
    "condition": 13,
    "condition_note": 14,
    "fulfillment": 38,
    "quantity": 39,
    "price": 43,
}


def _external_id(item: dict) -> tuple[Optional[str], Optional[str]]:
    """Guesses the barcode type Amazon expects for item['code'].

    Best-effort only: when an ASIN is also present (the common case for items added via
    the pricing app), Amazon matches on that directly and this is just a secondary hint.
    """
    code = (item.get("code") or "").strip()
    if not code:
        return None, None
    if len(code) == 13 and code[:3] in ("978", "979"):
        return "ISBN", code
    if len(code) == 12:
        return "UPC", code
    if len(code) == 13:
        return "EAN", code
    if len(code) == 10:
        return "ISBN", code
    return "UPC", code


def amazon_listing_loader_xlsm(items: list[dict], defaults: Optional[dict] = None) -> tuple[bytes, list[str]]:
    """Fills the stored Amazon Listing Loader template with the given items.

    Returns (file_bytes, warnings). An item is skipped (and listed in warnings) when it
    has neither an ASIN nor a barcode, since Amazon then has no way to match it to an
    existing listing.
    """
    defaults = defaults or {}
    fulfillment = defaults.get("amazon_fulfillment_channel") or "DEFAULT"  # DEFAULT = merchant-fulfilled, AMAZON_NA = FBA

    wb = openpyxl.load_workbook(LISTING_LOADER_TEMPLATE)
    ws = wb[LISTING_LOADER_SHEET]
    cols = LISTING_LOADER_COLS

    warnings = []
    row = LISTING_LOADER_DATA_ROW
    for item in items:
        asin = (item.get("asin") or "").strip()
        id_type, id_value = _external_id(item)
        if not asin and not id_value:
            warnings.append(f"{item['sku']}: skipped, no ASIN or barcode to match an existing listing")
            continue

        ws.cell(row=row, column=cols["sku"], value=item["sku"][:40])
        # The template's own example row shows "(Default) Create or Edit", but that's an
        # annotation on which dropdown option is the default, not a literal valid value —
        # the Dropdown Lists sheet gives only "Create or Edit" / "Delete". Amazon rejected
        # every row with error 90057 (::record_action unrecognized) until this was fixed.
        ws.cell(row=row, column=cols["listing_action"], value="Create or Edit")
        if id_type:
            ws.cell(row=row, column=cols["id_type"], value=id_type)
            ws.cell(row=row, column=cols["id_value"], value=id_value)
        if asin:
            ws.cell(row=row, column=cols["asin"], value=asin)
        ws.cell(row=row, column=cols["condition"], value=AMAZON_CONDITION.get(item["condition"], "Used - Good"))
        if item.get("condition_note"):
            ws.cell(row=row, column=cols["condition_note"], value=item["condition_note"])
        ws.cell(row=row, column=cols["fulfillment"], value=fulfillment)
        ws.cell(row=row, column=cols["quantity"], value=item["quantity"])
        price = _price(item, "amazon")
        if price is not None:
            ws.cell(row=row, column=cols["price"], value=round(float(price), 2))
        row += 1

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue(), warnings
