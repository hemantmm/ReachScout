import * as cheerio from 'cheerio';
import { normalizeDomain } from './emailUtils.js';
import { US_COMPANIES, STAGE_MAP } from './usCompaniesData.js';
import { resolveCompany } from './companyResolver.js';

export const COLD_EMAIL_TEMPLATES = [
  {
    id: 'small-idea',
    name: 'A Small Idea to Improve [Company]',
    category: 'Sample 3 · Founder Idea',
    bestFor: '4-part high-reply pitch: Appreciate product -> Spot specific gap & solution -> Your skills/project -> 15-min call',
    tags: ['idea', 'improve', 'founder', 'product', 'call', 'general']
  },
  {
    id: 'product-click',
    name: 'Product Resonance + Experience Pitch',
    category: 'Sample 2 · Product Fit',
    bestFor: 'Why their exact product clicked with you + relevant hands-on experience story',
    tags: ['product', 'story', 'experience', 'ai', 'design', 'engineering']
  },
  {
    id: 'builder-intro',
    name: 'Direct Role, Stack & Projects Pitch',
    category: 'Sample 1 · Builder Intro',
    bestFor: 'Crisp developer/builder intro with tech stack, shipped projects, Portfolio, and GitHub links',
    tags: ['fullstack', 'developer', 'stack', 'projects', 'portfolio', 'github', 'cv']
  },
  {
    id: 'about-improve',
    name: 'About Myself → How I Can Improve',
    category: 'Direct Value',
    bestFor: 'Short intro & proof first, followed by two concrete improvements for the company',
    tags: ['about', 'help', 'improve', 'short', 'bullets']
  },
  {
    id: 'followup-bump',
    name: '4-Day Follow-Up',
    category: 'Follow-Up',
    bestFor: 'Short 3-line bump 3–4 days after your first founder email',
    tags: ['followup', 'bump', 'reply']
  }
];

