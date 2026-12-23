import React from 'react';
import {
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Globe,
  Mail,
  Send,
  Server,
  ShieldAlert,
  Sparkles,
  Users
} from 'lucide-react';

export function CompanyOverviewCard({ company, domainInfra, patternInfo, stats, onDraftColdEmail }) {
  if (!company) return null;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {/* Company Identity Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <img
            src={company.logoUrl}
            alt={`${company.name} logo`}
            className="h-14 w-14 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1.5"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-bold text-slate-900">{company.name}</h2>
              <a
                href={company.website}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-medium text-slate-700 hover:bg-orange-50 hover:text-orange-700"
              >
                <Globe className="h-3 w-3" />
                {company.domain}
                <ExternalLink className="h-3 w-3" />
              </a>
              {(company.githubOrg || company.social?.githubOrgs?.[0]) && (
                <a
                  href={`https://github.com/${company.githubOrg || company.social.githubOrgs[0]}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
                >
                  <GitBranch className="h-3 w-3" />
                  github.com/{company.githubOrg || company.social.githubOrgs[0]}
                </a>
              )}
              {onDraftColdEmail && (
                <button
                  type="button"
                  onClick={onDraftColdEmail}
                  className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-orange-700 transition hover:bg-orange-100"
                >
                  <Send className="h-3 w-3" />
                  Draft Cold Email
                </button>
              )}
            </div>

            {company.description && (
              <p className="mt-2 line-clamp-2 text-sm text-slate-600">{company.description}</p>
            )}

            {stats && (
              <div className="mt-4 flex flex-wrap gap-3">
                <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70">
                  <Mail className="h-4 w-4 text-orange-600" />
                  <div>
                    <div className="text-xs text-slate-500">Total Emails</div>
                    <div className="text-sm font-bold text-slate-900">{stats.total}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70">
                  <Users className="h-4 w-4 text-blue-600" />
                  <div>
                    <div className="text-xs text-slate-500">People Emails</div>
                    <div className="text-sm font-bold text-slate-900">{stats.personal}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50/70 px-3 py-2 ring-1 ring-emerald-200/70">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <div>
                    <div className="text-xs text-emerald-700">Current Employees</div>
                    <div className="text-sm font-bold text-emerald-900">
                      {stats.currentEmployees ?? stats.personal}
                    </div>
                  </div>
                </div>
                {(stats.unverifiedEmployees > 0 || stats.formerEmployees > 0) && (
                  <div className="flex items-center gap-2 rounded-xl bg-amber-50/70 px-3 py-2 ring-1 ring-amber-200/70">
                    <Sparkles className="h-4 w-4 text-amber-600" />
                    <div>
                      <div className="text-xs text-amber-700">Historical / Left</div>
                      <div className="text-sm font-bold text-amber-900">
                        {(stats.unverifiedEmployees || 0) + (stats.formerEmployees || 0)}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Pattern & Mail Infrastructure Card */}
      <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div>
          <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Detected Email Pattern
          </div>
          {patternInfo?.primaryDisplay ? (
            <div className="mt-1.5">
              <div className="inline-flex items-center gap-2 rounded-lg bg-orange-50 px-3 py-1.5 font-mono text-sm font-semibold text-orange-800 ring-1 ring-orange-200">
                {patternInfo.primaryDisplay}
              </div>
              {patternInfo.breakdown?.length > 0 && (
                <div className="mt-2 space-y-1">
                  {patternInfo.breakdown.slice(0, 3).map((b) => (
                    <div key={b.id} className="flex items-center justify-between text-xs text-slate-600">
                      <span className="font-mono">{b.label}</span>
                      <span className="font-medium text-slate-800">
                        {b.percentage}% ({b.count})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-slate-500">
              No personal samples found yet to lock a pattern; using <span className="font-mono">{'{first}.{last}'}</span>{' '}
              fallback for discovered staff.
            </p>
          )}
        </div>

        {domainInfra && (
          <div className="border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Server className="h-3.5 w-3.5 text-slate-400" />
                {domainInfra.provider}
              </span>
              {domainInfra.acceptsMail ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" /> MX Active
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                  <ShieldAlert className="h-3 w-3" /> No MX
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
              <span
                className={`rounded px-1.5 py-0.5 font-medium ${
                  domainInfra.hasSpf ? 'bg-slate-100 text-slate-700' : 'bg-slate-50 text-slate-400'
                }`}
              >
                SPF: {domainInfra.hasSpf ? 'Yes' : 'No'}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 font-medium ${
                  domainInfra.hasDmarc ? 'bg-slate-100 text-slate-700' : 'bg-slate-50 text-slate-400'
                }`}
              >
                DMARC: {domainInfra.hasDmarc ? 'Yes' : 'No'}
              </span>
              {stats?.durationMs && (
                <span className="ml-auto text-slate-400">{(stats.durationMs / 1000).toFixed(1)}s</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
