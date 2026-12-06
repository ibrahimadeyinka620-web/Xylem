/**
 * File: src/lib/planBuilder.ts
 * (1) What it does: Builds deterministic fallback cleaning plans and naive simulation plans from
 *     dataset profiles, calls /api/plan and /api/replan with profile-only JSON, validates AI
 *     responses against the whitelist and existing columns, and generates summary bullets.
 * (2) What changes in the app if you edit it: Alters fallback/naive plan generation, AI step
 *     validation strictness, replanning fallback rules, and the plan summary bullets.
 */

import { OperationName, PlanStep, StepExpected } from './operations';
import {
  countNaiveDuplicatesIgnoringJunk,
  DataProfile,
  DataRow,
  findColumnByNameInsensitive,
  isJunkColumnName,
} from './profile';

export const AI_PLANNER_WHITELIST: ReadonlySet<OperationName> = new Set<OperationName>([
  'remove_blank_rows',
  'drop_junk_columns',
  'remove_duplicates',
  'parse_numeric',
]);

export type AiPlanValidationResult =
  | { valid: true; steps: PlanStep[] }
  | { valid: false; reason: string };

export type AiSingleStepValidationResult =
  | { valid: true; step: PlanStep }
  | { valid: false; reason: string };

export interface PlanGenerationResult {
  steps: PlanStep[];
  source: 'gemini' | 'fallback';
  fallbackReason?: string;
}

export type ReplanResult =
  | { kind: 'gemini-step'; step: PlanStep }
  | { kind: 'fallback-move-junk'; junkColumns: string[]; reason: string }
  | { kind: 'unavailable'; reason: string };

/**
 * Function: toProfileSummaryPayload
 * (1) What it does: Extracts ONLY the safe profile summary fields from a DataProfile so raw CSV
 *     rows are never included in /api/plan or /api/replan requests.
 * (2) What changes in the app if you edit it: Changes the exact JSON metadata sent to Gemini
 *     endpoints during initial planning and replanning.
 */
export function toProfileSummaryPayload(profile: DataProfile) {
  return {
    rowCount: profile.rowCount,
    nullCount: profile.nullCount,
    blankRowCount: profile.blankRowCount,
    duplicateCount: profile.duplicateCount,
    numericTextCount: profile.numericTextCount,
    numericTextColumns: [...profile.numericTextColumns],
    junkColumns: [...profile.junkColumns],
    columns: [...profile.columns],
    columnTypes: { ...profile.columnTypes },
  };
}

/**
 * Function: buildPlan
 * (1) What it does: Inspects DataProfile counts and columns to construct an ordered PlanStep[]
 *     covering blank rows, junk columns, duplicates, and numeric text without executing any
 *     operations ahead of time.
 * (2) What changes in the app if you edit it: Alters the deterministic fallback steps generated
 *     when the AI planner is unavailable or fails validation.
 */
export function buildPlan(profile: DataProfile, columns: string[]): PlanStep[] {
  const steps: PlanStep[] = [];
  let stepNumber = 1;

  // 1. Remove blank rows
  if (profile.blankRowCount > 0) {
    steps.push({
      id: `dynamic-step-${stepNumber++}`,
      op: 'remove_blank_rows',
      params: {},
      reason: `Remove ${profile.blankRowCount} completely blank row${profile.blankRowCount === 1 ? '' : 's'} detected in the profile.`,
      expected: { rowsRemoved: profile.blankRowCount },
    });
  }

  // 2. Drop junk columns (e.g. "Unnamed: 0")
  if (profile.junkColumns.length > 0) {
    steps.push({
      id: `dynamic-step-${stepNumber++}`,
      op: 'drop_junk_columns',
      params: { columns: [...profile.junkColumns] },
      reason: `Drop ${profile.junkColumns.length} unnamed or index junk column${profile.junkColumns.length === 1 ? '' : 's'} (${profile.junkColumns.join(', ')}).`,
      expected: { columnsDropped: profile.junkColumns.length },
    });
  }

  // 3. Remove duplicates
  if (profile.duplicateCount > 0) {
    const nonJunkColumns = columns.filter((col) => !isJunkColumnName(col));
    const specimenIdCol = findColumnByNameInsensitive(nonJunkColumns, 'specimen_id');

    steps.push({
      id: `dynamic-step-${stepNumber++}`,
      op: 'remove_duplicates',
      params: specimenIdCol ? { column: specimenIdCol } : {},
      reason: specimenIdCol
        ? `Remove ${profile.duplicateCount} duplicate row${profile.duplicateCount === 1 ? '' : 's'} matching ${specimenIdCol}.`
        : `Remove ${profile.duplicateCount} exact duplicate row${profile.duplicateCount === 1 ? '' : 's'} detected in the profile.`,
      expected: { rowsRemoved: profile.duplicateCount },
    });
  }

  // 4. Parse numbers stored as text
  if (profile.numericTextCount > 0 && profile.numericTextColumns.length > 0) {
    steps.push({
      id: `dynamic-step-${stepNumber++}`,
      op: 'parse_numeric',
      params: { columns: [...profile.numericTextColumns] },
      reason: `Convert ${profile.numericTextCount} number${profile.numericTextCount === 1 ? '' : 's'} stored as text into numeric values.`,
      expected: { cellsChanged: profile.numericTextCount },
    });
  }

  return steps;
}

