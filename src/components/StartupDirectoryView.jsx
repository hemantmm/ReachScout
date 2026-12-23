import React, { useEffect, useState } from 'react';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileJson,
  Filter,
  Globe,
  LayoutGrid,
  List,
  Loader2,
  MailSearch,
  MapPin,
  Radio,
  RotateCcw,
  Search,
  Send,
  Sparkles
} from 'lucide-react';
import { exportCompaniesToCsv, exportCompaniesToJson } from '../utils/export.js';

const STAGE_STYLES = {
  'newly-founded': {
    badge: 'bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200',
    activePill: 'border-fuchsia-500 bg-fuchsia-50 text-fuchsia-800',
    dot: 'bg-fuchsia-500'
  },
  'pre-seed': {
    badge: 'bg-violet-50 text-violet-700 ring-violet-200',
    activePill: 'border-violet-500 bg-violet-50 text-violet-800',
    dot: 'bg-violet-500'
  },
  seed: {
    badge: 'bg-sky-50 text-sky-700 ring-sky-200',
    activePill: 'border-sky-500 bg-sky-50 text-sky-800',
    dot: 'bg-sky-500'
  },
  'series-a': {
    badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    activePill: 'border-emerald-500 bg-emerald-50 text-emerald-800',
    dot: 'bg-emerald-500'
  },
  'series-b': {
    badge: 'bg-amber-50 text-amber-700 ring-amber-200',
    activePill: 'border-amber-500 bg-amber-50 text-amber-800',
    dot: 'bg-amber-500'
  },
  growth: {
    badge: 'bg-orange-50 text-orange-700 ring-orange-200',
    activePill: 'border-orange-500 bg-orange-50 text-orange-800',
    dot: 'bg-orange-500'
  },
  established: {
    badge: 'bg-slate-100 text-slate-700 ring-slate-200',
    activePill: 'border-slate-700 bg-slate-900 text-white',
    dot: 'bg-slate-600'
  }
};

