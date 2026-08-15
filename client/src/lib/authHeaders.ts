export type PreviewAuthOptions = {
  dev: boolean;
  enabled: boolean;
  rawCookie?: string | null;
};

export function getClientAuthHeaders({ dev, enabled, rawCookie }: PreviewAuthOptions): Record<string, string> {
  if (!dev || !enabled || !rawCookie) return {};

  const pair = rawCookie.split(";").find(value => value.trim().startsWith("manus-cookie="));
  const token = pair?.trim().slice("manus-cookie=".length);
  return token ? { Authorization: `Bearer ${token}` } : {};
}
