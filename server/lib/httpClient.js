import net from 'node:net';

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const API_USER_AGENT = 'OpenHunter-EmailDiscovery/1.0 (+https://localhost)';

const CHALLENGE_MARKERS = [
  'cf-turnstile',
  'challenges.cloudflare.com',
  'just a moment...',
  'attention required! | cloudflare',
  'g-recaptcha',
  'h-captcha',
  'verify you are human',
  'unusual traffic from your computer network',
  'please complete the security check',
  'enable javascript and cookies to continue'
];

/**
 * Checks whether an IP or hostname refers to loopback, link-local, or private network ranges.
 * Prevents SSRF against local/internal hosts when crawling user-supplied domains.
 */
export function isSafePublicHost(hostname) {
  if (!hostname || typeof hostname !== 'string') return false;
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.lan')
  ) {
    return false;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    return true;
  }
  if (ipVersion === 6) {
    if (host === '::1' || host === '::' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
      return false;
    }
    return true;
  }

  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host);
}

/**
 * Detects anti-bot or CAPTCHA challenge pages so scrapers stop gracefully without attempting bypasses.
 */
export function detectBotChallenge(status, bodyText = '') {
  if (status === 403 || status === 429 || status === 503) {
    const lower = bodyText.slice(0, 12000).toLowerCase();
    if (CHALLENGE_MARKERS.some((marker) => lower.includes(marker))) {
      return true;
    }
  }
  const lowerHead = bodyText.slice(0, 6000).toLowerCase();
  return (
    lowerHead.includes('<title>just a moment...</title>') ||
    lowerHead.includes('cf-turnstile') ||
    lowerHead.includes('anomaly.js') ||
    lowerHead.includes('captcha-delivery')
  );
}

/**
 * Runs an async mapper with bounded concurrency.
 */
export async function mapConcurrent(items, concurrency, fn) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await fn(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

/**
 * Creates a cached, timeout-safe HTTP client for public OSINT queries and site crawling.
 */
export function createHttpClient({
  fetchImpl = globalThis.fetch,
  timeoutMs = 7000,
  cacheTtlMs = 10 * 60 * 1000,
  maxBytes = 2 * 1024 * 1024
} = {}) {
  const cache = new Map();

  function getCached(key) {
    const entry = cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      cache.delete(key);
      return null;
    }
    return entry.value;
  }

  function setCached(key, value) {
    if (cache.size > 400) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }
    cache.set(key, { value, expiresAt: Date.now() + cacheTtlMs });
  }

  async function request(url, options = {}) {
    const {
      method = 'GET',
      headers = {},
      timeout = timeoutMs,
      useCache = method === 'GET',
      asJson = false,
      apiStyle = false,
      maxBytes: reqMaxBytes = maxBytes
    } = options;

    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return { ok: false, status: 0, error: 'Invalid URL', finalUrl: url };
    }

    if (!['http:', 'https:'].includes(parsed.protocol) || !isSafePublicHost(parsed.hostname)) {
      return { ok: false, status: 0, error: 'Blocked unsafe or non-public host', finalUrl: url };
    }

    const cacheKey = `${method}:${asJson ? 'json' : 'text'}:${url}:${headers.Authorization ? 'auth' : 'anon'}`;
    if (useCache) {
      const cached = getCached(cacheKey);
      if (cached) return cached;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetchImpl(url, {
        method,
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': apiStyle ? API_USER_AGENT : DEFAULT_USER_AGENT,
          Accept: asJson
            ? 'application/json, text/plain;q=0.9, */*;q=0.8'
            : 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.7',
          'Accept-Language': 'en-US,en;q=0.9',
          ...headers
        }
      });

      const finalUrl = response.url || url;
      try {
        const finalParsed = new URL(finalUrl);
        if (!isSafePublicHost(finalParsed.hostname)) {
          return { ok: false, status: response.status, error: 'Redirected to non-public host', finalUrl };
        }
      } catch {
        // Ignore malformed redirect url checks if URL constructor failed
      }

      const headerMap = {};
      if (response.headers && typeof response.headers.forEach === 'function') {
        response.headers.forEach((v, k) => {
          headerMap[k.toLowerCase()] = v;
        });
      }

      const contentType = headerMap['content-type'] || '';
      if (
        !asJson &&
        contentType &&
        !contentType.includes('text/') &&
        !contentType.includes('json') &&
        !contentType.includes('xml') &&
        !contentType.includes('javascript') &&
        !contentType.includes('xhtml')
      ) {
        const result = {
          ok: response.ok,
          status: response.status,
          finalUrl,
          headers: headerMap,
          text: '',
          skippedBinary: true,
          rateLimited: response.status === 429,
          challengeDetected: false
        };
        return result;
      }

      const rawText = await response.text();
      const text = rawText.length > reqMaxBytes ? rawText.slice(0, reqMaxBytes) : rawText;
      const challengeDetected = detectBotChallenge(response.status, text);
      const rateLimited =
        response.status === 429 ||
        (response.status === 403 && headerMap['x-ratelimit-remaining'] === '0');

      let data = null;
      if (asJson && text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = null;
        }
      }

      const result = {
        ok: response.ok && !challengeDetected,
        status: response.status,
        finalUrl,
        headers: headerMap,
        text,
        data,
        rateLimited,
        challengeDetected,
        error: challengeDetected
          ? 'Bot protection / challenge encountered'
          : response.ok
            ? null
            : `HTTP ${response.status}`
      };

      if (useCache && (response.ok || response.status === 404)) {
        setCached(cacheKey, result);
      }

      return result;
    } catch (err) {
      const isTimeout = err?.name === 'AbortError';
      return {
        ok: false,
        status: 0,
        finalUrl: url,
        headers: {},
        text: '',
        data: null,
        rateLimited: false,
        challengeDetected: false,
        error: isTimeout ? `Timed out after ${timeout}ms` : err?.message || 'Network request failed'
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    fetchText: (url, opts = {}) => request(url, { ...opts, asJson: false }),
    fetchJson: (url, opts = {}) => request(url, { ...opts, asJson: true, apiStyle: true }),
    head: (url, opts = {}) => request(url, { ...opts, method: 'HEAD', useCache: true }),
    clearCache: () => cache.clear()
  };
}
