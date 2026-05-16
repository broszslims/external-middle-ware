import { Router, Request, Response } from 'express';
import { basicAuth, requireAdmin, type AuthedRequest } from '../middleware/auth';
import { getSupabase } from '../lib/supabase';
import { createProgramSchema } from '../lib/validation';

const router = Router();

/**
 * Workforce Training &amp; AI Literacy
 *
 * <pre>
 * GET    /api/training/programs        – list open programs (public)
 * POST   /api/training/programs        – create a program (ADMIN)
 * </pre>
 *
 * <p><b>Feature status: SCAFFOLD</b> — programme catalogue working;
 * enrolment, LMS integration pending.</p>
 */

router.get('/programs', async (_req: Request, res: Response): Promise<void> => {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('training_programs')
    .select('*')
    .eq('status', 'ENROLMENT_OPEN');

  if (error) {
    res.status(500).json({ success: false, message: error.message });
    return;
  }
  res.json({ success: true, message: 'OK', data: data ?? [] });
});

router.post(
  '/programs',
  basicAuth,
  requireAdmin,
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = createProgramSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.errors.map((e) => e.message).join('; '),
      });
      return;
    }

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('training_programs')
      .insert({
        title: parsed.data.title,
        description: parsed.data.description,
        topic: parsed.data.topic,
        module: parsed.data.module,
        program_type: parsed.data.programType,
        target_audience: parsed.data.targetAudience,
        duration_hours: parsed.data.durationHours,
        max_enrolments: parsed.data.maxEnrolments,
        content_url: parsed.data.contentUrl,
        status: 'DRAFT',
        current_enrolments: 0,
      })
      .select()
      .single();

    if (error) {
      res.status(500).json({ success: false, message: error.message });
      return;
    }
    res.status(201).json({ success: true, message: 'Training program created.', data });
  }
);

export default router;
