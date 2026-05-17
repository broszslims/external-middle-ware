/**
 * Canva Connect API Integration Service
 *
 * Free-tier scope (no Canva Enterprise required):
 *   - OAuth 2.0 PKCE flow
 *   - List and export designs
 *   - Upload brand assets (images, logos)
 *   - Create design from template using Data Connectors
 *   - Auto-fill template with SME data (marketing assets, reports)
 *
 * Env vars required:
 *   CANVA_CLIENT_ID
 *   CANVA_CLIENT_SECRET
 *   CANVA_REDIRECT_URI    e.g. http://localhost:8080/api/integrations/canva/callback
 *
 * API docs: https://www.canva.dev/docs/connect/
 */

import axios from 'axios';
import crypto from 'crypto';
import { tokenStore, type StoredToken } from '../lib/token-store';
import { AuthError } from '../lib/errors';

const CANVA_API     = 'https://api.canva.com/rest/v1';
const CANVA_AUTH    = 'https://www.canva.com/api/oauth/authorize';
const CANVA_TOKEN   = 'https://api.canva.com/rest/v1/oauth/token';

// PKCE helpers
function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

function generateVerifier(): string {
  return base64url(crypto.randomBytes(32));
}

function generateChallenge(verifier: string): string {
  return base64url(crypto.createHash('sha256').update(verifier).digest());
}

// Temp PKCE verifier store (keyed by state param)
const pkceStore = new Map<string, string>();

// ─── helpers ─────────────────────────────────────────────────────────────────

function cfg() {
  const clientId     = process.env.CANVA_CLIENT_ID;
  const clientSecret = process.env.CANVA_CLIENT_SECRET;
  const redirectUri  = process.env.CANVA_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    throw new AuthError('Canva integration is not configured. Add CANVA_CLIENT_ID, CANVA_CLIENT_SECRET and CANVA_REDIRECT_URI to .env');
  }
  return { clientId, clientSecret, redirectUri };
}

