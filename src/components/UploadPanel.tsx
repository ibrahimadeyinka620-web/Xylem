/**
 * File: src/components/UploadPanel.tsx
 * (1) What it does: Renders the CSV upload dropzone, the "Load sample dirty data (Demo only)"
 *     button, the "Demo: naive plan" simulation button, and a structured summary of the
 *     active dataset's profile and applicable materials checks.
 * (2) What changes in the app if you edit it: Changes how users upload CSV files, trigger demo
 *     or naive-loop simulations, and inspect initial profile/domain diagnostics.
 */

import React, { useRef, useState } from 'react';
import { Upload, Database, FlaskConical } from 'lucide-react';
import { MaterialsCheckReport } from '../lib/checks';
import { DataProfile } from '../lib/profile';

export interface UploadPanelProps {
  datasetName: string | null;
  demoTag: string | null;
  profile: DataProfile | null;
  checks: MaterialsCheckReport | null;
  onCsvTextLoaded: (name: string, csvText: string) => void;
  onLoadSampleData: () => void;
  onLoadNaivePlanDemo: () => void;
  disabled?: boolean;
}

/**
 * Component: UploadPanel
 * (1) What it does: Displays controls for uploading any CSV file, loading the built-in
 *     tensile-test sample ("Demo only"), or launching the "Demo: naive plan" correction-loop
 *     simulation, followed by profile metrics and domain check results.
 * (2) What changes in the app if you edit it: Modifies the dataset ingestion section, demo
 *     simulation buttons, and diagnostic summary shown before running the cleaning plan.
 */
