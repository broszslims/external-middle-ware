import { z } from 'zod';

// ── Enums (mirror the CHECK constraints in the migration) ────────────────────

const questionTypeEnum = z.enum(
  ['SINGLE_CHOICE', 'MULTI_CHOICE', 'YES_NO', 'TEXT', 'NUMERIC'],
  { errorMap: () => ({ message: "questionType must be SINGLE_CHOICE, MULTI_CHOICE, YES_NO, TEXT or NUMERIC" }) }
);

const wizardSessionStatusEnum = z.enum(
  ['IN_PROGRESS', 'COMPLETED', 'ABANDONED'],
  { errorMap: () => ({ message: "status must be IN_PROGRESS, COMPLETED or ABANDONED" }) }
);

// ── Classifications ─────────────────────────────────────────────────────────

export const createClassificationSchema = z.object({
  code:            z.string().min(2).max(64).regex(/^[A-Z0-9_]+$/,
                     'code must be UPPER_SNAKE_CASE (A-Z, 0-9, underscore)'),
  label:           z.string().min(1, 'label is required'),
  description:     z.string().optional(),
  sector:          z.string().optional(),
  userCategories:  z.array(z.string().min(1)).default([]),
  icon:            z.string().optional(),
  displayOrder:    z.number().int().min(0).optional(),
  active:          z.boolean().optional(),
});

export const updateClassificationSchema = z.object({
  label:           z.string().min(1).optional(),
  description:     z.string().nullable().optional(),
  sector:          z.string().nullable().optional(),
  userCategories:  z.array(z.string().min(1)).optional(),
  icon:            z.string().nullable().optional(),
  displayOrder:    z.number().int().min(0).optional(),
  active:          z.boolean().optional(),
}).refine((d) => Object.keys(d).length > 0, {
  message: 'At least one field must be provided for update.',
});

// ── Questions ───────────────────────────────────────────────────────────────

export const createQuestionSchema = z.object({
  classificationCode:  z.string().min(1, 'classificationCode is required'),
  parentQuestionId:    z.number().int().positive().nullable().optional(),
  parentOptionId:      z.number().int().positive().nullable().optional(),
  text:                z.string().min(1, 'text is required'),
  helpText:            z.string().optional(),
  responseTemplate:    z.string().optional(),
  questionType:        questionTypeEnum.default('SINGLE_CHOICE'),
  displayOrder:        z.number().int().min(0).optional(),
  isRoot:              z.boolean().optional(),
  active:              z.boolean().optional(),
}).refine(
  (d) => d.isRoot !== true || (d.parentQuestionId == null && d.parentOptionId == null),
  { message: 'Root questions must not specify parentQuestionId or parentOptionId.' }
).refine(
  (d) => d.isRoot === true || d.parentQuestionId != null,
  { message: 'Non-root questions must specify parentQuestionId.' }
);

export const updateQuestionSchema = z.object({
  text:              z.string().min(1).optional(),
  helpText:          z.string().nullable().optional(),
  responseTemplate:  z.string().nullable().optional(),
  questionType:      questionTypeEnum.optional(),
  displayOrder:      z.number().int().min(0).optional(),
  active:            z.boolean().optional(),
}).refine((d) => Object.keys(d).length > 0, {
  message: 'At least one field must be provided for update.',
});

// ── Options ─────────────────────────────────────────────────────────────────

export const createOptionSchema = z.object({
  value:                    z.string().min(1, 'value is required'),
  label:                    z.string().min(1, 'label is required'),
  response:                 z.string().optional(),
  scoreWeight:              z.number().int().min(-100).max(100).optional(),
  triggersFollowUp:         z.boolean().optional(),
  recommendedUseCaseIds:    z.array(z.number().int().positive()).optional(),
  displayOrder:             z.number().int().min(0).optional(),
  active:                   z.boolean().optional(),
});

export const updateOptionSchema = z.object({
  value:                    z.string().min(1).optional(),
  label:                    z.string().min(1).optional(),
  response:                 z.string().nullable().optional(),
  scoreWeight:              z.number().int().min(-100).max(100).optional(),
  triggersFollowUp:         z.boolean().optional(),
  recommendedUseCaseIds:    z.array(z.number().int().positive()).optional(),
  displayOrder:             z.number().int().min(0).optional(),
  active:                   z.boolean().optional(),
}).refine((d) => Object.keys(d).length > 0, {
  message: 'At least one field must be provided for update.',
});

// ── Sessions ────────────────────────────────────────────────────────────────

export const startSessionSchema = z.object({
  classificationCode: z.string().min(1, 'classificationCode is required'),
});

/**
 * One-of: optionIds (for SINGLE/MULTI/YES_NO) or textAnswer (for TEXT/NUMERIC).
 * Refinement enforces that exactly one is provided.
 */
export const submitAnswerSchema = z.object({
  questionId:  z.number().int().positive('questionId is required'),
  optionIds:   z.array(z.number().int().positive()).optional(),
  textAnswer:  z.string().optional(),
}).refine(
  (d) => (d.optionIds && d.optionIds.length > 0) || (d.textAnswer !== undefined && d.textAnswer.length > 0),
  { message: 'Provide either optionIds (non-empty) or a non-empty textAnswer.' }
).refine(
  (d) => !((d.optionIds && d.optionIds.length > 0) && d.textAnswer),
  { message: 'Provide either optionIds OR textAnswer — not both.' }
);

export const updateSessionStatusSchema = z.object({
  status: wizardSessionStatusEnum,
});