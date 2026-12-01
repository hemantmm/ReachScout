import test from 'node:test';
import assert from 'node:assert/strict';
import { runCompanyDiscovery } from '../server/lib/orchestrator.js';

test('runCompanyDiscovery orchestrates all sources, streams events, and infers team emails', async () => {
  const events = [];

  const mockHttp = {
    head: async (url) => ({ ok: url.includes('gravatar'), status: 404 })
  };

  const deps = {
    resolveCompany: async (q) => ({
      query: q,
      primary: {
        name: 'Acme Corp',
        domain: 'acme.io',
        website: 'https://acme.io',
        description: 'Developer infrastructure platform',
        logoUrl: 'https://acme.io/favicon.ico',
        githubOrg: 'acme-inc',
        executives: [{ name: 'Maya Lin', title: 'CEO', source: 'Wikidata' }]
      },
      candidates: [{ name: 'Acme Corp', domain: 'acme.io', confidence: 95 }]
    }),
    inspectDomainMailInfra: async () => ({
      domain: 'acme.io',
      acceptsMail: true,
      provider: 'Google Workspace',
      mxRecords: [{ exchange: 'aspmx.l.google.com', priority: 1 }],
      hasSpf: true,
      hasDmarc: true
    }),
    crawlCompanyWebsite: async () => ({
      domain: 'acme.io',
      pagesCrawled: 6,
      emails: [
        {
          email: 'press@acme.io',
          source: 'Company Website',
          sourceUrl: 'https://acme.io/press',
          snippet: 'Contact press@acme.io'
        }
      ],
      people: [],
      social: { githubOrgs: ['acme-inc'], linkedinSlugs: [], twitterHandles: [] },
      blockedOrEmpty: false
    }),
    gatherGitHubIntel: async () => ({
      org: 'acme-inc',
      emails: [
        {
          email: 'leo.park@acme.io',
          source: 'GitHub Org & Corporate Commits',
          sourceUrl: 'https://github.com/acme-inc/sdk',
          snippet: 'Corporate commit author',
          fullName: 'Leo Park',
          firstName: 'Leo',
          lastName: 'Park'
        }
      ],
      people: [
        {
          fullName: 'Leo Park',
          firstName: 'Leo',
          lastName: 'Park',
          title: 'Staff Engineer',
          email: 'leo.park@acme.io',
          source: 'GitHub Org & Corporate Commits',
          sourceUrl: 'https://github.com/acme-inc'
        }
      ],
      rateLimited: false
    }),
    gatherEmployeeIntel: async () => ({
      people: [
        {
          fullName: 'Elena Vance',
          title: 'Account Executive',
          source: 'Public Employee Profiles',
          sourceUrl: 'https://linkedin.com/in/elenavance'
        }
      ],
      sources: {
        wikipedia: { status: 'ok', count: 0 },
        employeeProfiles: { status: 'ok', count: 1 }
      }
    }),
    gatherPublicArchiveIntel: async () => ({
      emails: [
        {
          email: 'nora.chen@acme.io',
          source: 'PGP Keyserver',
          sourceUrl: 'https://keyserver.ubuntu.com',
          fullName: 'Nora Chen',
          firstName: 'Nora',
          lastName: 'Chen'
        }
      ],
      people: [],
      sources: {
        pgp: { status: 'ok', count: 1 },
        hackerNews: { status: 'ok', count: 0 },
        npm: { status: 'ok', count: 0 },
        wayback: { status: 'ok', count: 0 },
        webMentions: { status: 'ok', count: 0 }
      }
    })
  };

  const result = await runCompanyDiscovery(
    { query: 'Acme' },
    {
      httpClient: mockHttp,
      onEvent: (event, data) => events.push({ event, data }),
      deps
    }
  );

  assert.equal(result.company.domain, 'acme.io');
  assert.equal(result.patternInfo.primaryPattern, 'first.last');
  assert.equal(result.stats.total, 5); // press@, leo.park@, nora.chen@, plus inferred maya.lin@ & elena.vance@
  assert.equal(result.stats.discovered, 3);
  assert.equal(result.stats.inferred, 2);

  const maya = result.leads.find((l) => l.email === 'maya.lin@acme.io');
  assert.ok(maya);
  assert.equal(maya.discoveryMethod, 'pattern_inferred');
  assert.equal(maya.title, 'CEO');
  assert.equal(maya.department, 'Executive');

  const elena = result.leads.find((l) => l.email === 'elena.vance@acme.io');
  assert.ok(elena);
  assert.equal(elena.department, 'Sales');

  assert.ok(events.some((e) => e.event === 'company_resolved'));
  assert.ok(events.some((e) => e.event === 'source_update'));
});
