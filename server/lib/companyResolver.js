import dns from 'node:dns/promises';
import * as cheerio from 'cheerio';
import { normalizeDomain } from './emailUtils.js';

const COMMON_TLDS = ['com', 'io', 'ai', 'co', 'app', 'dev', 'org', 'net'];

const GENERIC_SKIP_DOMAINS = new Set([
  'wikipedia.org',
  'wikidata.org',
  'linkedin.com',
  'twitter.com',
  'x.com',
  'facebook.com',
  'instagram.com',
  'youtube.com',
  'github.com',
  'crunchbase.com',
  'bloomberg.com',
  'glassdoor.com',
  'indeed.com',
  'duckduckgo.com',
  'google.com',
  'bing.com',
  'yahoo.com'
]);

function looksLikeDomainOrUrl(query) {
  const trimmed = query.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (trimmed.includes(' ')) return false;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed);
}

function slugifyCompanyName(name) {
  return name
    .toLowerCase()
    .replace(/\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|gmbh|plc|technologies|tech|labs|hq)\b\.?/g, ' ')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '');
}

async function checkDomainHasMx(domain) {
  try {
    const records = await Promise.race([
      dns.resolveMx(domain),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DNS timeout')), 2000))
    ]);
    return Array.isArray(records) && records.length > 0;
  } catch {
    return false;
  }
}