/**
 * Function: buildNaivePlan
 * (1) What it does: Builds the intentional "Demo: naive plan" simulation where remove_duplicates
 *     runs FIRST claiming all duplicates counted while ignoring junk columns (e.g. 97), so
 *     Attempt 1 removes only the blank rows (e.g. 79) and triggers the correction loop.
 * (2) What changes in the app if you edit it: Alters the steps and claims produced when clicking
 *     the "Demo: naive plan" button.
 */
export function buildNaivePlan(
  rows: DataRow[],
  profile: DataProfile,
  columns: string[]
): PlanStep[] {
  const steps: PlanStep[] = [];
  const naiveDuplicateCount = countNaiveDuplicatesIgnoringJunk(rows, columns);

  steps.push({
    id: 'naive-step-1',
    op: 'remove_duplicates',
    params: {},
    reason: `Remove ${naiveDuplicateCount} duplicate rows counted while ignoring junk columns (naive order: runs before drop_junk_columns).`,
    expected: { rowsRemoved: naiveDuplicateCount },
  });

  if (profile.junkColumns.length > 0) {
    steps.push({
      id: 'naive-step-2',
      op: 'drop_junk_columns',
      params: { columns: [...profile.junkColumns] },
      reason: `Drop ${profile.junkColumns.length} unnamed or index junk column${profile.junkColumns.length === 1 ? '' : 's'} (${profile.junkColumns.join(', ')}).`,
      expected: { columnsDropped: profile.junkColumns.length },
    });
  }

  if (profile.numericTextCount > 0 && profile.numericTextColumns.length > 0) {
    steps.push({
      id: `naive-step-${steps.length + 1}`,
      op: 'parse_numeric',
      params: { columns: [...profile.numericTextColumns] },
      reason: `Convert ${profile.numericTextCount} number${profile.numericTextCount === 1 ? '' : 's'} stored as text into numeric values.`,
      expected: { cellsChanged: profile.numericTextCount },
    });
  }

  return steps;
}

/**
 * Function: validateSingleAiStep
 * (1) What it does: Validates a single AI step object against AI_PLANNER_WHITELIST, existing
 *     dataset columns, non-empty reason, and valid non-negative integer expected counts.
 * (2) What changes in the app if you edit it: Tightens or relaxes validation for both /api/plan
 *     steps and /api/replan single-step responses.
 */
