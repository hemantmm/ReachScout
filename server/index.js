import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { createHttpClient, mapConcurrent } from './lib/httpClient.js';
import { resolveCompany } from './lib/companyResolver.js';
import { findPersonEmail, runCompanyDiscovery } from './lib/orchestrator.js';
import { verifySingleEmail } from './lib/verifier.js';
import { createStorage } from './lib/storage.js';
import { queryUsCompanies } from './lib/startups.js';
import {
  generateCompanyColdEmails,
  inspectCompanyForColdEmail,
  searchColdEmailsGlobal
} from './lib/coldEmail.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const isDev = process.argv.includes('--dev');
const PORT = Number(process.env.PORT || 3000);

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

const httpClient = createHttpClient();
const storage = createStorage(path.join(ROOT_DIR, 'data'));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, mode: isDev ? 'development' : 'production' });
});

app.get('/api/startups', async (req, res) => {
  try {
    const rawLimit = String(req.query.limit || '60').trim().toLowerCase();
    const limit = rawLimit === 'all' ? 'all' : Number(rawLimit) || 60;
    const includeLive = req.query.includeLive === '1' || req.query.includeLive === 'true';

    const result = await queryUsCompanies(
      {
        q: String(req.query.q || ''),
        stage: String(req.query.stage || 'all'),
        state: String(req.query.state || 'all'),
        region: String(req.query.region || 'all'),
        industry: String(req.query.industry || 'all'),
        sort: String(req.query.sort || 'stage'),
        page: Number(req.query.page || 1),
        limit,
        includeLive
      },
      { httpClient }
    );

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Failed to load US startups directory' });
  }
});

app.get('/api/cemail/profile', async (_req, res) => {
  const profile = await storage.getColdEmailProfile();
  res.json(profile);
});

app.put('/api/cemail/profile', async (req, res) => {
  const updated = await storage.updateColdEmailProfile(req.body || {});
  res.json(updated.coldEmailProfile);
});

app.get('/api/cemail/search', async (req, res) => {
  try {
    const savedProfile = await storage.getColdEmailProfile();
    const rawLimit = String(req.query.limit || '30').trim().toLowerCase();
    const limit = rawLimit === 'all' ? 'all' : Number(rawLimit) || 30;

    const result = searchColdEmailsGlobal({
      q: String(req.query.q || ''),
      stage: String(req.query.stage || 'all'),
      industry: String(req.query.industry || 'all'),
      templateId: String(req.query.templateId || 'small-idea'),
      profile: savedProfile,
      page: Number(req.query.page || 1),
      limit
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Failed to search cold email templates' });
  }
});

app.post('/api/cemail/generate', async (req, res) => {
  try {
    const savedProfile = await storage.getColdEmailProfile();
    const profile = { ...savedProfile, ...(req.body?.profile || {}) };
    const companyInput = req.body?.company || req.body?.query;
    const inspectLive = Boolean(req.body?.inspectLive);

    if (!companyInput) {
      return res.status(400).json({ error: 'Provide either "company" or "query".' });
    }

    if (inspectLive || typeof companyInput === 'string' || !companyInput.description) {
      const { company, liveIntel } = await inspectCompanyForColdEmail(companyInput, {
        httpClient,
        storage
      });
      const generated = generateCompanyColdEmails({ company, profile, liveIntel });
      return res.json({ ...generated, liveIntel });
    }

    // Even without live HTTP crawl, check local discovery history for already-known founder emails
    const { company, liveIntel } = await inspectCompanyForColdEmail(companyInput, {
      storage
    });
    const generated = generateCompanyColdEmails({ company, profile, liveIntel });
    return res.json({ ...generated, liveIntel });
  } catch (err) {
    return res.status(400).json({ error: err?.message || 'Failed to generate cold email' });
  }
});

app.get('/api/resolve', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: 'Query parameter "q" is required.' });

  try {
    const settings = await storage.getSettings();
    const githubToken = settings.githubToken || process.env.GITHUB_TOKEN || '';
    const result = await resolveCompany(q, { httpClient, githubToken });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Failed to resolve company' });
  }
});

app.get('/api/discover/stream', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const domain = String(req.query.domain || '').trim();

  if (!q && !domain) {
    return res.status(400).json({ error: 'Provide either "q" (company name) or "domain".' });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  const sendEvent = (event, data) => {
    if (closed) return;
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const settings = await storage.getSettings();
    const githubToken = settings.githubToken || process.env.GITHUB_TOKEN || '';

    const result = await runCompanyDiscovery(
      {
        query: q || domain,
        overrideDomain: domain,
        githubToken,
        enableSmtpProbe: settings.enableSmtpProbe,
        maxCrawlPages: settings.maxCrawlPages
      },
      {
        httpClient,
        onEvent: sendEvent
      }
    );

    await storage.saveSearchResult({
      query: result.query,
      company: result.company,
      domainInfra: result.domainInfra,
      patternInfo: result.patternInfo,
      stats: result.stats,
      sources: result.sources,
      leads: result.leads
    });

    sendEvent('complete', result);
    if (!closed) res.end();
  } catch (err) {
    sendEvent('error', { message: err?.message || 'Discovery failed' });
    if (!closed) res.end();
  }
});

