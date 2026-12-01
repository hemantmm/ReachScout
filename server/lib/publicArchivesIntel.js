import * as cheerio from 'cheerio';
import {
  extractEmailsFromText,
  isDomainMatch,
  isValidCleanEmail,
  normalizeDomain,
  normalizePersonName
} from './emailUtils.js';
import { mapConcurrent } from './httpClient.js';

function classifyTimestampFreshness(isoOrSeconds, maxMonths = 24) {
  if (!isoOrSeconds) return { lastSeenDate: null, lastSeenYear: null, freshness: 'historical' };
  const ms =
    typeof isoOrSeconds === 'number'
      ? isoOrSeconds * 1000
      : Date.parse(String(isoOrSeconds));
  if (!Number.isFinite(ms) || ms <= 0) {
    return { lastSeenDate: null, lastSeenYear: null, freshness: 'historical' };
  }
  const date = new Date(ms);
  const lastSeenDate = date.toISOString().slice(0, 10);
  const lastSeenYear = date.getUTCFullYear();
  const cutoffMs = Date.now() - maxMonths * 30 * 24 * 60 * 60 * 1000;
  return {
    lastSeenDate,
    lastSeenYear,
    freshness: ms >= cutoffMs ? 'recent' : 'historical'
  };
}

/**
 * Searches Ubuntu's public OpenPGP keyserver for keys matching `@<domain>`.
 * Parses creation/expiration timestamps and revocation flags so stale/expired keys are flagged accurately.
 */
async function queryPgpKeyserver(domain, httpClient) {
  const url = `https://keyserver.ubuntu.com/pks/lookup?search=${encodeURIComponent(`@${domain}`)}&op=index&options=mr`;
  const res = await httpClient.fetchText(url, { timeout: 5000 });
  if (!res.ok || !res.text) {
    return { status: res.rateLimited ? 'rate_limited' : 'unavailable', emails: [], people: [] };
  }

  const emails = [];
  const people = [];
  const seen = new Set();
  const nowSec = Math.floor(Date.now() / 1000);

  let currentPub = { createdSec: 0, expiresSec: 0, flags: '' };

  for (const line of res.text.split(/\r?\n/)) {
    if (line.startsWith('pub:')) {
      const parts = line.split(':');
      currentPub = {
        createdSec: Number(parts[4]) || 0,
        expiresSec: Number(parts[5]) || 0,
        flags: (parts[6] || '').toLowerCase()
      };
      continue;
    }

    if (!line.startsWith('uid:')) continue;
    const parts = line.split(':');
    const rawUid = decodeURIComponent(parts[1] || '');
    const uidCreatedSec = Number(parts[2]) || currentPub.createdSec;
    const uidExpiresSec = Number(parts[3]) || currentPub.expiresSec;
    const uidFlags = `${currentPub.flags}${(parts[4] || '').toLowerCase()}`;

    const isRevokedOrExpired =
      uidFlags.includes('r') ||
      uidFlags.includes('d') ||
      uidFlags.includes('e') ||
      (uidExpiresSec > 0 && uidExpiresSec < nowSec);

    const { lastSeenDate, lastSeenYear, freshness: tsFreshness } = classifyTimestampFreshness(uidCreatedSec, 24);
    const freshness = isRevokedOrExpired ? 'expired' : tsFreshness;

    const emailMatch = rawUid.match(/<([^>]+@[^>]+)>/);
    const extracted = emailMatch ? [emailMatch[1].toLowerCase()] : extractEmailsFromText(rawUid, domain);

    const namePart = rawUid.replace(/<[^>]*>/g, '').replace(/\([^)]*\)/g, '').trim();
    const norm = normalizePersonName(namePart);

    for (const email of extracted) {
      if (!isValidCleanEmail(email) || !isDomainMatch(email.split('@')[1], domain)) continue;
      if (seen.has(email)) continue;
      seen.add(email);

      const yearLabel = lastSeenYear ? ` (${lastSeenYear})` : '';
      const statusHint = isRevokedOrExpired ? ' [Revoked/Expired PGP key]' : yearLabel;

      emails.push({
        email,
        source: 'PGP Keyserver',
        sourceUrl: `https://keyserver.ubuntu.com/pks/lookup?search=${encodeURIComponent(email)}&op=index`,
        snippet: `OpenPGP public key UID${statusHint}: ${rawUid.slice(0, 80)}`,
        firstName: norm?.firstName || null,
        lastName: norm?.lastName || null,
        fullName: norm?.fullName || null,
        title: null,
        lastSeenDate,
        freshness,
        staleReason: isRevokedOrExpired ? 'PGP key is revoked or expired' : null
      });
      if (norm) {
        people.push({
          fullName: norm.fullName,
          firstName: norm.firstName,
          lastName: norm.lastName,
          title: null,
          email,
          source: 'PGP Keyserver',
          sourceUrl: `https://keyserver.ubuntu.com/pks/lookup?search=${encodeURIComponent(email)}&op=index`,
          lastSeenDate,
          freshness
        });
      }
    }
  }

  return { status: 'ok', emails, people };
}

