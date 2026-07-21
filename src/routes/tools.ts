import { Router, Response } from 'express';
import { basicAuth, type AuthedRequest } from '../middleware/auth';
import { requireSubscription } from '../middleware/subscription';
import { getToolsForTier, getToolById, TOOL_CATALOG, toToolView } from '../lib/tool-catalog';

const router = Router();

/**
 * GET /api/tools
 *   Returns the tools available to the logged-in user, based on their subscription tier.
 *   Always returns FREE-tier tools at minimum; WORKFLOW_AUTOMATION subscribers see the full set.
 */
router.get('/', basicAuth, (req: AuthedRequest, res: Response) => {
  const tier = (req.user as any)?.subscription_tier ?? 'FREE';
  const tools = getToolsForTier(tier).map(toToolView);
  res.json({
    success: true,
    subscriptionTier: tier,
    count: tools.length,
    tools,
  });
});

/**
 * GET /api/tools/catalog
 *   Public — full catalog so the marketing/landing page can show what's locked behind which tier.
 */
router.get('/catalog', (_req, res) => {
  res.json({
    success: true,
    count: TOOL_CATALOG.length,
    tools: TOOL_CATALOG.map(toToolView),
  });
});

/**
 * GET /api/tools/:id
 *   Single tool detail; gated so non-subscribers don't see launch URLs.
 */
router.get(
  '/:id',
  basicAuth,
  requireSubscription('WORKFLOW_AUTOMATION', 'ENTERPRISE'),
  (req: AuthedRequest, res: Response) => {
    const tool = getToolById(req.params.id);
    if (!tool) {
      return res.status(404).json({ success: false, message: 'Tool not found' });
    }
    res.json({ success: true, tool });
  }
);

/**
 * POST /api/tools/:id/launch
 *   Records that the user opened a tool (for SIPP analytics) and returns the launch target.
 *   For OAuth tools → connectPath (our integration). For external → launchUrl.
 */
router.post(
  '/:id/launch',
  basicAuth,
  requireSubscription('WORKFLOW_AUTOMATION', 'ENTERPRISE'),
  async (req: AuthedRequest, res: Response) => {
    const tool = getToolById(req.params.id);
    if (!tool) {
      return res.status(404).json({ success: false, message: 'Tool not found' });
    }
    // Optional: log usage event to Supabase for cohort analytics
    // await getSupabase().from('tool_launches').insert({ user_id: req.user.id, tool_id: tool.id });

    const target = tool.accessMode === 'oauth_connect' ? tool.connectPath : tool.launchUrl;
    res.json({
      success: true,
      target,
      accessMode: tool.accessMode,
      openInNewTab: tool.accessMode === 'external_link',
    });
  }
);


export default router;