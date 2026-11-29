"use client";
/**
 * BulkUpload.tsx — pick or drop MANY résumés at once and watch them being evaluated.
 *
 * Résumés are processed one at a time (this keeps us inside the free AI per-minute
 * limit). If the AI says "too many requests" the row shows a countdown and the
 * website retries by itself. The list can be cancelled, and failed rows retried.
 * Limits (max files per batch, max file size) come from the server so they stay in sync.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, RateLimitError, type AiStatus } from "@/lib/api";
import { Icon } from "./Icon";

type ItemState = "queued" | "working" | "waiting" | "done" | "failed" | "cancelled";

interface Item {
  id: number;
  file: File;
  state: ItemState;
  message: string;
  label?: string;
  score?: number;
  method?: "ai" | "local";
  waitUntil?: number;
  tries: number;
}

const ACCEPT = /\.(pdf|txt|md)$/i;
const DEFAULT_MAX_FILES = 25;
const DEFAULT_MAX_MB = 10;
const MAX_RATE_RETRIES = 4;
const STAGES = ["Hiding identity", "Finding evidence", "Verifying quotes", "Calculating score"];
let nextId = 1;

interface Props {
  jobId: string;
  onChanged: () => void; // called when new candidates were saved, so the list can reload
  onToast: (tone: "success" | "error", text: string) => void;
}

export function BulkUpload({ jobId, onChanged, onToast }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [stage, setStage] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const cancelled = useRef(false);

  const maxFiles = status?.max_bulk_files ?? DEFAULT_MAX_FILES;
  const maxMb = status?.max_file_mb ?? DEFAULT_MAX_MB;

  const refreshStatus = useCallback(() => {
    api.aiStatus().then(setStatus).catch(() => undefined);
  }, []);
  useEffect(refreshStatus, [refreshStatus]);

  // One shared clock drives the retry countdowns and the stage animation.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
      setStage((s) => Math.min(s + 1, STAGES.length - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const patch = (id: number, changes: Partial<Item>) =>
    setItems((list) => list.map((item) => (item.id === id ? { ...item, ...changes } : item)));

  // ---- adding files ----
  function addFiles(files: File[]) {
    if (running) return;
    const problems: string[] = [];
    setItems((current) => {
      const next = [...current.filter((i) => i.state !== "done")];
      for (const file of files) {
        if (!ACCEPT.test(file.name)) problems.push(`${file.name}: only PDF, TXT or Markdown`);
        else if (file.size > maxMb * 1024 * 1024) problems.push(`${file.name}: larger than ${maxMb} MB`);
        else if (file.size === 0) problems.push(`${file.name}: file is empty`);
        else if (next.some((i) => i.file.name === file.name && i.file.size === file.size)) problems.push(`${file.name}: already in the list`);
        else if (next.length >= maxFiles) problems.push(`${file.name}: batch is full (max ${maxFiles})`);
        else next.push({ id: nextId++, file, state: "queued", message: "Ready", tries: 0 });
      }
      return next;
    });
    if (problems.length) {
      const shown = problems.slice(0, 3).join(" • ");
      onToast("error", problems.length > 3 ? `${shown} • +${problems.length - 3} more` : shown);
    }
  }

  // ---- running the queue ----
  async function start(retryFailed = false) {
    if (running) return;
    cancelled.current = false;
    abort.current = new AbortController();
    setRunning(true);
    let saved = 0;

    const todo = items.filter((i) => i.state === "queued" || (retryFailed && (i.state === "failed" || i.state === "cancelled")));
    for (const item of todo) {
      if (cancelled.current) break;
      let tries = 0;
      while (!cancelled.current) {
        patch(item.id, { state: "working", message: "Evaluating…", tries });
        setStage(0);
        try {
          const candidate = await api.uploadResume(jobId, item.file, abort.current.signal);
          patch(item.id, {
            state: "done",
            message: candidate.scoring_method === "local" ? "Scored by keyword matching" : "Scored by AI",
            label: candidate.candidate_label,
            score: candidate.final_score,
            method: candidate.scoring_method,
          });
          saved += 1;
          if (saved % 5 === 0) onChanged();
          break;
        } catch (reason) {
          if (cancelled.current || (reason instanceof DOMException && reason.name === "AbortError")) break;
          if (reason instanceof RateLimitError && tries < MAX_RATE_RETRIES) {
            tries += 1;
            const until = Date.now() + reason.retryAfter * 1000;
            patch(item.id, { state: "waiting", waitUntil: until, message: "AI is busy — retrying automatically", tries });
            setNow(Date.now());
            while (Date.now() < until && !cancelled.current) await new Promise((r) => setTimeout(r, 500));
            continue;
          }
          patch(item.id, { state: "failed", message: reason instanceof Error ? reason.message : "Failed" });
          break;
        }
      }
    }

    if (cancelled.current) {
      setItems((list) => list.map((i) => (i.state === "queued" || i.state === "working" || i.state === "waiting" ? { ...i, state: "cancelled", message: "Cancelled" } : i)));
    }
    setRunning(false);
    abort.current = null;
    if (saved > 0) {
      onChanged();
      onToast("success", `${saved} résumé${saved === 1 ? "" : "s"} added`);
    }
    refreshStatus();
  }

  function cancel() {
    cancelled.current = true;
    abort.current?.abort();
  }

  // ---- numbers for the header ----
  const counts = useMemo(() => {
    const c = { total: items.length, done: 0, failed: 0, queued: 0 };
    for (const i of items) {
      if (i.state === "done") c.done += 1;
      else if (i.state === "failed" || i.state === "cancelled") c.failed += 1;
      else c.queued += 1;
    }
    return c;
  }, [items]);
  const finished = counts.done + counts.failed;
  const pct = counts.total ? Math.round((finished / counts.total) * 100) : 0;
  const callPct = status ? Math.min(100, Math.round((status.calls_today / Math.max(1, status.call_limit)) * 100)) : 0;
  const remaining = status ? Math.max(0, status.call_limit - status.calls_today) : null;
  const hasPending = counts.queued > 0;

  return (
    <section className="bulk">
      <div
        className={`drop ${dragging ? "is-over" : ""} ${running ? "is-busy" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          addFiles(Array.from(event.dataTransfer.files));
        }}
      >
        {!running && (
          <input
            type="file"
            multiple
            accept=".pdf,.txt,.md,application/pdf,text/plain"
            aria-label="Choose résumés"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              addFiles(files);
            }}
          />
        )}
        <span className="drop-icon"><Icon name="upload" size={22} /></span>
        <p className="drop-title">Drop many résumés here, or click to select them all at once</p>
        <p className="drop-hint">
          PDF, TXT or Markdown · up to {maxMb} MB each · up to {maxFiles} per batch. Tip: hold Ctrl/⌘ or Shift in the file picker to select several.
        </p>
      </div>

      {status && (
        <div className={`ai-meter ${status.exhausted ? "is-out" : ""}`}>
          <div className="ai-meter-top">
            <span><Icon name="sparkles" size={14} /> {status.enabled ? (status.exhausted ? "Free AI budget used up for today" : `AI scoring on · ${status.model}`) : "Local keyword scoring (no AI key set)"}</span>
            {status.enabled && <span className="num">{remaining} AI evaluations left today</span>}
          </div>
          {status.enabled && (
            <div className="meter" aria-label={`${callPct}% of today's AI budget used`}><i style={{ width: `${callPct}%` }} /></div>
          )}
          <p className="drop-hint">
            {status.exhausted || !status.enabled
              ? "Résumés are still scored — by keyword matching — and marked as such."
              : "Résumés are processed one at a time to respect the free limits. If the AI is busy, it retries on its own."}
          </p>
        </div>
      )}

      {items.length > 0 && (
        <div className="queue panel">
          <div className="queue-head">
            <div>
              <strong className="num">{counts.done}</strong> of <strong className="num">{counts.total}</strong> done
              {counts.failed > 0 && <span className="queue-fail"> · {counts.failed} need attention</span>}
            </div>
            <div className="queue-actions">
              {running ? (
                <button type="button" className="btn btn-ghost" onClick={cancel}>Cancel</button>
              ) : (
                <>
                  <button type="button" className="btn btn-ghost" onClick={() => setItems([])} disabled={running}>Clear</button>
                  {counts.failed > 0 && !hasPending && (
                    <button type="button" className="btn btn-ghost" onClick={() => start(true)}><Icon name="refresh" size={15} /> Retry failed</button>
                  )}
                  {hasPending && (
                    <button type="button" className="btn btn-primary" onClick={() => start(false)}>
                      <Icon name="sparkles" size={15} /> Evaluate {counts.queued} résumé{counts.queued === 1 ? "" : "s"}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
          <div className="meter queue-meter" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>

          <ul className="queue-list">
            {items.map((item) => {
              const seconds = item.waitUntil ? Math.max(0, Math.ceil((item.waitUntil - now) / 1000)) : 0;
              return (
                <li key={item.id} className={`q-item is-${item.state}`}>
                  <span className="q-icon">
                    {item.state === "done" ? <Icon name="check" size={15} /> : item.state === "failed" ? <Icon name="alert" size={15} /> : item.state === "working" || item.state === "waiting" ? <i className="spin" /> : <Icon name="file" size={15} />}
                  </span>
                  <div className="q-main">
                    <span className="q-name">{item.file.name}</span>
                    <span className="q-msg">
                      {item.state === "working" ? STAGES[stage] + "…" : item.state === "waiting" ? `${item.message} in ${seconds}s` : item.message}
                      {item.state === "done" && item.label ? ` · ${item.label}` : ""}
                    </span>
                  </div>
                  {item.state === "done" && <span className="q-score num">{item.score}</span>}
                  {item.state === "done" && item.method === "local" && <span className="q-tag">keyword</span>}
                  {!running && (item.state === "queued" || item.state === "failed" || item.state === "cancelled") && (
                    <button type="button" className="q-remove" aria-label={`Remove ${item.file.name}`} onClick={() => setItems((l) => l.filter((i) => i.id !== item.id))}>
                      <Icon name="x" size={14} />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