app.post('/api/discover', async (req, res) => {
  const query = String(req.body?.query || '').trim();
  const domain = String(req.body?.domain || '').trim();
  if (!query && !domain) {
    return res.status(400).json({ error: 'Provide either "query" or "domain".' });
  }

  try {
    const settings = await storage.getSettings();
    const githubToken = settings.githubToken || process.env.GITHUB_TOKEN || '';
    const result = await runCompanyDiscovery(
      {
        query: query || domain,
        overrideDomain: domain,
        githubToken,
        enableSmtpProbe: settings.enableSmtpProbe,
        maxCrawlPages: settings.maxCrawlPages
      },
      { httpClient }
    );
    await storage.saveSearchResult({
      query: result.query,
      company: result.company,
      domainInfra: result.domainInfra,
      patternInfo: result.patternInfo,
      stats: result.stats,
      sources: result.sources,
      leads: result.leads
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err?.message || 'Discovery failed' });
  }
});

app.post('/api/find-email', async (req, res) => {
  const fullName = String(req.body?.fullName || '').trim();
  const company = String(req.body?.company || '').trim();

  if (!fullName || !company) {
    return res.status(400).json({ error: 'Both "fullName" and "company" are required.' });
  }

  try {
    const settings = await storage.getSettings();
    const githubToken = settings.githubToken || process.env.GITHUB_TOKEN || '';
    const result = await findPersonEmail(
      {
        fullName,
        companyOrDomain: company,
        githubToken,
        enableSmtpProbe: typeof req.body?.enableSmtpProbe === 'boolean'
          ? req.body.enableSmtpProbe
          : settings.enableSmtpProbe
      },
      { httpClient }
    );
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err?.message || 'Email lookup failed' });
  }
});

app.post('/api/verify-email', async (req, res) => {
  const email = String(req.body?.email || '').trim();
  if (!email) return res.status(400).json({ error: 'Email is required.' });

  try {
    const settings = await storage.getSettings();
    const enableSmtpProbe =
      typeof req.body?.enableSmtpProbe === 'boolean' ? req.body.enableSmtpProbe : settings.enableSmtpProbe;
    const result = await verifySingleEmail(email, { httpClient, enableSmtpProbe });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Verification failed' });
  }
});

app.post('/api/verify-bulk', async (req, res) => {
  const rawEmails = Array.isArray(req.body?.emails) ? req.body.emails : [];
  const unique = Array.from(
    new Set(rawEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean))
  ).slice(0, 25);

  if (unique.length === 0) {
    return res.status(400).json({ error: 'Provide at least one email address.' });
  }

  try {
    const settings = await storage.getSettings();
    const enableSmtpProbe =
      typeof req.body?.enableSmtpProbe === 'boolean' ? req.body.enableSmtpProbe : settings.enableSmtpProbe;
    const results = await mapConcurrent(unique, 5, (email) =>
      verifySingleEmail(email, { httpClient, enableSmtpProbe })
    );
    res.json({ results });
  } catch (err) {
    res.status(500).json({ error: err?.message || 'Bulk verification failed' });
  }
});

app.get('/api/history', async (_req, res) => {
  const history = await storage.getHistory();
  res.json({ history });
});

app.delete('/api/history/:id', async (req, res) => {
  await storage.deleteHistoryItem(req.params.id);
  res.json({ ok: true });
});

app.get('/api/leads', async (_req, res) => {
  const leads = await storage.getSavedLeads();
  res.json({ leads });
});

app.post('/api/leads', async (req, res) => {
  const lead = req.body?.lead;
  if (!lead?.email) return res.status(400).json({ error: 'Lead email is required.' });
  const updated = await storage.addSavedLead(lead);
  res.json({ leads: updated.savedLeads });
});

app.delete('/api/leads/:email', async (req, res) => {
  const updated = await storage.removeSavedLead(decodeURIComponent(req.params.email));
  res.json({ leads: updated.savedLeads });
});

app.get('/api/settings', async (_req, res) => {
  const s = await storage.getSettings();
  res.json({
    hasGithubToken: Boolean(s.githubToken),
    githubTokenPreview: s.githubToken ? `${s.githubToken.slice(0, 4)}••••${s.githubToken.slice(-4)}` : '',
    enableSmtpProbe: s.enableSmtpProbe,
    maxCrawlPages: s.maxCrawlPages
  });
});

app.put('/api/settings', async (req, res) => {
  const patch = {};
  if (typeof req.body?.githubToken === 'string') patch.githubToken = req.body.githubToken;
  if (typeof req.body?.enableSmtpProbe === 'boolean') patch.enableSmtpProbe = req.body.enableSmtpProbe;
  if (typeof req.body?.maxCrawlPages === 'number') patch.maxCrawlPages = req.body.maxCrawlPages;

  const updated = await storage.updateSettings(patch);
  const s = updated.settings;
  res.json({
    hasGithubToken: Boolean(s.githubToken),
    githubTokenPreview: s.githubToken ? `${s.githubToken.slice(0, 4)}••••${s.githubToken.slice(-4)}` : '',
    enableSmtpProbe: s.enableSmtpProbe,
    maxCrawlPages: s.maxCrawlPages
  });
});

async function startServer() {
  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: ROOT_DIR,
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`OpenHunter server running at http://localhost:${PORT} (${isDev ? 'dev' : 'prod'})`);
  });
}

startServer();
