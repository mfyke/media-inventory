import { useCallback, useEffect, useState } from "react";
import { getExportDefaults, listCategories, logout, session, setUnauthorizedHandler } from "./api.js";
import Login from "./components/Login.jsx";
import AddView from "./components/AddView.jsx";
import ItemsView from "./components/ItemsView.jsx";
import ExportView from "./components/ExportView.jsx";
import SettingsView from "./components/SettingsView.jsx";

const TABS = [
  ["items", "Inventory", "▦"],
  ["add", "Add", "＋"],
  ["export", "Export", "⇩"],
  ["settings", "Settings", "⚙"],
];

export default function App() {
  const [tab, setTab] = useState("items");
  const [auth, setAuth] = useState(null); // { authenticated, needsSetup, misconfigured }
  const [categories, setCategories] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [defaultShippingCost, setDefaultShippingCost] = useState(0);

  useEffect(() => {
    setUnauthorizedHandler(() => setAuth((a) => ({ ...a, authenticated: false })));
    session()
      .then((s) => setAuth({ authenticated: s.authenticated, needsSetup: s.needs_setup, misconfigured: s.misconfigured }))
      .catch(() => setAuth({ authenticated: false, needsSetup: false, misconfigured: false }));
  }, []);

  const loadCategories = useCallback(() => {
    listCategories().then((d) => setCategories(d.categories)).catch(() => {});
  }, []);

  const loadShippingDefault = useCallback(() => {
    getExportDefaults()
      .then((s) => setDefaultShippingCost(Number(s.default_shipping_cost) || 0))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (auth?.authenticated) {
      loadCategories();
      loadShippingDefault();
    }
  }, [auth?.authenticated, loadCategories, loadShippingDefault]);

  if (!auth) return <div className="loading"><div className="spinner" /></div>;
  if (!auth.authenticated) {
    return (
      <Login
        misconfigured={auth.misconfigured}
        needsSetup={auth.needsSetup}
        onSuccess={() => setAuth({ authenticated: true, needsSetup: false, misconfigured: false })}
      />
    );
  }

  async function doLogout() {
    try { await logout(); } catch { /* ignore */ }
    setAuth({ authenticated: false, needsSetup: false, misconfigured: false });
  }

  return (
    <div className="app">
      <header>
        <h1>📦 Media Inventory</h1>
      </header>

      <main>
        {tab === "items" ? (
          <ItemsView key={refreshKey} categories={categories} defaultShippingCost={defaultShippingCost} />
        ) : tab === "add" ? (
          <AddView
            defaultShippingCost={defaultShippingCost}
            onAdded={() => { setTab("items"); setRefreshKey((k) => k + 1); }}
          />
        ) : tab === "export" ? (
          <ExportView />
        ) : (
          <SettingsView
            categories={categories} onCategoriesChanged={loadCategories} onLogout={doLogout}
            onShippingDefaultChanged={loadShippingDefault}
          />
        )}
      </main>

      <nav className="tabs">
        {TABS.map(([id, label, icon]) => (
          <button key={id} className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
            <span className="ico">{icon}</span>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