const PRODUCT_IDEA_RULES = [
  {
    pattern: /\b(code editor|coding agent|code review|pull request|ide\b|ci\/cd|runners|sandbox|dev environment|refactor|repository)\b/i,
    problem:
      'engineers switching between local context, PR reviews, and long-running tasks can hit slow feedback loops or setup friction',
    solution:
      'speed up the local-to-PR workflow with snappier diff context, clearer error recovery, and zero-config starter templates',
    secondary: 'tightening docs-to-first-run DX so new developers see value in under 3 minutes',
    valueHook: 'bridges developer speed with clean, low-friction workflows'
  },
  {
    pattern: /\b(issue tracking|project planning|workspace|notes|docs|tasks|calendar|scheduling|knowledge|wiki)\b/i,
    problem:
      'new teams adopting the workspace often spend extra time configuring views, permissions, or tool sync before hitting their first win',
    solution:
      'streamline day-one onboarding with smart starter templates, faster keyboard triage, and tighter cross-tool sync',
    secondary: 'polishing multiplayer edge cases and reducing clicks in daily workflows',
    valueHook: 'keeps fast-moving teams organized without bloated setup'
  },
  {
    pattern: /\b(payment|billing|card|treasury|accounting|erp|checkout|ach|spend|fintech|banking|invoic|payroll|equity|cap table)\b/i,
    problem:
      'teams integrating financial workflows often run into onboarding drop-off, webhook edge cases, or manual reconciliation checks',
    solution:
      'simplify sandbox-to-live onboarding, surface clearer webhook diagnostics, and automate edge-case reconciliation',
    secondary: 'reducing KYC/KYB friction so new businesses activate faster',
    valueHook: 'turns complex financial infrastructure into a clean, trustworthy product'
  },
  {
    pattern: /\b(voice|speech|audio|phone|tts|music|dubbing|dictation)\b/i,
    problem:
      'live voice interactions can feel unnatural when turn-taking latency spikes or noisy audio triggers false interruptions',
    solution:
      'cut end-to-end turn latency, tighten interruption handling, and add clearer real-time quality metrics',
    secondary: 'building interactive developer playgrounds to test edge-case voices faster',
    valueHook: 'makes real-time voice AI feel responsive and natural'
  },
  {
    pattern: /\b(video|image|design|canvas|3d|animation|avatar|creative|presentation)\b/i,
    problem:
      'creators moving from an initial prompt or draft to final production assets often hit export steps or consistency tweaks',
    solution:
      'improve real-time canvas speed, add reusable brand/style presets, and smooth the share-to-team export loop',
    secondary: 'removing friction in the first-session creation flow for new users',
    valueHook: 'makes creative tooling feel fast and effortless'
  },
  {
    pattern: /\b(search|rag|vector|embedding|browser|scraping|crawl|retrieval|rerank)\b/i,
    problem:
      'teams wiring search or web agents into production often struggle with noisy retrieval, brittle selectors, or hard-to-debug ranking drops',
    solution:
      'expose clearer retrieval traces, smart retry fallbacks, and a 3-minute playground-to-SDK quickstart',
    secondary: 'adding built-in eval benchmarks so teams trust production accuracy',
    valueHook: 'gives AI builders reliable, production-ready retrieval'
  },
  {
    pattern: /\b(observability|monitoring|analytics|telemetry|logs|tracing|feature flag|experimentation|eval|guardrail)\b/i,
    problem:
      'high-volume telemetry and noisy alerts make it slower for engineers to isolate root causes during live incidents',
    solution:
      'surface concise anomaly summaries, cleaner starter dashboards, and faster zero-config SDK instrumentation',
    secondary: 'trimming alert noise with actionable, context-rich traces',
    valueHook: 'turns noisy production telemetry into fast answers'
  },
  {
    pattern: /\b(postgres|sql|database|lakehouse|streaming|etl|elt|kafka|duckdb|mysql|nosql|storage)\b/i,
    problem:
      'developers migrating schemas or data pipelines often hit connector lag, cold-start surprises, or opaque query costs',
    solution:
      'simplify zero-downtime migration flows, add live query-cost previews, and speed up local branching',
    secondary: 'building plug-and-play starter connectors for common stacks',
    valueHook: 'makes heavy data infrastructure feel developer-friendly'
  },
  {
    pattern: /\b(security|soc 2|compliance|auth|sso|identity|vulnerability|zero trust|firewall|fraud|passkey)\b/i,
    problem:
      'engineering teams delay rollout when integration takes manual config or surfaces noisy low-priority alerts',
    solution:
      'cut day-1 integration setup to minutes and prioritize clear, auto-remediable findings for developers',
    secondary: 'improving audit readiness and developer-facing trust reports',
    valueHook: 'combines strong security controls with zero-friction developer UX'
  },
  {
    pattern: /\b(clinical|patient|biotech|protein|drug|ehr|healthcare|medical|oncology|therapeutics|health)\b/i,
    problem:
      'clinicians and researchers lose time to fragmented data entry and extra clicks across disconnected workflows',
    solution:
      'streamline structured intake, surface confidence-backed summaries, and remove repetitive manual steps',
    secondary: 'keeping auditability and compliance airtight without slowing users down',
    valueHook: 'saves high-stakes healthcare teams real time every day'
  },
  {
    pattern: /\b(marketplace|e-commerce|shopify|consumer|shopping|delivery|ticketing|retail|restaurant)\b/i,
    problem:
      'first-time visitors often drop off before reaching the core value due to extra steps in discovery or checkout',
    solution:
      'trim first-session onboarding friction, speed up mobile flows, and sharpen personalized retention loops',
    secondary: 'improving conversion clarity on high-intent landing and checkout screens',
    valueHook: 'delivers a fast, memorable experience for everyday users'
  },
  {
    pattern: /\b(robot|drone|satellite|rocket|defense|battery|fusion|solar|grid|energy|autonomous|trucking|space)\b/i,
    problem:
      'operators and engineers spend extra cycles stitching together fragmented telemetry and manual status updates',
    solution:
      'unify real-time telemetry alerts, replay diagnostics, and automated status views for engineers and operators',
    secondary: 'speeding up simulation-to-field feedback loops',
    valueHook: 'pairs hard engineering with clear, reliable software tooling'
  }
];

