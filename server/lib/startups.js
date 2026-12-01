import { normalizeDomain } from './emailUtils.js';
import {
  getRegionForState,
  STAGE_MAP,
  STARTUP_STAGES,
  US_COMPANIES,
  US_STATE_NAMES
} from './usCompaniesData.js';

export { STARTUP_STAGES, US_STATE_NAMES, US_COMPANIES };

const LIVE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let secCache = { expiresAt: 0, items: [] };
let ycCache = { expiresAt: 0, items: [] };

const NON_COMPANY_HOSTS = new Set([
  'github.com',
  'gist.github.com',
  'gitlab.com',
  'youtube.com',
  'youtu.be',
  'vimeo.com',
  'twitter.com',
  'x.com',
  'linkedin.com',
  'medium.com',
  'substack.com',
  'arxiv.org',
  'news.ycombinator.com',
  'reddit.com',
  'www.reddit.com',
  'old.reddit.com',
  'redd.it',
  'imgur.com',
  'i.redd.it',
  'v.redd.it',
  'wikipedia.org',
  'docs.google.com',
  'drive.google.com',
  'npmjs.com',
  'pypi.org'
]);

const ACRONYMS = new Set([
  'AI',
  'US',
  'USA',
  'IBM',
  'HP',
  'GE',
  'GM',
  'AT&T',
  'AMD',
  'SAP',
  'ADP',
  'CME',
  'CSX',
  'CVS',
  'UPS',
  'JPM',
  'PNC',
  'RBC',
  'TD',
  'RTX',
  'LMT',
  'NOC',
  'HCA',
  'IT',
  'IP',
  'LP',
  'LLC',
  'INC',
  'CORP',
  'LTD',
  'PLC',
  'CO',
  'N.A.',
  'NA',
  'B2B',
  'SAAS'
]);

/**
 * Formats uppercase SEC company titles into readable title case while preserving common acronyms.
 */
export function formatCompanyTitle(rawTitle = '') {
  const cleaned = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned !== cleaned.toUpperCase()) return cleaned;

  return cleaned
    .split(' ')
    .map((word, idx) => {
      const bare = word.replace(/[.,/]+$/g, '');
      const suffix = word.slice(bare.length);
      if (ACRONYMS.has(bare)) {
        if (bare === 'INC' || bare === 'CORP' || bare === 'LTD') {
          return bare.charAt(0) + bare.slice(1).toLowerCase() + suffix;
        }
        return bare + suffix;
      }
      if (idx > 0 && ['OF', 'AND', 'THE', 'FOR', 'IN', 'ON'].includes(bare)) {
        return bare.toLowerCase() + suffix;
      }
      return bare.charAt(0).toUpperCase() + bare.slice(1).toLowerCase() + suffix;
    })
    .join(' ');
}

function parseUsCityState(allLocations = '') {
  const firstLoc = String(allLocations || '').split(';')[0].trim();
  const stateMatch = firstLoc.match(/,\s*([A-Z]{2})(?:\s*,\s*(?:USA|US|United States))?$/i);
  if (stateMatch) {
    const code = stateMatch[1].toUpperCase();
    if (US_STATE_NAMES[code]) {
      const city = firstLoc.slice(0, stateMatch.index).split(',')[0].trim() || 'United States';
      return { city, state: code };
    }
  }
  return { city: firstLoc.split(',')[0].trim() || 'United States', state: 'US' };
}

function inferYcStage(row) {
  const status = String(row.status || '').toLowerCase();
  const ycStage = String(row.stage || '').toLowerCase();
  const teamSize = Number(row.team_size || 0);
  const batch = String(row.batch || '').toUpperCase();

  if (status === 'public') return 'established';
  if (ycStage === 'growth' || teamSize >= 150) return 'growth';
  if (teamSize >= 50) return 'series-b';
  if (teamSize >= 15) return 'series-a';
  if (/25|26/.test(batch) || Number(row.year_founded) >= 2025) return 'newly-founded';
  if (/24/.test(batch) || Number(row.year_founded) === 2024) return 'pre-seed';
  return 'seed';
}

