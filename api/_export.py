"""CSV builders for Amazon and eBay bulk-listing uploads.

Neither marketplace accepts a plain CSV for every case (Amazon's real flat files are
category-specific .xlsm templates; eBay's Seller Hub bulk editor has dozens of optional
columns). These give you a clean starting file with the columns resellers actually need
(SKU, condition, price, quantity, a photo URL) that you copy into the marketplace's own
template or map in Seller Hub's bulk uploader.
"""
import csv
import io
from typing import Optional

AMAZON_CONDITION = {
    "new": "New",
    "like_new": "UsedLikeNew",
    "very_good": "UsedVeryGood",
    "good": "UsedGood",
    "acceptable": "UsedAcceptable",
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


def amazon_csv(items: list[dict], base_url: str) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([
        "sku", "asin", "upc_ean_isbn", "title", "price", "quantity",
        "condition-type", "condition-note", "photo-url",
    ])
    for item in items:
        w.writerow([
            item["sku"], item.get("asin") or "", item.get("code") or "", item["title"],
            _price(item, "amazon") or "", item["quantity"],
            AMAZON_CONDITION.get(item["condition"], "UsedGood"), item.get("condition_note") or "",
            _photo_url(item, base_url),
        ])
    return buf.getvalue()


def ebay_csv(items: list[dict], base_url: str) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([
        "Action", "CustomLabel", "Title", "ConditionID", "PicURL", "Quantity",
        "Format", "Duration", "StartPrice", "Description",
    ])
    for item in items:
        desc = item.get("notes") or item.get("condition_note") or item["title"]
        w.writerow([
            "Add", item["sku"], item["title"][:80], EBAY_CONDITION_ID.get(item["condition"], "3000"),
            _photo_url(item, base_url), item["quantity"], "FixedPrice", "GTC",
            _price(item, "ebay") or "", desc,
        ])
    return buf.getvalue()
