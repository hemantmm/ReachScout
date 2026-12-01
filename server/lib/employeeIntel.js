import * as cheerio from 'cheerio';
import { normalizePersonName } from './emailUtils.js';

function cleanWikiMarkup(raw) {
  return raw
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, ' ')
    .replace(/<ref[^>]*\/?>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\{\{(?:ubl|plainlist|unbulleted list|flatlist|hlist|br separated entries)\s*\|/gi, '\n')
    .replace(/\{\{nowrap\|([^}]+)\}\}/gi, '$1')
    .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\{\{[^}]*\}\}/g, ' ')
    .replace(/[{}[\]']+/g, ' ');
}

function parseInfoboxPeopleLines(wikitext, fieldPattern, defaultRole = 'Executive') {
  const regex = new RegExp(`\\|\\s*(?:${fieldPattern})\\s*=\\s*([\\s\\S]*?)(?=\\n\\s*\\||\\n\\}\\})`, 'i');
  const match = wikitext.match(regex);
  if (!match) return [];

  const cleaned = cleanWikiMarkup(match[1]);
  const people = [];

  for (const rawLine of cleaned.split(/\n|,|\*|;|•/)) {
    const line = rawLine.replace(/\s+/g, ' ').trim();
    if (!line || line.length < 4) continue;

    // Match "Jane Doe (CEO)" or "Jane Doe - CEO"
    const parenMatch = line.match(/^([^(–—-]+?)\s*\(([^)]+)\)\s*$/);
    if (parenMatch) {
      const norm = normalizePersonName(parenMatch[1]);
      if (norm) {
        people.push({ fullName: norm.fullName, title: parenMatch[2].trim(), roleOnly: false });
      }
      continue;
    }

    const dashMatch = line.match(/^([^-–—]+?)\s*[-–—]\s*(.+)$/);
    if (dashMatch) {
      const norm = normalizePersonName(dashMatch[1]);
      if (norm) {
        people.push({ fullName: norm.fullName, title: dashMatch[2].trim(), roleOnly: false });
      }
      continue;
    }

    const norm = normalizePersonName(line);
    if (norm) {
      people.push({ fullName: norm.fullName, title: defaultRole });
    }
  }

  return people;
}

/**
 * Fetches key leadership & founders from Wikipedia's free MediaWiki Infobox API.
 */
async function gatherFromWikipedia(companyName, enwikiTitle, httpClient) {
  let title = enwikiTitle;
  if (!title && companyName) {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      `${companyName} company`
    )}&srlimit=2&format=json`;
    const sRes = await httpClient.fetchJson(searchUrl, { timeout: 4000 });
    if (sRes.ok && sRes.data?.query?.search?.length) {
      const top = sRes.data.query.search[0];
      if (top.title.toLowerCase().includes(companyName.toLowerCase().split(' ')[0])) {
        title = top.title;
      }
    }
  }

  if (!title) return { status: 'not_found', people: [] };

  const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
    title
  )}&prop=revisions&rvprop=content&rvslots=main&format=json`;
  const res = await httpClient.fetchJson(wikiUrl, { timeout: 4500 });
  if (!res.ok || !res.data?.query?.pages) {
    return { status: 'unavailable', people: [] };
  }

  const pages = Object.values(res.data.query.pages);
  const wikitext = pages[0]?.revisions?.[0]?.slots?.main?.['*'] || '';
  if (!wikitext) return { status: 'not_found', people: [] };

  const articleUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
  const rawPeople = [
    ...parseInfoboxPeopleLines(wikitext, 'key_people', 'Key Executive'),
    ...parseInfoboxPeopleLines(wikitext, 'ceo', 'CEO'),
    ...parseInfoboxPeopleLines(wikitext, 'president', 'President'),
    ...parseInfoboxPeopleLines(wikitext, 'founder|founders', 'Founder')
  ];

  const people = [];
  const seen = new Set();
  for (const p of rawPeople) {
    const key = p.fullName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    people.push({
      fullName: p.fullName,
      title: p.title,
      source: 'Wikipedia Leadership',
      sourceUrl: articleUrl,
      freshness: 'current'
    });
  }

  return { status: 'ok', people };
}

/**
 * Searches public web search snippets (`site:linkedin.com/in`) for people who explicitly list
 * themselves as currently working at the target company across all departments (Sales, Marketing, Exec, Ops, Eng).
 * Immediately aborts if any bot challenge or rate limit is detected.
 */
