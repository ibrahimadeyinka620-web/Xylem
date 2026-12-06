/**
 * File: src/components/LandingPage.tsx
 * (1) What it does: Renders the ProofClean editorial landing page that users first meet when
 *     loading the app, featuring Motion scroll choreography, animated topographic SVG backdrop,
 *     live Proof-Loop simulator, bespoke generated visuals, Dirty-vs-Cleaned CSV diff explorer,
 *     asymmetric guardrails bento grid, 4-stage workflow explorer, domain-rules switcher,
 *     audit log certificate preview, FAQ accordion, and workspace entry CTAs.
 * (2) What changes in the app if you edit it: Changes the first-impression landing experience,
 *     animations, interactive previews, visual assets, and navigation actions into the cleaner.
 */

import { useEffect, useState } from 'react';
import {
  AnimatePresence,
  motion,
  MotionConfig,
  useScroll,
  useSpring,
} from 'motion/react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';

export interface LandingPageProps {
  onOpenWorkspace: () => void;
  onStartSampleDemo: () => void;
  onStartNaiveLoopDemo: () => void;
}

interface HeroStageSpec {
  id: 'profile' | 'loop' | 'audit';
  label: string;
  headline: string;
  caption: string;
}

interface WhitelistOpSpec {
  op: string;
  metric: string;
  description: string;
}

interface WorkflowStepSpec {
  index: string;
  title: string;
  summary: string;
  detailTitle: string;
  detailLines: string[];
}

interface DiffPreviewRow {
  rowLabel: string;
  unnamedCol?: string;
  specimenId: string;
  strain: string;
  stressMpa: string;
  uts: string;
  note: string;
  highlight?: boolean;
}

interface FaqItemSpec {
  question: string;
  answer: string;
}

const METROLOGY_IMAGE_PATH = '/src/assets/images/hero_metrology_lattice_1796557561874.jpg';
const PRISM_IMAGE_PATH = '/src/assets/images/verification_prism_seal_1796557562590.jpg';

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

const HERO_STAGES: HeroStageSpec[] = [
  {
    id: 'profile',
    label: '01. Profile Only',
    headline: 'Raw CSV rows stay in the browser sandbox',
    caption: 'Only schema metadata and counts cross to /api/plan.',
  },
  {
    id: 'loop',
    label: '02. Correction Loop',
    headline: 'Attempt 1 mismatch triggers snapshot rollback',
    caption: 'Reorders drop_junk_columns before remove_duplicates on retry.',
  },
  {
    id: 'audit',
    label: '03. Signed Proof',
    headline: 'Every step verified with before/after deltas',
    caption: 'Export cleaned CSV alongside complete JSON audit log.',
  },
];

const WHITELIST_OPS: WhitelistOpSpec[] = [
  {
    op: 'remove_blank_rows',
    metric: 'rowsRemoved',
    description: 'Drops rows where every column cell is blank or null.',
  },
  {
    op: 'drop_junk_columns',
    metric: 'columnsDropped',
    description: 'Strips exported index columns such as "Unnamed: 0".',
  },
  {
    op: 'remove_duplicates',
    metric: 'rowsRemoved',
    description: 'Deduplicates by specimen_id or exact row signature.',
  },
  {
    op: 'parse_numeric',
    metric: 'cellsChanged',
    description: 'Coerces scientific notation text like "1.2e3" to numbers.',
  },
  {
    op: 'drop_rows_where',
    metric: 'rowsRemoved',
    description: 'Applies fixed named predicates (never eval or free-form code).',
  },
  {
    op: 'convert_units',
    metric: 'cellsChanged',
    description: 'Scales Pa stress values above 1e6 down to MPa.',
  },
  {
    op: 'fill_missing',
    metric: 'cellsChanged',
    description: 'Imputes remaining blank numeric cells using column mean.',
  },
];

const WORKFLOW_STEPS: WorkflowStepSpec[] = [
  {
    index: '01',
    title: 'Profile in Browser',
    summary: 'Counts rows, nulls, blank rows, junk columns, duplicates, and numeric text locally.',
    detailTitle: 'Local CSV ingestion with zero server row uploads',
    detailLines: [
      'Parsed with PapaParse while preserving scientific notation strings like "1.2e3".',
      'Blank lines and unnamed index columns ("Unnamed: 0") are flagged structurally.',
      'Case-insensitive materials checks inspect strain, stress_mpa, yield_strength, and uts.',
    ],
  },
  {
    index: '02',
    title: 'Plan & Approve',
    summary: 'Gemini plans strictly from profile counts; you approve or reject each step.',
    detailTitle: 'Strict JSON plan schema + per-step human approval',
    detailLines: [
      'POST /api/plan rejects any payload containing raw row arrays.',
      'Client validator checks every op against the whitelist and existing file columns.',
      'Automatic fallback to deterministic buildPlan() on 429 rate limits or validation failure.',
    ],
  },
  {
    index: '03',
    title: 'Verify & Roll Back',
    summary: 'Compares claimed vs. actual metrics after each pure step; rolls back on mismatch.',
    detailTitle: 'Transactional snapshot stack with max-2-retry correction',
    detailLines: [
      'Saves an immutable row and column snapshot before every approved operation.',
      'On claim mismatch, rolls back data and queries POST /api/replan or the ordering fallback.',
      'Records every attempt into a step timeline: Attempt 1 FAILED -> rolled back -> Attempt 2 VERIFIED.',
    ],
  },
  {
    index: '04',
    title: 'Export Proof',
    summary: 'Download the cleaned CSV plus a full JSON audit log of every version and attempt.',
    detailTitle: 'Reproducible evidence ready for lab notebooks and reviews',
    detailLines: [
      'Proof Report displays before/after rows, nulls, and duplicates for every step.',
      'Cleaned CSV preserves surviving columns and normalized numeric cells.',
      'Audit log JSON captures every plan version, rollback event, and plan source.',
    ],
  },
];

