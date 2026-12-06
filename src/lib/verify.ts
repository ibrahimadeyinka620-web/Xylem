/**
 * File: src/lib/verify.ts
 * (1) What it does: Evaluates each cleaning step outcome across four terminal states (VERIFIED,
 *     FAILED, SKIPPED, ERROR), tracks multi-attempt correction timelines, and defines AuditLog
 *     structures for plan versions, attempts, and rollback events.
 * (2) What changes in the app if you edit it: Changes verification logic, attempt timeline
 *     formatting, and the structure of the downloadable JSON audit log.
 */

import { OperationMeasuredResult, OperationName, PlanStep } from './operations';
import { DataProfile } from './profile';

export type StepOutcomeStatus = 'VERIFIED' | 'FAILED' | 'SKIPPED' | 'ERROR';
export type StepRunStatus = 'Pending' | 'Running' | StepOutcomeStatus;

export interface MetricComparison {
  metric: 'rowsRemoved' | 'columnsDropped' | 'cellsChanged';
  label: string;
  claimed: number;
  actual: number;
  matches: boolean;
}

export interface StepAttempt {
  attemptNumber: number;
  op: OperationName;
  outcome: StepOutcomeStatus;
  claimed: number | null;
  actual: number | null;
  rolledBack: boolean;
  reason: string;
  source: 'initial' | 'gemini-replan' | 'fallback-rule';
}

export interface StepVerification {
  stepId: string;
  op: OperationName;
  reason: string;
  outcome: StepOutcomeStatus;
  comparisons: MetricComparison[];
  attempts?: StepAttempt[];
  missingColumns?: string[];
  errorMessage?: string;
  beforeProfile: DataProfile;
  afterProfile: DataProfile;
  summary: string;
}

export interface PlanVersionRecord {
  version: number;
  timestamp: string;
  source: string;
  trigger: string;
  steps: PlanStep[];
}

export interface RollbackEventRecord {
  timestamp: string;
  stepId: string;
  attemptNumber: number;
  op: OperationName;
  claimed: number | null;
  actual: number | null;
  reason: string;
  restoredRowCount: number;
  restoredColumnCount: number;
}

export interface AuditLog {
  exportedAt: string;
  datasetName: string | null;
  planSource: string | null;
  planVersions: PlanVersionRecord[];
  attempts: Array<StepAttempt & { stepId: string; timestamp: string }>;
  rollbackEvents: RollbackEventRecord[];
  finalVerifications: StepVerification[];
}

/**
 * Function: verifyStepResult
 * (1) What it does: Compares a completed step's expected claims against measured results and returns
 *     a StepVerification marked VERIFIED or FAILED with both claimed and actual numbers preserved.
 * (2) What changes in the app if you edit it: Modifies how VERIFIED/FAILED decisions are computed
 *     and what comparison text appears in ProofReport.
 */
export function verifyStepResult(
  step: PlanStep,
  measured: OperationMeasuredResult,
  beforeProfile: DataProfile,
  afterProfile: DataProfile
): StepVerification {
  const comparisons: MetricComparison[] = [];

  if (step.expected.rowsRemoved !== undefined) {
    comparisons.push({
      metric: 'rowsRemoved',
      label: 'Rows removed',
      claimed: step.expected.rowsRemoved,
      actual: measured.rowsRemoved,
      matches: step.expected.rowsRemoved === measured.rowsRemoved,
    });
  }

  if (step.expected.columnsDropped !== undefined) {
    comparisons.push({
      metric: 'columnsDropped',
      label: 'Columns dropped',
      claimed: step.expected.columnsDropped,
      actual: measured.columnsDropped,
      matches: step.expected.columnsDropped === measured.columnsDropped,
    });
  }

  if (step.expected.cellsChanged !== undefined) {
    comparisons.push({
      metric: 'cellsChanged',
      label: 'Cells changed',
      claimed: step.expected.cellsChanged,
      actual: measured.cellsChanged,
      matches: step.expected.cellsChanged === measured.cellsChanged,
    });
  }

  if (comparisons.length === 0) {
    comparisons.push({
      metric: 'rowsRemoved',
      label: 'Rows removed',
      claimed: 0,
      actual: measured.rowsRemoved,
      matches: measured.rowsRemoved === 0,
    });
  }

  const allMatch = comparisons.every((c) => c.matches);
  const outcome: StepOutcomeStatus = allMatch ? 'VERIFIED' : 'FAILED';

  const summaryParts = comparisons.map((c) =>
    c.matches
      ? `${c.label}: claimed ${c.claimed}, actual ${c.actual}`
      : `${c.label} mismatch: claimed ${c.claimed}, actual ${c.actual}`
  );

  return {
    stepId: step.id,
    op: step.op,
    reason: step.reason,
    outcome,
    comparisons,
    beforeProfile,
    afterProfile,
    summary: summaryParts.join(' · '),
  };
}

/**
 * Function: createSkippedVerification
 * (1) What it does: Builds a SKIPPED StepVerification record naming the missing required column(s)
 *     when a step cannot execute on the current dataset schema.
 * (2) What changes in the app if you edit it: Changes how skipped steps and missing column names
 *     are reported in PlanList and ProofReport.
 */
export function createSkippedVerification(
  step: PlanStep,
  missingColumns: string[],
  profileSnapshot: DataProfile
): StepVerification {
  return {
    stepId: step.id,
    op: step.op,
    reason: step.reason,
    outcome: 'SKIPPED',
    comparisons: [],
    missingColumns,
    beforeProfile: profileSnapshot,
    afterProfile: profileSnapshot,
    summary: `Skipped — missing required column${missingColumns.length === 1 ? '' : 's'}: ${missingColumns.join(', ')}`,
  };
}

/**
 * Function: createErrorVerification
 * (1) What it does: Builds an ERROR StepVerification record capturing the thrown error message
 *     when executing a step fails unexpectedly.
 * (2) What changes in the app if you edit it: Changes how runtime operation errors are recorded
 *     and displayed in ProofReport.
 */
export function createErrorVerification(
  step: PlanStep,
  errorMessage: string,
  profileSnapshot: DataProfile
): StepVerification {
  return {
    stepId: step.id,
    op: step.op,
    reason: step.reason,
    outcome: 'ERROR',
    comparisons: [],
    errorMessage,
    beforeProfile: profileSnapshot,
    afterProfile: profileSnapshot,
    summary: `Error — ${errorMessage}`,
  };
}

/**
 * Function: formatAttemptTimeline
 * (1) What it does: Formats a list of StepAttempt objects into a single-line timeline string
 *     such as "Attempt 1: FAILED (claimed 97, actual 79) -> rolled back -> Attempt 2: VERIFIED (claimed 97, actual 97)".
 * (2) What changes in the app if you edit it: Changes how the correction loop attempt timeline
 *     is rendered in PlanList and ProofReport.
 */
export function formatAttemptTimeline(attempts: StepAttempt[]): string {
  if (attempts.length === 0) {
    return '';
  }
  return attempts
    .map((attempt) => {
      const counts =
        attempt.claimed !== null && attempt.actual !== null
          ? ` (claimed ${attempt.claimed}, actual ${attempt.actual})`
          : '';
      const base = `Attempt ${attempt.attemptNumber}: ${attempt.outcome}${counts}`;
      return attempt.rolledBack ? `${base} -> rolled back` : base;
    })
    .join(' -> ');
}
