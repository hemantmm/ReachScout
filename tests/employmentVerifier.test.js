import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyCurrentEmployment } from '../server/lib/employmentVerifier.js';

test('verifyCurrentEmployment classifies current, historical/unverified, and former employees using freshness, GitHub, Gravatar, and Wikidata', async () => {
  const mockHttp = {
    fetchJson: async (url) => {
      if (url.includes('en.gravatar.com')) {
        // Return Gravatar profile showing "alex@" left for Clearbit
        if (url.includes('fd5e9a5689681c1415f47583ef228c57')) {
          return {
            ok: true,
            data: {
              entry: [
                {
                  aboutMe: 'Founder at Clearbit. Ex-Stripe.',
                  accounts: [{ shortname: 'github', username: 'maccman', url: 'https://github.com/maccman' }]
                }
              ]
            }
          };
        }
        return { ok: false, status: 404 };
      }
      if (url.includes('wikidata.org')) {
        return { ok: true, data: { search: [] } };
      }
      return { ok: false, status: 404 };
    },
    fetchText: async (url) => {
      if (url.includes('github.com/maccman')) {
        return {
          ok: true,
          text: '<span class="p-org">Clearbit</span><div class="p-note">Co-founder of Clearbit</div>'
        };
      }
      if (url.includes('github.com/ben-stripe')) {
        return {
          ok: true,
          text: '<span class="p-org">@stripe</span><div class="p-note">Staff Engineer</div>'
        };
      }
      return { ok: false, status: 404 };
    }
  };

  const records = [
    {
      email: 'ben@stripe.com',
      type: 'personal',
      fullName: 'Ben Emdon',
      githubUsername: 'ben-stripe',
      discoveryMethod: 'pattern_inferred',
      confidence: 80,
      statusLabel: 'Likely Valid',
      confidenceFactors: [],
      sources: [{ name: 'GitHub Org & Corporate Commits', freshness: 'current' }]
    },
    {
      email: 'alex@stripe.com',
      type: 'personal',
      fullName: 'Alex MacCaw',
      discoveryMethod: 'discovered',
      confidence: 92,
      statusLabel: 'Verified',
      confidenceFactors: [],
      sources: [{ name: 'PGP Keyserver', freshness: 'historical', lastSeenDate: '2013-03-19' }]
    },
    {
      email: 'coda@stripe.com',
      type: 'personal',
      fullName: 'Coda Hale',
      discoveryMethod: 'discovered',
      confidence: 88,
      statusLabel: 'Verified',
      confidenceFactors: [],
      sources: [{ name: 'PGP Keyserver', freshness: 'historical', lastSeenDate: '2014-06-13' }]
    },
    {
      email: 'support@stripe.com',
      type: 'generic',
      confidence: 90,
      statusLabel: 'Verified',
      confidenceFactors: [],
      sources: [{ name: 'Company Website', freshness: 'current' }]
    }
  ];

  const verified = await verifyCurrentEmployment(
    records,
    { name: 'Stripe', domain: 'stripe.com', githubOrg: 'stripe' },
    { httpClient: mockHttp }
  );

  const ben = verified.find((r) => r.email === 'ben@stripe.com');
  assert.equal(ben.employmentStatus, 'current');
  assert.ok(ben.linkedinSearchUrl.includes('linkedin.com/search/results/people/'));

  const alex = verified.find((r) => r.email === 'alex@stripe.com');
  assert.equal(alex.employmentStatus, 'former');
  assert.equal(alex.statusLabel, 'Left Company');
  assert.ok(alex.confidence <= 18);

  const coda = verified.find((r) => r.email === 'coda@stripe.com');
  assert.equal(coda.employmentStatus, 'unverified');
  assert.equal(coda.lastSeenDate, '2014-06-13');

  const support = verified.find((r) => r.email === 'support@stripe.com');
  assert.equal(support.employmentStatus, 'current');
});
