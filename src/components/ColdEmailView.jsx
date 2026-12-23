import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  Globe,
  Lightbulb,
  Loader2,
  Mail,
  MailSearch,
  MapPin,
  Radar,
  RotateCcw,
  Save,
  Search,
  Send,
  Sparkles,
  UserCheck
} from 'lucide-react';
import { exportColdEmailsToCsv, exportColdEmailsToJson } from '../utils/export.js';

const STAGES = [
  { id: 'all', label: 'All Stages' },
  { id: 'newly-founded', label: 'Newly Founded' },
  { id: 'pre-seed', label: 'Pre-Seed' },
  { id: 'seed', label: 'Seed' },
  { id: 'series-a', label: 'Series A' },
  { id: 'series-b', label: 'Series B' },
  { id: 'growth', label: 'Growth Stage' },
  { id: 'established', label: 'Established' }
];

const INDUSTRIES = [
  'All Industries',
  'AI & Machine Learning',
  'Developer Tools',
  'Fintech',
  'Enterprise SaaS',
  'Cybersecurity',
  'Healthcare & Biotech',
  'Cloud & Data Infrastructure',
  'Robotics, Hardware & Defense',
  'Climate & Energy',
  'Consumer & E-Commerce',
  'Logistics & Industrial',
  'Media, Design & Collaboration'
];

const DEFAULT_PROFILE = {
  name: '',
  currentRole: '',
  targetRole: '',
  experience: '',
  skills: '',
  proof: '',
  portfolioUrl: '',
  githubUrl: '',
  location: ''
};