async function refreshIfNeeded(userId: number): Promise<StoredToken> {
  const token = tokenStore.get('canva', userId);
  if (!token) throw new AuthError('Canva not connected. Please connect via /api/integrations/canva/connect');

  if (!tokenStore.isExpired(token)) return token;

  const { clientId, clientSecret } = cfg();
  const res = await axios.post(
    CANVA_TOKEN,
    new URLSearchParams({
      grant_type:    'refresh_token',
      refresh_token: token.refreshToken ?? '',
      client_id:     clientId,
      client_secret: clientSecret,
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  );

  const refreshed: StoredToken = {
    accessToken:  res.data.access_token,
    refreshToken: res.data.refresh_token ?? token.refreshToken,
    expiresAt:    Date.now() + (res.data.expires_in ?? 3600) * 1000,
  };
  tokenStore.set('canva', userId, refreshed);
  return refreshed;
}

async function canvaGet(userId: number, path: string, params?: Record<string, string>) {
  const token = await refreshIfNeeded(userId);
  const res = await axios.get(`${CANVA_API}${path}`, {
    headers: { Authorization: `Bearer ${token.accessToken}` },
    params,
  });
  return res.data;
}

async function canvaPost(userId: number, path: string, body: unknown) {
  const token = await refreshIfNeeded(userId);
  const res = await axios.post(`${CANVA_API}${path}`, body, {
    headers: {
      Authorization:  `Bearer ${token.accessToken}`,
      'Content-Type': 'application/json',
    },
  });
  return res.data;
}

// ─── public API ──────────────────────────────────────────────────────────────

export class CanvaService {

  /** Step 1 — Build the PKCE authorization URL */
  static getAuthUrl(): { url: string; state: string } {
    const { clientId, redirectUri } = cfg();
    const state    = crypto.randomBytes(16).toString('hex');
    const verifier = generateVerifier();
    const challenge = generateChallenge(verifier);
    pkceStore.set(state, verifier);

    const params = new URLSearchParams({
      response_type:         'code',
      client_id:             clientId,
      redirect_uri:          redirectUri,
      scope:                 'design:content:read design:content:write asset:read asset:write',
      state,
      code_challenge:        challenge,
      code_challenge_method: 'S256',
    });

    return { url: `${CANVA_AUTH}?${params.toString()}`, state };
  }

  /** Step 2 — Exchange auth code for tokens */
  static async handleCallback(userId: number, code: string, state: string): Promise<void> {
    const { clientId, clientSecret, redirectUri } = cfg();
    const verifier = pkceStore.get(state);
    if (!verifier) throw new AuthError('Invalid or expired OAuth state.');
    pkceStore.delete(state);

    const res = await axios.post(
      CANVA_TOKEN,
      new URLSearchParams({
        grant_type:    'authorization_code',
        code,
        redirect_uri:  redirectUri,
        client_id:     clientId,
        client_secret: clientSecret,
        code_verifier: verifier,
      }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
    );

    tokenStore.set('canva', userId, {
      accessToken:  res.data.access_token,
      refreshToken: res.data.refresh_token,
      expiresAt:    Date.now() + (res.data.expires_in ?? 3600) * 1000,
    });
  }

  static disconnect(userId: number): void {
    tokenStore.delete('canva', userId);
  }

  static status(userId: number): { connected: boolean; expiresAt?: string; expired?: boolean } {
    const token = tokenStore.get('canva', userId);
    if (!token) return { connected: false };
    return {
      connected: true,
      expiresAt: new Date(token.expiresAt).toISOString(),
      expired:   tokenStore.isExpired(token),
    };
  }

  // ── Design operations ───────────────────────────────────────────────────────

  /** List user's Canva designs (paginated) */
  static async listDesigns(userId: number, query?: string, continuationToken?: string) {
    const params: Record<string, string> = {};
    if (query) params['query'] = query;
    if (continuationToken) params['continuation'] = continuationToken;
    const data = await canvaGet(userId, '/designs', params);
    return {
      designs:      (data.items ?? []) as CanvaDesign[],
      continuation: data.continuation as string | undefined,
    };
  }

  /** Get a single design */
  static async getDesign(userId: number, designId: string): Promise<CanvaDesign> {
    const data = await canvaGet(userId, `/designs/${designId}`);
    return data.design as CanvaDesign;
  }

  /**
   * Export a design as PDF, PNG, JPG, PPTX, MP4, GIF, SVG
   * Returns a download URL (valid for a short time)
   */
  static async exportDesign(
    userId: number,
    designId: string,
    format: 'pdf' | 'png' | 'jpg' | 'pptx' | 'gif' | 'svg' = 'pdf'
  ): Promise<CanvaExport> {
    const data = await canvaPost(userId, `/designs/${designId}/exports`, {
      format: { type: format.toUpperCase() },
    });

    // Poll until complete (Canva exports are async)
    const jobId = data.job?.id;
    if (!jobId) throw new AuthError('Export job not started.');

    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const status = await canvaGet(userId, `/exports/${jobId}`);
      if (status.job?.status === 'success') {
        return status.job as CanvaExport;
      }
      if (status.job?.status === 'failed') {
        throw new AuthError('Canva export failed.');
      }
    }
    throw new AuthError('Canva export timed out.');
  }

  // ── Asset operations ────────────────────────────────────────────────────────

  /** List uploaded brand assets */
  static async listAssets(userId: number, continuationToken?: string) {
    const params: Record<string, string> = {};
    if (continuationToken) params['continuation'] = continuationToken;
    const data = await canvaGet(userId, '/assets', params);
    return {
      assets:       (data.items ?? []) as CanvaAsset[],
      continuation: data.continuation as string | undefined,
    };
  }

  /**
   * Create a design from a template using auto-fill data.
   *
   * This is the key workflow automation function:
   * Pass in SME business data (name, logo URL, financial figures, etc.)
   * and Canva populates a template to produce a ready-to-use marketing asset.
   *
   * templateId: Canva template design ID (from listDesigns on a template folder)
   * data: key-value pairs matching the template's data fields
   */
  static async autofillTemplate(
    userId: number,
    templateId: string,
    fillData: Record<string, string>
  ): Promise<CanvaAutofillJob> {
    const fields = Object.entries(fillData).map(([name, value]) => ({
      name,
      type: 'text',
      text: { text: value },
    }));

    const data = await canvaPost(userId, '/autofills', {
      brand_template_id: templateId,
      data:              fields,
    });

    return data as CanvaAutofillJob;
  }

  /**
   * Generate a branded marketing asset for an SME workflow template.
   * Combines XeroService data + Canva autofill.
   */
  static async generateWorkflowAsset(
    userId: number,
    templateId: string,
    smeData: {
      businessName: string;
      sector:       string;
      reportPeriod: string;
      revenue?:     string;
      outstanding?: string;
      metric1?:     string;
      metric2?:     string;
    }
  ): Promise<CanvaAutofillJob> {
    return CanvaService.autofillTemplate(userId, templateId, {
      'business_name':  smeData.businessName,
      'sector':         smeData.sector,
      'report_period':  smeData.reportPeriod,
      'revenue':        smeData.revenue        ?? '',
      'outstanding':    smeData.outstanding    ?? '',
      'metric_1':       smeData.metric1        ?? '',
      'metric_2':       smeData.metric2        ?? '',
    });
  }
}

// ─── types ───────────────────────────────────────────────────────────────────

export interface CanvaDesign {
  id:           string;
  title:        string;
  thumbnail?:   { url: string };
  urls?:        { edit_url: string; view_url: string };
  created_at:   number;
  updated_at:   number;
}

export interface CanvaAsset {
  id:           string;
  name:         string;
  type:         string;
  thumbnail?:   { url: string };
  created_at:   number;
}

export interface CanvaExport {
  id:     string;
  status: string;
  urls?:  Array<{ url: string }>;
}

export interface CanvaAutofillJob {
  job?: {
    id:     string;
    status: string;
    result?: { design: CanvaDesign };
  };
}