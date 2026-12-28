import { fetchJson } from "./http";

const KEY = "scrobbler_auth";
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

export interface AuthResult {
  authenticated: boolean;
  hasLastfm?: boolean;
  lastfmUsername?: string;
  discordUsername?: string;
}

export function peekAuthUser(): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const { user, at } = JSON.parse(raw);
    return user && Date.now() - at < MAX_AGE_MS ? user : null;
  } catch {
    return null;
  }
}

export function clearAuth(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    return;
  }
}

export async function checkAuth(): Promise<AuthResult> {
  const data = await fetchJson<AuthResult>("/api/auth-check", {
    credentials: "include",
  });
  try {
    if (data.authenticated && data.lastfmUsername) {
      localStorage.setItem(
        KEY,
        JSON.stringify({ user: data.lastfmUsername, at: Date.now() }),
      );
    } else {
      localStorage.removeItem(KEY);
    }
  } catch {
    return data;
  }
  return data;
}
