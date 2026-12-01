export const ROLE_PREFIX_DEPARTMENTS = {
  info: 'General',
  contact: 'General',
  hello: 'General',
  hi: 'General',
  hey: 'General',
  office: 'General',
  team: 'General',
  admin: 'General',
  general: 'General',
  inquiries: 'General',
  enquiry: 'General',
  enquiries: 'General',
  feedback: 'General',
  founders: 'Executive',
  founder: 'Executive',
  ceo: 'Executive',
  support: 'Support',
  help: 'Support',
  helpdesk: 'Support',
  care: 'Support',
  customerservice: 'Support',
  service: 'Support',
  success: 'Customer Success',
  onboarding: 'Customer Success',
  sales: 'Sales',
  enterprise: 'Sales',
  demo: 'Sales',
  deals: 'Sales',
  business: 'Sales',
  bd: 'Sales',
  partners: 'Partnerships',
  partner: 'Partnerships',
  partnerships: 'Partnerships',
  marketing: 'Marketing',
  growth: 'Marketing',
  brand: 'Marketing',
  events: 'Marketing',
  community: 'Marketing',
  social: 'Marketing',
  newsletter: 'Marketing',
  logos: 'Marketing',
  press: 'Press & Media',
  media: 'Press & Media',
  pr: 'Press & Media',
  comms: 'Press & Media',
  news: 'Press & Media',
  editorial: 'Press & Media',
  jobs: 'Recruiting & HR',
  careers: 'Recruiting & HR',
  career: 'Recruiting & HR',
  hr: 'Recruiting & HR',
  hiring: 'Recruiting & HR',
  talent: 'Recruiting & HR',
  recruiting: 'Recruiting & HR',
  recruitment: 'Recruiting & HR',
  people: 'Recruiting & HR',
  internships: 'Recruiting & HR',
  security: 'Security',
  sec: 'Security',
  infosec: 'Security',
  bugbounty: 'Security',
  disclosure: 'Security',
  abuse: 'Security',
  cert: 'Security',
  trust: 'Security',
  legal: 'Legal & Privacy',
  privacy: 'Legal & Privacy',
  dpo: 'Legal & Privacy',
  gdpr: 'Legal & Privacy',
  dmca: 'Legal & Privacy',
  compliance: 'Legal & Privacy',
  tpsandcs: 'Legal & Privacy',
  counsel: 'Legal & Privacy',
  copyright: 'Legal & Privacy',
  billing: 'Finance',
  finance: 'Finance',
  accounts: 'Finance',
  accounting: 'Finance',
  invoices: 'Finance',
  ap: 'Finance',
  ar: 'Finance',
  payroll: 'Finance',
  investors: 'Finance',
  ir: 'Finance',
  engineering: 'Engineering',
  eng: 'Engineering',
  dev: 'Engineering',
  devs: 'Engineering',
  developers: 'Engineering',
  api: 'Engineering',
  ops: 'Engineering',
  devops: 'Engineering',
  it: 'Engineering',
  sysadmin: 'Engineering',
  webmaster: 'Engineering',
  postmaster: 'Engineering',
  hostmaster: 'Engineering',
  design: 'Design',
  ux: 'Design',
  product: 'Product',
  noreply: 'Automated',
  'no-reply': 'Automated',
  donotreply: 'Automated',
  'do-not-reply': 'Automated',
  notifications: 'Automated',
  alerts: 'Automated',
  mailer: 'Automated',
  bounce: 'Automated'
};

export const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'temp-mail.org',
  'tempmail.com',
  'yopmail.com',
  'throwawaymail.com',
  'trashmail.com',
  'getnada.com',
  'sharklasers.com',
  'dispostable.com',
  'maildrop.cc',
  'mintemail.com',
  'fakeinbox.com'
]);

const JUNK_LOCAL_PARTS = new Set([
  'example',
  'yourname',
  'your.name',
  'your-name',
  'you',
  'user',
  'username',
  'name',
  'email',
  'e-mail',
  'someone',
  'somebody',
  'nobody',
  'test',
  'testing',
  'sample',
  'demo-user',
  'johndoe',
  'john.doe',
  'janedoe',
  'jane.doe',
  'first.last',
  'firstname.lastname',
  'xxx',
  'placeholder'
]);

const ASSET_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg|ico|css|js|mjs|woff2?|ttf|eot|mp4|webm|pdf|zip)$/i;

/**
 * Normalizes a URL, email domain, or hostname into a clean lowercase domain.
 */
