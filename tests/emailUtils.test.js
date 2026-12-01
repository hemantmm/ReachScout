import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDepartmentFromTitle,
  classifyEmailType,
  decodeCloudflareEmail,
  extractEmailsFromText,
  inferNameFromEmail,
  normalizeDomain,
  normalizePersonName
} from '../server/lib/emailUtils.js';

test('normalizeDomain strips protocols, www, ports, and paths', () => {
  assert.equal(normalizeDomain('https://www.Stripe.com/about?ref=1'), 'stripe.com');
  assert.equal(normalizeDomain('alice@linear.app'), 'linear.app');
  assert.equal(normalizeDomain('vercel.com:443/docs'), 'vercel.com');
  assert.equal(normalizeDomain('not a domain'), '');
});

test('decodeCloudflareEmail decodes hex XOR strings accurately', () => {
  // Encode "hello@acme.com" with key 0x2a
  const key = 0x2a;
  const target = 'hello@acme.com';
  const hex =
    key.toString(16).padStart(2, '0') +
    Array.from(target)
      .map((ch) => (ch.charCodeAt(0) ^ key).toString(16).padStart(2, '0'))
      .join('');
  assert.equal(decodeCloudflareEmail(hex), target);
});

test('extractEmailsFromText extracts standard, entity-encoded, obfuscated, and Cloudflare emails while ignoring assets', () => {
  const key = 0x15;
  const cfEmail = 'press@acme.io';
  const hex =
    key.toString(16).padStart(2, '0') +
    Array.from(cfEmail)
      .map((ch) => (ch.charCodeAt(0) ^ key).toString(16).padStart(2, '0'))
      .join('');

  const html = `
    <img src="hero@2x.png" />
    <a href="mailto:alice.smith@acme.io?subject=Hi">Email Alice</a>
    <span>\\u003esales@acme.io</span>
    <span>u003esupport@acme.io</span>
    <span>bob&#64;acme.io</span>
    <span>carol [at] acme [dot] io</span>
    <a data-cfemail="${hex}">[email protected]</a>
    <span>ignored@otherdomain.com</span>
    <span>12345@users.noreply.github.com</span>
    <span>bot-6ee3ee0f-1ea6-4b88-a969-f63432eeb657@acme.io</span>
    <span>b5efd646d6644e1f88a4b987eab09a61@errors.acme.io</span>
    <span>example@acme.io</span>
  `;

  const emails = extractEmailsFromText(html, 'acme.io');
  assert.deepEqual(emails.sort(), [
    'alice.smith@acme.io',
    'bob@acme.io',
    'carol@acme.io',
    'press@acme.io',
    'sales@acme.io',
    'support@acme.io'
  ]);
});

test('classifyEmailType distinguishes generic roles from personal addresses', () => {
  assert.deepEqual(classifyEmailType('support@acme.io'), { type: 'generic', department: 'Support' });
  assert.deepEqual(classifyEmailType('careers-emea@acme.io'), { type: 'generic', department: 'Recruiting & HR' });
  assert.deepEqual(classifyEmailType('alice.smith@acme.io'), { type: 'personal', department: null });
});

test('normalizePersonName handles honorifics, suffixes, company tags, and accents', () => {
  const norm = normalizePersonName('Dr. José García, PhD');
  assert.equal(norm.first, 'jose');
  assert.equal(norm.last, 'garcia');
  assert.equal(norm.f, 'j');
  assert.equal(norm.l, 'g');

  const tagged = normalizePersonName('Ben Emdon @ Stripe');
  assert.equal(tagged.fullName, 'Ben Emdon');
  assert.equal(tagged.first, 'ben');
  assert.equal(tagged.last, 'emdon');
});

test('inferNameFromEmail parses dotted and underscored local parts', () => {
  assert.deepEqual(inferNameFromEmail('jane.doe@acme.io'), {
    firstName: 'Jane',
    lastName: 'Doe',
    fullName: 'Jane Doe'
  });
  assert.equal(inferNameFromEmail('support@acme.io'), null);
});

test('classifyDepartmentFromTitle maps job titles into standard company departments', () => {
  assert.equal(classifyDepartmentFromTitle('VP of Sales'), 'Executive');
  assert.equal(classifyDepartmentFromTitle('Account Executive'), 'Sales');
  assert.equal(classifyDepartmentFromTitle('Head of Growth Marketing'), 'Marketing');
  assert.equal(classifyDepartmentFromTitle('Senior Software Engineer'), 'Engineering');
  assert.equal(classifyDepartmentFromTitle('Technical Recruiter'), 'Recruiting & HR');
  assert.equal(classifyDepartmentFromTitle(null), null);
});