function mapYcIndustry(industries = [], tags = []) {
  const joined = [...(industries || []), ...(tags || [])].join(' ').toLowerCase();
  if (/\b(ai|artificial intelligence|machine learning|generative ai|llm)\b/.test(joined)) return 'AI & Machine Learning';
  if (/\b(developer|devtools|open source|api|infrastructure)\b/.test(joined)) return 'Developer Tools';
  if (/\b(fintech|payments|banking|insurance|finance|crypto)\b/.test(joined)) return 'Fintech';
  if (/\b(health|biotech|medical|bio|therapeutics|clinical)\b/.test(joined)) return 'Healthcare & Biotech';
  if (/\b(security|cyber|privacy|compliance)\b/.test(joined)) return 'Cybersecurity';
  if (/\b(climate|energy|clean|solar|carbon)\b/.test(joined)) return 'Climate & Energy';
  if (/\b(robotics|hardware|aerospace|defense|space|drone)\b/.test(joined)) return 'Robotics, Hardware & Defense';
  if (/\b(consumer|marketplace|retail|e-commerce|ecommerce)\b/.test(joined)) return 'Consumer & E-Commerce';
  if (/\b(logistics|supply chain|manufacturing|industrial)\b/.test(joined)) return 'Logistics & Industrial';
  return 'Enterprise SaaS';
}

/**
 * Fetches US startups from the open-source Y Combinator companies JSON index (yc-oss/api).
 */
export async function fetchYcOssUsCompanies(httpClient) {
  if (!httpClient?.fetchJson) {
    return { status: 'unavailable', companies: [] };
  }
  if (ycCache.items.length > 0 && Date.now() < ycCache.expiresAt) {
    return { status: 'ok', companies: ycCache.items, cached: true };
  }

  const res = await httpClient.fetchJson('https://yc-oss.github.io/api/companies/all.json', {
    timeout: 9000,
    maxBytes: 15 * 1024 * 1024
  });

  if (!res.ok || !Array.isArray(res.data)) {
    return { status: res.rateLimited ? 'rate_limited' : 'unavailable', companies: [] };
  }

  const items = [];
  const seenDomains = new Set();

  for (const row of res.data) {
    if (!row?.name || !row?.website) continue;
    const regions = Array.isArray(row.regions) ? row.regions : [];
    const loc = String(row.all_locations || '');
    const isUs =
      regions.includes('United States of America') ||
      /\b(USA|United States)\b/i.test(loc) ||
      /,\s*[A-Z]{2},\s*USA$/i.test(loc);
    if (!isUs) continue;

    const domain = normalizeDomain(row.website);
    if (!domain || NON_COMPANY_HOSTS.has(domain) || seenDomains.has(domain)) continue;
    seenDomains.add(domain);

    const stage = inferYcStage(row);
    const { city, state } = parseUsCityState(loc);
    const teamSize = Number(row.team_size || 0);
    const employeeRange =
      teamSize >= 1000
        ? '1,000-5,000'
        : teamSize >= 200
          ? '201-500'
          : teamSize >= 50
            ? '51-200'
            : teamSize >= 11
              ? '11-50'
              : '1-10';

    items.push({
      id: `yc-${row.slug || domain}`,
      name: String(row.name).trim(),
      domain,
      website: `https://${domain}`,
      stage,
      stageLabel: STAGE_MAP[stage].label,
      stageOrder: STAGE_MAP[stage].order,
      stageDetail: row.batch ? `YC ${row.batch} · ${row.status || 'Active'}` : `YC · ${row.status || 'Active'}`,
      industry: mapYcIndustry(row.industries, row.tags),
      city,
      state,
      stateName: US_STATE_NAMES[state] || 'United States',
      region: state !== 'US' ? getRegionForState(state) : 'National',
      country: 'United States',
      founded: row.year_founded || null,
      employeeRange,
      description: String(row.one_liner || row.long_description || '').slice(0, 200),
      source: 'Y Combinator OSS'
    });
  }

  ycCache = { expiresAt: Date.now() + LIVE_CACHE_TTL_MS, items };
  return { status: 'ok', companies: items, cached: false };
}

/**
 * Fetches official US SEC EDGAR reporting companies list (~10,000+ public/reporting entities).
 */
