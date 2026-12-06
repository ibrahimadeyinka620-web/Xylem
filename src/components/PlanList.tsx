/**
 * File: src/components/PlanList.tsx
 * (1) What it does: Renders the active cleaning plan with approve/reject checkboxes per step,
 *     Plan source label, max-5-bullet plain-English summary, status badges, and per-step
 *     correction-loop attempt timelines.
 * (2) What changes in the app if you edit it: Changes step approval checkboxes, plan source
 *     label, summary bullets, attempt timelines, and Run/Reset buttons.
 */

import { Play, RotateCcw } from 'lucide-react';
import { PlanStep } from '../lib/operations';
import { formatAttemptTimeline, StepRunStatus, StepVerification } from '../lib/verify';

export interface PlanListProps {
  steps: PlanStep[];
  statuses: Record<string, StepRunStatus>;
  approvedStepIds: Record<string, boolean>;
  verificationsByStepId: Record<string, StepVerification>;
  planSourceLabel: string | null;
  planSummaryBullets: string[];
  hasData: boolean;
  isPlanning: boolean;
  isRunning: boolean;
  hasRun: boolean;
  onToggleApprove: (stepId: string) => void;
  onRunPlan: () => void;
  onReset: () => void;
}

/**
 * Function: formatExpectedClaim
 * (1) What it does: Formats a step's expected claim object ({ rowsRemoved?, columnsDropped?, cellsChanged? })
 *     into a concise human-readable string.
 * (2) What changes in the app if you edit it: Changes how claimed outcomes appear in the
 *     PlanList table's Expected Claim column.
 */
function formatExpectedClaim(step: PlanStep): string {
  const parts: string[] = [];
  if (step.expected.rowsRemoved !== undefined) {
    parts.push(`${step.expected.rowsRemoved} rows removed`);
  }
  if (step.expected.columnsDropped !== undefined) {
    parts.push(`${step.expected.columnsDropped} columns dropped`);
  }
  if (step.expected.cellsChanged !== undefined) {
    parts.push(`${step.expected.cellsChanged} cells changed`);
  }
  return parts.length > 0 ? parts.join(', ') : 'No change';
}

/**
 * Function: formatParamsSummary
 * (1) What it does: Converts a step's params record into a compact key=value summary string.
 * (2) What changes in the app if you edit it: Changes how operation parameters are displayed
 *     under each step in the plan table.
 */
function formatParamsSummary(params: Record<string, unknown>): string {
  const entries = Object.entries(params);
  if (entries.length === 0) {
    return 'none';
  }
  return entries
    .map(([key, value]) => {
      const formattedVal = Array.isArray(value) ? value.join(', ') : String(value);
      return `${key}: ${formattedVal}`;
    })
    .join(' · ');
}

/**
 * Component: StatusBadge
 * (1) What it does: Renders a distinct, accessible text-labeled badge for Pending, Running,
 *     VERIFIED, FAILED, SKIPPED, and ERROR step states.
 * (2) What changes in the app if you edit it: Changes the badge colors and typography used
 *     to distinguish the step verification states.
 */