async function gatherCurrentEmployeeProfiles(companyName, domain, httpClient) {
  if (!companyName) return { status: 'skipped', people: [] };

  const cleanName = companyName
    .replace(/\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|gmbh|plc)\b\.?/gi, '')
    .trim();
  if (!cleanName || cleanName.length < 2) return { status: 'skipped', people: [] };

  const companyBase = domain ? domain.split('.')[0].toLowerCase() : '';
  const nameTokens = cleanName.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);

  const queries = [
    `site:linkedin.com/in "at ${cleanName}"`,
    `site:linkedin.com/in "${cleanName}" ("CEO" OR "Head of" OR "VP" OR "Director" OR "Sales" OR "Marketing" OR "Recruiter")`
  ];

  const people = [];
  const seen = new Set();
  let status = 'ok';

  for (const q of queries) {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
    const res = await httpClient.fetchText(url, { timeout: 5000 });

    if (res.challengeDetected) {
      status = 'challenge_blocked';
      break;
    }
    if (res.rateLimited) {
      status = 'rate_limited';
      break;
    }
    if (!res.ok || !res.text) {
      status = 'unavailable';
      continue;
    }

    const $ = cheerio.load(res.text);
    $('.result').each((_, el) => {
      const titleText = $(el).find('a.result__a').text().replace(/\s+/g, ' ').trim();
      const snippetText = $(el).find('.result__snippet').text().replace(/\s+/g, ' ').trim();
      const href = $(el).find('a.result__a').attr('href') || '';

      let profileUrl = href;
      if (href.includes('uddg=')) {
        try {
          profileUrl = new URL(href, 'https://html.duckduckgo.com').searchParams.get('uddg') || href;
        } catch {
          // Keep original href
        }
      }

      if (!/linkedin\.com\/in\//i.test(profileUrl)) return;

      // Clean typical title format: "Jane Doe - VP of Sales at PostHog | LinkedIn"
      const withoutBrand = titleText.replace(/\s*\|\s*LinkedIn.*$/i, '').trim();
      const parts = withoutBrand.split(/\s+[-–—]\s+/);
      if (parts.length < 2) return;

      const rawPersonName = parts[0].trim();
      const norm = normalizePersonName(rawPersonName);
      if (!norm) return;

      const roleCompanyPart = parts.slice(1).join(' - ').trim();
      const combinedLower = `${roleCompanyPart} ${snippetText}`.toLowerCase();

      // Reject explicitly former/past employees unless also current
      if (/\b(former|ex-|previously at|past:)\b/i.test(roleCompanyPart)) return;

      // Verify current company match in headline or "Experience: <Company>" snippet
      const matchesCompanyInTitle =
        nameTokens.every((t) => roleCompanyPart.toLowerCase().includes(t)) ||
        (companyBase.length >= 3 && roleCompanyPart.toLowerCase().includes(companyBase));
      const matchesExperienceSnippet =
        new RegExp(`(?:at|experience:)\\s*${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(
          combinedLower
        );

      if (!matchesCompanyInTitle && !matchesExperienceSnippet) return;

      // Extract clean job title by stripping trailing "at <Company>" or "- <Company>"
      let jobTitle = roleCompanyPart
        .replace(new RegExp(`\\s*(?:at|@|\\|)\\s*${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*$`, 'i'), '')
        .replace(new RegExp(`\\s*[-–—]\\s*${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*$`, 'i'), '')
        .trim();

      if (!jobTitle || jobTitle.toLowerCase() === cleanName.toLowerCase()) {
        jobTitle = `Team Member at ${cleanName}`;
      }

      const key = norm.fullName.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);

      people.push({
        fullName: norm.fullName,
        firstName: norm.firstName,
        lastName: norm.lastName,
        title: jobTitle.slice(0, 80),
        source: 'Public Employee Profiles',
        sourceUrl: profileUrl.startsWith('http') ? profileUrl : `https://${domain}`,
        freshness: 'current'
      });
    });
  }

  return { status, people };
}

/**
 * Discovers verified employees and executives currently working at the company across all departments
 * using Wikipedia corporate infoboxes and public current-employee profile search.
 */
export async function gatherEmployeeIntel({
  companyName,
  domain,
  enwikiTitle = null,
  httpClient
}) {
  const [wikiRes, profilesRes] = await Promise.allSettled([
    gatherFromWikipedia(companyName, enwikiTitle, httpClient),
    gatherCurrentEmployeeProfiles(companyName, domain, httpClient)
  ]);

  const wiki =
    wikiRes.status === 'fulfilled' ? wikiRes.value : { status: 'error', people: [] };
  const profiles =
    profilesRes.status === 'fulfilled' ? profilesRes.value : { status: 'error', people: [] };

  const merged = [];
  const seen = new Set();

  for (const p of [...wiki.people, ...profiles.people]) {
    const key = p.fullName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(p);
  }

  return {
    people: merged,
    sources: {
      wikipedia: { status: wiki.status, count: wiki.people.length },
      employeeProfiles: { status: profiles.status, count: profiles.people.length }
    }
  };
}
