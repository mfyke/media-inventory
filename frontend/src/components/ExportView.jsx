import { useState } from "react";
import { downloadAmazonListingLoader } from "../api.js";

export default function ExportView() {
  const [channel, setChannel] = useState("amazon");
  const [status, setStatus] = useState("sourced");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [skipped, setSkipped] = useState(null);

  const qs = new URLSearchParams({ channel, ...(status ? { status } : {}) });
  const href = `/api/export.csv?${qs}`;

  async function downloadListingLoader() {
    setBusy(true);
    setError(null);
    setSkipped(null);
    try {
      const { skippedCount, skippedDetail } = await downloadAmazonListingLoader({ status: status || undefined });
      if (skippedCount > 0) setSkipped(skippedDetail);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="export">
      {channel === "amazon" && (
        <section className="card">
          <h3>Amazon Listing Loader (.xlsm)</h3>
          <p className="fine">
            The actual file Seller Central accepts — Inventory → Add Products via Upload.
            Fills your selected items into Amazon's own template, matched to existing listings
            by ASIN/barcode. Items with neither are skipped and listed below.
          </p>
          <label className="field">
            <span>Status filter</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All items</option>
              <option value="sourced">Sourced (not yet listed)</option>
              <option value="listed">Listed</option>
              <option value="shipped">Shipped</option>
              <option value="sold">Sold</option>
            </select>
          </label>
          <button className="primary big" style={{ width: "100%" }} onClick={downloadListingLoader} disabled={busy}>
            {busy ? "Building…" : "⬇ Download Listing Loader"}
          </button>
          {error && <p className="error">{error}</p>}
          {skipped && <p className="note muted">Skipped: {skipped}</p>}
        </section>
      )}

      <section className="card">
        <h3>Export reference CSV</h3>
        <label className="field">
          <span>Marketplace</span>
          <div className="seg">
            {["amazon", "ebay"].map((c) => (
              <button key={c} className={channel === c ? "on" : ""} onClick={() => setChannel(c)}>
                {c === "amazon" ? "Amazon" : "eBay"}
              </button>
            ))}
          </div>
        </label>
        <label className="field">
          <span>Status filter</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All items</option>
            <option value="sourced">Sourced (not yet listed)</option>
            <option value="listed">Listed</option>
            <option value="shipped">Shipped</option>
            <option value="sold">Sold</option>
          </select>
        </label>
        <a className="primary big" style={{ display: "block", textAlign: "center" }} href={href}>
          ⬇ Download {channel === "amazon" ? "Amazon" : "eBay"} CSV
        </a>
        <p className="fine">
          {channel === "amazon"
            ? "A human-readable reference only — this plain CSV is not uploadable anywhere on Amazon. Use the Listing Loader above for actual bulk listing."
            : "Columns match eBay's bulk \"Add\" listing fields (Action, CustomLabel, Title, ConditionID, PicURL, Quantity, Format, Duration, StartPrice, Description) for the Seller Hub bulk uploader."}
        </p>
        <p className="fine">Price used per row: your list-price override if set, otherwise the reference price from the pricing app for that marketplace.</p>
      </section>
    </div>
  );
}
