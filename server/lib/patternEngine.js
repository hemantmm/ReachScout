import { classifyDepartmentFromTitle, classifyEmailType, inferNameFromEmail, normalizeDomain, normalizePersonName } from './emailUtils.js';

export const PATTERN_DEFINITIONS = [
  {
    id: 'first.last',
    label: '{first}.{last}',
    example: 'john.doe',
    build: (n) => `${n.first}.${n.last}`
  },
  {
    id: 'first',
    label: '{first}',
    example: 'john',
    build: (n) => `${n.first}`
  },
  {
    id: 'flast',
    label: '{f}{last}',
    example: 'jdoe',
    build: (n) => `${n.f}${n.last}`
  },
  {
    id: 'firstlast',
    label: '{first}{last}',
    example: 'johndoe',
    build: (n) => `${n.first}${n.last}`
  },
  {
    id: 'first_last',
    label: '{first}_{last}',
    example: 'john_doe',
    build: (n) => `${n.first}_${n.last}`
  },
  {
    id: 'firstl',
    label: '{first}{l}',
    example: 'johnd',
    build: (n) => `${n.first}${n.l}`
  },
  {
    id: 'f.last',
    label: '{f}.{last}',
    example: 'j.doe',
    build: (n) => `${n.f}.${n.last}`
  },
  {
    id: 'first-last',
    label: '{first}-{last}',
    example: 'john-doe',
    build: (n) => `${n.first}-${n.last}`
  },
  {
    id: 'last.first',
    label: '{last}.{first}',
    example: 'doe.john',
    build: (n) => `${n.last}.${n.first}`
  },
  {
    id: 'last',
    label: '{last}',
    example: 'doe',
    build: (n) => `${n.last}`
  }
];

/**
 * Matches an email local-part against a known person's name (if available) or structural heuristics.
 */
export function detectPatternForEmail(email, fullName = null) {
  if (!email || !email.includes('@')) return null;
  const local = email.split('@')[0].toLowerCase().replace(/\+.*/, '');
  const { type } = classifyEmailType(local);
  if (type === 'generic') return null;

  if (fullName) {
    const norm = normalizePersonName(fullName);
    if (norm) {
      for (const def of PATTERN_DEFINITIONS) {
        if (def.build(norm) === local) {
          return def.id;
        }
      }
    }
  }

  // Structural inference when name is unknown
  if (/^[a-z]{2,20}\.[a-z]{2,24}$/.test(local)) return 'first.last';
  if (/^[a-z]{2,20}_[a-z]{2,24}$/.test(local)) return 'first_last';
  if (/^[a-z]{2,20}-[a-z]{2,24}$/.test(local)) return 'first-last';
  if (/^[a-z]\.[a-z]{2,24}$/.test(local)) return 'f.last';
  if (/^[a-z]{2,14}$/.test(local)) return 'first';
  return null;
}

/**
 * Analyzes discovered personal emails to determine the company's dominant email format pattern.
 */
export function inferCompanyPatterns(discoveredEmails, domain) {
  const counts = new Map();
  let personalCount = 0;

  for (const item of discoveredEmails) {
    const { type } = classifyEmailType(item.email);
    if (type !== 'personal') continue;
    personalCount += 1;

    const patternId = detectPatternForEmail(item.email, item.fullName);
    if (patternId) {
      counts.set(patternId, (counts.get(patternId) || 0) + 1);
    }
  }

  const totalMatched = Array.from(counts.values()).reduce((sum, n) => sum + n, 0);
  const breakdown = Array.from(counts.entries())
    .map(([id, count]) => {
      const def = PATTERN_DEFINITIONS.find((p) => p.id === id);
      return {
        id,
        label: def?.label || id,
        pattern: `${def?.label || id}@${domain}`,
        count,
        percentage: totalMatched > 0 ? Math.round((count / totalMatched) * 100) : 0
      };
    })
    .sort((a, b) => b.count - a.count);

  const primary = breakdown[0] || null;
  let strength = 'none';
  if (primary) {
    if (primary.count >= 2) strength = 'strong';
    else if (primary.count === 1) strength = 'moderate';
  }

  return {
    primaryPattern: primary ? primary.id : null,
    primaryLabel: primary ? primary.label : null,
    primaryDisplay: primary ? primary.pattern : null,
    strength,
    personalSampleCount: personalCount,
    breakdown
  };
}

