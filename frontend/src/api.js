export class AuthError extends Error {}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

async function request(path, { params, method = "GET", json, body } = {}) {
  const qs = params ? `?${new URLSearchParams(params)}` : "";
  const res = await fetch(path + qs, {
    method,
    credentials: "same-origin",
    headers: json ? { "Content-Type": "application/json" } : undefined,
    body: json ? JSON.stringify(json) : body,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON (e.g. CSV) handled by caller */
  }
  if (!res.ok) {
    const detail = typeof data?.detail === "string" ? data.detail : null;
    if (res.status === 401 && path !== "/api/login") {
      onUnauthorized();
      throw new AuthError(detail || "Not logged in.");
    }
    throw new Error(detail || `Request failed (${res.status})`);
  }
  return data;
}

export const session = () => request("/api/session");
export const login = (username, password) =>
  request("/api/login", { method: "POST", json: { username, password } });
export const logout = () => request("/api/logout", { method: "POST" });
export const account = () => request("/api/account");
export const regenerateApiKey = () => request("/api/account/api-key", { method: "POST" });
export const getExportDefaults = () => request("/api/account/settings");
export const updateExportDefaults = (patch) => request("/api/account/settings", { method: "PATCH", json: patch });

export const listCategories = () => request("/api/categories");
export const createCategory = (name) => request("/api/categories", { method: "POST", json: { name } });
export const deleteCategory = (id) => request(`/api/categories/${id}`, { method: "DELETE" });

export const listItems = (params = {}) => request("/api/items", { params });
export const getItem = (id) => request(`/api/items/${id}`);
export const createItem = (item) => request("/api/items", { method: "POST", json: item });
export const updateItem = (id, patch) => request(`/api/items/${id}`, { method: "PATCH", json: patch });
export const deleteItem = (id) => request(`/api/items/${id}`, { method: "DELETE" });
export const bulkUpdateItems = (ids, patch) => request("/api/items/bulk", { method: "POST", json: { ids, patch } });

export async function uploadPhoto(itemId, file) {
  const form = new FormData();
  form.append("file", file);
  return request(`/api/items/${itemId}/photos`, { method: "POST", body: form });
}
export const deletePhoto = (id) => request(`/api/photos/${id}`, { method: "DELETE" });

export async function exportCsvUrl(channel, { status, ids } = {}) {
  const qs = new URLSearchParams({ channel, ...(status ? { status } : {}), ...(ids ? { ids } : {}) });
  return `/api/export.csv?${qs}`;
}
