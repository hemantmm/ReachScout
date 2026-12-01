import * as cheerio from 'cheerio';
import { extractEmailsFromText, isDomainMatch, isValidCleanEmail, normalizeDomain, normalizePersonName } from './emailUtils.js';
import { mapConcurrent } from './httpClient.js';

function cleanGithubBioRole(bio) {
  if (!bio || typeof bio !== 'string') return 'Company Team (GitHub Org)';
  const firstLine = bio.split(/\r?\n/)[0].replace(/\s+/g, ' ').trim();
  if (!firstLine) return 'Company Team (GitHub Org)';
  return firstLine.length > 75 ? `${firstLine.slice(0, 72)}...` : firstLine;
}

function classifyCommitFreshness(isoDate, maxMonths = 18) {
  if (!isoDate) return { lastSeenDate: null, freshness: 'historical' };
  const ms = Date.parse(isoDate);
  if (!Number.isFinite(ms)) return { lastSeenDate: null, freshness: 'historical' };
  const cutoff = Date.now() - maxMonths * 30 * 24 * 60 * 60 * 1000;
  return {
    lastSeenDate: new Date(ms).toISOString().slice(0, 10),
    freshness: ms >= cutoff ? 'recent' : 'historical'
  };
}

/**
 * Discovers actual company team members and corporate `@domain` commit emails from GitHub organizations.
 * Excludes external open-source contributors unless they are verified org members or hold a corporate `@domain` email.
 */