/**
 * Generates ranked email permutations for a person at a domain, prioritizing the detected company pattern.
 */
export function generateEmailCandidates(fullName, domain, preferredPatternId = null) {
  const norm = normalizePersonName(fullName);
  const normalizedDomain = normalizeDomain(domain);
  if (!norm || !normalizedDomain) return [];

  const orderedDefs = [];
  if (preferredPatternId) {
    const match = PATTERN_DEFINITIONS.find((d) => d.id === preferredPatternId);
    if (match) orderedDefs.push(match);
  }
  for (const def of PATTERN_DEFINITIONS) {
    if (def.id !== preferredPatternId) orderedDefs.push(def);
  }

  const seen = new Set();
  const candidates = [];

  for (let i = 0; i < orderedDefs.length; i++) {
    const def = orderedDefs[i];
    const local = def.build(norm);
    const email = `${local}@${normalizedDomain}`;
    if (seen.has(email)) continue;
    seen.add(email);

    candidates.push({
      email,
      patternId: def.id,
      patternLabel: def.label,
      isPrimaryMatch: Boolean(preferredPatternId && def.id === preferredPatternId),
      rank: i + 1
    });
  }

  return candidates;
}

/**
 * Merges discovered emails and discovered people across OSINT sources,
 * enriches person metadata, and generates pattern-inferred emails for uncovered people.
 */