const INDUSTRY_FALLBACK_RULES = {
  'AI & Machine Learning': {
    problem: 'teams shipping AI features often run into silent quality regressions or latency spikes in production',
    solution: 'add lightweight eval checks, tighten streaming latency, and polish the human-in-the-loop UX',
    secondary: 'improving prompt/model reliability on edge-case inputs',
    valueHook: 'turns complex AI capabilities into a dependable product'
  },
  'Developer Tools': {
    problem: 'new developers evaluating the tool can hit friction between reading docs and running their first working integration',
    solution: 'shorten time-to-first-hello-world with runnable templates and clearer API error diagnostics',
    secondary: 'polishing onboarding DX to convert solo devs into team accounts',
    valueHook: 'respects developer time with clean APIs and fast UX'
  },
  'Enterprise SaaS': {
    problem: 'new teams onboarding onto the platform often need manual setup before seeing real workflow value',
    solution: 'add guided starter templates and sharper self-serve workflows so buyers see value in session one',
    secondary: 'reducing repetitive setup clicks across core team dashboards',
    valueHook: 'makes complex team workflows feel clean and intuitive'
  }
};

function capitalizeFirst(str = '') {
  const s = String(str || '').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function lowercaseStartIfAppropriate(str = '') {
  const s = String(str || '').trim();
  if (!s) return '';
  // Keep acronyms like AI, API, LLM, SQL, US, B2B, SaaS, KYC, EHR, EV uppercase
  if (/^[A-Z]{2,}/.test(s) || /^[A-Z][a-z]*[A-Z]/.test(s)) return s;
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/**
 * Extracts a clean, grammatical phrase describing what the company actually builds.
 */
export function extractProductMission(company, liveIntel = null) {
  let raw = String(company?.description || liveIntel?.metaDescription || '').trim();
  if (!raw && liveIntel?.h1) {
    raw = liveIntel.h1;
  }
  if (!raw) {
    return `your ${company?.industry || 'technology'} platform`;
  }

  // Strip trailing location boilerplate so the sentence stays focused on the product
  raw = raw
    .replace(/\.$/, '')
    .replace(/\s+(headquartered|based)\s+in\s+[^,]+(,\s*[A-Z]{2,})?$/i, '')
    .replace(/\s+in\s+(San Francisco|New York|NYC|Austin|Boston|Seattle|Chicago|Los Angeles|California|Texas|Massachusetts|Utah|Colorado|Maryland|Florida|Georgia|North Carolina|Virginia|Pennsylvania|Ohio|Minnesota|Arizona|Michigan|Indiana|Wisconsin|Oregon|Rhode Island|Tennessee|Idaho|Kansas|Nebraska|Arkansas)\.?$/i, '')
    .trim();

  // Strip awkward prefixes like "Creators of ..." or "Developer of ..."
  raw = raw.replace(/^(Creators?|Developer|Developers|Provider|Maker|Builders?)\s+of\s+/i, '');

  return lowercaseStartIfAppropriate(raw);
}

function matchProductInsights(company, liveIntel = null) {
  const corpus = [
    company?.name,
    company?.description,
    company?.stageDetail,
    company?.industry,
    liveIntel?.h1,
    liveIntel?.metaDescription
  ]
    .filter(Boolean)
    .join(' ');

  for (const rule of PRODUCT_IDEA_RULES) {
    if (rule.pattern.test(corpus)) {
      return rule;
    }
  }

  return (
    INDUSTRY_FALLBACK_RULES[company?.industry] ||
    INDUSTRY_FALLBACK_RULES['Enterprise SaaS']
  );
}

function normalizeProfile(profile = {}) {
  const hasRealName = Boolean(String(profile.name || '').trim());
  return {
    hasRealName,
    name: String(profile.name || '').trim() || '[Your Name]',
    currentRole: String(profile.currentRole || '').trim() || 'Full-Stack Developer',
    targetRole: String(profile.targetRole || '').trim() || 'Full-Stack / Product Engineer',
    experience:
      String(profile.experience || '').trim() ||
      'focused on building and shipping real production-style projects',
    skills:
      String(profile.skills || '').trim() ||
      'React, Next.js, TypeScript, Node.js, PostgreSQL, and AI workflows',
    proof:
      String(profile.proof || '').trim() ||
      '[your key projects or shipped experience]',
    portfolioUrl: String(profile.portfolioUrl || '').trim() || '[portfolio link]',
    githubUrl: String(profile.githubUrl || '').trim() || '[github link]',
    location: String(profile.location || '').trim()
  };
}

function getFounderSalutation(company, liveIntel) {
  const exec = liveIntel?.executives?.[0];
  if (exec?.name) {
    const firstName = exec.name.split(/\s+/)[0];
    return {
      firstName,
      greeting: `Hi ${firstName},`,
      recipientName: exec.name,
      recipientTitle: exec.title || 'Founder / Executive',
      recipientEmail: exec.email || ''
    };
  }
  return {
    firstName: `${company.name} team`,
    greeting: `Hi ${company.name} team,`,
    recipientName: `${company.name} Founder / Team`,
    recipientTitle: 'Founder / Leadership',
    recipientEmail: ''
  };
}

/**
 * Generates short, crisp, company-specific cold email templates based on the 3 proven founder-reply formats:
 * 1) Small Idea to Improve [Company] (4-part structure)
 * 2) Product Resonance + Relevant Experience Story
 * 3) Direct Role, Stack & Shipped Projects Pitch
 * 4) About Myself -> How I Can Improve [Company]
 * 5) 4-Day Follow-Up
 */
export function generateCompanyColdEmails({ company, profile = {}, liveIntel = null } = {}) {
  if (!company?.name) {
    throw new Error('Company details are required to generate cold email templates.');
  }

  const p = normalizeProfile(profile);
  const domain = company.domain || `${company.name.toLowerCase().replace(/[^a-z0-9]/g, '')}.com`;
  const salutation = getFounderSalutation(company, liveIntel);
  const mission = extractProductMission(company, liveIntel);
  const rule = matchProductInsights(company, liveIntel);

  const experienceLine = p.experience.includes('year') || p.experience.includes('intern')
    ? p.experience
    : `${p.experience}`;

  const hiringNote = liveIntel?.hiringDetected
    ? ` (noticed you're hiring on ${domain})`
    : '';

  const templates = {
    // Sample 3: 4-Block "A small idea to improve [Company]"
    'small-idea': {
      templateId: 'small-idea',
      templateName: 'A Small Idea to Improve [Company]',
      subject: `A small idea to improve ${company.name}`,
      aboutSection: `I have experience with ${p.skills} and worked on ${p.proof}.`,
      helpSection: `Noticed ${rule.problem} — opportunity to ${rule.solution}.`,
      body: [
        salutation.greeting,
        `I've been following ${company.name} and really like what you're building with ${mission}.`,
        '',
        `While exploring ${domain}, I noticed ${rule.problem}. There's a clear opportunity to ${rule.solution}.`,
        '',
        `I have experience with ${p.skills} and built ${p.proof}, so I'd love to help with this.`,
        '',
        `Open to a quick 15 minute call to discuss?`,
        '',
        `Thanks,`,
        p.name
      ].join('\n')
    },

    // Sample 2: Product resonance + relevant experience story
    'product-click': {
      templateId: 'product-click',
      templateName: 'Product Resonance + Experience Pitch',
      subject: `What you're building at ${company.name} really clicked`,
      aboutSection: `${p.currentRole} (${experienceLine}) — built ${p.proof} using ${p.skills}.`,
      helpSection: `Excited to help build ${mission} (${rule.valueHook}).`,
      body: [
        `Hey ${company.name} team,`,
        '',
        `The idea of ${mission} really clicked with me—I love how ${company.name} ${rule.valueHook}. That's the kind of product I'd love to help build.`,
        '',
        `Talking a bit about my experience, I'm a ${p.currentRole} (${experienceLine}) working with ${p.skills} and built ${p.proof}. It showed me how much thoughtful design and solid engineering matter—something ${company.name} does really well.`,
        '',
        `Would love to chat and see how I could contribute.`,
        '',
        `Thanks,`,
        p.name
      ].join('\n')
    },

    // Sample 1: Direct role, stack, built projects, portfolio & GitHub
    'builder-intro': {
      templateId: 'builder-intro',
      templateName: 'Direct Role, Stack & Projects Pitch',
      subject: `${p.targetRole} — ${company.name}`,
      aboutSection: `${p.currentRole} (${experienceLine}). Stack: ${p.skills}. Projects: ${p.proof}.`,
      helpSection: `Looking to contribute to ${company.name}'s work on ${mission}${hiringNote}.`,
      body: [
        salutation.greeting,
        '',
        `Reaching out directly for a ${p.targetRole} role at ${company.name}${hiringNote}.`,
        '',
        `I'm a ${p.currentRole} (${experienceLine}), focused on building and shipping real products rather than just learning theory.`,
        '',
        `My stack includes ${p.skills}.`,
        '',
        `I've built projects such as ${p.proof}—which aligns closely with what ${company.name} is building with ${mission}.`,
        '',
        `Portfolio: ${p.portfolioUrl}`,
        `GitHub: ${p.githubUrl}`,
        '',
        `I'd love to connect and explore if there's an opportunity to contribute to your team.`
      ].join('\n')
    },

    // Hybrid: First About Myself -> Then How I Can Help & What I Can Improve
    'about-improve': {
      templateId: 'about-improve',
      templateName: 'About Myself → How I Can Improve',
      subject: `Quick idea for ${company.name} (${domain})`,
      aboutSection: `I'm ${p.name}, a ${p.currentRole} (${p.skills}) — recently ${p.proof}.`,
      helpSection: `Two ways to help ${company.name}: ${rule.solution}; ${rule.secondary}.`,
      body: [
        salutation.greeting,
        '',
        `I'm ${p.name}, a ${p.currentRole} (${experienceLine}; ${p.skills}). Recently: ${p.proof}.`,
        '',
        `Been following ${company.name} (${domain}) on ${mission}. Two things I can help improve right away:`,
        `• ${capitalizeFirst(rule.solution)}`,
        `• ${capitalizeFirst(rule.secondary)}`,
        '',
        `Open to a quick 10-min chat this week?`,
        '',
        `Best,`,
        `${p.name} · ${p.portfolioUrl}`
      ].join('\n')
    },

    // Short 4-day follow-up
    'followup-bump': {
      templateId: 'followup-bump',
      templateName: '4-Day Follow-Up',
      subject: `Re: A small idea to improve ${company.name}`,
      aboutSection: `Follow-up from ${p.name} (${p.currentRole}).`,
      helpSection: `Quick bump on ${rule.solution} for ${company.name}.`,
      body: [
        salutation.greeting,
        '',
        `Bumping this once in case it got buried — I'm ${p.name} (${p.currentRole}; ${p.proof}).`,
        '',
        `Still excited about ${company.name}'s work on ${mission} and happy to share a quick 2-min walkthrough on how to ${rule.solution}.`,
        '',
        `Worth a brief chat this week?`,
        '',
        `Thanks,`,
        p.name
      ].join('\n')
    }
  };

  return {
    company: {
      ...company,
      domain
    },
    recipient: salutation,
    insights: {
      mission,
      problem: rule.problem,
      solution: rule.solution,
      improvements: [capitalizeFirst(rule.solution), capitalizeFirst(rule.secondary)],
      liveIntelUsed: Boolean(liveIntel?.h1 || liveIntel?.metaDescription || liveIntel?.executives?.length)
    },
    templates
  };
}

/**
 * Gathers lightweight live website, hiring, and previously discovered founder/exec signals
 * for a company so cold emails reflect real, up-to-date observations.
 */
export async function inspectCompanyForColdEmail(companyOrQuery, { httpClient, storage } = {}) {
  const rawQuery =
    typeof companyOrQuery === 'string'
      ? companyOrQuery.trim()
      : companyOrQuery?.domain || companyOrQuery?.name || '';
  if (!rawQuery) {
    throw new Error('Provide a company name or domain.');
  }

  let company =
    typeof companyOrQuery === 'object' && companyOrQuery?.name
      ? { ...companyOrQuery }
      : null;

  const cleanDomainInput = normalizeDomain(rawQuery);
  if (!company) {
    const lowerQ = rawQuery.toLowerCase();
    const exactMatch = US_COMPANIES.find(
      (c) => c.domain === cleanDomainInput || c.name.toLowerCase() === lowerQ
    );
    const partialMatch =
      exactMatch ||
      US_COMPANIES.find(
        (c) =>
          c.name.toLowerCase().includes(lowerQ) ||
          c.domain.toLowerCase().includes(lowerQ)
      );
    if (partialMatch) {
      company = { ...partialMatch };
    }
  }

  if (!company && httpClient) {
    const resolved = await resolveCompany(rawQuery, { httpClient }).catch(() => null);
    if (resolved?.primary) {
      company = {
        id: resolved.primary.domain.replace(/[^a-z0-9]+/g, '-'),
        name: resolved.primary.name,
        domain: resolved.primary.domain,
        website: resolved.primary.website,
        stage: 'seed',
        stageLabel: STAGE_MAP.seed.label,
        stageOrder: STAGE_MAP.seed.order,
        stageDetail: 'Live Resolved',
        industry: 'Enterprise SaaS',
        city: 'United States',
        state: 'US',
        region: 'National',
        country: 'United States',
        description: resolved.primary.description || '',
        executives: resolved.primary.executives || []
      };
    }
  }

  if (!company) {
    const fallbackDomain = cleanDomainInput || `${rawQuery.toLowerCase().replace(/[^a-z0-9]/g, '')}.com`;
    company = {
      id: fallbackDomain.replace(/[^a-z0-9]+/g, '-'),
      name: rawQuery.includes('.') ? fallbackDomain.split('.')[0] : rawQuery,
      domain: fallbackDomain,
      website: `https://${fallbackDomain}`,
      stage: 'seed',
      stageLabel: 'Startup / Custom',
      stageOrder: 3,
      stageDetail: 'Custom Company',
      industry: 'Enterprise SaaS',
      city: 'United States',
      state: 'US',
      region: 'National',
      country: 'United States',
      description: ''
    };
  }

  const domain = company.domain || normalizeDomain(company.website || '');
  const liveIntel = {
    title: '',
    metaDescription: '',
    h1: '',
    hiringDetected: false,
    careersUrl: '',
    executives: [...(company.executives || [])]
  };

  // Check local discovery history first for already-discovered Founder/CEO/CTO emails
  if (storage?.getHistory && domain) {
    const history = await storage.getHistory().catch(() => []);
    const histMatch = history.find((h) => h.company?.domain === domain);
    if (histMatch) {
      if (!company.description && histMatch.company?.description) {
        company.description = histMatch.company.description;
      }
      const founderLeads = (histMatch.leads || []).filter((l) =>
        /\b(founder|co-founder|ceo|cto|chief|vp|head|director)\b/i.test(l.title || '')
      );
      const bestLeads =
        founderLeads.length > 0
          ? founderLeads
          : (histMatch.leads || []).filter((l) => l.type === 'personal');
      for (const lead of bestLeads.slice(0, 3)) {
        if (lead.fullName && !liveIntel.executives.some((e) => e.name === lead.fullName)) {
          liveIntel.executives.push({
            name: lead.fullName,
            title: lead.title || 'Team Lead',
            email: lead.email
          });
        }
      }
    }
  }

  // Fetch live homepage metadata & hiring signals if httpClient is available
  if (httpClient?.fetchText && domain) {
    const homeRes = await httpClient.fetchText(`https://${domain}/`, { timeout: 4500 }).catch(() => null);
    if (homeRes?.ok && homeRes.text) {
      const $ = cheerio.load(homeRes.text);
      liveIntel.title = ($('title').first().text() || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      liveIntel.metaDescription = (
        $('meta[name="description"]').attr('content') ||
        $('meta[property="og:description"]').attr('content') ||
        ''
      )
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 220);
      liveIntel.h1 = ($('h1').first().text() || '').replace(/\s+/g, ' ').trim().slice(0, 120);

      $('a[href]').each((_idx, el) => {
        const href = String($(el).attr('href') || '');
        const text = $(el).text().toLowerCase();
        if (/careers|jobs|join-us|hiring/i.test(href) || /\b(careers|we're hiring|join our team)\b/.test(text)) {
          liveIntel.hiringDetected = true;
          if (!liveIntel.careersUrl) {
            try {
              liveIntel.careersUrl = new URL(href, `https://${domain}`).toString();
            } catch {
              liveIntel.careersUrl = `https://${domain}/careers`;
            }
          }
        }
      });

      if (!company.description && liveIntel.metaDescription) {
        company.description = liveIntel.metaDescription;
      }
    }
  }

  return { company, liveIntel };
}

/**
 * Searches globally across all template angles and all US companies,
 * prioritizing exact/prefix company name matches first.
 */
export function searchColdEmailsGlobal({
  q = '',
  stage = 'all',
  industry = 'all',
  templateId = 'small-idea',
  profile = {},
  page = 1,
  limit = 30
} = {}) {
  const qLower = String(q || '').trim().toLowerCase();
  const activeTemplate =
    COLD_EMAIL_TEMPLATES.find((t) => t.id === templateId) || COLD_EMAIL_TEMPLATES[0];

  const matchingTemplates = qLower
    ? COLD_EMAIL_TEMPLATES.filter(
        (t) =>
          t.name.toLowerCase().includes(qLower) ||
          t.category.toLowerCase().includes(qLower) ||
          t.bestFor.toLowerCase().includes(qLower) ||
          t.tags.some((tag) => tag.includes(qLower))
      )
    : COLD_EMAIL_TEMPLATES;

  const filteredCompanies = US_COMPANIES.filter((c) => {
    if (stage !== 'all' && c.stage !== stage) return false;
    if (industry !== 'all' && c.industry !== industry) return false;
    if (!qLower) return true;
    return (
      c.name.toLowerCase().includes(qLower) ||
      c.domain.toLowerCase().includes(qLower) ||
      c.industry.toLowerCase().includes(qLower) ||
      c.city.toLowerCase().includes(qLower) ||
      c.state.toLowerCase() === qLower ||
      (c.stateName && c.stateName.toLowerCase().includes(qLower)) ||
      (c.stageLabel && c.stageLabel.toLowerCase().includes(qLower)) ||
      (c.description && c.description.toLowerCase().includes(qLower))
    );
  });

  // Rank exact and prefix name matches at the top when searching by company name
  if (qLower) {
    filteredCompanies.sort((a, b) => {
      const aName = a.name.toLowerCase();
      const bName = b.name.toLowerCase();
      const aScore = aName === qLower ? 3 : aName.startsWith(qLower) ? 2 : a.domain.startsWith(qLower) ? 1 : 0;
      const bScore = bName === qLower ? 3 : bName.startsWith(qLower) ? 2 : b.domain.startsWith(qLower) ? 1 : 0;
      return bScore - aScore || a.name.localeCompare(b.name);
    });
  }

  const exportAll = limit === 'all' || limit === 0;
  const numericLimit = exportAll
    ? filteredCompanies.length || 1
    : Math.max(1, Math.min(100, Number(limit) || 30));
  const total = filteredCompanies.length;
  const totalPages = Math.max(1, Math.ceil(total / numericLimit));
  const safePage = Math.max(1, Math.min(totalPages, Number(page) || 1));
  const start = (safePage - 1) * numericLimit;
  const pageCompanies = exportAll
    ? filteredCompanies
    : filteredCompanies.slice(start, start + numericLimit);

  const items = pageCompanies.map((company) => {
    const generated = generateCompanyColdEmails({ company, profile });
    const chosen = generated.templates[activeTemplate.id] || generated.templates['small-idea'];
    return {
      company: generated.company,
      template: chosen,
      allTemplates: generated.templates,
      insights: generated.insights,
      recipient: generated.recipient
    };
  });

  return {
    items,
    total,
    page: safePage,
    limit: numericLimit,
    totalPages,
    activeTemplate,
    matchingTemplates,
    allTemplates: COLD_EMAIL_TEMPLATES
  };
}
