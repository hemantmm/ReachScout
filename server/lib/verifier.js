import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { classifyEmailType, DISPOSABLE_DOMAINS, isValidCleanEmail, normalizeDomain } from './emailUtils.js';
import { mapConcurrent } from './httpClient.js';

function detectMailProvider(mxRecords) {
  if (!mxRecords || mxRecords.length === 0) return 'No MX Found';
  const hosts = mxRecords.map((r) => (r.exchange || '').toLowerCase()).join(' ');

  if (hosts.includes('google.com') || hosts.includes('googlemail.com') || hosts.includes('aspmx.l.google')) {
    return 'Google Workspace';
  }
  if (hosts.includes('outlook.com') || hosts.includes('protection.outlook.com') || hosts.includes('mail.eo.outlook')) {
    return 'Microsoft 365';
  }
  if (hosts.includes('protonmail.ch') || hosts.includes('proton.ch')) return 'Proton Mail';
  if (hosts.includes('messagingengine.com')) return 'Fastmail';
  if (hosts.includes('zoho.com') || hosts.includes('zoho.eu')) return 'Zoho Mail';
  if (hosts.includes('mimecast.com')) return 'Mimecast';
  if (hosts.includes('pphosted.com')) return 'Proofpoint';
  if (hosts.includes('mx.cloudflare.net')) return 'Cloudflare Email Routing';
  if (hosts.includes('amazonses.com')) return 'Amazon SES';
  if (hosts.includes('yahoodns.net')) return 'Yahoo Mail';
  if (hosts.includes('secureserver.net')) return 'GoDaddy Email';
  if (hosts.includes('privateemail.com')) return 'Namecheap Private Email';
  if (hosts.includes('improvmx.com')) return 'ImprovMX';
  if (hosts.includes('mailgun.org')) return 'Mailgun';
  return 'Custom / Self-Hosted MX';
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('DNS timeout')), ms))
  ]);
}

/**
 * Inspects DNS MX, SPF, and DMARC records to verify a domain's mail infrastructure.
 */
export async function inspectDomainMailInfra(domain, dnsApi = dns) {
  const normalized = normalizeDomain(domain);
  const info = {
    domain: normalized,
    acceptsMail: false,
    provider: 'Unknown',
    mxRecords: [],
    hasSpf: false,
    spfRecord: null,
    hasDmarc: false,
    dmarcRecord: null
  };

  if (!normalized) return info;

  const [mxRes, txtRes, dmarcRes] = await Promise.allSettled([
    withTimeout(dnsApi.resolveMx(normalized), 3000),
    withTimeout(dnsApi.resolveTxt(normalized), 2500),
    withTimeout(dnsApi.resolveTxt(`_dmarc.${normalized}`), 2500)
  ]);

  if (mxRes.status === 'fulfilled' && Array.isArray(mxRes.value) && mxRes.value.length > 0) {
    const sorted = [...mxRes.value].sort((a, b) => a.priority - b.priority);
    info.mxRecords = sorted;
    info.acceptsMail = true;
    info.provider = detectMailProvider(sorted);
  }

  if (txtRes.status === 'fulfilled' && Array.isArray(txtRes.value)) {
    const flattened = txtRes.value.map((chunks) => (Array.isArray(chunks) ? chunks.join('') : String(chunks)));
    const spf = flattened.find((t) => t.toLowerCase().startsWith('v=spf1'));
    if (spf) {
      info.hasSpf = true;
      info.spfRecord = spf;
    }
  }

  if (dmarcRes.status === 'fulfilled' && Array.isArray(dmarcRes.value)) {
    const flattened = dmarcRes.value.map((chunks) => (Array.isArray(chunks) ? chunks.join('') : String(chunks)));
    const dmarc = flattened.find((t) => t.toLowerCase().startsWith('v=dmarc1'));
    if (dmarc) {
      info.hasDmarc = true;
      info.dmarcRecord = dmarc;
    }
  }

  return info;
}

/**
 * Checks whether an email address has a registered Gravatar profile (`d=404`),
 * a strong free public signal that the mailbox belongs to a real person.
 */