export function validateSingleAiStep(
  rawStep: unknown,
  allowedColumns: string[],
  indexLabel = 'Step'
): AiSingleStepValidationResult {
  if (!rawStep || typeof rawStep !== 'object' || Array.isArray(rawStep)) {
    return { valid: false, reason: `${indexLabel} is not an object` };
  }

  const columnSet = new Set(allowedColumns);
  const stepObj = rawStep as Record<string, unknown>;

  if (typeof stepObj.id !== 'string' || stepObj.id.trim() === '') {
    return { valid: false, reason: `${indexLabel} is missing a valid id` };
  }
  const id = stepObj.id.trim();

  if (typeof stepObj.op !== 'string' || !AI_PLANNER_WHITELIST.has(stepObj.op as OperationName)) {
    return { valid: false, reason: `Operation "${String(stepObj.op)}" is not whitelisted` };
  }
  const op = stepObj.op as OperationName;

  if (typeof stepObj.reason !== 'string' || stepObj.reason.trim() === '') {
    return { valid: false, reason: `Step "${id}" is missing a plain-English reason` };
  }
  const reason = stepObj.reason.trim();

  if (!stepObj.params || typeof stepObj.params !== 'object' || Array.isArray(stepObj.params)) {
    return { valid: false, reason: `Step "${id}" params must be an object` };
  }
  const rawParams = stepObj.params as Record<string, unknown>;
  const cleanParams: Record<string, unknown> = {};

  if (rawParams.column !== undefined) {
    if (typeof rawParams.column !== 'string' || !columnSet.has(rawParams.column)) {
      return { valid: false, reason: `Column "${String(rawParams.column)}" does not exist` };
    }
    cleanParams.column = rawParams.column;
  }

  if (rawParams.columns !== undefined) {
    if (
      !Array.isArray(rawParams.columns) ||
      !rawParams.columns.every((c) => typeof c === 'string')
    ) {
      return { valid: false, reason: `Step "${id}" params.columns must be a string array` };
    }
    for (const col of rawParams.columns) {
      if (!columnSet.has(col)) {
        return { valid: false, reason: `Column "${col}" does not exist` };
      }
    }
    cleanParams.columns = [...rawParams.columns];
  }

  if (
    (op === 'drop_junk_columns' || op === 'parse_numeric') &&
    (!Array.isArray(cleanParams.columns) || cleanParams.columns.length === 0)
  ) {
    return { valid: false, reason: `Step "${id}" (${op}) requires non-empty columns` };
  }

  if (
    !stepObj.expected ||
    typeof stepObj.expected !== 'object' ||
    Array.isArray(stepObj.expected)
  ) {
    return { valid: false, reason: `Step "${id}" is missing expected counts` };
  }

  const rawExpected = stepObj.expected as Record<string, unknown>;
  const expected: StepExpected = {};
  const metricKeys: Array<keyof StepExpected> = [
    'rowsRemoved',
    'columnsDropped',
    'cellsChanged',
  ];

  for (const key of metricKeys) {
    const val = rawExpected[key];
    if (val !== undefined) {
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || !Number.isInteger(val)) {
        return { valid: false, reason: `Step "${id}" expected.${key} must be a non-negative integer` };
      }
      expected[key] = val;
    }
  }

  if (
    expected.rowsRemoved === undefined &&
    expected.columnsDropped === undefined &&
    expected.cellsChanged === undefined
  ) {
    return { valid: false, reason: `Step "${id}" expected must include a metric count` };
  }

  return {
    valid: true,
    step: {
      id,
      op,
      params: cleanParams,
      reason,
      expected,
    },
  };
}

/**
 * Function: validateAiPlanResponse
 * (1) What it does: Validates an untrusted JSON payload from /api/plan, verifying it is an array
 *     of unique-ID steps passing validateSingleAiStep.
 * (2) What changes in the app if you edit it: Tightens or relaxes client-side validation rules
 *     that decide whether to accept Gemini's plan or fall back to buildPlan().
 */
export function validateAiPlanResponse(
  payload: unknown,
  allowedColumns: string[]
): AiPlanValidationResult {
  if (!Array.isArray(payload)) {
    return { valid: false, reason: 'Response is not a JSON array' };
  }

  const seenIds = new Set<string>();
  const validatedSteps: PlanStep[] = [];

  for (let i = 0; i < payload.length; i += 1) {
    const stepValidation = validateSingleAiStep(payload[i], allowedColumns, `Step ${i + 1}`);
    if (!stepValidation.valid) {
      return stepValidation;
    }
    if (seenIds.has(stepValidation.step.id)) {
      return { valid: false, reason: `Duplicate step id "${stepValidation.step.id}"` };
    }
    seenIds.add(stepValidation.step.id);
    validatedSteps.push(stepValidation.step);
  }

  return { valid: true, steps: validatedSteps };
}

