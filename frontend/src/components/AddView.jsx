import { useState } from "react";
import Scanner from "./Scanner.jsx";
import { createItem } from "../api.js";
import { CHANNELS, CONDITION_LABEL, CONDITIONS, MEDIA_TYPES } from "../storage.js";

const EMPTY = {
  title: "", code: "", media: "other", condition: "good", quantity: 1,
  cost: "", source: "", channel: "amazon", list_price: "", shipping_cost: "", notes: "",
};

export default function AddView({ onAdded, defaultShippingCost = 0 }) {
  const [scanning, setScanning] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [shippingTouched, setShippingTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  // Shipping cost mainly matters for eBay (Amazon FBA items get priced via list_price
  // directly), so the env-var default only kicks in there, and only until the user types
  // their own value — picking a channel never clobbers a value they've already set.
  function setChannel(channel) {
    set("channel", channel);
    if (!shippingTouched) {
      set("shipping_cost", channel === "ebay" && defaultShippingCost ? String(defaultShippingCost) : "");
    }
  }

  function setShippingCost(value) {
    setShippingTouched(true);
    set("shipping_cost", value);
  }

  async function submit(e) {
    e.preventDefault();
    if (!form.title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const item = await createItem({
        ...form,
        quantity: Number(form.quantity) || 1,
        cost: Number(form.cost) || 0,
        list_price: form.list_price === "" ? null : Number(form.list_price),
        shipping_cost: Number(form.shipping_cost) || 0,
        code: form.code || null,
        source: form.source || null,
        notes: form.notes || null,
      });
      setForm(EMPTY);
      setShippingTouched(false);
      onAdded(item);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="add">
      {scanning ? (
        <>
          <Scanner onDetect={(code) => { set("code", code); setScanning(false); }} />
          <button className="ghost small" onClick={() => setScanning(false)}>Cancel scan</button>
        </>
      ) : (
        <form className="card form" onSubmit={submit}>
          <label className="field">
            <span>Barcode</span>
            <div className="row">
              <input value={form.code} onChange={(e) => set("code", e.target.value)} placeholder="ISBN / UPC / EAN" />
              <button type="button" className="ghost small" onClick={() => setScanning(true)}>📷 Scan</button>
            </div>
          </label>
          <label className="field">
            <span>Title *</span>
            <input value={form.title} onChange={(e) => set("title", e.target.value)} required />
          </label>
          <label className="field">
            <span>Media</span>
            <select value={form.media} onChange={(e) => set("media", e.target.value)}>
              {MEDIA_TYPES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Condition</span>
            <select value={form.condition} onChange={(e) => set("condition", e.target.value)}>
              {CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}
            </select>
          </label>
          <div className="row">
            <label className="field">
              <span>Quantity</span>
              <input type="number" min="1" value={form.quantity} onChange={(e) => set("quantity", e.target.value)} />
            </label>
            <label className="field">
              <span>Cost ($)</span>
              <input type="number" step="0.01" min="0" value={form.cost} onChange={(e) => set("cost", e.target.value)} />
            </label>
          </div>
          <label className="field">
            <span>Channel</span>
            <select value={form.channel} onChange={(e) => setChannel(e.target.value)}>
              {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="field">
            <span>List price override ($)</span>
            <input type="number" step="0.01" min="0" value={form.list_price} onChange={(e) => set("list_price", e.target.value)} placeholder="leave blank to use suggested price" />
          </label>
          <label className="field">
            <span>Shipping cost ($)</span>
            <input
              type="number" step="0.01" min="0" value={form.shipping_cost}
              onChange={(e) => setShippingCost(e.target.value)}
              placeholder={form.channel === "ebay" && defaultShippingCost ? `default $${defaultShippingCost.toFixed(2)}` : "what it costs you to ship it out"}
            />
          </label>
          <label className="field">
            <span>Source</span>
            <input value={form.source} onChange={(e) => set("source", e.target.value)} placeholder="e.g. Goodwill, library sale" />
          </label>
          <label className="field">
            <span>Notes</span>
            <input value={form.notes} onChange={(e) => set("notes", e.target.value)} />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="primary big" disabled={busy || !form.title.trim()}>
            {busy ? "Adding…" : "Add to inventory"}
          </button>
        </form>
      )}
    </div>
  );
}
