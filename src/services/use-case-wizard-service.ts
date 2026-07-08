import { getSupabase } from '../lib/supabase';
import { AuthError } from '../lib/errors';
import {
  type AnswerSubmissionResult,
  type WizardClassification,
  type WizardClassificationDto,
  type WizardQuestion,
  type WizardQuestionDto,
  type WizardQuestionOption,
  type WizardRecommendation,
  type WizardSession,
  type WizardSessionAnswer,
  type WizardSessionDto,
  type WizardSessionStatus,
  toClassificationDto,
  toOptionDto,
  toQuestionDto,
  toSessionAnswerDto,
  toSessionDto,
} from '../types/use-case-wizard';

// ─────────────────────────────────────────────────────────────────────────────
//  Request shapes accepted by the service (camelCase from validation layer)
// ─────────────────────────────────────────────────────────────────────────────

export interface CreateClassificationReq {
  code: string;
  label: string;
  description?: string;
  sector?: string;
  userCategories?: string[];
  icon?: string;
  displayOrder?: number;
  active?: boolean;
}

export interface UpdateClassificationReq {
  label?: string;
  description?: string | null;
  sector?: string | null;
  userCategories?: string[];
  icon?: string | null;
  displayOrder?: number;
  active?: boolean;
}

export interface CreateQuestionReq {
  classificationCode: string;
  parentQuestionId?: number | null;
  parentOptionId?: number | null;
  text: string;
  helpText?: string;
  responseTemplate?: string;
  questionType?: WizardQuestion['question_type'];
  displayOrder?: number;
  isRoot?: boolean;
  active?: boolean;
}

export interface UpdateQuestionReq {
  text?: string;
  helpText?: string | null;
  responseTemplate?: string | null;
  questionType?: WizardQuestion['question_type'];
  displayOrder?: number;
  active?: boolean;
}

export interface CreateOptionReq {
  value: string;
  label: string;
  response?: string;
  scoreWeight?: number;
  triggersFollowUp?: boolean;
  recommendedUseCaseIds?: number[];
  displayOrder?: number;
  active?: boolean;
}

export interface UpdateOptionReq {
  value?: string;
  label?: string;
  response?: string | null;
  scoreWeight?: number;
  triggersFollowUp?: boolean;
  recommendedUseCaseIds?: number[];
  displayOrder?: number;
  active?: boolean;
}

export interface SubmitAnswerReq {
  questionId: number;
  optionIds?: number[];
  textAnswer?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Service
// ─────────────────────────────────────────────────────────────────────────────

export class UseCaseWizardService {

  // ── 1. Classifications ────────────────────────────────────────────────────

  static async listClassifications(activeOnly = true): Promise<WizardClassificationDto[]> {
    const supabase = getSupabase();
    let q = supabase
      .from('wizard_classifications')
      .select('*')
      .order('display_order', { ascending: true });
    if (activeOnly) q = q.eq('active', true);

    const { data, error } = await q;
    if (error) throw new AuthError(`Failed to list classifications: ${error.message}`);
    return (data ?? []).map((r) => toClassificationDto(r as WizardClassification));
  }

  static async getClassification(code: string): Promise<WizardClassificationDto> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('wizard_classifications')
      .select('*')
      .eq('code', code)
      .maybeSingle();
    if (error) throw new AuthError(`Failed to load classification: ${error.message}`);
    if (!data) throw new AuthError(`Classification ${code} not found.`);
    return toClassificationDto(data as WizardClassification);
  }

