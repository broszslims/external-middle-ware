/**
 * Xero Integration Service
 *
 * Free-tier scope:
 *   - OAuth 2.0 Authorization Code flow
 *   - Accounting API: invoices, contacts, accounts, P&L report
 *   - Webhooks (optional — requires Xero app certification)
 *
 * Env vars required:
 *   XERO_CLIENT_ID
 *   XERO_CLIENT_SECRET
 *   XERO_REDIRECT_URI      e.g. http://localhost:8080/api/integrations/xero/callback
 *
 * Rate limits (free / uncertified app):
 *   60 calls / minute per tenant
 *   5 000 calls / day per tenant
 */

import axios from 'axios';
import { tokenStore, type StoredToken } from '../lib/token-store';
import { AuthError } from '../lib/errors';

const XERO_BASE      = 'https://api.xero.com/api.xro/2.0';
const XERO_ID_BASE   = 'https://identity.xero.com';
const XERO_TOKEN_URL = `${XERO_ID_BASE}/connect/token`;
const XERO_AUTH_URL  = `${XERO_ID_BASE}/connect/authorize`;

// Scopes needed for free-tier read + write
const SCOPES = [
  'openid',
  'profile',
  'email',
  'offline_access',
  'accounting.transactions',
  'accounting.transactions.read',
  'accounting.contacts',
  'accounting.contacts.read',
  'accounting.reports.read',
  'accounting.settings.read',
].join(' ');

// ─── helpers ─────────────────────────────────────────────────────────────────

function cfg() {
  const clientId     = process.env.XERO_CLIENT_ID;
  const clientSecret = process.env.XERO_CLIENT_SECRET;
  const redirectUri  = process.env.XERO_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    throw new AuthError('Xero integration is not configured. Add XERO_CLIENT_ID, XERO_CLIENT_SECRET and XERO_REDIRECT_URI to .env');
  }
  return { clientId, clientSecret, redirectUri };
}

function basicAuth(clientId: string, clientSecret: string) {
  return Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
}

