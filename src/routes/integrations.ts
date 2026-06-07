/**
 * /api/integrations — OAuth & credential lifecycle for all providers.
 *
 *   GET  /api/integrations                           List all providers + status
 *   GET  /api/integrations/:provider/status          Connection status
 *   POST /api/integrations/:provider/connect         Start connection (OAuth → URL, credentials → store)
 *   GET  /api/integrations/:provider/callback        OAuth callback target (PUBLIC — no auth header)
 *   DEL  /api/integrations/:provider/disconnect      Disconnect
 *
 * Key design: the OAuth callback is intentionally public because Google/Xero
 * redirect the browser to it with no Authorization header. The userId is
 * recovered from the `state` parameter that was stored during /connect.
 */

import { Router, Request, Response } from 'express';
import { basicAuth, type AuthedRequest } from '../middleware/auth';
import { getProvider, listProviders } from '../lib/integration-registry';
import { normaliseTier, tierMeets } from '../lib/tool-catalog';

const router = Router();

// ── State store — maps OAuth state param → userId ─────────────────────────
// Keyed by state string, value is userId. Entries expire after 10 minutes.
const oauthStateStore = new Map<string, { userId: number; expiresAt: number }>();

export function storeOAuthState(state: string, userId: number): void {
  oauthStateStore.set(state, { userId, expiresAt: Date.now() + 10 * 60 * 1000 });
}

export function resolveOAuthState(state: string): number | null {
  const entry = oauthStateStore.get(state);
  if (!entry) return null;
  oauthStateStore.delete(state);
  if (Date.now() > entry.expiresAt) return null;
  return entry.userId;
}

// ── helpers ───────────────────────────────────────────────────────────────

function uid(req: AuthedRequest): number {
  if (!req.user?.id) throw new Error('User not authenticated.');
  return req.user.id;
}

function fail(res: Response, err: unknown, code = 500): void {
  const message = (err as Error)?.message ?? 'Unexpected error';
  console.error('[integrations]', message);
  res.status(code).json({ success: false, message });
}

function gateForProvider(req: AuthedRequest, res: Response, next: () => void) {
  const provider = getProvider(req.params.provider);
  if (!provider) {
    res.status(404).json({ success: false, message: 'Unknown provider' });
    return;
  }
  const tier = normaliseTier(req.user?.subscription_tier);
  if (!tierMeets(tier, provider.requiredTier)) {
    res.status(403).json({
      success: false,
      code: 'subscription_required',
      message: `${provider.name} requires ${provider.requiredTier} or higher.`,
      upgradeUrl: '/billing/upgrade',
    });
    return;
  }
  next();
}

// ── Public callback — MUST be registered BEFORE router.use(basicAuth) ─────
// Google/Xero redirect here with no Authorization header.
// userId is recovered from the state param stored during /connect.
router.get('/:provider/callback', async (req: Request, res: Response) => {
  const provider = getProvider(req.params.provider);
  if (!provider) return fail(res, new Error('Unknown provider'), 404);

  const { code, state } = req.query as Record<string, string>;
  if (!code) return fail(res, new Error('Missing authorization code'), 400);

  // Recover userId from state store
  const userId = state ? resolveOAuthState(state) : null;
  if (!userId) {
    return fail(res, new Error('Invalid or expired OAuth state. Please reconnect via /connect.'), 400);
  }

  try {
    await provider.handleCallback(userId, code, state);
    res.json({
      success: true,
      provider: provider.id,
      message: `${provider.name} connected successfully. You can close this tab.`,
    });
  } catch (err) {
    fail(res, err);
  }
});

// ── All routes below require Basic Auth ───────────────────────────────────
router.use(basicAuth);

// ── list providers with status ────────────────────────────────────────────
router.get('/', async (req: AuthedRequest, res: Response) => {
  try {
    const userId = uid(req);
    const result = await Promise.all(
      listProviders().map(async (p) => ({
        id:             p.id,
        name:           p.name,
        connectionMode: p.connectionMode,
        requiredTier:   p.requiredTier,
        status:         await p.status(userId),
      }))
    );
    res.json({ success: true, providers: result });
  } catch (err) {
    fail(res, err);
  }
});

// ── single provider status ────────────────────────────────────────────────
router.get('/:provider/status', async (req: AuthedRequest, res: Response) => {
  const provider = getProvider(req.params.provider);
  if (!provider) return fail(res, new Error('Unknown provider'), 404);
  try {
    const status = await provider.status(uid(req));
    res.json({ success: true, provider: provider.id, status });
  } catch (err) {
    fail(res, err);
  }
});

// ── connect ───────────────────────────────────────────────────────────────
router.post('/:provider/connect',
  (req, res, next) => gateForProvider(req as AuthedRequest, res, next),
  async (req: AuthedRequest, res: Response) => {
    const provider = getProvider(req.params.provider)!;
    try {
      const userId = uid(req);
      const result = await provider.connect(userId, req.body);

      // Store state → userId mapping so the public callback can recover it
      if (result.state) {
        storeOAuthState(result.state, userId);
      }

      res.json({ success: true, provider: provider.id, ...result });
    } catch (err) {
      fail(res, err, 400);
    }
  }
);

// ── disconnect ────────────────────────────────────────────────────────────
router.delete('/:provider/disconnect',
  (req, res, next) => gateForProvider(req as AuthedRequest, res, next),
  async (req: AuthedRequest, res: Response) => {
    const provider = getProvider(req.params.provider)!;
    try {
      await provider.disconnect(uid(req));
      res.json({ success: true, provider: provider.id, message: `${provider.name} disconnected.` });
    } catch (err) {
      fail(res, err);
    }
  }
);

export default router;