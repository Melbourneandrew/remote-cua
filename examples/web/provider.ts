export type Endpoint = { url: string; token: string; binaryAuth?: boolean };
export function parseToken(status: string) {
  const token = status.match(/^Token\s+([a-z0-9_-]{64})/im)?.[1];
  if (!token) throw Error("Missing screen-relay host token");
  return token;
}
