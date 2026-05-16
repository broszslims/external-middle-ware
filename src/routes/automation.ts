import { Router, Request, Response } from 'express';
import { basicAuth, requireAdmin, type AuthedRequest } from '../middleware/auth';
import { getSupabase } from '../lib/supabase';
import { createTemplateSchema } from '../lib/validation';

const router = Router();

/**
 * Workflow Automation &amp; Digitization
 *
 * <pre>
 * GET    /api/automation/templates     – list published templates (public)
 * POST   /api/automation/templates     – create a template (ADMIN)
 * </pre>
 *
 * <p><b>Feature status: SCAFFOLD</b> — template library working; ROI calculator,
 * advisor assignment, and process mapping pending.</p>
 */

router.get('/templates', async (_req: Request, res: Response): Promise<void> => {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('workflow_templates')
    .select('*')
    .eq('status', 'PUBLISHED')
    .order('adoption_count', { ascending: false });

  if (error) {
    res.status(500).json({ success: false, message: error.message });
    return;
  }
  res.json({ success: true, message: 'OK', data: data ?? [] });
});

router.post(
  '/templates',
  basicAuth,
  requireAdmin,
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = createTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.errors.map((e) => e.message).join('; '),
      });
      return;
    }

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('workflow_templates')
      .insert({
        name: parsed.data.name,
        description: parsed.data.description,
        category: parsed.data.category,
        sector: parsed.data.sector,
        steps_json: parsed.data.stepsJson,
        estimated_hours_saved: parsed.data.estimatedHoursSaved,
        complexity: parsed.data.complexity ?? 'MEDIUM',
        status: 'DRAFT',
        adoption_count: 0,
      })
      .select()
      .single();

    if (error) {
      res.status(500).json({ success: false, message: error.message });
      return;
    }
    res.status(201).json({ success: true, message: 'Workflow template created.', data });
  }
);

export default router;
