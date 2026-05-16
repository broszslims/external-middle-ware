import { Router, Request, Response } from 'express';
import { basicAuth, requireAdmin, type AuthedRequest } from '../middleware/auth';
import { getSupabase } from '../lib/supabase';
import { submitUseCaseSchema } from '../lib/validation';

const router = Router();

/**
 * AI Strategy &amp; Use-Case Prioritization
 *
 * <pre>
 * GET    /api/strategy/use-cases       – list use cases (paginated)
 * POST   /api/strategy/use-cases       – submit a new use case
 * </pre>
 *
 * <p><b>Feature status: SCAFFOLD</b> — basic CRUD wired up;
 * scoring algorithm and roadmap export pending.</p>
 */

router.get('/use-cases', basicAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  const page = parseInt((req.query.page as string) ?? '0', 10);
  const size = parseInt((req.query.size as string) ?? '20', 10);
  const from = page * size;
  const to = from + size - 1;

  const supabase = getSupabase();
  const { data, error, count } = await supabase
    .from('ai_use_cases')
    .select('*', { count: 'exact' })
    .order('priority_score', { ascending: false, nullsFirst: false })
    .range(from, to);

  if (error) {
    res.status(500).json({ success: false, message: error.message });
    return;
  }
  res.json({
    success: true,
    message: 'OK',
    data: {
      content: data ?? [],
      page,
      size,
      totalElements: count ?? 0,
      totalPages: Math.ceil((count ?? 0) / size),
      last: (count ?? 0) <= to + 1,
    },
  });
});

router.post('/use-cases', basicAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = submitUseCaseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
    });
    return;
  }

  const supabase = getSupabase();
  const { data, error } = await supabase
    .from('ai_use_cases')
    .insert({
      title: parsed.data.title,
      description: parsed.data.description,
      organization: parsed.data.organization,
      sector: parsed.data.sector,
      module: parsed.data.module,
      status: 'SUBMITTED',
    })
    .select()
    .single();

  if (error) {
    res.status(500).json({ success: false, message: error.message });
    return;
  }
  res.status(201).json({ success: true, message: 'Use case submitted successfully.', data });
});

export default router;
