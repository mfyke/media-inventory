import { useState } from "react";

export default function ExportView() {
  const [channel, setChannel] = useState("amazon");
  const [status, setStatus] = useState("sourced");

  const qs = new URLSearchParams({ channel, ...(status ? { status } : {}) });
  const href = `/api/export.csv?${qs}`;

  return (
    <div className="export">
      <section className="card">
        <h3>Export listing CSV</h3>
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
            ? "Columns: sku, asin, upc/ean/isbn, title, price, quantity, condition, condition note, photo URL. Use this to fill in Amazon's category flat-file template, or a repricer/listing tool that accepts CSV."
            : "Columns match eBay's bulk \"Add\" listing fields (Action, CustomLabel, Title, ConditionID, PicURL, Quantity, Format, Duration, StartPrice, Description) for the Seller Hub bulk uploader."}
        </p>
        <p className="fine">Price used per row: your list-price override if set, otherwise the reference price from the pricing app for that marketplace.</p>
      </section>
    </div>
  );
}
