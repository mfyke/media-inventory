import { useEffect, useState } from "react";
import { account, createCategory, deleteCategory, regenerateApiKey } from "../api.js";

export default function SettingsView({ categories, onCategoriesChanged, onLogout }) {
  const [acc, setAcc] = useState(null);
  const [newCategory, setNewCategory] = useState("");
  const [apiKey, setApiKey] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { account().then(setAcc).catch(() => {}); }, []);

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