export async function gatherGitHubIntel({
  domain,
  companyName,
  knownOrg = null,
  candidateOrgs = [],
  httpClient,
  githubToken = ''
}) {
  const normalized = normalizeDomain(domain);
  const result = {
    org: null,
    emails: [],
    people: [],
    rateLimited: false,
    note: null
  };

  if (!normalized) return result;

  const headers = githubToken ? { Authorization: `Bearer ${githubToken}` } : {};
  const emailMap = new Map();
  const peopleMap = new Map();
  const orgMemberLogins = new Set();

  function addPerson(name, title, email, sourceUrl, avatarUrl = null, githubUsername = null, meta = {}) {
    const norm = normalizePersonName(name);
    if (!norm) return;
    const key = norm.fullName.toLowerCase();
    const existing = peopleMap.get(key);
    const corporateEmail =
      email && isValidCleanEmail(email) && isDomainMatch(email.split('@')[1], normalized) ? email.toLowerCase() : null;

    if (!existing) {
      peopleMap.set(key, {
        fullName: norm.fullName,
        firstName: norm.firstName,
        lastName: norm.lastName,
        title: title || 'Company Team (GitHub Org)',
        email: corporateEmail,
        avatarUrl,
        githubUsername,
        source: 'GitHub Org & Corporate Commits',
        sourceUrl,
        freshness: meta.freshness || 'current',
        lastSeenDate: meta.lastSeenDate || null
      });
    } else {
      if (!existing.email && corporateEmail) existing.email = corporateEmail;
      if (!existing.githubUsername && githubUsername) existing.githubUsername = githubUsername;
      if (meta.freshness === 'current') existing.freshness = 'current';
      if (existing.title === 'Company Team (GitHub Org)' && title && title !== 'Company Team (GitHub Org)') {
        existing.title = title;
      }
    }
  }

  function addEmail(email, name, title, sourceUrl, snippet, meta = {}) {
    const clean = email.toLowerCase();
    if (!isValidCleanEmail(clean)) return;
    if (!isDomainMatch(clean.split('@')[1], normalized)) return;

    const norm = name ? normalizePersonName(name) : null;
    const existing = emailMap.get(clean);
    if (!existing) {
      emailMap.set(clean, {
        email: clean,
        source: 'GitHub Org & Corporate Commits',
        sourceUrl,
        snippet: snippet || '',
        firstName: norm?.firstName || null,
        lastName: norm?.lastName || null,
        fullName: norm?.fullName || null,
        title: title || null,
        freshness: meta.freshness || 'recent',
        lastSeenDate: meta.lastSeenDate || null
      });
    } else {
      if (!existing.fullName && norm?.fullName) {
        existing.firstName = norm.firstName;
        existing.lastName = norm.lastName;
        existing.fullName = norm.fullName;
      }
      if (meta.freshness === 'current' || meta.freshness === 'recent') {
        existing.freshness = meta.freshness;
      }
      if (meta.lastSeenDate && (!existing.lastSeenDate || meta.lastSeenDate > existing.lastSeenDate)) {
        existing.lastSeenDate = meta.lastSeenDate;
      }
    }
  }

  // 1. Identify the company's GitHub org
  const orgCandidates = [];
  if (knownOrg) orgCandidates.push(knownOrg);
  for (const c of candidateOrgs) {
    if (c && !orgCandidates.includes(c)) orgCandidates.push(c);
  }
  const slug = normalized.split('.')[0];
  if (slug && !orgCandidates.includes(slug)) orgCandidates.push(slug);

  let verifiedOrg = null;
  for (const orgLogin of orgCandidates.slice(0, 3)) {
    const orgRes = await httpClient.fetchJson(`https://api.github.com/orgs/${encodeURIComponent(orgLogin)}`, {
      headers,
      timeout: 4500
    });
    if (orgRes.rateLimited) {
      result.rateLimited = true;
      result.note = 'GitHub API unauthenticated rate limit reached; using corporate Atom feed fallback.';
      break;
    }
    if (orgRes.ok && orgRes.data) {
      const blogDomain = normalizeDomain(orgRes.data.blog || '');
      const emailDomain = normalizeDomain(orgRes.data.email || '');
      if (
        blogDomain === normalized ||
        emailDomain === normalized ||
        orgLogin.toLowerCase() === slug ||
        orgRes.data.login.toLowerCase() === knownOrg?.toLowerCase()
      ) {
        verifiedOrg = orgRes.data;
        break;
      }
    }
  }

  if (!verifiedOrg && !result.rateLimited && companyName) {
    const searchRes = await httpClient.fetchJson(
      `https://api.github.com/search/users?q=${encodeURIComponent(companyName)}+type:org&per_page=3`,
      { headers, timeout: 4500 }
    );
    if (searchRes.rateLimited) {
      result.rateLimited = true;
    } else if (searchRes.ok && searchRes.data?.items?.length) {
      for (const item of searchRes.data.items.slice(0, 2)) {
        const orgRes = await httpClient.fetchJson(`https://api.github.com/orgs/${item.login}`, {
          headers,
          timeout: 4500
        });
        if (orgRes.ok && orgRes.data) {
          const blogDomain = normalizeDomain(orgRes.data.blog || '');
          if (blogDomain === normalized) {
            verifiedOrg = orgRes.data;
            break;
          }
        }
      }
    }
  }

  const orgLogin = verifiedOrg?.login || knownOrg || slug;
  result.org = orgLogin;

  if (verifiedOrg?.email && isDomainMatch(verifiedOrg.email.split('@')[1] || '', normalized)) {
    addEmail(
      verifiedOrg.email,
      null,
      'Organization Contact',
      verifiedOrg.html_url || `https://github.com/${orgLogin}`,
      `Listed on GitHub organization profile (${orgLogin})`
    );
  }

  // 2. Fetch official public organization members & recent repo commits
  if (!result.rateLimited) {
    const [reposRes, membersRes] = await Promise.all([
      httpClient.fetchJson(
        `https://api.github.com/orgs/${encodeURIComponent(orgLogin)}/repos?sort=pushed&type=public&per_page=5`,
        { headers, timeout: 5000 }
      ),
      httpClient.fetchJson(
        `https://api.github.com/orgs/${encodeURIComponent(orgLogin)}/public_members?per_page=30`,
        { headers, timeout: 5000 }
      )
    ]);

    if (reposRes.rateLimited || membersRes.rateLimited) {
      result.rateLimited = true;
      result.note = 'GitHub REST rate limit reached (add a free GitHub PAT in Settings for 5,000 req/hr).';
    }

    // Track ALL public org member logins first so commit checking knows who actually belongs to the org
    if (membersRes.ok && Array.isArray(membersRes.data)) {
      for (const m of membersRes.data) {
        if (m.login) orgMemberLogins.add(m.login.toLowerCase());
      }

      const memberSlice = membersRes.data.slice(0, githubToken ? 24 : 12);
      await mapConcurrent(memberSlice, 4, async (member) => {
        const userRes = await httpClient.fetchJson(`https://api.github.com/users/${member.login}`, {
          headers,
          timeout: 4500
        });
        if (userRes.rateLimited) {
          result.rateLimited = true;
          return;
        }
        if (!userRes.ok || !userRes.data) return;
        const u = userRes.data;
        const profileUrl = u.html_url || `https://github.com/${u.login}`;
        const role = cleanGithubBioRole(u.bio);

        if (u.name) {
          addPerson(u.name, role, u.email, profileUrl, u.avatar_url, u.login, { freshness: 'current' });
        }
        if (u.email && isDomainMatch(u.email.split('@')[1] || '', normalized)) {
          addEmail(u.email, u.name, role, profileUrl, `Official GitHub org member (@${u.login})`, {
            freshness: 'current'
          });
        }
      });
    }

    // Scan commits strictly for corporate @domain emails or verified org members (NOT external OSS contributors!)
    if (reposRes.ok && Array.isArray(reposRes.data)) {
      const repos = reposRes.data.filter((r) => !r.fork).slice(0, githubToken ? 6 : 4);
      await mapConcurrent(repos, 3, async (repo) => {
        const commitsRes = await httpClient.fetchJson(
          `https://api.github.com/repos/${encodeURIComponent(orgLogin)}/${encodeURIComponent(repo.name)}/commits?per_page=30`,
          { headers, timeout: 5000 }
        );
        if (commitsRes.rateLimited) {
          result.rateLimited = true;
          return;
        }
        if (!commitsRes.ok || !Array.isArray(commitsRes.data)) return;

        for (const c of commitsRes.data) {
          const authorName = c.commit?.author?.name;
          const authorEmail = c.commit?.author?.email;
          const committerName = c.commit?.committer?.name;
          const committerEmail = c.commit?.committer?.email;
          const authorLogin = c.author?.login?.toLowerCase() || '';
          const commitUrl = c.html_url || `https://github.com/${orgLogin}/${repo.name}`;
          const commitFreshness = classifyCommitFreshness(c.commit?.author?.date, 18);

          const hasCorporateAuthorEmail = Boolean(
            authorEmail && isDomainMatch(authorEmail.split('@')[1] || '', normalized)
          );
          const isOrgMember = Boolean(authorLogin && orgMemberLogins.has(authorLogin));

          // Only record person if they committed with @company.com email OR are an official org member
          if ((hasCorporateAuthorEmail || isOrgMember) && authorName && !/\[bot\]|github|noreply/i.test(authorName)) {
            addPerson(
              authorName,
              'Engineering (Verified Team)',
              authorEmail,
              commitUrl,
              c.author?.avatar_url || null,
              c.author?.login || null,
              {
                freshness: isOrgMember ? 'current' : commitFreshness.freshness,
                lastSeenDate: commitFreshness.lastSeenDate
              }
            );
          }

          for (const [e, n] of [
            [authorEmail, authorName],
            [committerEmail, committerName]
          ]) {
            if (e && isDomainMatch(e.split('@')[1] || '', normalized)) {
              addEmail(
                e,
                n,
                'Engineering (Verified Corporate Commit)',
                commitUrl,
                `Corporate email commit in ${orgLogin}/${repo.name}${
                  commitFreshness.lastSeenDate ? ` (${commitFreshness.lastSeenDate})` : ''
                }`,
                {
                  freshness: isOrgMember ? 'current' : commitFreshness.freshness,
                  lastSeenDate: commitFreshness.lastSeenDate
                }
              );
            }
          }
        }
      });
    }
  }

  // 3. Always enrich from public /orgs/<org>/people pages (official org members, zero REST quota!)
  //    And when REST is rate-limited, scan repo commit Atom feeds strictly for corporate @domain emails.
  if (orgLogin && peopleMap.size < 25 && typeof httpClient?.fetchText === 'function') {
    const pageNums = peopleMap.size === 0 ? [1, 2] : [1];
    const peoplePages = await Promise.all(
      pageNums.map((page) =>
        httpClient.fetchText(`https://github.com/orgs/${encodeURIComponent(orgLogin)}/people?page=${page}`, {
          timeout: 5000
        })
      )
    );

    for (const peoplePageRes of peoplePages) {
      if (!peoplePageRes.ok || !peoplePageRes.text || peoplePageRes.challengeDetected) continue;
      const $p = cheerio.load(peoplePageRes.text);
      $p('li.member-list-item').each((_, el) => {
        const $el = $p(el);
        const nameLink = $el
          .find('a[data-hovercard-type="user"]')
          .filter((__, a) => $p(a).text().trim().length > 0)
          .first();
        const nameText = nameLink.text().replace(/\s+/g, ' ').trim();
        const href = nameLink.attr('href') || $el.find('a[data-hovercard-type="user"]').first().attr('href') || '';
        const login = href.replace(/^\//, '').split('/')[0];
        const avatar = $el.find('img.avatar').attr('src') || null;
        if (nameText) {
          addPerson(
            nameText,
            'Company Team (GitHub Org)',
            null,
            `https://github.com/${login || orgLogin}`,
            avatar,
            login || null,
            { freshness: 'current' }
          );
        }
      });
    }
  }

  if (result.rateLimited && orgLogin) {
    const orgPageRes = await httpClient.fetchText(`https://github.com/${encodeURIComponent(orgLogin)}`, {
      timeout: 5000
    });

    if (orgPageRes.ok && orgPageRes.text) {
      const repoMatches = Array.from(
        orgPageRes.text.matchAll(new RegExp(`href="/${orgLogin}/([a-zA-Z0-9._-]+)"`, 'gi'))
      )
        .map((m) => m[1])
        .filter((r) => !['repositories', 'people', 'projects', 'packages', 'sponsors'].includes(r.toLowerCase()));

      const uniqueRepos = Array.from(new Set(repoMatches)).slice(0, 3);
      await mapConcurrent(uniqueRepos, 3, async (repoName) => {
        const atomRes = await httpClient.fetchText(
          `https://github.com/${encodeURIComponent(orgLogin)}/${encodeURIComponent(repoName)}/commits.atom`,
          { timeout: 5000 }
        );
        if (!atomRes.ok || !atomRes.text) return;

        // Parse each <entry> in Atom XML so commit <updated> timestamp stays paired with any @domain email
        const entries = atomRes.text.split('<entry>');
        for (const entryXml of entries.slice(1)) {
          const updatedMatch = entryXml.match(/<updated>([^<]+)<\/updated>/i);
          const commitFreshness = classifyCommitFreshness(updatedMatch?.[1], 18);
          const emails = extractEmailsFromText(entryXml, normalized);
          for (const e of emails) {
            addEmail(
              e,
              null,
              'Engineering (Corporate Commit)',
              `https://github.com/${orgLogin}/${repoName}`,
              `Corporate commit Atom feed (${repoName}${
                commitFreshness.lastSeenDate ? `, ${commitFreshness.lastSeenDate}` : ''
              })`,
              commitFreshness
            );
          }
        }
      });
    }
  }

  result.emails = Array.from(emailMap.values());
  result.people = Array.from(peopleMap.values());
  return result;
}