async function refreshIfNeeded(userId: number): Promise<StoredToken> {
  const token = tokenStore.get('xero', userId);
  if (!token) throw new AuthError('Xero not connected. Please connect via /api/integrations/xero/connect');

  if (!tokenStore.isExpired(token)) return token;

  // Refresh
  const { clientId, clientSecret } = cfg();
  const res = await axios.post(
    XERO_TOKEN_URL,
    new URLSearchParams({
      grant_type:    'refresh_token',
      refresh_token: token.refreshToken ?? '',
    }),
    {
      headers: {
        Authorization: `Basic ${basicAuth(clientId, clientSecret)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    }
  );

  const refreshed: StoredToken = {
    accessToken:  res.data.access_token,
    refreshToken: res.data.refresh_token,
    expiresAt:    Date.now() + res.data.expires_in * 1000,
    tenantId:     token.tenantId,
  };
  tokenStore.set('xero', userId, refreshed);
  return refreshed;
}

async function xeroGet(userId: number, path: string, params?: Record<string, string>) {
  const token = await refreshIfNeeded(userId);
  if (!token.tenantId) throw new AuthError('No Xero tenant selected.');

  const res = await axios.get(`${XERO_BASE}${path}`, {
    headers: {
      Authorization:  `Bearer ${token.accessToken}`,
      'Xero-Tenant-Id': token.tenantId,
      Accept:          'application/json',
    },
    params,
  });
  return res.data;
}

// ─── public API ──────────────────────────────────────────────────────────────

export class XeroService {

  /** Step 1 — Build the authorization URL to redirect the user to */
  static getAuthUrl(state: string): string {
    const { clientId, redirectUri } = cfg();
    const params = new URLSearchParams({
      response_type: 'code',
      client_id:     clientId,
      redirect_uri:  redirectUri,
      scope:         SCOPES,
      state,
    });
    return `${XERO_AUTH_URL}?${params.toString()}`;
  }

  /** Step 2 — Exchange auth code for tokens, store them */
  static async handleCallback(userId: number, code: string): Promise<{ tenants: XeroTenant[] }> {
    const { clientId, clientSecret, redirectUri } = cfg();

    const res = await axios.post(
      XERO_TOKEN_URL,
      new URLSearchParams({
        grant_type:   'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
      {
        headers: {
          Authorization: `Basic ${basicAuth(clientId, clientSecret)}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      }
    );

    const token: StoredToken = {
      accessToken:  res.data.access_token,
      refreshToken: res.data.refresh_token,
      expiresAt:    Date.now() + res.data.expires_in * 1000,
    };
    tokenStore.set('xero', userId, token);

    // Fetch available tenants
    const tenants = await XeroService.getTenants(userId);

    // Auto-select first tenant if only one
    if (tenants.length === 1) {
      tokenStore.set('xero', userId, { ...token, tenantId: tenants[0].tenantId });
    }

    return { tenants };
  }

  /** Fetch all Xero organisations the user has authorised */
  static async getTenants(userId: number): Promise<XeroTenant[]> {
    const token = await refreshIfNeeded(userId);
    const res = await axios.get('https://api.xero.com/connections', {
      headers: { Authorization: `Bearer ${token.accessToken}` },
    });
    return res.data as XeroTenant[];
  }

  /** Select which tenant (organisation) to use */
  static async selectTenant(userId: number, tenantId: string): Promise<void> {
    const token = tokenStore.get('xero', userId);
    if (!token) throw new AuthError('Xero not connected.');
    tokenStore.set('xero', userId, { ...token, tenantId });
  }

  /** Disconnect — remove stored tokens */
  static disconnect(userId: number): void {
    tokenStore.delete('xero', userId);
  }

  /** Connection status */
  static status(userId: number): XeroStatus {
    const token = tokenStore.get('xero', userId);
    if (!token) return { connected: false };
    return {
      connected: true,
      tenantId:  token.tenantId,
      expiresAt: new Date(token.expiresAt).toISOString(),
      expired:   tokenStore.isExpired(token),
    };
  }

  // ── Accounting data ─────────────────────────────────────────────────────────

  /** GET invoices — status: DRAFT | SUBMITTED | AUTHORISED | PAID | VOIDED */
  static async getInvoices(userId: number, status?: string, page = 1) {
    const params: Record<string, string> = { page: String(page) };
    if (status) params['where'] = `Status=="${status}"`;
    const data = await xeroGet(userId, '/Invoices', params);
    return (data.Invoices ?? []) as XeroInvoice[];
  }

  /** GET outstanding invoices (AUTHORISED = approved but not yet paid) */
  static async getOutstandingInvoices(userId: number) {
    return XeroService.getInvoices(userId, 'AUTHORISED');
  }

  /** GET overdue invoices */
  static async getOverdueInvoices(userId: number) {
    const data = await xeroGet(userId, '/Invoices', {
      where: 'Status=="AUTHORISED" AND DueDateString<DateTime.Now',
    });
    return (data.Invoices ?? []) as XeroInvoice[];
  }

  /** GET contacts (customers / suppliers) */
  static async getContacts(userId: number, search?: string) {
    const params: Record<string, string> = {};
    if (search) params['where'] = `Name.Contains("${search}")`;
    const data = await xeroGet(userId, '/Contacts', params);
    return (data.Contacts ?? []) as XeroContact[];
  }

  /** GET chart of accounts */
  static async getAccounts(userId: number) {
    const data = await xeroGet(userId, '/Accounts');
    return (data.Accounts ?? []) as XeroAccount[];
  }

  /** GET Profit & Loss report */
  static async getProfitAndLoss(userId: number, fromDate: string, toDate: string) {
    const data = await xeroGet(userId, '/Reports/ProfitAndLoss', {
      fromDate,
      toDate,
    });
    return data.Reports?.[0] ?? null;
  }

  /** GET Balance Sheet report */
  static async getBalanceSheet(userId: number, date: string) {
    const data = await xeroGet(userId, '/Reports/BalanceSheet', { date });
    return data.Reports?.[0] ?? null;
  }

  /** GET cash flow summary (30-day snapshot) */
  static async getCashSummary(userId: number) {
    const today     = new Date();
    const thirtyAgo = new Date(today);
    thirtyAgo.setDate(thirtyAgo.getDate() - 30);

    const fmt = (d: Date) => d.toISOString().split('T')[0];

    const [invoices, contacts] = await Promise.all([
      XeroService.getInvoices(userId, 'AUTHORISED'),
      XeroService.getContacts(userId),
    ]);

    const totalOutstanding = invoices.reduce((s, i) => s + (i.AmountDue ?? 0), 0);
    const overdueCount     = invoices.filter(i => new Date(i.DueDate ?? '') < today).length;

    return {
      period:           { from: fmt(thirtyAgo), to: fmt(today) },
      outstandingCount: invoices.length,
      overdueCount,
      totalOutstanding,
      currency:         invoices[0]?.CurrencyCode ?? 'CAD',
      contactsCount:    contacts.length,
    };
  }
}

// ─── types ───────────────────────────────────────────────────────────────────

export interface XeroTenant {
  tenantId:   string;
  tenantName: string;
  tenantType: string;
}

export interface XeroInvoice {
  InvoiceID:    string;
  InvoiceNumber:string;
  Type:         string;
  Status:       string;
  Contact:      { Name: string; ContactID: string };
  DateString:   string;
  DueDate:      string;
  AmountDue:    number;
  AmountPaid:   number;
  Total:        number;
  CurrencyCode: string;
}

export interface XeroContact {
  ContactID:   string;
  Name:        string;
  EmailAddress:string;
  IsCustomer:  boolean;
  IsSupplier:  boolean;
}

export interface XeroAccount {
  AccountID: string;
  Code:      string;
  Name:      string;
  Type:      string;
  Status:    string;
}

export interface XeroStatus {
  connected: boolean;
  tenantId?: string;
  expiresAt?: string;
  expired?: boolean;
}