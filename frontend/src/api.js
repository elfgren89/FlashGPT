export const PUBLIC_BASE = (process.env.PUBLIC_URL || "").replace(/\/$/, "");
export const API_BASE_URL = (process.env.REACT_APP_API_BASE_URL || `${PUBLIC_BASE}/api`).replace(/\/$/, "");

export async function requestApi(path, options) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, options);
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("Kunde inte ansluta till FlashGPTs server.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(data?.error || `Kunde inte läsa svaret från servern (HTTP ${response.status}).`);
  }
  return data;
}
