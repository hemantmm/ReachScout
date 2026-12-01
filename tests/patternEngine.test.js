import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompanyLeadList,
  detectPatternForEmail,
  generateEmailCandidates,
  inferCompanyPatterns
} from '../server/lib/patternEngine.js';

test('detectPatternForEmail matches known names and structural patterns', () => {
  assert.equal(detectPatternForEmail('jdoe@acme.com', 'Jane Doe'), 'flast');
  assert.equal(detectPatternForEmail('jane.doe@acme.com', 'Jane Doe'), 'first.last');
  assert.equal(detectPatternForEmail('jane_doe@acme.com'), 'first_last');
  assert.equal(detectPatternForEmail('support@acme.com'), null);
});

test('inferCompanyPatterns computes dominant pattern and percentages', () => {
  const info = inferCompanyPatterns(
    [
      { email: 'alice.smith@acme.com', fullName: 'Alice Smith' },
      { email: 'bob.jones@acme.com', fullName: 'Bob Jones' },
      { email: 'carol@acme.com', fullName: 'Carol White' },
      { email: 'sales@acme.com', fullName: null }
    ],
    'acme.com'
  );

  assert.equal(info.primaryPattern, 'first.last');
  assert.equal(info.primaryDisplay, '{first}.{last}@acme.com');
  assert.equal(info.strength, 'strong');
  assert.equal(info.personalSampleCount, 3);
  assert.equal(info.breakdown[0].percentage, 67);
});

test('generateEmailCandidates places preferred pattern first', () => {
  const cands = generateEmailCandidates('Ada Lovelace', 'analytical.org', 'flast');
  assert.equal(cands[0].email, 'alovelace@analytical.org');
  assert.equal(cands[0].isPrimaryMatch, true);
  assert.ok(cands.some((c) => c.email === 'ada.lovelace@analytical.org'));
});

test('buildCompanyLeadList deduplicates emails, pairs people, and infers missing staff emails', () => {
  const { records, patternInfo } = buildCompanyLeadList({
    domain: 'acme.io',
    discoveredEmails: [
      {
        email: 'alice.smith@acme.io',
        source: 'Company Website',
        sourceUrl: 'https://acme.io/team',
        snippet: 'Alice Smith'
      },
      {
        email: 'alice.smith@acme.io',
        source: 'GitHub Commits & Profiles',
        sourceUrl: 'https://github.com/acme/core/commit/1',
        fullName: 'Alice Smith'
      },
      {
        email: 'bob.jones@acme.io',
        source: 'PGP Keyserver',
        sourceUrl: 'https://keyserver.ubuntu.com',
        fullName: 'Bob Jones'
      },
      {
        email: 'hello@acme.io',
        source: 'Company Website',
        sourceUrl: 'https://acme.io/contact'
      }
    ],
    discoveredPeople: [
      {
        fullName: 'Alice Smith',
        title: 'VP Engineering',
        source: 'Company Website',
        sourceUrl: 'https://acme.io/team'
      },
      {
        fullName: 'Grace Hopper',
        title: 'Chief Architect',
        source: 'Wikidata',
        sourceUrl: 'https://acme.io'
      }
    ]
  });

  assert.equal(patternInfo.primaryPattern, 'first.last');

  const alice = records.find((r) => r.email === 'alice.smith@acme.io');
  assert.equal(alice.discoveryMethod, 'discovered');
  assert.equal(alice.title, 'VP Engineering');
  assert.equal(alice.sources.length, 2);

  const grace = records.find((r) => r.email === 'grace.hopper@acme.io');
  assert.ok(grace);
  assert.equal(grace.discoveryMethod, 'pattern_inferred');
  assert.equal(grace.title, 'Chief Architect');
  assert.ok(grace.candidateAlternatives.length > 0);
});