const DIRTY_DIFF_ROWS: DiffPreviewRow[] = [
  {
    rowLabel: 'Row 01',
    unnamedCol: '0',
    specimenId: 'SP-001',
    strain: '0.0182',
    stressMpa: '425000000',
    uts: '"1.2e3"',
    note: 'Pa unit (>1e6) + text scientific notation',
    highlight: true,
  },
  {
    rowLabel: 'Row 02',
    unnamedCol: '1',
    specimenId: 'SP-002',
    strain: '-0.0042',
    stressMpa: '412.5',
    uts: '548.0',
    note: 'Negative strain (physically invalid)',
    highlight: true,
  },
  {
    rowLabel: 'Row 03',
    unnamedCol: '(blank)',
    specimenId: '(null)',
    strain: '(null)',
    stressMpa: '(null)',
    uts: '(null)',
    note: 'Completely blank row',
    highlight: true,
  },
  {
    rowLabel: 'Row 04',
    unnamedCol: '2',
    specimenId: 'SP-001',
    strain: '0.0182',
    stressMpa: '425.0',
    uts: '1200',
    note: 'Duplicate specimen_id masked by Unnamed: 0',
    highlight: true,
  },
];

const CLEANED_DIFF_ROWS: DiffPreviewRow[] = [
  {
    rowLabel: 'Row 01',
    specimenId: 'SP-001',
    strain: '0.0182',
    stressMpa: '425.0',
    uts: '1200',
    note: 'Converted Pa -> MPa · Parsed "1.2e3" -> 1200',
  },
  {
    rowLabel: 'Row 02',
    specimenId: 'SP-004',
    strain: '0.0214',
    stressMpa: '438.2',
    uts: '574.5',
    note: 'Invalid negative-strain row dropped cleanly',
  },
  {
    rowLabel: 'Row 03',
    specimenId: 'SP-005',
    strain: '0.0240',
    stressMpa: '451.8',
    uts: '592.0',
    note: 'Blank rows and Unnamed: 0 removed',
  },
  {
    rowLabel: 'Row 04',
    specimenId: 'SP-006',
    strain: '0.0196',
    stressMpa: '419.0',
    uts: '560.4',
    note: '0 duplicates · 0 nulls · Verified',
  },
];

const FAQ_ITEMS: FaqItemSpec[] = [
  {
    question: 'Does ProofClean ever send my raw experiment CSV rows to Gemini?',
    answer:
      'No. All CSV parsing and profiling run strictly in your browser. Both /api/plan and /api/replan validate incoming JSON and reject any request containing raw row arrays or CSV text—Gemini only receives column names, inferred types, and summary counts.',
  },
  {
    question: 'What happens if the Gemini API returns a 429 rate limit or invalid JSON?',
    answer:
      'The client validates every AI response against the operation whitelist and the uploaded file columns. On any HTTP error, 429 rate limit, or validation failure, ProofClean automatically falls back to deterministic rule-based planning (buildPlan) and labels the plan source clearly.',
  },
  {
    question: 'How does the snapshot rollback and correction loop protect my data?',
    answer:
      'Every cleaning operation is pure and runs against a cloned pre-step snapshot. If the verifier detects a mismatch between claimed and actual row/cell counts, the dataset rolls back immediately to the snapshot before attempting up to 2 AI or rule-based retries.',
  },
  {
    question: 'Can I upload non-materials CSVs (sales, logs, surveys)?',
    answer:
      'Yes. Domain-specific tensile checks only activate when matching columns (case-insensitive) exist in your file; otherwise ProofClean displays "No domain rules matched this file" and still plans structural cleaning for blank rows, junk columns, duplicates, and numeric text.',
  },
];

/**
 * Component: TopographicContourBackdrop
 * (1) What it does: Renders subtle animated SVG topographic stress-strain contour lines behind the
 *     hero canvas to evoke precision materials metrology without obscuring typography.
 * (2) What changes in the app if you edit it: Alters the ambient vector linework behind the hero.
 */
function TopographicContourBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      <svg
        className="w-full h-full opacity-[0.38]"
        viewBox="0 0 1440 760"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <pattern id="swiss-grid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path d="M 48 0 L 0 0 0 48" stroke="#E2E8F0" strokeWidth="0.75" />
          </pattern>
        </defs>
        <rect width="1440" height="760" fill="url(#swiss-grid)" opacity="0.55" />

        <motion.path
          d="M -60 560 C 220 470, 420 620, 740 440 C 1020 280, 1210 340, 1510 190"
          stroke="#CBD5E1"
          strokeWidth="1.25"
          animate={{ y: [0, -8, 0] }}
          transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.path
          d="M -60 610 C 250 510, 470 650, 790 485 C 1060 340, 1250 385, 1510 245"
          stroke="#93C5FD"
          strokeWidth="1.1"
          strokeDasharray="6 6"
          animate={{ y: [0, 7, 0] }}
          transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.path
          d="M -60 660 C 290 560, 520 690, 840 535 C 1100 400, 1280 430, 1510 300"
          stroke="#E2E8F0"
          strokeWidth="1"
          animate={{ y: [0, -5, 0] }}
          transition={{ duration: 13, repeat: Infinity, ease: 'easeInOut' }}
        />
      </svg>
    </div>
  );
}

/**
 * Component: ResilientImageFrame
 * (1) What it does: Displays a generated visual asset with referrerPolicy="no-referrer" and a
 *     styled technical fallback surface if the image fails to load.
 * (2) What changes in the app if you edit it: Changes how generated illustrations degrade or frame
 *     inside the landing page showcases.
 */
