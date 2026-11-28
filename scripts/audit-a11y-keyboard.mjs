/**
 * Phase 4-D TASK 04 — Dedicated Keyboard-Only Accessibility Smoke Test.
 *
 * Uses the mocked E2E harness (http://127.0.0.1:4176/) so it executes deterministically
 * without network calls or credentials, verifying:
 *   1. Tab / Shift+Tab focus traversal
 *   2. Visible focus indicator (:focus-visible outline or box-shadow)
 *   3. Demo fixture selection via keyboard
 *   4. Raw text input via keyboard
 *   5. Enable Local AI & Analyze & Protect via keyboard
 *   6. Approval checkbox toggle via Space
 *   7. Approve & Send to Cloud via Enter
 *   8. Privacy Receipt Copy via keyboard
 *   9. Clear Session via keyboard
 *  10. Absence of keyboard focus traps across full Tab cycle
 *
 * Scope disclaimer: Automated keyboard smoke test only; does NOT verify screen reader
 * announcements (NVDA/VoiceOver), OS high-contrast modes, or full WCAG 2.1 AA conformance.
 */
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const prevEnv = process.env.VITE_E2E_MOCK;
process.env.VITE_E2E_MOCK = '1';

const server = await createServer({
  root: process.cwd(),
  server: { host: '127.0.0.1', port: 4176, strictPort: true },
  logLevel: 'silent',
});
await server.listen();

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();

await page.addInitScript(() => {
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
        const text = 'Local reply.';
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

async function activeInfo() {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) {
      return { tag: 'BODY', id: '', text: '', visibleFocus: false, outline: 'none', boxShadow: 'none' };
    }
    const style = window.getComputedStyle(el);
    const hasOutline =
      style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth || '0') > 0;
    const hasBoxShadow = style.boxShadow !== 'none' && style.boxShadow !== '';
    return {
      tag: el.tagName,
      id: el.id || '',
      type: el.getAttribute('type') || '',
      role: el.getAttribute('role') || '',
      ariaLabel: el.getAttribute('aria-label') || '',
      text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60),
      visibleFocus: hasOutline || hasBoxShadow,
      outline: `${style.outlineWidth} ${style.outlineStyle}`,
      boxShadow: style.boxShadow !== 'none' ? 'present' : 'none',
    };
  });
}

async function tabUntil(predicate, maxSteps = 80, reverse = false) {
  for (let i = 0; i < maxSteps; i += 1) {
    await page.keyboard.press(reverse ? 'Shift+Tab' : 'Tab');
    const info = await activeInfo();
    if (predicate(info)) return { found: true, steps: i + 1, info };
  }
  return { found: false, steps: maxSteps, info: await activeInfo() };
}

const results = {};

await page.goto('http://127.0.0.1:4176/', { waitUntil: 'networkidle' });

// 1 & 2. Tab / Shift+Tab traversal + focus visibility + focus trap check
const visitedForward = [];
let stuckCount = 0;
let prevKey = '';
const visibleFocusSamples = [];

for (let i = 0; i < 35; i += 1) {
  await page.keyboard.press('Tab');
  const info = await activeInfo();
  const key = `${info.tag}#${info.id}|${info.text}`;
  if (key === prevKey && info.tag !== 'BODY') stuckCount += 1;
  prevKey = key;
  visitedForward.push(key);
  if (info.tag !== 'BODY') {
    visibleFocusSamples.push({
      target: `${info.tag}${info.id ? '#' + info.id : ''}:${info.text.slice(0, 28)}`,
      visibleFocus: info.visibleFocus,
      outline: info.outline,
      boxShadow: info.boxShadow,
    });
  }
}
const beforeShiftTab = await activeInfo();
await page.keyboard.press('Shift+Tab');
const afterShiftTab = await activeInfo();

results.tabAndShiftTab = {
  uniqueElementsVisited: new Set(visitedForward.filter((k) => !k.startsWith('BODY'))).size,
  shiftTabMovedFocus:
    `${beforeShiftTab.tag}#${beforeShiftTab.id}|${beforeShiftTab.text}` !==
    `${afterShiftTab.tag}#${afterShiftTab.id}|${afterShiftTab.text}`,
  noFocusTrap: stuckCount === 0,
  stuckCount,
};

const focusWithIndicator = visibleFocusSamples.filter((s) => s.visibleFocus).length;
results.focusVisibility = {
  sampledControls: visibleFocusSamples.length,
  withVisibleFocusIndicator: focusWithIndicator,
  missingFocusIndicator: visibleFocusSamples.filter((s) => !s.visibleFocus).slice(0, 10),
  allSampledVisible: visibleFocusSamples.length > 0 && focusWithIndicator === visibleFocusSamples.length,
};

// Reset focus to top of document via reload
await page.goto('http://127.0.0.1:4176/', { waitUntil: 'networkidle' });

// 3. Demo selection via keyboard (Confidential Meeting, then back to Invoice Reminder)
const meetingTab = await tabUntil((i) => i.tag === 'BUTTON' && i.text.includes('Confidential Meeting'));
if (meetingTab.found) await page.keyboard.press('Enter');
const afterMeetingText = await page.locator('#private-input').inputValue();

const invoiceTab = await tabUntil(
  (i) => i.tag === 'BUTTON' && i.text.includes('Invoice Reminder'),
  40,
  true,
);
if (invoiceTab.found) await page.keyboard.press('Enter');
const afterInvoiceText = await page.locator('#private-input').inputValue();
results.demoSelection = {
  selectedConfidentialMeetingViaKeyboard:
    meetingTab.found && afterMeetingText.includes('SB-CANARY-8842'),
  selectedInvoiceReminderViaKeyboard:
    invoiceTab.found && afterInvoiceText.includes('SB-CANARY-7719'),
};

