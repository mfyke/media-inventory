import { useEffect, useState } from "react";
import {
  account, createCategory, deleteCategory, getExportDefaults, regenerateApiKey, updateExportDefaults,
} from "../api.js";

const EXPORT_FIELDS = [
  ["amazon_fulfillment_channel", "Amazon fulfillment channel", "DEFAULT (merchant) or AMAZON_NA (FBA)"],
  ["ebay_category_id", "eBay category ID", "e.g. 11232"],
  ["ebay_location", "eBay item location", "city, state or zip"],
  ["ebay_payment_profile", "eBay payment profile name", ""],
  ["ebay_return_profile", "eBay return profile name", ""],
  ["ebay_shipping_profile", "eBay shipping profile name", ""],
];

export default function SettingsView({ categories, onCategoriesChanged, onLogout, onShippingDefaultChanged }) {
  const [acc, setAcc] = useState(null);
  const [newCategory, setNewCategory] = useState("");
  const [apiKey, setApiKey] = useState(null);
  const [busy, setBusy] = useState(false);
  const [exportDefaults, setExportDefaults] = useState(null);
  const [savedDefaults, setSavedDefaults] = useState(false);
  const [savedShipping, setSavedShipping] = useState(false);

  useEffect(() => { account().then(setAcc).catch(() => {}); }, []);
  useEffect(() => { getExportDefaults().then(setExportDefaults).catch(() => setExportDefaults({})); }, []);

  async function saveExportDefaults(e) {
    e.preventDefault();
    const saved = await updateExportDefaults(exportDefaults);
    setExportDefaults(saved);
    setSavedDefaults(true);
    setTimeout(() => setSavedDefaults(false), 1500);
  }

  async function saveShippingDefault(e) {
    e.preventDefault();
    const saved = await updateExportDefaults({ default_shipping_cost: Number(exportDefaults.default_shipping_cost) || 0 });
    setExportDefaults(saved);
    setSavedShipping(true);
    onShippingDefaultChanged?.();
    setTimeout(() => setSavedShipping(false), 1500);
  }

  async function addCategory(e) {
    e.preventDefault();
    if (!newCategory.trim()) return;
    await createCategory(newCategory.trim());
    setNewCategory("");
    onCategoriesChanged();
  }

  async function removeCategory(id) {
    await deleteCategory(id);
    onCategoriesChanged();
  }

  async function regen() {
    if (apiKey && !confirm("This invalidates the old key everywhere it's used (including the pricing app). Continue?")) return;
    setBusy(true);
    try {
      const { api_key } = await regenerateApiKey();
      setApiKey(api_key);
      setAcc((a) => ({ ...a, has_api_key: true }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settings">
      <section className="card">
        <h3>Account</h3>
        {acc && <p>Signed in as <b>{acc.username}</b>{acc.is_admin ? " (admin)" : ""}</p>}
      </section>

      <section className="card">
        <h3>Pricing app integration</h3>
        <p className="fine">
          Generate a key, then add it in the pricing app's Settings as the inventory API key
          (along with this site's URL) to enable its "Add to inventory" button.
        </p>
        {apiKey ? (
          <>
            <p className="note">Copy this now — it won't be shown again:</p>
            <input readOnly value={apiKey} onFocus={(e) => e.target.select()} />
          </>
        ) : (
          <p className="fine">{acc?.has_api_key ? "A key is already set." : "No key yet."}</p>
        )}
        <button className="ghost small" onClick={regen} disabled={busy}>
          {acc?.has_api_key ? "Regenerate key" : "Generate key"}
        </button>
      </section>

      <section className="card">
        <h3>Shipping</h3>
        <p className="fine">
          Pre-fills the Shipping cost field when an item's channel is set to eBay (Amazon FBA
          items are priced via list price directly, so this is mainly an eBay thing). Still
          editable per item.
        </p>
        {exportDefaults && (
          <form onSubmit={saveShippingDefault}>
            <label className="field">
              <span>Default shipping cost for eBay ($)</span>
              <input
                type="number" step="0.01" min="0"
                value={exportDefaults.default_shipping_cost ?? ""}
                placeholder="e.g. 4.50"
                onChange={(e) => setExportDefaults((d) => ({ ...d, default_shipping_cost: e.target.value }))}
              />
            </label>
            <button className="ghost small">{savedShipping ? "Saved ✓" : "Save"}</button>
          </form>
        )}
      </section>

      <section className="card">
        <h3>Export defaults</h3>
        <p className="fine">
          Filled into every row of the exported CSV automatically, so you don't have to add
          the same account-wide values to each listing by hand.
        </p>
        {exportDefaults && (
          <form onSubmit={saveExportDefaults}>
            {EXPORT_FIELDS.map(([key, label, placeholder]) => (
              <label key={key} className="field">
                <span>{label}</span>
                <input
                  value={exportDefaults[key] ?? ""}
                  placeholder={placeholder}
                  onChange={(e) => setExportDefaults((d) => ({ ...d, [key]: e.target.value }))}
                />
              </label>
            ))}
            <button className="ghost small">{savedDefaults ? "Saved ✓" : "Save defaults"}</button>
          </form>
        )}
      </section>

      <section className="card">
        <h3>Categories</h3>
        <ul className="plain">
          {categories.map((c) => (
            <li key={c.id} className="row between">
              {c.name}
              <button className="ghost small" onClick={() => removeCategory(c.id)}>Remove</button>
            </li>
          ))}
        </ul>
        <form className="row" onSubmit={addCategory}>
          <input placeholder="New category" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} />
          <button className="ghost small">Add</button>
        </form>
      </section>

      <button className="ghost" onClick={onLogout}>Log out of this device</button>
    </div>
  );
}
