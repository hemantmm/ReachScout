import React from 'react';
import { Bookmark, CheckCircle2, MailSearch, Rocket, Search, Send, Settings, ShieldCheck } from 'lucide-react';

export function Navbar({ activeTab, onTabChange, savedCount, historyCount, onOpenSettings }) {
  const tabs = [
    { id: 'domain', label: 'Company Search', icon: Search },
    { id: 'startups', label: 'Startups', icon: Rocket },
    { id: 'cemail', label: 'Cold Emails', icon: Send },
    { id: 'finder', label: 'Email Finder', icon: MailSearch },
    { id: 'verifier', label: 'Verifier', icon: ShieldCheck },
    { id: 'saved', label: 'Saved & History', icon: Bookmark, badge: savedCount + historyCount }
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={() => onTabChange('domain')}
          className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-85"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-rose-600 text-white shadow-sm shadow-orange-500/25">
            <MailSearch className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight text-slate-900">OpenHunter</span>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                100% Free
              </span>
            </div>
            <p className="hidden text-xs text-slate-500 sm:block">
              Open OSINT Company Email Discovery & Verification
            </p>
          </div>
        </button>

        <nav className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-all ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-orange-600' : 'text-slate-400'}`} />
                <span className="hidden md:inline">{tab.label}</span>
                {tab.badge > 0 && (
                  <span className="rounded-full bg-orange-100 px-1.5 py-0.2 text-[11px] font-semibold text-orange-700">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 lg:flex">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            No Paid API Keys
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            title="Discovery & Verification Settings"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
