import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, MinusCircle } from 'lucide-react';

export function LiveProgressBar({ stageMessage, sources, isSearching }) {
  const sourceEntries = Object.entries(sources || {});
  if (!isSearching && sourceEntries.length === 0) return null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isSearching ? (
            <Loader2 className="h-4 w-4 animate-spin text-orange-600" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          )}
          <span className="text-sm font-semibold text-slate-800">
            {isSearching ? stageMessage || 'Scanning public OSINT sources...' : 'OSINT Discovery Pipeline Complete'}
          </span>
        </div>
        <span className="text-xs text-slate-500">
          Live multi-source extraction (zero paid APIs)
        </span>
      </div>

      {sourceEntries.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {sourceEntries.map(([key, src]) => {
            const isRunning = src.status === 'running';
            const isDone = src.status === 'done';
            const isSkipped = src.status === 'skipped';

            return (
              <div
                key={key}
                className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs ${
                  isDone
                    ? 'border-emerald-200/80 bg-emerald-50/40'
                    : isRunning
                      ? 'border-orange-200 bg-orange-50/40'
                      : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="mt-0.5 shrink-0">
                  {isRunning && <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600" />}
                  {isDone && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
                  {isSkipped && <MinusCircle className="h-3.5 w-3.5 text-slate-400" />}
                  {src.status === 'warning' && <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-semibold text-slate-800">{src.label}</span>
                    {typeof src.count === 'number' && src.count > 0 && (
                      <span className="rounded-full bg-white px-1.5 py-0.2 font-mono text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200">
                        {src.count}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500" title={src.detail}>
                    {src.detail}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