export async function checkGravatar(email, httpClient) {
  const clean = (email || '').trim().toLowerCase();
  if (!clean || !httpClient) return { hasGravatar: false, gravatarUrl: null };
  const hash = crypto.createHash('md5').update(clean).digest('hex');
  const checkUrl = `https://www.gravatar.com/avatar/${hash}?d=404&s=96`;
  const res = await httpClient.head(checkUrl, { timeout: 2500 });
  if (res.ok && res.status === 200) {
    return { hasGravatar: true, gravatarUrl: `https://www.gravatar.com/avatar/${hash}?s=96&d=mp` };
  }
  return { hasGravatar: false, gravatarUrl: null };
}

/**
 * Performs an optional, non-intrusive SMTP RCPT TO probe over TCP port 25.
 * Note: Many residential ISPs and cloud environments block outbound port 25;
 * failures are reported honestly without hanging or misreporting as invalid.
 */
export async function probeSmtpMailbox(email, mxExchange, { timeoutMs = 3000 } = {}) {
  if (!mxExchange || !email) {
    return { status: 'skipped', detail: 'No MX exchange available' };
  }

  return new Promise((resolve) => {
    const socket = net.createConnection({ host: mxExchange, port: 25 });
    let buffer = '';
    let step = 0;
    let settled = false;
    const domain = email.split('@')[1];
    const bogusEmail = `probe-${crypto.randomBytes(4).toString('hex')}@${domain}`;
    let targetCode = null;
    let catchAllCode = null;

    const finish = (status, detail) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.write('QUIT\r\n');
        socket.end();
        socket.destroy();
      } catch {
        // Ignore cleanup errors
      }
      resolve({ status, detail });
    };

    const timer = setTimeout(() => {
      finish('port_25_blocked', 'SMTP port 25 timed out (outbound port 25 may be blocked by ISP/network)');
    }, timeoutMs);

    socket.on('error', (err) => {
      finish('port_25_blocked', err?.code === 'ECONNREFUSED' ? 'SMTP connection refused' : `Port 25 unreachable (${err?.code || err?.message})`);
    });

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!/^\d{3}[ -]/.test(line)) continue;
        // Wait until final line of multiline SMTP reply (`250 ...` vs `250-...`)
        if (line[3] === '-') continue;
        const code = parseInt(line.slice(0, 3), 10);

        if (step === 0 && code === 220) {
          step = 1;
          socket.write('EHLO openhunter.local\r\n');
        } else if (step === 1 && code >= 200 && code < 300) {
          step = 2;
          socket.write('MAIL FROM:<verify@openhunter.local>\r\n');
        } else if (step === 2 && code >= 200 && code < 300) {
          step = 3;
          socket.write(`RCPT TO:<${bogusEmail}>\r\n`);
        } else if (step === 3) {
          catchAllCode = code;
          step = 4;
          socket.write(`RCPT TO:<${email}>\r\n`);
        } else if (step === 4) {
          targetCode = code;
          if (catchAllCode >= 200 && catchAllCode < 300) {
            finish('catch_all', 'Server accepts all recipients (catch-all domain)');
          } else if (targetCode >= 200 && targetCode < 300) {
            finish('valid', 'SMTP RCPT TO accepted mailbox');
          } else if (targetCode >= 550 && targetCode <= 559) {
            finish('invalid', `SMTP rejected recipient (${line})`);
          } else if (targetCode >= 400 && targetCode < 500) {
            finish('greylisted', `SMTP temporary deferral (${line})`);
          } else {
            finish('inconclusive', `SMTP returned ${line}`);
          }
        } else if (code >= 400) {
          finish('inconclusive', `SMTP responded ${line}`);
        }
      }
    });
  });
}

/**
 * Computes a transparent Hunter-style confidence score (0-99) and human-readable factor breakdown.
 */
