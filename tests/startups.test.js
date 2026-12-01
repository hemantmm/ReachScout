import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STARTUP_STAGES,
  US_COMPANIES,
  fetchHnLaunchStartups,
  fetchRedditStartups,
  fetchSecEdgarCompanies,
  fetchYcOssUsCompanies,
  formatCompanyTitle,
  queryUsCompanies
} from '../server/lib/startups.js';

test('US_COMPANIES provides 700+ companies across all 7 growth stages and broad US states', () => {
  assert.ok(US_COMPANIES.length >= 700, `Expected at least 700 US companies, got ${US_COMPANIES.length}`);

  const stageIds = new Set(STARTUP_STAGES.map((s) => s.id));
  const countsByStage = new Map();
  const states = new Set();

  for (const company of US_COMPANIES) {
    assert.ok(company.name, 'Company must have a name');
    assert.ok(company.domain, `${company.name} must have a domain`);
    assert.equal(company.country, 'United States');
    assert.ok(stageIds.has(company.stage), `Invalid stage ${company.stage} on ${company.name}`);
    countsByStage.set(company.stage, (countsByStage.get(company.stage) || 0) + 1);
    states.add(company.state);
  }

  for (const stage of STARTUP_STAGES) {
    assert.ok(
      (countsByStage.get(stage.id) || 0) >= 80,
      `Expected at least 80 companies in stage ${stage.id}, got ${countsByStage.get(stage.id) || 0}`
    );
  }

  assert.ok(states.size >= 25, `Expected broad US coverage (>=25 states), got ${states.size}`);
});

test('queryUsCompanies filters by stage, state, region, industry, and query with accurate facets', async () => {
  const preSeed = await queryUsCompanies({ stage: 'pre-seed', limit: 100 });
  assert.ok(preSeed.companies.length > 0);
  assert.ok(preSeed.companies.every((c) => c.stage === 'pre-seed'));
  const establishedFacet = preSeed.facets.stages.find((s) => s.id === 'established');
  assert.ok(establishedFacet.count >= 100);

  const texas = await queryUsCompanies({ state: 'TX', limit: 100 });
  assert.ok(texas.companies.length >= 10);
  assert.ok(texas.companies.every((c) => c.state === 'TX' && c.region === 'South'));

  const stripeSearch = await queryUsCompanies({ q: 'stripe' });
  assert.ok(stripeSearch.companies.some((c) => c.domain === 'stripe.com'));

  const exportAll = await queryUsCompanies({ limit: 'all' });
  assert.equal(exportAll.companies.length, US_COMPANIES.length);
  assert.equal(exportAll.totalPages, 1);
});

test('formatCompanyTitle formats SEC uppercase titles cleanly', () => {
  assert.equal(formatCompanyTitle('APPLE INC'), 'Apple Inc');
  assert.equal(formatCompanyTitle('INTERNATIONAL BUSINESS MACHINES CORP'), 'International Business Machines Corp');
  assert.equal(formatCompanyTitle('AI ROBOTICS USA INC'), 'AI Robotics USA Inc');
});

test('queryUsCompanies blends live YC OSS, SEC EDGAR, Hacker News, and Reddit startups when includeLive is true', async () => {
  const mockHttp = {
    fetchJson: async (url) => {
      if (url.includes('yc-oss.github.io')) {
        return {
          ok: true,
          status: 200,
          data: [
            {
              name: 'QuasarOps',
              slug: 'quasarops',
              website: 'https://quasarops.ai',
              all_locations: 'Austin, TX, USA',
              regions: ['United States of America'],
              one_liner: 'Autonomous Kubernetes incident remediation',
              team_size: 8,
              stage: 'Early',
              year_founded: 2025,
              batch: 'W25',
              status: 'Active',
              industries: ['Developer Tools', 'AI']
            },
            {
              name: 'EuroStartup',
              slug: 'eurostartup',
              website: 'https://eurostartup.de',
              all_locations: 'Berlin, Germany',
              regions: ['Europe'],
              one_liner: 'Non-US company should be excluded'
            }
          ]
        };
      }
      if (url.includes('sec.gov/files/company_tickers.json')) {
        return {
          ok: true,
          status: 200,
          data: {
            0: { cik_str: 320193, ticker: 'AAPL', title: 'Apple Inc.' },
            1: { cik_str: 9999999, ticker: 'ACME', title: 'ACME CLOUD CORP' }
          }
        };
      }
      if (url.includes('hn.algolia.com')) {
        return {
          ok: true,
          status: 200,
          data: {
            hits: [
              {
                objectID: '420001',
                title: 'Launch HN: NovaStack (YC W25) – Autonomous CI pipelines',
                url: 'https://novastack.dev',
                created_at: '2025-02-15T12:00:00.000Z'
              },
              {
                objectID: '420002',
                title: 'Show HN: Ignore GitHub Repo Link',
                url: 'https://github.com/example/repo',
                created_at: '2025-02-15T12:00:00.000Z'
              }
            ]
          }
        };
      }
      if (url.includes('reddit.com/r/startups')) {
        return {
          ok: true,
          status: 200,
          data: {
            data: {
              children: [
                {
                  data: {
                    id: 'rd1',
                    subreddit: 'startups',
                    title: 'We launched PulseGrid for energy telemetry',
                    url: 'https://pulsegrid.io',
                    created_utc: 1740000000
                  }
                }
              ]
            }
          }
        };
      }
      if (url.includes('reddit.com/r/SaaS')) {
        return { ok: true, status: 200, data: { data: { children: [] } } };
      }
      return { ok: false, status: 404, data: null };
    }
  };

  const ycRes = await fetchYcOssUsCompanies(mockHttp);
  assert.equal(ycRes.status, 'ok');
  assert.equal(ycRes.companies.length, 1);
  assert.equal(ycRes.companies[0].domain, 'quasarops.ai');
  assert.equal(ycRes.companies[0].state, 'TX');
  assert.equal(ycRes.companies[0].stage, 'newly-founded');

  const secRes = await fetchSecEdgarCompanies(mockHttp);
  assert.equal(secRes.status, 'ok');
  assert.equal(secRes.companies.length, 2);

  const hnRes = await fetchHnLaunchStartups(mockHttp, '');
  assert.equal(hnRes.status, 'ok');
  assert.equal(hnRes.companies.length, 1);
  assert.equal(hnRes.companies[0].domain, 'novastack.dev');

  const redditRes = await fetchRedditStartups(mockHttp, '');
  assert.equal(redditRes.status, 'ok');
  assert.equal(redditRes.companies.length, 1);
  assert.equal(redditRes.companies[0].domain, 'pulsegrid.io');

  const combined = await queryUsCompanies({ q: 'pulsegrid', includeLive: true }, { httpClient: mockHttp });
  assert.equal(combined.companies.length, 1);
  assert.equal(combined.companies[0].source, 'Reddit r/startups');

  const ycQuery = await queryUsCompanies({ q: 'quasarops', includeLive: true }, { httpClient: mockHttp });
  assert.equal(ycQuery.companies.length, 1);
  assert.equal(ycQuery.companies[0].source, 'Y Combinator OSS');

  const secQuery = await queryUsCompanies({ q: 'ACME', includeLive: true }, { httpClient: mockHttp });
  assert.ok(secQuery.companies.some((c) => c.ticker === 'ACME' && c.source === 'SEC EDGAR'));
});
