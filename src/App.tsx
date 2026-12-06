/**
 * File: src/App.tsx
 * (1) What it does: Orchestrates the ProofClean application state, AI/fallback plan generation,
 *     naive-plan demo simulation, step approve/reject selection, snapshot-and-rollback correction
 *     loop (max 2 retries via /api/replan with fallback rule), and CSV + JSON audit log export.
 * (2) What changes in the app if you edit it: Alters plan routing, step approval behavior,
 *     rollback/retry correction loop mechanics, audit log recording, and file downloads.
 */

import { useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { LandingPage } from './components/LandingPage';
import { PlanList } from './components/PlanList';
import { ProofReport } from './components/ProofReport';
import { UploadPanel } from './components/UploadPanel';
import { runMaterialsChecks } from './lib/checks';
import {
  executeOperation,
  getMissingRequiredColumns,
  PlanStep,
} from './lib/operations';
import {
  buildNaivePlan,
  requestAiPlanWithFallback,
  requestAiReplanWithFallback,
  summarizePlan,
} from './lib/planBuilder';
import { DataRow, parseCsvText, profileDataset, serializeToCsv } from './lib/profile';
import {
  generateNaiveDemoDataset,
  generateSampleDirtyDataset,
  SAMPLE_PLAN,
} from './lib/samplePlan';
import {
  AuditLog,
  createErrorVerification,
  createSkippedVerification,
  PlanVersionRecord,
  RollbackEventRecord,
  StepAttempt,
  StepRunStatus,
  StepVerification,
  verifyStepResult,
} from './lib/verify';

const MAX_CORRECTION_RETRIES = 2;

/**
 * Function: createPendingStatuses
 * (1) What it does: Initializes a status map marking every step in a plan as "Pending".
 * (2) What changes in the app if you edit it: Changes the default status badges shown
 *     in PlanList before the cleaning plan runs or after a reset.
 */
function createPendingStatuses(steps: PlanStep[]): Record<string, StepRunStatus> {
  const map: Record<string, StepRunStatus> = {};
  for (const step of steps) {
    map[step.id] = 'Pending';
  }
  return map;
}

/**
 * Function: createDefaultApprovals
 * (1) What it does: Initializes an approval map defaulting every step checkbox to approved (true).
 * (2) What changes in the app if you edit it: Changes whether loaded plan steps start checked
 *     or unchecked for execution.
 */
function createDefaultApprovals(steps: PlanStep[]): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const step of steps) {
    map[step.id] = true;
  }
  return map;
}

/**
 * Function: cloneRows
 * (1) What it does: Creates a clean deep-ish copy of DataRow[] for step snapshots and rollbacks.
 * (2) What changes in the app if you edit it: Affects snapshot isolation when rolling back
 *     failed cleaning steps.
 */
function cloneRows(rows: DataRow[]): DataRow[] {
  return rows.map((row) => ({ ...row }));
}

/**
 * Function: waitMs
 * (1) What it does: Returns a Promise that resolves after the specified millisecond delay
 *     so Running status transitions are visible between sequential cleaning steps.
 * (2) What changes in the app if you edit it: Speeds up or slows down the visual step-by-step
 *     progression when running the cleaning plan.
 */
function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/**
 * Component: App
 * (1) What it does: Root ProofClean component managing entry view switching ('landing' vs
 *     'workspace') and orchestrating CSV profiling, AI/fallback planning, and the correction loop.
 * (2) What changes in the app if you edit it: Changes initial landing routing, workspace header
 *     navigation, plan execution, and audit log generation.
 */
