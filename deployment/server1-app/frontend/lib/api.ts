import { getKeycloak } from "./keycloak";

// adds the Bearer token, refreshing it if needed
export async function api<T = unknown>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const kc = getKeycloak();
  if (kc.token) {
    await kc.updateToken(30).catch(() => {});
  }
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(kc.token ? { Authorization: `Bearer ${kc.token}` } : {}),
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`${res.status} ${res.statusText}${body ? ` — ${body}` : ""}`);
  }
  return (res.status === 204 ? null : await res.json()) as T;
}