async function fetchSiteMetadata(httpClient, domain) {
  const url = `https://${domain}/`;
  const res = await httpClient.fetchText(url, { timeout: 4500 });
  if (!res.ok || !res.text) return null;

  const finalDomain = normalizeDomain(res.finalUrl || domain) || domain;
  const $ = cheerio.load(res.text);
  const title = ($('title').first().text() || '').replace(/\s+/g, ' ').trim();
  const ogSiteName = ($('meta[property="og:site_name"]').attr('content') || '').trim();
  const description = (
    $('meta[name="description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim();

  let favicon =
    $('link[rel="icon"]').attr('href') ||
    $('link[rel="shortcut icon"]').attr('href') ||
    $('link[rel="apple-touch-icon"]').attr('href') ||
    '';
  if (favicon && !favicon.startsWith('http')) {
    try {
      favicon = new URL(favicon, `https://${finalDomain}`).toString();
    } catch {
      favicon = '';
    }
  }

  return {
    domain: finalDomain,
    website: `https://${finalDomain}`,
    title,
    ogSiteName,
    description,
    logoUrl: favicon || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(finalDomain)}&sz=128`
  };
}

/**
 * Queries Wikidata for company entity details, official website (P856), CEO (P169), and founders (P112).
 */
async function resolveFromWikidata(httpClient, query) {
  const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
    query
  )}&language=en&limit=6&format=json`;
  const searchRes = await httpClient.fetchJson(searchUrl, { timeout: 5000 });
  if (!searchRes.ok || !searchRes.data?.search?.length) return [];

  const ids = searchRes.data.search.map((s) => s.id).slice(0, 5);
  const entityUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join(
    '|'
  )}&props=claims|labels|descriptions|sitelinks&languages=en&format=json`;
  const entRes = await httpClient.fetchJson(entityUrl, { timeout: 5000 });
  if (!entRes.ok || !entRes.data?.entities) return [];

  const personEntityIds = new Set();
  const rawEntries = [];

  const EXEC_PROPS = [
    ['P169', 'CEO'],
    ['P112', 'Founder'],
    ['P488', 'Chairperson'],
    ['P3320', 'Board Member'],
    ['P1037', 'Director / Executive']
  ];

  for (const id of ids) {
    const ent = entRes.data.entities[id];
    if (!ent?.claims?.P856?.length) continue;

    const websiteVal = ent.claims.P856[0]?.mainsnak?.datavalue?.value;
    const domain = normalizeDomain(websiteVal);
    if (!domain || GENERIC_SKIP_DOMAINS.has(domain)) continue;

    const execIds = [];
    for (const [prop, roleLabel] of EXEC_PROPS) {
      for (const claim of ent.claims[prop] || []) {
        // Skip former executives/founders who have a P582 (end time) qualifier
        if (claim?.qualifiers?.P582?.length) continue;
        const pid = claim?.mainsnak?.datavalue?.value?.id;
        if (pid) {
          personEntityIds.add(pid);
          execIds.push({ id: pid, role: roleLabel });
        }
      }
    }

    rawEntries.push({
      name: ent.labels?.en?.value || query,
      description: ent.descriptions?.en?.value || '',
      domain,
      website: `https://${domain}`,
      logoUrl: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
      enwikiTitle: ent.sitelinks?.enwiki?.title || null,
      source: 'Wikidata',
      execIds,
      confidence: 85
    });
  }

  // Batch fetch CEO/Founder names from Wikidata if any were found
  const personNames = new Map();
  if (personEntityIds.size > 0) {
    const pids = Array.from(personEntityIds).slice(0, 15);
    const pUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${pids.join(
      '|'
    )}&props=labels&languages=en&format=json`;
    const pRes = await httpClient.fetchJson(pUrl, { timeout: 4500 });
    if (pRes.ok && pRes.data?.entities) {
      for (const [pid, pEnt] of Object.entries(pRes.data.entities)) {
        const label = pEnt?.labels?.en?.value;
        if (label) personNames.set(pid, label);
      }
    }
  }

  return rawEntries.map((entry) => ({
    name: entry.name,
    description: entry.description,
    domain: entry.domain,
    website: entry.website,
    logoUrl: entry.logoUrl,
    enwikiTitle: entry.enwikiTitle,
    source: entry.source,
    confidence: entry.confidence,
    executives: entry.execIds
      .map((ex) => ({ name: personNames.get(ex.id), title: ex.role, source: 'Wikidata' }))
      .filter((ex) => Boolean(ex.name))
  }));
}

/**
 * Searches GitHub organizations for a matching company name and extracts their official blog/website domain.
 */
async function resolveFromGitHubOrgs(httpClient, query, githubToken = '') {
  const headers = githubToken ? { Authorization: `Bearer ${githubToken}` } : {};
  const url = `https://api.github.com/search/users?q=${encodeURIComponent(query)}+type:org&per_page=4`;
  const res = await httpClient.fetchJson(url, { headers, timeout: 5000 });
  if (!res.ok || !res.data?.items?.length) return [];

  const candidates = [];
  for (const item of res.data.items.slice(0, 2)) {
    const orgRes = await httpClient.fetchJson(`https://api.github.com/orgs/${item.login}`, {
      headers,
      timeout: 4500
    });
    if (!orgRes.ok || !orgRes.data) continue;
    const org = orgRes.data;
    const domain = normalizeDomain(org.blog || org.email || '');
    if (!domain || GENERIC_SKIP_DOMAINS.has(domain)) continue;

    candidates.push({
      name: org.name || org.login,
      description: org.description || '',
      domain,
      website: `https://${domain}`,
      logoUrl: org.avatar_url || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
      source: 'GitHub Org',
      githubOrg: org.login,
      confidence: org.is_verified ? 92 : 82,
      executives: []
    });
  }

  return candidates;
}

/**
 * Tries Clearbit's company autocomplete endpoint if accessible.
 */
async function resolveFromClearbit(httpClient, query) {
  const url = `https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(query)}`;
  const res = await httpClient.fetchJson(url, { timeout: 3500 });
  if (!res.ok || !Array.isArray(res.data)) return [];

  return res.data
    .map((item, idx) => {
      const domain = normalizeDomain(item.domain);
      if (!domain || GENERIC_SKIP_DOMAINS.has(domain)) return null;
      return {
        name: item.name || domain,
        description: '',
        domain,
        website: `https://${domain}`,
        logoUrl: item.logo || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
        source: 'Company Directory',
        confidence: Math.max(70, 90 - idx * 5),
        executives: []
      };
    })
    .filter(Boolean);
}