export function normalizeDomain(input) {
  if (!input || typeof input !== 'string') return '';
  let value = input.trim().toLowerCase();
  if (!value) return '';

  if (value.includes('@') && !value.includes('://')) {
    value = value.split('@').pop() || '';
  }

  if (value.includes('://')) {
    try {
      value = new URL(value).hostname;
    } catch {
      value = value.replace(/^https?:\/\//, '').split('/')[0];
    }
  } else {
    value = value.split('/')[0].split('?')[0].split('#')[0];
  }

  value = value.split(':')[0].replace(/^www\./, '').replace(/\.+$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(value)) return '';
  return value;
}

/**
 * Checks if an email's domain belongs to the target company domain (exact or subdomain).
 */
export function isDomainMatch(emailDomain, targetDomain) {
  const a = normalizeDomain(emailDomain);
  const b = normalizeDomain(targetDomain);
  if (!a || !b) return false;
  return a === b || a.endsWith(`.${b}`);
}

/**
 * Decodes Cloudflare `/cdn-cgi/l/email-protection#<hex>` XOR obfuscated email strings.
 */
export function decodeCloudflareEmail(hex) {
  if (!hex || typeof hex !== 'string' || hex.length < 4 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return '';
  }
  try {
    const key = parseInt(hex.slice(0, 2), 16);
    let out = '';
    for (let i = 2; i + 1 < hex.length; i += 2) {
      const charCode = parseInt(hex.slice(i, i + 2), 16) ^ key;
      out += String.fromCharCode(charCode);
    }
    return out.includes('@') ? out.trim() : '';
  } catch {
    return '';
  }
}

/**
 * Decodes common HTML entities used in email obfuscation (`&#64;`, `&commat;`, etc.).
 */
export function decodeHtmlEntities(text) {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&commat;/gi, '@')
    .replace(/&period;/gi, '.')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

/**
 * Validates basic email syntax and rejects common false-positive filenames/placeholders.
 */
export function isValidCleanEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const trimmed = email.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 254) return false;
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,18}$/.test(trimmed)) return false;

  const [local, domain] = trimmed.split('@');
  if (!local || !domain || local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return false;
  }
  if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i.test(local)) return false;
  if (/^[0-9a-f]{24,}$/i.test(local)) return false;
  if (/^errors?\./i.test(domain)) return false;
  if (ASSET_EXTENSIONS.test(trimmed)) return false;
  if (domain.includes('users.noreply.github.com') || domain === 'example.com' || domain === 'example.org') {
    return false;
  }
  if (JUNK_LOCAL_PARTS.has(local)) return false;
  return true;
}

/**
 * Extracts clean and obfuscated email addresses from HTML or plain text.
 * When `targetDomain` is given, only returns emails matching that domain (or its subdomains)
 * and also recovers anchored obfuscated patterns like `alice [at] company [dot] com`.
 */
