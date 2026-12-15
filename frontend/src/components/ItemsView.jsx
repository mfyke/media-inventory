import { useEffect, useState } from "react";
import { bulkUpdateItems, deleteItem, listItems, pushToAmazon, updateItem } from "../api.js";
import { CHANNELS, CONDITION_LABEL, CONDITIONS, MEDIA_ICON, STATUSES } from "../storage.js";

// No photo upload: storing uploaded images would eat into the Postgres plan's storage.
// A hotlinked image_url (e.g. Amazon's own product image, captured via the pricing app)
// costs nothing to show since we never store those bytes ourselves — only a genre icon
// is used as the fallback instead of accepting uploads.
function Thumb({ item }) {
  if (item.image_url) return <img className="thumb" src={item.image_url} alt="" />;
  return <div className={`thumb noimg media-${item.media}`}>{MEDIA_ICON[item.media] || MEDIA_ICON.other}</div>;
}

function ItemCard({ item, categories, onChanged, selected, onToggleSelect, defaultShippingCost }) {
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
    const patch = { [key]: value };
    if (key === "status" && value === "sold" && !draft.sold_on) {
      patch.sold_on = new Date().toISOString().slice(0, 10);
      set("sold_on", patch.sold_on);
    }
    await save(patch);
  }

  // Shipping cost mainly matters for eBay (Amazon FBA items get priced via list_price
  // directly). Switching to eBay persists the Settings default onto the item, but only
  // if nothing's been entered yet — never overwrite a shipping cost the user already set.
  async function changeChannel(channel) {
    set("channel", channel);
    const patch = { channel };
    if (channel === "ebay" && !draft.shipping_cost && defaultShippingCost) {
      patch.shipping_cost = defaultShippingCost;
      set("shipping_cost", defaultShippingCost);
    }
    await save(patch);
  }

  async function remove() {
    if (!confirm(`Delete "${item.title}"?`)) return;
    await deleteItem(item.id);
    onChanged(null, item.id);
  }

  const effectivePrice = draft.list_price ?? (draft.channel === "ebay" ? draft.ebay_price : draft.amazon_price);
  // Falls back to the Settings default live for items whose shipping_cost was never
  // explicitly saved (e.g. was already "ebay" before a default existed, so the
  // channel-change prefill below never had a chance to fire for it).
  const effectiveShippingCost = draft.shipping_cost ?? (draft.channel === "ebay" ? defaultShippingCost : 0);
  const estNet = effectivePrice != null ? effectivePrice - effectiveShippingCost : null;
  const profit = draft.sold_price != null ? (draft.sold_price - draft.cost) * draft.quantity : null;

  return (
    <section className="card item">
      <div className="row between" onClick={() => setOpen((o) => !o)}>
        <div className="row">
          <input
            type="checkbox"
            className="select-box"
            checked={selected}
            onClick={(e) => e.stopPropagation()}
            onChange={() => onToggleSelect(item.id)}
          />
          <Thumb item={item} />
          <div>
            <h3>{item.title}</h3>
            <p className="fine">{item.sku} · {item.media} · qty {item.quantity}</p>
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <b className={effectivePrice ? "pos" : "muted"}>{effectivePrice != null ? `$${Number(effectivePrice).toFixed(2)}` : "—"}</b>
          {estNet != null && effectiveShippingCost > 0 && (
            <p className="fine muted" style={{ margin: "2px 0 0" }}>
              net of shipping ${estNet.toFixed(2)}
            </p>
          )}
          {profit != null && (
            <p className={`fine ${profit >= 0 ? "pos" : "neg"}`} style={{ margin: "2px 0 0" }}>
              {profit >= 0 ? "profit " : "loss "}{profit >= 0 ? "+" : "-"}${Math.abs(profit).toFixed(2)}
            </p>
          )}
        </div>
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
              <select value={draft.channel} onChange={(e) => changeChannel(e.target.value)}>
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
          <div className="row">
            <label className="field">
              <span>Shipping cost ($)</span>
              <input type="number" step="0.01" min="0" value={draft.shipping_cost ?? ""}
                     placeholder={
                       draft.channel === "ebay" && defaultShippingCost
                         ? `default $${defaultShippingCost.toFixed(2)}`
                         : "what it costs you to ship it out"
                     }
                     onChange={(e) => set("shipping_cost", e.target.value)}
                     onBlur={(e) => save({ shipping_cost: e.target.value === "" ? null : Number(e.target.value) || 0 })} />
            </label>
            <label className="field">
              <span>Est. listing price − shipping ($)</span>
              <input type="text" readOnly value={estNet != null ? estNet.toFixed(2) : "—"} />
            </label>
          </div>
          <div className="row">
            <label className="field">
              <span>Gross sale / unit ($)</span>
              <input type="number" step="0.01" min="0" value={draft.sold_gross_price ?? ""}
                     placeholder="what the buyer paid"
                     onChange={(e) => set("sold_gross_price", e.target.value)}
                     onBlur={(e) => save({ sold_gross_price: e.target.value === "" ? null : Number(e.target.value) })} />
            </label>
            <label className="field">
              <span>Net proceeds / unit ($)</span>
              <input type="number" step="0.01" min="0" value={draft.sold_price ?? ""}
                     placeholder="after fees & shipping"
                     onChange={(e) => set("sold_price", e.target.value)}
                     onBlur={(e) => save({ sold_price: e.target.value === "" ? null : Number(e.target.value) })} />
            </label>
          </div>
          <label className="field">
            <span>Sold on</span>
            <input type="date" value={draft.sold_on ?? ""}
                   onChange={(e) => set("sold_on", e.target.value)}
                   onBlur={(e) => save({ sold_on: e.target.value || null })} />
          </label>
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

function BulkBar({ categories, selected, onApplied, onClear }) {
  const [field, setField] = useState("status");
  const [value, setValue] = useState(STATUSES[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushResults, setPushResults] = useState(null);

  const options = {
    status: STATUSES,
    channel: CHANNELS,
    condition: CONDITIONS,
    category_id: categories.map((c) => String(c.id)),
  };

  function changeField(f) {
    setField(f);
    setValue(f === "category_id" ? (categories[0] ? String(categories[0].id) : "") : options[f][0]);
  }

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      const patch = { [field]: field === "category_id" ? (value ? Number(value) : null) : value };
      const { items } = await bulkUpdateItems([...selected], patch);
      onApplied(items);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function push() {
    setPushBusy(true);
    setPushResults(null);
    setError(null);
    try {
      const { results } = await pushToAmazon([...selected]);
      setPushResults(results);
    } catch (err) {
      setError(err.message);
    } finally {
      setPushBusy(false);
    }
  }

  return (
    <section className="card bulk-bar">
      <div className="row between">
        <b>{selected.size} selected</b>
        <button className="ghost small" onClick={onClear}>Clear</button>
      </div>
      <div className="row">
        <select value={field} onChange={(e) => changeField(e.target.value)}>
          <option value="status">Status</option>
          <option value="channel">Channel</option>
          <option value="condition">Condition</option>
          <option value="category_id">Category</option>
        </select>
        {field === "category_id" ? (
          <select value={value} onChange={(e) => setValue(e.target.value)}>
            {categories.length === 0 && <option value="">No categories yet</option>}
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        ) : (
          <select value={value} onChange={(e) => setValue(e.target.value)}>
            {options[field].map((o) => (
              <option key={o} value={o}>{field === "condition" ? CONDITION_LABEL[o] : o}</option>
            ))}
          </select>
        )}
        <button className="primary small" onClick={apply} disabled={busy}>Apply</button>
      </div>
      <div className="row">
        <button className="small" onClick={push} disabled={pushBusy}>
          {pushBusy ? "Pushing…" : "Push to Amazon"}
        </button>
        <small className="hint">Amazon-channel items only; updates price/condition/quantity on an existing listing directly via the API (skips the bulk upload queue).</small>
      </div>
      {error && <p className="error">{error}</p>}
      {pushResults && (
        <ul className="push-results">
          {pushResults.map((r) => (
            <li key={r.id} className={r.ok ? "ok" : "fail"}>
              {r.sku || `#${r.id}`}: {r.ok ? "OK" : (r.issues?.[0]?.message || "Failed")}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const PAGE_SIZE = 50;

export default function ItemsView({ categories, defaultShippingCost = 0 }) {
  const [items, setItems] = useState(null);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState("");
  const [channel, setChannel] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(new Set());

  async function load(targetPage = page) {
    try {
      const params = { page: targetPage, page_size: PAGE_SIZE };
      if (status) params.status = status;
      if (channel) params.channel = channel;
      if (q) params.q = q;
      const data = await listItems(params);
      setItems(data.items);
      setTotal(data.total);
      setStats(data.stats);
      setPage(data.page);
      setSelected(new Set());
    } catch (err) {
      setError(err.message);
    }
  }

  // status/channel/search changes restart at page 1; page-only changes load that page.
  useEffect(() => { load(1); }, [status, channel]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setTimeout(() => load(1), 300);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  function onChanged(updated, removedId) {
    if (removedId != null) {
      load(page); // deleting changes total/pagination, so re-fetch rather than patch locally
    } else if (updated) {
      setItems((list) => list.map((i) => (i.id === updated.id ? { ...i, ...updated } : i)));
    } else {
      load(page);
    }
  }

  function toggleSelect(id) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function onBulkApplied(updatedItems) {
    const byId = new Map(updatedItems.map((i) => [i.id, i]));
    setItems((list) => list.map((i) => (byId.has(i.id) ? { ...i, ...byId.get(i.id) } : i)));
    setSelected(new Set());
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="items">
      {stats && total > 0 && (
        <div className="card stats-bar row">
          <div><span className="fine">Invested</span><b>${stats.invested.toFixed(2)}</b></div>
          <div><span className="fine">Realized profit</span><b className={stats.realized_profit >= 0 ? "pos" : "neg"}>${stats.realized_profit.toFixed(2)}</b></div>
          <div><span className="fine">Sold</span><b>{stats.sold_count} / {total}</b></div>
        </div>
      )}
      <div className="row toolbar">
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="sourced">Sourced</option>
          <option value="listed">Listed</option>
          <option value="shipped">Shipped</option>
          <option value="sold">Sold</option>
        </select>
        <select value={channel} onChange={(e) => setChannel(e.target.value)}>
          <option value="">All channels</option>
          {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input placeholder="Search title, SKU, code…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {items && items.length > 0 && (
        <label className="row select-all">
          <input
            type="checkbox"
            checked={selected.size > 0 && items.every((i) => selected.has(i.id))}
            onChange={(e) => setSelected(e.target.checked ? new Set(items.map((i) => i.id)) : new Set())}
          />
          Select all on this page ({items.length})
        </label>
      )}
      {selected.size > 0 && (
        <BulkBar categories={categories} selected={selected} onApplied={onBulkApplied} onClear={() => setSelected(new Set())} />
      )}
      {error && <p className="error">{error}</p>}
      {items === null ? (
        <div className="loading"><div className="spinner" /></div>
      ) : items.length === 0 ? (
        <p className="note muted">No items yet. Add one, or send items here from the pricing app.</p>
      ) : (
        items.map((item) => (
          <ItemCard
            key={item.id} item={item} categories={categories} onChanged={onChanged}
            selected={selected.has(item.id)} onToggleSelect={toggleSelect}
            defaultShippingCost={defaultShippingCost}
          />
        ))
      )}
      {pageCount > 1 && (
        <div className="row between pager">
          <button className="ghost small" disabled={page <= 1} onClick={() => load(page - 1)}>← Prev</button>
          <span className="fine">Page {page} of {pageCount} · {total} items</span>
          <button className="ghost small" disabled={page >= pageCount} onClick={() => load(page + 1)}>Next →</button>
        </div>
      )}
    </div>
  );
}
