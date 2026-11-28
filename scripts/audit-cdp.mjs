/**
 * Independent Phase 3 Chrome DevTools Protocol (CDP) Security Audit Script (TASK 04, 05, 06, 07).
 *
 * Executes two strictly separated audit modes using fresh, isolated Chrome contexts
 * (NEVER reads or modifies the user's existing Chrome profile):
 *   - Mode 1 (Real Live App @ http://localhost:5173/):
 *       Tests real Firebase SDK 13.4.0 + App Check (ReCaptchaEnterpriseProvider) in an isolated
 *       Chrome context to verify cookie origin (_ga absence), external origins classification,
 *       and deep in-browser IndexedDB content scanning (firebase-app-check-database,
 *       firebase-heartbeat-database) without exposing any token or secret value.
 *   - Mode 2 (Full 12-Scenario Lifecycle Mocked Harness @ http://127.0.0.1:4175/):
 *       Verifies zero external origins, 7-state storage/cookie/cache/SW/IDB non-persistence,
 *       and independent Node.js `node:crypto` SHA-256 verification against UI logical prompt,
 *       SDK prompt, and Privacy Receipt `approvedDigest`.
 *
 * Redaction invariant: NEVER outputs API keys, App Check tokens, debug tokens, or raw values.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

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
  ]),
);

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

function classifyOrigin(origin, pathname) {
  if (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
    return 'local-dev-origin';
  }
  if (origin.includes('firebasevertexai.googleapis.com')) {
    return 'firebase-ai-logic';
  }
  if (origin.includes('firebaseappcheck.googleapis.com')) {
    return 'firebase-app-check';
  }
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

async function inspectAllStorageInPage(page, canaries) {
  return page.evaluate(async (canaryList) => {
    const matchCanaries = (str) => {
      if (typeof str !== 'string' || !str) return 0;
      let hits = 0;
      for (const c of canaryList) {
        if (c && str.includes(c)) hits += 1;
      }
      return hits;
    };

    const localStorageKeys = Object.keys(window.localStorage);
    let localStorageCanaryHits = 0;
    for (const k of localStorageKeys) {
      localStorageCanaryHits +=
        matchCanaries(k) + matchCanaries(window.localStorage.getItem(k) ?? '');
    }

    const sessionStorageKeys = Object.keys(window.sessionStorage);
    let sessionStorageCanaryHits = 0;
    for (const k of sessionStorageKeys) {
      sessionStorageCanaryHits +=
        matchCanaries(k) + matchCanaries(window.sessionStorage.getItem(k) ?? '');
    }

    const documentCookieNames = document.cookie
      ? document.cookie.split(';').map((pair) => pair.trim().split('=')[0])
      : [];
    const documentCookieCanaryHits = matchCanaries(document.cookie);

    const cacheNames = 'caches' in window ? await caches.keys() : [];
    let cacheCanaryHits = 0;
    const cacheEntryCounts = {};
    if ('caches' in window) {
      for (const name of cacheNames) {
        const cache = await caches.open(name);
        const reqs = await cache.keys();
        cacheEntryCounts[name] = reqs.length;
        for (const r of reqs) {
          cacheCanaryHits += matchCanaries(r.url);
        }
      }
    }

    const swRegs =
      'serviceWorker' in navigator
        ? (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope)
        : [];

    const storageBucketsSupported = 'storageBuckets' in navigator;
    let storageBucketNames = [];
    if (storageBucketsSupported && typeof navigator.storageBuckets.keys === 'function') {
      try {
        storageBucketNames = await navigator.storageBuckets.keys();
      } catch {
        storageBucketNames = ['error-reading-buckets'];
      }
    }

    const idbReport = [];
    if ('indexedDB' in window && typeof indexedDB.databases === 'function') {
      const dbs = await indexedDB.databases();
      for (const dbInfo of dbs) {
        if (!dbInfo.name) continue;
        const dbSummary = await new Promise((resolve) => {
          const req = indexedDB.open(dbInfo.name);
          req.onerror = () =>
            resolve({ name: dbInfo.name, error: 'open-failed', stores: [], canaryHits: 0 });
          req.onsuccess = async () => {
            const db = req.result;
            const storeNames = Array.from(db.objectStoreNames);
            const stores = [];
            let totalCanaryHits = 0;
            for (const storeName of storeNames) {
              const storeSummary = await new Promise((resStore) => {
                try {
                  const tx = db.transaction(storeName, 'readonly');
                  const store = tx.objectStore(storeName);
                  const cursorReq = store.openCursor();
                  let recordCount = 0;
                  let storeCanaryHits = 0;
                  const topLevelFields = new Set();
                  cursorReq.onsuccess = () => {
                    const cursor = cursorReq.result;
                    if (!cursor) {
                      resStore({
                        storeName,
                        recordCount,
                        schemaFields: Array.from(topLevelFields).sort(),
                        canaryHits: storeCanaryHits,
                      });
                      return;
                    }
                    recordCount += 1;
                    const keyStr =
                      typeof cursor.key === 'string' ? cursor.key : JSON.stringify(cursor.key);
                    const val = cursor.value;
                    if (val && typeof val === 'object' && !Array.isArray(val)) {
                      for (const fk of Object.keys(val)) {
                        topLevelFields.add(fk);
                      }
                    }
                    let valStr = '';
                    try {
                      valStr = typeof val === 'string' ? val : JSON.stringify(val);
                    } catch {
                      valStr = String(val);
                    }
                    storeCanaryHits += matchCanaries(keyStr) + matchCanaries(valStr);
                    cursor.continue();
                  };
                  cursorReq.onerror = () =>
                    resStore({ storeName, recordCount: -1, schemaFields: [], canaryHits: 0 });
                } catch {
                  resStore({ storeName, recordCount: -1, schemaFields: [], canaryHits: 0 });
                }
              });
              totalCanaryHits += storeSummary.canaryHits;
              stores.push(storeSummary);
            }
            db.close();
            resolve({
              name: dbInfo.name,
              version: dbInfo.version,
              stores,
              canaryHits: totalCanaryHits,
            });
          };
        });
        idbReport.push(dbSummary);
      }
    }

    return {
      localStorage: {
        count: localStorageKeys.length,
        keys: localStorageKeys,
        canaryHits: localStorageCanaryHits,
      },
      sessionStorage: {
        count: sessionStorageKeys.length,
        keys: sessionStorageKeys,
        canaryHits: sessionStorageCanaryHits,
      },
      documentCookie: {
        count: documentCookieNames.length,
        names: documentCookieNames,
        canaryHits: documentCookieCanaryHits,
      },
      cacheStorage: {
        count: cacheNames.length,
        names: cacheNames,
        entryCounts: cacheEntryCounts,
        canaryHits: cacheCanaryHits,
      },
      serviceWorkers: { count: swRegs.length, scopes: swRegs },
      storageBuckets: { supported: storageBucketsSupported, names: storageBucketNames },
      indexedDB: idbReport,
    };
  }, canaries);
}

async function runMode1RealLiveApp() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');

  const requests = [];
  const setCookieEvents = [];
  let appCheckDebugTokenConsoleCount = 0;

  // Count any App Check debug token console emissions without ever recording/printing the text
  page.on('console', (msg) => {
    if (/Firebase App Check debug token/i.test(msg.text())) {
      appCheckDebugTokenConsoleCount += 1;
    }
  });

  cdp.on('Network.requestWillBeSent', (params) => {
    const info = redactUrl(params.request.url);
    const body = params.request.postData ?? '';
    let canaryHits = 0;
    for (const c of ALL_CANARIES) {
      if (c && (params.request.url.includes(c) || body.includes(c))) {
        canaryHits += 1;
      }
    }
    requests.push({
      method: params.request.method,
      origin: info.origin,
      pathname: info.pathname,
      category: classifyOrigin(info.origin, info.pathname),
      queryParamNames: info.queryParamNames,
      hasPostData: Boolean(params.request.hasPostData),
      canaryHits,
    });
  });

  cdp.on('Network.responseReceivedExtraInfo', (params) => {
    const headers = params.headers ?? {};
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === 'set-cookie') {
        const lines = String(v).split('\n');
        for (const line of lines) {
          const name = line.split('=')[0]?.trim();
          if (name) {
            setCookieEvents.push({
              cookieName: name,
              hasSecure: /;\s*secure/i.test(line),
              hasHttpOnly: /;\s*httponly/i.test(line),
              sameSite: (line.match(/;\s*samesite=([^;]+)/i)?.[1] ?? 'unspecified').trim(),
            });
          }
        }
      }
    }
  });

  const cookiesBeforeNav = (await cdp.send('Network.getAllCookies')).cookies.map((c) => ({
    name: c.name,
    domain: c.domain,
    path: c.path,
  }));

  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(5000);

  const cookiesAfterLoad = (await cdp.send('Network.getAllCookies')).cookies.map((c) => ({
    name: c.name,
    domain: c.domain,
    path: c.path,
  }));

  const storageAfterLoad = await inspectAllStorageInPage(page, ALL_CANARIES);

  await page.getByRole('button', { name: 'Clear Session' }).click();
  await page.waitForTimeout(1500);

  const cookiesAfterClear = (await cdp.send('Network.getAllCookies')).cookies.map((c) => ({
    name: c.name,
    domain: c.domain,
    path: c.path,
  }));
  const storageAfterClear = await inspectAllStorageInPage(page, ALL_CANARIES);

  await browser.close();

  const byCategory = {};
  for (const r of requests) {
    if (!byCategory[r.category]) {
      byCategory[r.category] = { count: 0, origins: new Set(), canaryHits: 0 };
    }
    byCategory[r.category].count += 1;
    byCategory[r.category].origins.add(r.origin);
    byCategory[r.category].canaryHits += r.canaryHits;
  }
  const categorySummary = Object.fromEntries(
    Object.entries(byCategory).map(([k, v]) => [
      k,
      { count: v.count, origins: Array.from(v.origins).sort(), canaryHits: v.canaryHits },
    ]),
  );

  return {
    targetUrl: 'http://localhost:5173/',
    isolatedProfile: true,
    cookiesBeforeNav,
    cookiesAfterLoad,
    cookiesAfterClear,
    localhostCookiesAfterLoad: cookiesAfterLoad.filter(
      (c) => c.domain === 'localhost' || c.domain === '127.0.0.1',
    ),
    gaCookiesAnywhere: cookiesAfterLoad.filter((c) => c.name.startsWith('_ga')),
    setCookieEvents,
    appCheckDebugTokenConsoleCount,
    totalRequests: requests.length,
    categorySummary,
    totalCanaryHitsInRequests: requests.reduce((acc, r) => acc + r.canaryHits, 0),
    storageAfterLoad,
    storageAfterClear,
  };
}

async function runMode2LifecycleMockAudit() {
  const prevEnv = process.env.VITE_E2E_MOCK;
  process.env.VITE_E2E_MOCK = '1';
  const server = await createServer({
    root: process.cwd(),
    server: { host: '127.0.0.1', port: 4175, strictPort: true },
    logLevel: 'silent',
  });
  await server.listen();

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');

  const externalReqs = [];
  cdp.on('Network.requestWillBeSent', (params) => {
    const info = redactUrl(params.request.url);
    if (info.origin !== 'http://127.0.0.1:4175' && !params.request.url.startsWith('data:')) {
      externalReqs.push({ origin: info.origin, pathname: info.pathname });
    }
  });

  await page.addInitScript(() => {
    const sentPrompts = [];
    window.__AUDIT_SENT_PROMPTS__ = sentPrompts;
    window.__AUDIT_CLOUD_FAIL__ = false;
    window.__SECRETBRIDGE_E2E_MOCK__ = {
      availability: 'available',
      semanticModel: {
        async initializeDeviceModel(cb) {
          cb?.(1);
        },
        async generateContentStream() {
          const jsonText = JSON.stringify({
            items: [
              'Morgan Example',
              'Northstar Fiction Ltd.',
              'morgan@example.invalid',
              '$8,500',
              'SB-CANARY-7719',
            ],
          });
          async function* stream() {
            yield { text: () => jsonText };
          }
          return {
            stream: stream(),
            response: Promise.resolve({ text: () => jsonText, inferenceSource: 'on_device' }),
          };
        },
      },
      localRetryModel: {
        async generateContentStream() {
          const text = 'Could you please reply tomorrow?';
          async function* stream() {
            yield { text: () => text };
          }
          return {
            stream: stream(),
            response: Promise.resolve({ text: () => text, inferenceSource: 'on_device' }),
          };
        },
      },
      cloudModel: {
        async generateContent(prompt) {
          sentPrompts.push(prompt);
          if (window.__AUDIT_CLOUD_FAIL__) {
            throw new Error('Offline network error');
          }
          const tokens = Array.from(new Set(prompt.match(/\[\[SB_[A-Z0-9]+_[A-Z]+_\d+\]\]/g) ?? []));
          return {
            response: {
              text: () => `Draft ready for ${tokens.join(', ')}.`,
              inferenceSource: 'in_cloud',
            },
          };
        },
      },
    };
  });

  const stageStorage = {};
  await page.goto('http://127.0.0.1:4175/', { waitUntil: 'networkidle' });
  stageStorage.initial = await inspectAllStorageInPage(page, ALL_CANARIES);

  await page.getByRole('button', { name: 'Enable Local AI' }).click();
  await page.getByRole('button', { name: 'Analyze & Protect' }).click();
  await page.locator('#sanitized-payload').waitFor();
  stageStorage.afterLocalAnalysis = await inspectAllStorageInPage(page, ALL_CANARIES);

  const uiLogicalPrompt = await page
    .getByLabel('Exact logical prompt to send to cloud')
    .innerText();
  const independentUiSha256 = createHash('sha256')
    .update(Buffer.from(uiLogicalPrompt, 'utf8'))
    .digest('hex');

  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();
  await page.locator('#step-3-restore').getByText('Restored Locally').waitFor();
  stageStorage.afterCloudSuccessAndRestore = await inspectAllStorageInPage(page, ALL_CANARIES);

  const sentPrompts = await page.evaluate(() => window.__AUDIT_SENT_PROMPTS__);
  const sdkPrompt = sentPrompts[0];
  const independentSdkSha256 = createHash('sha256')
    .update(Buffer.from(sdkPrompt, 'utf8'))
    .digest('hex');

  await page.locator('#privacy-receipt').getByText(/Technical Verification Details/i).click();
  const receiptDigestText = (
    await page.locator('#privacy-receipt .digest-code').innerText()
  ).trim();

  await page.evaluate(() => {
    window.__AUDIT_CLOUD_FAIL__ = true;
  });
  await page.getByRole('button', { name: 'Analyze & Protect' }).click();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();
  await page.locator('#privacy-receipt').getByText('✕ Failed', { exact: true }).waitFor();
  stageStorage.afterCloudFailure = await inspectAllStorageInPage(page, ALL_CANARIES);

  await page.getByRole('button', { name: /Local-Only Mode/i }).click();
  await page.getByRole('button', { name: 'Use Local AI Only' }).click();
  await page.getByText('Local-Only Response (Zero Cloud Requests)').waitFor();
  stageStorage.afterLocalOnly = await inspectAllStorageInPage(page, ALL_CANARIES);

  await page.getByRole('button', { name: 'Clear Session' }).click();
  await page.locator('#privacy-receipt').getByText('No Run Recorded').waitFor();
  stageStorage.afterClearSession = await inspectAllStorageInPage(page, ALL_CANARIES);

  const allCookies = (await cdp.send('Network.getAllCookies')).cookies;

  await browser.close();
  await server.close();
  if (prevEnv === undefined) delete process.env.VITE_E2E_MOCK;
  else process.env.VITE_E2E_MOCK = prevEnv;

  return {
    mockedHarness: true,
    externalRequestCount: externalReqs.length,
    externalReqs,
    totalCookies: allCookies.length,
    digestVerification: {
      uiMatchesSdkVerbatim: uiLogicalPrompt === sdkPrompt,
      independentUiSha256,
      independentSdkSha256,
      receiptApprovedDigest: receiptDigestText,
      allThreeMatch:
        independentUiSha256 === independentSdkSha256 &&
        independentSdkSha256 === receiptDigestText,
    },
    stageStorageSummary: Object.fromEntries(
      Object.entries(stageStorage).map(([stage, s]) => [
        stage,
        {
          localStorageCount: s.localStorage.count,
          sessionStorageCount: s.sessionStorage.count,
          cookieCount: s.documentCookie.count,
          cacheCount: s.cacheStorage.count,
          swCount: s.serviceWorkers.count,
          storageBucketsSupported: s.storageBuckets.supported,
          storageBucketsCount: s.storageBuckets.names.length,
          idbCount: s.indexedDB.length,
          totalCanaryHits:
            s.localStorage.canaryHits +
            s.sessionStorage.canaryHits +
            s.documentCookie.canaryHits +
            s.cacheStorage.canaryHits +
            s.indexedDB.reduce((a, d) => a + d.canaryHits, 0),
        },
      ]),
    ),
  };
}

const mode1 = await runMode1RealLiveApp();
const mode2 = await runMode2LifecycleMockAudit();
console.log(JSON.stringify({ mode1RealLiveApp: mode1, mode2LifecycleMock: mode2 }, null, 2));