export function scoreEmailRecord(record, domainInfra, patternInfo = null) {
  let score = 0;
  const factors = [];

  if (record.discoveryMethod === 'discovered') {
    const normalizeFamily = (name) => (name?.startsWith('GitHub') ? 'GitHub Org & Corporate Commits' : name);
    const sourceNames = new Set((record.sources || []).map((s) => normalizeFamily(s.name)));
    if (sourceNames.has('Company Website')) {
      score += 78;
      factors.push('Published directly on official company website');
    } else if (sourceNames.has('GitHub Org & Corporate Commits') || sourceNames.has('PGP Keyserver')) {
      score += 76;
      factors.push(`Verified in public ${Array.from(sourceNames)[0]} record`);
    } else {
      score += 68;
      factors.push(`Found in public source (${Array.from(sourceNames)[0] || 'OSINT'})`);
    }

    if (sourceNames.size > 1) {
      score += Math.min(12, (sourceNames.size - 1) * 7);
      factors.push(`Corroborated across ${sourceNames.size} independent public sources`);
    }
  } else if (record.discoveryMethod === 'pattern_inferred') {
    const base = patternInfo?.strength === 'strong' ? 68 : 56;
    score += base;
    factors.push(
      `Person verified publicly; generated via ${
        patternInfo?.strength === 'strong' ? 'strong' : 'observed'
      } domain pattern (${record.patternUsed})`
    );
  } else {
    score += 36;
    factors.push(`Person verified publicly; speculative format (${record.patternUsed || '{first}.{last}'})`);
  }

  if (domainInfra?.acceptsMail) {
    score += 10;
    factors.push(`Domain has valid MX records (${domainInfra.provider})`);
  } else if (domainInfra && !domainInfra.acceptsMail) {
    score -= 25;
    factors.push('No valid MX records found for domain');
  }

  if (record.hasGravatar) {
    score += 11;
    factors.push('Active Gravatar account confirmed for address');
  }

  if (record.smtpStatus === 'valid') {
    score += 12;
    factors.push('SMTP RCPT TO handshake accepted address');
  } else if (record.smtpStatus === 'invalid') {
    score = Math.min(score, 15);
    factors.push('SMTP server rejected mailbox');
  } else if (record.smtpStatus === 'catch_all') {
    factors.push('Domain mail server is configured as catch-all');
  }

  const finalScore = Math.max(5, Math.min(99, score));
  let statusLabel = 'Speculative';
  if (record.smtpStatus === 'invalid' || (domainInfra && !domainInfra.acceptsMail)) {
    statusLabel = 'Undeliverable';
  } else if (finalScore >= 85) {
    statusLabel = 'Verified';
  } else if (finalScore >= 65) {
    statusLabel = 'Likely Valid';
  }

  return {
    confidence: finalScore,
    statusLabel,
    confidenceFactors: factors
  };
}

/**
 * Enriches lead records with Gravatar checks, optional SMTP checks, and transparent confidence scores.
 */
export async function verifyAndScoreLeadList(records, domainInfra, patternInfo, { httpClient, enableSmtpProbe = false } = {}) {
  const personalRecords = records.filter((r) => r.type === 'personal').slice(0, 35);

  await mapConcurrent(personalRecords, 6, async (rec) => {
    const grav = await checkGravatar(rec.email, httpClient).catch(() => ({ hasGravatar: false, gravatarUrl: null }));
    rec.hasGravatar = grav.hasGravatar;
    if (!rec.avatarUrl && grav.gravatarUrl) {
      rec.avatarUrl = grav.gravatarUrl;
    }
  });

  if (enableSmtpProbe && domainInfra.acceptsMail && domainInfra.mxRecords[0]?.exchange) {
    const primaryMx = domainInfra.mxRecords[0].exchange;
    const probeTargets = records.filter((r) => r.type === 'personal').slice(0, 6);
    for (const rec of probeTargets) {
      const smtp = await probeSmtpMailbox(rec.email, primaryMx, { timeoutMs: 2500 });
      rec.smtpStatus = smtp.status;
      rec.smtpDetail = smtp.detail;
      if (smtp.status === 'port_25_blocked') break;
    }
  }

  return records
    .map((rec) => {
      const scoring = scoreEmailRecord(rec, domainInfra, patternInfo);
      return {
        ...rec,
        ...scoring
      };
    })
    .sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      if (a.type !== b.type) return a.type === 'personal' ? -1 : 1;
      return a.email.localeCompare(b.email);
    });
}

