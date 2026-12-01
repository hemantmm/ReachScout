import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import { mapConcurrent } from './httpClient.js';

const FORMER_PATTERNS = [
  /\bex[-\s]/i,
  /\bformer(?:ly)?\b/i,
  /\bpreviously\s+(?:at|with)\b/i,
  /\bpast:\s*/i,
  /\balumni\b/i
];

function companyTokens(companyName, domain) {
  const tokens = new Set();
  const domainBase = (domain || '').split('.')[0]?.toLowerCase();
  if (domainBase && domainBase.length >= 2) tokens.add(domainBase);
  if (companyName) {
    const clean = companyName
      .toLowerCase()
      .replace(/\b(inc|incorporated|llc|ltd|limited|corp|corporation|co|gmbh|plc)\b\.?/g, '')
      .trim();
    if (clean.length >= 2) tokens.add(clean);
    for (const part of clean.split(/\s+/)) {
      if (part.length >= 4) tokens.add(part);
    }
  }
  return Array.from(tokens);
}

function mentionsCompany(text, tokens, domain) {
  if (!text) return false;
  const lower = text.toLowerCase();
  if (domain && lower.includes(domain.toLowerCase())) return true;
  return tokens.some((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower));
}

function hasFormerHintForCompany(text, tokens) {
  if (!text) return false;
  const lower = text.toLowerCase();
  for (const t of tokens) {
    const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(?:ex[-\\s]|former(?:ly)?\\s+(?:at\\s+|of\\s+)?|previously\\s+at\\s+)${escaped}\\b`, 'i').test(lower)) {
      return true;
    }
  }
  return false;
}

function isIgnorableOrgString(str) {
  const lower = (str || '').trim().toLowerCase();
  return (
    !lower ||
    ['freelance', 'self-employed', 'self employed', 'independent', 'consultant', 'n/a', 'none', 'student', 'retired'].some(
      (w) => lower.includes(w)
    )
  );
}

/**
 * Inspects Gravatar public JSON profile (`<md5>.json`) for bio & linked GitHub/LinkedIn accounts.
 */
async function checkGravatarProfile(email, httpClient) {
  if (!email || !httpClient?.fetchJson) return null;
  const hash = crypto.createHash('md5').update(email.trim().toLowerCase()).digest('hex');
  const res = await httpClient.fetchJson(`https://en.gravatar.com/${hash}.json`, { timeout: 2500 });
  if (!res.ok || !res.data?.entry?.[0]) return null;

  const entry = res.data.entry[0];
  let githubUsername = null;
  let linkedinUrl = null;

  for (const acc of entry.accounts || []) {
    const url = acc.url || '';
    if ((acc.shortname === 'github' || url.includes('github.com/')) && !githubUsername) {
      githubUsername = acc.username || url.split('github.com/')[1]?.split('/')[0] || null;
    }
    if ((acc.shortname === 'linkedin' || url.includes('linkedin.com/in/')) && !linkedinUrl) {
      linkedinUrl = url;
    }
  }

  return {
    aboutMe: entry.aboutMe || '',
    displayName: entry.displayName || '',
    githubUsername,
    linkedinUrl
  };
}

/**
 * Inspects a GitHub user's public profile page for their current `.p-org` company field and bio.
 */
async function checkGitHubProfileCompany(username, httpClient) {
  if (!username || !httpClient?.fetchText) return null;
  const res = await httpClient.fetchText(`https://github.com/${encodeURIComponent(username)}`, {
    timeout: 4000
  });
  if (!res.ok || !res.text || res.challengeDetected) return null;

  const $ = cheerio.load(res.text);
  const currentOrg = $('.p-org').first().text().replace(/\s+/g, ' ').trim();
  const bio = $('.p-note').first().text().replace(/\s+/g, ' ').trim();
  const linkedinHref = $('a[href*="linkedin.com/in/"]').first().attr('href') || null;

  return { currentOrg, bio, linkedinUrl: linkedinHref };
}

/**
 * Checks Wikidata for notable people (`P108` employer + `P582` end time + description)
 * to catch known former employees / founders who moved on.
 */
async function checkWikidataEmployment(fullName, tokens, httpClient) {
  if (!fullName || !httpClient?.fetchJson) return null;
  const searchRes = await httpClient.fetchJson(
    `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
      fullName
    )}&language=en&limit=2&format=json`,
    { timeout: 3500 }
  );
  if (!searchRes.ok || !searchRes.data?.search?.length) return null;

  const candidate = searchRes.data.search.find(
    (s) => s.label?.toLowerCase() === fullName.toLowerCase()
  );
  if (!candidate) return null;

  const entRes = await httpClient.fetchJson(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${candidate.id}&props=claims|descriptions&languages=en&format=json`,
    { timeout: 3500 }
  );
  const ent = entRes.ok ? entRes.data?.entities?.[candidate.id] : null;
  if (!ent) return null;

  const desc = ent.descriptions?.en?.value || '';
  if (hasFormerHintForCompany(desc, tokens)) {
    return { status: 'former', reason: `Wikidata bio notes former role (${desc})` };
  }

  // Check P108 (employer) or P39 (position held) for P582 (end time)
  const employerClaims = [...(ent.claims?.P108 || []), ...(ent.claims?.P39 || [])];
  if (employerClaims.length > 0) {
    const employerIds = employerClaims
      .map((c) => ({ id: c?.mainsnak?.datavalue?.value?.id, ended: Boolean(c?.qualifiers?.P582?.length) }))
      .filter((x) => x.id);

    if (employerIds.length > 0) {
      const eRes = await httpClient.fetchJson(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${employerIds
          .slice(0, 6)
          .map((e) => e.id)
          .join('|')}&props=labels&languages=en&format=json`,
        { timeout: 3500 }
      );
      const labels = eRes.ok ? eRes.data?.entities || {} : {};
      let sawActiveCompany = false;
      let sawEndedCompany = false;
      let activeOtherOrg = null;

      for (const emp of employerIds) {
        const label = labels[emp.id]?.labels?.en?.value || '';
        if (mentionsCompany(label, tokens, '')) {
          if (emp.ended) sawEndedCompany = true;
          else sawActiveCompany = true;
        } else if (!emp.ended && label) {
          activeOtherOrg = label;
        }
      }

      if (sawEndedCompany && !sawActiveCompany) {
        return {
          status: 'former',
          reason: activeOtherOrg
            ? `Wikidata records end date at company (current: ${activeOtherOrg})`
            : 'Wikidata records end date at company'
        };
      }
      if (sawActiveCompany) {
        return { status: 'current', reason: 'Confirmed active employer on Wikidata' };
      }
    }
  }

  // If description explicitly identifies them as founder/CEO of a different named org
  const otherFounder = desc.match(/\b(?:ceo|founder|co-founder)\s+(?:of|at)\s+([A-Z][a-zA-Z0-9 .&-]{2,30})/);
  if (otherFounder && !mentionsCompany(otherFounder[1], tokens, '')) {
    return { status: 'former', reason: `Wikidata bio indicates current role: ${desc}` };
  }

  return null;
}