/**
 * Searches Hacker News via the public Algolia API for posts/comments mentioning `@<domain>`.
 */
async function queryHackerNews(domain, httpClient) {
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(`"@${domain}"`)}&hitsPerPage=30`;
  const res = await httpClient.fetchJson(url, { timeout: 5000 });
  if (!res.ok || !Array.isArray(res.data?.hits)) {
    return { status: res.rateLimited ? 'rate_limited' : 'unavailable', emails: [] };
  }

  const emails = [];
  const seen = new Set();

  for (const hit of res.data.hits) {
    const blob = [hit.comment_text, hit.story_text, hit.title, hit.url].filter(Boolean).join('\n');
    const found = extractEmailsFromText(blob, domain);
    const hnUrl = hit.objectID ? `https://news.ycombinator.com/item?id=${hit.objectID}` : 'https://news.ycombinator.com/';
    const { lastSeenDate, freshness } = classifyTimestampFreshness(hit.created_at, 18);

    for (const email of found) {
      if (seen.has(email)) continue;
      seen.add(email);
      const cleanSnippet = blob.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const idx = cleanSnippet.toLowerCase().indexOf(email);
      const snippet =
        idx >= 0
          ? cleanSnippet.slice(Math.max(0, idx - 55), Math.min(cleanSnippet.length, idx + email.length + 55))
          : `Posted by ${hit.author || 'HN user'}`;

      emails.push({
        email,
        source: 'Hacker News',
        sourceUrl: hnUrl,
        snippet: lastSeenDate ? `[${lastSeenDate}] ${snippet}` : snippet,
        firstName: null,
        lastName: null,
        fullName: null,
        title: null,
        lastSeenDate,
        freshness
      });
    }
  }

  return { status: 'ok', emails };
}

/**
 * Searches npm public registry for packages associated with the domain/company to find maintainer emails.
 */
async function queryNpmRegistry(domain, companyName, httpClient) {
  const query = domain.split('.')[0] || companyName || domain;
  const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(domain)}&size=12`;
  const urlSlug = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=12`;

  const [res1, res2] = await Promise.all([
    httpClient.fetchJson(url, { timeout: 5000 }),
    query !== domain ? httpClient.fetchJson(urlSlug, { timeout: 5000 }) : Promise.resolve({ ok: false })
  ]);

  const objects = [
    ...(res1.ok && Array.isArray(res1.data?.objects) ? res1.data.objects : []),
    ...(res2.ok && Array.isArray(res2.data?.objects) ? res2.data.objects : [])
  ];

  const emails = [];
  const people = [];
  const seen = new Set();

  for (const obj of objects) {
    const pkg = obj.package;
    if (!pkg) continue;
    const pkgUrl = pkg.links?.npm || `https://www.npmjs.com/package/${pkg.name}`;
    const { lastSeenDate, freshness: pkgFreshness } = classifyTimestampFreshness(pkg.date, 24);
    const publisherEmail = (pkg.publisher?.email || '').toLowerCase().trim();

    const contacts = [];
    if (pkg.publisher) contacts.push(pkg.publisher);
    if (Array.isArray(pkg.maintainers)) contacts.push(...pkg.maintainers);
    if (pkg.author && typeof pkg.author === 'object') contacts.push(pkg.author);

    for (const c of contacts) {
      const email = (c?.email || '').toLowerCase().trim();
      if (!isValidCleanEmail(email) || !isDomainMatch(email.split('@')[1], domain)) continue;
      if (seen.has(email)) continue;
      seen.add(email);

      const isLatestPublisher = Boolean(publisherEmail && publisherEmail === email);
      const freshness = pkgFreshness === 'recent' && isLatestPublisher ? 'recent' : 'historical';

      const norm = c?.name ? normalizePersonName(c.name) : null;
      emails.push({
        email,
        source: 'npm Registry',
        sourceUrl: pkgUrl,
        snippet: `Maintainer of npm package "${pkg.name}"${lastSeenDate ? ` (published ${lastSeenDate})` : ''}`,
        firstName: norm?.firstName || null,
        lastName: norm?.lastName || null,
        fullName: norm?.fullName || null,
        title: 'Package Maintainer',
        lastSeenDate,
        freshness
      });
      if (norm) {
        people.push({
          fullName: norm.fullName,
          firstName: norm.firstName,
          lastName: norm.lastName,
          title: 'Package Maintainer',
          email,
          source: 'npm Registry',
          sourceUrl: pkgUrl,
          lastSeenDate,
          freshness
        });
      }
    }
  }

  return { status: res1.ok || res2.ok ? 'ok' : 'unavailable', emails, people };
}

/**
 * Checks Wayback Machine CDX for archived `/team`, `/contact`, `/people` snapshots
 * and optionally extracts emails if live site crawl yielded very little.
 */
