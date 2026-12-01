import * as cheerio from 'cheerio';
import {
  decodeCloudflareEmail,
  extractEmailsFromText,
  isDomainMatch,
  isValidCleanEmail,
  normalizeDomain,
  normalizePersonName
} from './emailUtils.js';
import { mapConcurrent } from './httpClient.js';

const PRIORITY_PATHS = [
  '/',
  '/.well-known/security.txt',
  '/team',
  '/people',
  '/leadership',
  '/about',
  '/company',
  '/contact',
  '/press',
  '/handbook/company/team',
  '/handbook',
  '/careers',
  '/security',
  '/legal',
  '/privacy',
  '/blog',
  '/authors',
  '/rss.xml',
  '/feed.xml',
  '/blog/rss.xml',
  '/about-us',
  '/our-team',
  '/contact-us',
  '/who-we-are',
  '/meet-the-team',
  '/staff',
  '/crew',
  '/directory',
  '/management',
  '/executives',
  '/founders',
  '/media',
  '/newsroom',
  '/jobs',
  '/terms',
  '/imprint',
  '/impressum',
  '/humans.txt',
  '/security.txt',
  '/our-story',
  '/blog/authors'
];

const HIGH_VALUE_URL_KEYWORDS =
  /(about|team|people|leader|founder|exec|staff|member|crew|handbook|directory|who-we-are|management|contact|press|media|news|career|job|security|legal|privacy|terms|imprint|impressum|author|company|support|help|partner|rss|feed)/i;

const TITLE_KEYWORDS =
  /\b(ceo|cto|cfo|coo|cmo|cro|cpo|ciso|vp|vice president|president|chief|founder|co-founder|cofounder|director|head of|manager|lead|principal|staff|senior|engineer|developer|architect|designer|product|marketing|sales|growth|recruiter|talent|operations|partner|advisor|counsel|editor|researcher|scientist|analyst)\b/i;

const NON_PERSON_WORDS = new Set([
  'about',
  'contact',
  'privacy',
  'terms',
  'policy',
  'cookie',
  'cookies',
  'security',
  'careers',
  'support',
  'pricing',
  'product',
  'products',
  'solutions',
  'company',
  'press',
  'media',
  'blog',
  'news',
  'login',
  'signup',
  'sign',
  'learn',
  'read',
  'more',
  'view',
  'home',
  'start',
  'get',
  'free',
  'enterprise',
  'platform',
  'features',
  'resources',
  'documentation',
  'docs',
  'status',
  'legal',
  'copyright',
  'reserved',
  'united',
  'states',
  'san',
  'francisco',
  'new',
  'york',
  'london',
  'berlin',
  'austin',
  'seattle',
  'california',
  'remote',
  'our',
  'team',
  'meet',
  'join',
  'work',
  'with',
  'help',
  'center',
  'customer',
  'customers',
  'stories',
  'case',
  'study',
  'studies',
  'open',
  'source'
]);

