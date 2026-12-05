/**
 * File: src/lib/planBuilder.ts
 * (1) What it does: Builds a dynamic cleaning plan from an uploaded dataset's profile and column
 *     list, emitting steps only for problems the profile actually found and deriving expected counts
 *     solely from profile metrics.
 * (2) What changes in the app if you edit it: Changes which steps are generated for uploaded CSVs,
 *     the execution order (blank rows -> junk columns -> duplicates -> parse_numeric), and the
 *     claimed expected numbers passed to the verifier.
 */

import { PlanStep } from './operations';
import { DataProfile, findColumnByNameInsensitive, isJunkColumnName } from './profile';

/**
 * Function: buildPlan
 * (1) What it does: Inspects DataProfile counts and columns to construct an ordered PlanStep[]
 *     covering blank rows, junk columns, duplicates, and numeric text without executing any
 *     operations ahead of time.
 * (2) What changes in the app if you edit it: Alters the steps generated for every user-uploaded CSV
 *     file in PlanList and the claims checked by ProofReport.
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
      reason: `Convert ${profile.numericTextCount} number${profile.numericTextCount === 1 ? '' : 's'} stored as text (e.g., scientific notation) into numeric values.`,
      expected: { cellsChanged: profile.numericTextCount },
    });
  }

  return steps;
}