export function extractEmailsFromText(rawText, targetDomain = null) {
  if (!rawText || typeof rawText !== 'string') return [];

  const found = new Set();
  const normalizedTarget = targetDomain ? normalizeDomain(targetDomain) : '';

  // 1. Decode Cloudflare email protection tokens in HTML
  const cfMatches = rawText.matchAll(/(?:data-cfemail="|\/cdn-cgi\/l\/email-protection#)([0-9a-fA-F]{4,})/g);
  for (const m of cfMatches) {
    const decoded = decodeCloudflareEmail(m[1]).toLowerCase();
    if (isValidCleanEmail(decoded)) {
      if (!normalizedTarget || isDomainMatch(decoded.split('@')[1], normalizedTarget)) {
        found.add(decoded);
      }
    }
  }

  // 2. Decode JSON unicode escapes (\u003e, u003e, \u003c, \u0026), HTML entities, and mailto links
  const decodedText = decodeHtmlEntities(
    rawText
      .replace(/\\?u003c/gi, '<')
      .replace(/\\?u003e/gi, '>')
      .replace(/\\?u0026/gi, '&')
  )
    .replace(/mailto:/gi, ' ')
    .replace(/\?subject=[^"'\s<>]*/gi, ' ');

  // 3. Standard email regex
  const standardMatches = decodedText.matchAll(/\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,18})\b/g);
  for (const m of standardMatches) {
    const candidate = m[1].toLowerCase().replace(/^[._-]+/, '').replace(/^u003[ce]/, '');
    if (!isValidCleanEmail(candidate)) continue;
    const emailDomain = candidate.split('@')[1];
    if (!normalizedTarget || isDomainMatch(emailDomain, normalizedTarget)) {
      found.add(candidate);
    }
  }

  // 4. Obfuscated email matching (when targetDomain is known so we avoid false positives)
  if (normalizedTarget) {
    const escapedDomain = normalizedTarget
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\\\./g, '(?:\\.|\\s*\\[dot\\]\\s*|\\s*\\(dot\\)\\s*|\\s+dot\\s+)');
    const obfRegex = new RegExp(
      `\\b([a-zA-Z0-9._%+-]{1,40})\\s*(?:\\[at\\]|\\(at\\)|\\sat\\s|@)\\s*${escapedDomain}\\b`,
      'gi'
    );
    for (const m of decodedText.matchAll(obfRegex)) {
      const candidate = `${m[1].toLowerCase()}@${normalizedTarget}`;
      if (isValidCleanEmail(candidate)) {
        found.add(candidate);
      }
    }
  }

  return Array.from(found);
}

/**
 * Classifies an email address as 'generic' (role-based) or 'personal', with guessed department.
 */
export function classifyEmailType(emailOrLocal) {
  const local = (emailOrLocal.includes('@') ? emailOrLocal.split('@')[0] : emailOrLocal)
    .toLowerCase()
    .replace(/\+.*/, '');

  if (ROLE_PREFIX_DEPARTMENTS[local]) {
    return { type: 'generic', department: ROLE_PREFIX_DEPARTMENTS[local] };
  }

  // Check prefixes like support-us@, sales.eu@, careers-emea@
  const baseToken = local.split(/[._-]/)[0];
  if (ROLE_PREFIX_DEPARTMENTS[baseToken] && local.length <= 24) {
    return { type: 'generic', department: ROLE_PREFIX_DEPARTMENTS[baseToken] };
  }

  if (/^(noreply|no-reply|donotreply|mailer-daemon|bounce)/.test(local)) {
    return { type: 'generic', department: 'Automated' };
  }

  return { type: 'personal', department: null };
}

/**
 * Classifies a person's job title into a standard company department.
 */
export function classifyDepartmentFromTitle(title) {
  if (!title || typeof title !== 'string') return null;
  const t = title.toLowerCase();

  if (/\b(ceo|cto|cfo|coo|cmo|cro|cpo|ciso|chief|founder|co-founder|cofounder|president|vp|vice president|chairman|chairperson|managing director)\b/.test(t)) {
    return 'Executive';
  }
  if (/\b(sales|account executive|sdr|bdr|business development|revenue|partnerships|commercial|solutions consultant)\b/.test(t)) {
    return 'Sales';
  }
  if (/\b(marketing|growth|content|seo|brand|communications|pr|press|events|community|devrel|developer relations|demand)\b/.test(t)) {
    return 'Marketing';
  }
  if (/\b(product manager|product lead|head of product|product owner|pm)\b/.test(t)) {
    return 'Product';
  }
  if (/\b(design|designer|ux|ui|creative|illustrator|researcher)\b/.test(t)) {
    return 'Design';
  }
  if (/\b(recruiter|recruiting|recruitment|recruit|talent|people|hr|human resources)\b/.test(t)) {
    return 'Recruiting & HR';
  }
  if (/\b(support|customer success|onboarding|helpdesk|solutions engineer)\b/.test(t)) {
    return 'Support & Success';
  }
  if (/\b(finance|accounting|controller|legal|counsel|compliance|privacy|operations|ops|chief of staff)\b/.test(t)) {
    return 'Operations & Finance';
  }
  if (/\b(engineer|developer|software|architect|devops|sre|security|data|machine learning|infrastructure|backend|frontend|full stack|qa|tech lead)\b/.test(t)) {
    return 'Engineering';
  }
  return null;
}

/**
 * Strips honorifics, suffixes, and accents and splits a full name into ASCII-safe tokens.
 */
export function normalizePersonName(rawName) {
  if (!rawName || typeof rawName !== 'string') return null;

  let cleaned = decodeHtmlEntities(rawName)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+@\s*.*$/, '')
    .replace(/@[a-zA-Z0-9.-]+$/, '')
    .replace(/,.*$/, '')
    .trim();

  const prefixes = /^(dr|mr|mrs|ms|miss|prof|sir|rev)\.?\s+/i;
  const suffixes = /\s+(jr|sr|ii|iii|iv|phd|md|mba|esq)\.?$/i;

  cleaned = cleaned.replace(prefixes, '').replace(suffixes, '').trim();
  const displayName = cleaned.replace(/\s+/g, ' ');

  const ascii = displayName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z\s'-]/g, ' ')
    .trim();

  const parts = ascii
    .split(/\s+/)
    .map((p) => p.replace(/^['-]+|['-]+$/g, ''))
    .filter((p) => p.length >= 1);

  if (parts.length < 2) return null;
  if (parts.length > 4) return null;

  const first = parts[0].toLowerCase().replace(/[^a-z]/g, '');
  const last = parts[parts.length - 1].toLowerCase().replace(/[^a-z]/g, '');

  if (first.length < 1 || last.length < 2) return null;

  return {
    fullName: displayName,
    firstName: parts[0],
    lastName: parts[parts.length - 1],
    first,
    last,
    f: first[0],
    l: last[0]
  };
}

/**
 * Attempts to infer a human name from a personal email local-part like `alice.smith` or `bob_jones`.
 */
export function inferNameFromEmail(email) {
  if (!email || !email.includes('@')) return null;
  const local = email.split('@')[0].toLowerCase().replace(/\+.*/, '');
  const { type } = classifyEmailType(local);
  if (type === 'generic') return null;

  const sepMatch = local.match(/^([a-z]{2,20})[._-]([a-z]{2,24})$/);
  if (sepMatch) {
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    return {
      firstName: cap(sepMatch[1]),
      lastName: cap(sepMatch[2]),
      fullName: `${cap(sepMatch[1])} ${cap(sepMatch[2])}`
    };
  }
  return null;
}
