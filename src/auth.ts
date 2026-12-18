/** Header wins. Query token is only used when no Authorization header was sent. */
export function bearerFromRequest(authorization: string | undefined, originalUrl: string): string | null {
  if (authorization !== undefined) {
    const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
    return match?.[1] ?? null;
  }
  const queryIndex = originalUrl.indexOf('?');
  if (queryIndex === -1) return null;
  const token = new URLSearchParams(originalUrl.slice(queryIndex + 1)).get('token');
  if (!token) return null;
  return token;
}

/** Admin token is never accepted from the query string. */
export function adminFromRequest(authorization: string | undefined, adminHeader: string | undefined): string | null {
  if (adminHeader !== undefined && adminHeader.trim()) return adminHeader.trim();
  if (authorization !== undefined) {
    const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
    return match?.[1] ?? null;
  }
  return null;
}
