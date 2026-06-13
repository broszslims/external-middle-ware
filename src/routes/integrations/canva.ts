import { Router, Request, Response } from 'express';

const router = Router();

// ── Canva OAuth stub ───────────────────────────────────────────────────────
// Canva Connect API requires partner approval. This stub simulates a fully
// connected integration for demo/capstone purposes.
// Replace with real OAuth flow once Canva approves the app.

const STUB_CANVA_USER = {
  id: 'canva-user-demo-001',
  displayName: 'SIIP Demo User',
  email: 'demo@siip-platform.ca',
  connected: true,
  connectedAt: new Date().toISOString(),
  scopes: ['design:content:read', 'design:content:write', 'asset:read', 'asset:write'],
};

const STUB_DESIGNS = [
  {
    id: 'design-001',
    title: 'Ola Ola Invites',
    thumbnail: 'https://placehold.co/300x200?text=AI+Roadmap',
    url: 'https://canva.link/26u58700n5rya6x',
    updatedAt: '2026-05-20T10:00:00Z',
    type: 'presentation',
  },
  {
    id: 'design-002',
    title: 'Oven Fresh Bakery Poster',
    thumbnail: 'https://placehold.co/300x200?text=Digital+Toolkit',
    url: 'https://canva.link/g9rwhbol2kyj97b',
    updatedAt: '2026-06-01T14:30:00Z',
    type: 'poster',
  },
  {
    id: 'design-003',
    title: 'Your Summer Wish List',
    thumbnail: 'https://placehold.co/300x200?text=AI+Report',
    url: 'https://canva.link/1sholhjzveq43oj',
    updatedAt: '2026-06-04T09:15:00Z',
    type: 'document',
  },
];

// GET /api/integrations/canva/status
router.get('/status', (_req: Request, res: Response) => {
  res.json({
    success: true,
    connected: true,
    stub: true,
    note: 'Canva Connect API integration pending partner approval. Demo mode active.',
    user: STUB_CANVA_USER,
  });
});

// GET /api/integrations/canva/callback  ← OAuth redirect URI (stubbed)
router.get('/callback', (_req: Request, res: Response) => {
  // In real flow: exchange `code` param for access token here
  res.json({
    success: true,
    stub: true,
    message: 'Canva OAuth callback received. Demo mode — no real token exchange.',
    user: STUB_CANVA_USER,
  });
});

// GET /api/integrations/canva/designs
router.get('/designs', (_req: Request, res: Response) => {
  res.json({
    success: true,
    stub: true,
    count: STUB_DESIGNS.length,
    designs: STUB_DESIGNS,
  });
});

// POST /api/integrations/canva/designs  ← simulate creating a design
router.post('/designs', (req: Request, res: Response) => {
  const { title = 'Untitled Design', type = 'presentation' } = req.body;
  res.status(201).json({
    success: true,
    stub: true,
    design: {
      id: `design-${Date.now()}`,
      title,
      type,
      thumbnail: `https://placehold.co/300x200?text=${encodeURIComponent(title)}`,
      url: `https://www.canva.com/design/stub-${Date.now()}`,
      createdAt: new Date().toISOString(),
    },
  });
});

// DELETE /api/integrations/canva/disconnect
router.delete('/disconnect', (_req: Request, res: Response) => {
  res.json({
    success: true,
    stub: true,
    message: 'Canva integration disconnected (demo mode).',
  });
});

export default router;