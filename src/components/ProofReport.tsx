/**
 * File: src/components/ProofReport.tsx
 * (1) What it does: Displays the step-by-step verification Proof Report showing claimed vs actual
 *     counts, attempt timelines, VERIFIED/FAILED/SKIPPED/ERROR outcomes, before/after metrics,
 *     and buttons to download both the cleaned CSV and the full JSON audit log.
 * (2) What changes in the app if you edit it: Changes how verification evidence, attempt
 *     timelines, CSV export, and JSON audit log download are presented.
 */

import { Download, FileJson } from 'lucide-react';
import { MaterialsCheckReport } from '../lib/checks';
import { formatAttemptTimeline, StepVerification } from '../lib/verify';
import { StatusBadge } from './PlanList';

export interface ProofReportProps {
  verifications: StepVerification[];
  finalChecks: MaterialsCheckReport | null;
  canDownload: boolean;
  canDownloadAuditLog: boolean;
  onDownloadCsv: () => void;
  onDownloadAuditLog: () => void;
}

/**
 * Component: ProofReport
 * (1) What it does: Renders the verification audit table comparing claimed vs actual results,
 *     correction-loop attempt timelines, and before/after metrics, plus CSV and JSON audit log downloads.
 * (2) What changes in the app if you edit it: Modifies the Proof Report layout, metric columns,
 *     and export buttons.
 */
export function ProofReport({
  verifications,
  finalChecks,
  canDownload,
  canDownloadAuditLog,
  onDownloadCsv,
  onDownloadAuditLog,
}: ProofReportProps) {
  const verifiedCount = verifications.filter((v) => v.outcome === 'VERIFIED').length;
  const failedCount = verifications.filter((v) => v.outcome === 'FAILED').length;
  const skippedCount = verifications.filter((v) => v.outcome === 'SKIPPED').length;
  const errorCount = verifications.filter((v) => v.outcome === 'ERROR').length;

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">3. Proof Report</h2>
          {verifications.length > 0 ? (
            <p className="text-sm text-slate-600 mt-1 font-mono tabular-nums">
              {verifications.length} steps · {verifiedCount} VERIFIED · {failedCount} FAILED ·{' '}
              {skippedCount} SKIPPED · {errorCount} ERROR
              {finalChecks
                ? finalChecks.hasMatchedDomainRules
                  ? ` · ${finalChecks.totalIssues} remaining domain issues`
                  : ' · No domain rules matched this file'
                : ''}
            </p>
          ) : (
            <p className="text-sm text-slate-600 mt-1">
              Run the cleaning plan to generate step-by-step claimed vs. actual verification proof.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onDownloadAuditLog}
            disabled={!canDownloadAuditLog}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileJson className="w-4 h-4" />
            Download audit log (JSON)
          </button>

          <button
            type="button"
            onClick={onDownloadCsv}
            disabled={!canDownload}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download Cleaned CSV
          </button>
        </div>
      </div>

      {verifications.length === 0 ? (
        <div className="border border-dashed border-slate-200 rounded-md px-4 py-8 text-center text-sm text-slate-500">
          No verification records yet. Load a dataset and click &ldquo;Run Cleaning Plan&rdquo;.
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200 rounded-md">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-3">Step</th>
                <th className="py-2.5 px-3">Operation</th>
                <th className="py-2.5 px-3">Verification Details &amp; Attempts</th>
                <th className="py-2.5 px-3 w-28">Status</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Rows (Before → After)</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Nulls (Before → After)</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Duplicates (Before → After)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {verifications.map((item, idx) => {
                const timeline =
                  item.attempts && item.attempts.length > 0
                    ? formatAttemptTimeline(item.attempts)
                    : null;

                return (
                  <tr key={item.stepId} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-500 align-top">
                      {String(idx + 1).padStart(2, '0')}
                    </td>
                    <td className="py-3 px-3 align-top">
                      <div className="font-mono font-medium text-slate-900">{item.op}</div>
                    </td>
                    <td className="py-3 px-3 align-top">
                      {item.outcome === 'SKIPPED' ? (
                        <div className="font-mono text-xs text-amber-800">
                          Skipped — missing required column
                          {item.missingColumns && item.missingColumns.length === 1 ? '' : 's'}:{' '}
                          {item.missingColumns?.join(', ') ?? 'unknown'}
                        </div>
                      ) : item.outcome === 'ERROR' ? (
                        <div className="font-mono text-xs text-rose-800">
                          Error — {item.errorMessage ?? 'Operation threw an unexpected error'}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {item.comparisons.map((cmp) => (
                            <div key={cmp.metric} className="font-mono tabular-nums text-xs">
                              <span className="text-slate-600">{cmp.label}: </span>
                              <span className="text-slate-900 font-medium">
                                Claimed {cmp.claimed}
                              </span>
                              <span className="text-slate-400 mx-1.5">/</span>
                              <span
                                className={`font-semibold ${
                                  cmp.matches ? 'text-emerald-700' : 'text-red-700'
                                }`}
                              >
                                Actual {cmp.actual}
                              </span>
                            </div>
                          ))}
                          {timeline && (
                            <div className="font-mono text-xs text-slate-700 pt-1">
                              {timeline}
                            </div>
                          )}
                          {item.outcome === 'FAILED' && (
                            <div className="text-xs text-red-700 pt-0.5">
                              {item.summary}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 align-top">
                      <StatusBadge status={item.outcome} />
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap align-top">
                      {item.beforeProfile.rowCount} → {item.afterProfile.rowCount}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap align-top">
                      {item.beforeProfile.nullCount} → {item.afterProfile.nullCount}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap align-top">
                      {item.beforeProfile.duplicateCount} → {item.afterProfile.duplicateCount}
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
