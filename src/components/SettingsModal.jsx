import React, { useEffect, useState } from 'react';
import { KeyRound, Server, SlidersHorizontal, X } from 'lucide-react';

export function SettingsModal({ open, settings, onClose, onSave }) {
  const [githubToken, setGithubToken] = useState('');
  const [clearToken, setClearToken] = useState(false);
  const [enableSmtpProbe, setEnableSmtpProbe] = useState(false);
  const [maxCrawlPages, setMaxCrawlPages] = useState(18);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && settings) {
      setGithubToken('');
      setClearToken(false);
      setEnableSmtpProbe(Boolean(settings.enableSmtpProbe));
      setMaxCrawlPages(settings.maxCrawlPages || 18);
    }
  }, [open, settings]);

  if (!open) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        enableSmtpProbe,
        maxCrawlPages: Number(maxCrawlPages)
      };
      if (clearToken) payload.githubToken = '';
      else if (githubToken.trim()) payload.githubToken = githubToken.trim();
      await onSave(payload);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-5 w-5 text-orange-600" />
            <h2 className="text-base font-semibold text-slate-900">Discovery & Verification Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
          <div>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <KeyRound className="h-4 w-4 text-slate-500" />
              Optional Free GitHub Personal Access Token
            </label>
            <p className="mt-1 text-xs text-slate-500">
              Works out-of-the-box without a token (60 req/hr unauthenticated + Atom feed fallback). Adding a free read-only
              GitHub PAT increases quota to 5,000 req/hr for deeper commit & member mining.
            </p>
            {settings?.hasGithubToken && !clearToken ? (
              <div className="mt-2 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <span>Configured: {settings.githubTokenPreview}</span>
                <button
                  type="button"
                  onClick={() => setClearToken(true)}
                  className="font-medium text-rose-600 hover:underline"
                >
                  Remove token
                </button>
              </div>
            ) : (
              <input
                type="password"
                value={githubToken}
                onChange={(e) => setGithubToken(e.target.value)}
                placeholder="ghp_... (optional)"
                className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm text-slate-900 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
            )}
          </div>

          <div className="flex items-start justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-medium text-slate-800">
                <Server className="h-4 w-4 text-slate-500" />
                Live SMTP Port-25 Mailbox Probe
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Attempts a lightweight RCPT TO handshake on port 25. Note: most home/office ISPs block outbound port 25,
                in which case OpenHunter cleanly falls back to DNS MX + Gravatar + source verification.
              </p>
            </div>
            <input
              type="checkbox"
              checked={enableSmtpProbe}
              onChange={(e) => setEnableSmtpProbe(e.target.checked)}
              className="mt-1 h-4 w-4 accent-orange-600"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-sm font-medium text-slate-800">
              <span>Website Crawl Depth (Pages per Company)</span>
              <span className="font-mono text-orange-600">{maxCrawlPages} pages</span>
            </div>
            <input
              type="range"
              min="6"
              max="30"
              step="2"
              value={maxCrawlPages}
              onChange={(e) => setMaxCrawlPages(Number(e.target.value))}
              className="mt-2 w-full accent-orange-600"
            />
            <div className="mt-1 flex justify-between text-[11px] text-slate-400">
              <span>Faster (6 pages)</span>
              <span>Balanced (18 pages)</span>
              <span>Deep (30 pages)</span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-orange-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
