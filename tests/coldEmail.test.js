import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLD_EMAIL_TEMPLATES,
  extractProductMission,
  generateCompanyColdEmails,
  inspectCompanyForColdEmail,
  searchColdEmailsGlobal
} from '../server/lib/coldEmail.js';

test('generateCompanyColdEmails matches the 3 sample templates and tailors accurately per company', () => {
  const profile = {
    name: 'Alex Rivera',
    currentRole: 'Full Stack Developer',
    targetRole: 'Full Stack Developer',
    experience: 'graduated in 2025 with 3 internships',
    skills: 'React, Next.js, TypeScript, Node.js, PostgreSQL, Prisma',
    proof: 'Viera, BoardFlow, and Invites',
    portfolioUrl: 'https://alex.dev',
    githubUrl: 'https://github.com/alexrivera'
  };

  const stripe = generateCompanyColdEmails({
    company: {
      name: 'Stripe',
      domain: 'stripe.com',
      stage: 'growth',
      stageLabel: 'Growth Stage',
      industry: 'Fintech',
      description: 'Global financial infrastructure platform powering online payments and billing.'
    },
    profile
  });

  const linear = generateCompanyColdEmails({
    company: {
      name: 'Linear',
      domain: 'linear.app',
      stage: 'series-a',
      stageLabel: 'Series A',
      industry: 'Developer Tools',
      description: 'Purpose-built issue tracking and product planning workspace for software teams.'
    },
    profile
  });

  // Sample 3: Small Idea to Improve [Company]
  const smallIdeaStripe = stripe.templates['small-idea'].body;
  const smallIdeaLinear = linear.templates['small-idea'].body;
  assert.notEqual(smallIdeaStripe, smallIdeaLinear);
  assert.equal(stripe.templates['small-idea'].subject, 'A small idea to improve Stripe');
  assert.ok(smallIdeaStripe.includes('webhook'));
  assert.ok(smallIdeaLinear.includes('onboarding'));
  assert.ok(smallIdeaLinear.includes('15 minute call'));

  // Sample 2: Product Resonance + Experience Pitch
  const productClick = linear.templates['product-click'].body;
  assert.ok(productClick.includes('Hey Linear team,'));
  assert.ok(productClick.includes('really clicked with me'));
  assert.ok(productClick.includes('Talking a bit about my experience'));

  // Sample 1: Direct Role, Stack & Projects Pitch
  const builderIntro = linear.templates['builder-intro'].body;
  assert.ok(builderIntro.includes('My stack includes React, Next.js, TypeScript'));
  assert.ok(builderIntro.includes('Portfolio: https://alex.dev'));
  assert.ok(builderIntro.includes('GitHub: https://github.com/alexrivera'));

  // Hybrid About Myself -> How I Can Improve
  const aboutImprove = stripe.templates['about-improve'].body;
  const aboutIndex = aboutImprove.indexOf("I'm Alex Rivera");
  const helpIndex = aboutImprove.indexOf('Two things I can help improve');
  assert.ok(aboutIndex > 0 && helpIndex > aboutIndex);

  // Every generated template stays short and crisp (<= 115 words)
  for (const tpl of Object.values(stripe.templates)) {
    const wordCount = tpl.body.trim().split(/\s+/).length;
    assert.ok(wordCount <= 115, `Expected crisp email <= 115 words for ${tpl.templateId}, got ${wordCount}`);
  }
});

test('extractProductMission formats clean grammatical product phrases without trailing locations', () => {
  const mission = extractProductMission({
    name: 'Duolingo',
    description: 'Mobile learning platform for languages, math, and music headquartered in Pittsburgh.'
  });
  assert.equal(mission, 'mobile learning platform for languages, math, and music');
});

test('searchColdEmailsGlobal prioritizes exact company name matches first', () => {
  assert.ok(COLD_EMAIL_TEMPLATES.length >= 5);

  const linearRes = searchColdEmailsGlobal({
    q: 'linear',
    templateId: 'small-idea',
    profile: { name: 'Alex' }
  });
  assert.equal(linearRes.items[0].company.name, 'Linear');
  assert.equal(linearRes.activeTemplate.id, 'small-idea');

  const stackTagRes = searchColdEmailsGlobal({
    q: 'github',
    limit: 10
  });
  assert.ok(stackTagRes.matchingTemplates.some((t) => t.id === 'builder-intro'));
});

test('inspectCompanyForColdEmail extracts live site signals and founder emails from storage history', async () => {
  const mockHttp = {
    fetchText: async (url) => {
      if (url === 'https://acme.ai/') {
        return {
          ok: true,
          status: 200,
          text: `<html><head><title>Acme AI</title><meta name="description" content="AI workflow automation"></head>
                 <body><h1>Automate every enterprise workflow</h1><a href="/careers">We're hiring</a></body></html>`
        };
      }
      return { ok: false, status: 404, text: '' };
    }
  };

  const mockStorage = {
    getHistory: async () => [
      {
        company: { domain: 'acme.ai', description: 'AI workflow automation' },
        leads: [
          { fullName: 'Maya Lin', title: 'Co-Founder & CEO', email: 'maya@acme.ai', type: 'personal' }
        ]
      }
    ]
  };

  const { company, liveIntel } = await inspectCompanyForColdEmail(
    { name: 'Acme AI', domain: 'acme.ai', industry: 'AI & Machine Learning', stage: 'seed', stageLabel: 'Seed' },
    { httpClient: mockHttp, storage: mockStorage }
  );

  assert.equal(company.domain, 'acme.ai');
  assert.equal(liveIntel.h1, 'Automate every enterprise workflow');
  assert.equal(liveIntel.hiringDetected, true);
  assert.equal(liveIntel.executives[0].email, 'maya@acme.ai');

  const generated = generateCompanyColdEmails({ company, liveIntel, profile: { name: 'Alex' } });
  assert.equal(generated.recipient.recipientEmail, 'maya@acme.ai');
  assert.ok(generated.templates['small-idea'].body.startsWith('Hi Maya,'));
});
