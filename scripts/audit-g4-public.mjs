/**
 * Automated Gate G4 Public-Origin & Artifact Verification Script (Phase 4-B / 4-C).
 *
 * Usage:
 *   node scripts/audit-g4-public.mjs --url https://<site>.web.app
 *   node scripts/audit-g4-public.mjs --verify-receipt <receipt.json> [--prompt-file <prompt.txt>]
 *
 * Security / Redaction Invariants:
 * - NEVER logs, prints, or persists API keys, App Check tokens, debug tokens, or Cookie values.
 * - For HTTP headers (including X-Firebase-AppCheck), records boolean presence ONLY.
 * - Uses a fresh, isolated Playwright Chrome context (never reads/modifies user Chrome profile).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const fixtures = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'fixtures/cases.json'), 'utf8'),
);

const ALL_CANARIES = Array.from(
  new Set([
    ...fixtures.flatMap((f) => [f.text, ...f.mustProtect]),
    'Northstar Fiction Ltd.',
    'morgan@example.invalid',
    'SB-CANARY-7719',
    'SB-CANARY-8842',
    'SB-CANARY-9923',
    'Casey Example',
    '+1 202-555-0147',
    'demo@example.invalid',
    '$8,500',
    'Elena Example',
    'Helios Sample Labs',
  ]),
);

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--url' && argv[i + 1]) {
      args.url = argv[++i];
    } else if (a === '--verify-receipt' && argv[i + 1]) {
      args.verifyReceipt = argv[++i];
    } else if (a === '--prompt-file' && argv[i + 1]) {
      args.promptFile = argv[++i];
    } else if (a === '--wire-text-file' && argv[i + 1]) {
      args.wireTextFile = argv[++i];
    }
  }
  return args;
}

function redactUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return {
      origin: u.origin,
      pathname: u.pathname,
      queryParamNames: Array.from(u.searchParams.keys()),
    };
  } catch {
    return { origin: 'invalid-url', pathname: '', queryParamNames: [] };
  }
}

function classifyOrigin(origin, pathname, publicOrigin) {
  if (origin === publicOrigin) return 'public-hosting-origin';
  if (origin.includes('firebasevertexai.googleapis.com')) return 'firebase-ai-logic';
  if (origin.includes('firebaseappcheck.googleapis.com')) return 'firebase-app-check';
  if (
    origin.includes('recaptcha.net') ||
    origin.includes('recaptcha.google.com') ||
    (origin.includes('google.com') && pathname.includes('recaptcha')) ||
    origin.includes('gstatic.com')
  ) {
    return 'recaptcha-enterprise';
  }
  if (
    origin.includes('firebaseinstallations.googleapis.com') ||
    origin.includes('firebase.googleapis.com')
  ) {
    return 'firebase-sdk-management';
  }
  if (
    origin.includes('google-analytics.com') ||
    origin.includes('googletagmanager.com') ||
    origin.includes('analytics.google.com') ||
    origin.includes('doubleclick.net')
  ) {
    return 'analytics-or-tracking';
  }
  if (origin.includes('fonts.googleapis.com') || origin.includes('fonts.gstatic.com')) {
    return 'external-fonts';
  }
  return 'other-external';
}

function scanCanaries(text) {
  if (typeof text !== 'string' || !text) return [];
  const hits = [];
  for (const c of ALL_CANARIES) {
    if (c && text.includes(c)) hits.push(c);
  }
  return hits;
}

function sha256Hex(text) {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

async function auditPublicOrigin(targetUrl) {
  const baseUrl = new URL(targetUrl);
  const publicOrigin = baseUrl.origin;

  // 1. Direct HTTP connectivity, SPA rewrite, cache headers, and security headers
  const rootRes = await fetch(publicOrigin + '/', { redirect: 'manual' });
  const rootHtml = await rootRes.text();
  const rootHeaders = {
    'content-security-policy': rootRes.headers.get('content-security-policy'),
    'x-content-type-options': rootRes.headers.get('x-content-type-options'),
    'x-frame-options': rootRes.headers.get('x-frame-options'),
    'referrer-policy': rootRes.headers.get('referrer-policy'),
    'permissions-policy': rootRes.headers.get('permissions-policy'),
    'cache-control': rootRes.headers.get('cache-control'),
    'strict-transport-security': rootRes.headers.get('strict-transport-security'),
  };

  const spaRes = await fetch(publicOrigin + '/nonexistent-spa-check-g4', { redirect: 'manual' });
  const spaHtml = await spaRes.text();

  const csp = rootHeaders['content-security-policy'] ?? '';
  const cspChecks = {
    present: Boolean(csp),
    hasDefaultSrcSelf: csp.includes("default-src 'self'"),
    hasObjectSrcNone: csp.includes("object-src 'none'"),
    hasBaseUriSelf: csp.includes("base-uri 'self'"),
    hasFormActionSelf: csp.includes("form-action 'self'"),
    hasFrameAncestorsNone: csp.includes("frame-ancestors 'none'"),
    hasUpgradeInsecureRequests: csp.includes('upgrade-insecure-requests'),
    hasFirebaseVertexConnect: csp.includes('https://firebasevertexai.googleapis.com'),
    hasAppCheckConnect:
      csp.includes('https://firebaseappcheck.googleapis.com') &&
      csp.includes('https://content-firebaseappcheck.googleapis.com'),
    hasRecaptchaScriptAndFrame:
      csp.includes('https://www.google.com/recaptcha/') &&
      csp.includes('https://www.gstatic.com/recaptcha/') &&
      csp.includes('https://recaptcha.google.com/recaptcha/'),
    noUnsafeEval: !csp.includes('unsafe-eval'),
    noAnalyticsOrigins: !/google-analytics|googletagmanager|doubleclick/i.test(csp),
    noExternalFontOrigins: !/fonts\.googleapis|fonts\.gstatic/i.test(csp),
  };

  const securityHeaderChecks = {
    rootStatus200: rootRes.status === 200,
    spaStatus200: spaRes.status === 200,
    spaMatchesRootHtml: spaHtml === rootHtml,
    nosniff: rootHeaders['x-content-type-options'] === 'nosniff',
    frameDeny: rootHeaders['x-frame-options'] === 'DENY',
    strictOriginReferrer: rootHeaders['referrer-policy'] === 'strict-origin',
    permissionsPolicyPresent: Boolean(rootHeaders['permissions-policy']),
    htmlNoCache: (rootHeaders['cache-control'] ?? '').includes('no-cache'),
    hstsPresent: Boolean(rootHeaders['strict-transport-security']),
  };

  // 2. Fetch deployed assets referenced in index.html & audit production bundle (G4-11)
  const jsMatch = rootHtml.match(/src="(\/assets\/[^"]+\.js)"/);
  const cssMatch = rootHtml.match(/href="(\/assets\/[^"]+\.css)"/);
  const inlineScriptCount = (rootHtml.match(/<script(?![^>]*\bsrc=)[^>]*>/gi) ?? []).length;

  let bundleAudit = {
    jsAssetPath: jsMatch?.[1] ?? null,
    cssAssetPath: cssMatch?.[1] ?? null,
    inlineScriptCount,
  };

  if (jsMatch?.[1]) {
    const jsRes = await fetch(publicOrigin + jsMatch[1]);
    const jsText = await jsRes.text();
    bundleAudit = {
      ...bundleAudit,
      jsStatus: jsRes.status,
      jsBytes: Buffer.byteLength(jsText, 'utf8'),
      jsCacheControl: jsRes.headers.get('cache-control'),
      jsImmutableCache: (jsRes.headers.get('cache-control') ?? '').includes('immutable'),
      debugTokenEnvVoid0: jsText.includes('VITE_FIREBASE_APPCHECK_DEBUG_TOKEN:void 0'),
      debugTokenAssignmentCount: (jsText.match(/FIREBASE_APPCHECK_DEBUG_TOKEN\s*=(?!=)/g) ?? [])
        .length,
      e2eMockGlobalCount: (jsText.match(/__SECRETBRIDGE_E2E_MOCK__/g) ?? []).length,
      e2eMockEnvCount: (jsText.match(/VITE_E2E_MOCK/g) ?? []).length,
      testHarnessTextCount: (jsText.match(/TEST HARNESS/g) ?? []).length,
      grpcJsCount: (jsText.match(/@grpc\/grpc-js/g) ?? []).length,
      googleFontsCount: (jsText.match(/fonts\.googleapis\.com/g) ?? []).length,
      canaryHitsInBundle: scanCanaries(jsText).length,
    };
  }

  if (cssMatch?.[1]) {
    const cssRes = await fetch(publicOrigin + cssMatch[1]);
    const cssText = await cssRes.text();
    bundleAudit.cssStatus = cssRes.status;
    bundleAudit.cssBytes = Buffer.byteLength(cssText, 'utf8');
    bundleAudit.cssImmutableCache = (cssRes.headers.get('cache-control') ?? '').includes(
      'immutable',
    );
  }

  // 3. Isolated fresh Chrome CDP audit on public URL (G4-02, G4-11, CSP 0 violations, 0 cookies/storage)
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');

  const requests = [];
  const cspViolations = [];
  const consoleErrors = [];
  let appCheckDebugTokenConsoleCount = 0;

  await page.addInitScript(() => {
    window.__G4_CSP_VIOLATIONS__ = [];
    window.addEventListener('securitypolicyviolation', (ev) => {
      window.__G4_CSP_VIOLATIONS__.push({
        violatedDirective: ev.violatedDirective,
        effectiveDirective: ev.effectiveDirective,
        blockedURI: ev.blockedURI,
      });
    });
  });

  page.on('console', (msg) => {
    const text = msg.text();
    if (/Firebase App Check debug token/i.test(text)) {
      appCheckDebugTokenConsoleCount += 1;
      return;
    }
    if (/Content Security Policy/i.test(text)) {
      cspViolations.push({ source: 'console', message: text.slice(0, 240) });
    }
    if (msg.type() === 'error') {
      consoleErrors.push(text.slice(0, 240));
    }
  });

  cdp.on('Network.requestWillBeSent', (params) => {
    const info = redactUrl(params.request.url);
    const headerKeys = Object.keys(params.request.headers ?? {}).map((k) => k.toLowerCase());
    const body = params.request.postData ?? '';
    requests.push({
      method: params.request.method,
      origin: info.origin,
      pathname: info.pathname,
      category: classifyOrigin(info.origin, info.pathname, publicOrigin),
      queryParamNames: info.queryParamNames,
      hasPostData: Boolean(params.request.hasPostData),
      hasAppCheckHeader: headerKeys.includes('x-firebase-appcheck'),
      canaryHits: scanCanaries(params.request.url).length + scanCanaries(body).length,
    });
  });

  await page.goto(publicOrigin + '/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(3000);

  const domState = await page.evaluate(async () => {
    const h1 = document.querySelector('h1')?.textContent?.trim() ?? '';
    const analyzeDisabled =
      document.querySelector('button[data-testid="analyze-btn"]')?.hasAttribute('disabled') ??
      Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Analyze & Protect'),
      )?.disabled ??
      null;
    const timeoutSelect = document.querySelector('select');
    const timeoutDefault = timeoutSelect ? timeoutSelect.value : null;
    const cookies = document.cookie
      ? document.cookie.split(';').map((p) => p.trim().split('=')[0])
      : [];
    const idbs =
      'indexedDB' in window && typeof indexedDB.databases === 'function'
        ? (await indexedDB.databases()).map((d) => d.name)
        : [];
    const cachesKeys = 'caches' in window ? await caches.keys() : [];
    const swRegs =
      'serviceWorker' in navigator ? (await navigator.serviceWorker.getRegistrations()).length : 0;

    return {
      title: document.title,
      h1,
      analyzeDisabled,
      timeoutDefault,
      cspEvents: window.__G4_CSP_VIOLATIONS__ ?? [],
      localStorageCount: window.localStorage.length,
      sessionStorageCount: window.sessionStorage.length,
      documentCookieNames: cookies,
      indexedDBNames: idbs,
      cacheStorageNames: cachesKeys,
      serviceWorkerCount: swRegs,
      horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });

  const cdpCookies = (await cdp.send('Network.getAllCookies')).cookies.map((c) => ({
    name: c.name,
    domain: c.domain,
  }));

  await browser.close();

  const byCategory = {};
  for (const r of requests) {
    if (!byCategory[r.category]) {
      byCategory[r.category] = { count: 0, origins: new Set(), canaryHits: 0, appCheckHeaders: 0 };
    }
    byCategory[r.category].count += 1;
    byCategory[r.category].origins.add(r.origin);
    byCategory[r.category].canaryHits += r.canaryHits;
    if (r.hasAppCheckHeader) byCategory[r.category].appCheckHeaders += 1;
  }

  const categorySummary = Object.fromEntries(
    Object.entries(byCategory).map(([k, v]) => [
      k,
      {
        count: v.count,
        origins: Array.from(v.origins).sort(),
        canaryHits: v.canaryHits,
        appCheckHeaders: v.appCheckHeaders,
      },
    ]),
  );

  const preApprovalExternalRequests = requests.filter((r) => r.category !== 'public-hosting-origin');

  return {
    auditedAt: new Date().toISOString(),
    publicOrigin,
    rootHeaders,
    securityHeaderChecks,
    cspChecks,
    bundleAudit,
    cdpIsolatedPreApprovalAudit: {
      totalRequests: requests.length,
      preApprovalExternalRequestCount: preApprovalExternalRequests.length,
      categorySummary,
      appCheckDebugTokenConsoleCount,
      cspViolationsCount: cspViolations.length + domState.cspEvents.length,
      cspViolations: [...cspViolations, ...domState.cspEvents],
      consoleErrorsCount: consoleErrors.length,
      consoleErrors,
      cdpCookiesCount: cdpCookies.length,
      cdpCookies,
      domState,
    },
  };
}

function verifyReceiptAndDigests(receiptPath, promptFile, wireTextFile) {
  const receiptRaw = fs.readFileSync(receiptPath, 'utf8');
  const receipt = JSON.parse(receiptRaw);
  const receiptCanaries = scanCanaries(receiptRaw);

  const checks = receipt.checks ?? {};
  const checkKeys = Object.keys(checks);
  const validStates = new Set(['PASS', 'FAIL', 'NOT_EXECUTED', 'NOT_APPLICABLE']);
  const allCheckStatesValid =
    checkKeys.length === 5 &&
    checkKeys.every((k) => validStates.has(checks[k]?.status ?? checks[k]));

  const digestReport = {
    receiptApprovedDigest: receipt.approvedDigest ?? null,
    promptSha256: null,
    wireTextSha256: null,
    promptCanaryHits: null,
    wireTextCanaryHits: null,
    allDigestsMatch: null,
  };

  if (promptFile) {
    const promptText = fs.readFileSync(promptFile, 'utf8');
    digestReport.promptSha256 = sha256Hex(promptText);
    digestReport.promptCanaryHits = scanCanaries(promptText).length;
  }
  if (wireTextFile) {
    const wireText = fs.readFileSync(wireTextFile, 'utf8');
    digestReport.wireTextSha256 = sha256Hex(wireText);
    digestReport.wireTextCanaryHits = scanCanaries(wireText).length;
  }
  if (digestReport.promptSha256 && digestReport.receiptApprovedDigest) {
    digestReport.allDigestsMatch =
      digestReport.promptSha256 === digestReport.receiptApprovedDigest &&
      (!digestReport.wireTextSha256 || digestReport.wireTextSha256 === digestReport.promptSha256);
  }

  return {
    schemaVersion: receipt.schemaVersion ?? null,
    mode: receipt.mode ?? null,
    actualSource: receipt.actualSource ?? null,
    allCheckStatesValid,
    checks,
    counts: receipt.counts ?? null,
    receiptCanaryHits: receiptCanaries.length,
    digestReport,
  };
}

const args = parseArgs(process.argv.slice(2));
if (args.url) {
  const result = await auditPublicOrigin(args.url);
  console.log(JSON.stringify(result, null, 2));
} else if (args.verifyReceipt) {
  const result = verifyReceiptAndDigests(args.verifyReceipt, args.promptFile, args.wireTextFile);
  console.log(JSON.stringify(result, null, 2));
} else {
  console.error(
    'Usage: node scripts/audit-g4-public.mjs --url <https://...> | --verify-receipt <receipt.json> [--prompt-file <p.txt>] [--wire-text-file <w.txt>]',
  );
  process.exit(2);
}