export async function fetchSecEdgarCompanies(httpClient) {
  if (!httpClient?.fetchJson) {
    return { status: 'unavailable', companies: [] };
  }
  if (secCache.items.length > 0 && Date.now() < secCache.expiresAt) {
    return { status: 'ok', companies: secCache.items, cached: true };
  }

  const res = await httpClient.fetchJson('https://www.sec.gov/files/company_tickers.json', {
    timeout: 8000,
    maxBytes: 6 * 1024 * 1024,
    headers: {
      'User-Agent': 'OpenHunter-StartupsDirectory/1.0 (contact@localhost)'
    }
  });

  if (!res.ok || !res.data || typeof res.data !== 'object') {
    return { status: res.rateLimited ? 'rate_limited' : 'unavailable', companies: [] };
  }

  const entries = Object.values(res.data);
  const items = [];
  for (const row of entries) {
    if (!row?.title || !row?.ticker) continue;
    const cikPadded = String(row.cik_str || '').padStart(10, '0');
    const name = formatCompanyTitle(row.title);
    const ticker = String(row.ticker).toUpperCase();
    items.push({
      id: `sec-${cikPadded}`,
      name,
      domain: '',
      website: `https://www.sec.gov/edgar/browse/?CIK=${cikPadded}`,
      ticker,
      cik: cikPadded,
      stage: 'established',
      stageLabel: STAGE_MAP.established.label,
      stageOrder: STAGE_MAP.established.order,
      stageDetail: `SEC EDGAR · ${ticker}`,
      industry: 'Public / SEC Reporting',
      city: 'United States',
      state: 'US',
      stateName: 'United States (SEC)',
      region: 'National',
      country: 'United States',
      founded: null,
      employeeRange: 'Public / Reporting',
      description: `SEC-registered US reporting company (Ticker: ${ticker}, CIK: ${cikPadded}). Click Find Emails to auto-resolve domain & OSINT contacts.`,
      source: 'SEC EDGAR'
    });
  }

  secCache = { expiresAt: Date.now() + LIVE_CACHE_TTL_MS, items };
  return { status: 'ok', companies: items, cached: false };
}

/**
 * Fetches recent Launch HN / Show HN startups from Hacker News Algolia API (zero-key public endpoint).
 */
export async function fetchHnLaunchStartups(httpClient, query = '') {
  if (!httpClient?.fetchJson) {
    return { status: 'unavailable', companies: [] };
  }

  const trimmed = String(query || '').trim();
  const hnQuery = trimmed ? `${trimmed} HN` : 'Launch HN';
  const url = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(
    hnQuery
  )}&tags=story&hitsPerPage=45`;

  const res = await httpClient.fetchJson(url, { timeout: 6000 });
  if (!res.ok || !Array.isArray(res.data?.hits)) {
    return { status: res.rateLimited ? 'rate_limited' : 'unavailable', companies: [] };
  }

  const seenDomains = new Set();
  const items = [];

  for (const hit of res.data.hits) {
    const title = String(hit.title || '').trim();
    const isLaunch = /^launch\s+hn\s*:/i.test(title);
    const isShow = /^show\s+hn\s*:/i.test(title);
    if (!isLaunch && !isShow) continue;

    const domain = hit.url ? normalizeDomain(hit.url) : '';
    if (!domain || NON_COMPANY_HOSTS.has(domain) || seenDomains.has(domain)) continue;
    seenDomains.add(domain);

    const stripped = title
      .replace(/^(launch|show)\s+hn\s*:\s*/i, '')
      .replace(/\s*\(YC\s+[SWF]\d{2,4}\)\s*/gi, ' ')
      .trim();

    const ycMatch = title.match(/\((YC\s+[SWF]\d{2,4})\)/i);
    const dashSplit = stripped.split(/\s+[–—-]\s+/);
    const rawName = (dashSplit[0] || stripped).slice(0, 60).trim();
    const description =
      dashSplit.length > 1
        ? dashSplit.slice(1).join(' — ').trim()
        : stripped;

    const createdYear = hit.created_at ? new Date(hit.created_at).getUTCFullYear() : new Date().getUTCFullYear();
    const stage = ycMatch || isLaunch ? 'pre-seed' : 'newly-founded';

    items.push({
      id: `hn-${hit.objectID || domain}`,
      name: rawName || domain,
      domain,
      website: `https://${domain}`,
      stage,
      stageLabel: STAGE_MAP[stage].label,
      stageOrder: STAGE_MAP[stage].order,
      stageDetail: ycMatch ? `${ycMatch[1].toUpperCase()} · Launch HN` : isLaunch ? 'Launch HN' : 'Show HN',
      industry: 'Enterprise SaaS',
      city: 'US / Remote',
      state: 'US',
      stateName: 'United States / HN',
      region: 'National',
      country: 'United States',
      founded: createdYear,
      employeeRange: '1-10',
      description,
      hnUrl: `https://news.ycombinator.com/item?id=${hit.objectID}`,
      source: 'Hacker News'
    });
  }

  return { status: 'ok', companies: items };
}

