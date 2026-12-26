export const query = (params = {}) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    for (const item of [value].flat()) if (item !== undefined && item !== null && item !== "") search.append(key, item);
  const text = search.toString();
  return text ? `?${text}` : "";
};

async function request(method, url, body) {
  const form = body instanceof FormData;
  const response = await fetch(`/api${url}`, {
    method,
    headers: { "X-Requested-With": "spt", ...(body && !form ? { "Content-Type": "application/json" } : {}) },
    body: body && !form ? JSON.stringify(body) : body,
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && !url.startsWith("/auth/")) window.location.reload();
  if (!response.ok) throw new Error(data.detail || "The server did not respond. Please try again.");
  return data;
}

export const api = {
  get: (url) => request("GET", url),
  post: (url, body = {}) => request("POST", url, body),
  put: (url, body = {}) => request("PUT", url, body),
  del: (url, body) => request("DELETE", url, body),
};

export const rupees = (paise) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format((paise || 0) / 100);
export const toPaise = (value) => Math.round(Number(value || 0) * 100);
export const day = (value) =>
  value ? new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-";
export const titleCase = (text = "") =>
  text
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
