import "server-only";

/**
 * Google OAuth 2.0 (authorization-code flow). Used for:
 *  - "Continue with Google" sign-in (scopes: openid email profile)
 *  - Proving ownership of a YouTube channel and reading its public statistics (scope: youtube.readonly) — tokens are used once and never stored.
 * Configure GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, and add these authorised redirect URIs in Google Cloud Console:
 *   {APP_URL}/api/auth/google/callback   and   {APP_URL}/api/connect/youtube/callback
 * Enable "YouTube Data API v3" for the project. Sensitive scopes need Google app verification before public launch.
 */
export const googleEnabled = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const base = () => process.env.APP_URL ?? "http://localhost:3107";

export function authUrl(opts: { redirectPath: string; scope: string; state: string }) {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: `${base()}${opts.redirectPath}`, response_type: "code",
    scope: opts.scope, state: opts.state, access_type: "online", prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export async function exchangeCode(code: string, redirectPath: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: `${base()}${redirectPath}`, grant_type: "authorization_code" }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status})`);
  return (await res.json()) as { access_token: string; id_token?: string };
}

/** The id_token arrives over TLS straight from Google's token endpoint, so claims are trusted after aud/iss/exp checks (OIDC Core §3.1.3.7). */
export function readIdToken(idToken: string) {
  const claims = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString()) as { iss: string; aud: string; exp: number; sub: string; email?: string; email_verified?: boolean; name?: string };
  if (!["https://accounts.google.com", "accounts.google.com"].includes(claims.iss)) throw new Error("bad issuer");
  if (claims.aud !== process.env.GOOGLE_CLIENT_ID) throw new Error("bad audience");
  if (claims.exp < Date.now() / 1000) throw new Error("expired");
  return claims;
}

export type YouTubeChannel = { id: string; title: string; customUrl?: string; subscribers: number | null; views: number; videos: number };

export async function fetchOwnChannel(accessToken: string): Promise<YouTubeChannel | null> {
  const res = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true", { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`YouTube API error (${res.status})`);
  const j = (await res.json()) as { items?: { id: string; snippet: { title: string; customUrl?: string }; statistics: { subscriberCount?: string; viewCount?: string; videoCount?: string; hiddenSubscriberCount?: boolean } }[] };
  const c = j.items?.[0];
  if (!c) return null;
  return {
    id: c.id, title: c.snippet.title, customUrl: c.snippet.customUrl,
    subscribers: c.statistics.hiddenSubscriberCount ? null : Number(c.statistics.subscriberCount ?? 0),
    views: Number(c.statistics.viewCount ?? 0), videos: Number(c.statistics.videoCount ?? 0),
  };
}
