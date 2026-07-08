import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';

import authRoutes from './routes/auth';
import strategyRoutes from './routes/strategy';
import trainingRoutes from './routes/training';
import automationRoutes from './routes/automation';
import adminRoutes from './routes/admin';
import catalogRoutes from './routes/catalog';
import integrationRoutes from './routes/integrations';
import marketRoutes from './routes/market';
import toolsRoutes from './routes/tools';
import integrationsRoutes from './routes/integrations';
import integrationOpsRoutes from './routes/integration-ops';
import webhooksRoutes from './routes/webhooks';

import canvaRoutes from './routes/integrations/canva';
import useCaseWizardRoutes from './routes/use-case-wizard';


const app = express();
const PORT = parseInt(process.env.PORT ?? '8080', 10);

// ── Middleware ────────────────────────────────────────────────────────────────



// ...


app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type', 'Accept'],
}));



app.use(express.json({ limit: '1mb' }));

// Request logger
app.use((req: Request, _res: Response, next: NextFunction) => {
  console.log(`${new Date().toISOString()}  ${req.method}  ${req.path}`);
  next();
});

// ── Routes ────────────────────────────────────────────────────────────────────

app.get('/', (_req: Request, res: Response) => {
  res.json({
    service: 'SIIP Platform Service',
    version: '1.0.0',
    description: 'Vancouver Island AI Adoption Toolkit · SIPP / UVic Partnership',
    endpoints: {
      auth: '/api/auth/*',
      strategy: '/api/strategy/*',
      training: '/api/training/*',
      automation: '/api/automation/*',
      admin: '/api/admin/*',
      catalog: '/api/catalog/*  (training | use-cases | workflows)',
      integrations: '/api/integrations/*  (xero | canva | sheets | xero-to-sheets)',
      health: '/api/auth/health',
    },
  });
});

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/strategy', strategyRoutes);
app.use('/api/training', trainingRoutes);
app.use('/api/automation', automationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/market', marketRoutes);
app.use('/api/webhooks', webhooksRoutes);
app.use('/api/tools', toolsRoutes);
app.use('/api/use-case-wizard', useCaseWizardRoutes);
// ── Integrations — canva stub MUST come before integrationOpsRoutes ──────────
app.use('/api/integrations/canva', canvaRoutes);       // ← stub, must be first
app.use('/api/integrations', integrationRoutes);       // lifecycle (connect/disconnect)
app.use('/api/integrations', integrationOpsRoutes);    // real ops (xero, sheets, shopify)

// ── 404 handler ───────────────────────────────────────────────────────────────

app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.path}`,
  });
});

// ── Global error handler ──────────────────────────────────────────────────────

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    success: false,
    message: 'An unexpected error occurred. Please try again later.',
  });
});

// ── Start server ──────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log('');
  console.log('  ┌───────────────────────────────────────────────────┐');
  console.log('  │                                                   │');
  console.log('  │   🚀  SIIP Platform Service                       │');
  console.log(`  │       Running on http://localhost:${PORT}            │`);
  console.log('  │                                                   │');
  console.log('  └───────────────────────────────────────────────────┘');
  console.log('');
  console.log(`  Health check:  http://localhost:${PORT}/api/auth/health`);
  console.log('');
});