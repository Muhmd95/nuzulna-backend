import { describe, expect, it } from 'vitest';
import {
  escapeHtml,
  formatEmailExpiry,
  getBrandLogoAttachments,
  NUZULNA_EMAIL_BRAND,
  renderGreeting,
  renderNuzulnaEmail,
  renderOtpCodeCard,
  renderParagraph,
  renderPrimaryCtaBlock,
  renderSecurityNotice,
  sanitizeHttpUrl,
} from './email-layout.js';

describe('email-layout', () => {
  const expiresAt = new Date('2026-12-18T12:05:00.000Z');

  it('escapes HTML special characters safely', () => {
    expect(escapeHtml(`<script>"a"&'b'</script>`)).toBe(
      '&lt;script&gt;&quot;a&quot;&amp;&#39;b&#39;&lt;/script&gt;',
    );
  });

  it('allows only http and https URLs in sanitizeHttpUrl', () => {
    expect(
      sanitizeHttpUrl('https://nuzulna.vercel.app/reset?token=1&b=2'),
    ).toBe('https://nuzulna.vercel.app/reset?token=1&b=2');
    expect(sanitizeHttpUrl('http://localhost:5173/reset-password')).toBe(
      'http://localhost:5173/reset-password',
    );
    expect(sanitizeHttpUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeHttpUrl('not-a-url')).toBeUndefined();
    expect(sanitizeHttpUrl(undefined)).toBeUndefined();
  });

  it('formats expiry timestamps deterministically in UTC', () => {
    expect(formatEmailExpiry(expiresAt)).toBe('Dec 18, 2026 at 12:05 UTC');
  });

  it('loads both inline brand logo PNG attachments', () => {
    const attachments = getBrandLogoAttachments();
    expect(attachments).toHaveLength(2);
    expect(attachments[0]).toMatchObject({
      filename: 'logo-light.png',
      cid: NUZULNA_EMAIL_BRAND.logoLightCid,
      contentType: 'image/png',
      contentDisposition: 'inline',
    });
    expect(attachments[1]).toMatchObject({
      filename: 'logo.png',
      cid: NUZULNA_EMAIL_BRAND.logoDarkCid,
      contentType: 'image/png',
      contentDisposition: 'inline',
    });
    expect(attachments[0]?.content.subarray(0, 4)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );
    expect(attachments[1]?.content.subarray(0, 4)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    );
  });

  it('renders branded HTML shell with CID logos, escaped fields, and optional footer link', () => {
    const rendered = renderNuzulnaEmail({
      preheader: 'Your code is <482910>',
      badge: 'Verification',
      eyebrow: 'A home that feels like yours',
      headingPrefix: 'Ahlan! Confirm your',
      headingAccent: 'email address',
      subtitle: 'Unlock inspected homes across Egypt.',
      bodyHtml: [
        renderGreeting('Mohamed <95>'),
        renderParagraph('Enter this code to finish setting up your account.'),
        renderOtpCodeCard({ code: '482910', expiresAt }),
        renderSecurityNotice('Ignore this email if you did not request it.'),
      ].join('\n'),
      frontendUrl: 'https://nuzulna.vercel.app',
      year: 2026,
    });

    expect(rendered.attachments).toHaveLength(2);
    expect(rendered.html).toContain('cid:nuzulna-logo-light');
    expect(rendered.html).toContain('cid:nuzulna-logo');
    expect(rendered.html).toContain(NUZULNA_EMAIL_BRAND.canvasBg);
    expect(rendered.html).toContain(NUZULNA_EMAIL_BRAND.forestPrimary);
    expect(rendered.html).toContain(NUZULNA_EMAIL_BRAND.sandGold);
    expect(rendered.html).toContain('Hi Mohamed &lt;95&gt;,');
    expect(rendered.html).toContain('Your code is &lt;482910&gt;');
    expect(rendered.html).not.toContain('Mohamed <95>');
    expect(rendered.html).toContain('482910');
    expect(rendered.html).toContain('Expires Dec 18, 2026 at 12:05 UTC');
    expect(rendered.html).toContain('href="https://nuzulna.vercel.app/"');
    expect(rendered.html).toContain('Explore Nuzulna');
  });

  it('omits footer link for unsafe frontendUrl values and escapes CTA links', () => {
    const rendered = renderNuzulnaEmail({
      preheader: 'Reset password',
      badge: 'Security',
      eyebrow: 'Account recovery',
      headingPrefix: 'Reset your',
      headingAccent: 'Nuzulna password',
      subtitle: 'Use the link below.',
      bodyHtml: renderPrimaryCtaBlock({
        label: 'Reset password',
        href: 'https://nuzulna.vercel.app/reset-password?token=abc&next=home',
        expiresAt,
      }),
      frontendUrl: 'javascript:alert(1)',
      year: 2026,
    });

    expect(rendered.html).not.toContain('Explore Nuzulna');
    expect(rendered.html).not.toContain('javascript:');
    expect(rendered.html).toContain(
      'href="https://nuzulna.vercel.app/reset-password?token=abc&amp;next=home"',
    );
    expect(rendered.html).toContain('Button not working? Copy this link');
  });
});
