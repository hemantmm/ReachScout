import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectDomainMailInfra, scoreEmailRecord, verifySingleEmail } from '../server/lib/verifier.js';

test('inspectDomainMailInfra identifies Google Workspace, SPF, and DMARC', async () => {
  const mockDns = {
    resolveMx: async () => [
      { exchange: 'aspmx.l.google.com', priority: 1 },
      { exchange: 'alt1.aspmx.l.google.com', priority: 5 }
    ],
    resolveTxt: async (host) => {
      if (host.startsWith('_dmarc.')) return [['v=DMARC1; p=reject;']];
      return [['v=spf1 include:_spf.google.com ~all']];
    }
  };

  const infra = await inspectDomainMailInfra('acme.io', mockDns);
  assert.equal(infra.acceptsMail, true);
  assert.equal(infra.provider, 'Google Workspace');
  assert.equal(infra.hasSpf, true);
  assert.equal(infra.hasDmarc, true);
});

test('scoreEmailRecord produces transparent score and factors', () => {
  const infra = { acceptsMail: true, provider: 'Google Workspace' };
  const scored = scoreEmailRecord(
    {
      email: 'alice.smith@acme.io',
      discoveryMethod: 'discovered',
      hasGravatar: true,
      sources: [
        { name: 'Company Website', url: 'https://acme.io/team' },
        { name: 'GitHub Commits & Profiles', url: 'https://github.com/acme/repo' }
      ]
    },
    infra,
    { strength: 'strong' }
  );

  assert.ok(scored.confidence >= 90);
  assert.equal(scored.statusLabel, 'Verified');
  assert.ok(scored.confidenceFactors.some((f) => f.includes('2 independent public sources')));
  assert.ok(scored.confidenceFactors.some((f) => f.includes('Gravatar')));
});

test('verifySingleEmail rejects malformed syntax cleanly', async () => {
  const res = await verifySingleEmail('not-an-email', {});
  assert.equal(res.syntaxValid, false);
  assert.equal(res.verdict, 'Invalid');
  assert.equal(res.score, 0);
});
