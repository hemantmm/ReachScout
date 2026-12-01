import test from 'node:test';
import assert from 'node:assert/strict';
import { gatherGitHubIntel } from '../server/lib/githubIntel.js';

test('gatherGitHubIntel excludes external open-source contributors who are not org members or corporate email holders', async () => {
  const mockHttp = {
    fetchText: async () => ({ ok: false, status: 404 }),
    fetchJson: async (url) => {
      if (url === 'https://api.github.com/orgs/acme') {
        return { ok: true, data: { login: 'acme', blog: 'https://acme.io', email: null } };
      }
      if (url.includes('/public_members')) {
        return { ok: true, data: [{ login: 'alice-emp' }] };
      }
      if (url === 'https://api.github.com/users/alice-emp') {
        return { ok: true, data: { login: 'alice-emp', name: 'Alice Employee', bio: 'Staff Engineer @acme', email: null, html_url: 'https://github.com/alice-emp' } };
      }
      if (url.includes('/repos?')) {
        return { ok: true, data: [{ name: 'sdk', fork: false }] };
      }
      if (url.includes('/commits?')) {
        return {
          ok: true,
          data: [
            {
              html_url: 'https://github.com/acme/sdk/commit/1',
              author: { login: 'alice-emp' },
              commit: { author: { name: 'Alice Employee', email: 'alice@users.noreply.github.com' } }
            },
            {
              html_url: 'https://github.com/acme/sdk/commit/2',
              author: { login: 'external-oss-dev' },
              commit: { author: { name: 'Random Contributor', email: 'random@gmail.com' } }
            },
            {
              html_url: 'https://github.com/acme/sdk/commit/3',
              author: { login: 'bob-private-member' },
              commit: { author: { name: 'Bob Staff', email: 'bob@acme.io' } }
            }
          ]
        };
      }
      return { ok: false, status: 404 };
    }
  };

  const res = await gatherGitHubIntel({
    domain: 'acme.io',
    companyName: 'Acme',
    knownOrg: 'acme',
    httpClient: mockHttp
  });

  const names = res.people.map((p) => p.fullName);
  assert.ok(names.includes('Alice Employee'));
  assert.ok(names.includes('Bob Staff'));
  assert.ok(!names.includes('Random Contributor'), 'External OSS contributor must NOT be treated as an employee');
  assert.deepEqual(
    res.emails.map((e) => e.email),
    ['bob@acme.io']
  );
});
