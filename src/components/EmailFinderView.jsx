import React, { useState } from 'react';
import {
  Bookmark,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  MailSearch,
  Sparkles,
  User
} from 'lucide-react';

export function EmailFinderView({ savedEmails, onToggleSaveLead }) {
  const [fullName, setFullName] = useState('');
  const [company, setCompany] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!fullName.trim() || !company.trim()) return;
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/find-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: fullName.trim(), company: company.trim() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Email finder failed');
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleCopy(email) {
    await navigator.clipboard.writeText(email);
    setCopied(email);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="mb-8 text-center">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700 ring-1 ring-orange-200">
          <MailSearch className="h-3.5 w-3.5" />
          Single-Person Email Finder
        </div>
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
          Find a specific person&apos;s email address
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Enter their full name and company name (or domain). OpenHunter checks public OSINT sources, detects the
          company&apos;s pattern, and tests permutations with DNS MX &amp; Gravatar signals.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-4 shadow-md shadow-slate-200/50"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 sm:col-span-5">
            <User className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full name (e.g. Patrick Collison)"
              className="w-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 sm:col-span-4">
            <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              type="text"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Company or domain (e.g. Stripe)"
              className="w-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !fullName.trim() || !company.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:from-orange-700 hover:to-rose-700 disabled:opacity-50 sm:col-span-3"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <MailSearch className="h-4 w-4" />}
            {loading ? 'Finding...' : 'Find Email'}
          </button>
        </div>
      </form>

      {error && (
        <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {result && result.bestMatch && (
        <div className="mt-6 space-y-4">
          {/* Best Match */}
          <div className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-xs">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex items-center gap-4">
                {result.bestMatch.gravatarUrl ? (
                  <img
                    src={result.bestMatch.gravatarUrl}
                    alt={result.fullName}
                    className="h-12 w-12 rounded-full border border-slate-200 object-cover"
                  />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-orange-100 text-base font-bold text-orange-700">
                    {result.fullName
                      .split(/\s+/)
                      .map((p) => p[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="text-xs font-semibold tracking-wide text-emerald-700 uppercase">
                    Best Match for {result.fullName} at {result.company.name}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xl font-bold text-slate-900">{result.bestMatch.email}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(result.bestMatch.email)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {copied === result.bestMatch.email ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-emerald-50 px-3.5 py-2 text-center ring-1 ring-emerald-200">
                  <div className="text-xs text-emerald-700">Confidence</div>
                  <div className="text-lg font-bold text-emerald-900">{result.bestMatch.score}%</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onToggleSaveLead(
                      {
                        email: result.bestMatch.email,
                        fullName: result.fullName,
                        type: 'personal',
                        discoveryMethod: result.bestMatch.foundPublicly ? 'discovered' : 'pattern_inferred',
                        confidence: result.bestMatch.score,
                        statusLabel: result.bestMatch.score >= 85 ? 'Verified' : 'Likely Valid',
                        sources: result.bestMatch.sources?.length
                          ? result.bestMatch.sources
                          : [{ name: 'Email Finder', url: result.company.website, snippet: result.bestMatch.signals.join('; ') }]
                      },
                      result.company
                    )
                  }
                  className={`rounded-xl border p-2.5 ${
                    savedEmails.has(result.bestMatch.email.toLowerCase())
                      ? 'border-orange-300 bg-orange-50 text-orange-600'
                      : 'border-slate-200 text-slate-500 hover:text-slate-900'
                  }`}
                  title="Save Lead"
                >
                  <Bookmark
                    className={`h-5 w-5 ${
                      savedEmails.has(result.bestMatch.email.toLowerCase()) ? 'fill-orange-600' : ''
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
              {result.bestMatch.signals.map((sig, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  {sig}
                </span>
              ))}
            </div>
          </div>

          {/* Alternative Permutations */}
          {result.alternatives?.length > 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                  <Sparkles className="h-4 w-4 text-orange-500" />
                  Alternative Permutations Checked
                </h3>
                {result.patternInfo?.primaryDisplay && (
                  <span className="font-mono text-xs text-slate-500">
                    Detected Pattern: {result.patternInfo.primaryDisplay}
                  </span>
                )}
              </div>
              <div className="divide-y divide-slate-100">
                {result.alternatives.map((alt) => (
                  <div key={alt.email} className="flex items-center justify-between py-2.5 text-sm">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => handleCopy(alt.email)}
                        className="font-mono font-medium text-slate-800 hover:text-orange-600"
                      >
                        {alt.email}
                      </button>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500">
                        {alt.patternLabel}
                      </span>
                      {alt.hasGravatar && (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                          Gravatar
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-semibold text-slate-600">{alt.score}%</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
