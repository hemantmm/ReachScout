import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Navbar } from './components/Navbar.jsx';
import { SearchHero } from './components/SearchHero.jsx';
import { LiveProgressBar } from './components/LiveProgressBar.jsx';
import { CompanyOverviewCard } from './components/CompanyOverviewCard.jsx';
import { ResultsTable } from './components/ResultsTable.jsx';
import { EmailFinderView } from './components/EmailFinderView.jsx';
import { EmailVerifierView } from './components/EmailVerifierView.jsx';
import { HistoryAndListsView } from './components/HistoryAndListsView.jsx';
import { SettingsModal } from './components/SettingsModal.jsx';
import { StartupDirectoryView } from './components/StartupDirectoryView.jsx';
import { ColdEmailView } from './components/ColdEmailView.jsx';

const TAB_TO_PATH = {
  domain: '/',
  startups: '/startups',
  cemail: '/cemail',
  finder: '/finder',
  verifier: '/verifier',
  saved: '/saved'
};

function getTabFromPathname(pathname = '/') {
  const normalized = (pathname || '/').replace(/\/+$/, '') || '/';
  if (normalized === '/startups') return 'startups';
  if (normalized === '/cemail') return 'cemail';
  if (normalized === '/finder') return 'finder';
  if (normalized === '/verifier') return 'verifier';
  if (normalized === '/saved') return 'saved';
  return 'domain';
}