async function queryWaybackSnapshots(domain, httpClient, { scanArchives = false } = {}) {
  const cdxUrl = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(
    `${domain}/*`
  )}&output=json&filter=statuscode:200&filter=mimetype:text/html&collapse=urlkey&limit=60`;
  const res = await httpClient.fetchJson(cdxUrl, { timeout: 5500 });
  if (!res.ok || !Array.isArray(res.data) || res.data.length < 2) {
    return { status: 'unavailable', emails: [], discoveredUrls: [] };
  }

  const rows = res.data.slice(1);
  const interesting = [];
  for (const row of rows) {
    const [, timestamp, originalUrl] = row;
    if (/(team|about|contact|people|staff|leader|press|security|legal)/i.test(originalUrl)) {
      interesting.push({ timestamp, originalUrl });
    }
  }

  const emails = [];
  if (scanArchives && interesting.length > 0) {
    const targets = interesting.slice(0, 2);
    await mapConcurrent(targets, 2, async ({ timestamp, originalUrl }) => {
      const archiveUrl = `https://web.archive.org/web/${timestamp}id_/${originalUrl}`;
      const snapRes = await httpClient.fetchText(archiveUrl, { timeout: 6000 });
      if (!snapRes.ok || !snapRes.text) return;
      for (const email of extractEmailsFromText(snapRes.text, domain)) {
        emails.push({
          email,
          source: 'Wayback Archive',
          sourceUrl: `https://web.archive.org/web/${timestamp}/${originalUrl}`,
          snippet: `Found in archived page ${originalUrl}`,
          firstName: null,
          lastName: null,
          fullName: null,
          title: null
        });
      }
    });
  }

  return {
    status: 'ok',
    emails,
    discoveredUrls: interesting.map((i) => i.originalUrl)
  };
}

/**
 * Performs a single polite DuckDuckGo HTML search for `"@<domain>"`.
 * Immediately stops if any rate-limit or bot challenge is encountered.
 */
async function queryDuckDuckGoMentions(domain, httpClient) {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`"@${domain}"`)}`;
  const res = await httpClient.fetchText(url, { timeout: 5500 });
  if (res.challengeDetected) {
    return { status: 'challenge_blocked', emails: [] };
  }
  if (res.rateLimited) {
    return { status: 'rate_limited', emails: [] };
  }
  if (!res.ok || !res.text) {
    return { status: 'unavailable', emails: [] };
  }

  const $ = cheerio.load(res.text);
  const emails = [];
  const seen = new Set();

  $('.result').each((_, el) => {
    const blockText = $(el).text();
    const href = $(el).find('a.result__a').attr('href') || '';
    let resultUrl = href;
    if (href.includes('uddg=')) {
      try {
        resultUrl = new URL(href, 'https://html.duckduckgo.com').searchParams.get('uddg') || href;
      } catch {
        // Ignore parse failure
      }
    }
    for (const email of extractEmailsFromText(blockText, domain)) {
      if (seen.has(email)) continue;
      seen.add(email);
      emails.push({
        email,
        source: 'Web Mentions',
        sourceUrl: resultUrl.startsWith('http') ? resultUrl : `https://${domain}`,
        snippet: blockText.replace(/\s+/g, ' ').trim().slice(0, 140),
        firstName: null,
        lastName: null,
        fullName: null,
        title: null
      });
    }
  });

  return { status: 'ok', emails };
}

/**
 * Aggregates all zero-key public archive & registry sources for a target company domain.
 */
export async function gatherPublicArchiveIntel({
  domain,
  companyName,
  httpClient,
  scanWaybackContent = false
}) {
  const normalized = normalizeDomain(domain);
  if (!normalized) {
    return { emails: [], people: [], sources: {} };
  }

  const [pgpRes, hnRes, npmRes, waybackRes, ddgRes] = await Promise.allSettled([
    queryPgpKeyserver(normalized, httpClient),
    queryHackerNews(normalized, httpClient),
    queryNpmRegistry(normalized, companyName, httpClient),
    queryWaybackSnapshots(normalized, httpClient, { scanArchives: scanWaybackContent }),
    queryDuckDuckGoMentions(normalized, httpClient)
  ]);

  const sources = {};
  const emails = [];
  const people = [];

  const unwrap = (r, name) =>
    r.status === 'fulfilled' ? r.value : { status: 'error', emails: [], people: [], error: r.reason?.message };

  const pgp = unwrap(pgpRes, 'pgp');
  sources.pgp = { status: pgp.status, count: pgp.emails.length };
  emails.push(...pgp.emails);
  people.push(...(pgp.people || []));

  const hn = unwrap(hnRes, 'hn');
  sources.hackerNews = { status: hn.status, count: hn.emails.length };
  emails.push(...hn.emails);

  const npm = unwrap(npmRes, 'npm');
  sources.npm = { status: npm.status, count: npm.emails.length };
  emails.push(...npm.emails);
  people.push(...(npm.people || []));

  const wb = unwrap(waybackRes, 'wayback');
  sources.wayback = { status: wb.status, count: wb.emails.length, discoveredUrls: wb.discoveredUrls || [] };
  emails.push(...wb.emails);

  const ddg = unwrap(ddgRes, 'ddg');
  sources.webMentions = { status: ddg.status, count: ddg.emails.length };
  emails.push(...ddg.emails);

  return { emails, people, sources };
}
