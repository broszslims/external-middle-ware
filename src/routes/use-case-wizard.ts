import { Router, Response } from 'express';
import { basicAuth, requireAdmin, type AuthedRequest } from '../middleware/auth';
import { AuthError } from '../lib/errors';
import { getSupabase } from '../lib/supabase';
import { UseCaseWizardService } from '../services/use-case-wizard-service';
import {
  createClassificationSchema,
  updateClassificationSchema,
  createQuestionSchema,
  updateQuestionSchema,
  createOptionSchema,
  updateOptionSchema,
  startSessionSchema,
  submitAnswerSchema,
  updateSessionStatusSchema,
} from '../lib/validation-wizard';

const router = Router();

/**
 * AI Use-Case Wizard
 *
 * Branching question tree per business classification. Each option carries a
 * user-facing response and may trigger follow-up questions. Sessions record
 * the path through the tree and aggregate scores into use-case recommendations.
 *
 * Public read:
 *   GET   /classifications                       – list classifications
 *   GET   /classifications/:code                 – one classification
 *   GET   /classifications/:code/questions       – root questions for a class
 *   GET   /questions/:id                         – question + options
 *   GET   /questions/:id/follow-ups/:optionId    – follow-ups from one option
 *
 * Authenticated user flow:
 *   POST  /sessions                              – start a session
 *   GET   /sessions/:id                          – session + answers
 *   POST  /sessions/:id/answers                  – submit an answer; returns
 *                                                  response + next question
 *   PATCH /sessions/:id/status                   – mark complete / abandoned
 *   GET   /sessions/:id/recommendations          – top use cases
 *
 * Admin (content authoring):
 *   POST  /classifications                       – [ADMIN]
 *   PUT   /classifications/:code                 – [ADMIN]
 *   DELETE /classifications/:code                – [ADMIN]
 *   POST  /questions                             – [ADMIN]
 *   PUT   /questions/:id                         – [ADMIN]
 *   DELETE /questions/:id                        – [ADMIN]
 *   POST  /questions/:id/options                 – [ADMIN]
 *   PUT   /options/:id                           – [ADMIN]
 *   DELETE /options/:id                          – [ADMIN]
 */

// ── Helpers ─────────────────────────────────────────────────────────────────

function fail(res: Response, err: unknown): void {
  if (err instanceof AuthError) {
    const msg = err.message;
    if (msg.includes('not found')) {
      res.status(404).json({ success: false, message: msg });
      return;
    }
    res.status(400).json({ success: false, message: msg });
    return;
  }
  console.error('[use-case-wizard] unhandled error:', err);
  res.status(500).json({ success: false, message: 'An unexpected error occurred.' });
}

function parseId(raw: string, res: Response): number | null {
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ success: false, message: 'Invalid ID.' });
    return null;
  }
  return id;
}

// ════════════════════════════════════════════════════════════════════════════
// 1. CLASSIFICATIONS
// ════════════════════════════════════════════════════════════════════════════

router.get('/classifications', async (req: AuthedRequest, res: Response): Promise<void> => {
  const includeInactive = req.query.includeInactive === 'true';
  try {
    const data = await UseCaseWizardService.listClassifications(!includeInactive);
    res.json({ success: true, message: 'OK', data });
  } catch (err) { fail(res, err); }
});

/**
 * GET /api/use-case-wizard/resolve
 *   ?userId=<number>       – look up the user by id, then resolve their category
 *   ?email=<string>        – look up the user by email (case-insensitive)
 *   ?category=<string>     – resolve any category string directly (no user lookup)
 *
 * Returns:
 *   { user: { id, email, category } | null, classification: { … } }
 *
 * No auth required — this is a public helper so a client can decide which
 * wizard to open before any session is created.
 */