function isLikelyPersonName(rawText) {
  if (!rawText || typeof rawText !== 'string') return false;
  const trimmed = rawText.replace(/\s+/g, ' ').trim();
  if (trimmed.length < 4 || trimmed.length > 42) return false;
  if (/[0-9@#$%^&*()_=+[\]{}|\\/<>?;:!]/.test(trimmed)) return false;

  const normalized = normalizePersonName(trimmed);
  if (!normalized) return false;

  const tokens = normalized.fullName.split(/\s+/);
  if (tokens.length < 2 || tokens.length > 3) return false;

  for (const token of tokens) {
    if (token.length < 2) return false;
    if (!/^[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ'-]+$/.test(token) && !/^[A-Z]\.$/.test(token)) {
      return false;
    }
    if (NON_PERSON_WORDS.has(token.toLowerCase())) return false;
  }
  return true;
}

function parseRobotsTxt(text) {
  const disallowed = [];
  const sitemaps = [];
  let inStar = false;

  for (const rawLine of (text || '').split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    const [keyRaw, ...rest] = line.split(':');
    const key = keyRaw.trim().toLowerCase();
    const val = rest.join(':').trim();

    if (key === 'user-agent') {
      inStar = val === '*';
    } else if (key === 'disallow' && inStar && val) {
      disallowed.push(val);
    } else if (key === 'sitemap' && val) {
      sitemaps.push(val);
    }
  }
  return { disallowed, sitemaps };
}

function isAllowedByRobots(pathname, disallowed) {
  for (const rule of disallowed) {
    if (rule === '/') return false;
    if (rule && pathname.startsWith(rule)) return false;
  }
  return true;
}

function extractContextSnippet($, email, rawText) {
  // Search stripped text for snippet around the email
  const cleanText = $('body').text().replace(/\s+/g, ' ').trim() || rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const idx = cleanText.toLowerCase().indexOf(email.toLowerCase());
  if (idx === -1) return '';
  const start = Math.max(0, idx - 65);
  const end = Math.min(cleanText.length, idx + email.length + 65);
  return cleanText.slice(start, end).trim();
}

function extractPeopleFromJsonLd($) {
  const people = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      const stack = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (stack.length > 0) {
        const node = stack.pop();
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node['@graph'])) stack.push(...node['@graph']);

        const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
        if (types.includes('Person') && node.name) {
          people.push({
            name: String(node.name).trim(),
            title: node.jobTitle ? String(node.jobTitle).trim() : null,
            email: node.email ? String(node.email).replace(/^mailto:/i, '').trim().toLowerCase() : null
          });
        }
        for (const field of ['author', 'founder', 'founders', 'employee', 'employees', 'member', 'members']) {
          const val = node[field];
          if (Array.isArray(val)) stack.push(...val);
          else if (val && typeof val === 'object') stack.push(val);
        }
      }
    } catch {
      // Ignore invalid JSON-LD blocks
    }
  });
  return people;
}

function extractPeopleFromHydratedJson($, pageUrl) {
  if (!/(team|people|leader|founder|about|company|handbook|crew|staff|exec|directory)/i.test(pageUrl)) {
    return [];
  }
  const people = [];
  const seen = new Set();

  $('script[type="application/json"], script#__NEXT_DATA__').each((_, el) => {
    const raw = $(el).html();
    if (!raw || raw.length > 1500000) return;
    try {
      const parsed = JSON.parse(raw);
      const stack = [parsed];
      let visited = 0;

      while (stack.length > 0 && visited < 4000) {
        const node = stack.pop();
        visited += 1;
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node)) {
          for (const item of node) stack.push(item);
          continue;
        }

        const rawName = node.fullName || node.name || (node.firstName && node.lastName ? `${node.firstName} ${node.lastName}` : null);
        const rawRole = node.jobTitle || node.role || node.title || node.position;
        if (typeof rawName === 'string' && typeof rawRole === 'string') {
          if (isLikelyPersonName(rawName) && TITLE_KEYWORDS.test(rawRole) && rawRole.length <= 80) {
            const key = rawName.trim().toLowerCase();
            if (!seen.has(key)) {
              seen.add(key);
              people.push({
                name: rawName.trim(),
                title: rawRole.trim(),
                email: typeof node.email === 'string' ? node.email.trim().toLowerCase() : null
              });
            }
          }
        }

        for (const val of Object.values(node)) {
          if (val && typeof val === 'object') stack.push(val);
        }
      }
    } catch {
      // Ignore malformed JSON script
    }
  });

  return people.slice(0, 60);
}

function extractPeopleFromRss(xmlText) {
  const people = [];
  const seen = new Set();
  const matches = xmlText.matchAll(/<(?:dc:creator|author|name)>\s*(?:<!\[CDATA\[)?([^<\]]+?)(?:\]\]>)?\s*<\/(?:dc:creator|author|name)>/gi);
  for (const m of matches) {
    const candidate = m[1].replace(/\([^)]*\)/g, '').trim();
    if (!isLikelyPersonName(candidate)) continue;
    const key = candidate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    people.push({ name: candidate, title: 'Blog Author (Company Team)', email: null });
  }
  return people.slice(0, 25);
}

