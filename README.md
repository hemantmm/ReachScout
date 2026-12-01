# OpenHunter — Free Company Email Finder & Verifier

A 100% free, self-hosted Hunter.io-style web application for company email discovery, single-person email lookup, pattern inference, and email verification — requiring **zero paid API keys or credits**.

## How It Works

1. **Company Name → Domain Resolution**: Enter just a company name (e.g. `Stripe`, `Linear`, `PostHog`) or a domain (`vercel.com`). OpenHunter resolves the official website using Wikidata (`P856` + executive metadata), GitHub Organizations, company directory lookup, and DNS/TLD probing.
2. **Multi-Source Public OSINT Extraction**:
   - **Company Website Crawler**: Respects `robots.txt`, inspects `sitemap.xml`, `security.txt`, `humans.txt`, `/team`, `/about`, `/contact`, `/press`, decodes Cloudflare `data-cfemail` XOR obfuscation, HTML entities, and extracts JSON-LD & team member profiles.
   - **GitHub Orgs & Commits**: Mines public org members and recent commit author emails (with zero-quota `.atom` feed fallback if unauthenticated rate limits are hit).
   - **OpenPGP Keyserver (`keyserver.ubuntu.com`)**: Queries public PGP key UIDs for `Name <email@domain>` records.
   - **Hacker News (Algolia API)**: Finds real corporate emails posted in HN threads & hiring posts.
   - **npm Registry & Wayback Machine CDX**: Checks package maintainer contacts and archived `/team` or `/contact` snapshots.
3. **Pattern Detection & People Inference**: Detects the company's dominant format (e.g. `{first}.{last}@domain.com`) from discovered emails and generates pattern-inferred addresses for uncovered executives, team members, and engineers.
4. **Verification & Transparent Scoring**: Inspects DNS `MX`, `SPF`, and `DMARC` records, detects the mail provider (`Google Workspace`, `Microsoft 365`, etc.), checks Gravatar registration (`d=404`), and optionally probes SMTP port 25 when enabled.

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

### Production Build

```bash
npm run build
npm start
```

### Run Automated Tests

```bash
npm test
```
