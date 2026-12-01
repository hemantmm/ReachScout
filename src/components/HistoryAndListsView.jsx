import React, { useState } from 'react';
import { Bookmark, Clock, Download, FileJson, Globe, Trash2, Users } from 'lucide-react';
import { exportLeadsToCsv, exportLeadsToJson, formatRelativeTime } from '../utils/export.js';

export function HistoryAndListsView({
  savedLeads,
  history,
  onLoadHistoryItem,
  onDeleteHistoryItem,
  onRemoveSavedLead
}) {
  const [subTab, setSubTab] = useState('saved');

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setSubTab('saved')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              subTab === 'saved' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Bookmark className="h-4 w-4 text-orange-600" />
            Saved Leads ({savedLeads.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              subTab === 'history' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Clock className="h-4 w-4 text-blue-600" />
            Search History ({history.length})
          </button>
        </div>

        {subTab === 'saved' && savedLeads.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => exportLeadsToCsv(savedLeads, 'open-hunter-saved-leads')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <button
              type="button"
              onClick={() => exportLeadsToJson(savedLeads, null, 'open-hunter-saved-leads')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileJson className="h-3.5 w-3.5" /> Export JSON
            </button>
          </div>
        )}
      </div>

      {subTab === 'saved' && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
          {savedLeads.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <Bookmark className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-medium text-slate-700">No saved leads yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Click the bookmark icon next to any discovered email to build your free lead list.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {savedLeads.map((lead) => (
                <div key={lead.email} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-900">{lead.email}</span>
                      {lead.companyName && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {lead.companyName}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {lead.fullName || 'Unattributed'} {lead.title ? `· ${lead.title}` : ''} · Confidence{' '}
                      {lead.confidence ?? 0}%
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveSavedLead(lead.email)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Remove saved lead"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'history' && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
          {history.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <Clock className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-2 text-sm font-medium text-slate-700">No search history yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Searches are cached locally so you can revisit any company without re-crawling.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-slate-50/70"
                >
                  <button
                    type="button"
                    onClick={() => onLoadHistoryItem(item)}
                    className="flex flex-1 items-center gap-3 text-left"
                  >
                    <img
                      src={item.company?.logoUrl}
                      alt={item.company?.name}
                      className="h-10 w-10 rounded-xl border border-slate-200 bg-white object-contain p-1"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{item.company?.name}</span>
                        <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-500">
                          <Globe className="h-3 w-3" /> {item.company?.domain}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3" /> {item.stats?.total || 0} emails
                        </span>
                        {item.patternInfo?.primaryDisplay && (
                          <span className="font-mono text-orange-700">{item.patternInfo.primaryDisplay}</span>
                        )}
                        <span>{formatRelativeTime(item.searchedAt)}</span>
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteHistoryItem(item.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Delete history entry"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
