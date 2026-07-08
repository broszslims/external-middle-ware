// ============================================================================
//  Use-Case Wizard — domain types
//
//  Mirrors the wizard_* tables created in db/migrations/001_use_case_wizard.sql
//  Snake_case DB rows are mapped to camelCase DTOs via to*Dto() helpers below.
// ============================================================================

export type QuestionType =
  | 'SINGLE_CHOICE'
  | 'MULTI_CHOICE'
  | 'YES_NO'
  | 'TEXT'
  | 'NUMERIC';

export type WizardSessionStatus = 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED';

// ── DB rows ──────────────────────────────────────────────────────────────────

export interface WizardClassification {
  code: string;
  label: string;
  description: string | null;
  sector: string | null;
  user_categories: string[];
  icon: string | null;
  display_order: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface WizardQuestion {
  id: number;
  classification_code: string;
  parent_question_id: number | null;
  parent_option_id: number | null;
  text: string;
  help_text: string | null;
  response_template: string | null;
  question_type: QuestionType;
  display_order: number;
  is_root: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface WizardQuestionOption {
  id: number;
  question_id: number;
  value: string;
  label: string;
  response: string | null;
  score_weight: number;
  triggers_follow_up: boolean;
  recommended_use_case_ids: number[];
  display_order: number;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface WizardSession {
  id: string; // uuid
  user_id: number;
  classification_code: string;
  status: WizardSessionStatus;
  current_question_id: number | null;
  total_score: number;
  started_at: string;
  completed_at: string | null;
  updated_at: string;
}

export interface WizardSessionAnswer {
  id: number;
  session_id: string;
  question_id: number;
  option_id: number | null;
  text_answer: string | null;
  response_shown: string | null;
  score_delta: number;
  answered_at: string;
}

// ── DTOs (camelCase, surfaced via API) ───────────────────────────────────────

export interface WizardClassificationDto {
  code: string;
  label: string;
  description: string | null;
  sector: string | null;
  userCategories: string[];
  icon: string | null;
  displayOrder: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WizardOptionDto {
  id: number;
  questionId: number;
  value: string;
  label: string;
  response: string | null;
  scoreWeight: number;
  triggersFollowUp: boolean;
  recommendedUseCaseIds: number[];
  displayOrder: number;
  active: boolean;
}

export interface WizardQuestionDto {
  id: number;
  classificationCode: string;
  parentQuestionId: number | null;
  parentOptionId: number | null;
  text: string;
  helpText: string | null;
  responseTemplate: string | null;
  questionType: QuestionType;
  displayOrder: number;
  isRoot: boolean;
  active: boolean;
  options: WizardOptionDto[];
}

export interface WizardSessionDto {
  id: string;
  userId: number;
  classificationCode: string;
  status: WizardSessionStatus;
  currentQuestionId: number | null;
  totalScore: number;
  startedAt: string;
  completedAt: string | null;
  answers: WizardSessionAnswerDto[];
}

export interface WizardSessionAnswerDto {
  id: number;
  sessionId: string;
  questionId: number;
  optionId: number | null;
  textAnswer: string | null;
  responseShown: string | null;
  scoreDelta: number;
  answeredAt: string;
}

/**
 * The shape returned after a user submits an answer.
 * The frontend uses this to render the response and immediately load the next question.
 */
export interface AnswerSubmissionResult {
  answer: WizardSessionAnswerDto;
  response: string | null;          // what to show the user now
  nextQuestion: WizardQuestionDto | null;  // null = no follow-up; wizard may be complete
  isFinal: boolean;                 // true = no further questions on this branch
  runningScore: number;
}

/**
 * The recommendation payload at end of session.
 */
export interface WizardRecommendation {
  sessionId: string;
  classificationCode: string;
  totalScore: number;
  topUseCases: Array<{
    useCaseTemplateId: number;
    title: string | null;
    matchScore: number;
    reasons: string[]; // which option labels triggered the recommendation
  }>;
  summary: string;
}

// ── DTO mappers ──────────────────────────────────────────────────────────────

export function toClassificationDto(r: WizardClassification): WizardClassificationDto {
  return {
    code: r.code,
    label: r.label,
    description: r.description,
    sector: r.sector,
    userCategories: r.user_categories ?? [],
    icon: r.icon,
    displayOrder: r.display_order,
    active: r.active,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function toOptionDto(o: WizardQuestionOption): WizardOptionDto {
  return {
    id: o.id,
    questionId: o.question_id,
    value: o.value,
    label: o.label,
    response: o.response,
    scoreWeight: o.score_weight,
    triggersFollowUp: o.triggers_follow_up,
    recommendedUseCaseIds: o.recommended_use_case_ids ?? [],
    displayOrder: o.display_order,
    active: o.active,
  };
}

export function toQuestionDto(
  q: WizardQuestion,
  options: WizardQuestionOption[] = []
): WizardQuestionDto {
  return {
    id: q.id,
    classificationCode: q.classification_code,
    parentQuestionId: q.parent_question_id,
    parentOptionId: q.parent_option_id,
    text: q.text,
    helpText: q.help_text,
    responseTemplate: q.response_template,
    questionType: q.question_type,
    displayOrder: q.display_order,
    isRoot: q.is_root,
    active: q.active,
    options: options
      .filter((o) => o.question_id === q.id && o.active)
      .sort((a, b) => a.display_order - b.display_order)
      .map(toOptionDto),
  };
}

export function toSessionAnswerDto(a: WizardSessionAnswer): WizardSessionAnswerDto {
  return {
    id: a.id,
    sessionId: a.session_id,
    questionId: a.question_id,
    optionId: a.option_id,
    textAnswer: a.text_answer,
    responseShown: a.response_shown,
    scoreDelta: a.score_delta,
    answeredAt: a.answered_at,
  };
}

export function toSessionDto(
  s: WizardSession,
  answers: WizardSessionAnswer[] = []
): WizardSessionDto {
  return {
    id: s.id,
    userId: s.user_id,
    classificationCode: s.classification_code,
    status: s.status,
    currentQuestionId: s.current_question_id,
    totalScore: s.total_score,
    startedAt: s.started_at,
    completedAt: s.completed_at,
    answers: answers
      .filter((a) => a.session_id === s.id)
      .sort((a, b) => a.answered_at.localeCompare(b.answered_at))
      .map(toSessionAnswerDto),
  };
}