/**
 * Fetches recent founder-shared startups from public Reddit feeds (r/startups & r/SaaS).
 * Gracefully degrades if rate-limited or blocked without attempting any anti-bot bypasses.
 */
export async function fetchRedditStartups(httpClient, query = '') {
  if (!httpClient?.fetchJson) {
    return { status: 'unavailable', companies: [] };
  }

  const trimmed = String(query || '').trim();
  const urls = trimmed
    ? [
        `https://www.reddit.com/r/startups/search.json?q=${encodeURIComponent(trimmed)}&restrict_sr=1&sort=new&limit=25`,
        `https://www.reddit.com/r/SaaS/search.json?q=${encodeURIComponent(trimmed)}&restrict_sr=1&sort=new&limit=25`
      ]
    : [
        'https://www.reddit.com/r/startups/new.json?limit=25',
        'https://www.reddit.com/r/SaaS/new.json?limit=25'
      ];

  const responses = await Promise.all(
    urls.map((url) => httpClient.fetchJson(url, { timeout: 5000, apiStyle: true }))
  );

  const anyOk = responses.some((r) => r.ok && Array.isArray(r.data?.data?.children));
  if (!anyOk) {
    const rateLimited = responses.some((r) => r.rateLimited || r.challengeDetected);
    return { status: rateLimited ? 'rate_limited' : 'unavailable', companies: [] };
  }

  const seenDomains = new Set();
  const items = [];

  for (const res of responses) {
    const children = res.data?.data?.children || [];
    for (const child of children) {
      const post = child?.data;
      if (!post) continue;

      let domain = post.url ? normalizeDomain(post.url) : '';
      if (!domain || NON_COMPANY_HOSTS.has(domain)) {
        const bodyUrlMatch = String(post.selftext || '').match(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/i);
        domain = bodyUrlMatch ? normalizeDomain(bodyUrlMatch[0]) : '';
      }
      if (!domain || NON_COMPANY_HOSTS.has(domain) || seenDomains.has(domain)) continue;
      seenDomains.add(domain);

      const nameFromDomain = domain.split('.')[0];
      const formattedName = nameFromDomain.charAt(0).toUpperCase() + nameFromDomain.slice(1);
      const createdYear = post.created_utc ? new Date(post.created_utc * 1000).getUTCFullYear() : new Date().getUTCFullYear();

      items.push({
        id: `reddit-${post.id || domain}`,
        name: formattedName,
        domain,
        website: `https://${domain}`,
        stage: 'newly-founded',
        stageLabel: STAGE_MAP['newly-founded'].label,
        stageOrder: STAGE_MAP['newly-founded'].order,
        stageDetail: `r/${post.subreddit || 'startups'}`,
        industry: 'Enterprise SaaS',
        city: 'US / Community',
        state: 'US',
        stateName: 'United States / Reddit',
        region: 'National',
        country: 'United States',
        founded: createdYear,
        employeeRange: '1-10',
        description: String(post.title || '').slice(0, 180),
        source: `Reddit r/${post.subreddit || 'startups'}`
      });
    }
  }

  return { status: 'ok', companies: items };
}

