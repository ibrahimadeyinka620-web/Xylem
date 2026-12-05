/**
 * File: src/App.tsx
 * (1) What it does: Orchestrates the ProofClean application state, requesting an AI-generated
 *     cleaning plan from /api/plan (using only the profile summary) with validated fallback to
 *     buildPlan for uploaded CSVs, while preserving samplePlan for the "Demo only" sample dataset.
 * (2) What changes in the app if you edit it: Alters plan loading, source labeling,
 *     step execution flow, and CSV download behavior.
 */

import { useMemo, useRef, useState } from 'react';
import { PlanList } from './components/PlanList';
import { ProofReport } from './components/ProofReport';
import { UploadPanel } from './components/UploadPanel';
import { runMaterialsChecks } from './lib/checks';
import {
  executeOperation,
  getMissingRequiredColumns,
  PlanStep,
} from './lib/operations';
import { requestAiPlanWithFallback, summarizePlan } from './lib/planBuilder';
import { DataRow, parseCsvText, profileDataset, serializeToCsv } from './lib/profile';
import { generateSampleDirtyDataset, SAMPLE_PLAN } from './lib/samplePlan';
import {
  createErrorVerification,
  createSkippedVerification,
  StepRunStatus,
  StepVerification,
  verifyStepResult,
} from './lib/verify';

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
 * (1) What it does: Root ProofClean component rendering the header and the three workflow
 *     sections (UploadPanel, PlanList, ProofReport).
 * (2) What changes in the app if you edit it: Changes the top-level layout, AI/fallback plan
 *     routing, or end-to-end execution flow of the cleaning and verification pipeline.
 */
export default function App() {
  const [datasetName, setDatasetName] = useState<string | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [columns, setColumns] = useState<string[]>([]);
  const [initialRows, setInitialRows] = useState<DataRow[]>([]);
  const [activePlan, setActivePlan] = useState<PlanStep[]>([]);
  const [planSourceLabel, setPlanSourceLabel] = useState<string | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [cleanedRows, setCleanedRows] = useState<DataRow[] | null>(null);
  const [cleanedColumns, setCleanedColumns] = useState<string[]>([]);
  const [stepStatuses, setStepStatuses] = useState<Record<string, StepRunStatus>>({});
  const [verifications, setVerifications] = useState<StepVerification[]>([]);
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
   * (1) What it does: Clears prior verification records, resets step statuses to Pending for
   *     the given plan, and cancels any in-flight plan run via runTokenRef.
   * (2) What changes in the app if you edit it: Changes what gets cleared when clicking Reset
   *     or loading a new CSV dataset.
   */
  function resetPlanResults(stepsForStatus: PlanStep[]) {
    runTokenRef.current += 1;
    setIsRunning(false);
    setCleanedRows(null);
    setCleanedColumns([]);
    setVerifications([]);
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
    setIsDemoMode(false);
    setColumns(parsed.columns);
    setInitialRows(parsed.rows);
    setActivePlan([]);
    setPlanSourceLabel(null);
    setIsPlanning(true);

    const planResult = await requestAiPlanWithFallback(profile, parsed.columns);

    if (planTokenRef.current !== currentPlanToken) {
      return;
    }

    setActivePlan(planResult.steps);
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
    setIsDemoMode(true);
    setColumns(sample.columns);
    setInitialRows(sample.rows);
    setActivePlan(SAMPLE_PLAN);
    setPlanSourceLabel('Plan source: Demo only');
  }

  /**
   * Function: handleReset
   * (1) What it does: Resets the current activePlan execution state back to Pending without
   *     discarding the loaded dataset.
   * (2) What changes in the app if you edit it: Changes behavior of the Reset button in PlanList.
   */
  function handleReset() {
    resetPlanResults(activePlan);
  }

  /**
   * Function: handleRunPlan
   * (1) What it does: Executes activePlan step by step, checking required columns (marking SKIPPED
   *     if missing), catching operation errors (marking ERROR), and verifying claims (VERIFIED/FAILED).
   * (2) What changes in the app if you edit it: Modifies step execution order, SKIPPED/ERROR
   *     handling, and how verification results accumulate in ProofReport.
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
    setStepStatuses(createPendingStatuses(activePlan));

    let workingRows = initialRows.map((row) => ({ ...row }));
    let workingColumns = [...columns];
    const collectedVerifications: StepVerification[] = [];

    for (const step of activePlan) {
      if (runTokenRef.current !== currentRunToken) {
        return;
      }

      setStepStatuses((prev) => ({ ...prev, [step.id]: 'Running' }));
      await waitMs(150);

      if (runTokenRef.current !== currentRunToken) {
        return;
      }

      const beforeProfile = profileDataset(workingRows, workingColumns);
      const missingColumns = getMissingRequiredColumns(step, workingColumns);

      if (missingColumns.length > 0) {
        const skippedVerification = createSkippedVerification(step, missingColumns, beforeProfile);
        collectedVerifications.push(skippedVerification);
        setStepStatuses((prev) => ({ ...prev, [step.id]: 'SKIPPED' }));
        setVerifications([...collectedVerifications]);
        continue;
      }

      try {
        const output = executeOperation(workingRows, step.op, step.params, workingColumns);
        workingRows = output.rows;
        workingColumns = output.columns;
        const afterProfile = profileDataset(workingRows, workingColumns);
        const verification = verifyStepResult(step, output.measured, beforeProfile, afterProfile);

        collectedVerifications.push(verification);
        setStepStatuses((prev) => ({ ...prev, [step.id]: verification.outcome }));
        setVerifications([...collectedVerifications]);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unexpected error while running operation.';
        const errorVerification = createErrorVerification(step, message, beforeProfile);

        collectedVerifications.push(errorVerification);
        setStepStatuses((prev) => ({ ...prev, [step.id]: 'ERROR' }));
        setVerifications([...collectedVerifications]);
      }
    }

    if (runTokenRef.current === currentRunToken) {
      setCleanedRows(workingRows);
      setCleanedColumns(workingColumns);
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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            ProofClean
          </span>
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
          isDemoMode={isDemoMode}
          profile={initialProfile}
          checks={initialChecks}
          onCsvTextLoaded={handleCsvTextLoaded}
          onLoadSampleData={handleLoadSampleData}
          disabled={isRunning || isPlanning}
        />

        <PlanList
          steps={activePlan}
          statuses={stepStatuses}
          verificationsByStepId={verificationsByStepId}
          planSourceLabel={planSourceLabel}
          planSummaryBullets={planSummaryBullets}
          hasData={initialRows.length > 0}
          isPlanning={isPlanning}
          isRunning={isRunning}
          hasRun={verifications.length > 0}
          onRunPlan={handleRunPlan}
          onReset={handleReset}
        />

        <ProofReport
          verifications={verifications}
          finalChecks={finalChecks}
          canDownload={cleanedRows !== null && !isRunning && !isPlanning}
          onDownloadCsv={handleDownloadCsv}
        />
      </main>
    </div>
  );
}
