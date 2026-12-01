import React from 'react';
import { Building2, Globe, Loader2, Search, Sparkles } from 'lucide-react';

const QUICK_EXAMPLES = ['Stripe', 'Linear', 'PostHog', 'Supabase', 'Vercel', 'Raycast'];

export function SearchHero({
  query,
  onQueryChange,
  onSubmit,
  isSearching,
  hasResults,
  candidates,
  activeDomain,
  onSelectCandidateDomain
}) {
  return (
    <section className={hasResults || isSearching ? 'border-b border-slate-200 bg-white py-5' : 'py-12 sm:py-16'}>
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        {!hasResults && !isSearching && (
          <div className="mb-8 text-center">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1 text-xs font-semibold text-orange-700">
              <Sparkles className="h-3.5 w-3.5" />
              Free Hunter.io Alternative · No Credits, No Sign-up, No Paid APIs
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-5xl">
              Find anyone&apos;s company email{' '}
              <span className="bg-gradient-to-r from-orange-600 to-rose-600 bg-clip-text text-transparent">
                in seconds
              </span>
            </h1>
            <p className="mx-auto mt-3 max-w-2xl text-base text-slate-600">
              Enter a company name or domain. OpenHunter resolves the company&apos;s website, crawls public pages, mines
              GitHub commits, OpenPGP keyservers, Hacker News &amp; npm, infers the company email pattern, and verifies
              mail infrastructure.
            </p>
          </div>
        )}

        <form onSubmit={onSubmit} className="mx-auto max-w-3xl">
          <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-lg shadow-slate-200/60 transition focus-within:border-orange-400 focus-within:ring-4 focus-within:ring-orange-500/10 sm:flex-row sm:items-center">
            <div className="flex flex-1 items-center gap-2.5 px-3">
              <Building2 className="h-5 w-5 shrink-0 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="Enter a company name (e.g. Stripe, Linear) or domain (e.g. vercel.com)"
                className="w-full bg-transparent py-2 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none"
                aria-label="Company name or domain"
              />
            </div>
            <button
              type="submit"
              disabled={isSearching || !query.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:from-orange-700 hover:to-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSearching ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scanning...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  Find Emails
                </>
              )}
            </button>
          </div>
        </form>

        {!hasResults && !isSearching && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500">
            <span>Try a company:</span>
            {QUICK_EXAMPLES.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => onSubmit(null, sample)}
                className="rounded-full border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700 shadow-2xs transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"
              >
                {sample}
              </button>
            ))}
          </div>
        )}

        {candidates && candidates.length > 1 && (
          <div className="mx-auto mt-3 flex max-w-3xl flex-wrap items-center gap-2 text-xs">
            <span className="font-medium text-slate-500">Matched domains:</span>
            {candidates.map((c) => {
              const isSelected = c.domain === activeDomain;
              return (
                <button
                  key={c.domain}
                  type="button"
                  disabled={isSearching}
                  onClick={() => onSelectCandidateDomain(c.domain)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium transition ${
                    isSelected
                      ? 'border-orange-500 bg-orange-50 text-orange-700'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white'
                  }`}
                >
                  <Globe className="h-3 w-3" />
                  <span>{c.name}</span>
                  <span className="font-mono text-[11px] opacity-75">({c.domain})</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