function CompanyLogo({ company }) {
  const [failed, setFailed] = useState(false);
  const initials = (company.name || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  if (!company.domain || failed) {
    return (
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-gradient-to-br from-slate-100 to-slate-200 text-xs font-bold text-slate-700">
        {initials}
      </div>
    );
  }

  return (
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(company.domain)}&sz=128`}
      alt={`${company.name} logo`}
      onError={() => setFailed(true)}
      className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1.5"
    />
  );
}

export function StartupDirectoryView({ onDiscoverCompany, onDraftColdEmail }) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedStage, setSelectedStage] = useState('all');
  const [selectedState, setSelectedState] = useState('all');
  const [selectedRegion, setSelectedRegion] = useState('all');
  const [selectedIndustry, setSelectedIndustry] = useState('all');
  const [sortBy, setSortBy] = useState('stage');
  const [includeLive, setIncludeLive] = useState(false);
  const [viewMode, setViewMode] = useState('table');
  const [page, setPage] = useState(1);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 220);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({
          q: debouncedQuery,
          stage: selectedStage,
          state: selectedState,
          region: selectedRegion,
          industry: selectedIndustry,
          sort: sortBy,
          page: String(page),
          limit: '40',
          includeLive: includeLive ? '1' : '0'
        });
        const res = await fetch(`/api/startups?${params.toString()}`);
        if (!res.ok) throw new Error(`Failed to fetch US companies (${res.status})`);
        const json = await res.json();
        if (!cancelled) {
          setData(json);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || 'Unable to load US companies directory.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, selectedStage, selectedState, selectedRegion, selectedIndustry, sortBy, page, includeLive]);

  const companies = data?.companies || [];
  const facets = data?.facets || { stages: [], states: [], regions: [], industries: [] };
  const totalMatching = data?.total || 0;
  const totalPages = data?.totalPages || 1;
  const allStageTotal = facets.stages.reduce((sum, s) => sum + s.count, 0);

  const hasActiveFilters =
    Boolean(query.trim()) ||
    selectedStage !== 'all' ||
    selectedState !== 'all' ||
    selectedRegion !== 'all' ||
    selectedIndustry !== 'all';

  function resetFilters() {
    setQuery('');
    setDebouncedQuery('');
    setSelectedStage('all');
    setSelectedState('all');
    setSelectedRegion('all');
    setSelectedIndustry('all');
    setSortBy('stage');
    setPage(1);
  }

  async function handleExport(format) {
    setExporting(true);
    try {
      const params = new URLSearchParams({
        q: debouncedQuery,
        stage: selectedStage,
        state: selectedState,
        region: selectedRegion,
        industry: selectedIndustry,
        sort: sortBy,
        limit: 'all',
        includeLive: includeLive ? '1' : '0'
      });
      const res = await fetch(`/api/startups?${params.toString()}`);
      const json = await res.json();
      const rows = json.companies || [];
      const slug = selectedStage === 'all' ? 'all-stages' : selectedStage;
      if (format === 'csv') {
        exportCompaniesToCsv(rows, `open-hunter-us-companies-${slug}`);
      } else {
        exportCompaniesToJson(
          rows,
          {
            q: debouncedQuery,
            stage: selectedStage,
            state: selectedState,
            region: selectedRegion,
            industry: selectedIndustry,
            includeLive
          },
          `open-hunter-us-companies-${slug}`
        );
      }
    } finally {
      setExporting(false);
    }
  }

  const activeStageObj = facets.stages.find((s) => s.id === selectedStage);

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      {/* Header Banner */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700">
              <Sparkles className="h-3.5 w-3.5" />
              United States Company Directory · Every Stage of Growth
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              US Startups &amp; Companies{' '}
              <span className="bg-gradient-to-r from-orange-600 to-rose-600 bg-clip-text text-transparent">
                Directory
              </span>
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm text-slate-600">
              Explore US companies across every growth stage — from newly founded &amp; pre-seed startups to seed,
              Series A, Series B, late-stage unicorns, and established public enterprises. Click{' '}
              <strong className="font-semibold text-slate-800">Find Emails</strong> on any company to run live OSINT
              contact discovery.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIncludeLive((v) => !v)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                includeLive
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-800 shadow-2xs'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white'
              }`}
              title="Query live free Y Combinator US startups, SEC EDGAR (10,000+ US companies), Hacker News Launch/Show HN, and Reddit r/startups & r/SaaS"
            >
              <Radio className={`h-3.5 w-3.5 ${includeLive ? 'animate-pulse text-emerald-600' : 'text-slate-400'}`} />
              <span>{includeLive ? 'Live YC + SEC + HN + Reddit On' : 'Include Live YC + SEC + HN + Reddit'}</span>
            </button>

            <button
              type="button"
              disabled={exporting || totalMatching === 0}
              onClick={() => handleExport('csv')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>

            <button
              type="button"
              disabled={exporting || totalMatching === 0}
              onClick={() => handleExport('json')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <FileJson className="h-3.5 w-3.5" />
              JSON
            </button>
          </div>
        </div>

        {/* Live Registry Status Strip */}
        {includeLive && data?.live?.enabled && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <span className="font-semibold text-slate-700">Live US Registries:</span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium">
              YC Directory:{' '}
              {data.live.yc?.status === 'ok'
                ? `${data.live.yc.totalAvailable.toLocaleString()} US startups (+${data.live.yc.matched})`
                : data.live.yc?.status}
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium">
              SEC EDGAR:{' '}
              {data.live.sec?.status === 'ok'
                ? `${data.live.sec.totalAvailable.toLocaleString()} US entities (+${data.live.sec.matched})`
                : data.live.sec?.status}
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium">
              Hacker News:{' '}
              {data.live.hn?.status === 'ok'
                ? `+${data.live.hn.matched} launches`
                : data.live.hn?.status}
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium">
              Reddit:{' '}
              {data.live.reddit?.status === 'ok'
                ? `+${data.live.reddit.matched} launches`
                : data.live.reddit?.status}
            </span>
          </div>
        )}
      </section>

      {/* Growth Stage Filter Strip */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            <Filter className="h-3.5 w-3.5 text-orange-600" />
            Filter by Growth Stage
          </div>
          {activeStageObj && (
            <span className="hidden text-xs text-slate-500 sm:inline">{activeStageObj.description}</span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedStage('all');
              setPage(1);
            }}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              selectedStage === 'all'
                ? 'border-orange-500 bg-orange-50 text-orange-800 shadow-2xs'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white'
            }`}
          >
            <span>All Stages</span>
            <span className="rounded-full bg-white/90 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 ring-1 ring-slate-200">
              {allStageTotal}
            </span>
          </button>

          {facets.stages.map((st) => {
            const style = STAGE_STYLES[st.id] || STAGE_STYLES.established;
            const isActive = selectedStage === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  setSelectedStage(st.id);
                  setPage(1);
                }}
                title={st.description}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  isActive
                    ? style.activePill
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${style.dot}`} />
                <span>{st.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] ${
                    isActive && st.id === 'established'
                      ? 'bg-slate-700 text-slate-100'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {st.count}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Search & Attribute Filters */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search company, domain, city, ticker, AI..."
              aria-label="Search US companies"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-400 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={selectedRegion}
              onChange={(e) => {
                setSelectedRegion(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by US region"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-orange-400 focus:outline-none"
            >
              <option value="all">All US Regions</option>
              {facets.regions.map((r) => (
                <option key={r.name} value={r.name}>
                  {r.name} ({r.count})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={selectedState}
              onChange={(e) => {
                setSelectedState(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by US state"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-orange-400 focus:outline-none"
            >
              <option value="all">All US States</option>
              {facets.states.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name} ({s.code}) · {s.count}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={selectedIndustry}
              onChange={(e) => {
                setSelectedIndustry(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by industry"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-orange-400 focus:outline-none"
            >
              <option value="all">All Industries</option>
              {facets.industries.map((ind) => (
                <option key={ind.name} value={ind.name}>
                  {ind.name} ({ind.count})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
              aria-label="Sort companies"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-orange-400 focus:outline-none"
            >
              <option value="stage">Stage: Early → Established</option>
              <option value="stage_desc">Stage: Established → Early</option>
              <option value="name">Name (A → Z)</option>
              <option value="founded_desc">Founded (Newest)</option>
              <option value="founded_asc">Founded (Oldest)</option>
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span>
              Showing <strong className="font-semibold text-slate-800">{companies.length}</strong> of{' '}
              <strong className="font-semibold text-slate-800">{totalMatching.toLocaleString()}</strong> matching US
              companies
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 font-medium text-slate-700 hover:bg-slate-200"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                viewMode === 'table' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                viewMode === 'cards' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Cards
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
          <strong className="font-semibold">Directory Error: </strong>
          {error}
        </div>
      )}

      {/* Results Area */}
      {loading && companies.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-16 text-slate-500 shadow-xs">
          <Loader2 className="h-7 w-7 animate-spin text-orange-600" />
          <p className="mt-3 text-sm font-medium">Loading US companies directory...</p>
        </div>
      ) : companies.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center shadow-xs">
          <Building2 className="mx-auto h-9 w-9 text-slate-300" />
          <p className="mt-3 text-base font-semibold text-slate-800">No matching US companies found</p>
          <p className="mt-1 text-sm text-slate-500">
            Try clearing filters or enabling Live SEC + HN Registries to search 10,000+ US companies.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Filters
          </button>
        </div>
      ) : viewMode === 'table' ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="px-5 py-3.5">Company</th>
                  <th className="px-4 py-3.5">Growth Stage</th>
                  <th className="px-4 py-3.5">Industry</th>
                  <th className="px-4 py-3.5">US Location</th>
                  <th className="px-4 py-3.5">Founded / Size</th>
                  <th className="px-5 py-3.5 text-right">Email OSINT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {companies.map((c) => {
                  const stageStyle = STAGE_STYLES[c.stage] || STAGE_STYLES.established;
                  return (
                    <tr key={c.id} className="transition hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <div className="flex items-start gap-3">
                          <CompanyLogo company={c} />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-slate-900">{c.name}</span>
                              {c.domain ? (
                                <a
                                  href={c.website}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 hover:bg-orange-50 hover:text-orange-700"
                                >
                                  {c.domain}
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              ) : (
                                <a
                                  href={c.website}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 hover:text-orange-700"
                                >
                                  SEC Filings
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )}
                            </div>
                            <p className="mt-0.5 line-clamp-1 max-w-md text-xs text-slate-500">{c.description}</p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${stageStyle.badge}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${stageStyle.dot}`} />
                          {c.stageLabel}
                        </span>
                        {c.stageDetail && (
                          <div className="mt-1 text-[11px] text-slate-500">{c.stageDetail}</div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-xs font-medium whitespace-nowrap text-slate-700">
                        {c.industry}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-1 text-xs font-medium text-slate-800">
                          <MapPin className="h-3.5 w-3.5 text-slate-400" />
                          {c.city}
                          {c.state && c.state !== 'US' ? `, ${c.state}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-400">{c.region}</div>
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap text-xs text-slate-600">
                        <div className="font-medium text-slate-800">{c.founded || '—'}</div>
                        <div className="text-[11px] text-slate-400">{c.employeeRange}</div>
                      </td>

                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {onDraftColdEmail && (
                            <button
                              type="button"
                              onClick={() => onDraftColdEmail(c)}
                              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"
                              title="Generate customized cold email template"
                            >
                              <Send className="h-3.5 w-3.5" />
                              Cold Email
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDiscoverCompany(c)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:from-orange-700 hover:to-rose-700"
                          >
                            <MailSearch className="h-3.5 w-3.5" />
                            Find Emails
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {companies.map((c) => {
            const stageStyle = STAGE_STYLES[c.stage] || STAGE_STYLES.established;
            return (
              <div
                key={c.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-orange-200 hover:shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <CompanyLogo company={c} />
                      <div className="min-w-0">
                        <h3 className="truncate font-bold text-slate-900">{c.name}</h3>
                        <a
                          href={c.website}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-xs text-slate-500 hover:text-orange-600"
                        >
                          <Globe className="h-3 w-3" />
                          {c.domain || 'SEC EDGAR'}
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${stageStyle.badge}`}
                    >
                      {c.stageLabel}
                    </span>
                  </div>

                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-600">{c.description}</p>
                </div>

                <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      {c.city}
                      {c.state && c.state !== 'US' ? `, ${c.state}` : ''}
                    </span>
                    <span>{c.industry}</span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      {c.founded ? `Founded ${c.founded}` : c.stageDetail} · {c.employeeRange}
                    </span>
                    <div className="inline-flex items-center gap-1.5">
                      {onDraftColdEmail && (
                        <button
                          type="button"
                          onClick={() => onDraftColdEmail(c)}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Cold Email
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDiscoverCompany(c)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:from-orange-700 hover:to-rose-700"
                      >
                        <MailSearch className="h-3.5 w-3.5" />
                        Find Emails
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-5 py-3 text-xs text-slate-600 shadow-xs">
          <span>
            Page <strong className="text-slate-900">{page}</strong> of{' '}
            <strong className="text-slate-900">{totalPages}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
