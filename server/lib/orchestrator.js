import { resolveCompany } from './companyResolver.js';
import { crawlCompanyWebsite } from './websiteCrawler.js';
import { gatherGitHubIntel } from './githubIntel.js';
import { gatherEmployeeIntel } from './employeeIntel.js';
import { gatherPublicArchiveIntel } from './publicArchivesIntel.js';
import { buildCompanyLeadList, generateEmailCandidates } from './patternEngine.js';
import {
  checkGravatar,
  inspectDomainMailInfra,
  probeSmtpMailbox,
  verifyAndScoreLeadList
} from './verifier.js';
import { verifyCurrentEmployment } from './employmentVerifier.js';
import { mapConcurrent } from './httpClient.js';
import { normalizeDomain } from './emailUtils.js';

/**
 * Runs the full multi-source free OSINT discovery pipeline for a company name or domain.
 */
export async function runCompanyDiscovery(
  { query, overrideDomain = '', githubToken = '', enableSmtpProbe = false, maxCrawlPages = 18 },
  {
    httpClient,
    onEvent = () => {},
    deps = {}
  }
) {
  const resolveFn = deps.resolveCompany || resolveCompany;
  const crawlFn = deps.crawlCompanyWebsite || crawlCompanyWebsite;
  const githubFn = deps.gatherGitHubIntel || gatherGitHubIntel;
  const employeeFn = deps.gatherEmployeeIntel || gatherEmployeeIntel;
  const archivesFn = deps.gatherPublicArchiveIntel || gatherPublicArchiveIntel;
  const mxFn = deps.inspectDomainMailInfra || inspectDomainMailInfra;
  const verifyListFn = deps.verifyAndScoreLeadList || verifyAndScoreLeadList;
  const verifyEmploymentFn = deps.verifyCurrentEmployment || verifyCurrentEmployment;

  const startedAt = Date.now();

  onEvent('stage', {
    stage: 'resolving',
    message: overrideDomain
      ? `Targeting domain ${overrideDomain}...`
      : `Resolving official website for "${query}"...`
  });

  // 1. Resolve Company -> Domain & Candidates
  const targetQuery = overrideDomain ? normalizeDomain(overrideDomain) || query : query;
  const resolution = await resolveFn(targetQuery, { httpClient, githubToken });

  if (!resolution.primary) {
    throw new Error(`Could not find an official website domain for "${query}". Try entering the domain directly (e.g. stripe.com).`);
  }

  const company = resolution.primary;
  const domain = company.domain;

  onEvent('company_resolved', {
    company,
    candidates: resolution.candidates
  });

  const sourceTelemetry = {
    website: { label: 'Company Website & Team', status: 'running', count: 0, detail: 'Crawling team, about & handbook...' },
    employees: { label: 'Staff & Leadership', status: 'running', count: 0, detail: 'Checking leadership & employee profiles...' },
    github: { label: 'GitHub Org Members', status: 'running', count: 0, detail: 'Scanning org members & corporate commits...' },
    pgp: { label: 'OpenPGP Keyserver', status: 'running', count: 0, detail: 'Querying keyserver.ubuntu.com...' },
    hackerNews: { label: 'Hacker News', status: 'running', count: 0, detail: 'Searching HN threads...' },
    npm: { label: 'npm Registry', status: 'running', count: 0, detail: 'Checking package maintainers...' },
    webMentions: { label: 'Public Web Mentions', status: 'running', count: 0, detail: 'Checking indexed mentions...' },
    dns: { label: 'DNS & Mail Infra', status: 'running', count: 0, detail: 'Inspecting MX, SPF, DMARC...' },
    employment: { label: 'Employment Check', status: 'running', count: 0, detail: 'Waiting for discovered people...' }
  };

  const emitTelemetry = () => onEvent('source_update', { sources: { ...sourceTelemetry } });
  emitTelemetry();

  // 2. Run DNS Mail Check + Website Crawl + Public Archives + GitHub in parallel
  const dnsPromise = mxFn(domain).then((infra) => {
    sourceTelemetry.dns = {
      label: 'DNS & Mail Infra',
      status: infra.acceptsMail ? 'done' : 'warning',
      count: infra.mxRecords.length,
      detail: infra.acceptsMail ? `${infra.provider} (${infra.mxRecords.length} MX)` : 'No MX records found'
    };
    emitTelemetry();
    return infra;
  });

  const crawlPromise = crawlFn(domain, {
    httpClient,
    maxPages: maxCrawlPages,
    onProgress: (p) => {
      sourceTelemetry.website.detail = `Crawled ${p.pagesCrawled} page(s)...`;
      emitTelemetry();
    }
  }).then((crawlRes) => {
    sourceTelemetry.website = {
      label: 'Company Website',
      status: crawlRes.blockedOrEmpty ? 'warning' : 'done',
      count: crawlRes.emails.length,
      peopleCount: crawlRes.people.length,
      detail: crawlRes.blockedOrEmpty
        ? 'Site uses bot protection; crawled available pages'
        : `Crawled ${crawlRes.pagesCrawled} pages (${crawlRes.emails.length} emails, ${crawlRes.people.length} people)`
    };
    emitTelemetry();
    return crawlRes;
  });

  // Wait for website crawl before GitHub if we didn't already have a known githubOrg,
  // OR pass company.githubOrg immediately! Actually let's start archives immediately,
  // and let website crawl finish or timeout briefly so GitHub benefits from footer github.com/<org> links!
  const archivesPromise = archivesFn({
    domain,
    companyName: company.name,
    httpClient,
    scanWaybackContent: true
  }).then((archRes) => {
    sourceTelemetry.pgp = {
      label: 'OpenPGP Keyserver',
      status: archRes.sources.pgp?.status === 'ok' ? 'done' : 'warning',
      count: archRes.sources.pgp?.count || 0,
      detail:
        archRes.sources.pgp?.status === 'ok'
          ? `${archRes.sources.pgp.count} PGP key email(s)`
          : 'No PGP entries or unreachable'
    };
    sourceTelemetry.hackerNews = {
      label: 'Hacker News',
      status: archRes.sources.hackerNews?.status === 'ok' ? 'done' : 'warning',
      count: archRes.sources.hackerNews?.count || 0,
      detail: `${archRes.sources.hackerNews?.count || 0} mention(s)`
    };
    sourceTelemetry.npm = {
      label: 'npm Registry',
      status: archRes.sources.npm?.status === 'ok' ? 'done' : 'warning',
      count: archRes.sources.npm?.count || 0,
      detail: `${archRes.sources.npm?.count || 0} maintainer email(s)`
    };
    sourceTelemetry.webMentions = {
      label: 'Public Web Mentions',
      status:
        archRes.sources.webMentions?.status === 'ok'
          ? 'done'
          : archRes.sources.webMentions?.status === 'challenge_blocked'
            ? 'skipped'
            : 'warning',
      count: archRes.sources.webMentions?.count || 0,
      detail:
        archRes.sources.webMentions?.status === 'challenge_blocked'
          ? 'Skipped (search engine rate/bot check)'
          : `${archRes.sources.webMentions?.count || 0} mention(s)`
    };
    emitTelemetry();
    return archRes;
  });

  const employeePromise = employeeFn({
    companyName: company.name,
    domain,
    enwikiTitle: company.enwikiTitle || null,
    httpClient
  }).then((empRes) => {
    const profileBlocked = empRes.sources?.employeeProfiles?.status === 'challenge_blocked';
    sourceTelemetry.employees = {
      label: 'Staff & Leadership',
      status: empRes.people.length > 0 ? 'done' : profileBlocked ? 'warning' : 'done',
      count: empRes.people.length,
      detail:
        empRes.people.length > 0
          ? `Found ${empRes.people.length} verified employee(s)`
          : profileBlocked
            ? 'Web profile search rate-limited; used Wikipedia/Wikidata'
            : 'Checked Wikipedia & public profiles'
    };
    emitTelemetry();
    return empRes;
  });

  const crawlRes = await crawlPromise;

  // Now run GitHub Intel with both resolved org and footer-discovered org handles
  const githubRes = await githubFn({
    domain,
    companyName: company.name,
    knownOrg: company.githubOrg,
    candidateOrgs: crawlRes.social?.githubOrgs || [],
    httpClient,
    githubToken
  }).then((gh) => {
    sourceTelemetry.github = {
      label: 'GitHub Org Members',
      status: gh.rateLimited && gh.emails.length === 0 ? 'warning' : 'done',
      count: gh.emails.length,
      peopleCount: gh.people.length,
      detail: gh.note
        ? gh.note
        : gh.org
          ? `Scanned org "${gh.org}" (${gh.emails.length} corporate emails, ${gh.people.length} org members)`
          : 'No matching GitHub org found'
    };
    emitTelemetry();
    return gh;
  });

  const [domainInfra, archRes, empRes] = await Promise.all([dnsPromise, archivesPromise, employeePromise]);

  onEvent('stage', {
    stage: 'inferring',
    message: 'Inferring email format patterns & verifying addresses...'
  });

  // 3. Merge all discovered emails and verified company employees
  const discoveredEmails = [
    ...crawlRes.emails,
    ...githubRes.emails,
    ...archRes.emails
  ];

  const discoveredPeople = [
    ...(company.executives || []).map((ex) => ({
      fullName: ex.name,
      title: ex.title,
      source: ex.source || 'Wikidata',
      sourceUrl: company.website,
      freshness: 'current'
    })),
    ...(empRes?.people || []),
    ...crawlRes.people,
    ...githubRes.people,
    ...(archRes.people || [])
  ];

  const { records, patternInfo } = buildCompanyLeadList({
    discoveredEmails,
    discoveredPeople,
    domain
  });

  // 4. Verify deliverability (Gravatar + optional SMTP + confidence scoring)
  const scoredLeads = await verifyListFn(records, domainInfra, patternInfo, {
    httpClient,
    enableSmtpProbe
  });

  // 5. Verify current employment across freshness timestamps, GitHub `.p-org`, Gravatar bio, & Wikidata
  onEvent('stage', {
    stage: 'verifying_employment',
    message: 'Checking cross-platform profiles & freshness to filter out former employees...'
  });

  const verifiedLeads = await verifyEmploymentFn(scoredLeads, company, { httpClient });

  const statusOrder = { current: 0, unverified: 1, former: 2 };
  verifiedLeads.sort((a, b) => {
    const sa = statusOrder[a.employmentStatus] ?? 1;
    const sb = statusOrder[b.employmentStatus] ?? 1;
    if (sa !== sb) return sa - sb;
    if (a.type !== b.type) return a.type === 'personal' ? -1 : 1;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return a.email.localeCompare(b.email);
  });

  const currentEmployees = verifiedLeads.filter((l) => l.type === 'personal' && l.employmentStatus === 'current').length;
  const unverifiedEmployees = verifiedLeads.filter((l) => l.type === 'personal' && l.employmentStatus === 'unverified').length;
  const formerEmployees = verifiedLeads.filter((l) => l.type === 'personal' && l.employmentStatus === 'former').length;

  sourceTelemetry.employment = {
    label: 'Employment Check',
    status: currentEmployees > 0 ? 'done' : 'warning',
    count: currentEmployees,
    detail: `${currentEmployees} current, ${unverifiedEmployees} stale/unverified, ${formerEmployees} left`
  };
  emitTelemetry();

  const stats = {
    total: verifiedLeads.length,
    personal: verifiedLeads.filter((l) => l.type === 'personal').length,
    generic: verifiedLeads.filter((l) => l.type === 'generic').length,
    currentEmployees,
    unverifiedEmployees,
    formerEmployees,
    discovered: verifiedLeads.filter((l) => l.discoveryMethod === 'discovered').length,
    inferred: verifiedLeads.filter((l) => l.discoveryMethod !== 'discovered').length,
    verifiedCount: verifiedLeads.filter((l) => l.confidence >= 85).length,
    durationMs: Date.now() - startedAt
  };

  return {
    query,
    company: {
      ...company,
      social: crawlRes.social || {}
    },
    candidates: resolution.candidates,
    domainInfra,
    patternInfo,
    sources: sourceTelemetry,
    stats,
    leads: verifiedLeads
  };
}