router.get('/resolve', async (req: AuthedRequest, res: Response): Promise<void> => {
  const userIdRaw    = req.query.userId as string | undefined;
  const emailRaw     = (req.query.email    as string | undefined)?.trim();
  const categoryRaw  = (req.query.category as string | undefined)?.trim();

  if (!userIdRaw && !emailRaw && !categoryRaw) {
    res.status(400).json({
      success: false,
      message: 'Provide one of: userId, email, or category.',
    });
    return;
  }

  try {
    const supabase = getSupabase();

    let matchedUser: { id: number; email: string | null; category: string } | null = null;
    let category: string | undefined = categoryRaw;

    // 1. Look up the user if userId or email supplied
    if (userIdRaw || emailRaw) {
      let q = supabase.from('users').select('id, email, category').limit(1);
      if (userIdRaw) {
        const uid = parseInt(userIdRaw, 10);
        if (isNaN(uid)) {
          res.status(400).json({ success: false, message: 'userId must be a number.' });
          return;
        }
        q = q.eq('id', uid);
      } else if (emailRaw) {
        q = q.ilike('email', emailRaw);
      }

      const { data: userRow, error: uErr } = await q.maybeSingle();
      if (uErr) {
        res.status(500).json({ success: false, message: `User lookup failed: ${uErr.message}` });
        return;
      }
      if (!userRow) {
        res.status(404).json({
          success: false,
          message: `No user found for ${userIdRaw ? `userId=${userIdRaw}` : `email=${emailRaw}`}.`,
        });
        return;
      }
      matchedUser = userRow as { id: number; email: string | null; category: string };
      category = matchedUser.category;
    }

    if (!category) {
      res.status(400).json({ success: false, message: 'No category could be determined.' });
      return;
    }

    // 2. Resolve the classification
    const classification = await UseCaseWizardService.resolveClassificationForUserCategory(category);
    if (!classification) {
      res.status(404).json({
        success: false,
        message: `No classification mapped to category "${category}".`,
        data: { user: matchedUser, category, classification: null },
      });
      return;
    }

    res.json({
      success: true,
      message: 'OK',
      data: { user: matchedUser, category, classification },
    });
  } catch (err) { fail(res, err); }
});

router.get('/classifications/:code', async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    const data = await UseCaseWizardService.getClassification(req.params.code);
    res.json({ success: true, message: 'OK', data });
  } catch (err) { fail(res, err); }
});

router.get('/classifications/:code/questions', async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    const data = await UseCaseWizardService.listRootQuestions(req.params.code);
    res.json({ success: true, message: 'OK', data });
  } catch (err) { fail(res, err); }
});

router.post('/classifications', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = createClassificationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }
  try {
    const data = await UseCaseWizardService.createClassification(parsed.data);
    res.status(201).json({ success: true, message: 'Classification created.', data });
  } catch (err) { fail(res, err); }
});

router.put('/classifications/:code', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = updateClassificationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }
  try {
    const data = await UseCaseWizardService.updateClassification(req.params.code, parsed.data);
    res.json({ success: true, message: 'Classification updated.', data });
  } catch (err) { fail(res, err); }
});

router.delete('/classifications/:code', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    await UseCaseWizardService.deleteClassification(req.params.code);
    res.status(204).send();
  } catch (err) { fail(res, err); }
});

// ════════════════════════════════════════════════════════════════════════════
// 2. QUESTIONS
// ════════════════════════════════════════════════════════════════════════════

router.get('/questions/:id', async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;
  try {
    const data = await UseCaseWizardService.getQuestion(id);
    res.json({ success: true, message: 'OK', data });
  } catch (err) { fail(res, err); }
});

router.get('/questions/:id/follow-ups/:optionId', async (req: AuthedRequest, res: Response): Promise<void> => {
  const qid = parseId(req.params.id, res);
  const oid = parseId(req.params.optionId, res);
  if (qid === null || oid === null) return;
  try {
    const data = await UseCaseWizardService.findFollowUpQuestions(qid, oid);
    res.json({ success: true, message: 'OK', data });
  } catch (err) { fail(res, err); }
});

router.post('/questions', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = createQuestionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }
  try {
    const data = await UseCaseWizardService.createQuestion(parsed.data);
    res.status(201).json({ success: true, message: 'Question created.', data });
  } catch (err) { fail(res, err); }
});

router.put('/questions/:id', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;
  const parsed = updateQuestionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }
  try {
    const data = await UseCaseWizardService.updateQuestion(id, parsed.data);
    res.json({ success: true, message: 'Question updated.', data });
  } catch (err) { fail(res, err); }
});

router.delete('/questions/:id', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;
  try {
    await UseCaseWizardService.deleteQuestion(id);
    res.status(204).send();
  } catch (err) { fail(res, err); }
});

// ════════════════════════════════════════════════════════════════════════════
// 3. OPTIONS
// ════════════════════════════════════════════════════════════════════════════

