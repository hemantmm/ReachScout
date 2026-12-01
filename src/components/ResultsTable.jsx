import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  Info,
  Search,
  Sparkles,
  UserCheck,
  UserX
} from 'lucide-react';
import { exportLeadsToCsv, exportLeadsToJson } from '../utils/export.js';

function getInitials(lead) {
  if (lead.firstName && lead.lastName) {
    return `${lead.firstName[0]}${lead.lastName[0]}`.toUpperCase();
  }
  return (lead.email?.[0] || '?').toUpperCase();
}

function getConfidenceColor(score) {
  if (score >= 85) return { bar: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200' };
  if (score >= 65) return { bar: 'bg-amber-500', badge: 'bg-amber-50 text-amber-700 ring-amber-200' };
  return { bar: 'bg-slate-400', badge: 'bg-slate-100 text-slate-600 ring-slate-200' };
}

export function ResultsTable({ leads, company, savedEmails, onToggleSaveLead }) {
  const [employmentFilter, setEmploymentFilter] = useState('active'); // active | unverified | former | all
  const [typeFilter, setTypeFilter] = useState('all'); // all | personal | generic
  const [methodFilter, setMethodFilter] = useState('all'); // all | discovered | inferred
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [searchFilter, setSearchFilter] = useState('');
  const [copiedEmail, setCopiedEmail] = useState(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [expandedRow, setExpandedRow] = useState(null);
  const [scoreBreakdownRow, setScoreBreakdownRow] = useState(null);

  const empCounts = useMemo(() => {
    const active = leads.filter((l) => l.type === 'generic' || !l.employmentStatus || l.employmentStatus === 'current').length;
    const currentPersonal = leads.filter((l) => l.type === 'personal' && (!l.employmentStatus || l.employmentStatus === 'current')).length;
    const unverified = leads.filter((l) => l.type === 'personal' && l.employmentStatus === 'unverified').length;
    const former = leads.filter((l) => l.type === 'personal' && l.employmentStatus === 'former').length;
    return { active, currentPersonal, unverified, former, all: leads.length };
  }, [leads]);

  // If a company has zero verified current employees (no public team/GitHub roster), show all automatically
  useEffect(() => {
    if (empCounts.currentPersonal === 0 && empCounts.unverified > 0) {
      setEmploymentFilter('all');
    } else {
      setEmploymentFilter('active');
    }
  }, [company?.domain, empCounts.currentPersonal, empCounts.unverified]);

  const uniqueDepartments = useMemo(() => {
    const set = new Set();
    for (const l of leads) {
      if (l.department) set.add(l.department);
    }
    return Array.from(set).sort();
  }, [leads]);

  const uniqueSources = useMemo(() => {
    const set = new Set();
    for (const l of leads) {
      for (const s of l.sources || []) set.add(s.name);
    }
    return Array.from(set);
  }, [leads]);

  const counts = useMemo(() => {
    return {
      all: leads.length,
      personal: leads.filter((l) => l.type === 'personal').length,
      generic: leads.filter((l) => l.type === 'generic').length
    };
  }, [leads]);

  const filtered = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return leads.filter((l) => {
      if (employmentFilter === 'active') {
        if (l.type === 'personal' && l.employmentStatus && l.employmentStatus !== 'current') return false;
      } else if (employmentFilter === 'unverified') {
        if (l.type !== 'personal' || l.employmentStatus !== 'unverified') return false;
      } else if (employmentFilter === 'former') {
        if (l.type !== 'personal' || l.employmentStatus !== 'former') return false;
      }
      if (typeFilter !== 'all' && l.type !== typeFilter) return false;
      if (methodFilter === 'discovered' && l.discoveryMethod !== 'discovered') return false;
      if (methodFilter === 'inferred' && l.discoveryMethod === 'discovered') return false;
      if (departmentFilter !== 'all' && l.department !== departmentFilter) return false;
      if (sourceFilter !== 'all' && !(l.sources || []).some((s) => s.name === sourceFilter)) return false;
      if (q) {
        const hay = `${l.email} ${l.fullName || ''} ${l.title || ''} ${l.department || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leads, employmentFilter, typeFilter, methodFilter, departmentFilter, sourceFilter, searchFilter]);

  async function handleCopy(email) {
    await navigator.clipboard.writeText(email);
    setCopiedEmail(email);
    setTimeout(() => setCopiedEmail((prev) => (prev === email ? null : prev)), 1500);
  }

  async function handleCopyAll() {
    const text = filtered.map((l) => l.email).join('\n');
    await navigator.clipboard.writeText(text);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 1800);
  }

  const slug = company?.domain?.replace(/[^a-z0-9.-]/gi, '-') || 'results';

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
      {/* Employment Freshness & Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'active', label: `Current & Active (${empCounts.active})`, tone: 'emerald' },
            { id: 'unverified', label: `Historical / Unverified (${empCounts.unverified})`, tone: 'amber' },
            { id: 'former', label: `Left Company (${empCounts.former})`, tone: 'rose' },
            { id: 'all', label: `All (${empCounts.all})`, tone: 'slate' }
          ].map((tab) => {
            const active = employmentFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setEmploymentFilter(tab.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        {(empCounts.unverified > 0 || empCounts.former > 0) && employmentFilter === 'active' && (
          <span className="text-[11px] text-slate-500">
            Filtered out {empCounts.unverified + empCounts.former} historical or former contacts
          </span>
        )}
      </div>

      {/* Filter & Action Toolbar */}
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {[
              { id: 'all', label: `All (${counts.all})` },
              { id: 'personal', label: `People (${counts.personal})` },
              { id: 'generic', label: `Generic (${counts.generic})` }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                  typeFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-orange-400 focus:outline-none"
          >
            <option value="all">All Methods</option>
            <option value="discovered">Publicly Found Only</option>
            <option value="inferred">Pattern-Inferred Only</option>
          </select>

          {uniqueDepartments.length > 0 && (
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-orange-400 focus:outline-none"
            >
              <option value="all">All Departments</option>
              {uniqueDepartments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          )}

          {uniqueSources.length > 0 && (
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-orange-400 focus:outline-none"
            >
              <option value="all">All Sources</option>
              {uniqueSources.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-56 sm:flex-initial">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Filter name, email, role..."
              className="w-full rounded-lg border border-slate-200 py-1.5 pr-3 pl-8 text-xs text-slate-800 placeholder:text-slate-400 focus:border-orange-400 focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleCopyAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            {copiedAll ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedAll ? 'Copied!' : 'Copy All'}
          </button>

          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => exportLeadsToCsv(filtered, `open-hunter-${slug}`)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>

          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => exportLeadsToJson(filtered, company, `open-hunter-${slug}`)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <FileJson className="h-3.5 w-3.5" />
            JSON
          </button>
        </div>
      </div>

      {/* Results List */}
      {filtered.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-700">No email addresses match the current filters.</p>
          <p className="mt-1 text-xs text-slate-500">
            Try clearing filters, or use the Email Finder tab to look up a specific person at this company.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {filtered.map((lead) => {
            const isExpanded = expandedRow === lead.email;
            const isScoreOpen = scoreBreakdownRow === lead.email;
            const isSaved = savedEmails.has(lead.email.toLowerCase());
            const colors = getConfidenceColor(lead.confidence);

            return (
              <div key={lead.email} className="transition hover:bg-slate-50/70">
                <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                  {/* Email + Avatar + Person */}
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    {lead.avatarUrl ? (
                      <img
                        src={lead.avatarUrl}
                        alt={lead.fullName || lead.email}
                        className="h-9 w-9 shrink-0 rounded-full border border-slate-200 object-cover"
                      />
                    ) : (
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          lead.type === 'generic'
                            ? 'bg-slate-100 text-slate-600'
                            : 'bg-orange-100 text-orange-700'
                        }`}
                      >
                        {getInitials(lead)}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopy(lead.email)}
                          className="group inline-flex items-center gap-1.5 text-left font-mono text-sm font-semibold text-slate-900 hover:text-orange-600"
                          title="Click to copy email"
                        >
                          <span className="truncate">{lead.email}</span>
                          {copiedEmail === lead.email ? (
                            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 shrink-0 text-slate-300 opacity-0 transition group-hover:opacity-100" />
                          )}
                        </button>

                        {lead.discoveryMethod === 'discovered' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200/80">
                            <UserCheck className="h-3 w-3" />
                            Found
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200/80"
                            title={`Generated from detected pattern ${lead.patternUsed}`}
                          >
                            <Sparkles className="h-3 w-3" />
                            Pattern
                          </span>
                        )}

                        {(lead.department || lead.type === 'generic') && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                              lead.type === 'generic'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/70'
                            }`}
                          >
                            {lead.department || 'Generic'}
                          </span>
                        )}

                        {lead.hasGravatar && (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                            Gravatar
                          </span>
                        )}

                        {lead.type === 'personal' && lead.employmentStatus === 'current' && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200/80"
                            title={lead.employmentReason || 'Verified active employee'}
                          >
                            Current
                          </span>
                        )}
                        {lead.type === 'personal' && lead.employmentStatus === 'unverified' && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200/80"
                            title={lead.employmentReason || 'Older record; verify on LinkedIn'}
                          >
                            <AlertTriangle className="h-3 w-3" />
                            Unverified{lead.lastSeenDate ? ` · ${lead.lastSeenDate.slice(0, 4)}` : ''}
                          </span>
                        )}
                        {lead.type === 'personal' && lead.employmentStatus === 'former' && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-rose-200/80"
                            title={lead.employmentReason || 'Appears to have left the company'}
                          >
                            <UserX className="h-3 w-3" />
                            Left Company
                          </span>
                        )}
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                        {lead.fullName && <span className="font-medium text-slate-700">{lead.fullName}</span>}
                        {lead.fullName && lead.title && <span>·</span>}
                        {lead.title && <span className="truncate">{lead.title}</span>}
                        {!lead.fullName && !lead.title && lead.type === 'generic' && (
                          <span>Role-based / departmental inbox</span>
                        )}
                      </div>
                      {lead.type === 'personal' &&
                        lead.employmentReason &&
                        (lead.employmentStatus === 'former' || lead.employmentStatus === 'unverified') && (
                          <div className="mt-0.5 text-[11px] text-slate-500">{lead.employmentReason}</div>
                        )}
                    </div>
                  </div>

                  {/* Confidence + LinkedIn + Sources + Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                    {lead.type === 'personal' && (lead.linkedinProfileUrl || lead.linkedinSearchUrl) && (
                      <a
                        href={lead.linkedinProfileUrl || lead.linkedinSearchUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100"
                        title={`Verify ${lead.fullName} on LinkedIn`}
                      >
                        LinkedIn
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setScoreBreakdownRow(isScoreOpen ? null : lead.email)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 transition hover:opacity-90 ${colors.badge}`}
                        title="Click for confidence breakdown"
                      >
                        <span className={`h-2 w-2 rounded-full ${colors.bar}`} />
                        <span>{lead.confidence}%</span>
                        <span className="hidden sm:inline">· {lead.statusLabel}</span>
                        <Info className="h-3 w-3 opacity-70" />
                      </button>

                      {isScoreOpen && (
                        <div className="absolute right-0 z-20 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
                          <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-900">
                            <span>Confidence Breakdown</span>
                            <span>{lead.confidence}/99</span>
                          </div>
                          <ul className="space-y-1 text-[11px] text-slate-600">
                            {(lead.confidenceFactors || []).map((f, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500" />
                                <span>{f}</span>
                              </li>
                            ))}
                          </ul>
                          {lead.candidateAlternatives?.length > 0 && (
                            <div className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                              <span className="font-medium text-slate-700">Other permutations: </span>
                              <span className="font-mono">{lead.candidateAlternatives.join(', ')}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedRow(isExpanded ? null : lead.email)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      <span>{(lead.sources || []).length} source{(lead.sources || []).length === 1 ? '' : 's'}</span>
                      {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleSaveLead(lead, company)}
                      title={isSaved ? 'Remove from Saved Leads' : 'Save Lead'}
                      className={`rounded-lg border p-1.5 transition ${
                        isSaved
                          ? 'border-orange-300 bg-orange-50 text-orange-600'
                          : 'border-slate-200 bg-white text-slate-400 hover:text-slate-700'
                      }`}
                    >
                      <Bookmark className={`h-4 w-4 ${isSaved ? 'fill-orange-600' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Expandable Source Provenance Drawer */}
                {isExpanded && (
                  <div className="border-t border-slate-100 bg-slate-50/80 px-4 py-3">
                    <div className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                      Discovery Provenance
                    </div>
                    <div className="mt-2 space-y-2">
                      {(lead.sources || []).map((src, idx) => (
                        <div
                          key={`${src.name}-${idx}`}
                          className="flex flex-col gap-1 rounded-xl border border-slate-200/80 bg-white p-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-semibold text-slate-800">{src.name}</span>
                            {src.snippet && <p className="mt-0.5 truncate text-slate-500">{src.snippet}</p>}
                          </div>
                          {src.url && (
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex shrink-0 items-center gap-1 font-medium text-orange-600 hover:underline"
                            >
                              View source
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
