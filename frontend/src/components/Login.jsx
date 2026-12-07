import { useState } from "react";
import { login } from "../api.js";

export default function Login({ onSuccess, misconfigured, needsSetup }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
      onSuccess();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <h1>📦 Media Inventory</h1>
      {misconfigured ? (
        <p className="error">The server has no ADMIN_PASSWORD set. Add it in your environment variables, then redeploy.</p>
      ) : (
        <form onSubmit={submit}>
          {needsSetup && <p className="note">No account yet — sign in with any username and your ADMIN_PASSWORD to create the admin account.</p>}
          <input
            placeholder="Username"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoFocus
          />
          <input
            type="password"
            placeholder={needsSetup ? "ADMIN_PASSWORD" : "Password"}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button className="primary big" disabled={busy || !username || !password}>
            {busy ? "Checking…" : "Sign in"}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      )}
    </div>
  );
}