function matchesQuery(item, qLower) {
  if (!qLower) return true;
  return (
    item.name.toLowerCase().includes(qLower) ||
    (item.domain && item.domain.toLowerCase().includes(qLower)) ||
    (item.ticker && item.ticker.toLowerCase().includes(qLower)) ||
    (item.industry && item.industry.toLowerCase().includes(qLower)) ||
    (item.city && item.city.toLowerCase().includes(qLower)) ||
    (item.state && item.state.toLowerCase() === qLower) ||
    (item.stateName && item.stateName.toLowerCase().includes(qLower)) ||
    (item.stageLabel && item.stageLabel.toLowerCase().includes(qLower)) ||
    (item.stageDetail && item.stageDetail.toLowerCase().includes(qLower)) ||
    (item.description && item.description.toLowerCase().includes(qLower))
  );
}

function filterCompanies(companies, filters, { ignoreStage = false } = {}) {
  const qLower = String(filters.q || '').trim().toLowerCase();
  const stage = ignoreStage ? 'all' : String(filters.stage || 'all').toLowerCase();
  const state = String(filters.state || 'all').toUpperCase();
  const region = String(filters.region || 'all');
  const industry = String(filters.industry || 'all');

  return companies.filter((c) => {
    if (stage !== 'all' && c.stage !== stage) return false;
    if (state !== 'ALL' && c.state !== state) return false;
    if (region !== 'all' && c.region !== region) return false;
    if (industry !== 'all' && c.industry !== industry) return false;
    if (!matchesQuery(c, qLower)) return false;
    return true;
  });
}

function sortCompanies(companies, sortBy = 'stage') {
  const list = [...companies];
  switch (sortBy) {
    case 'stage_desc':
      return list.sort((a, b) => (b.stageOrder - a.stageOrder) || a.name.localeCompare(b.name));
    case 'name':
      return list.sort((a, b) => a.name.localeCompare(b.name));
    case 'founded_desc':
      return list.sort((a, b) => ((b.founded || 0) - (a.founded || 0)) || a.name.localeCompare(b.name));
    case 'founded_asc':
      return list.sort((a, b) => ((a.founded || 9999) - (b.founded || 9999)) || a.name.localeCompare(b.name));
    case 'stage':
    default:
      return list.sort((a, b) => (a.stageOrder - b.stageOrder) || a.name.localeCompare(b.name));
  }
}