function ResilientImageFrame({
  src,
  alt,
  caption,
  aspectClass,
}: {
  src: string;
  alt: string;
  caption: string;
  aspectClass: string;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div className={`relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900 ${aspectClass}`}>
      {!failed ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 text-slate-200">
          <ShieldCheck className="w-8 h-8 text-blue-400 mb-2" />
          <div className="text-sm font-medium">{alt}</div>
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/40 to-transparent px-4 py-3">
        <p className="text-xs font-mono text-slate-200">{caption}</p>
      </div>
    </div>
  );
}

/**
 * Component: HeroProofSimulator
 * (1) What it does: Renders the animated interactive Proof Loop stage in the hero right column,
 *     cycling through Profile Only, Correction Loop, and Signed Proof with clickable stage controls.
 * (2) What changes in the app if you edit it: Alters the interactive visual focal carrier in the
 *     landing page hero section.
 */
function HeroProofSimulator({
  onTryNaiveDemo,
}: {
  onTryNaiveDemo: () => void;
}) {
  const [stageIndex, setStageIndex] = useState(0);
  const [isAutoPlaying, setIsAutoPlaying] = useState(true);

  useEffect(() => {
    if (!isAutoPlaying) return undefined;
    const timer = window.setInterval(() => {
      setStageIndex((prev) => (prev + 1) % HERO_STAGES.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [isAutoPlaying]);

  const activeStage = HERO_STAGES[stageIndex];

  /**
   * Function: handleSelectStage
   * (1) What it does: Jumps directly to a chosen simulator stage and pauses auto-cycling.
   * (2) What changes in the app if you edit it: Changes click behavior on the hero stage tabs.
   */
  function handleSelectStage(index: number) {
    setStageIndex(index);
    setIsAutoPlaying(false);
  }

  /**
   * Function: handleToggleAutoPlay
   * (1) What it does: Toggles automatic cycling across the 3 hero proof stages.
   * (2) What changes in the app if you edit it: Changes the play/pause toggle in the hero card.
   */
  function handleToggleAutoPlay() {
    setIsAutoPlaying((prev) => !prev);
  }

  return (
    <div className="bg-[#090D16] text-slate-100 rounded-xl border border-slate-800 p-6 flex flex-col justify-between h-full">
      <div>
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
            <span>Verification Engine Preview</span>
          </div>
          <button
            type="button"
            onClick={handleToggleAutoPlay}
            className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-300 hover:text-white px-2.5 py-1 rounded border border-slate-800 hover:border-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {isAutoPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {isAutoPlaying ? 'Pause' : 'Auto'}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-900 rounded-lg mt-4">
          {HERO_STAGES.map((stage, idx) => {
            const isActive = idx === stageIndex;
            return (
              <button
                key={stage.id}
                type="button"
                onClick={() => handleSelectStage(idx)}
                className={`relative px-2.5 py-2 text-xs font-mono rounded-md transition-colors cursor-pointer whitespace-nowrap truncate ${
                  isActive ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="hero-stage-active-bg"
                    transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                    className="absolute inset-0 bg-slate-800 rounded-md border border-slate-700"
                  />
                )}
                <span className="relative z-10">{stage.label}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-5 min-h-[252px] flex flex-col justify-between">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeStage.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: EASE_OUT_EXPO }}
              className="space-y-4"
            >
              <div>
                <h3 className="text-base font-semibold text-white">{activeStage.headline}</h3>
                <p className="text-xs text-slate-400 mt-1">{activeStage.caption}</p>
              </div>

              {activeStage.id === 'profile' && (
                <div className="space-y-3 font-mono text-xs">
                  <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-3.5">
                    <div className="flex items-center justify-between text-slate-400 mb-2">
                      <span className="inline-flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-emerald-400" />
                        Browser Sandbox (stays local)
                      </span>
                      <span className="text-emerald-400">0 rows sent</span>
                    </div>
                    <div className="text-slate-300 space-y-1 tabular-nums">
                      <div>0, SP-001, -0.0042, 425000000, &quot;1.2e3&quot;</div>
                      <div>1, SP-002, 0.0185, 442.1, 560.4</div>
                      <div className="text-slate-500">... 138 additional rows locked locally</div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-blue-900/60 bg-blue-950/30 p-3.5">
                    <div className="text-blue-300 mb-1.5">POST /api/plan payload (JSON summary)</div>
                    <div className="text-slate-200 tabular-nums leading-relaxed">
                      {`{ rowCount: 140, blankRowCount: 79, junkColumns: ["Unnamed: 0"], duplicateCount: 18, numericTextCount: 4 }`}
                    </div>
                  </div>
                </div>
              )}

              {activeStage.id === 'loop' && (
                <div className="space-y-2.5 font-mono text-xs">
                  <div className="rounded-lg border border-red-900/70 bg-red-950/30 p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-red-300 font-semibold">
                        Attempt 1: FAILED · remove_duplicates
                      </div>
                      <div className="text-slate-300 mt-0.5 tabular-nums">
                        Claimed 97 removed / Actual 79 removed
                      </div>
                    </div>
                    <span className="text-red-300 shrink-0">Rolled back</span>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-slate-900 p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-amber-300 font-semibold">
                        Correction: moved drop_junk_columns first
                      </div>
                      <div className="text-slate-400 mt-0.5">
                        Dropped &quot;Unnamed: 0&quot; (columnsDropped: 1)
                      </div>
                    </div>
                    <span className="text-emerald-400 shrink-0">VERIFIED</span>
                  </div>

                  <div className="rounded-lg border border-emerald-900/70 bg-emerald-950/30 p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-emerald-300 font-semibold">
                        Attempt 2: VERIFIED · remove_duplicates
                      </div>
                      <div className="text-slate-200 mt-0.5 tabular-nums">
                        Claimed 97 removed / Actual 97 removed
                      </div>
                    </div>
                    <span className="text-emerald-400 shrink-0">Committed</span>
                  </div>
                </div>
              )}

              {activeStage.id === 'audit' && (
                <div className="space-y-3 font-mono text-xs">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
                      <div className="text-slate-400">Rows</div>
                      <div className="text-sm font-semibold text-white mt-1 tabular-nums">
                        140 → 42
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
                      <div className="text-slate-400">Duplicates</div>
                      <div className="text-sm font-semibold text-emerald-400 mt-1 tabular-nums">
                        18 → 0
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
                      <div className="text-slate-400">Numeric text</div>
                      <div className="text-sm font-semibold text-emerald-400 mt-1 tabular-nums">
                        4 → 0
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between text-slate-300">
                      <span>experiment_cleaned.csv</span>
                      <span className="text-emerald-400">Ready</span>
                    </div>
                    <div className="flex items-center justify-between text-slate-300">
                      <span>experiment_audit_log.json</span>
                      <span className="text-blue-400">2 plan versions · 1 rollback</span>
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <div className="pt-4 mt-4 border-t border-slate-800 flex items-center justify-between gap-4">
        <span className="text-xs text-slate-400">
          See this exact mismatch and recovery live
        </span>
        <button
          type="button"
          onClick={onTryNaiveDemo}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          Run naive loop demo
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

/**
 * Component: LandingPage
 * (1) What it does: Full editorial landing page for ProofClean presenting the hero, animated
 *     topographic backdrop, live Proof-Loop stage, generated scientific visuals, interactive
 *     Dirty-vs-Cleaned CSV diff, asymmetric guardrails bento grid, 4-stage workflow explorer,
 *     domain-rules switcher, audit certificate + FAQ section, and final conversion CTA.
 * (2) What changes in the app if you edit it: Modifies all landing page sections, animations,
 *     interactive previews, and workspace launch handlers.
 */
export function LandingPage({
  onOpenWorkspace,
  onStartSampleDemo,
  onStartNaiveLoopDemo,
}: LandingPageProps) {
  const [selectedOpIndex, setSelectedOpIndex] = useState(0);
  const [activeWorkflowIdx, setActiveWorkflowIdx] = useState(0);
  const [domainView, setDomainView] = useState<'materials' | 'universal'>('materials');
  const [loopSimState, setLoopSimState] = useState<'mismatch' | 'recovered'>('mismatch');
  const [diffMode, setDiffMode] = useState<'dirty' | 'cleaned'>('dirty');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, { stiffness: 260, damping: 32, restDelta: 0.001 });

  const selectedOp = WHITELIST_OPS[selectedOpIndex];
  const activeWorkflow = WORKFLOW_STEPS[activeWorkflowIdx];
  const activeDiffRows = diffMode === 'dirty' ? DIRTY_DIFF_ROWS : CLEANED_DIFF_ROWS;

  /**
   * Function: handleToggleFaq
   * (1) What it does: Expands or collapses an FAQ accordion entry by index.
   * (2) What changes in the app if you edit it: Changes FAQ disclosure interaction behavior.
   */
  function handleToggleFaq(index: number) {
    setOpenFaqIndex((prev) => (prev === index ? null : index));
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#FAFAFA] text-slate-900">
        {/* Strict 3-zone sticky header + scroll progress hairline */}
        <header className="sticky top-0 z-30 bg-[#FAFAFA]/90 backdrop-blur-md border-b border-slate-200">
          <div className="max-w-[1200px] mx-auto px-6 py-4 flex items-center justify-between gap-8">
            <a
              href="#top"
              className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              ProofClean
            </a>

            <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
              <a
                href="#diff-preview"
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Diff Preview
              </a>
              <a
                href="#capabilities"
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Guardrails
              </a>
              <a
                href="#correction-loop"
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Correction Loop
              </a>
              <a
                href="#materials-checks"
                className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Domain Rules
              </a>
            </nav>

            <div className="shrink-0">
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Cleaner
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <motion.div
            style={{ scaleX: smoothProgress, transformOrigin: '0% 50%' }}
            className="h-[2px] bg-blue-600 w-full"
          />
        </header>

        <main id="top">
          {/* Hero Section with Topographic SVG Backdrop */}
          <section className="relative overflow-hidden border-b border-slate-200">
            <TopographicContourBackdrop />

            <div className="relative z-10 max-w-[1200px] mx-auto px-6 pt-14 pb-20 lg:pt-20 lg:pb-24">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
                  className="lg:col-span-6 flex flex-col justify-between"
                >
                  <div>
                    <p className="text-xs font-mono text-slate-500 tracking-normal">
                      Zero-Trust CSV Cleaning · Verifiable Proof Engine
                    </p>

                    <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.4rem] font-bold tracking-tight text-slate-900 leading-[1.05] mt-4 [text-wrap:balance]">
                      Clean experiment CSVs with mathematical proof.
                    </h1>

                    <p className="text-base sm:text-lg text-slate-600 leading-relaxed mt-5 max-w-xl">
                      ProofClean profiles messy lab data in your browser, lets AI plan using only
                      column metadata—never raw rows—and verifies every claimed change against
                      immutable before-and-after snapshots.
                    </p>

                    <div className="mt-8 flex flex-wrap items-center gap-3.5">
                      <button
                        type="button"
                        onClick={onOpenWorkspace}
                        className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Launch ProofClean Workspace
                        <ArrowRight className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={onStartNaiveLoopDemo}
                        className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <FlaskConical className="w-4 h-4 text-amber-700" />
                        Try Naive Loop Demo
                      </button>
                    </div>
                  </div>

                  <div className="mt-10 pt-6 border-t border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-mono text-slate-500 tabular-nums">
                    <span>7 whitelisted operations</span>
                    <span aria-hidden="true">·</span>
                    <span>0 raw rows sent to Gemini</span>
                    <span aria-hidden="true">·</span>
                    <span>2-retry snapshot rollback</span>
                  </div>
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.5, delay: 0.08, ease: EASE_OUT_EXPO }}
                  className="lg:col-span-6"
                >
                  <HeroProofSimulator onTryNaiveDemo={onStartNaiveLoopDemo} />
                </motion.div>
              </div>
            </div>
          </section>

          {/* Editorial Metrology Strip: Generated Visual + Quantitative Anchor */}
          <section className="bg-white border-b border-slate-200 py-14">
            <div className="max-w-[1200px] mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
                className="lg:col-span-7"
              >
                <ResilientImageFrame
                  src={METROLOGY_IMAGE_PATH}
                  alt="Precision tensile-test specimen lattice inside a laboratory metrology rig"
                  caption="Materials metrology telemetry: tensile strain, stress (MPa), yield strength, and UTS"
                  aspectClass="aspect-[16/9]"
                />
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.45, delay: 0.06, ease: EASE_OUT_EXPO }}
                className="lg:col-span-5 grid grid-cols-2 gap-4"
              >
                <div className="border border-slate-200 rounded-lg p-4 bg-[#FAFAFA]">
                  <div className="text-xs font-mono text-slate-500">Wire Exposure</div>
                  <div className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    0 rows
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    Only column profiles leave the browser
                  </p>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 bg-[#FAFAFA]">
                  <div className="text-xs font-mono text-slate-500">Step Guarantee</div>
                  <div className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    100% pure
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    Pre-step snapshot saved before execution
                  </p>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 bg-[#FAFAFA]">
                  <div className="text-xs font-mono text-slate-500">Auto-Recovery</div>
                  <div className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    2 retries
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    Rolls back &amp; replans on claim mismatch
                  </p>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 bg-[#FAFAFA]">
                  <div className="text-xs font-mono text-slate-500">Audit Output</div>
                  <div className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                    CSV + JSON
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    Cleaned data plus every attempt &amp; rollback
                  </p>
                </div>
              </motion.div>
            </div>
          </section>

          {/* Interactive Dirty vs. Cleaned CSV Diff Preview */}
          <section id="diff-preview" className="bg-[#FAFAFA] border-b border-slate-200 py-20">
            <div className="max-w-[1200px] mx-auto px-6">
              <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
                <div>
                  <p className="text-xs font-mono text-slate-500">Before &amp; After Inspection</p>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 mt-2">
                    See exactly how dirty CSVs are normalized.
                  </h2>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start shrink-0">
                  <button
                    type="button"
                    onClick={() => setDiffMode('dirty')}
                    className={`relative px-3.5 py-2 text-xs font-mono rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      diffMode === 'dirty' ? 'text-slate-900 font-semibold' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {diffMode === 'dirty' && (
                      <motion.span
                        layoutId="diff-mode-bg"
                        transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                        className="absolute inset-0 bg-white rounded-md shadow-sm"
                      />
                    )}
                    <span className="relative z-10">Raw Dirty CSV</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDiffMode('cleaned')}
                    className={`relative px-3.5 py-2 text-xs font-mono rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      diffMode === 'cleaned' ? 'text-slate-900 font-semibold' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {diffMode === 'cleaned' && (
                      <motion.span
                        layoutId="diff-mode-bg"
                        transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                        className="absolute inset-0 bg-white rounded-md shadow-sm"
                      />
                    )}
                    <span className="relative z-10">Verified Cleaned CSV</span>
                  </button>
                </div>
              </div>

              <div className="mt-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span className="text-slate-700">
                    {diffMode === 'dirty'
                      ? 'Input: sample_tensile_dirty.csv (4 issues highlighted)'
                      : 'Output: sample_tensile_dirty_cleaned.csv (0 remaining issues)'}
                  </span>
                  <span className={diffMode === 'dirty' ? 'text-red-700' : 'text-emerald-700'}>
                    {diffMode === 'dirty' ? 'Unverified raw state' : 'VERIFIED · Ready for export'}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <AnimatePresence mode="wait">
                    <motion.table
                      key={diffMode}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                      className="w-full text-left border-collapse text-xs font-mono tabular-nums"
                    >
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 bg-white">
                          <th className="py-2.5 px-4">Row</th>
                          {diffMode === 'dirty' && <th className="py-2.5 px-4">Unnamed: 0</th>}
                          <th className="py-2.5 px-4">specimen_id</th>
                          <th className="py-2.5 px-4">strain</th>
                          <th className="py-2.5 px-4">stress_mpa</th>
                          <th className="py-2.5 px-4">uts</th>
                          <th className="py-2.5 px-4">Diagnostic</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {activeDiffRows.map((row) => (
                          <tr
                            key={row.rowLabel}
                            className={row.highlight ? 'bg-red-50/40' : 'bg-emerald-50/20'}
                          >
                            <td className="py-3 px-4 text-slate-500">{row.rowLabel}</td>
                            {diffMode === 'dirty' && (
                              <td className="py-3 px-4 text-amber-800">{row.unnamedCol}</td>
                            )}
                            <td className="py-3 px-4 text-slate-900 font-medium">
                              {row.specimenId}
                            </td>
                            <td
                              className={`py-3 px-4 ${
                                row.strain.startsWith('-')
                                  ? 'text-red-700 font-semibold'
                                  : 'text-slate-800'
                              }`}
                            >
                              {row.strain}
                            </td>
                            <td
                              className={`py-3 px-4 ${
                                row.stressMpa.length > 6
                                  ? 'text-red-700 font-semibold'
                                  : 'text-slate-800'
                              }`}
                            >
                              {row.stressMpa}
                            </td>
                            <td
                              className={`py-3 px-4 ${
                                row.uts.includes('"')
                                  ? 'text-amber-800 font-semibold'
                                  : 'text-slate-800'
                              }`}
                            >
                              {row.uts}
                            </td>
                            <td
                              className={`py-3 px-4 font-sans ${
                                diffMode === 'dirty' ? 'text-red-700' : 'text-emerald-800'
                              }`}
                            >
                              {row.note}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </motion.table>
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </section>

          {/* Section 2: Asymmetric Bento Grid of Core Guardrails */}
          <section id="capabilities" className="border-b border-slate-200 bg-white py-20">
            <div className="max-w-[1200px] mx-auto px-6">
              <motion.div
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
                className="max-w-2xl"
              >
                <p className="text-xs font-mono text-slate-500">Architectural Guardrails</p>
                <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 mt-2 [text-wrap:balance]">
                  Built for research data that cannot afford silent errors.
                </h2>
              </motion.div>

              <div className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Bento Card 01 (7 cols) */}
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
                  className="lg:col-span-7 border border-slate-200 rounded-xl p-6 bg-[#FAFAFA] flex flex-col justify-between"
                >
                  <div>
                    <div className="text-xs font-mono text-slate-500">01. Privacy Boundary</div>
                    <h3 className="font-display text-xl font-semibold text-slate-900 mt-1.5">
                      Profile-only AI planning
                    </h3>
                    <p className="text-sm text-slate-600 mt-2 max-w-xl">
                      Both serverless endpoints reject any payload containing raw row arrays. Gemini
                      receives strictly column names, inferred types, and anomaly counts.
                    </p>
                  </div>

                  <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 font-mono text-xs">
                    <div className="border border-slate-200 bg-white rounded-lg p-3.5">
                      <div className="text-slate-500 mb-2">Browser memory only</div>
                      <div className="text-slate-800 space-y-1 tabular-nums">
                        <div>SP-001, -0.0042, 425000000</div>
                        <div>SP-002, 0.0185, &quot;1.2e3&quot;</div>
                        <div className="text-slate-400">Blocked from /api/plan</div>
                      </div>
                    </div>
                    <div className="border border-blue-200 bg-blue-50/50 rounded-lg p-3.5">
                      <div className="text-blue-800 font-medium mb-2">Sent to Gemini</div>
                      <div className="text-slate-800 space-y-1 tabular-nums">
                        <div>columns: [5 headers]</div>
                        <div>blankRowCount: 79</div>
                        <div>duplicateCount: 18</div>
                      </div>
                    </div>
                  </div>
                </motion.div>

                {/* Bento Card 02 (5 cols) — Interactive Whitelist */}
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.4, delay: 0.06, ease: EASE_OUT_EXPO }}
                  className="lg:col-span-5 border border-slate-200 rounded-xl p-6 bg-white flex flex-col justify-between"
                >
                  <div>
                    <div className="text-xs font-mono text-slate-500">02. Execution Whitelist</div>
                    <h3 className="font-display text-xl font-semibold text-slate-900 mt-1.5">
                      Pure, bounded transformations
                    </h3>
                    <p className="text-sm text-slate-600 mt-2">
                      No generated scripts or eval. Select an operation to inspect its measured output contract.
                    </p>

                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {WHITELIST_OPS.map((item, idx) => {
                        const isSelected = idx === selectedOpIndex;
                        return (
                          <button
                            key={item.op}
                            type="button"
                            onClick={() => setSelectedOpIndex(idx)}
                            className={`px-2.5 py-1 text-xs font-mono rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                              isSelected
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            {item.op}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-5 border-t border-slate-200 pt-4">
                    <div className="flex items-center justify-between text-xs font-mono">
                      <span className="font-semibold text-slate-900">{selectedOp.op}</span>
                      <span className="text-blue-700">measures: {selectedOp.metric}</span>
                    </div>
                    <p className="text-sm text-slate-600 mt-1.5">{selectedOp.description}</p>
                  </div>
                </motion.div>

                {/* Bento Card 03 (5 cols) */}
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
                  className="lg:col-span-5 border border-slate-200 rounded-xl p-6 bg-white flex flex-col justify-between"
                >
                  <div>
                    <div className="text-xs font-mono text-slate-500">03. Explicit Verification</div>
                    <h3 className="font-display text-xl font-semibold text-slate-900 mt-1.5">
                      Four deterministic step outcomes
                    </h3>
                    <p className="text-sm text-slate-600 mt-2">
                      Every step resolves to a distinct, unambiguous state in both the plan table and Proof Report.
                    </p>
                  </div>

                  <dl className="mt-5 divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs">
                    <div className="flex items-center justify-between px-3 py-2.5 gap-3">
                      <dt className="font-mono font-semibold text-emerald-800">VERIFIED</dt>
                      <dd className="text-slate-600 text-right">Claimed metric matched actual</dd>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2.5 gap-3">
                      <dt className="font-mono font-semibold text-red-700">FAILED</dt>
                      <dd className="text-slate-600 text-right">Mismatch; shows both numbers</dd>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2.5 gap-3">
                      <dt className="font-mono font-semibold text-amber-800">SKIPPED</dt>
                      <dd className="text-slate-600 text-right">Required column missing (named)</dd>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2.5 gap-3">
                      <dt className="font-mono font-semibold text-rose-900">ERROR</dt>
                      <dd className="text-slate-600 text-right">Operation threw; message shown</dd>
                    </div>
                  </dl>
                </motion.div>

                {/* Bento Card 04 (7 cols) — Interactive Correction Loop Preview */}
                <motion.div
                  id="correction-loop"
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.4, delay: 0.06, ease: EASE_OUT_EXPO }}
                  className="lg:col-span-7 border border-slate-200 rounded-xl p-6 bg-[#090D16] text-slate-100 flex flex-col justify-between"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    <div>
                      <div className="text-xs font-mono text-slate-400">
                        04. Snapshot &amp; Self-Correction Loop
                      </div>
                      <h3 className="font-display text-xl font-semibold text-white mt-1.5">
                        Rollback on mismatch, then repair
                      </h3>
                      <p className="text-sm text-slate-400 mt-1.5 max-w-lg">
                        If a step&apos;s actual count disagrees with its claim, ProofClean restores the
                        pre-step snapshot and calls <span className="font-mono text-slate-200">/api/replan</span>{' '}
                        (or reorders junk columns automatically) up to 2 retries.
                      </p>
                    </div>

                    <div className="flex items-center gap-1 p-1 bg-slate-900 rounded-lg shrink-0 self-start">
                      <button
                        type="button"
                        onClick={() => setLoopSimState('mismatch')}
                        className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          loopSimState === 'mismatch'
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        1. Mismatch
                      </button>
                      <button
                        type="button"
                        onClick={() => setLoopSimState('recovered')}
                        className={`px-3 py-1.5 text-xs font-mono rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          loopSimState === 'recovered'
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        2. Recovered
                      </button>
                    </div>
                  </div>

                  <div className="mt-6">
                    <AnimatePresence mode="wait">
                      {loopSimState === 'mismatch' ? (
                        <motion.div
                          key="mismatch"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                          className="border border-red-900/70 bg-red-950/30 rounded-lg p-4 font-mono text-xs space-y-2"
                        >
                          <div className="flex items-center justify-between text-red-300">
                            <span>Attempt 1: remove_duplicates (naive order)</span>
                            <span className="font-semibold">FAILED</span>
                          </div>
                          <div className="text-slate-300 tabular-nums">
                            Claimed 97 rows removed · Actual 79 rows removed (&ldquo;Unnamed: 0&rdquo; masked 18 duplicates)
                          </div>
                          <div className="inline-flex items-center gap-1.5 text-amber-300 pt-1">
                            <RotateCcw className="w-3.5 h-3.5" />
                            Snapshot restored exactly to 140 rows × 5 columns
                          </div>
                        </motion.div>
                      ) : (
                        <motion.div
                          key="recovered"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                          className="border border-emerald-900/70 bg-emerald-950/30 rounded-lg p-4 font-mono text-xs space-y-2"
                        >
                          <div className="flex items-center justify-between text-emerald-300">
                            <span>Timeline: Attempt 1 FAILED -&gt; rolled back -&gt; Attempt 2 VERIFIED</span>
                            <span className="font-semibold">VERIFIED</span>
                          </div>
                          <div className="text-slate-200 tabular-nums">
                            drop_junk_columns removed &ldquo;Unnamed: 0&quot; (1) · remove_duplicates claimed 97 / actual 97
                          </div>
                          <div className="inline-flex items-center gap-1.5 text-emerald-400 pt-1">
                            <Check className="w-3.5 h-3.5" />
                            Audit log recorded Plan Version 2 and Rollback Event #1
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              </div>
            </div>
          </section>

          {/* Section 3: Interactive 4-Step Workflow */}
          <section id="how-it-works" className="border-b border-slate-200 bg-[#FAFAFA] py-20">
            <div className="max-w-[1200px] mx-auto px-6">
              <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
                <div>
                  <p className="text-xs font-mono text-slate-500">End-to-End Pipeline</p>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 mt-2">
                    Four stages from raw CSV to signed proof.
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onStartSampleDemo}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 self-start cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 text-blue-600" />
                  Run Sample Dirty Data Demo
                </button>
              </div>

              <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                <div className="lg:col-span-5 space-y-2.5">
                  {WORKFLOW_STEPS.map((step, idx) => {
                    const isActive = idx === activeWorkflowIdx;
                    return (
                      <button
                        key={step.index}
                        type="button"
                        onClick={() => setActiveWorkflowIdx(idx)}
                        className={`w-full text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-white border-slate-900'
                            : 'bg-white/60 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-baseline gap-3">
                          <span className="font-mono text-xs text-blue-600 font-semibold">
                            {step.index}.
                          </span>
                          <span className="font-display font-semibold text-base text-slate-900">
                            {step.title}
                          </span>
                        </div>
                        <p className="text-sm text-slate-600 mt-1 pl-7">{step.summary}</p>
                      </button>
                    );
                  })}
                </div>

                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-8 flex flex-col justify-between">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeWorkflow.index}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
                    >
                      <div className="text-xs font-mono text-blue-600">
                        Stage {activeWorkflow.index} of 04
                      </div>
                      <h3 className="font-display text-2xl font-bold text-slate-900 mt-2">
                        {activeWorkflow.detailTitle}
                      </h3>

                      <ul className="mt-6 space-y-3.5">
                        {activeWorkflow.detailLines.map((line, i) => (
                          <li key={i} className="flex items-start gap-3 text-sm text-slate-700">
                            <Check className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    </motion.div>
                  </AnimatePresence>

                  <div className="mt-8 pt-6 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
                    <span className="text-xs font-mono text-slate-500">
                      Outputs: cleaned.csv · audit_log.json
                    </span>
                    <button
                      type="button"
                      onClick={onOpenWorkspace}
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600 hover:text-blue-700 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Try with your own CSV
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Section 4: Materials Domain Checks vs Universal CSV Mode */}
          <section id="materials-checks" className="border-b border-slate-200 bg-white py-20">
            <div className="max-w-[1200px] mx-auto px-6">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
                <div>
                  <p className="text-xs font-mono text-slate-500">Adaptive Diagnostics</p>
                  <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 mt-2">
                    Materials checks when relevant, clean fallback everywhere else.
                  </h2>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0">
                  <button
                    type="button"
                    onClick={() => setDomainView('materials')}
                    className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      domainView === 'materials'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Tensile-Test CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => setDomainView('universal')}
                    className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      domainView === 'universal'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Any General CSV
                  </button>
                </div>
              </div>

              <div className="mt-8 border border-slate-200 rounded-xl p-6 bg-[#FAFAFA]">
                <AnimatePresence mode="wait">
                  {domainView === 'materials' ? (
                    <motion.div
                      key="materials"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4"
                    >
                      <div className="bg-white border border-slate-200 rounded-lg p-4">
                        <div className="text-xs font-mono text-slate-500">Rule 01</div>
                        <div className="text-sm font-semibold text-slate-900 mt-1">Negative strain</div>
                        <p className="text-xs text-slate-600 mt-1.5">
                          Flags rows where <span className="font-mono">strain &lt; 0</span>.
                        </p>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-lg p-4">
                        <div className="text-xs font-mono text-slate-500">Rule 02</div>
                        <div className="text-sm font-semibold text-slate-900 mt-1">Yield &gt; UTS</div>
                        <p className="text-xs text-slate-600 mt-1.5">
                          Detects impossible <span className="font-mono">yield_strength &gt; uts</span>.
                        </p>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-lg p-4">
                        <div className="text-xs font-mono text-slate-500">Rule 03</div>
                        <div className="text-sm font-semibold text-slate-900 mt-1">Duplicate IDs</div>
                        <p className="text-xs text-slate-600 mt-1.5">
                          Catches repeated <span className="font-mono">specimen_id</span> coupons.
                        </p>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-lg p-4">
                        <div className="text-xs font-mono text-slate-500">Rule 04</div>
                        <div className="text-sm font-semibold text-slate-900 mt-1">Numeric text</div>
                        <p className="text-xs text-slate-600 mt-1.5">
                          Preserves and flags strings like <span className="font-mono">&quot;1.2e3&quot;</span>.
                        </p>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-lg p-4">
                        <div className="text-xs font-mono text-slate-500">Rule 05</div>
                        <div className="text-sm font-semibold text-slate-900 mt-1">Pa vs. MPa</div>
                        <p className="text-xs text-slate-600 mt-1.5">
                          Spots <span className="font-mono">stress_mpa &gt; 1e6</span> values.
                        </p>
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="universal"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                      className="flex flex-col md:flex-row md:items-center justify-between gap-6 bg-white border border-slate-200 rounded-lg p-6"
                    >
                      <div>
                        <div className="text-xs font-mono text-slate-500">
                          Domain Check Output on Non-Materials Files
                        </div>
                        <div className="text-base font-semibold text-slate-900 mt-1">
                          &ldquo;No domain rules matched this file&rdquo;
                        </div>
                        <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
                          Instead of failing or raising false errors when tensile columns are absent,
                          ProofClean automatically skips domain checks while still planning structural
                          cleanup for blank rows, junk columns, duplicates, and numeric strings.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={onOpenWorkspace}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Upload Any CSV
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </section>

          {/* Section 5: Audit Certificate Visual + FAQ Accordion */}
          <section className="bg-[#FAFAFA] py-20">
            <div className="max-w-[1200px] mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <div className="lg:col-span-5 space-y-5">
                <ResilientImageFrame
                  src={PRISM_IMAGE_PATH}
                  alt="Geometric optical verification prism refracting cobalt and emerald light"
                  caption="Cryptographic-style audit clarity: every plan version, attempt, and rollback logged"
                  aspectClass="aspect-[4/3]"
                />

                <div className="bg-[#090D16] text-slate-200 rounded-xl border border-slate-800 p-5 font-mono text-xs">
                  <div className="text-slate-400 mb-2">audit_log.json schema excerpt</div>
                  <pre className="overflow-x-auto leading-relaxed text-slate-200 tabular-nums">
{`{
  "planSource": "Plan source: Gemini",
  "planVersions": [
    { "version": 1, "trigger": "initial_plan" },
    { "version": 2, "trigger": "moved_drop_junk_before" }
  ],
  "rollbackEvents": [
    { "stepId": "naive-step-1", "claimed": 97, "actual": 79 }
  ]
}`}
                  </pre>
                </div>
              </div>

              <div className="lg:col-span-7">
                <p className="text-xs font-mono text-slate-500">Questions &amp; Guarantees</p>
                <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 mt-2">
                  Built for reproducible verification.
                </h2>

                <div className="mt-6 divide-y divide-slate-200 border-t border-b border-slate-200">
                  {FAQ_ITEMS.map((item, idx) => {
                    const isOpen = openFaqIndex === idx;
                    return (
                      <div key={item.question} className="py-4">
                        <button
                          type="button"
                          onClick={() => handleToggleFaq(idx)}
                          className="w-full flex items-center justify-between gap-4 text-left cursor-pointer"
                        >
                          <span className="text-sm sm:text-base font-semibold text-slate-900">
                            {item.question}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>

                        <AnimatePresence initial={false}>
                          {isOpen && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                              className="overflow-hidden"
                            >
                              <p className="text-sm text-slate-600 leading-relaxed pt-2.5 pr-6">
                                {item.answer}
                              </p>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Final Conversion CTA */}
          <section className="border-t border-slate-200 bg-[#090D16] text-white py-20">
            <div className="max-w-[1200px] mx-auto px-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
              <div className="max-w-2xl">
                <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight [text-wrap:balance]">
                  Inspect every transformation before it touches your dataset.
                </h2>
                <p className="text-slate-400 text-base mt-3">
                  Upload your own CSV or launch one of our built-in simulations to watch the
                  verification and rollback engine work in real time.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3.5 shrink-0">
                <button
                  type="button"
                  onClick={onOpenWorkspace}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-slate-950 bg-white rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open ProofClean Workspace
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onStartSampleDemo}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white border border-slate-700 rounded-md hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Try Sample Data Demo
                </button>
              </div>
            </div>
          </section>
        </main>

        {/* Quiet Footer */}
        <footer className="border-t border-slate-200 bg-white py-8">
          <div className="max-w-[1200px] mx-auto px-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 text-sm text-slate-500">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-display font-bold text-slate-900">ProofClean</span>
              <span>Client-side profiling · Whitelisted ops · Verified audit logs</span>
            </div>
            <div className="flex items-center gap-6">
              <a href="#capabilities" className="hover:text-slate-900 transition-colors">
                Guardrails
              </a>
              <a href="#how-it-works" className="hover:text-slate-900 transition-colors">
                Workflow
              </a>
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="hover:text-slate-900 transition-colors cursor-pointer"
              >
                Workspace
              </button>
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
