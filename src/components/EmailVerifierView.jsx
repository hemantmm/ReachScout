import React, { useState } from 'react';
import { CheckCircle2, Loader2, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';

function VerdictBadge({ verdict }) {
  if (verdict === 'Deliverable') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
        <CheckCircle2 className="h-3.5 w-3.5" /> {verdict}
      </span>
    );
  }
  if (verdict === 'Likely Deliverable') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 ring-1 ring-blue-200">
        <ShieldCheck className="h-3.5 w-3.5" /> {verdict}
      </span>
    );
  }
  if (verdict === 'Invalid' || verdict === 'Disposable') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
        <XCircle className="h-3.5 w-3.5" /> {verdict}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 ring-1 ring-amber-200">
      <ShieldAlert className="h-3.5 w-3.5" /> {verdict}
    </span>
  );
}

export function EmailVerifierView() {
  const [mode, setMode] = useState('single'); // single | bulk
  const [singleEmail, setSingleEmail] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [enableSmtpProbe, setEnableSmtpProbe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [singleResult, setSingleResult] = useState(null);
  const [bulkResults, setBulkResults] = useState([]);

  async function handleVerify(e) {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      if (mode === 'single') {
        setSingleResult(null);
        const res = await fetch('/api/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: singleEmail.trim(), enableSmtpProbe })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Verification failed');
        setSingleResult(data);
      } else {
        setBulkResults([]);
        const emails = bulkText
          .split(/[\n,;]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const res = await fetch('/api/verify-bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ emails, enableSmtpProbe })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Bulk verification failed');
        setBulkResults(data.results || []);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="mb-8 text-center">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
          <ShieldCheck className="h-3.5 w-3.5" />
          Free Email Verifier
        </div>
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Verify any email address</h1>
        <p className="mt-2 text-sm text-slate-600">
          Checks RFC syntax, disposable domain lists, role-based prefixes, DNS MX / SPF / DMARC records, Gravatar
          registration, and optional live SMTP port-25 handshake.
        </p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-md shadow-slate-200/50">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                mode === 'single' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Single Email
            </button>
            <button
              type="button"
              onClick={() => setMode('bulk')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                mode === 'bulk' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Bulk Verify (up to 25)
            </button>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={enableSmtpProbe}
              onChange={(e) => setEnableSmtpProbe(e.target.checked)}
              className="h-4 w-4 accent-orange-600"
            />
            Attempt live SMTP port-25 probe
          </label>
        </div>

        <form onSubmit={handleVerify} className="space-y-3">
          {mode === 'single' ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="email"
                value={singleEmail}
                onChange={(e) => setSingleEmail(e.target.value)}
                placeholder="name@company.com"
                className="flex-1 rounded-xl border border-slate-200 px-4 py-2.5 font-mono text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading || !singleEmail.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 px-6 py-2.5 text-sm font-semibold text-white hover:from-orange-700 hover:to-rose-700 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                Verify Email
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <textarea
                rows={5}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'alice@stripe.com\nbob@linear.app\nsupport@vercel.com'}
                className="w-full rounded-xl border border-slate-200 p-3 font-mono text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading || !bulkText.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 px-6 py-2.5 text-sm font-semibold text-white hover:from-orange-700 hover:to-rose-700 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                Verify Bulk List
              </button>
            </div>
          )}
        </form>
      </div>

      {error && (
        <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {mode === 'single' && singleResult && (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              {singleResult.gravatarUrl && (
                <img
                  src={singleResult.gravatarUrl}
                  alt={singleResult.email}
                  className="h-11 w-11 rounded-full border border-slate-200"
                />
              )}
              <div>
                <div className="font-mono text-lg font-bold text-slate-900">{singleResult.email}</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {singleResult.isRoleBased
                    ? `Role-based address (${singleResult.department || 'Generic'})`
                    : 'Personal-style address'}
                  {singleResult.domainInfra?.provider ? ` · ${singleResult.domainInfra.provider}` : ''}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <VerdictBadge verdict={singleResult.verdict} />
              <div className="rounded-xl bg-slate-100 px-3 py-1.5 font-mono text-sm font-bold text-slate-800">
                {singleResult.score}%
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(singleResult.checks || []).map((check) => (
              <div
                key={check.label}
                className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3"
              >
                {check.passed ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                )}
                <div>
                  <div className="text-xs font-semibold text-slate-800">{check.label}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{check.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {mode === 'bulk' && bulkResults.length > 0 && (
        <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="divide-y divide-slate-100">
            {bulkResults.map((r) => (
              <div key={r.email} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div>
                  <div className="font-mono text-sm font-semibold text-slate-900">{r.email}</div>
                  <div className="text-xs text-slate-500">
                    {r.domainInfra?.provider || 'Invalid domain'} · MX:{' '}
                    {r.domainInfra?.acceptsMail ? 'Active' : 'Missing'} · Gravatar:{' '}
                    {r.hasGravatar ? 'Yes' : 'No'}
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <VerdictBadge verdict={r.verdict} />
                  <span className="font-mono text-xs font-bold text-slate-700">{r.score}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