export function StatusBadge({ status }: { status: StepRunStatus }) {
  const styles: Record<StepRunStatus, string> = {
    Pending: 'bg-slate-100 text-slate-700 border-slate-200',
    Running: 'bg-blue-50 text-blue-800 border-blue-300',
    VERIFIED: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    FAILED: 'bg-red-50 text-red-800 border-red-300',
    SKIPPED: 'bg-amber-50 text-amber-800 border-amber-300',
    ERROR: 'bg-rose-900 text-white border-rose-900',
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 text-xs font-semibold rounded border whitespace-nowrap ${styles[status]}`}
    >
      {status}
    </span>
  );
}

/**
 * Component: PlanList
 * (1) What it does: Displays the plan source label, plain-English summary bullets, approve/reject
 *     checkboxes per step, ordered cleaning steps, attempt timelines, and Run/Reset controls.
 * (2) What changes in the app if you edit it: Alters step approval interaction, summary display,
 *     timeline rendering, and plan execution controls.
 */
export function PlanList({
  steps,
  statuses,
  approvedStepIds,
  verificationsByStepId,
  planSourceLabel,
  planSummaryBullets,
  hasData,
  isPlanning,
  isRunning,
  hasRun,
  onToggleApprove,
  onRunPlan,
  onReset,
}: PlanListProps) {
  const approvedCount = steps.filter((s) => approvedStepIds[s.id] !== false).length;

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">2. Cleaning Plan</h2>
          <p className="text-sm text-slate-600 mt-1">
            Approve or reject steps below. Run executes only approved steps with automatic rollback and retry on mismatch.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {hasRun && (
            <button
              type="button"
              onClick={onReset}
              disabled={isRunning || isPlanning}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Reset
            </button>
          )}

          <button
            type="button"
            onClick={onRunPlan}
            disabled={!hasData || isPlanning || steps.length === 0 || approvedCount === 0 || isRunning}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            {isRunning ? 'Running plan...' : `Run Cleaning Plan (${approvedCount})`}
          </button>
        </div>
      </div>

      {hasData && !isPlanning && planSourceLabel && (
        <div className="mb-4 space-y-2.5">
          <div className="text-xs font-mono text-slate-600">{planSourceLabel}</div>
          {planSummaryBullets.length > 0 && (
            <ul className="list-disc pl-5 space-y-1 text-sm text-slate-700 bg-slate-50/70 border border-slate-200 rounded-md py-3 pr-4">
              {planSummaryBullets.slice(0, 5).map((bullet, idx) => (
                <li key={idx}>{bullet}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!hasData ? (
        <div className="border border-dashed border-slate-200 rounded-md px-4 py-8 text-center text-sm text-slate-500">
          Upload a CSV file to build a cleaning plan, or choose a demo simulation above.
        </div>
      ) : isPlanning ? (
        <div className="border border-slate-200 rounded-md px-4 py-8 text-center text-sm text-slate-600">
          Generating cleaning plan from file profile summary...
        </div>
      ) : steps.length === 0 ? (
        <div className="border border-emerald-200 bg-emerald-50/40 rounded-md px-4 py-6 text-sm text-emerald-900">
          No cleaning steps required — the dataset profile found 0 blank rows, 0 junk columns, 0 duplicates, and 0 numbers stored as text.
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200 rounded-md">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-3 w-20">Approve</th>
                <th className="py-2.5 px-3 w-16">Step</th>
                <th className="py-2.5 px-3">Operation &amp; Params</th>
                <th className="py-2.5 px-3">Reason &amp; Attempt Timeline</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Expected Claim</th>
                <th className="py-2.5 px-3 w-36">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {steps.map((step, index) => {
                const status = statuses[step.id] ?? 'Pending';
                const isApproved = approvedStepIds[step.id] !== false;
                const verification = verificationsByStepId[step.id];
                const timeline =
                  verification?.attempts && verification.attempts.length > 0
                    ? formatAttemptTimeline(verification.attempts)
                    : null;

                return (
                  <tr
                    key={step.id}
                    className={`transition-colors ${
                      isApproved ? 'hover:bg-slate-50/70' : 'bg-slate-50/50 opacity-65'
                    }`}
                  >
                    <td className="py-3 px-3 align-top">
                      <input
                        type="checkbox"
                        checked={isApproved}
                        disabled={isRunning || isPlanning}
                        onChange={() => onToggleApprove(step.id)}
                        aria-label={`Approve step ${index + 1} (${step.op})`}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-500 align-top">
                      {String(index + 1).padStart(2, '0')}
                    </td>
                    <td className="py-3 px-3 align-top">
                      <div className="font-mono font-medium text-slate-900">{step.op}</div>
                      <div className="text-xs font-mono text-slate-500 mt-1 break-words max-w-xs">
                        {formatParamsSummary(step.params)}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-slate-700 align-top">
                      <div>{step.reason}</div>
                      {!isApproved && (
                        <div className="text-xs font-mono text-slate-500 mt-1">
                          Rejected — skipped by user approval
                        </div>
                      )}
                      {timeline && (
                        <div
                          className={`text-xs font-mono mt-1.5 ${
                            verification?.outcome === 'VERIFIED'
                              ? 'text-emerald-800'
                              : 'text-red-700'
                          }`}
                        >
                          {timeline}
                        </div>
                      )}
                      {verification?.outcome === 'FAILED' &&
                        !timeline &&
                        verification.comparisons.length > 0 && (
                          <div className="text-xs font-mono text-red-700 mt-1">
                            {verification.comparisons
                              .map((c) => `${c.label}: claimed ${c.claimed}, actual ${c.actual}`)
                              .join(' · ')}
                          </div>
                        )}
                      {verification?.outcome === 'SKIPPED' && verification.missingColumns && (
                        <div className="text-xs font-mono text-amber-800 mt-1">
                          Missing required column{verification.missingColumns.length === 1 ? '' : 's'}:{' '}
                          {verification.missingColumns.join(', ')}
                        </div>
                      )}
                      {verification?.outcome === 'ERROR' && verification.errorMessage && (
                        <div className="text-xs font-mono text-rose-800 mt-1">
                          {verification.errorMessage}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap align-top">
                      {formatExpectedClaim(step)}
                    </td>
                    <td className="py-3 px-3 align-top">
                      <StatusBadge status={status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