/**
 * Probes common TLDs (`<slug>.com`, `.io`, `.ai`, etc.) when direct APIs return few matches.
 */
async function resolveByTldProbing(httpClient, query) {
  const slug = slugifyCompanyName(query);
  if (!slug || slug.length < 2 || slug.length > 32) return [];

  const queryLower = query.trim().toLowerCase();
  const candidates = [];

  const probes = COMMON_TLDS.slice(0, 6).map(async (tld) => {
    const domain = `${slug}.${tld}`;
    const hasMx = await checkDomainHasMx(domain);
    if (!hasMx) return null;

    const meta = await fetchSiteMetadata(httpClient, domain);
    if (!meta) return null;

    const titleAndSite = `${meta.title} ${meta.ogSiteName}`.toLowerCase();
    const nameMatch = titleAndSite.includes(queryLower) || titleAndSite.includes(slug);
    return {
      name: meta.ogSiteName || meta.title.split(/[|\-–—:]/)[0].trim() || query,
      description: meta.description,
      domain: meta.domain,
      website: meta.website,
      logoUrl: meta.logoUrl,
      source: 'Direct Domain Probe',
      confidence: nameMatch ? 80 : 60,
      executives: []
    };
  });

  const resolved = await Promise.allSettled(probes);
  for (const r of resolved) {
    if (r.status === 'fulfilled' && r.value) candidates.push(r.value);
  }
  return candidates;
}

/**
 * Fallback search via DuckDuckGo HTML if other resolvers found nothing.
 */
async function resolveFromDuckDuckGo(httpClient, query) {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`${query} official website`)}`;
  const res = await httpClient.fetchText(url, { timeout: 5000 });
  if (!res.ok || !res.text || res.challengeDetected) return [];

  const $ = cheerio.load(res.text);
  const results = [];
  $('a.result__a').each((_, el) => {
    const href = $(el).attr('href') || '';
    const title = $(el).text().trim();
    let targetUrl = href;
    if (href.includes('uddg=')) {
      try {
        const u = new URL(href, 'https://html.duckduckgo.com');
        targetUrl = u.searchParams.get('uddg') || href;
      } catch {
        // Keep href as-is
      }
    }
    const domain = normalizeDomain(targetUrl);
    if (!domain || GENERIC_SKIP_DOMAINS.has(domain)) return;
    results.push({
      name: title.split(/[|\-–—]/)[0].trim() || query,
      description: '',
      domain,
      website: `https://${domain}`,
      logoUrl: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
      source: 'Web Search',
      confidence: 65,
      executives: []
    });
  });

  return results.slice(0, 4);
}

/**
 * Resolves a company name OR domain into ranked company candidates and metadata.
 */