router.post('/questions/:id/options', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const qid = parseId(req.params.id, res);
  if (qid === null) return;
  const parsed = createOptionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }
  try {
    const data = await UseCaseWizardService.createOption(qid, parsed.data);
    res.status(201).json({ success: true, message: 'Option created.', data });
  } catch (err) { fail(res, err); }
});

router.put('/options/:id', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;
  const parsed = updateOptionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }
  try {
    const data = await UseCaseWizardService.updateOption(id, parsed.data);
    res.json({ success: true, message: 'Option updated.', data });
  } catch (err) { fail(res, err); }
});

router.delete('/options/:id', basicAuth, requireAdmin, async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseId(req.params.id, res);
  if (id === null) return;
  try {
    await UseCaseWizardService.deleteOption(id);
    res.status(204).send();
  } catch (err) { fail(res, err); }
});

// ════════════════════════════════════════════════════════════════════════════
// 4. SESSIONS (user flow)
// ════════════════════════════════════════════════════════════════════════════

/**
 * Start a session.
 *
 * Body:
 *   { classificationCode?: string }   – optional; if omitted we resolve from
 *                                       the authenticated user's `category`.
 */
router.post('/sessions', basicAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  if (!req.user) {
    res.status(401).json({ success: false, message: 'Authentication required.' });
    return;
  }

  // Body is optional — only validate if provided
  let classificationCode: string | undefined;
  if (req.body && Object.keys(req.body).length > 0) {
    const parsed = startSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: parsed.error.errors.map((e) => e.message).join('; '),
        errors: parsed.error.errors,
      });
      return;
    }
    classificationCode = parsed.data.classificationCode;
  }

  try {
    const data = await UseCaseWizardService.startSession(
      req.user.id,
      req.user.category,
      classificationCode
    );
    res.status(201).json({ success: true, message: 'Session started.', data });
  } catch (err) { fail(res, err); }
});

router.get('/sessions/:id', basicAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  try {
    const data = await UseCaseWizardService.getSession(req.params.id);
    // Soft authorization: a user only sees their own sessions (admins see all)
    const isAdmin = req.user?.module?.split(',').map((m) => m.trim()).includes('ADMIN') ?? false;
    if (!isAdmin && data.userId !== req.user?.id) {
      res.status(403).json({ success: false, message: 'You may only view your own sessions.' });
      return;
    }
    res.json({ success: true, message: 'OK', data });
  } catch (err) { fail(res, err); }
});

router.post('/sessions/:id/answers', basicAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = submitAnswerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }

  try {
    // Ownership check
    const session = await UseCaseWizardService.getSession(req.params.id);
    const isAdmin = req.user?.module?.split(',').map((m) => m.trim()).includes('ADMIN') ?? false;
    if (!isAdmin && session.userId !== req.user?.id) {
      res.status(403).json({ success: false, message: 'You may only answer your own sessions.' });
      return;
    }

    const result = await UseCaseWizardService.submitAnswer(req.params.id, parsed.data);
    res.json({ success: true, message: 'Answer recorded.', data: result });
  } catch (err) { fail(res, err); }
});

router.patch('/sessions/:id/status', basicAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = updateSessionStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: parsed.error.errors.map((e) => e.message).join('; '),
      errors: parsed.error.errors,
    });
    return;
  }

  try {
    const session = await UseCaseWizardService.getSession(req.params.id);
    const isAdmin = req.user?.module?.split(',').map((m) => m.trim()).includes('ADMIN') ?? false;
    if (!isAdmin && session.userId !== req.user?.id) {
      res.status(403).json({ success: false, message: 'You may only update your own sessions.' });
      return;
    }
    const data = await UseCaseWizardService.setSessionStatus(req.params.id, parsed.data.status);
    res.json({ success: true, message: 'Session updated.', data });
  } catch (err) { fail(res, err); }
});

router.get('/sessions/:id/recommendations', basicAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  const topN = Math.min(20, Math.max(1, parseInt((req.query.topN as string) ?? '5', 10)));
  try {
    const session = await UseCaseWizardService.getSession(req.params.id);
    const isAdmin = req.user?.module?.split(',').map((m) => m.trim()).includes('ADMIN') ?? false;
    if (!isAdmin && session.userId !== req.user?.id) {
      res.status(403).json({ success: false, message: 'You may only view your own recommendations.' });
      return;
    }
    const data = await UseCaseWizardService.getRecommendations(req.params.id, topN);
    res.json({ success: true, message: 'OK', data });
  } catch (err) { fail(res, err); }
});

export default router;