export default function App() {
  const [activeTab, setActiveTab] = useState(() => getTabFromPathname(window.location.pathname));
  const [coldEmailCompany, setColdEmailCompany] = useState(null);
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [stageMessage, setStageMessage] = useState('');
  const [sources, setSources] = useState({});
  const [result, setResult] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [error, setError] = useState('');

  const [history, setHistory] = useState([]);
  const [savedLeads, setSavedLeads] = useState([]);
  const [settings, setSettings] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const eventSourceRef = useRef(null);

  const savedEmails = useMemo(
    () => new Set(savedLeads.map((l) => l.email.toLowerCase())),
    [savedLeads]
  );

  async function refreshSideData() {
    try {
      const [hRes, lRes, sRes] = await Promise.all([
        fetch('/api/history').then((r) => r.json()),
        fetch('/api/leads').then((r) => r.json()),
        fetch('/api/settings').then((r) => r.json())
      ]);
      setHistory(hRes.history || []);
      setSavedLeads(lRes.leads || []);
      setSettings(sRes);
    } catch {
      // Initial load fallback
    }
  }

  function navigateToTab(tabId) {
    setActiveTab(tabId);
    const targetPath = TAB_TO_PATH[tabId] || '/';
    const currentPath = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
    if (currentPath !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  }

  useEffect(() => {
    refreshSideData();
    const handlePopState = () => {
      setActiveTab(getTabFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      eventSourceRef.current?.close();
    };
  }, []);

  function startDiscovery(searchQuery, overrideDomain = '') {
    const cleanQuery = (searchQuery ?? query).trim();
    if (!cleanQuery && !overrideDomain) return;

    eventSourceRef.current?.close();
    setQuery(cleanQuery);
    navigateToTab('domain');
    setIsSearching(true);
    setError('');
    setResult(null);
    setSources({});
    if (!overrideDomain) setCandidates([]);
    setStageMessage('Resolving official company domain...');

    const params = new URLSearchParams();
    if (cleanQuery) params.set('q', cleanQuery);
    if (overrideDomain) params.set('domain', overrideDomain);

    const es = new EventSource(`/api/discover/stream?${params.toString()}`);
    eventSourceRef.current = es;

    es.addEventListener('stage', (ev) => {
      const data = JSON.parse(ev.data);
      setStageMessage(data.message || '');
    });

    es.addEventListener('company_resolved', (ev) => {
      const data = JSON.parse(ev.data);
      setCandidates(data.candidates || []);
      setResult((prev) => ({
        ...(prev || {}),
        company: data.company,
        candidates: data.candidates || []
      }));
    });

    es.addEventListener('source_update', (ev) => {
      const data = JSON.parse(ev.data);
      setSources(data.sources || {});
    });

    es.addEventListener('complete', (ev) => {
      const data = JSON.parse(ev.data);
      setResult(data);
      setCandidates(data.candidates || []);
      setSources(data.sources || {});
      setIsSearching(false);
      es.close();
      refreshSideData();
    });

    es.addEventListener('error', (ev) => {
      if (ev.data) {
        try {
          const data = JSON.parse(ev.data);
          setError(data.message || 'Discovery failed.');
        } catch {
          setError('Discovery connection interrupted.');
        }
      } else {
        setError('Unable to reach backend discovery server.');
      }
      setIsSearching(false);
      es.close();
    });
  }

  function handleSearchSubmit(e, sampleQuery = null) {
    if (e) e.preventDefault();
    startDiscovery(sampleQuery ?? query, '');
  }

  async function handleToggleSaveLead(lead, company) {
    const emailKey = lead.email.toLowerCase();
    const isSaved = savedEmails.has(emailKey);
    if (isSaved) {
      const res = await fetch(`/api/leads/${encodeURIComponent(emailKey)}`, { method: 'DELETE' });
      const data = await res.json();
      setSavedLeads(data.leads || []);
    } else {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead: {
            ...lead,
            companyName: company?.name || '',
            companyDomain: company?.domain || ''
          }
        })
      });
      const data = await res.json();
      setSavedLeads(data.leads || []);
    }
  }

  async function handleSaveSettings(patch) {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
    const data = await res.json();
    setSettings(data);
  }

  async function handleDeleteHistory(id) {
    await fetch(`/api/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
    setHistory((prev) => prev.filter((h) => h.id !== id));
  }

  async function handleRemoveSavedLead(email) {
    const res = await fetch(`/api/leads/${encodeURIComponent(email)}`, { method: 'DELETE' });
    const data = await res.json();
    setSavedLeads(data.leads || []);
  }

  function handleLoadHistoryItem(item) {
    setQuery(item.company?.name || item.company?.domain || '');
    setResult(item);
    setSources(item.sources || {});
    setCandidates(item.candidates || []);
    setError('');
    setIsSearching(false);
    navigateToTab('domain');
  }

  function handleOpenColdEmail(company) {
    setColdEmailCompany(company);
    navigateToTab('cemail');
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Navbar
        activeTab={activeTab}
        onTabChange={navigateToTab}
        savedCount={savedLeads.length}
        historyCount={history.length}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {activeTab === 'domain' && (
        <main>
          <SearchHero
            query={query}
            onQueryChange={setQuery}
            onSubmit={handleSearchSubmit}
            isSearching={isSearching}
            hasResults={Boolean(result?.leads)}
            candidates={candidates}
            activeDomain={result?.company?.domain}
            onSelectCandidateDomain={(domain) => startDiscovery(query, domain)}
          />

          <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
            {error && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800">
                <strong className="font-semibold">Discovery Error: </strong>
                {error}
              </div>
            )}

            {(isSearching || Object.keys(sources).length > 0) && (
              <LiveProgressBar stageMessage={stageMessage} sources={sources} isSearching={isSearching} />
            )}

            {result?.company && (
              <CompanyOverviewCard
                company={result.company}
                domainInfra={result.domainInfra}
                patternInfo={result.patternInfo}
                stats={result.stats}
                onDraftColdEmail={() => handleOpenColdEmail(result.company)}
              />
            )}

            {result?.leads && (
              <ResultsTable
                leads={result.leads}
                company={result.company}
                savedEmails={savedEmails}
                onToggleSaveLead={handleToggleSaveLead}
              />
            )}
          </div>
        </main>
      )}

      {activeTab === 'startups' && (
        <StartupDirectoryView
          onDiscoverCompany={(company) => startDiscovery(company.name, company.domain || '')}
          onDraftColdEmail={handleOpenColdEmail}
        />
      )}

      {activeTab === 'cemail' && (
        <ColdEmailView
          initialCompany={coldEmailCompany}
          onDiscoverCompany={(company) => startDiscovery(company.name, company.domain || '')}
        />
      )}

      {activeTab === 'finder' && (
        <EmailFinderView savedEmails={savedEmails} onToggleSaveLead={handleToggleSaveLead} />
      )}

      {activeTab === 'verifier' && <EmailVerifierView />}

      {activeTab === 'saved' && (
        <HistoryAndListsView
          savedLeads={savedLeads}
          history={history}
          onLoadHistoryItem={handleLoadHistoryItem}
          onDeleteHistoryItem={handleDeleteHistory}
          onRemoveSavedLead={handleRemoveSavedLead}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />
    </div>
  );
}
