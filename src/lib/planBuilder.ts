/**
 * File: src/lib/planBuilder.ts
 * (1) What it does: Builds deterministic fallback cleaning plans from a dataset profile, calls
 *     the /api/plan Gemini endpoint with profile-only JSON, validates AI responses against the
 *     whitelist and actual columns (falling back on error/429/invalid output), and formats
 *     a max-5-bullet plain-English summary.
 * (2) What changes in the app if you edit it: Alters fallback step generation, AI response
 *     validation strictness, fallback trigger conditions, and the summary bullets above the plan.
 */

import { OperationName, PlanStep, StepExpected } from './operations';
import { DataProfile, findColumnByNameInsensitive, isJunkColumnName } from './profile';

export const AI_PLANNER_WHITELIST: ReadonlySet<OperationName> = new Set<OperationName>([
  'remove_blank_rows',
  'drop_junk_columns',
  'remove_duplicates',
  'parse_numeric',
]);

export type AiPlanValidationResult =
  | { valid: true; steps: PlanStep[] }
  | { valid: false; reason: string };

export interface PlanGenerationResult {
  steps: PlanStep[];
  source: 'gemini' | 'fallback';
  fallbackReason?: string;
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
 * Function: validateAiPlanResponse
 * (1) What it does: Validates an untrusted JSON payload from /api/plan, verifying it is an array
 *     of steps whose operations are in AI_PLANNER_WHITELIST, whose referenced columns exist in
 *     allowedColumns, and whose expected counts are valid non-negative integers.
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

  const columnSet = new Set(allowedColumns);
  const seenIds = new Set<string>();
  const validatedSteps: PlanStep[] = [];

  for (let i = 0; i < payload.length; i += 1) {
    const rawStep = payload[i];
    if (!rawStep || typeof rawStep !== 'object' || Array.isArray(rawStep)) {
      return { valid: false, reason: `Step ${i + 1} is not an object` };
    }

    const stepObj = rawStep as Record<string, unknown>;

    if (typeof stepObj.id !== 'string' || stepObj.id.trim() === '') {
      return { valid: false, reason: `Step ${i + 1} is missing a valid id` };
    }
    const id = stepObj.id.trim();
    if (seenIds.has(id)) {
      return { valid: false, reason: `Duplicate step id "${id}"` };
    }
    seenIds.add(id);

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

    validatedSteps.push({
      id,
      op,
      params: cleanParams,
      reason,
      expected,
    });
  }

  return { valid: true, steps: validatedSteps };
}

/**
 * Function: requestAiPlanWithFallback
 * (1) What it does: Sends ONLY the dataset profile summary JSON to POST /api/plan, validates
 *     Gemini's JSON plan, and transparently falls back to buildPlan() on HTTP errors, 429 rate
 *     limits, JSON parse failures, or validation failures.
 * (2) What changes in the app if you edit it: Changes how uploaded CSVs request an AI plan
 *     and what fallback reason string is displayed in PlanList.
 */
export async function requestAiPlanWithFallback(
  profile: DataProfile,
  columns: string[]
): Promise<PlanGenerationResult> {
  // Construct a strict profile-only payload; never send raw CSV rows.
  const profileSummary = {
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
