/**
 * In-memory OAuth token store.
 *
 * Stores per-user tokens for Canva, Xero and Google integrations.
 * In production you would persist these in Supabase (encrypted).
 * For the free-tier MVP this in-memory store is sufficient.
 *
 * Key format:  "<provider>:<userId>"   e.g. "xero:42"
 */

export interface StoredToken {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;       // epoch ms
  tenantId?: string;       // Xero tenant
  extra?: Record<string, unknown>;
}

const store = new Map<string, StoredToken>();

export const tokenStore = {
  set(provider: string, userId: number, token: StoredToken): void {
    store.set(`${provider}:${userId}`, token);
  },

  get(provider: string, userId: number): StoredToken | undefined {
    return store.get(`${provider}:${userId}`);
  },

  delete(provider: string, userId: number): void {
    store.delete(`${provider}:${userId}`);
  },

  isExpired(token: StoredToken): boolean {
    // Treat as expired 60 s before actual expiry to give refresh time
    return Date.now() >= token.expiresAt - 60_000;
  },
};