import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  getIndicator,
  getDashboardBundle,
  isValidIndicator,
} from '../services/market-service';

const router = Router();

const indicatorParam = z.object({
  indicator: z.string().refine(isValidIndicator, {
    message: 'Unknown indicator. Valid values: tsx-composite, fx-cad-usd',
  }),
});

/**
 * GET /api/market/indicators/:indicator
 *   Returns a single time series for the dashboard.
 *   Example: /api/market/indicators/tsx-composite
 */
router.get('/indicators/:indicator', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = indicatorParam.safeParse(req.params);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: 'invalid_indicator',
        message: parsed.error.issues[0]?.message,
      });
    }
    const { data, cached } = await getIndicator(parsed.data.indicator as any);
    res.set('Cache-Control', 'public, max-age=60');
    return res.json({ success: true, cached, data });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/market/dashboard
 *   Returns every indicator in one call for the landing page hero.
 *   Failed upstreams are reported in `errors` rather than failing the whole request.
 */
router.get('/dashboard', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const bundle = await getDashboardBundle();
    res.set('Cache-Control', 'public, max-age=60');
    return res.json({ success: true, ...bundle });
  } catch (err) {
    next(err);
  }
});

export default router;