export async function resolveCompany(input, { httpClient, githubToken = '' }) {
  const trimmed = (input || '').trim();
  if (!trimmed) {
    return { query: '', primary: null, candidates: [] };
  }

  // Case 1: User already entered a domain or URL
  if (looksLikeDomainOrUrl(trimmed)) {
    const domain = normalizeDomain(trimmed);
    if (!domain) {
      return { query: trimmed, primary: null, candidates: [] };
    }

    const [siteMeta, wikiMatches, ghMatches] = await Promise.all([
      fetchSiteMetadata(httpClient, domain).catch(() => null),
      resolveFromWikidata(httpClient, domain.split('.')[0]).catch(() => []),
      resolveFromGitHubOrgs(httpClient, domain.split('.')[0], githubToken).catch(() => [])
    ]);

    const wikiMatch = wikiMatches.find((w) => w.domain === domain);
    const ghMatch = ghMatches.find((g) => g.domain === domain);

    const primary = {
      name:
        siteMeta?.ogSiteName ||
        wikiMatch?.name ||
        ghMatch?.name ||
        siteMeta?.title?.split(/[|\-–—:]/)[0]?.trim() ||
        domain,
      description: siteMeta?.description || wikiMatch?.description || ghMatch?.description || '',
      domain: siteMeta?.domain || domain,
      website: siteMeta?.website || `https://${domain}`,
      logoUrl:
        siteMeta?.logoUrl ||
        ghMatch?.logoUrl ||
        `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
      source: 'Direct Domain',
      githubOrg: ghMatch?.githubOrg || null,
      enwikiTitle: wikiMatch?.enwikiTitle || null,
      executives: wikiMatch?.executives || [],
      confidence: 99
    };

    return { query: trimmed, primary, candidates: [primary] };
  }

  // Case 2: User entered a company name — run free parallel resolvers
  const [clearbitRes, wikiRes, ghRes, probeRes] = await Promise.allSettled([
    resolveFromClearbit(httpClient, trimmed),
    resolveFromWikidata(httpClient, trimmed),
    resolveFromGitHubOrgs(httpClient, trimmed, githubToken),
    resolveByTldProbing(httpClient, trimmed)
  ]);

  let allCandidates = [];
  for (const r of [clearbitRes, wikiRes, ghRes, probeRes]) {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) {
      allCandidates.push(...r.value);
    }
  }

  // Only hit DuckDuckGo HTML if we still have zero candidates
  if (allCandidates.length === 0) {
    const ddg = await resolveFromDuckDuckGo(httpClient, trimmed).catch(() => []);
    allCandidates.push(...ddg);
  }

  // Deduplicate & merge signals per domain
  const byDomain = new Map();
  const querySlug = slugifyCompanyName(trimmed);

  for (const item of allCandidates) {
    const existing = byDomain.get(item.domain);
    if (!existing) {
      byDomain.set(item.domain, {
        ...item,
        sources: [item.source],
        executives: [...(item.executives || [])]
      });
    } else {
      existing.confidence = Math.min(98, Math.max(existing.confidence, item.confidence) + 6);
      if (!existing.description && item.description) existing.description = item.description;
      if (!existing.githubOrg && item.githubOrg) existing.githubOrg = item.githubOrg;
      if (!existing.enwikiTitle && item.enwikiTitle) existing.enwikiTitle = item.enwikiTitle;
      if (item.logoUrl && existing.logoUrl.includes('google.com/s2/favicons')) {
        existing.logoUrl = item.logoUrl;
      }
      if (!existing.sources.includes(item.source)) existing.sources.push(item.source);
      for (const ex of item.executives || []) {
        if (!existing.executives.some((e) => e.name === ex.name)) {
          existing.executives.push(ex);
        }
      }
    }
  }

  // Boost exact domain-slug matches (e.g. "stripe" -> "stripe.com")
  const ranked = Array.from(byDomain.values()).map((c) => {
    const domainBase = c.domain.split('.')[0];
    let score = c.confidence;
    if (domainBase === querySlug) score += 12;
    if (c.domain.endsWith('.com') && domainBase === querySlug) score += 5;
    if (c.name.toLowerCase() === trimmed.toLowerCase()) score += 8;
    return { ...c, score };
  });

  ranked.sort((a, b) => b.score - a.score);
  const topCandidates = ranked.slice(0, 6);

  // Enrich the #1 match with live site metadata (title/description/logo) if missing
  if (topCandidates.length > 0) {
    const top = topCandidates[0];
    if (!top.description || top.logoUrl.includes('google.com/s2/favicons')) {
      const meta = await fetchSiteMetadata(httpClient, top.domain).catch(() => null);
      if (meta) {
        if (!top.description && meta.description) top.description = meta.description;
        if (meta.logoUrl) top.logoUrl = meta.logoUrl;
        if (meta.domain && meta.domain !== top.domain) {
          top.domain = meta.domain;
          top.website = meta.website;
        }
      }
    }
  }

  return {
    query: trimmed,
    primary: topCandidates[0] || null,
    candidates: topCandidates
  };
}
