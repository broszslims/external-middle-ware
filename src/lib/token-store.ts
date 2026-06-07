/**
 * Supabase-backed OAuth token store.
 *
 * Replaces the in-memory Map with a persistent `oauth_tokens` table in
 * Supabase so tokens survive Heroku dyno restarts and deploys.
 *
 * Table DDL (run once in Supabase SQL editor):
 *
 *   create table if not exists oauth_tokens (
 *     id           bigserial primary key,
 *     provider     text        not null,
 *     user_id      integer     not null,
 *     access_token text        not null,
 *     refresh_token text,
 *     expires_at   bigint      not null,
 *     tenant_id    text,
 *     extra        jsonb,
 *     updated_at   timestamptz not null default now(),
 *     unique (provider, user_id)
 *   );
 */

import { createClient } from '@supabase/supabase-js';

export interface StoredToken {
  accessToken:  string;
  refreshToken?: string;
  expiresAt:    number;       // epoch ms
  tenantId?:    string;       // Xero tenant
  extra?:       Record<string, unknown>;
}

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const TABLE = 'oauth_tokens';

export const tokenStore = {

  async set(provider: string, userId: number, token: StoredToken): Promise<void> {
    const { error } = await supabase.from(TABLE).upsert(
      {
        provider,
        user_id:       userId,
        access_token:  token.accessToken,
        refresh_token: token.refreshToken ?? null,
        expires_at:    token.expiresAt,
        tenant_id:     token.tenantId    ?? null,
        extra:         token.extra       ?? null,
        updated_at:    new Date().toISOString(),
      },
      { onConflict: 'provider,user_id' }
    );
    if (error) throw new Error(`tokenStore.set failed: ${error.message}`);
  },

  async get(provider: string, userId: number): Promise<StoredToken | undefined> {
    const { data, error } = await supabase
      .from(TABLE)
      .select('*')
      .eq('provider', provider)
      .eq('user_id', userId)
      .single();

    if (error || !data) return undefined;

    return {
      accessToken:  data.access_token,
      refreshToken: data.refresh_token  ?? undefined,
      expiresAt:    Number(data.expires_at),
      tenantId:     data.tenant_id      ?? undefined,
      extra:        data.extra          ?? undefined,
    };
  },

  async delete(provider: string, userId: number): Promise<void> {
    const { error } = await supabase
      .from(TABLE)
      .delete()
      .eq('provider', provider)
      .eq('user_id', userId);
    if (error) throw new Error(`tokenStore.delete failed: ${error.message}`);
  },

  isExpired(token: StoredToken): boolean {
    // Treat as expired 60 s before actual expiry to give refresh time
    return Date.now() >= token.expiresAt - 60_000;
  },
};