export function UploadPanel({
  datasetName,
  demoTag,
  profile,
  checks,
  onCsvTextLoaded,
  onLoadSampleData,
  onLoadNaivePlanDemo,
  disabled = false,
}: UploadPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  /**
   * Function: readSelectedFile
   * (1) What it does: Reads a selected File object as UTF-8 text and forwards it to the parent handler.
   * (2) What changes in the app if you edit it: Alters file-type validation or error handling when
   *     a user uploads a CSV from disk.
   */
  function readSelectedFile(file: File) {
    setErrorMessage(null);
    if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
      setErrorMessage('Please select a valid .csv file.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (!content.trim()) {
        setErrorMessage('The selected CSV file is empty.');
        return;
      }
      onCsvTextLoaded(file.name, content);
    };
    reader.onerror = () => {
      setErrorMessage('Failed to read the selected CSV file.');
    };
    reader.readAsText(file);
  }

  /**
   * Function: handleFileInputChange
   * (1) What it does: Handles file selection from the hidden <input type="file"> element.
   * (2) What changes in the app if you edit it: Changes what happens when a user picks a file
   *     using the "Upload CSV" button.
   */
  function handleFileInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      readSelectedFile(file);
    }
    event.target.value = '';
  }

  /**
   * Function: handleDrop
   * (1) What it does: Handles drag-and-drop CSV file uploads onto the drop area.
   * (2) What changes in the app if you edit it: Changes drag-and-drop upload behavior.
   */
  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    const file = event.dataTransfer.files?.[0];
    if (file) {
      readSelectedFile(file);
    }
  }

  /**
   * Function: handleDragOver
   * (1) What it does: Prevents browser default navigation on dragover and highlights the dropzone.
   * (2) What changes in the app if you edit it: Changes visual drag hover feedback on UploadPanel.
   */
  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (!disabled && !isDragging) {
      setIsDragging(true);
    }
  }

  /**
   * Function: handleDragLeave
   * (1) What it does: Clears the drag-active state when the dragged file leaves the dropzone.
   * (2) What changes in the app if you edit it: Changes when the dropzone highlight turns off.
   */
  function handleDragLeave() {
    setIsDragging(false);
  }

  /**
   * Function: handleOpenFilePicker
   * (1) What it does: Programmatically opens the native file picker dialog.
   * (2) What changes in the app if you edit it: Changes how the "Upload CSV" button triggers file selection.
   */
  function handleOpenFilePicker() {
    fileInputRef.current?.click();
  }

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">1. Load Experiment CSV</h2>
          <p className="text-sm text-slate-600 mt-1">
            Upload any CSV file to auto-build a cleaning plan from its profile, or run a demo simulation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileInputChange}
            className="hidden"
            disabled={disabled}
          />
          <button
            type="button"
            onClick={handleOpenFilePicker}
            disabled={disabled}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Upload CSV
          </button>

          <button
            type="button"
            onClick={onLoadSampleData}
            disabled={disabled}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="w-4 h-4" />
            Load sample dirty data (Demo only)
          </button>

          <button
            type="button"
            onClick={onLoadNaivePlanDemo}
            disabled={disabled}
            title="Demo simulation: runs remove_duplicates first to trigger rollback and correction loop"
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-amber-900 bg-amber-50 border border-amber-300 rounded-md hover:bg-amber-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FlaskConical className="w-4 h-4" />
            Demo: naive plan
          </button>
        </div>
      </div>

      <div
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        className={`mt-4 border border-dashed rounded-md px-4 py-3 text-sm transition-colors ${
          isDragging
            ? 'border-blue-500 bg-blue-50/50 text-blue-800'
            : 'border-slate-200 bg-slate-50/60 text-slate-600'
        }`}
      >
        {datasetName ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Active dataset: <strong className="font-mono text-slate-900">{datasetName}</strong>
              {demoTag && (
                <span className="ml-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                  {demoTag}
                </span>
              )}
            </span>
            {profile && (
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {profile.rowCount} rows · {profile.columns.length} columns · {profile.blankRowCount} blank rows · {profile.junkColumns.length} junk cols · {profile.duplicateCount} duplicates
              </span>
            )}
          </div>
        ) : (
          <span>Drop any CSV file here to profile it, or choose a demo simulation above.</span>
        )}
      </div>

      {errorMessage && (
        <p className="mt-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {errorMessage}
        </p>
      )}

      {profile && checks && (
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6 pt-5 border-t border-slate-200">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Dataset Profile</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
              <div className="border border-slate-200 rounded-md px-3 py-2">
                <div className="text-xs text-slate-500">Rows</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                  {profile.rowCount}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md px-3 py-2">
                <div className="text-xs text-slate-500">Blank rows</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                  {profile.blankRowCount}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md px-3 py-2">
                <div className="text-xs text-slate-500">Junk columns</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                  {profile.junkColumns.length}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md px-3 py-2">
                <div className="text-xs text-slate-500">Null cells</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                  {profile.nullCount}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md px-3 py-2">
                <div className="text-xs text-slate-500">Duplicates</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                  {profile.duplicateCount}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md px-3 py-2">
                <div className="text-xs text-slate-500">Numeric text</div>
                <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                  {profile.numericTextCount}
                </div>
              </div>
            </div>

            <div className="text-xs text-slate-500 mb-1.5">Detected column types</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono text-slate-700">
              {profile.columns.map((col) => (
                <span key={col}>
                  {col}: <span className="text-slate-500">{profile.columnTypes[col]}</span>
                </span>
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Materials Data Checks</h3>
            {!checks.hasMatchedDomainRules ? (
              <div className="border border-slate-200 rounded-md px-4 py-6 text-sm text-slate-600 bg-slate-50/50">
                No domain rules matched this file
              </div>
            ) : (
              <dl className="divide-y divide-slate-100 border border-slate-200 rounded-md text-sm">
                {checks.negativeStrain.applicable && (
                  <div className="flex items-center justify-between px-3 py-2">
                    <dt className="text-slate-700">Negative strain</dt>
                    <dd className={`font-mono tabular-nums font-medium ${checks.negativeStrain.count > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {checks.negativeStrain.count}
                    </dd>
                  </div>
                )}
                {checks.yieldGreaterThanUts.applicable && (
                  <div className="flex items-center justify-between px-3 py-2">
                    <dt className="text-slate-700">yield_strength &gt; uts</dt>
                    <dd className={`font-mono tabular-nums font-medium ${checks.yieldGreaterThanUts.count > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {checks.yieldGreaterThanUts.count}
                    </dd>
                  </div>
                )}
                {checks.duplicateSpecimenId.applicable && (
                  <div className="flex items-center justify-between px-3 py-2">
                    <dt className="text-slate-700">Duplicate specimen_id</dt>
                    <dd className={`font-mono tabular-nums font-medium ${checks.duplicateSpecimenId.count > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {checks.duplicateSpecimenId.count}
                    </dd>
                  </div>
                )}
                {checks.numbersStoredAsText.applicable && (
                  <div className="flex items-center justify-between px-3 py-2 gap-4">
                    <dt className="text-slate-700">
                      Numbers stored as text
                      {checks.numbersStoredAsText.examples.length > 0 && (
                        <span className="text-xs font-mono text-slate-500 ml-2">
                          (e.g. {checks.numbersStoredAsText.examples.map((e) => `"${e}"`).join(', ')})
                        </span>
                      )}
                    </dt>
                    <dd className={`font-mono tabular-nums font-medium shrink-0 ${checks.numbersStoredAsText.count > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {checks.numbersStoredAsText.count}
                    </dd>
                  </div>
                )}
                {checks.stressAbove1e6.applicable && (
                  <div className="flex items-center justify-between px-3 py-2">
                    <dt className="text-slate-700">Stress &gt; 1e6 (likely Pa instead of MPa)</dt>
                    <dd className={`font-mono tabular-nums font-medium ${checks.stressAbove1e6.count > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                      {checks.stressAbove1e6.count}
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