  /**
   * Resolve the right classification for a user's category. Returns first match
   * by membership in `user_categories`, falling back to null if none.
   */
  static async resolveClassificationForUserCategory(
    userCategory: string
  ): Promise<WizardClassificationDto | null> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('wizard_classifications')
      .select('*')
      .eq('active', true)
      .contains('user_categories', [userCategory])
      .order('display_order', { ascending: true })
      .limit(1);
    if (error) throw new AuthError(`Failed to resolve classification: ${error.message}`);
    if (!data || data.length === 0) return null;
    return toClassificationDto(data[0] as WizardClassification);
  }

  static async createClassification(req: CreateClassificationReq): Promise<WizardClassificationDto> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('wizard_classifications')
      .insert({
        code:             req.code,
        label:            req.label,
        description:      req.description ?? null,
        sector:           req.sector      ?? null,
        user_categories:  req.userCategories ?? [],
        icon:             req.icon        ?? null,
        display_order:    req.displayOrder ?? 0,
        active:           req.active      ?? true,
      })
      .select()
      .single();
    if (error) throw new AuthError(`Failed to create classification: ${error.message}`);
    return toClassificationDto(data as WizardClassification);
  }

  static async updateClassification(
    code: string,
    req: UpdateClassificationReq
  ): Promise<WizardClassificationDto> {
    const supabase = getSupabase();
    const patch: Record<string, unknown> = {};
    if (req.label          !== undefined) patch['label']           = req.label;
    if (req.description    !== undefined) patch['description']     = req.description;
    if (req.sector         !== undefined) patch['sector']          = req.sector;
    if (req.userCategories !== undefined) patch['user_categories'] = req.userCategories;
    if (req.icon           !== undefined) patch['icon']            = req.icon;
    if (req.displayOrder   !== undefined) patch['display_order']   = req.displayOrder;
    if (req.active         !== undefined) patch['active']          = req.active;

    const { data, error } = await supabase
      .from('wizard_classifications')
      .update(patch)
      .eq('code', code)
      .select()
      .maybeSingle();
    if (error) throw new AuthError(`Failed to update classification: ${error.message}`);
    if (!data) throw new AuthError(`Classification ${code} not found.`);
    return toClassificationDto(data as WizardClassification);
  }

  static async deleteClassification(code: string): Promise<void> {
    const supabase = getSupabase();
    const { error } = await supabase
      .from('wizard_classifications')
      .delete()
      .eq('code', code);
    if (error) throw new AuthError(`Failed to delete classification: ${error.message}`);
  }

  // ── 2. Questions ──────────────────────────────────────────────────────────

  /**
   * Returns root questions for a classification, each with its options inlined.
   */
  static async listRootQuestions(classificationCode: string): Promise<WizardQuestionDto[]> {
    const supabase = getSupabase();
    const { data: questions, error: qErr } = await supabase
      .from('wizard_questions')
      .select('*')
      .eq('classification_code', classificationCode)
      .eq('is_root', true)
      .eq('active', true)
      .order('display_order', { ascending: true });
    if (qErr) throw new AuthError(`Failed to list questions: ${qErr.message}`);

    const qs = (questions ?? []) as WizardQuestion[];
    if (qs.length === 0) return [];

    const ids = qs.map((q) => q.id);
    const { data: opts, error: oErr } = await supabase
      .from('wizard_question_options')
      .select('*')
      .in('question_id', ids)
      .eq('active', true);
    if (oErr) throw new AuthError(`Failed to load options: ${oErr.message}`);

    const options = (opts ?? []) as WizardQuestionOption[];
    return qs.map((q) => toQuestionDto(q, options));
  }

  /**
   * One question with its options (active only).
   */
  static async getQuestion(id: number): Promise<WizardQuestionDto> {
    const supabase = getSupabase();
    const { data: question, error: qErr } = await supabase
      .from('wizard_questions')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (qErr) throw new AuthError(`Failed to load question: ${qErr.message}`);
    if (!question) throw new AuthError(`Question ${id} not found.`);

    const { data: opts, error: oErr } = await supabase
      .from('wizard_question_options')
      .select('*')
      .eq('question_id', id)
      .eq('active', true)
      .order('display_order', { ascending: true });
    if (oErr) throw new AuthError(`Failed to load options: ${oErr.message}`);

    return toQuestionDto(question as WizardQuestion, (opts ?? []) as WizardQuestionOption[]);
  }

  /**
   * All follow-up questions reachable from a parent question + option.
   * Used when the user has just answered and we need to find the next question.
   */
  static async findFollowUpQuestions(
    parentQuestionId: number,
    parentOptionId: number
  ): Promise<WizardQuestionDto[]> {
    const supabase = getSupabase();
    const { data: questions, error: qErr } = await supabase
      .from('wizard_questions')
      .select('*')
      .eq('parent_question_id', parentQuestionId)
      .eq('parent_option_id', parentOptionId)
      .eq('active', true)
      .order('display_order', { ascending: true });
    if (qErr) throw new AuthError(`Failed to load follow-ups: ${qErr.message}`);

    const qs = (questions ?? []) as WizardQuestion[];
    if (qs.length === 0) return [];

    const ids = qs.map((q) => q.id);
    const { data: opts, error: oErr } = await supabase
      .from('wizard_question_options')
      .select('*')
      .in('question_id', ids)
      .eq('active', true);
    if (oErr) throw new AuthError(`Failed to load follow-up options: ${oErr.message}`);

    const options = (opts ?? []) as WizardQuestionOption[];
    return qs.map((q) => toQuestionDto(q, options));
  }

  static async createQuestion(req: CreateQuestionReq): Promise<WizardQuestionDto> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('wizard_questions')
      .insert({
        classification_code: req.classificationCode,
        parent_question_id:  req.parentQuestionId ?? null,
        parent_option_id:    req.parentOptionId   ?? null,
        text:                req.text,
        help_text:           req.helpText         ?? null,
        response_template:   req.responseTemplate ?? null,
        question_type:       req.questionType     ?? 'SINGLE_CHOICE',
        display_order:       req.displayOrder     ?? 0,
        is_root:             req.isRoot           ?? false,
        active:              req.active           ?? true,
      })
      .select()
      .single();
    if (error) throw new AuthError(`Failed to create question: ${error.message}`);
    return toQuestionDto(data as WizardQuestion, []);
  }

  static async updateQuestion(id: number, req: UpdateQuestionReq): Promise<WizardQuestionDto> {
    const supabase = getSupabase();
    const patch: Record<string, unknown> = {};
    if (req.text             !== undefined) patch['text']              = req.text;
    if (req.helpText         !== undefined) patch['help_text']         = req.helpText;
    if (req.responseTemplate !== undefined) patch['response_template'] = req.responseTemplate;
    if (req.questionType     !== undefined) patch['question_type']     = req.questionType;
    if (req.displayOrder     !== undefined) patch['display_order']     = req.displayOrder;
    if (req.active           !== undefined) patch['active']            = req.active;

    const { data, error } = await supabase
      .from('wizard_questions')
      .update(patch)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (error) throw new AuthError(`Failed to update question: ${error.message}`);
    if (!data) throw new AuthError(`Question ${id} not found.`);
    return this.getQuestion(id);
  }

  static async deleteQuestion(id: number): Promise<void> {
    const supabase = getSupabase();
    const { error } = await supabase.from('wizard_questions').delete().eq('id', id);
    if (error) throw new AuthError(`Failed to delete question: ${error.message}`);
  }

  // ── 3. Options ────────────────────────────────────────────────────────────

  static async createOption(questionId: number, req: CreateOptionReq) {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('wizard_question_options')
      .insert({
        question_id:               questionId,
        value:                     req.value,
        label:                     req.label,
        response:                  req.response ?? null,
        score_weight:              req.scoreWeight ?? 0,
        triggers_follow_up:        req.triggersFollowUp ?? false,
        recommended_use_case_ids:  req.recommendedUseCaseIds ?? [],
        display_order:             req.displayOrder ?? 0,
        active:                    req.active ?? true,
      })
      .select()
      .single();
    if (error) throw new AuthError(`Failed to create option: ${error.message}`);
    return toOptionDto(data as WizardQuestionOption);
  }

  static async updateOption(id: number, req: UpdateOptionReq) {
    const supabase = getSupabase();
    const patch: Record<string, unknown> = {};
    if (req.value                  !== undefined) patch['value']                    = req.value;
    if (req.label                  !== undefined) patch['label']                    = req.label;
    if (req.response               !== undefined) patch['response']                 = req.response;
    if (req.scoreWeight            !== undefined) patch['score_weight']             = req.scoreWeight;
    if (req.triggersFollowUp       !== undefined) patch['triggers_follow_up']       = req.triggersFollowUp;
    if (req.recommendedUseCaseIds  !== undefined) patch['recommended_use_case_ids'] = req.recommendedUseCaseIds;
    if (req.displayOrder           !== undefined) patch['display_order']            = req.displayOrder;
    if (req.active                 !== undefined) patch['active']                   = req.active;

    const { data, error } = await supabase
      .from('wizard_question_options')
      .update(patch)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (error) throw new AuthError(`Failed to update option: ${error.message}`);
    if (!data) throw new AuthError(`Option ${id} not found.`);
    return toOptionDto(data as WizardQuestionOption);
  }

  static async deleteOption(id: number): Promise<void> {
    const supabase = getSupabase();
    const { error } = await supabase.from('wizard_question_options').delete().eq('id', id);
    if (error) throw new AuthError(`Failed to delete option: ${error.message}`);
  }

  // ── 4. Sessions ──────────────────────────────────────────────────────────

  /**
   * Start a new wizard session for a user. If a classification code is supplied
   * it is used directly; otherwise we resolve from the user's category.
   */
  static async startSession(
    userId: number,
    userCategory: string,
    explicitClassificationCode?: string
  ): Promise<WizardSessionDto> {
    let classCode: string;
    if (explicitClassificationCode) {
      // validate
      await this.getClassification(explicitClassificationCode);
      classCode = explicitClassificationCode;
    } else {
      const resolved = await this.resolveClassificationForUserCategory(userCategory);
      if (!resolved) {
        throw new AuthError(
          `No wizard classification mapped to user category "${userCategory}". ` +
          `Pass classificationCode explicitly or create a mapping.`
        );
      }
      classCode = resolved.code;
    }

    // Pre-fetch the first root question to seed current_question_id
    const rootQs = await this.listRootQuestions(classCode);
    const firstRoot = rootQs[0];
    const firstRootId = firstRoot ? firstRoot.id : null;

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('wizard_sessions')
      .insert({
        user_id:             userId,
        classification_code: classCode,
        status:              'IN_PROGRESS',
        current_question_id: firstRootId,
        total_score:         0,
      })
      .select()
      .single();
    if (error) throw new AuthError(`Failed to start session: ${error.message}`);
    return toSessionDto(data as WizardSession, []);
  }

  static async getSession(sessionId: string): Promise<WizardSessionDto> {
    const supabase = getSupabase();
    const { data: session, error: sErr } = await supabase
      .from('wizard_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle();
    if (sErr) throw new AuthError(`Failed to load session: ${sErr.message}`);
    if (!session) throw new AuthError(`Session ${sessionId} not found.`);

    const { data: answers, error: aErr } = await supabase
      .from('wizard_session_answers')
      .select('*')
      .eq('session_id', sessionId)
      .order('answered_at', { ascending: true });
    if (aErr) throw new AuthError(`Failed to load session answers: ${aErr.message}`);

    return toSessionDto(session as WizardSession, (answers ?? []) as WizardSessionAnswer[]);
  }

  /**
   * Core flow: user submits an answer; we record it, compute the response,
   * find the next question (either a follow-up of the chosen option, or the
   * next root question in display order), and return everything the client
   * needs to render the next step.
   */
  static async submitAnswer(
    sessionId: string,
    req: SubmitAnswerReq
  ): Promise<AnswerSubmissionResult> {
    const supabase = getSupabase();

    // 1. Load session + verify state
    const { data: sessionRow, error: sErr } = await supabase
      .from('wizard_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle();
    if (sErr) throw new AuthError(`Failed to load session: ${sErr.message}`);
    if (!sessionRow) throw new AuthError(`Session ${sessionId} not found.`);
    const session = sessionRow as WizardSession;
    if (session.status !== 'IN_PROGRESS') {
      throw new AuthError(`Session ${sessionId} is ${session.status} and cannot accept answers.`);
    }

    // 2. Load question + its options (we need the question type and option data)
    const { data: questionRow, error: qErr } = await supabase
      .from('wizard_questions')
      .select('*')
      .eq('id', req.questionId)
      .maybeSingle();
    if (qErr) throw new AuthError(`Failed to load question: ${qErr.message}`);
    if (!questionRow) throw new AuthError(`Question ${req.questionId} not found.`);
    const question = questionRow as WizardQuestion;
    if (question.classification_code !== session.classification_code) {
      throw new AuthError(`Question ${req.questionId} does not belong to this session.`);
    }

    const { data: optionRows, error: oErr } = await supabase
      .from('wizard_question_options')
      .select('*')
      .eq('question_id', question.id);
    if (oErr) throw new AuthError(`Failed to load options: ${oErr.message}`);
    const allOptions = (optionRows ?? []) as WizardQuestionOption[];

    // 3. Resolve chosen options or text answer based on question type
    const isChoiceType = ['SINGLE_CHOICE', 'MULTI_CHOICE', 'YES_NO'].includes(question.question_type);
    const isTextType   = ['TEXT', 'NUMERIC'].includes(question.question_type);

    let chosen: WizardQuestionOption[] = [];
    let responseShown: string | null = null;
    let scoreDelta = 0;
    let primaryOptionId: number | null = null;

    if (isChoiceType) {
      if (!req.optionIds || req.optionIds.length === 0) {
        throw new AuthError(`Question ${question.id} requires optionIds.`);
      }
      if (question.question_type === 'SINGLE_CHOICE' || question.question_type === 'YES_NO') {
        if (req.optionIds.length !== 1) {
          throw new AuthError(`Question ${question.id} accepts exactly one option.`);
        }
      }
      chosen = allOptions.filter((o) => req.optionIds!.includes(o.id));
      if (chosen.length !== req.optionIds.length) {
        throw new AuthError(`One or more optionIds are invalid for question ${question.id}.`);
      }

      // For MULTI_CHOICE concatenate responses; for single take the first
      responseShown = chosen
        .map((c) => c.response)
        .filter((r): r is string => !!r && r.length > 0)
        .join('\n\n') || question.response_template || null;
      scoreDelta = chosen.reduce((sum, c) => sum + (c.score_weight ?? 0), 0);
      primaryOptionId = chosen[0]?.id ?? null;
    } else if (isTextType) {
      if (req.textAnswer === undefined || req.textAnswer.length === 0) {
        throw new AuthError(`Question ${question.id} requires a textAnswer.`);
      }
      if (question.question_type === 'NUMERIC' && isNaN(Number(req.textAnswer))) {
        throw new AuthError(`Question ${question.id} requires a numeric textAnswer.`);
      }
      responseShown = question.response_template ?? null;
    } else {
      throw new AuthError(`Unsupported question type ${question.question_type}.`);
    }

    // 4. Insert answer row
    const { data: answerRow, error: aErr } = await supabase
      .from('wizard_session_answers')
      .insert({
        session_id:     sessionId,
        question_id:    question.id,
        option_id:      primaryOptionId,
        text_answer:    isTextType ? req.textAnswer : null,
        response_shown: responseShown,
        score_delta:    scoreDelta,
      })
      .select()
      .single();
    if (aErr) throw new AuthError(`Failed to record answer: ${aErr.message}`);
    const answer = answerRow as WizardSessionAnswer;

    // 5. Determine next question
    //    a) any chosen option with triggers_follow_up → walk that branch
    //    b) otherwise advance to next root question in display order
    let nextQuestion: WizardQuestionDto | null = null;

    const triggering = chosen.find((c) => c.triggers_follow_up);
    if (triggering) {
      const followUps = await this.findFollowUpQuestions(question.id, triggering.id);
      const first = followUps[0];
      if (first) nextQuestion = first;
    }

    if (!nextQuestion) {
      // Walk back up to the root of the current branch, then find the next root in display_order
      const rootId = await this.findRootAncestor(question.id);
      const roots = await this.listRootQuestions(session.classification_code);
      const rootIdx = roots.findIndex((r) => r.id === rootId);
      const nextRoot = rootIdx !== -1 ? roots[rootIdx + 1] : undefined;
      if (nextRoot) nextQuestion = nextRoot;
    }

    // 6. Update session: new score and current_question_id
    const newScore = session.total_score + scoreDelta;
    const { error: uErr } = await supabase
      .from('wizard_sessions')
      .update({
        total_score:         newScore,
        current_question_id: nextQuestion ? nextQuestion.id : null,
        status:              nextQuestion ? 'IN_PROGRESS' : 'COMPLETED',
        completed_at:        nextQuestion ? null : new Date().toISOString(),
      })
      .eq('id', sessionId);
    if (uErr) throw new AuthError(`Failed to update session: ${uErr.message}`);

    return {
      answer:       toSessionAnswerDto(answer),
      response:     responseShown,
      nextQuestion,
      isFinal:      nextQuestion === null,
      runningScore: newScore,
    };
  }

  /**
   * Walk parent_question_id pointers to the root of the branch the question
   * belongs to. Useful for finding "what root am I currently on?".
   */
  private static async findRootAncestor(questionId: number): Promise<number> {
    const supabase = getSupabase();
    let currentId = questionId;
    // Guard against infinite loops
    for (let i = 0; i < 50; i++) {
      const { data, error } = await supabase
        .from('wizard_questions')
        .select('id, parent_question_id, is_root')
        .eq('id', currentId)
        .maybeSingle();
      if (error || !data) return currentId;
      if (data.is_root || data.parent_question_id == null) return data.id;
      currentId = data.parent_question_id;
    }
    return currentId;
  }

  static async setSessionStatus(
    sessionId: string,
    status: WizardSessionStatus
  ): Promise<WizardSessionDto> {
    const supabase = getSupabase();
    const patch: Record<string, unknown> = { status };
    if (status === 'COMPLETED' || status === 'ABANDONED') {
      patch['completed_at'] = new Date().toISOString();
    }
    const { error } = await supabase
      .from('wizard_sessions')
      .update(patch)
      .eq('id', sessionId);
    if (error) throw new AuthError(`Failed to update session status: ${error.message}`);
    return this.getSession(sessionId);
  }

  // ── 5. Recommendations ────────────────────────────────────────────────────

  /**
   * Aggregate answers in a session, sum scores per recommended use case template,
   * then look up titles from catalog_use_case_templates and return the top N.
   */
  static async getRecommendations(sessionId: string, topN = 5): Promise<WizardRecommendation> {
    const supabase = getSupabase();
    const session = await this.getSession(sessionId);

    // Pull all options actually chosen in this session
    const chosenOptionIds = session.answers
      .map((a) => a.optionId)
      .filter((id): id is number => id !== null);

    if (chosenOptionIds.length === 0) {
      return {
        sessionId,
        classificationCode: session.classificationCode,
        totalScore: session.totalScore,
        topUseCases: [],
        summary: 'No choice-based answers recorded yet.',
      };
    }

    const { data: opts, error: oErr } = await supabase
      .from('wizard_question_options')
      .select('id, label, score_weight, recommended_use_case_ids')
      .in('id', chosenOptionIds);
    if (oErr) throw new AuthError(`Failed to load chosen options: ${oErr.message}`);

    // matchScore = sum of score_weights from options that recommended that use case
    const tally = new Map<number, { score: number; reasons: string[] }>();
    for (const o of (opts ?? [])) {
      const useCaseIds: number[] = (o as { recommended_use_case_ids: number[] }).recommended_use_case_ids ?? [];
      const weight: number = (o as { score_weight: number }).score_weight ?? 0;
      const label: string = (o as { label: string }).label;
      for (const uc of useCaseIds) {
        const cur = tally.get(uc) ?? { score: 0, reasons: [] };
        cur.score += weight;
        cur.reasons.push(label);
        tally.set(uc, cur);
      }
    }

    type TallyEntry = [number, { score: number; reasons: string[] }];
    const ranked: TallyEntry[] = Array.from(tally.entries())
      .sort((a: TallyEntry, b: TallyEntry) => b[1].score - a[1].score)
      .slice(0, topN);

    // Resolve titles from catalog
    const ucIds = ranked.map(([id]) => id);
    const titleMap = new Map<number, string>();
    if (ucIds.length > 0) {
      const { data: cats } = await supabase
        .from('catalog_use_case_templates')
        .select('id, title')
        .in('id', ucIds);
      const catRows = (cats ?? []) as Array<{ id: number; title: string }>;
      for (const c of catRows) {
        titleMap.set(c.id, c.title);
      }
    }

    return {
      sessionId,
      classificationCode: session.classificationCode,
      totalScore: session.totalScore,
      topUseCases: ranked.map(([id, info]) => ({
        useCaseTemplateId: id,
        title: titleMap.get(id) ?? null,
        matchScore: info.score,
        reasons: info.reasons,
      })),
      summary:
        ranked.length === 0
          ? 'No use cases were directly mapped to your answers. Consider exploring the full catalog.'
          : `Top ${ranked.length} use case${ranked.length === 1 ? '' : 's'} matched to your responses, weighted by your priorities.`,
    };
  }
}