function extractPeopleFromDom($, pageUrl) {
  const people = [];
  const seenNames = new Set();
  const isTeamOrAboutPage = /(team|people|leader|founder|about|company|author|staff|exec|handbook|crew|directory)/i.test(pageUrl);

  // Check table rows (common in handbook / directory pages)
  if (isTeamOrAboutPage) {
    $('tr').each((_, el) => {
      const cells = $(el).find('td, th').map((__, c) => $(c).text().replace(/\s+/g, ' ').trim()).get();
      if (cells.length >= 2 && isLikelyPersonName(cells[0])) {
        const key = cells[0].toLowerCase();
        if (!seenNames.has(key)) {
          seenNames.add(key);
          const roleCell = cells.slice(1).find((c) => c.length >= 2 && c.length <= 70) || null;
          const rowEmails = extractEmailsFromText($(el).html() || '');
          people.push({ name: cells[0], title: roleCell, email: rowEmails[0] || null });
        }
      }
    });
  }

  // Check cards/blocks containing a heading/strong name + adjacent role text
  $('article, li, div, section').each((_, el) => {
    const $el = $(el);
    // Skip very large container blocks
    if ($el.children().length > 8) return;
    const text = $el.text().replace(/\s+/g, ' ').trim();
    if (text.length < 6 || text.length > 220) return;

    const heading = $el.find('h1, h2, h3, h4, h5, strong, [class*="name" i]').first().text().replace(/\s+/g, ' ').trim();
    if (!heading || !isLikelyPersonName(heading)) return;

    const remainder = text.replace(heading, '').trim();
    const titleMatch = remainder.match(TITLE_KEYWORDS);
    if (!titleMatch && !isTeamOrAboutPage) return;

    // Derive concise role label from leaf role element or direct first text node
    let title = null;
    const $roleCandidate = $el.find('[class*="title" i], [class*="role" i], [class*="position" i], p, span').filter((_, r) => {
      const t = $(r).text().replace(/\s+/g, ' ').trim();
      return t && t !== heading && t.length <= 70 && TITLE_KEYWORDS.test(t);
    }).first();
    const roleEl = $roleCandidate.length
      ? ($roleCandidate.children().first().text().trim() || $roleCandidate.text()).replace(/\s+/g, ' ').trim()
      : '';
    if (roleEl && roleEl !== heading && roleEl.length <= 70 && TITLE_KEYWORDS.test(roleEl)) {
      title = roleEl;
    } else if (titleMatch && remainder.length <= 80) {
      title = remainder.replace(/^[,|\-–—·•\s]+/, '').trim();
    }

    if (!title && !isTeamOrAboutPage) return;
    const key = heading.toLowerCase();
    if (seenNames.has(key)) return;
    seenNames.add(key);

    // Check if an email sits inside the same card
    const cardHtml = $el.html() || '';
    const cardEmails = extractEmailsFromText(cardHtml);
    people.push({
      name: heading,
      title: title || (isTeamOrAboutPage ? 'Company Team Member' : null),
      email: cardEmails[0] || null
    });
  });

  return people.slice(0, 60);
}

function extractSocialHandles($, domain) {
  const social = {
    githubOrgs: new Set(),
    linkedinSlugs: new Set(),
    twitterHandles: new Set()
  };

  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href) return;

    const ghMatch = href.match(/^https?:\/\/(?:www\.)?github\.com\/([a-zA-Z0-9-]+)(?:\/|$)/i);
    if (ghMatch) {
      const org = ghMatch[1].toLowerCase();
      if (!['features', 'enterprise', 'pricing', 'topics', 'explore', 'sponsors', 'about', 'security', 'login', 'join'].includes(org)) {
        social.githubOrgs.add(org);
      }
    }

    const liMatch = href.match(/^https?:\/\/(?:[a-z]+\.)?linkedin\.com\/company\/([a-zA-Z0-9-%_]+)/i);
    if (liMatch) {
      social.linkedinSlugs.add(liMatch[1].toLowerCase());
    }

    const twMatch = href.match(/^https?:\/\/(?:www\.)?(?:twitter\.com|x\.com)\/([a-zA-Z0-9_]{2,20})(?:\/|$)/i);
    if (twMatch) {
      const handle = twMatch[1].toLowerCase();
      if (!['share', 'intent', 'home', 'search', 'hashtag'].includes(handle)) {
        social.twitterHandles.add(handle);
      }
    }
  });

  return {
    githubOrgs: Array.from(social.githubOrgs),
    linkedinSlugs: Array.from(social.linkedinSlugs),
    twitterHandles: Array.from(social.twitterHandles)
  };
}

/**
 * Crawls the target company's public website pages politely to extract emails, people, and org handles.
 */
