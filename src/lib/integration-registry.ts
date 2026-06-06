/**
 * Integration provider registry.
 *
 * Every external tool the platform connects to (Xero, Shopify, Canva, Sheets)
 * implements this interface. The route layer is provider-agnostic — it just
 * looks up the requested provider by id and calls these methods.
 */

import { XeroService } from '../services/xero-service';
import { CanvaService } from '../services/canva-service';
import { GoogleSheetsService } from '../services/google-sheets-service';
import { ShopifyService } from '../services/shopify-service';
import type { SubscriptionTier } from './tool-catalog';

export type ProviderId = 'xero' | 'shopify' | 'canva' | 'sheets';

export type ConnectionMode = 'oauth' | 'credentials';

export interface ConnectionStatus {
  connected: boolean;
  account?: string;        // tenant name, shop URL, email, etc.
  connectedAt?: string;
  extra?: Record<string, unknown>;
}

export type ConnectResult =
  | { kind: 'redirect'; url: string }     // OAuth — frontend opens this URL
  | { kind: 'connected' };                 // credentials — already done

export interface IntegrationProvider {
  id: ProviderId;
  name: string;
  connectionMode: ConnectionMode;
  requiredTier: SubscriptionTier;          // gate connect/use behind this tier (or higher)
  status(userId: number): Promise<ConnectionStatus> | ConnectionStatus;
  connect(userId: number, body?: any): Promise<ConnectResult>;
  handleCallback(userId: number, code: string, state?: string): Promise<void>;
  disconnect(userId: number): void | Promise<void>;
}

// ── provider adapters ─────────────────────────────────────────────────────
// Each adapter wraps an existing service. The services don't change.
// CanvaService.getAuthUrl returns { url, state } and takes no args
const canvaProvider: IntegrationProvider = {
  id: 'canva',
  name: 'Canva',
  connectionMode: 'oauth',
  requiredTier: 'WORKFLOW_AUTOMATION',
  status: (uid) => CanvaService.status(uid),
  connect: async () => {
    const { url } = CanvaService.getAuthUrl();
    return { kind: 'redirect', url };
  },
  handleCallback: async (uid, code, state) => {
    await CanvaService.handleCallback(uid, code, state ?? '');
  },
  disconnect: (uid) => CanvaService.disconnect(uid),
};

// GoogleSheetsService.getAuthUrl takes no args
const sheetsProvider: IntegrationProvider = {
  id: 'sheets',
  name: 'Google Sheets',
  connectionMode: 'oauth',
  requiredTier: 'FREE',
  status: (uid) => GoogleSheetsService.status(uid),
  connect: async () => {
    const url = GoogleSheetsService.getAuthUrl();
    return { kind: 'redirect', url };
  },
  handleCallback: async (uid, code) => {
    await GoogleSheetsService.handleCallback(uid, code);
  },
  disconnect: (uid) => GoogleSheetsService.disconnect(uid),
};

// XeroService.handleCallback returns { tenants } — we discard, lifecycle is uniform
const xeroProvider: IntegrationProvider = {
  id: 'xero',
  name: 'Xero',
  connectionMode: 'oauth',
  requiredTier: 'WORKFLOW_AUTOMATION',
  status: (uid) => XeroService.status(uid),
  connect: async (uid) => {
    const state = `xero_${uid}_${Date.now()}`;
    return { kind: 'redirect', url: XeroService.getAuthUrl(state) };
  },
  handleCallback: async (uid, code) => {
    await XeroService.handleCallback(uid, code);    // returns {tenants}, discarded
  },
  disconnect: (uid) => XeroService.disconnect(uid),
};

// ShopifyService.connect takes shopDomain (not "shop")
const shopifyProvider: IntegrationProvider = {
  id: 'shopify',
  name: 'Shopify',
  connectionMode: 'credentials',
  requiredTier: 'WORKFLOW_AUTOMATION',
  status: (uid) => ShopifyService.status(uid),
  connect: async (uid, body) => {
    if (!body?.shopDomain || !body?.accessToken) {
      throw new Error('shopDomain and accessToken are required');
    }
    await ShopifyService.connect(uid, body.shopDomain, body.accessToken);
    return { kind: 'connected' };
  },
  handleCallback: async () => {
    throw new Error('Shopify uses direct credentials, not OAuth callback.');
  },
  disconnect: (uid) => ShopifyService.disconnect(uid),
};
// ── registry ──────────────────────────────────────────────────────────────
const PROVIDERS: Record<ProviderId, IntegrationProvider> = {
  xero: xeroProvider,
  canva: canvaProvider,
  sheets: sheetsProvider,
  shopify: shopifyProvider,
};

export function getProvider(id: string): IntegrationProvider | undefined {
  return PROVIDERS[id as ProviderId];
}

export function listProviders(): IntegrationProvider[] {
  return Object.values(PROVIDERS);
}

export function isValidProvider(id: string): id is ProviderId {
  return id in PROVIDERS;
}