/**
 * Full single-email verifier used by the Email Verifier tab.
 */
export async function verifySingleEmail(rawEmail, { httpClient, enableSmtpProbe = false } = {}) {
  const email = (rawEmail || '').trim().toLowerCase();
  const syntaxValid = isValidCleanEmail(email);

  if (!syntaxValid) {
    return {
      email,
      syntaxValid: false,
      verdict: 'Invalid',
      score: 0,
      isDisposable: false,
      isRoleBased: false,
      domainInfra: null,
      hasGravatar: false,
      gravatarUrl: null,
      smtp: { status: 'skipped', detail: 'Invalid email syntax' },
      checks: [{ label: 'Email Syntax', passed: false, detail: 'Address format is invalid' }]
    };
  }

  const domain = email.split('@')[1];
  const { type, department } = classifyEmailType(email);
  const isRoleBased = type === 'generic';
  const isDisposable = DISPOSABLE_DOMAINS.has(domain);

  const [domainInfra, grav] = await Promise.all([
    inspectDomainMailInfra(domain),
    checkGravatar(email, httpClient)
  ]);

  let smtp = { status: 'skipped', detail: 'SMTP port-25 probe disabled (enable in Settings or check toggle)' };
  if (enableSmtpProbe && domainInfra.acceptsMail && domainInfra.mxRecords[0]?.exchange) {
    smtp = await probeSmtpMailbox(email, domainInfra.mxRecords[0].exchange, { timeoutMs: 3000 });
  }

  let score = 20;
  if (domainInfra.acceptsMail) score += 45;
  if (domainInfra.hasSpf) score += 10;
  if (domainInfra.hasDmarc) score += 5;
  if (!isDisposable) score += 10;
  if (grav.hasGravatar) score += 15;
  if (smtp.status === 'valid') score += 20;
  if (smtp.status === 'invalid') score = 5;
  if (isDisposable) score = Math.min(score, 20);
  if (!domainInfra.acceptsMail) score = 5;
  score = Math.max(0, Math.min(99, score));

  let verdict = 'Unverifiable';
  if (!domainInfra.acceptsMail || smtp.status === 'invalid') verdict = 'Invalid';
  else if (isDisposable) verdict = 'Disposable';
  else if (smtp.status === 'catch_all') verdict = 'Risky (Catch-All)';
  else if (score >= 85) verdict = 'Deliverable';
  else if (score >= 65) verdict = 'Likely Deliverable';

  return {
    email,
    syntaxValid: true,
    verdict,
    score,
    isDisposable,
    isRoleBased,
    department,
    domainInfra,
    hasGravatar: grav.hasGravatar,
    gravatarUrl: grav.gravatarUrl,
    smtp,
    checks: [
      { label: 'Syntax & Format', passed: true, detail: 'Valid RFC-style email structure' },
      { label: 'Disposable Provider', passed: !isDisposable, detail: isDisposable ? 'Known disposable domain' : 'Not a disposable domain' },
      {
        label: 'DNS MX Records',
        passed: domainInfra.acceptsMail,
        detail: domainInfra.acceptsMail ? `${domainInfra.mxRecords.length} MX host(s) · ${domainInfra.provider}` : 'No MX records configured'
      },
      {
        label: 'SPF / DMARC Policy',
        passed: domainInfra.hasSpf || domainInfra.hasDmarc,
        detail: `SPF: ${domainInfra.hasSpf ? 'Present' : 'Missing'} · DMARC: ${domainInfra.hasDmarc ? 'Present' : 'Missing'}`
      },
      {
        label: 'Gravatar Identity',
        passed: grav.hasGravatar,
        detail: grav.hasGravatar ? 'Registered Gravatar profile found' : 'No public Gravatar found'
      },
      {
        label: 'SMTP Handshake',
        passed: smtp.status === 'valid',
        detail: smtp.detail
      }
    ]
  };
}