export default function App() {
  const [viewMode, setViewMode] = useState<'landing' | 'workspace'>('landing');
  const [datasetName, setDatasetName] = useState<string | null>(null);
  const [demoTag, setDemoTag] = useState<string | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [initialRows, setInitialRows] = useState<DataRow[]>([]);
  const [activePlan, setActivePlan] = useState<PlanStep[]>([]);
  const [approvedStepIds, setApprovedStepIds] = useState<Record<string, boolean>>({});
  const [planSourceLabel, setPlanSourceLabel] = useState<string | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [cleanedRows, setCleanedRows] = useState<DataRow[] | null>(null);
  const [cleanedColumns, setCleanedColumns] = useState<string[]>([]);
  const [stepStatuses, setStepStatuses] = useState<Record<string, StepRunStatus>>({});
  const [verifications, setVerifications] = useState<StepVerification[]>([]);
  const [auditLog, setAuditLog] = useState<AuditLog | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);

  const runTokenRef = useRef(0);
  const planTokenRef = useRef(0);

  const initialProfile = useMemo(() => {
    if (initialRows.length === 0 && columns.length === 0) return null;
    return profileDataset(initialRows, columns);
  }, [initialRows, columns]);

  const initialChecks = useMemo(() => {
    if (initialRows.length === 0 && columns.length === 0) return null;
    return runMaterialsChecks(initialRows, columns);
  }, [initialRows, columns]);

  const finalChecks = useMemo(() => {
    if (!cleanedRows) return null;
    return runMaterialsChecks(cleanedRows, cleanedColumns);
  }, [cleanedRows, cleanedColumns]);

  const verificationsByStepId = useMemo(() => {
    const map: Record<string, StepVerification> = {};
    for (const item of verifications) {
      map[item.stepId] = item;
    }
    return map;
  }, [verifications]);

  const planSummaryBullets = useMemo(() => summarizePlan(activePlan), [activePlan]);

  /**
   * Function: resetPlanResults
   * (1) What it does: Clears prior verification records and audit logs, resets step statuses to
   *     Pending for the given plan, and cancels any in-flight plan run via runTokenRef.
   * (2) What changes in the app if you edit it: Changes what gets cleared when clicking Reset
   *     or loading a new CSV dataset.
   */
  function resetPlanResults(stepsForStatus: PlanStep[]) {
    runTokenRef.current += 1;
    setIsRunning(false);
    setCleanedRows(null);
    setCleanedColumns([]);
    setVerifications([]);
    setAuditLog(null);
    setRunError(null);
    setStepStatuses(createPendingStatuses(stepsForStatus));
  }

  /**
   * Function: handleCsvTextLoaded
   * (1) What it does: Parses uploaded CSV text, profiles it, and requests an AI cleaning plan
   *     from /api/plan using only the profile summary, falling back to buildPlan if invalid or failed.
   * (2) What changes in the app if you edit it: Alters how uploaded user CSV files request AI plans
   *     and update PlanList state.
   */
  async function handleCsvTextLoaded(name: string, csvText: string) {
    const parsed = parseCsvText(csvText);
    if (parsed.columns.length === 0 || parsed.rows.length === 0) {
      setRunError('The CSV file did not contain valid headers and data rows.');
      return;
    }

    const currentPlanToken = planTokenRef.current + 1;
    planTokenRef.current = currentPlanToken;

    const profile = profileDataset(parsed.rows, parsed.columns);

    resetPlanResults([]);
    setDatasetName(name);
    setDemoTag(null);
    setColumns(parsed.columns);
    setInitialRows(parsed.rows);
    setActivePlan([]);
    setApprovedStepIds({});
    setPlanSourceLabel(null);
    setIsPlanning(true);

    const planResult = await requestAiPlanWithFallback(profile, parsed.columns);

    if (planTokenRef.current !== currentPlanToken) {
      return;
    }

    setActivePlan(planResult.steps);
    setApprovedStepIds(createDefaultApprovals(planResult.steps));
    setStepStatuses(createPendingStatuses(planResult.steps));
    setPlanSourceLabel(
      planResult.source === 'gemini'
        ? 'Plan source: Gemini'
        : `Plan source: Fallback (${planResult.fallbackReason ?? 'Unavailable'})`
    );
    setIsPlanning(false);
  }

  /**
   * Function: handleLoadSampleData
   * (1) What it does: Loads the 60-row dirty tensile-test demo dataset and sets SAMPLE_PLAN
   *     as the active plan in Demo only mode.
   * (2) What changes in the app if you edit it: Changes what happens when the user clicks
   *     "Load sample dirty data (Demo only)".
   */
  function handleLoadSampleData() {
    planTokenRef.current += 1;
    const sample = generateSampleDirtyDataset();
    resetPlanResults(SAMPLE_PLAN);
    setIsPlanning(false);
    setDatasetName('sample_tensile_dirty.csv');
    setDemoTag('Demo only');
    setColumns(sample.columns);
    setInitialRows(sample.rows);
    setActivePlan(SAMPLE_PLAN);
    setApprovedStepIds(createDefaultApprovals(SAMPLE_PLAN));
    setPlanSourceLabel('Plan source: Demo only');
  }

  /**
   * Function: loadNaivePlanDemo
   * (1) What it does: Builds the naive simulation plan (remove_duplicates FIRST, ignoring junk
   *     columns) on the currently loaded CSV—or loads the built-in naive demo CSV when none is
   *     loaded or forceDemoDataset is true—so Attempt 1 triggers a claim mismatch, rollback, and
   *     correction loop.
   * (2) What changes in the app if you edit it: Changes how the "Demo: naive plan" simulation
   *     initializes data and steps.
   */
  function loadNaivePlanDemo(forceDemoDataset: boolean) {
    planTokenRef.current += 1;
    setIsPlanning(false);

    let targetName = datasetName;
    let targetColumns = columns;
    let targetRows = initialRows;

    if (forceDemoDataset || targetRows.length === 0 || targetColumns.length === 0) {
      const naiveDemo = generateNaiveDemoDataset();
      targetName = 'naive_loop_demo.csv';
      targetColumns = naiveDemo.columns;
      targetRows = naiveDemo.rows;
    }

    const profile = profileDataset(targetRows, targetColumns);
    const naiveSteps = buildNaivePlan(targetRows, profile, targetColumns);

    resetPlanResults(naiveSteps);
    setDatasetName(targetName);
    setDemoTag('Demo simulation');
    setColumns(targetColumns);
    setInitialRows(targetRows);
    setActivePlan(naiveSteps);
    setApprovedStepIds(createDefaultApprovals(naiveSteps));
    setPlanSourceLabel('Plan source: Demo: naive plan (demo simulation)');
  }

  /**
   * Function: handleLoadNaivePlanDemo
   * (1) What it does: Click handler for the workspace "Demo: naive plan" button, running on the
   *     active uploaded CSV or falling back to the built-in naive demo dataset.
   * (2) What changes in the app if you edit it: Alters what clicking "Demo: naive plan" inside
   *     the workspace does.
   */
  function handleLoadNaivePlanDemo() {
    loadNaivePlanDemo(false);
  }

  /**
   * Function: handleToggleApprove
   * (1) What it does: Toggles the approve/reject checkbox state for an individual plan step.
   * (2) What changes in the app if you edit it: Alters how users approve or exclude individual
   *     steps before running the cleaning plan.
   */
  function handleToggleApprove(stepId: string) {
    setApprovedStepIds((prev) => ({
      ...prev,
      [stepId]: prev[stepId] === false,
    }));
  }

  /**
   * Function: handleReset
   * (1) What it does: Resets the current activePlan execution state back to Pending without
   *     discarding the loaded dataset or step approvals.
   * (2) What changes in the app if you edit it: Changes behavior of the Reset button in PlanList.
   */
  function handleReset() {
    resetPlanResults(activePlan);
  }

  /**
   * Function: handleRunPlan
   * (1) What it does: Executes only approved steps in activePlan sequentially with pre-step
   *     snapshots, verification, automatic rollback on mismatch, /api/replan + fallback correction
   *     (max 2 retries), attempt timelines, and full AuditLog capture.
   * (2) What changes in the app if you edit it: Modifies execution semantics, rollback and retry
   *     loop logic, plan-reordering on drop_junk_columns fallback, and audit log generation.
   */
  async function handleRunPlan() {
    if (initialRows.length === 0 || activePlan.length === 0 || isRunning || isPlanning) return;

    const currentRunToken = runTokenRef.current + 1;
    runTokenRef.current = currentRunToken;

    setIsRunning(true);
    setRunError(null);
    setCleanedRows(null);
    setCleanedColumns([]);
    setVerifications([]);
    setAuditLog(null);

    let planQueue = activePlan.map((step) => ({
      ...step,
      params: { ...step.params },
      expected: { ...step.expected },
    }));
    const approvalsSnapshot = { ...approvedStepIds };

    setStepStatuses(createPendingStatuses(planQueue));

    let workingRows = cloneRows(initialRows);
    let workingColumns = [...columns];

    const collectedVerifications: StepVerification[] = [];
    const planVersions: PlanVersionRecord[] = [
      {
        version: 1,
        timestamp: new Date().toISOString(),
        source: planSourceLabel ?? 'Unknown',
        trigger: 'initial_plan',
        steps: planQueue.map((s) => ({ ...s })),
      },
    ];
    const allAuditAttempts: Array<StepAttempt & { stepId: string; timestamp: string }> = [];
    const rollbackEvents: RollbackEventRecord[] = [];

    let idx = 0;
    while (idx < planQueue.length) {
      if (runTokenRef.current !== currentRunToken) {
        return;
      }

      const step = planQueue[idx];

      // Skip unapproved (rejected) steps without executing or mutating data
      if (approvalsSnapshot[step.id] === false) {
        idx += 1;
        continue;
      }

      setStepStatuses((prev) => ({ ...prev, [step.id]: 'Running' }));
      await waitMs(150);

      if (runTokenRef.current !== currentRunToken) {
        return;
      }

      // 1. Save immutable snapshot before step runs
      let snapshotRows = cloneRows(workingRows);
      let snapshotColumns = [...workingColumns];

      const missingColumns = getMissingRequiredColumns(step, workingColumns);
      if (missingColumns.length > 0) {
        const beforeProfile = profileDataset(workingRows, workingColumns);
        const skippedVerification = createSkippedVerification(step, missingColumns, beforeProfile);
        const skippedAttempt: StepAttempt = {
          attemptNumber: 1,
          op: step.op,
          outcome: 'SKIPPED',
          claimed: null,
          actual: null,
          rolledBack: false,
          reason: skippedVerification.summary,
          source: 'initial',
        };
        skippedVerification.attempts = [skippedAttempt];
        allAuditAttempts.push({
          ...skippedAttempt,
          stepId: step.id,
          timestamp: new Date().toISOString(),
        });
        collectedVerifications.push(skippedVerification);
        setStepStatuses((prev) => ({ ...prev, [step.id]: 'SKIPPED' }));
        setVerifications([...collectedVerifications]);
        idx += 1;
        continue;
      }

      let currentStep = step;
      let attemptSource: StepAttempt['source'] = 'initial';
      let attemptNumber = 1;
      let retryCount = 0;
      const stepAttempts: StepAttempt[] = [];
      let finalized = false;

      while (!finalized) {
        if (runTokenRef.current !== currentRunToken) {
          return;
        }

        const beforeProfile = profileDataset(workingRows, workingColumns);

        try {
          const output = executeOperation(
            workingRows,
            currentStep.op,
            currentStep.params,
            workingColumns
          );
          const afterProfile = profileDataset(output.rows, output.columns);
          const verification = verifyStepResult(
            currentStep,
            output.measured,
            beforeProfile,
            afterProfile
          );

          const primaryCmp = verification.comparisons[0];
          const claimedVal = primaryCmp ? primaryCmp.claimed : null;
          const actualVal = primaryCmp ? primaryCmp.actual : null;

          if (verification.outcome === 'VERIFIED') {
            // Commit pure operation output
            workingRows = output.rows;
            workingColumns = output.columns;

            const verifiedAttempt: StepAttempt = {
              attemptNumber,
              op: currentStep.op,
              outcome: 'VERIFIED',
              claimed: claimedVal,
              actual: actualVal,
              rolledBack: false,
              reason: currentStep.reason,
              source: attemptSource,
            };
            stepAttempts.push(verifiedAttempt);
            allAuditAttempts.push({
              ...verifiedAttempt,
              stepId: step.id,
              timestamp: new Date().toISOString(),
            });

            verification.attempts = [...stepAttempts];
            collectedVerifications.push(verification);
            setStepStatuses((prev) => ({ ...prev, [step.id]: 'VERIFIED' }));
            setVerifications([...collectedVerifications]);
            finalized = true;
            break;
          }

          // Mismatch: 2a) ROLL BACK to exact snapshot
          workingRows = cloneRows(snapshotRows);
          workingColumns = [...snapshotColumns];

          const failedAttempt: StepAttempt = {
            attemptNumber,
            op: currentStep.op,
            outcome: 'FAILED',
            claimed: claimedVal,
            actual: actualVal,
            rolledBack: true,
            reason: currentStep.reason,
            source: attemptSource,
          };
          stepAttempts.push(failedAttempt);
          allAuditAttempts.push({
            ...failedAttempt,
            stepId: step.id,
            timestamp: new Date().toISOString(),
          });
          rollbackEvents.push({
            timestamp: new Date().toISOString(),
            stepId: step.id,
            attemptNumber,
            op: currentStep.op,
            claimed: claimedVal,
            actual: actualVal,
            reason: `Claimed ${claimedVal}, actual ${actualVal} — rolled back to snapshot`,
            restoredRowCount: snapshotRows.length,
            restoredColumnCount: snapshotColumns.length,
          });

          // 2e) Check retry limit (max 2 retries)
          if (retryCount >= MAX_CORRECTION_RETRIES) {
            verification.attempts = [...stepAttempts];
            verification.afterProfile = beforeProfile;
            verification.summary = `Failed after ${MAX_CORRECTION_RETRIES} retries; kept rolled-back data (${verification.summary}).`;
            collectedVerifications.push(verification);
            setStepStatuses((prev) => ({ ...prev, [step.id]: 'FAILED' }));
            setVerifications([...collectedVerifications]);
            finalized = true;
            break;
          }

          // 2b) Call POST /api/replan with profile summary only (never raw rows)
          retryCount += 1;
          const replanResult = await requestAiReplanWithFallback(
            currentStep,
            claimedVal ?? 0,
            actualVal ?? 0,
            beforeProfile,
            workingColumns
          );

          if (runTokenRef.current !== currentRunToken) {
            return;
          }

          // Handle moving drop_junk_columns before remove_duplicates (either from Gemini or fallback rule)
          const isMoveDropJunkBefore =
            replanResult.kind === 'fallback-move-junk' ||
            (replanResult.kind === 'gemini-step' &&
              replanResult.step.op === 'drop_junk_columns' &&
              currentStep.op === 'remove_duplicates');

          if (isMoveDropJunkBefore) {
            const dropJunkStep: PlanStep =
              replanResult.kind === 'gemini-step'
                ? { ...replanResult.step, id: `replan-drop-junk-${retryCount}` }
                : {
                    id: `replan-drop-junk-${retryCount}`,
                    op: 'drop_junk_columns',
                    params: { columns: [...replanResult.junkColumns] },
                    reason: replanResult.reason,
                    expected: { columnsDropped: replanResult.junkColumns.length },
                  };

            // Remove any duplicate later drop_junk_columns step from the queue and place before current step
            const remainingTail = planQueue
              .slice(idx + 1)
              .filter((later) => later.op !== 'drop_junk_columns');
            planQueue = [...planQueue.slice(0, idx), dropJunkStep, currentStep, ...remainingTail];
            approvalsSnapshot[dropJunkStep.id] = true;

            planVersions.push({
              version: planVersions.length + 1,
              timestamp: new Date().toISOString(),
              source:
                replanResult.kind === 'gemini-step'
                  ? 'Correction loop (Gemini replan)'
                  : 'Correction loop (Fallback rule)',
              trigger: `moved_drop_junk_before_${currentStep.id}_attempt_${attemptNumber}`,
              steps: planQueue.map((s) => ({ ...s })),
            });

            setActivePlan([...planQueue]);

            // Execute the prerequisite drop_junk_columns step and record its verification
            const dropBeforeProfile = profileDataset(workingRows, workingColumns);
            const dropOut = executeOperation(
              workingRows,
              dropJunkStep.op,
              dropJunkStep.params,
              workingColumns
            );
            const dropAfterProfile = profileDataset(dropOut.rows, dropOut.columns);
            const dropVerify = verifyStepResult(
              dropJunkStep,
              dropOut.measured,
              dropBeforeProfile,
              dropAfterProfile
            );
            const dropCmp = dropVerify.comparisons[0];
            const dropAttempt: StepAttempt = {
              attemptNumber: 1,
              op: dropJunkStep.op,
              outcome: dropVerify.outcome,
              claimed: dropCmp ? dropCmp.claimed : null,
              actual: dropCmp ? dropCmp.actual : null,
              rolledBack: false,
              reason: dropJunkStep.reason,
              source: replanResult.kind === 'gemini-step' ? 'gemini-replan' : 'fallback-rule',
            };
            dropVerify.attempts = [dropAttempt];
            allAuditAttempts.push({
              ...dropAttempt,
              stepId: dropJunkStep.id,
              timestamp: new Date().toISOString(),
            });

            if (dropVerify.outcome === 'VERIFIED') {
              workingRows = dropOut.rows;
              workingColumns = dropOut.columns;
              snapshotRows = cloneRows(workingRows);
              snapshotColumns = [...workingColumns];
            }

            collectedVerifications.push(dropVerify);
            setStepStatuses((prev) => ({
              ...prev,
              [dropJunkStep.id]: dropVerify.outcome,
              [step.id]: 'Running',
            }));
            setVerifications([...collectedVerifications]);

            // Advance queue index past the newly inserted dropJunkStep and retry currentStep
            idx += 1;
            attemptSource =
              replanResult.kind === 'gemini-step' ? 'gemini-replan' : 'fallback-rule';
            attemptNumber += 1;
            continue;
          }

          if (replanResult.kind === 'gemini-step') {
            currentStep = {
              ...replanResult.step,
              id: currentStep.id,
            };
            attemptSource = 'gemini-replan';

            planQueue = [
              ...planQueue.slice(0, idx),
              currentStep,
              ...planQueue.slice(idx + 1),
            ];
            planVersions.push({
              version: planVersions.length + 1,
              timestamp: new Date().toISOString(),
              source: 'Correction loop (Gemini replan)',
              trigger: `replaced_${currentStep.id}_after_attempt_${attemptNumber}`,
              steps: planQueue.map((s) => ({ ...s })),
            });
            setActivePlan([...planQueue]);

            attemptNumber += 1;
            continue;
          }

          // Replan unavailable and no fallback rule matched: keep rolled-back snapshot and mark FAILED
          verification.attempts = [...stepAttempts];
          verification.afterProfile = beforeProfile;
          verification.summary = `Rolled back after Attempt ${attemptNumber} (${verification.summary}). Replan unavailable: ${replanResult.reason}`;
          collectedVerifications.push(verification);
          setStepStatuses((prev) => ({ ...prev, [step.id]: 'FAILED' }));
          setVerifications([...collectedVerifications]);
          finalized = true;
          break;
        } catch (error) {
          // Operation threw: roll back to snapshot and record ERROR
          workingRows = cloneRows(snapshotRows);
          workingColumns = [...snapshotColumns];

          const message =
            error instanceof Error ? error.message : 'Unexpected error while running operation.';
          const errorVerification = createErrorVerification(currentStep, message, beforeProfile);
          const errAttempt: StepAttempt = {
            attemptNumber,
            op: currentStep.op,
            outcome: 'ERROR',
            claimed: null,
            actual: null,
            rolledBack: true,
            reason: message,
            source: attemptSource,
          };
          stepAttempts.push(errAttempt);
          errorVerification.attempts = [...stepAttempts];
          allAuditAttempts.push({
            ...errAttempt,
            stepId: step.id,
            timestamp: new Date().toISOString(),
          });
          rollbackEvents.push({
            timestamp: new Date().toISOString(),
            stepId: step.id,
            attemptNumber,
            op: currentStep.op,
            claimed: null,
            actual: null,
            reason: `Operation threw (${message}) — rolled back to snapshot`,
            restoredRowCount: snapshotRows.length,
            restoredColumnCount: snapshotColumns.length,
          });

          collectedVerifications.push(errorVerification);
          setStepStatuses((prev) => ({ ...prev, [step.id]: 'ERROR' }));
          setVerifications([...collectedVerifications]);
          finalized = true;
          break;
        }
      }

      idx += 1;
    }

    if (runTokenRef.current === currentRunToken) {
      setCleanedRows(workingRows);
      setCleanedColumns(workingColumns);
      setAuditLog({
        exportedAt: new Date().toISOString(),
        datasetName,
        planSource: planSourceLabel,
        planVersions,
        attempts: allAuditAttempts,
        rollbackEvents,
        finalVerifications: [...collectedVerifications],
      });
      setIsRunning(false);
    }
  }

  /**
   * Function: handleDownloadCsv
   * (1) What it does: Serializes the cleaned dataset using surviving columns and triggers a CSV download.
   * (2) What changes in the app if you edit it: Changes the exported filename or serialization
   *     behavior when clicking "Download Cleaned CSV".
   */
  function handleDownloadCsv() {
    if (!cleanedRows || cleanedColumns.length === 0) return;

    const csvOutput = serializeToCsv(cleanedColumns, cleanedRows);
    const blob = new Blob([csvOutput], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const baseName = datasetName ? datasetName.replace(/\.csv$/i, '') : 'experiment_data';

    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${baseName}_cleaned.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  /**
   * Function: handleDownloadAuditLog
   * (1) What it does: Exports the complete AuditLog JSON (every plan version, every attempt,
   *     claimed vs actual numbers, rollback events, and plan source) as a downloadable file.
   * (2) What changes in the app if you edit it: Changes the exported audit log filename or JSON
   *     serialization when clicking "Download audit log (JSON)".
   */
  function handleDownloadAuditLog() {
    if (!auditLog) return;

    const payload = {
      ...auditLog,
      exportedAt: new Date().toISOString(),
    };
    const jsonOutput = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonOutput], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const baseName = datasetName ? datasetName.replace(/\.csv$/i, '') : 'experiment_data';

    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${baseName}_audit_log.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  /**
   * Function: handleOpenWorkspace
   * (1) What it does: Switches the active view from the landing page to the interactive
   *     ProofClean workspace and scrolls to the top of the page.
   * (2) What changes in the app if you edit it: Alters navigation when clicking primary launch
   *     CTAs on the landing page.
   */
  function handleOpenWorkspace() {
    setViewMode('workspace');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /**
   * Function: handleStartSampleFromLanding
   * (1) What it does: Loads the 60-row dirty tensile-test demo dataset and navigates directly
   *     into the ProofClean workspace.
   * (2) What changes in the app if you edit it: Changes what happens when clicking the sample
   *     demo action from the landing page.
   */
  function handleStartSampleFromLanding() {
    handleLoadSampleData();
    setViewMode('workspace');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /**
   * Function: handleStartNaiveFromLanding
   * (1) What it does: Loads the naive-plan self-healing loop simulation dataset and navigates
   *     directly into the ProofClean workspace.
   * (2) What changes in the app if you edit it: Changes what happens when clicking the naive
   *     correction-loop demo CTA from the landing page.
   */
  function handleStartNaiveFromLanding() {
    loadNaivePlanDemo(true);
    setViewMode('workspace');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  /**
   * Function: handleReturnToLanding
   * (1) What it does: Returns the user from the ProofClean workspace back to the landing page
   *     overview without discarding loaded workspace state.
   * (2) What changes in the app if you edit it: Changes the behavior of the "Back to Overview"
   *     button in the workspace header.
   */
  function handleReturnToLanding() {
    setViewMode('landing');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  if (viewMode === 'landing') {
    return (
      <LandingPage
        onOpenWorkspace={handleOpenWorkspace}
        onStartSampleDemo={handleStartSampleFromLanding}
        onStartNaiveLoopDemo={handleStartNaiveFromLanding}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={handleReturnToLanding}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 px-2.5 py-1.5 rounded-md border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Overview
            </button>
            <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              ProofClean
            </span>
          </div>
          <span className="text-sm text-slate-500 hidden sm:inline">
            Verifiable experiment CSV cleaning
          </span>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8 space-y-6">
        {runError && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-md px-4 py-3 text-sm">
            {runError}
          </div>
        )}

        <UploadPanel
          datasetName={datasetName}
          demoTag={demoTag}
          profile={initialProfile}
          checks={initialChecks}
          onCsvTextLoaded={handleCsvTextLoaded}
          onLoadSampleData={handleLoadSampleData}
          onLoadNaivePlanDemo={handleLoadNaivePlanDemo}
          disabled={isRunning || isPlanning}
        />

        <PlanList
          steps={activePlan}
          statuses={stepStatuses}
          approvedStepIds={approvedStepIds}
          verificationsByStepId={verificationsByStepId}
          planSourceLabel={planSourceLabel}
          planSummaryBullets={planSummaryBullets}
          hasData={initialRows.length > 0}
          isPlanning={isPlanning}
          isRunning={isRunning}
          hasRun={verifications.length > 0}
          onToggleApprove={handleToggleApprove}
          onRunPlan={handleRunPlan}
          onReset={handleReset}
        />

        <ProofReport
          verifications={verifications}
          finalChecks={finalChecks}
          canDownload={cleanedRows !== null && !isRunning && !isPlanning}
          canDownloadAuditLog={auditLog !== null && !isRunning && !isPlanning}
          onDownloadCsv={handleDownloadCsv}
          onDownloadAuditLog={handleDownloadAuditLog}
        />
      </main>
    </div>
  );
}