// 4. Text input via keyboard
const textareaTab = await tabUntil((i) => i.tag === 'TEXTAREA' && i.id === 'private-input');
if (textareaTab.found) {
  await page.keyboard.press('End');
  await page.keyboard.type(' ');
  await page.keyboard.press('Backspace');
}
results.textInput = {
  reachedTextareaViaTab: textareaTab.found,
  visibleFocusOnTextarea: textareaTab.info.visibleFocus,
};

// 5. Enable Local AI & Analyze & Protect via keyboard
const enableTab = await tabUntil((i) => i.tag === 'BUTTON' && i.text.includes('Enable Local AI'), 60, true);
if (!enableTab.found) {
  // Search forward from top
  await page.evaluate(() => document.body.focus());
}
const enableTab2 = enableTab.found
  ? enableTab
  : await tabUntil((i) => i.tag === 'BUTTON' && i.text.includes('Enable Local AI'), 60);
if (enableTab2.found) await page.keyboard.press('Enter');
await page.getByRole('button', { name: 'Analyze & Protect' }).waitFor({ state: 'visible' });
// Wait until enabled
await page.waitForFunction(() => {
  const btn = Array.from(document.querySelectorAll('button')).find((b) =>
    b.textContent?.includes('Analyze & Protect'),
  );
  return btn && !btn.disabled;
});

const analyzeTab = await tabUntil((i) => i.tag === 'BUTTON' && i.text.includes('Analyze & Protect'), 60);
if (analyzeTab.found) await page.keyboard.press('Enter');
await page.locator('#sanitized-payload').waitFor();
results.localAnalysis = {
  enabledLocalAiViaKeyboard: enableTab2.found,
  analyzedViaKeyboard: analyzeTab.found,
  sanitizedPayloadVisible: await page.locator('#sanitized-payload').isVisible(),
};

// 6. Approval checkbox via keyboard (Tab + Space)
const checkboxTab = await tabUntil((i) => i.tag === 'INPUT' && i.type === 'checkbox', 60);
if (checkboxTab.found) await page.keyboard.press('Space');
const checkboxChecked = await page.getByRole('checkbox').isChecked();
results.approvalCheckbox = {
  reachedViaTab: checkboxTab.found,
  toggledViaSpace: checkboxChecked,
  visibleFocusOnCheckbox: checkboxTab.info.visibleFocus,
};

// 7. Approve & Send to Cloud via keyboard (Tab + Enter)
const sendTab = await tabUntil((i) => i.tag === 'BUTTON' && i.text.includes('Approve & Send to Cloud'), 40);
if (sendTab.found) await page.keyboard.press('Enter');
await page.locator('#step-3-restore').getByText('Restored Locally').waitFor();
results.cloudSend = {
  reachedViaTab: sendTab.found,
  triggeredViaEnter: true,
  restoredVisible: await page.locator('#step-3-restore').getByText('Restored Locally').isVisible(),
};

// 8. Privacy Receipt copy via keyboard
const copyReceiptTab = await tabUntil(
  (i) => i.tag === 'BUTTON' && /Copy Redacted Receipt JSON/i.test(i.text),
  80,
);
let copiedReceiptText = '';
if (copyReceiptTab.found) {
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  copiedReceiptText = await page.evaluate(() => navigator.clipboard.readText());
}
results.privacyReceiptCopy = {
  reachedViaTab: copyReceiptTab.found,
  buttonLabel: copyReceiptTab.info.text,
  copiedValidSchema2Json: copiedReceiptText.includes('"schemaVersion": "2.0"'),
};

// 9. Clear Session via keyboard
const clearTab = await tabUntil((i) => i.tag === 'BUTTON' && i.text.includes('Clear Session'), 80, true);
if (clearTab.found) await page.keyboard.press('Enter');
await page.locator('#privacy-receipt').getByText('No Run Recorded').waitFor();
results.clearSession = {
  reachedViaShiftTab: clearTab.found,
  sessionClearedViaEnter: await page.locator('#privacy-receipt').getByText('No Run Recorded').isVisible(),
};

await browser.close();
await server.close();
if (prevEnv === undefined) delete process.env.VITE_E2E_MOCK;
else process.env.VITE_E2E_MOCK = prevEnv;

const allPassed =
  results.tabAndShiftTab.noFocusTrap &&
  results.tabAndShiftTab.shiftTabMovedFocus &&
  results.tabAndShiftTab.uniqueElementsVisited >= 5 &&
  results.focusVisibility.allSampledVisible &&
  results.demoSelection.selectedConfidentialMeetingViaKeyboard &&
  results.demoSelection.selectedInvoiceReminderViaKeyboard &&
  results.textInput.reachedTextareaViaTab &&
  results.localAnalysis.enabledLocalAiViaKeyboard &&
  results.localAnalysis.analyzedViaKeyboard &&
  results.localAnalysis.sanitizedPayloadVisible &&
  results.approvalCheckbox.reachedViaTab &&
  results.approvalCheckbox.toggledViaSpace &&
  results.cloudSend.reachedViaTab &&
  results.cloudSend.restoredVisible &&
  results.privacyReceiptCopy.reachedViaTab &&
  results.privacyReceiptCopy.copiedValidSchema2Json &&
  results.clearSession.reachedViaShiftTab &&
  results.clearSession.sessionClearedViaEnter;

console.log(JSON.stringify({ allPassed, results }, null, 2));
if (!allPassed) process.exit(1);