/**
 * Evaluates source freshness and runs cross-platform current-employment checks
 * (GitHub current company `.p-org`, Gravatar JSON profile, Wikidata `P108`/`P582`, plus LinkedIn search links).
 */
export async function verifyCurrentEmployment(records, company, { httpClient } = {}) {
  const domain = company?.domain || '';
  const companyName = company?.name || domain;
  const tokens = companyTokens(companyName, domain);
  const githubOrg = (company?.githubOrg || '').toLowerCase();

  // Separate generic mailboxes (always active company inboxes) from personal leads
  const personalRecords = records.filter((r) => r.type === 'personal');

  // 1. Initial baseline status from source authority + recency timestamps
  for (const rec of records) {
    if (rec.type === 'generic') {
      rec.employmentStatus = 'current';
      rec.employmentReason = 'Active company departmental/role mailbox';
      continue;
    }

    const sources = rec.sources || [];
    const lastSeenDates = sources.map((s) => s.lastSeenDate).filter(Boolean).sort();
    rec.lastSeenDate = lastSeenDates[lastSeenDates.length - 1] || null;

    if (rec.fullName) {
      rec.linkedinSearchUrl = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(
        `${rec.fullName} ${companyName}`
      )}`;
    }

    const hasCurrentSource = sources.some((s) => s.freshness === 'current');
    const hasRecentSource = sources.some((s) => s.freshness === 'recent');
    const hasExpiredOnly = sources.length > 0 && sources.every((s) => s.freshness === 'expired');

    if (hasCurrentSource) {
      rec.employmentStatus = 'current';
      const curSrc = sources.find((s) => s.freshness === 'current');
      rec.employmentReason =
        curSrc.name === 'Company Website'
          ? 'Listed on live company website'
          : curSrc.name.startsWith('GitHub')
            ? 'Verified current member of company GitHub org'
            : `Active listing in ${curSrc.name}`;
    } else if (hasRecentSource) {
      rec.employmentStatus = 'current';
      const recSrc = sources.find((s) => s.freshness === 'recent');
      rec.employmentReason = `Recent corporate activity in ${recSrc.name}${
        recSrc.lastSeenDate ? ` (${recSrc.lastSeenDate})` : ''
      }`;
    } else if (hasExpiredOnly) {
      rec.employmentStatus = 'former';
      rec.employmentReason = sources[0]?.staleReason || 'Key/credential revoked or expired';
    } else {
      rec.employmentStatus = 'unverified';
      const yearHint = rec.lastSeenDate ? rec.lastSeenDate.slice(0, 4) : 'past record';
      rec.employmentReason = `Historical record only (last seen ${yearHint} in ${
        sources[0]?.name || 'public archive'
      }) — verify on LinkedIn`;
    }
  }

  // 2. Cross-platform active employment verification on personal leads
  //    Prioritize leads with GitHub usernames or unverified status so external checks count most
  const prioritized = [...personalRecords].sort((a, b) => {
    const scoreA = (a.githubUsername ? 2 : 0) + (a.employmentStatus === 'unverified' ? 1 : 0);
    const scoreB = (b.githubUsername ? 2 : 0) + (b.employmentStatus === 'unverified' ? 1 : 0);
    return scoreB - scoreA;
  });
  const targets = prioritized.slice(0, 45);

  await mapConcurrent(targets, 6, async (rec) => {
    // Check Gravatar JSON profile (returns bio, linked GitHub username, LinkedIn URL)
    const gravProfile = await checkGravatarProfile(rec.email, httpClient).catch(() => null);
    if (gravProfile) {
      if (gravProfile.linkedinUrl && !rec.linkedinProfileUrl) {
        rec.linkedinProfileUrl = gravProfile.linkedinUrl;
      }
      if (!rec.githubUsername && gravProfile.githubUsername) {
        rec.githubUsername = gravProfile.githubUsername;
      }
      if (gravProfile.aboutMe) {
        if (hasFormerHintForCompany(gravProfile.aboutMe, tokens)) {
          rec.employmentStatus = 'former';
          rec.employmentReason = `Gravatar bio indicates former role (${gravProfile.aboutMe.slice(0, 70)})`;
          return;
        }
        if (
          mentionsCompany(gravProfile.aboutMe, tokens, domain) &&
          !FORMER_PATTERNS.some((rx) => rx.test(gravProfile.aboutMe))
        ) {
          rec.employmentStatus = 'current';
          rec.employmentReason = 'Confirmed in Gravatar public profile bio';
        }
      }
    }

    // Check GitHub Profile current `.p-org` company field & bio
    if (rec.githubUsername) {
      const ghProfile = await checkGitHubProfileCompany(rec.githubUsername, httpClient).catch(() => null);
      if (ghProfile) {
        if (ghProfile.linkedinUrl && !rec.linkedinProfileUrl) {
          rec.linkedinProfileUrl = ghProfile.linkedinUrl;
        }
        const bioAndOrg = `${ghProfile.currentOrg} ${ghProfile.bio}`;
        if (hasFormerHintForCompany(bioAndOrg, tokens)) {
          rec.employmentStatus = 'former';
          rec.employmentReason = `GitHub profile states former role (${ghProfile.bio || ghProfile.currentOrg})`;
          return;
        }
        if (ghProfile.currentOrg && !isIgnorableOrgString(ghProfile.currentOrg)) {
          const matchesTarget =
            mentionsCompany(ghProfile.currentOrg, tokens, domain) ||
            (githubOrg && ghProfile.currentOrg.toLowerCase().includes(`@${githubOrg}`));
          if (matchesTarget) {
            rec.employmentStatus = 'current';
            rec.employmentReason = `GitHub profile currently lists ${ghProfile.currentOrg}`;
          } else if (rec.employmentStatus !== 'current') {
            // If they weren't found on live team/org and their GitHub profile lists another company -> left!
            rec.employmentStatus = 'former';
            rec.employmentReason = `GitHub profile now lists "${ghProfile.currentOrg}"`;
            return;
          }
        }
      }
    }
  });

  // 3. Check Wikidata P108/P582 for top unverified named leads (catches notable founders/execs who moved on)
  const unverifiedNamed = personalRecords
    .filter((r) => r.employmentStatus === 'unverified' && r.fullName)
    .slice(0, 10);

  await mapConcurrent(unverifiedNamed, 4, async (rec) => {
    const wd = await checkWikidataEmployment(rec.fullName, tokens, httpClient).catch(() => null);
    if (wd) {
      rec.employmentStatus = wd.status;
      rec.employmentReason = wd.reason;
    }
  });

  // 4. Reflect verified employment status in confidence & statusLabel transparently
  return records.map((rec) => {
    if (rec.type === 'generic') return rec;

    const factors = [...(rec.confidenceFactors || [])];
    let confidence = rec.confidence;
    let statusLabel = rec.statusLabel;

    if (rec.employmentStatus === 'former') {
      confidence = Math.min(confidence, 18);
      statusLabel = 'Left Company';
      factors.push(`Employment check: ${rec.employmentReason}`);
    } else if (rec.employmentStatus === 'unverified') {
      confidence = Math.min(confidence, 58);
      statusLabel = 'Unverified (Historical)';
      factors.push(`Employment check: ${rec.employmentReason}`);
    } else if (rec.employmentStatus === 'current') {
      if (rec.discoveryMethod === 'discovered') {
        confidence = Math.max(confidence, 82);
        statusLabel = confidence >= 85 ? 'Verified Current' : 'Likely Current';
      } else {
        statusLabel = confidence >= 80 ? 'Verified Current' : 'Likely Current';
      }
      factors.push(`Employment check: ${rec.employmentReason}`);
    }

    return {
      ...rec,
      confidence,
      statusLabel,
      confidenceFactors: factors
    };
  });
}