/**
 * Function: requestAiPlanWithFallback
 * (1) What it does: Sends ONLY the dataset profile summary JSON to POST /api/plan, validates
 *     Gemini's JSON plan, and falls back to buildPlan() on HTTP errors, 429 rate limits,
 *     JSON parse failures, or validation failures.
 * (2) What changes in the app if you edit it: Changes how uploaded CSVs request an AI plan
 *     and what fallback reason string is displayed in PlanList.
 */
export async function requestAiPlanWithFallback(
  profile: DataProfile,
  columns: string[]
): Promise<PlanGenerationResult> {
  const profileSummary = toProfileSummaryPayload(profile);

  try {
    const response = await fetch('/api/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profileSummary),
    });

    if (response.status === 429) {
      return {
        steps: buildPlan(profile, columns),
        source: 'fallback',
        fallbackReason: '429 rate limit',
      };
    }

    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errPayload = (await response.json()) as { error?: unknown };
        if (typeof errPayload?.error === 'string' && errPayload.error.trim() !== '') {
          detail = errPayload.error.trim().slice(0, 80);
        }
      } catch {
        // Ignore non-JSON error body
      }
      return {
        steps: buildPlan(profile, columns),
        source: 'fallback',
        fallbackReason: detail,
      };
    }

    let jsonPayload: unknown;
    try {
      jsonPayload = await response.json();
    } catch {
      return {
        steps: buildPlan(profile, columns),
        source: 'fallback',
        fallbackReason: 'Invalid JSON response',
      };
    }

    const validation = validateAiPlanResponse(jsonPayload, columns);
    if (!validation.valid) {
      return {
        steps: buildPlan(profile, columns),
        source: 'fallback',
        fallbackReason: validation.reason,
      };
    }

    return {
      steps: validation.steps,
      source: 'gemini',
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Network error';
    return {
      steps: buildPlan(profile, columns),
      source: 'fallback',
      fallbackReason: message,
    };
  }
}

/**
 * Function: requestAiReplanWithFallback
 * (1) What it does: Sends the failed step, claimed vs actual counts, and profile summary JSON
 *     to POST /api/replan, validates the returned corrected step, and falls back to moving
 *     drop_junk_columns before remove_duplicates if the call fails, 429s, or returns invalid data.
 * (2) What changes in the app if you edit it: Changes how the correction loop requests AI
 *     repairs and applies the deterministic junk-column ordering fallback rule.
 */
export async function requestAiReplanWithFallback(
  failedStep: PlanStep,
  claimed: number,
  actual: number,
  profile: DataProfile,
  allowedColumns: string[]
): Promise<ReplanResult> {
  const buildFallbackResult = (errorReason: string): ReplanResult => {
    if (failedStep.op === 'remove_duplicates' && profile.junkColumns.length > 0) {
      return {
        kind: 'fallback-move-junk',
        junkColumns: [...profile.junkColumns],
        reason: `Fallback (${errorReason}): moved drop_junk_columns (${profile.junkColumns.join(', ')}) before remove_duplicates.`,
      };
    }
    return {
      kind: 'unavailable',
      reason: errorReason,
    };
  };

  try {
    const response = await fetch('/api/replan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        failedStep,
        claimed,
        actual,
        profile: toProfileSummaryPayload(profile),
      }),
    });

    if (response.status === 429) {
      return buildFallbackResult('429 rate limit');
    }

    if (!response.ok) {
      return buildFallbackResult(`HTTP ${response.status}`);
    }

    let jsonPayload: unknown;
    try {
      jsonPayload = await response.json();
    } catch {
      return buildFallbackResult('Invalid JSON response');
    }

    const validation = validateSingleAiStep(jsonPayload, allowedColumns, 'Replan step');
    if (!validation.valid) {
      return buildFallbackResult(validation.reason);
    }

    return {
      kind: 'gemini-step',
      step: validation.step,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Network error';
    return buildFallbackResult(message);
  }
}

/**
 * Function: summarizePlan
 * (1) What it does: Produces a short plain-English bulleted summary (maximum 5 bullets)
 *     describing what the active cleaning plan will do.
 * (2) What changes in the app if you edit it: Changes the summary bullets rendered above the
 *     plan table in PlanList.
 */
export function summarizePlan(steps: PlanStep[]): string[] {
  if (steps.length === 0) {
    return ['No cleaning steps are needed based on the dataset profile.'];
  }
  return steps.slice(0, 5).map((step) => step.reason);
}
