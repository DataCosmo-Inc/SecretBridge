/**
 * Phase 4-A Release Preparation Verification Tests.
 * Validates firebase.json Hosting/SPA/CSP headers, LICENSE (Apache-2.0),
 * THIRD_PARTY_NOTICES.md, and submission artifacts without making network calls.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();

describe('Phase 4-A: Firebase Hosting, Production CSP & Release Artifacts', () => {
  it('defines valid firebase.json with dist public dir, SPA rewrite, strict CSP, and security headers', () => {
    const raw = fs.readFileSync(path.join(root, 'firebase.json'), 'utf8');
    const config = JSON.parse(raw) as {
      hosting: {
        public: string;
        rewrites: Array<{ source: string; destination: string }>;
        headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
      };
    };

    expect(config.hosting.public).toBe('dist');
    expect(config.hosting.rewrites).toContainEqual({
      source: '**',
      destination: '/index.html',
    });

    const globalHeaders = config.hosting.headers.find((h) => h.source === '**')?.headers ?? [];
    const headerMap = new Map(globalHeaders.map((h) => [h.key, h.value]));

    expect(headerMap.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headerMap.get('X-Frame-Options')).toBe('DENY');
    expect(headerMap.get('Referrer-Policy')).toBe('strict-origin');

    const csp = headerMap.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain('https://firebasevertexai.googleapis.com');
    expect(csp).toContain('https://content-firebaseappcheck.googleapis.com');
    expect(csp).toContain('https://www.google.com/recaptcha/');
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    // Strictly forbid unsafe-eval, external fonts, and Google Analytics in production CSP
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('fonts.googleapis.com');
    expect(csp).not.toContain('google-analytics.com');
    expect(csp).not.toContain('googletagmanager.com');
  });

  it('includes Apache-2.0 LICENSE, THIRD_PARTY_NOTICES.md, production README.md, and submission docs', () => {
    const license = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
    expect(license).toContain('Apache License');
    expect(license).toContain('Version 2.0, January 2004');

    const notices = fs.readFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    expect(notices).toContain('firebase');
    expect(notices).toContain('react');
    expect(notices).toContain('Apache-2.0');

    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
    expect(readme).toContain('SecretBridge');
    expect(readme).toContain('ONLY_ON_DEVICE');
    expect(readme).toContain('ONLY_IN_CLOUD');
    expect(readme).toContain('Fail-Closed');
    expect(readme).toContain('Limitations');

    for (const file of [
      'submission/DEVPOST.md',
      'submission/VIDEO_SCRIPT.md',
      'submission/CHECKLIST.md',
    ]) {
      expect(fs.existsSync(path.join(root, file)), `Missing ${file}`).toBe(true);
    }
  });
});