function buildFacets(allCompanies, filters) {
  const forStageCounts = filterCompanies(allCompanies, filters, { ignoreStage: true });
  const stageCounts = new Map();
  for (const c of forStageCounts) {
    stageCounts.set(c.stage, (stageCounts.get(c.stage) || 0) + 1);
  }

  const stages = STARTUP_STAGES.map((s) => ({
    ...s,
    count: stageCounts.get(s.id) || 0
  }));

  const stateCounts = new Map();
  const regionCounts = new Map();
  const industryCounts = new Map();

  for (const c of allCompanies) {
    if (c.state && c.state !== 'US') {
      stateCounts.set(c.state, (stateCounts.get(c.state) || 0) + 1);
    }
    if (c.region && c.region !== 'National') {
      regionCounts.set(c.region, (regionCounts.get(c.region) || 0) + 1);
    }
    if (c.industry) {
      industryCounts.set(c.industry, (industryCounts.get(c.industry) || 0) + 1);
    }
  }

  const states = Array.from(stateCounts.entries())
    .map(([code, count]) => ({
      code,
      name: US_STATE_NAMES[code] || code,
      region: getRegionForState(code),
      count
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const regions = ['West', 'Northeast', 'South', 'Midwest'].map((name) => ({
    name,
    count: regionCounts.get(name) || 0
  }));

  const industries = Array.from(industryCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return { stages, states, regions, industries };
}

/**
 * Queries the US companies & startups directory across all stages of growth,
 * optionally blending live free OSINT sources (YC OSS + SEC EDGAR + Hacker News + Reddit).
 */
export async function queryUsCompanies(options = {}, deps = {}) {
  const {
    q = '',
    stage = 'all',
    state = 'all',
    region = 'all',
    industry = 'all',
    sort = 'stage',
    page = 1,
    limit = 60,
    includeLive = false
  } = options;

  const filters = { q, stage, state, region, industry };
  let combined = [...US_COMPANIES];
  const liveMeta = {
    enabled: Boolean(includeLive),
    yc: { status: 'idle', totalAvailable: 0, matched: 0 },
    sec: { status: 'idle', totalAvailable: 0, matched: 0 },
    hn: { status: 'idle', matched: 0 },
    reddit: { status: 'idle', matched: 0 }
  };

  if (includeLive && deps.httpClient) {
    const [ycRes, secRes, hnRes, redditRes] = await Promise.all([
      fetchYcOssUsCompanies(deps.httpClient),
      fetchSecEdgarCompanies(deps.httpClient),
      fetchHnLaunchStartups(deps.httpClient, q),
      fetchRedditStartups(deps.httpClient, q)
    ]);

    const existingNames = new Set(combined.map((c) => c.name.toLowerCase()));
    const existingDomains = new Set(combined.map((c) => c.domain).filter(Boolean));
    const qLower = String(q || '').trim().toLowerCase();

    liveMeta.yc.status = ycRes.status;
    liveMeta.yc.totalAvailable = ycRes.companies.length;
    if (ycRes.companies.length > 0) {
      const ycCandidates = qLower
        ? ycRes.companies.filter((c) => matchesQuery(c, qLower))
        : ycRes.companies.slice(0, 600);
      let addedYc = 0;
      for (const item of ycCandidates) {
        if (item.domain && existingDomains.has(item.domain)) continue;
        if (existingNames.has(item.name.toLowerCase())) continue;
        if (item.domain) existingDomains.add(item.domain);
        existingNames.add(item.name.toLowerCase());
        combined.push(item);
        addedYc++;
      }
      liveMeta.yc.matched = addedYc;
    }

    liveMeta.sec.status = secRes.status;
    liveMeta.sec.totalAvailable = secRes.companies.length;
    if (secRes.companies.length > 0) {
      const secCandidates = qLower
        ? secRes.companies.filter((c) => matchesQuery(c, qLower)).slice(0, 250)
        : secRes.companies.slice(0, 150);

      let addedSec = 0;
      for (const item of secCandidates) {
        if (existingNames.has(item.name.toLowerCase())) continue;
        existingNames.add(item.name.toLowerCase());
        combined.push(item);
        addedSec++;
      }
      liveMeta.sec.matched = addedSec;
    }

    liveMeta.hn.status = hnRes.status;
    if (hnRes.companies.length > 0) {
      let addedHn = 0;
      for (const item of hnRes.companies) {
        if (item.domain && existingDomains.has(item.domain)) continue;
        if (existingNames.has(item.name.toLowerCase())) continue;
        if (item.domain) existingDomains.add(item.domain);
        existingNames.add(item.name.toLowerCase());
        combined.push(item);
        addedHn++;
      }
      liveMeta.hn.matched = addedHn;
    }

    liveMeta.reddit.status = redditRes.status;
    if (redditRes.companies.length > 0) {
      let addedReddit = 0;
      for (const item of redditRes.companies) {
        if (item.domain && existingDomains.has(item.domain)) continue;
        if (existingNames.has(item.name.toLowerCase())) continue;
        if (item.domain) existingDomains.add(item.domain);
        existingNames.add(item.name.toLowerCase());
        combined.push(item);
        addedReddit++;
      }
      liveMeta.reddit.matched = addedReddit;
    }
  }

  const facets = buildFacets(combined, filters);
  const filtered = filterCompanies(combined, filters);
  const sorted = sortCompanies(filtered, sort);

  const exportAll = limit === 'all' || limit === 0;
  const numericLimit = exportAll ? sorted.length || 1 : Math.max(1, Math.min(200, Number(limit) || 60));
  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / numericLimit));
  const safePage = Math.max(1, Math.min(totalPages, Number(page) || 1));
  const start = (safePage - 1) * numericLimit;
  const companies = exportAll ? sorted : sorted.slice(start, start + numericLimit);

  return {
    companies,
    total,
    directoryTotal: combined.length,
    page: safePage,
    limit: numericLimit,
    totalPages,
    facets,
    live: liveMeta
  };
}
