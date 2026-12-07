import { useEffect, useState } from "react";
import { deleteItem, listItems, updateItem, uploadPhoto } from "../api.js";
import { CHANNELS, CONDITION_LABEL, CONDITIONS, STATUSES } from "../storage.js";

function Thumb({ item, onChanged }) {
  const [busy, setBusy] = useState(false);
  const src = item.photo_key ? `/api/photos/${item.photo_key}` : item.image_url;

  async function pick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      await uploadPhoto(item.id, file);
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <label className="thumb">
      {src ? <img src={src} alt="" /> : <div className="noimg sm">{item.media[0].toUpperCase()}</div>}
      <input type="file" accept="image/*" capture="environment" hidden onChange={pick} disabled={busy} />
    </label>
  );
}

function ItemCard({ item, categories, onChanged }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(item);
  useEffect(() => setDraft(item), [item]);

  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));

  async function save(patch) {
    const updated = await updateItem(item.id, patch);
    onChanged(updated);
  }

  async function saveField(key, value) {
    set(key, value);
    await save({ [key]: value });
  }

  async function remove() {
    if (!confirm(`Delete "${item.title}"?`)) return;
    await deleteItem(item.id);
    onChanged(null, item.id);
  }

  const effectivePrice = draft.list_price ?? (draft.channel === "ebay" ? draft.ebay_price : draft.amazon_price);

  return (
    <section className="card item">
      <div className="row between" onClick={() => setOpen((o) => !o)}>
        <div className="row">
          <Thumb item={item} onChanged={() => onChanged()} />
          <div>
            <h3>{item.title}</h3>
            <p className="fine">{item.sku} · {item.media} · qty {item.quantity}</p>
          </div>
        </div>
        <b className={effectivePrice ? "pos" : "muted"}>{effectivePrice != null ? `$${Number(effectivePrice).toFixed(2)}` : "—"}</b>
      </div>

      {open && (
        <div className="item-edit">
          <div className="row">
            <label className="field">
              <span>Status</span>
              <select value={draft.status} onChange={(e) => saveField("status", e.target.value)}>
                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Channel</span>
              <select value={draft.channel} onChange={(e) => saveField("channel", e.target.value)}>
                {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          </div>
          <div className="row">
            <label className="field">
              <span>Condition</span>
              <select value={draft.condition} onChange={(e) => saveField("condition", e.target.value)}>
                {CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Quantity</span>
              <input type="number" min="1" value={draft.quantity}
                     onChange={(e) => set("quantity", e.target.value)}
                     onBlur={(e) => save({ quantity: Number(e.target.value) || 1 })} />
            </label>
          </div>
          <div className="row">
            <label className="field">
              <span>List price override ($)</span>
              <input type="number" step="0.01" min="0" value={draft.list_price ?? ""}
                     placeholder="auto"
                     onChange={(e) => set("list_price", e.target.value)}
                     onBlur={(e) => save({ list_price: e.target.value === "" ? null : Number(e.target.value) })} />
            </label>
            <label className="field">
              <span>Cost ($)</span>
              <input type="number" step="0.01" min="0" value={draft.cost ?? 0}
                     onChange={(e) => set("cost", e.target.value)}
                     onBlur={(e) => save({ cost: Number(e.target.value) || 0 })} />
            </label>
          </div>
          <label className="field">
            <span>Category</span>
            <select value={draft.category_id ?? ""} onChange={(e) => saveField("category_id", e.target.value ? Number(e.target.value) : null)}>
              <option value="">—</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>SKU</span>
            <input value={draft.sku} onChange={(e) => set("sku", e.target.value)} onBlur={(e) => save({ sku: e.target.value })} />
          </label>
          <label className="field">
            <span>Notes</span>
            <input value={draft.notes ?? ""} onChange={(e) => set("notes", e.target.value)} onBlur={(e) => save({ notes: e.target.value || null })} />
          </label>
          <p className="fine">
            Amazon ref {draft.amazon_price != null ? `$${draft.amazon_price.toFixed(2)}` : "—"}
            {" · "}eBay ref {draft.ebay_price != null ? `$${draft.ebay_price.toFixed(2)}` : "—"}
            {draft.asin ? ` · ASIN ${draft.asin}` : ""}{draft.code ? ` · ${draft.code}` : ""}
          </p>
          <button type="button" className="ghost small danger" onClick={remove}>Delete item</button>
        </div>
      )}
    </section>
  );
}

export default function ItemsView({ categories }) {
  const [items, setItems] = useState(null);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState(null);

  async function load() {
    try {
      const params = {};
      if (status) params.status = status;
      if (q) params.q = q;
      const data = await listItems(params);
      setItems(data.items);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { load(); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  function onChanged(updated, removedId) {
    if (removedId != null) {
      setItems((list) => list.filter((i) => i.id !== removedId));
    } else if (updated) {
      setItems((list) => list.map((i) => (i.id === updated.id ? { ...i, ...updated } : i)));
    } else {
      load();
    }
  }

  return (
    <div className="items">
      <div className="row toolbar">
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="sourced">Sourced</option>
          <option value="listed">Listed</option>
          <option value="shipped">Shipped</option>
          <option value="sold">Sold</option>
        </select>
        <form onSubmit={(e) => { e.preventDefault(); load(); }} style={{ flex: 1 }}>
          <input placeholder="Search title, SKU, code…" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
      </div>
      {error && <p className="error">{error}</p>}
      {items === null ? (
        <div className="loading"><div className="spinner" /></div>
      ) : items.length === 0 ? (
        <p className="note muted">No items yet. Add one, or send items here from the pricing app.</p>
      ) : (
        items.map((item) => (
          <ItemCard key={item.id} item={item} categories={categories} onChanged={onChanged} />
        ))
      )}
    </div>
  );
}
