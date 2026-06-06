import { Response, NextFunction } from 'express';
import type { AuthedRequest } from './auth';
import { type SubscriptionTier, normaliseTier } from '../lib/tool-catalog';

export function requireSubscription(...allowed: SubscriptionTier[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const tier = normaliseTier(req.user?.subscription_tier);      // ← was subscriptionTier
    if (!allowed.includes(tier)) {
      return res.status(403).json({
        success: false,
        code: 'subscription_required',
        message: `This feature requires one of: ${allowed.join(', ')}. Current: ${tier}.`,
        upgradeUrl: '/billing/upgrade',
      });
    }
    next();
  };
}