export async function crawlCompanyWebsite(domain, { httpClient, maxPages = 18, onProgress } = {}) {
  const normalized = normalizeDomain(domain);
  const baseOrigin = `https://${normalized}`;

  const summary = {
    domain: normalized,
    pagesCrawled: 0,
    emails: [],
    people: [],
    social: { githubOrgs: [], linkedinSlugs: [], twitterHandles: [] },
    blockedOrEmpty: false,
    errors: []
  };

  if (!normalized) return summary;

  // 1. Fetch robots.txt & sitemap hints in parallel
  const [robotsRes] = await Promise.all([
    httpClient.fetchText(`${baseOrigin}/robots.txt`, { timeout: 3500 }).catch(() => ({ ok: false }))
  ]);

  const { disallowed, sitemaps } = robotsRes.ok ? parseRobotsTxt(robotsRes.text) : { disallowed: [], sitemaps: [] };

  const sitemapCandidateUrls = new Set();
  const fallbackCandidateUrls = new Set(
    PRIORITY_PATHS.filter((p) => isAllowedByRobots(p, disallowed)).map((p) => `${baseOrigin}${p}`)
  );

  // Check primary sitemap (or default /sitemap.xml) for high-value pages
  const sitemapUrl = sitemaps[0] || `${baseOrigin}/sitemap.xml`;
  const sitemapRes = await httpClient.fetchText(sitemapUrl, { timeout: 4000 }).catch(() => ({ ok: false }));
  if (sitemapRes.ok && sitemapRes.text) {
    const locMatches = sitemapRes.text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi);
    for (const m of locMatches) {
      try {
        const u = new URL(m[1]);
        if (isDomainMatch(u.hostname, normalized) && HIGH_VALUE_URL_KEYWORDS.test(u.pathname)) {
          if (isAllowedByRobots(u.pathname, disallowed)) {
            sitemapCandidateUrls.add(`${u.origin}${u.pathname}`);
          }
        }
      } catch {
        // Ignore malformed sitemap URL
      }
      if (sitemapCandidateUrls.size >= maxPages) break;
    }
  }

  // 2. Crawl homepage first so we also discover actual internal navigation links (like /en/about or /team-members)
  const visited = new Set();
  const emailMap = new Map();
  const peopleMap = new Map();

  function recordEmail(email, pageUrl, snippet, personName = null, title = null) {
    const clean = email.toLowerCase();
    if (!isValidCleanEmail(clean)) return;
    if (!isDomainMatch(clean.split('@')[1], normalized)) return;

    const existing = emailMap.get(clean);
    if (!existing) {
      emailMap.set(clean, {
        email: clean,
        source: 'Company Website',
        sourceUrl: pageUrl,
        snippet: snippet || '',
        firstName: personName?.firstName || null,
        lastName: personName?.lastName || null,
        fullName: personName?.fullName || null,
        title: title || null,
        freshness: 'current'
      });
    } else {
      if (!existing.fullName && personName?.fullName) {
        existing.firstName = personName.firstName;
        existing.lastName = personName.lastName;
        existing.fullName = personName.fullName;
      }
      if (!existing.title && title) existing.title = title;
    }
  }

  function recordPerson(person, pageUrl) {
    const norm = normalizePersonName(person.name);
    if (!norm) return;
    const key = norm.fullName.toLowerCase();
    const existing = peopleMap.get(key);
    if (!existing) {
      peopleMap.set(key, {
        fullName: norm.fullName,
        firstName: norm.firstName,
        lastName: norm.lastName,
        title: person.title || null,
        email: person.email && isDomainMatch(person.email.split('@')[1] || '', normalized) ? person.email : null,
        source: 'Company Website',
        sourceUrl: pageUrl,
        freshness: 'current'
      });
    } else {
      if (!existing.title && person.title) existing.title = person.title;
      if (!existing.email && person.email && isDomainMatch(person.email.split('@')[1] || '', normalized)) {
        existing.email = person.email;
      }
    }
  }

  async function processPage(url) {
    if (visited.has(url) || visited.size >= maxPages) return [];
    visited.add(url);

    const res = await httpClient.fetchText(url, { timeout: 6000 });
    if (!res.ok) {
      if (res.challengeDetected && url === `${baseOrigin}/`) {
        summary.blockedOrEmpty = true;
        summary.errors.push('Website returned bot protection challenge');
      }
      return [];
    }

    summary.pagesCrawled += 1;
    const finalUrl = res.finalUrl || url;
    const text = res.text || '';

    // Plain-text files like security.txt / humans.txt / XML RSS feeds
    if (finalUrl.endsWith('.txt') || finalUrl.endsWith('.xml') || text.trimStart().startsWith('<?xml')) {
      const emails = extractEmailsFromText(text, normalized);
      for (const email of emails) {
        recordEmail(email, finalUrl, 'Listed in site metadata / feed');
      }
      if (finalUrl.endsWith('.xml') || text.includes('<rss') || text.includes('<feed')) {
        for (const p of extractPeopleFromRss(text)) {
          recordPerson(p, finalUrl);
        }
      }
      return [];
    }

    const $ = cheerio.load(text);

    // Extract social org links
    const pageSocial = extractSocialHandles($, normalized);
    for (const g of pageSocial.githubOrgs) {
      if (!summary.social.githubOrgs.includes(g)) summary.social.githubOrgs.push(g);
    }
    for (const l of pageSocial.linkedinSlugs) {
      if (!summary.social.linkedinSlugs.includes(l)) summary.social.linkedinSlugs.push(l);
    }
    for (const t of pageSocial.twitterHandles) {
      if (!summary.social.twitterHandles.includes(t)) summary.social.twitterHandles.push(t);
    }

    // Extract Cloudflare protected emails explicitly from anchors/spans
    $('[data-cfemail]').each((_, el) => {
      const hex = $(el).attr('data-cfemail');
      const decoded = decodeCloudflareEmail(hex).toLowerCase();
      if (decoded && isValidCleanEmail(decoded)) {
        recordEmail(decoded, finalUrl, extractContextSnippet($, decoded, text));
      }
    });

    // Extract JSON-LD structured people
    for (const p of extractPeopleFromJsonLd($)) {
      recordPerson(p, finalUrl);
      if (p.email && isValidCleanEmail(p.email)) {
        const norm = normalizePersonName(p.name);
        recordEmail(p.email, finalUrl, `JSON-LD profile: ${p.name}`, norm, p.title);
      }
    }

    // Extract hydrated Next.js / JSON directory people
    for (const p of extractPeopleFromHydratedJson($, finalUrl)) {
      recordPerson(p, finalUrl);
      if (p.email && isValidCleanEmail(p.email)) {
        const norm = normalizePersonName(p.name);
        recordEmail(p.email, finalUrl, `${p.name} — ${p.title}`, norm, p.title);
      }
    }

    // Extract team/about people cards
    for (const p of extractPeopleFromDom($, finalUrl)) {
      recordPerson(p, finalUrl);
      if (p.email && isValidCleanEmail(p.email)) {
        const norm = normalizePersonName(p.name);
        recordEmail(p.email, finalUrl, `${p.name}${p.title ? ` — ${p.title}` : ''}`, norm, p.title);
      }
    }

    // Extract all emails on the page
    const pageEmails = extractEmailsFromText(text, normalized);
    for (const email of pageEmails) {
      recordEmail(email, finalUrl, extractContextSnippet($, email, text));
    }

    // Discover internal links matching high-value routes
    const discoveredLinks = [];
    $('a[href]').each((_, el) => {
      const href = ($(el).attr('href') || '').trim();
      const linkText = $(el).text().trim();
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) {
        return;
      }
      try {
        const u = new URL(href, finalUrl);
        if (isDomainMatch(u.hostname, normalized) && (HIGH_VALUE_URL_KEYWORDS.test(u.pathname) || HIGH_VALUE_URL_KEYWORDS.test(linkText))) {
          if (isAllowedByRobots(u.pathname, disallowed)) {
            discoveredLinks.push(`${u.origin}${u.pathname}`);
          }
        }
      } catch {
        // Ignore invalid links
      }
    });

    return discoveredLinks;
  }

  // Start with homepage and prioritize live discovered nav links & sitemap URLs over guesswork slugs
  const homeUrl = `${baseOrigin}/`;
  const homeLinks = await processPage(homeUrl);
  const candidateUrls = new Set([...homeLinks, ...sitemapCandidateUrls, ...fallbackCandidateUrls]);

  const remaining = Array.from(candidateUrls).filter((u) => !visited.has(u)).slice(0, maxPages - 1);
  if (onProgress) onProgress({ pagesCrawled: summary.pagesCrawled, queued: remaining.length });

  await mapConcurrent(remaining, 4, async (url) => {
    await processPage(url);
    if (onProgress) onProgress({ pagesCrawled: summary.pagesCrawled, emailsFound: emailMap.size });
  });

  summary.emails = Array.from(emailMap.values());
  summary.people = Array.from(peopleMap.values());
  return summary;
}
