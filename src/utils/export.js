export function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(val) {
  const s = val == null ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportLeadsToCsv(leads, filenamePrefix = 'open-hunter-leads') {
  const headers = [
    'Email',
    'Full Name',
    'First Name',
    'Last Name',
    'Job Title / Role',
    'Type',
    'Department',
    'Discovery Method',
    'Pattern Used',
    'Confidence',
    'Status',
    'Gravatar Verified',
    'Sources'
  ];

  const rows = leads.map((l) => [
    l.email,
    l.fullName || '',
    l.firstName || '',
    l.lastName || '',
    l.title || '',
    l.type || '',
    l.department || '',
    l.discoveryMethod || '',
    l.patternUsed || '',
    l.confidence ?? '',
    l.statusLabel || '',
    l.hasGravatar ? 'Yes' : 'No',
    (l.sources || []).map((s) => `${s.name}: ${s.url}`).join(' | ')
  ]);

  const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  downloadFile(`${filenamePrefix}.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportLeadsToJson(leads, companyMeta = null, filenamePrefix = 'open-hunter-leads') {
  const payload = {
    exportedAt: new Date().toISOString(),
    company: companyMeta,
    count: leads.length,
    leads
  };
  downloadFile(`${filenamePrefix}.json`, JSON.stringify(payload, null, 2), 'application/json');
}

export function exportCompaniesToCsv(companies, filenamePrefix = 'open-hunter-us-companies') {
  const headers = [
    'Company Name',
    'Domain',
    'Website',
    'Growth Stage',
    'Stage Detail',
    'Industry',
    'City',
    'State',
    'Region',
    'Country',
    'Founded',
    'Employee Range',
    'Ticker',
    'Description',
    'Source'
  ];

  const rows = companies.map((c) => [
    c.name || '',
    c.domain || '',
    c.website || '',
    c.stageLabel || c.stage || '',
    c.stageDetail || '',
    c.industry || '',
    c.city || '',
    c.state || '',
    c.region || '',
    c.country || 'United States',
    c.founded ?? '',
    c.employeeRange || '',
    c.ticker || '',
    c.description || '',
    c.source || ''
  ]);

  const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  downloadFile(`${filenamePrefix}.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportCompaniesToJson(companies, filterMeta = null, filenamePrefix = 'open-hunter-us-companies') {
  const payload = {
    exportedAt: new Date().toISOString(),
    filters: filterMeta,
    count: companies.length,
    companies
  };
  downloadFile(`${filenamePrefix}.json`, JSON.stringify(payload, null, 2), 'application/json');
}

export function exportColdEmailsToCsv(items, filenamePrefix = 'open-hunter-cold-emails') {
  const headers = [
    'Company Name',
    'Domain',
    'Growth Stage',
    'Industry',
    'Location',
    'Recipient Name',
    'Recipient Email',
    'Template Angle',
    'Subject',
    'Email Body'
  ];

  const rows = items.map((item) => [
    item.company?.name || '',
    item.company?.domain || '',
    item.company?.stageLabel || item.company?.stage || '',
    item.company?.industry || '',
    item.company?.city && item.company?.state ? `${item.company.city}, ${item.company.state}` : '',
    item.recipient?.recipientName || '',
    item.recipient?.recipientEmail || '',
    item.template?.templateName || '',
    item.template?.subject || '',
    item.template?.body || ''
  ]);

  const csv = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  downloadFile(`${filenamePrefix}.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportColdEmailsToJson(items, meta = null, filenamePrefix = 'open-hunter-cold-emails') {
  const payload = {
    exportedAt: new Date().toISOString(),
    meta,
    count: items.length,
    items
  };
  downloadFile(`${filenamePrefix}.json`, JSON.stringify(payload, null, 2), 'application/json');
}

export function formatRelativeTime(isoString) {
  if (!isoString) return '';
  const diffMs = Date.now() - new Date(isoString).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