/**
 * Single-person Email Finder (Name + Company/Domain).
 * Checks public sources + domain pattern + Gravatar + optional SMTP probe.
 */
export async function findPersonEmail(
  { fullName, companyOrDomain, githubToken = '', enableSmtpProbe = false },
  { httpClient, deps = {} }
) {
  const resolveFn = deps.resolveCompany || resolveCompany;
  const mxFn = deps.inspectDomainMailInfra || inspectDomainMailInfra;

  const resolution = await resolveFn(companyOrDomain, { httpClient, githubToken });
  if (!resolution.primary) {
    throw new Error(`Could not resolve domain for "${companyOrDomain}".`);
  }

  const company = resolution.primary;
  const domain = company.domain;

  // Quick discovery pass using lightweight sources + site crawl (capped at 8 pages for speed)
  const [domainInfra, crawlRes, ghRes, archRes] = await Promise.all([
    mxFn(domain),
    (deps.crawlCompanyWebsite || crawlCompanyWebsite)(domain, { httpClient, maxPages: 8 }),
    (deps.gatherGitHubIntel || gatherGitHubIntel)({
      domain,
      companyName: company.name,
      knownOrg: company.githubOrg,
      httpClient,
      githubToken
    }),
    (deps.gatherPublicArchiveIntel || gatherPublicArchiveIntel)({
      domain,
      companyName: company.name,
      httpClient,
      scanWaybackContent: false
    })
  ]);

  const discoveredEmails = [...crawlRes.emails, ...ghRes.emails, ...archRes.emails];
  const { records, patternInfo } = buildCompanyLeadList({
    discoveredEmails,
    discoveredPeople: [],
    domain
  });

  const candidates = generateEmailCandidates(fullName, domain, patternInfo.primaryPattern);
  const topCandidates = candidates.slice(0, 6);

  // Check if any candidate already exists verbatim in public OSINT records
  const discoveredByEmail = new Map(records.map((r) => [r.email.toLowerCase(), r]));

  const evaluated = await mapConcurrent(topCandidates, 4, async (cand) => {
    const publicMatch = discoveredByEmail.get(cand.email.toLowerCase());
    const grav = await checkGravatar(cand.email, httpClient).catch(() => ({ hasGravatar: false, gravatarUrl: null }));

    let smtp = { status: 'skipped', detail: 'SMTP check skipped' };
    if (enableSmtpProbe && domainInfra.acceptsMail && domainInfra.mxRecords[0]?.exchange) {
      smtp = await probeSmtpMailbox(cand.email, domainInfra.mxRecords[0].exchange, { timeoutMs: 2500 });
    }

    let score = 35;
    const signals = [];

    if (publicMatch) {
      score = 94;
      signals.push(`Found directly in public source (${publicMatch.sources.map((s) => s.name).join(', ')})`);
    } else if (cand.isPrimaryMatch && patternInfo.primaryPattern) {
      score = patternInfo.strength === 'strong' ? 76 : 64;
      signals.push(`Matches detected company format ${patternInfo.primaryDisplay}`);
    } else {
      signals.push(`Standard permutation (${cand.patternLabel})`);
    }

    if (domainInfra.acceptsMail) {
      score += 8;
      signals.push(`Valid MX (${domainInfra.provider})`);
    } else {
      score = Math.min(score, 15);
      signals.push('No MX records for domain');
    }

    if (grav.hasGravatar) {
      score += 18;
      signals.push('Gravatar profile confirmed');
    }

    if (smtp.status === 'valid') {
      score += 15;
      signals.push('SMTP server accepted recipient');
    } else if (smtp.status === 'invalid') {
      score = Math.min(score, 12);
      signals.push('SMTP server rejected recipient');
    }

    return {
      ...cand,
      score: Math.max(5, Math.min(99, score)),
      foundPublicly: Boolean(publicMatch),
      sources: publicMatch?.sources || [],
      hasGravatar: grav.hasGravatar,
      gravatarUrl: grav.gravatarUrl,
      smtp,
      signals
    };
  });

  evaluated.sort((a, b) => b.score - a.score || a.rank - b.rank);

  return {
    fullName,
    company,
    domainInfra,
    patternInfo,
    bestMatch: evaluated[0] || null,
    alternatives: evaluated.slice(1)
  };
}
