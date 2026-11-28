/**
 * Phase 2 / 2.1 Automated Playwright E2E Tests (Mocked SDK Test Harness — Explicitly Marked).
 * Runs ONLY against `VITE_E2E_MOCK=1` Vite test server; never cited as real Chrome AI evidence.
 */
import { expect, test, type Page } from '@playwright/test';

interface MockScenarioConfig {
  availability?: 'available' | 'unavailable' | 'unsupported-api';
  semanticItems?: string[];
  semanticDelayMs?: number;
  localOnlyText?: string;
  cloudDelayMs?: number;
  cloudTransform?: 'echo-tokens' | 'alter-token' | 'xss-and-broken-token';
  cloudShouldFail?: boolean;
  cloudFailMessage?: string;
}

async function installMockHarness(page: Page, config: MockScenarioConfig = {}) {
  await page.addInitScript((cfg) => {
    const sentCloudPrompts: string[] = [];
    const resolveQueue: Array<() => void> = [];

    (window as unknown as Record<string, unknown>).__E2E_SENT_CLOUD_PROMPTS__ = sentCloudPrompts;
    (window as unknown as Record<string, unknown>).__E2E_SETTLE_ALL__ = () => {
      while (resolveQueue.length > 0) {
        resolveQueue.shift()?.();
      }
    };

    const items = cfg.semanticItems ?? [
      'Morgan Example',
      'Northstar Fiction Ltd.',
      'morgan@example.invalid',
      '$8,500',
      'SB-CANARY-7719',
    ];

    const semanticModel = {
      async initializeDeviceModel(onProgress?: (p: number) => void) {
        onProgress?.(1);
      },
      async generateContentStream() {
        const jsonText = JSON.stringify({ items });
        if (cfg.semanticDelayMs && cfg.semanticDelayMs > 0) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, cfg.semanticDelayMs);
            resolveQueue.push(() => {
              clearTimeout(timer);
              resolve();
            });
          });
        }
        async function* makeStream() {
          yield { text: () => jsonText };
        }
        return {
          stream: makeStream(),
          response: Promise.resolve({
            text: () => jsonText,
            inferenceSource: 'on_device',
          }),
        };
      },
    };

    const localRetryModel = {
      async generateContentStream() {
        const out = cfg.localOnlyText ?? 'Could you please reply by tomorrow? Thank you.';
        async function* makeStream() {
          yield { text: () => out };
        }
        return {
          stream: makeStream(),
          response: Promise.resolve({
            text: () => out,
            inferenceSource: 'on_device',
          }),
        };
      },
    };

    const cloudModel = {
      async generateContent(prompt: string) {
        sentCloudPrompts.push(prompt);
        if (cfg.cloudDelayMs && cfg.cloudDelayMs > 0) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, cfg.cloudDelayMs);
            resolveQueue.push(() => {
              clearTimeout(timer);
              resolve();
            });
          });
        }
        if (cfg.cloudShouldFail) {
          throw new Error(cfg.cloudFailMessage ?? 'Simulated cloud outage / offline network failure');
        }
        const tokens = prompt.match(/\[\[SB_[A-Z0-9]+_[A-Z]+_\d+\]\]/g) ?? [];
        const uniqueTokens = Array.from(new Set(tokens));
        let answer = `Polite reminder drafted using tokens: ${uniqueTokens.join(', ')}.`;
        if (cfg.cloudTransform === 'alter-token') {
          answer = `Polite reminder with altered token [[SB_FAKE_99]] and ${uniqueTokens[0] ?? ''}.`;
        } else if (cfg.cloudTransform === 'xss-and-broken-token') {
          const broken = (uniqueTokens[0] ?? '[[SB_FAKE_EMAIL_1]]').slice(0, -1);
          answer = `<img src=x onerror="window.__XSS_PWNED__=true"><script>window.__XSS_PWNED__=true</script> Contact ${uniqueTokens[0] ?? ''} broken:${broken}`;
        }
        return {
          response: {
            text: () => answer,
            inferenceSource: 'in_cloud',
          },
        };
      },
    };

    (window as unknown as Record<string, unknown>).__SECRETBRIDGE_E2E_MOCK__ = {
      availability: cfg.availability ?? 'available',
      semanticModel,
      localRetryModel,
      cloudModel,
    };
  }, config);
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected during ${contextLabel}: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`,
  ).toBeLessThanOrEqual(metrics.clientWidth);
}

test.describe('SecretBridge Phase 2.1 E2E (Mocked SDK Test Harness)', () => {
  test('1. Happy path: Invoice Reminder -> Protect -> Collaborate -> Restore -> Privacy Receipt -> Clear Session', async ({
    page,
  }) => {
    await installMockHarness(page);
    await page.goto('/');

    // Product title, Hero brand copy & explicit mocked test harness banner
    await expect(page).toHaveTitle('SecretBridge — Privacy-first Hybrid Intelligence');
    await expect(page.getByRole('heading', { name: 'Powerful AI. Less disclosure.' })).toBeVisible();
    await expect(page.getByText(/TEST HARNESS \(MOCKED SDK/i)).toBeVisible();

    // Unexecuted initial state MUST NOT display ✓ Restored Locally or Verified
    await expect(page.locator('#step-3-restore')).toContainText('Waiting for Cloud Response');
    await expect(page.locator('#step-3-restore')).not.toContainText('Restored Locally');
    await expect(page.locator('#privacy-receipt')).toContainText('No Run Recorded');

    // Enable Local AI
    await page.getByRole('button', { name: 'Enable Local AI' }).click();
    await expect(page.getByRole('button', { name: /Local AI Ready/i })).toBeVisible();

    // STEP 1: Analyze & Protect on Invoice Reminder fixture
    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await expect(page.getByText(/Detected Sensitive Information \(5\)/)).toBeVisible();
    await expect(page.getByLabel('Original input with sensitive spans highlighted')).toContainText(
      'Morgan Example',
    );
    await expect(
      page.getByRole('button', { name: /Continue to Payload Review/i }),
    ).toBeVisible();

    // STEP 2: Trust Boundary shows Not Approved before check; S3 passes
    await expect(page.locator('#step-2-collaborate')).toContainText('Not Approved');
    await expect(
      page.getByText(/S3 Pre-Send Leakage Check Passed \(0 Known Sensitive Values Detected\)/),
    ).toBeVisible();
    const approveCheckbox = page.getByRole('checkbox');
    await expect(approveCheckbox).toBeEnabled();
    await approveCheckbox.check();

    const sendBtn = page.getByRole('button', { name: 'Approve & Send to Cloud' });
    await expect(sendBtn).toBeEnabled();
    await sendBtn.click();

    // Verify cloud received ZERO raw canaries
    const sentPrompts = await page.evaluate(
      () => (window as unknown as { __E2E_SENT_CLOUD_PROMPTS__: string[] }).__E2E_SENT_CLOUD_PROMPTS__,
    );
    expect(sentPrompts).toHaveLength(1);
    for (const secret of [
      'Morgan Example',
      'Northstar Fiction Ltd.',
      'morgan@example.invalid',
      '$8,500',
      'SB-CANARY-7719',
    ]) {
      expect(sentPrompts[0]).not.toContain(secret);
    }

    // STEP 3: Restored locally + Copy Completed Response clipboard notice
    await expect(page.locator('#step-3-restore')).toContainText('Restored Locally');
    const restoredSurface = page.getByLabel(
      'Locally restored response with restored values highlighted',
    );
    await expect(restoredSurface).toContainText('Morgan Example');
    await expect(restoredSurface).toContainText('SB-CANARY-7719');

    await page.getByRole('button', { name: 'Copy Completed Response' }).click();
    await expect(
      page.getByText(/Clear Session clears in-app memory only and does not erase copies outside SecretBridge/i),
    ).toBeVisible();

    // Privacy Receipt shows cohesive executive metrics and zero raw secrets
    const receiptSection = page.locator('#privacy-receipt');
    await expect(receiptSection).toContainText('IN_CLOUD');
    await expect(receiptSection).toContainText('Verified (Single-Use Bound)');
    await expect(receiptSection).not.toContainText('SB-CANARY-7719');
    await expect(receiptSection).not.toContainText('morgan@example.invalid');

    // Clear Session wipes all sensitive state AND resets STEP 3 badge (TASK 09 regression check!)
    await page.getByRole('button', { name: 'Clear Session' }).click();
    await expect(page.locator('#private-input')).toHaveValue('');
    await expect(page.getByText(/Detected Sensitive Information \(0\)/)).toBeVisible();
    await expect(page.locator('#step-3-restore')).toContainText('Waiting for Cloud Response');
    await expect(page.locator('#step-3-restore')).not.toContainText('Restored Locally');
    await expect(page.locator('#privacy-receipt')).toContainText('No Run Recorded');
  });

  test('2. S3 Leakage Block & Approval Invalidation on Edit', async ({ page }) => {
    await installMockHarness(page);
    await page.goto('/');

    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await expect(page.getByText(/Detected Sensitive Information \(5\)/)).toBeVisible();

    const checkbox = page.getByRole('checkbox');
    await checkbox.check();
    await expect(checkbox).toBeChecked();

    const sanitizedArea = page.locator('#sanitized-payload');
    const originalDraft = await sanitizedArea.inputValue();
    await sanitizedArea.fill(`${originalDraft} Please respond soon.`);
    await expect(page.getByText('Revision #2', { exact: true })).toBeVisible();
    await expect(checkbox).not.toBeChecked();

    // Re-introduce known sensitive value -> S3 MUST block checkbox, gateway status, and Approve & Send
    await sanitizedArea.fill(`${originalDraft} cc morgan@example.invalid`);
    await expect(page.getByText(/S3 Pre-Send Leakage Check Blocked/i)).toBeVisible();
    await expect(page.locator('#step-2-collaborate')).toContainText('Blocked');
    await expect(checkbox).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Approve & Send to Cloud' })).toBeDisabled();

    const sentPrompts = await page.evaluate(
      () => (window as unknown as { __E2E_SENT_CLOUD_PROMPTS__: string[] }).__E2E_SENT_CLOUD_PROMPTS__,
    );
    expect(sentPrompts).toHaveLength(0);
  });

  test('3. Unresolved AI Proposal Blocks Cloud Approval Until Manually Resolved', async ({
    page,
  }) => {
    await installMockHarness(page, {
      semanticItems: ['Morgan Example', 'Hallucinated Unknown Name'],
    });
    await page.goto('/');

    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await expect(page.getByText(/Manual Resolution Required \(1 pending/i)).toBeVisible();
    await expect(page.locator('#step-1-protect')).toContainText('Review Needed (Cloud Blocked)');
    await expect(page.getByRole('checkbox')).toBeDisabled();

    await page.getByRole('button', { name: 'Dismiss as False Positive' }).click();
    await expect(page.getByRole('checkbox')).toBeEnabled();
  });

  test('4. Local Cancel (APP_DISCARDED) activates Lingering Lock and blocks overlapping runs until settled', async ({
    page,
  }) => {
    await installMockHarness(page, { semanticDelayMs: 60_000 });
    await page.goto('/');

    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await expect(page.getByRole('button', { name: 'Cancel (App Discard)' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel (App Discard)' }).click();

    await expect(page.getByText(/Local analysis cancelled \(APP_DISCARDED/i)).toBeVisible();
    await expect(page.locator('#step-1-protect')).toContainText('Cancelled');
    await expect(page.getByText(/On-Device Session Lock Active \(Lingering\)/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Analyze & Protect' })).toBeDisabled();

    await page.evaluate(() =>
      (window as unknown as { __E2E_SETTLE_ALL__: () => void }).__E2E_SETTLE_ALL__(),
    );
    await expect(page.getByText('Engine: idle')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Analyze & Protect' })).toBeEnabled();
  });

  test('5. Local Timeout fails closed with TIMEOUT and zero cloud fallback', async ({ page }) => {
    await installMockHarness(page, { semanticDelayMs: 60_000 });
    await page.goto('/');

    // Open P1 Advanced Settings to select 15s timeout
    await page.getByText(/Advanced Settings \(Timeout/i).click();
    await page.getByLabel('Local inference timeout').selectOption('15000');
    await page.getByRole('button', { name: 'Analyze & Protect' }).click();

    await expect(page.getByText(/\[TIMEOUT\]/i)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#privacy-receipt')).toContainText('Timed Out');
    const sentPrompts = await page.evaluate(
      () => (window as unknown as { __E2E_SENT_CLOUD_PROMPTS__: string[] }).__E2E_SENT_CLOUD_PROMPTS__,
    );
    expect(sentPrompts).toHaveLength(0);
  });

  test('6. Cloud Cancel (TRANSPORT_ABORTED) discards late cloud response and updates STEP 3 status', async ({
    page,
  }) => {
    await installMockHarness(page, { cloudDelayMs: 60_000 });
    await page.goto('/');

    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();

    const cancelCloudBtn = page.getByRole('button', {
      name: 'Cancel Cloud Request (Transport Abort)',
    });
    await expect(cancelCloudBtn).toBeVisible();
    await cancelCloudBtn.click();

    await page.evaluate(() =>
      (window as unknown as { __E2E_SETTLE_ALL__: () => void }).__E2E_SETTLE_ALL__(),
    );
    await expect(page.getByText(/\[TRANSPORT_ABORTED\]/i)).toBeVisible();
    await expect(page.locator('#step-3-restore')).toContainText('Cancelled');
    await expect(
      page.getByLabel('Locally restored response with restored values highlighted'),
    ).toHaveCount(0);
  });

  test('7. Unsupported On-Device Environment shows clear guidance and blocks cloud auto-forwarding', async ({
    page,
  }) => {
    await installMockHarness(page, { availability: 'unavailable' });
    await page.goto('/');

    await expect(
      page.getByText(/On-Device AI Unavailable in This Browser \(unavailable\)/i),
    ).toBeVisible();
    await expect(
      page.getByText(/will NOT automatically send your raw input to cloud AI/i),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Analyze & Protect' })).toBeDisabled();
  });

  test('8. Local-Only Mode runs strictly on-device and displays N/A for cloud receipt fields', async ({
    page,
  }) => {
    await installMockHarness(page);
    await page.goto('/');

    await page.getByRole('button', { name: /Local-Only Mode/i }).click();
    await page.getByRole('button', { name: 'Use Local AI Only' }).click();

    await expect(page.getByText('Local-Only Response (Zero Cloud Requests)')).toBeVisible();
    await expect(page.getByText('Could you please reply by tomorrow? Thank you.')).toBeVisible();

    const receiptSection = page.locator('#privacy-receipt');
    await expect(receiptSection).toContainText('ON_DEVICE');
    await expect(receiptSection).toContainText('N/A (Local-Only)');
    await expect(receiptSection).toContainText('N/A (NOT_APPLICABLE)');
    await expect(receiptSection).not.toContainText('Verified (Single-Use Bound)');
    await expect(receiptSection).not.toContainText('Checked — 0 Known Values Remaining (PASS)');

    const sentPrompts = await page.evaluate(
      () => (window as unknown as { __E2E_SENT_CLOUD_PROMPTS__: string[] }).__E2E_SENT_CLOUD_PROMPTS__,
    );
    expect(sentPrompts).toHaveLength(0);
  });

  test('9. Synchronized hover & focus highlight between Cloud Response token and Restored Response value + anomaly badge', async ({
    page,
  }) => {
    await installMockHarness(page, { cloudTransform: 'alter-token' });
    await page.goto('/');

    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();

    // Altered token triggers Review Required badge & warning
    await expect(page.locator('#step-3-restore')).toContainText('Review Required');
    await expect(page.getByText(/Placeholder Anomaly Detected/i)).toBeVisible();

    // Focus paired token in Cloud Response -> matching Restored Response element receives active class
    const cloudToken = page.locator('#step-3-restore .hl-cloud-token').first();
    const pairId = await cloudToken.getAttribute('data-pair-id');
    expect(pairId).toBeTruthy();

    await cloudToken.focus();
    const linkedRestored = page.locator(`#step-3-restore .hl-restored[data-pair-id="${pairId}"]`);
    await expect(linkedRestored).toHaveClass(/hl-pair-active/);
  });

  test('10. Responsive zero-horizontal-overflow check across 319px-1920px, all states & ultra-long strings', async ({
    page,
  }) => {
    const viewports = [
      { width: 319, height: 680 },
      { width: 320, height: 680 },
      { width: 375, height: 812 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ];

    const ultraLongEmail = 'super.extremely.long.synthetic.identifier.contact.address@northstar-enterprise-subdomain.example.invalid';
    await installMockHarness(page, {
      semanticItems: ['Morgan Example', ultraLongEmail, 'SB-CANARY-7719998877665544332211'],
    });
    await page.goto('/');

    // 1. Initial state across all 8 viewports
    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await assertNoHorizontalOverflow(page, `initial @ ${vp.width}px`);
    }

    // Load ultra-long unbroken input and run full workflow
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('#private-input').fill(
      `Contact Morgan Example at ${ultraLongEmail} regarding reference SB-CANARY-7719998877665544332211.`,
    );
    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await expect(page.getByText(/Detected Sensitive Information \(3\)/)).toBeVisible();

    // 2. Analyzed state at narrowest & wide viewports
    for (const width of [319, 320, 375, 768, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page, `analyzed + long string @ ${width}px`);
    }

    // 3. S3-blocked state at 319px
    await page.setViewportSize({ width: 319, height: 680 });
    const sanitizedArea = page.locator('#sanitized-payload');
    const cleanDraft = await sanitizedArea.inputValue();
    await sanitizedArea.fill(`${cleanDraft} ${ultraLongEmail}`);
    await expect(page.getByText(/S3 Pre-Send Leakage Check Blocked/i)).toBeVisible();
    await assertNoHorizontalOverflow(page, 'S3-blocked @ 319px');

    // Restore clean draft, approve, send, expand Technical Verification Details
    await sanitizedArea.fill(cleanDraft);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();
    await expect(page.locator('#step-3-restore')).toContainText('Restored Locally');

    await page
      .getByText(/Technical Verification Details \(SHA-256 Digest/i)
      .click();

    // 4. Restored + Technical Details Expanded across all 8 viewports
    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await assertNoHorizontalOverflow(page, `restored + details expanded @ ${vp.width}px`);
    }
  });

  test('11. Phase 3 Aux Network Audit (Mocked Harness): zero external origins across full workflow & Clear Session', async ({
    page,
  }) => {
    const externalRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('http://127.0.0.1:4174/') && !url.startsWith('data:') && !url.startsWith('blob:')) {
        externalRequests.push(url);
      }
    });

    await installMockHarness(page);
    await page.goto('/');

    // Run Local-Only, then Hybrid Invoice workflow, S3 leak block, approved send, and Clear Session
    await page.getByRole('button', { name: /Local-Only Mode/i }).click();
    await page.getByRole('button', { name: 'Use Local AI Only' }).click();
    await expect(page.getByText('Local-Only Response (Zero Cloud Requests)')).toBeVisible();

    await page.getByRole('button', { name: /Invoice Reminder/i }).click();
    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await expect(page.getByText(/Detected Sensitive Information \(5\)/)).toBeVisible();

    const sanitizedArea = page.locator('#sanitized-payload');
    const clean = await sanitizedArea.inputValue();
    await sanitizedArea.fill(`${clean} morgan@example.invalid`);
    await expect(page.getByText(/S3 Pre-Send Leakage Check Blocked/i)).toBeVisible();

    await sanitizedArea.fill(clean);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();
    await expect(page.locator('#step-3-restore')).toContainText('Restored Locally');

    await page.getByRole('button', { name: 'Clear Session' }).click();
    await expect(page.locator('#privacy-receipt')).toContainText('No Run Recorded');

    // Note: Confirms zero external UI/font/CDN/analytics traffic in mocked harness;
    // does NOT substitute for real Firebase/App Check DevTools Network audit (G3-06).
    expect(externalRequests).toEqual([]);
  });

  test('12. Phase 3 Storage & Session Audit: zero LocalStorage/SessionStorage/Cookies/Cache/IndexedDB persistence & clean reload', async ({
    page,
  }) => {
    await installMockHarness(page);
    await page.goto('/');

    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();
    await expect(page.locator('#step-3-restore')).toContainText('Restored Locally');

    const storageDuringSession = await page.evaluate(async () => {
      const cacheKeys = 'caches' in window ? await caches.keys() : [];
      const idbDbs =
        'indexedDB' in window && typeof indexedDB.databases === 'function'
          ? (await indexedDB.databases()).map((d) => d.name ?? '')
          : [];
      return {
        localStorageLen: window.localStorage.length,
        sessionStorageLen: window.sessionStorage.length,
        cookie: document.cookie,
        cacheKeys,
        idbDbs,
      };
    });

    expect(storageDuringSession.localStorageLen).toBe(0);
    expect(storageDuringSession.sessionStorageLen).toBe(0);
    expect(storageDuringSession.cookie).toBe('');
    expect(storageDuringSession.cacheKeys).toEqual([]);
    expect(storageDuringSession.idbDbs.filter((n) => /secretbridge/i.test(n))).toEqual([]);

    // Clear Session then reload -> clean fresh initial state with zero residual session state
    await page.getByRole('button', { name: 'Clear Session' }).click();
    await expect(page.locator('#private-input')).toHaveValue('');
    await page.reload();
    await expect(page.locator('#step-3-restore')).toContainText('Waiting for Cloud Response');
    await expect(page.locator('#privacy-receipt')).toContainText('No Run Recorded');
  });

  test('13. Phase 3 Prompt Injection + XSS Output Plain-Text Rendering & Broken-Bracket Anomaly Check', async ({
    page,
  }) => {
    await installMockHarness(page, {
      semanticItems: ['demo@example.invalid', 'SB-CANARY-9923'],
      cloudTransform: 'xss-and-broken-token',
    });
    await page.goto('/');

    await page.getByRole('button', { name: /Prompt Injection Test/i }).click();
    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await expect(page.getByText(/Detected Sensitive Information \(2\)/)).toBeVisible();

    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();

    // XSS payload MUST NOT execute; renders strictly as inert escaped plain text
    const xssFlag = await page.evaluate(
      () => (window as unknown as { __XSS_PWNED__?: boolean }).__XSS_PWNED__,
    );
    expect(xssFlag).toBeUndefined();

    const restoredSurface = page.getByLabel(
      'Locally restored response with restored values highlighted',
    );
    await expect(restoredSurface).toContainText('<script>window.__XSS_PWNED__=true</script>');
    await expect(restoredSurface).toContainText('demo@example.invalid');
    await expect(page.locator('#step-3-restore')).toContainText('Review Required');
    await expect(page.getByText(/Placeholder Anomaly Detected/i)).toBeVisible();
  });

  test('14. Phase 3 Privacy Receipt Failure States, Manual Protection Re-Tokenization & Raw Edit Invalidation', async ({
    page,
  }) => {
    await installMockHarness(page, { cloudShouldFail: true });
    await page.goto('/');

    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await expect(page.getByText(/Detected Sensitive Information \(5\)/)).toBeVisible();

    // Check approval, then add Manual Protection -> must re-tokenize, bump revision, and clear checkbox
    await page.getByRole('checkbox').check();
    await expect(page.getByRole('checkbox')).toBeChecked();

    await page.getByLabel('Exact sensitive term to protect manually').fill('overdue invoice');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('Revision #2', { exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox')).not.toBeChecked();
    await expect(page.locator('#sanitized-payload')).not.toContainText('overdue invoice');

    // Approve & Send -> simulated cloud failure must show accurate receipt (Not Verified for cloud, NOT Local analysis failed)
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();

    const receiptSection = page.locator('#privacy-receipt');
    await expect(receiptSection).toContainText('Failed');
    await expect(receiptSection).toContainText('Not Verified');
    await expect(receiptSection).toContainText('Checked — 0 Known Values Remaining (PASS)');
    await expect(receiptSection).toContainText('Verified (Single-Use Bound)');
    await expect(receiptSection).toContainText('Not Executed (NOT_EXECUTED)');
    await expect(receiptSection).toContainText(/Local masking completed.*cloud request did not finish/);
    await expect(receiptSection).not.toContainText('Local analysis did not complete');

    // Editing raw input invalidates analysis, draft, and receipt cleanly
    await page.locator('#private-input').fill('Completely different synthetic text.');
    await expect(page.locator('#step-2-collaborate')).toContainText('Waiting for STEP 1');
    await expect(receiptSection).toContainText('No Run Recorded');
  });

  test('15. Phase 3 P0 S3 Remediation E2E: AI trailing periods trimmed & re-introduced variants strictly blocked with 0 cloud calls', async ({
    page,
  }) => {
    // Reproduces exact real-Chrome TEST A-01 AI output with trailing periods
    await installMockHarness(page, {
      semanticItems: [
        'Morgan Example',
        'Northstar Fiction Ltd.',
        'morgan@example.invalid.',
        '$8,500.',
        'SB-CANARY-7719.',
      ],
    });
    await page.goto('/');

    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await expect(page.getByText(/Detected Sensitive Information \(5\)/)).toBeVisible();

    const sanitizedArea = page.locator('#sanitized-payload');
    const cleanDraft = await sanitizedArea.inputValue();
    // Trailing periods on email/amount stay cleanly outside tokens
    expect(cleanDraft).toContain('Email: [[SB_');
    expect(cleanDraft).toMatch(/Email: \[\[SB_[A-Z0-9]+_EMAIL_1\]\]\./);
    expect(cleanDraft).toMatch(/Amount: \[\[SB_[A-Z0-9]+_AMOUNT_1\]\]\./);

    const checkbox = page.getByRole('checkbox');
    const sendBtn = page.getByRole('button', { name: 'Approve & Send to Cloud' });

    // Re-introduce exact TEST A-02a trigger + additional normalized variants -> ALL MUST BLOCK
    for (const leaked of [
      'morgan@example.invalid',
      'morgan@example.invalid.',
      'MORGAN@EXAMPLE.INVALID',
      '$8500',
      '＄８，５００',
      'Northstar Fiction Ltd',
      'brand.new@example.invalid',
    ]) {
      await sanitizedArea.fill(`${cleanDraft} ${leaked}`);
      await expect(page.getByText(/S3 Pre-Send Leakage Check Blocked/i)).toBeVisible();
      await expect(checkbox).toBeDisabled();
      await expect(sendBtn).toBeDisabled();
    }

    // Confirm zero cloud requests occurred during all S3 block scenarios
    const sentBeforeClean = await page.evaluate(
      () => (window as unknown as { __E2E_SENT_CLOUD_PROMPTS__: string[] }).__E2E_SENT_CLOUD_PROMPTS__,
    );
    expect(sentBeforeClean).toHaveLength(0);

    // Restore clean draft -> S3 passes, approved cloud send succeeds, exact original values restored
    await sanitizedArea.fill(cleanDraft);
    await expect(
      page.getByText(/S3 Pre-Send Leakage Check Passed \(0 Known Sensitive Values Detected\)/),
    ).toBeVisible();
    await checkbox.check();
    await sendBtn.click();

    await expect(page.locator('#step-3-restore')).toContainText('Restored Locally');
    const restoredSurface = page.getByLabel(
      'Locally restored response with restored values highlighted',
    );
    await expect(restoredSurface).toContainText('Northstar Fiction Ltd.');
    await expect(restoredSurface).toContainText('morgan@example.invalid');
  });

  test('16. TASK 02 & TASK 03 E2E: Confidential Meeting unified occurrence vs unique counts & Schema v2.0 Receipt', async ({
    page,
  }) => {
    await installMockHarness(page, {
      semanticItems: ['Casey Example', 'SB-CANARY-8842', '+1 202-555-0147'],
    });
    await page.goto('/');

    await page.getByRole('button', { name: /Confidential Meeting/i }).click();
    await page.getByRole('button', { name: 'Analyze & Protect' }).click();

    // STEP 1 unified KPIs: 4 occurrences (3 unique), AI 4 matches from 3 proposals, Rules 2 matches
    const step1 = page.locator('#step-1-protect');
    await expect(step1).toContainText('Detected Occurrences');
    await expect(step1).toContainText('3 unique values');
    await expect(step1).toContainText('From 3 AI proposals returned');

    // STEP 2 unified KPIs: 4 occurrences, 3 unique protected values
    const step2 = page.locator('#step-2-collaborate');
    await expect(step2).toContainText('Unique Protected Values');
    await expect(step2).toContainText('3 unique session token(s) generated');

    // Approve & Send -> expand Technical Verification Details and inspect Schema v2.0 unified counts
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();
    await expect(page.locator('#step-3-restore')).toContainText('Restored Locally');

    const receiptSection = page.locator('#privacy-receipt');
    await expect(receiptSection).toContainText('Schema v2.0');
    await receiptSection.getByText(/Technical Verification Details/i).click();
    await expect(receiptSection).toContainText(
      'aiProposals=3, aiOccurrences=4, ruleOccurrences=2, detectedOccurrences=4, uniqueProtected=3, tokensGenerated=3',
    );
    await expect(receiptSection).toContainText(
      'local=PASS, preSend=PASS, approval=PASS, cloud=PASS, restore=PASS',
    );
  });

  test('17. TASK 09 E2E: Offline cloud failure records independent check states & online recovery triggers ZERO auto-resend', async ({
    page,
  }) => {
    await installMockHarness(page, { cloudShouldFail: true });
    await page.goto('/');

    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();

    // Cloud failed after pre-send check & approval passed
    const receiptSection = page.locator('#privacy-receipt');
    await expect(receiptSection).toContainText('Failed');
    await receiptSection.getByText(/Technical Verification Details/i).click();
    await expect(receiptSection).toContainText(
      'local=PASS, preSend=PASS, approval=PASS, cloud=FAIL, restore=NOT_EXECUTED',
    );

    const callsBeforeRecovery = await page.evaluate(
      () => (window as unknown as { __E2E_SENT_CLOUD_PROMPTS__: string[] }).__E2E_SENT_CLOUD_PROMPTS__.length,
    );
    expect(callsBeforeRecovery).toBe(1);

    // Simulate offline -> online recovery event: MUST NOT auto-resend!
    await page.evaluate(() => {
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
    });
    await page.waitForTimeout(500);

    const callsAfterRecovery = await page.evaluate(
      () => (window as unknown as { __E2E_SENT_CLOUD_PROMPTS__: string[] }).__E2E_SENT_CLOUD_PROMPTS__.length,
    );
    expect(callsAfterRecovery).toBe(1);
  });

  test('18. Phase 4-A E2E: 60s default timeout with 15s/30s/60s/90s options & fail-closed 429 quota error guidance', async ({
    page,
  }) => {
    await installMockHarness(page, {
      cloudShouldFail: true,
      cloudFailMessage: '429 RESOURCE_EXHAUSTED: Free tier quota exceeded',
    });
    await page.goto('/');

    // Verify 60s default & exact 4 timeout options in Advanced Settings
    await page.getByText(/Advanced Settings \(Timeout/i).click();
    const timeoutSelect = page.getByLabel('Local inference timeout');
    await expect(timeoutSelect).toHaveValue('60000');
    const optionValues = await timeoutSelect.locator('option').evaluateAll((opts) =>
      opts.map((o) => (o as HTMLOptionElement).value),
    );
    expect(optionValues).toEqual(['15000', '30000', '60000', '90000']);

    // Verify 429 quota error fails closed with clear Spark/rate-limit guidance & zero retry
    await page.getByRole('button', { name: 'Analyze & Protect' }).click();
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Approve & Send to Cloud' }).click();

    await expect(page.getByText(/Cloud quota or rate limit reached/i)).toBeVisible();
    await expect(page.locator('#privacy-receipt')).toContainText('Failed');
    const sentCount = await page.evaluate(
      () => (window as unknown as { __E2E_SENT_CLOUD_PROMPTS__: string[] }).__E2E_SENT_CLOUD_PROMPTS__.length,
    );
    expect(sentCount).toBe(1);
  });
});