export function ColdEmailView({ initialCompany = null, onDiscoverCompany }) {
  const [profile, setProfile] = useState(DEFAULT_PROFILE);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSavedToast, setProfileSavedToast] = useState(false);

  const [globalQuery, setGlobalQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [industryFilter, setIndustryFilter] = useState('all');
  const [templateId, setTemplateId] = useState('small-idea');
  const [page, setPage] = useState(1);

  const [customCompanyInput, setCustomCompanyInput] = useState('');
  const [searchData, setSearchData] = useState(null);
  const [loadingList, setLoadingList] = useState(true);

  const [selectedCompany, setSelectedCompany] = useState(initialCompany);
  const [generatedData, setGeneratedData] = useState(null);
  const [inspectingLive, setInspectingLive] = useState(false);

  const [recipientEmail, setRecipientEmail] = useState('');
  const [subjectDraft, setSubjectDraft] = useState('');
  const [bodyDraft, setBodyDraft] = useState('');
  const [copiedField, setCopiedField] = useState('');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  // Load saved "About Myself" profile once
  useEffect(() => {
    let cancelled = false;
    fetch('/api/cemail/profile')
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const merged = { ...DEFAULT_PROFILE, ...(data || {}) };
        setProfile(merged);
        if (!merged.name) {
          setProfileOpen(true);
        }
      })
      .catch(() => {
        if (!cancelled) setProfileOpen(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync if user clicked "Cold Email" from Startups or Company Search
  useEffect(() => {
    if (initialCompany?.name) {
      setSelectedCompany(initialCompany);
      setGlobalQuery(initialCompany.name);
      setDebouncedQuery(initialCompany.name);
      setPage(1);
    }
  }, [initialCompany]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(globalQuery);
      setPage(1);
    }, 200);
    return () => clearTimeout(timer);
  }, [globalQuery]);

  // Global search across companies & templates
  useEffect(() => {
    let cancelled = false;
    async function loadSearch() {
      setLoadingList(true);
      setError('');
      try {
        const params = new URLSearchParams({
          q: debouncedQuery,
          stage: stageFilter,
          industry: industryFilter,
          templateId,
          page: String(page),
          limit: '24'
        });
        const res = await fetch(`/api/cemail/search?${params.toString()}`);
        if (!res.ok) throw new Error(`Failed to load templates (${res.status})`);
        const json = await res.json();
        if (!cancelled) {
          setSearchData(json);
          if (json.items?.length > 0 && (debouncedQuery.trim() || !selectedCompany)) {
            setSelectedCompany(json.items[0].company);
          }
        }
      } catch (err) {
        if (!cancelled) setError(err?.message || 'Unable to search cold email templates.');
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    }
    loadSearch();
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, stageFilter, industryFilter, templateId, page]);

  // Generate tailored templates whenever selectedCompany or profile changes
  useEffect(() => {
    if (!selectedCompany) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/cemail/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            company: selectedCompany,
            profile,
            inspectLive: false
          })
        });
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled) {
          setGeneratedData(json);
          const chosen = json.templates?.[templateId] || json.templates?.['small-idea'];
          if (chosen) {
            setSubjectDraft(chosen.subject);
            setBodyDraft(chosen.body);
          }
          setRecipientEmail(json.recipient?.recipientEmail || '');
        }
      } catch {
        // Ignore transient typing cancellation
      }
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [selectedCompany, profile]);

  // Update active subject/body when user switches template angle
  useEffect(() => {
    const chosen = generatedData?.templates?.[templateId];
    if (chosen) {
      setSubjectDraft(chosen.subject);
      setBodyDraft(chosen.body);
    }
  }, [templateId, generatedData]);

  async function handleSaveProfile(e) {
    if (e) e.preventDefault();
    setProfileSaving(true);
    try {
      const res = await fetch('/api/cemail/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile)
      });
      if (res.ok) {
        const updated = await res.json();
        setProfile(updated);
        setProfileSavedToast(true);
        setTimeout(() => setProfileSavedToast(false), 2000);
      }
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleInspectLive(targetQuery = null) {
    const companyOrQuery = targetQuery || selectedCompany;
    if (!companyOrQuery) return;
    setInspectingLive(true);
    setError('');
    try {
      const res = await fetch('/api/cemail/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(typeof companyOrQuery === 'string' ? { query: companyOrQuery } : { company: companyOrQuery }),
          profile,
          inspectLive: true
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Live company inspection failed.');
      setSelectedCompany(json.company);
      setGeneratedData(json);
      const chosen = json.templates?.[templateId] || json.templates?.['small-idea'];
      if (chosen) {
        setSubjectDraft(chosen.subject);
        setBodyDraft(chosen.body);
      }
      setRecipientEmail(json.recipient?.recipientEmail || '');
    } catch (err) {
      setError(err?.message || 'Unable to inspect company website.');
    } finally {
      setInspectingLive(false);
    }
  }

  function handleCustomCompanySubmit(e) {
    e.preventDefault();
    const trimmed = customCompanyInput.trim();
    if (!trimmed) return;
    handleInspectLive(trimmed);
  }

  async function handleCopy(text, fieldName) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(fieldName);
      setTimeout(() => setCopiedField(''), 1800);
    } catch {
      // Fallback ignored
    }
  }

  async function handleExport(format) {
    setExporting(true);
    try {
      const params = new URLSearchParams({
        q: debouncedQuery,
        stage: stageFilter,
        industry: industryFilter,
        templateId,
        limit: 'all'
      });
      const res = await fetch(`/api/cemail/search?${params.toString()}`);
      const json = await res.json();
      const items = json.items || [];
      if (format === 'csv') {
        exportColdEmailsToCsv(items, `open-hunter-cold-emails-${templateId}`);
      } else {
        exportColdEmailsToJson(
          items,
          { q: debouncedQuery, stage: stageFilter, industry: industryFilter, templateId },
          `open-hunter-cold-emails-${templateId}`
        );
      }
    } finally {
      setExporting(false);
    }
  }

  const mailtoHref = useMemo(() => {
    const to = encodeURIComponent(recipientEmail.trim());
    const sub = encodeURIComponent(subjectDraft);
    const body = encodeURIComponent(bodyDraft);
    return `mailto:${to}?subject=${sub}&body=${body}`;
  }, [recipientEmail, subjectDraft, bodyDraft]);

  const templatesList = searchData?.allTemplates || [];
  const matchingTemplateIds = new Set((searchData?.matchingTemplates || []).map((t) => t.id));
  const items = searchData?.items || [];
  const totalMatching = searchData?.total || 0;
  const totalPages = searchData?.totalPages || 1;
  const activeTemplateMeta = templatesList.find((t) => t.id === templateId) || templatesList[0];

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
      {/* Header Banner */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-700">
              <Sparkles className="h-3.5 w-3.5" />
              Direct-to-Founder Cold Email Studio · Get Hired Faster
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Company-Specific{' '}
              <span className="bg-gradient-to-r from-orange-600 to-rose-600 bg-clip-text text-transparent">
                Cold Email Templates
              </span>
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm text-slate-600">
              Search globally across all 1,205+ US startups &amp; companies (or any custom domain). Every email is
              structured to pitch founders directly: <strong className="font-semibold text-slate-800">1. About Myself</strong>{' '}
              followed by <strong className="font-semibold text-slate-800">2. How I Can Help &amp; What I Can Improve</strong>{' '}
              for that exact company.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setProfileOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-white"
            >
              <UserCheck className="h-3.5 w-3.5 text-orange-600" />
              <span>{profile.name ? `About Me: ${profile.name}` : 'Set About Myself Profile'}</span>
              {profileOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              disabled={exporting || totalMatching === 0}
              onClick={() => handleExport('csv')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>

            <button
              type="button"
              disabled={exporting || totalMatching === 0}
              onClick={() => handleExport('json')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <FileJson className="h-3.5 w-3.5" />
              JSON
            </button>
          </div>
        </div>

        {/* Collapsible "About Myself" Profile Editor */}
        {profileOpen && (
          <form onSubmit={handleSaveProfile} className="mt-5 rounded-xl border border-orange-200/70 bg-orange-50/40 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">1. About Myself (Auto-Personalizes Every Company Email)</h2>
                <p className="text-xs text-slate-600">
                  Saved locally in your workspace so every company template opens with your intro and proof first.
                </p>
              </div>
              <button
                type="submit"
                disabled={profileSaving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {profileSavedToast ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Saved!
                  </>
                ) : (
                  <>
                    <Save className="h-3.5 w-3.5" />
                    Save Profile
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Your Name</label>
                <input
                  type="text"
                  value={profile.name}
                  onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))}
                  placeholder="e.g. Alex Rivera"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-orange-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Current Role / Title</label>
                <input
                  type="text"
                  value={profile.currentRole}
                  onChange={(e) => setProfile((p) => ({ ...p, currentRole: e.target.value }))}
                  placeholder="e.g. Full-Stack & AI Engineer"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-orange-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Experience</label>
                <input
                  type="text"
                  value={profile.experience}
                  onChange={(e) => setProfile((p) => ({ ...p, experience: e.target.value }))}
                  placeholder="e.g. 4 years shipping SaaS & AI"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-orange-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Target Role</label>
                <input
                  type="text"
                  value={profile.targetRole}
                  onChange={(e) => setProfile((p) => ({ ...p, targetRole: e.target.value }))}
                  placeholder="e.g. Founding Engineer / Product Eng"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-orange-400 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Core Skills / Stack</label>
                <input
                  type="text"
                  value={profile.skills}
                  onChange={(e) => setProfile((p) => ({ ...p, skills: e.target.value }))}
                  placeholder="e.g. TypeScript, React, Node.js, Postgres, LLM workflows"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-orange-400 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Strongest Proof / Shipped Win
                </label>
                <input
                  type="text"
                  value={profile.proof}
                  onChange={(e) => setProfile((p) => ({ ...p, proof: e.target.value }))}
                  placeholder="e.g. I built an open-source tool with 3k stars and cut onboarding drop-off by 35%"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-orange-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  Portfolio URL
                </label>
                <input
                  type="text"
                  value={profile.portfolioUrl}
                  onChange={(e) => setProfile((p) => ({ ...p, portfolioUrl: e.target.value }))}
                  placeholder="e.g. https://alex.dev"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-orange-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                  GitHub URL
                </label>
                <input
                  type="text"
                  value={profile.githubUrl}
                  onChange={(e) => setProfile((p) => ({ ...p, githubUrl: e.target.value }))}
                  placeholder="e.g. https://github.com/alexrivera"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-orange-400 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600">Your Location (Optional)</label>
                <input
                  type="text"
                  value={profile.location}
                  onChange={(e) => setProfile((p) => ({ ...p, location: e.target.value }))}
                  placeholder="e.g. San Francisco, CA (open to relocate)"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-orange-400 focus:outline-none"
                />
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Global Search & Template Selector */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="relative lg:col-span-5">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Search globally: company, industry, city, stage, or template angle..."
              aria-label="Global cold email template and company search"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-400 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="lg:col-span-2">
            <select
              value={stageFilter}
              onChange={(e) => {
                setStageFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter companies by growth stage"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-orange-400 focus:outline-none"
            >
              {STAGES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              value={industryFilter}
              onChange={(e) => {
                setIndustryFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter companies by industry"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-orange-400 focus:outline-none"
            >
              {INDUSTRIES.map((ind) => (
                <option key={ind} value={ind === 'All Industries' ? 'all' : ind}>
                  {ind}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleCustomCompanySubmit} className="flex gap-2 lg:col-span-3">
            <input
              type="text"
              value={customCompanyInput}
              onChange={(e) => setCustomCompanyInput(e.target.value)}
              placeholder="Custom domain/company..."
              aria-label="Generate for custom company or domain"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-orange-400 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={inspectingLive || !customCompanyInput.trim()}
              className="shrink-0 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Generate
            </button>
          </form>
        </div>

        {/* Outreach Template Angle Pills */}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <span className="text-xs font-semibold text-slate-500">Outreach Angle:</span>
          {templatesList.map((tpl) => {
            const active = templateId === tpl.id;
            const searchMatched = debouncedQuery.trim() && matchingTemplateIds.has(tpl.id);
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setTemplateId(tpl.id)}
                title={tpl.bestFor}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-orange-500 bg-orange-50 text-orange-800 shadow-2xs'
                    : searchMatched
                      ? 'border-emerald-300 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-50'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                <span>{tpl.name}</span>
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Global Searchable Companies & Previews */}
        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <span className="text-xs font-semibold text-slate-700">
              {totalMatching.toLocaleString()} Tailored Company Templates
            </span>
            {activeTemplateMeta && (
              <span className="truncate text-[11px] text-slate-400">{activeTemplateMeta.category}</span>
            )}
          </div>

          {loadingList ? (
            <div className="flex items-center justify-center py-16 text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-orange-600" />
            </div>
          ) : items.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-slate-800">No directory matches for &ldquo;{debouncedQuery}&rdquo;</p>
              <p className="mt-1 text-xs text-slate-500">
                Resolve &ldquo;{debouncedQuery}&rdquo; live from the web to generate an accurate cold email right away.
              </p>
              {debouncedQuery.trim() && (
                <button
                  type="button"
                  disabled={inspectingLive}
                  onClick={() => handleInspectLive(debouncedQuery.trim())}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 px-4 py-2 text-xs font-semibold text-white hover:from-orange-700 hover:to-rose-700 disabled:opacity-50"
                >
                  {inspectingLive ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
                  Resolve &amp; Generate for &ldquo;{debouncedQuery.trim()}&rdquo;
                </button>
              )}
            </div>
          ) : (
            <div className="max-h-[680px] divide-y divide-slate-100 overflow-y-auto">
              {items.map((item) => {
                const c = item.company;
                const isSelected =
                  selectedCompany?.domain === c.domain && selectedCompany?.name === c.name;
                return (
                  <button
                    key={c.id || c.domain}
                    type="button"
                    onClick={() => setSelectedCompany(c)}
                    className={`w-full px-4 py-3.5 text-left transition ${
                      isSelected ? 'bg-orange-50/80 ring-1 ring-inset ring-orange-200' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{c.name}</span>
                          <span className="font-mono text-[11px] text-slate-500">{c.domain}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                            {c.stageLabel}
                          </span>
                          <span>{c.industry}</span>
                          {c.city && c.state !== 'US' && (
                            <span className="inline-flex items-center gap-0.5">
                              <MapPin className="h-3 w-3" />
                              {c.city}, {c.state}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs text-slate-600">
                      <strong className="font-semibold text-orange-700">Improve:</strong>{' '}
                      {item.insights?.improvements?.[0]}
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          {totalPages > 1 && (
            <div className="mt-auto flex items-center justify-between border-t border-slate-100 px-4 py-2.5 text-xs text-slate-600">
              <span>
                Page {page} / {totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-40"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50 disabled:opacity-40"
                  aria-label="Next page"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right: Active Tailored Cold Email Composer */}
        <section className="space-y-4 lg:col-span-7">
          {generatedData?.company ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
              {/* Company Banner */}
              <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-bold text-slate-900">{generatedData.company.name}</h2>
                    <a
                      href={generatedData.company.website}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs text-slate-700 hover:text-orange-700"
                    >
                      <Globe className="h-3 w-3" />
                      {generatedData.company.domain}
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                    <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-orange-700 ring-1 ring-orange-200">
                      {generatedData.company.stageLabel || 'Startup'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600">
                    {generatedData.company.description || 'Custom company cold email workspace'}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={inspectingLive}
                    onClick={() => handleInspectLive()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white disabled:opacity-50"
                    title="Fetch live homepage headline, hiring link, and founder contacts"
                  >
                    {inspectingLive ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600" />
                    ) : (
                      <Radar className="h-3.5 w-3.5 text-orange-600" />
                    )}
                    Scan Live Site
                  </button>

                  {onDiscoverCompany && (
                    <button
                      type="button"
                      onClick={() => onDiscoverCompany(generatedData.company)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:from-orange-700 hover:to-rose-700"
                    >
                      <MailSearch className="h-3.5 w-3.5" />
                      Find Founder Emails
                    </button>
                  )}
                </div>
              </div>

              {/* Tailored Improvement Insights */}
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900">
                    <Lightbulb className="h-3.5 w-3.5 text-amber-600" />
                    Tailored Value &amp; Improvement Angles for {generatedData.company.name}
                  </span>
                  {generatedData.liveIntel?.hiringDetected && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      Hiring Page Detected
                    </span>
                  )}
                </div>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-700">
                  {generatedData.insights?.improvements?.map((imp, idx) => (
                    <li key={idx}>{imp}</li>
                  ))}
                </ul>
              </div>

              {/* Recipient + Subject */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Founder / Recipient Email
                  </label>
                  <input
                    type="email"
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    placeholder={`founder@${generatedData.company.domain}`}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-orange-400 focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-slate-600">Email Subject</label>
                    <button
                      type="button"
                      onClick={() => handleCopy(subjectDraft, 'subject')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-700 hover:text-orange-800"
                    >
                      {copiedField === 'subject' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      {copiedField === 'subject' ? 'Copied' : 'Copy Subject'}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={subjectDraft}
                    onChange={(e) => setSubjectDraft(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-orange-400 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Editable Email Body */}
              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                      1. About Myself
                    </span>
                    <span className="text-slate-400">→</span>
                    <span className="rounded-md bg-orange-50 px-2 py-0.5 font-semibold text-orange-800">
                      2. How I Can Help &amp; Improve {generatedData.company.name}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const chosen = generatedData.templates?.[templateId];
                      if (chosen) {
                        setSubjectDraft(chosen.subject);
                        setBodyDraft(chosen.body);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset Draft
                  </button>
                </div>

                <textarea
                  rows={14}
                  value={bodyDraft}
                  onChange={(e) => setBodyDraft(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white p-4 font-sans text-sm leading-relaxed text-slate-800 focus:border-orange-400 focus:outline-none"
                />
              </div>

              {/* Action Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                <div className="text-xs text-slate-500">
                  {generatedData.recipient?.recipientEmail ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                      <Mail className="h-3.5 w-3.5" />
                      Found contact in history: {generatedData.recipient.recipientName} ({generatedData.recipient.recipientEmail})
                    </span>
                  ) : (
                    <span>Tip: Click &ldquo;Find Founder Emails&rdquo; to discover the founder&apos;s exact address.</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(`Subject: ${subjectDraft}\n\n${bodyDraft}`, 'full')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    {copiedField === 'full' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        Copied Email
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy Full Email
                      </>
                    )}
                  </button>

                  <a
                    href={mailtoHref}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-orange-600 to-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:from-orange-700 hover:to-rose-700"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Open in Mail App
                  </a>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 text-slate-500 shadow-xs">
              <Loader2 className="h-6 w-6 animate-spin text-orange-600" />
              <p className="mt-2 text-sm">Preparing tailored cold email studio...</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