export function buildCompanyLeadList({ discoveredEmails, discoveredPeople, domain }) {
  const normalizedDomain = normalizeDomain(domain);
  const emailRecords = new Map();

  // 1. Consolidate all publicly discovered emails
  for (const raw of discoveredEmails) {
    const email = (raw.email || '').toLowerCase().trim();
    if (!email || !email.includes('@')) continue;

    const { type, department } = classifyEmailType(email);
    const inferredName = !raw.fullName && type === 'personal' ? inferNameFromEmail(email) : null;
    const normName = raw.fullName ? normalizePersonName(raw.fullName) : null;

    const existing = emailRecords.get(email);
    const sourceEntry = {
      name: raw.source,
      url: raw.sourceUrl || `https://${normalizedDomain}`,
      snippet: raw.snippet || '',
      freshness: raw.freshness || null,
      lastSeenDate: raw.lastSeenDate || null,
      staleReason: raw.staleReason || null
    };

    if (!existing) {
      emailRecords.set(email, {
        email,
        type,
        department: department || classifyDepartmentFromTitle(raw.title),
        discoveryMethod: 'discovered',
        patternUsed: null,
        firstName: normName?.firstName || raw.firstName || inferredName?.firstName || null,
        lastName: normName?.lastName || raw.lastName || inferredName?.lastName || null,
        fullName: normName?.fullName || raw.fullName || inferredName?.fullName || null,
        title: raw.title || null,
        avatarUrl: raw.avatarUrl || null,
        githubUsername: raw.githubUsername || null,
        sources: [sourceEntry],
        candidateAlternatives: []
      });
    } else {
      if (!existing.sources.some((s) => s.name === sourceEntry.name && s.url === sourceEntry.url)) {
        existing.sources.push(sourceEntry);
      }
      if (!existing.fullName && (normName?.fullName || raw.fullName)) {
        existing.firstName = normName?.firstName || raw.firstName;
        existing.lastName = normName?.lastName || raw.lastName;
        existing.fullName = normName?.fullName || raw.fullName;
      }
      if (!existing.title && raw.title) existing.title = raw.title;
      if (!existing.avatarUrl && raw.avatarUrl) existing.avatarUrl = raw.avatarUrl;
      if (!existing.githubUsername && raw.githubUsername) existing.githubUsername = raw.githubUsername;
    }
  }

  // 2. Match discovered people against existing emails (by explicit email or name match)
  const recordsList = Array.from(emailRecords.values());
  const unmatchedPeople = [];

  for (const person of discoveredPeople) {
    const norm = normalizePersonName(person.fullName || `${person.firstName || ''} ${person.lastName || ''}`);
    if (!norm) continue;

    // Check if person's email is already in emailRecords
    let matched = person.email ? emailRecords.get(person.email.toLowerCase()) : null;

    // Or match by full name / email pattern match
    if (!matched) {
      matched = recordsList.find((r) => {
        if (r.type !== 'personal') return false;
        if (r.fullName && r.fullName.toLowerCase() === norm.fullName.toLowerCase()) return true;
        const local = r.email.split('@')[0].toLowerCase();
        return PATTERN_DEFINITIONS.some((def) => def.build(norm) === local);
      });
    }

    if (matched) {
      if (!matched.fullName) {
        matched.fullName = norm.fullName;
        matched.firstName = norm.firstName;
        matched.lastName = norm.lastName;
      }
      if (!matched.title && person.title) matched.title = person.title;
      if (!matched.department && matched.title) {
        matched.department = classifyDepartmentFromTitle(matched.title);
      }
      if (!matched.avatarUrl && person.avatarUrl) matched.avatarUrl = person.avatarUrl;
      if (!matched.githubUsername && person.githubUsername) matched.githubUsername = person.githubUsername;
      if (
        person.sourceUrl &&
        !matched.sources.some((s) => s.name === person.source && s.url === person.sourceUrl)
      ) {
        matched.sources.push({
          name: person.source,
          url: person.sourceUrl,
          snippet: person.title ? `${norm.fullName} — ${person.title}` : norm.fullName,
          freshness: person.freshness || null,
          lastSeenDate: person.lastSeenDate || null,
          staleReason: person.staleReason || null
        });
      }
    } else {
      unmatchedPeople.push({ ...person, norm });
    }
  }

  // 3. Infer company pattern from discovered personal emails
  const patternInfo = inferCompanyPatterns(Array.from(emailRecords.values()), normalizedDomain);

  // 4. Generate pattern-inferred emails for uncovered real people
  const targetPatternId = patternInfo.primaryPattern || 'first.last';
  const targetPatternLabel =
    PATTERN_DEFINITIONS.find((d) => d.id === targetPatternId)?.label || '{first}.{last}';

  // Deduplicate unmatched people by normalized fullName
  const seenUnmatched = new Set();
  for (const person of unmatchedPeople) {
    const key = person.norm.fullName.toLowerCase();
    if (seenUnmatched.has(key)) continue;
    seenUnmatched.add(key);

    const candidates = generateEmailCandidates(person.norm.fullName, normalizedDomain, targetPatternId);
    if (candidates.length === 0) continue;

    const primary = candidates[0];
    if (emailRecords.has(primary.email)) continue;

    emailRecords.set(primary.email, {
      email: primary.email,
      type: 'personal',
      department: classifyDepartmentFromTitle(person.title),
      discoveryMethod: patternInfo.primaryPattern ? 'pattern_inferred' : 'pattern_guess',
      patternUsed: targetPatternLabel,
      firstName: person.norm.firstName,
      lastName: person.norm.lastName,
      fullName: person.norm.fullName,
      title: person.title || null,
      avatarUrl: person.avatarUrl || null,
      githubUsername: person.githubUsername || null,
      sources: [
        {
          name: person.source || 'Team Discovery',
          url: person.sourceUrl || `https://${normalizedDomain}`,
          snippet: patternInfo.primaryPattern
            ? `Person found publicly; email inferred from company pattern ${targetPatternLabel}@${normalizedDomain}`
            : `Person found publicly; suggested using standard format ${targetPatternLabel}@${normalizedDomain}`,
          freshness: person.freshness || null,
          lastSeenDate: person.lastSeenDate || null,
          staleReason: person.staleReason || null
        }
      ],
      candidateAlternatives: candidates.slice(1, 4).map((c) => c.email)
    });
  }

  return {
    records: Array.from(emailRecords.values()),
    patternInfo
  };
}
