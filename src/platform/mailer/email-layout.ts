import { readFileSync } from 'node:fs';
import type { MailAttachment } from './mailer.types.js';

export const NUZULNA_EMAIL_BRAND = {
  canvasBg: '#dbd0c4',
  cardBg: '#f6f1ea',
  elevatedBg: '#fbf9f6',
  footerBg: '#ede4d8',
  mutedSurface: '#cfc2b3',
  forestDeep: '#1b1f14',
  forestText: '#22281a',
  forestPrimary: '#2f3626',
  forestBorder: '#697254',
  forestMuted: '#474b35',
  sageMuted: '#d3d8b9',
  sandGold: '#c9a27c',
  sandLight: '#e6d3c0',
  sandDeep: '#8f6232',
  earthAccent: '#92735c',
  earthText: '#73442a',
  borderSoft: '#b09c86',
  borderDivider: '#d7cab9',
  warningBg: '#f1e3c6',
  warningText: '#7a5414',
  logoLightCid: 'nuzulna-logo-light',
  logoDarkCid: 'nuzulna-logo',
} as const;

const SERIF_FONT =
  "'Libre Caslon Text', 'Iowan Old Style', Georgia, 'Times New Roman', serif";
const SANS_FONT =
  "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif";

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

let cachedLogoAttachments: readonly MailAttachment[] | null = null;

export interface NuzulnaEmailOptions {
  readonly preheader: string;
  readonly badge: string;
  readonly eyebrow: string;
  readonly headingPrefix: string;
  readonly headingAccent: string;
  readonly subtitle: string;
  readonly bodyHtml: string;
  readonly frontendUrl?: string | undefined;
  readonly year?: number | undefined;
}

export interface RenderedEmail {
  readonly html: string;
  readonly attachments: readonly MailAttachment[];
}

export function getBrandLogoAttachments(): readonly MailAttachment[] {
  if (cachedLogoAttachments !== null) {
    return cachedLogoAttachments;
  }

  const lightLogo = readFileSync(
    new URL('./assets/logo-light.png', import.meta.url),
  );
  const darkLogo = readFileSync(new URL('./assets/logo.png', import.meta.url));

  cachedLogoAttachments = [
    {
      filename: 'logo-light.png',
      content: lightLogo,
      cid: NUZULNA_EMAIL_BRAND.logoLightCid,
      contentType: 'image/png',
      contentDisposition: 'inline',
    },
    {
      filename: 'logo.png',
      content: darkLogo,
      cid: NUZULNA_EMAIL_BRAND.logoDarkCid,
      contentType: 'image/png',
      contentDisposition: 'inline',
    },
  ];

  return cachedLogoAttachments;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function sanitizeHttpUrl(url: string | undefined): string | undefined {
  if (url === undefined) {
    return undefined;
  }
  const trimmed = url.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

export function formatEmailExpiry(expiresAt: Date): string {
  const month = MONTH_NAMES[expiresAt.getUTCMonth()] ?? 'Jan';
  const day = expiresAt.getUTCDate();
  const year = expiresAt.getUTCFullYear();
  const hours = String(expiresAt.getUTCHours()).padStart(2, '0');
  const minutes = String(expiresAt.getUTCMinutes()).padStart(2, '0');
  return `${month} ${day}, ${year} at ${hours}:${minutes} UTC`;
}

export function renderGreeting(userName: string): string {
  const safeName = escapeHtml(userName);
  return `<p style="margin:0 0 14px 0;font-family:${SERIF_FONT};font-size:19px;font-weight:700;line-height:1.35;color:${NUZULNA_EMAIL_BRAND.forestText};">Hi ${safeName},</p>`;
}

export function renderParagraph(text: string): string {
  const safeText = escapeHtml(text);
  return `<p style="margin:0 0 22px 0;font-family:${SANS_FONT};font-size:15px;font-weight:400;line-height:1.65;color:${NUZULNA_EMAIL_BRAND.forestMuted};">${safeText}</p>`;
}

export function renderOtpCodeCard(options: {
  readonly code: string;
  readonly expiresAt: Date;
}): string {
  const safeCode = escapeHtml(options.code);
  const safeExpiry = escapeHtml(formatEmailExpiry(options.expiresAt));

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px 0;">
  <tr>
    <td style="background-color:${NUZULNA_EMAIL_BRAND.elevatedBg};border:1px solid ${NUZULNA_EMAIL_BRAND.mutedSurface};border-radius:16px;padding:24px 20px;text-align:center;">
      <p style="margin:0 0 14px 0;font-family:${SANS_FONT};font-size:11px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:${NUZULNA_EMAIL_BRAND.earthText};">Your verification code</p>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 16px auto;">
        <tr>
          <td style="background-color:${NUZULNA_EMAIL_BRAND.cardBg};border:1.5px dashed ${NUZULNA_EMAIL_BRAND.sandGold};border-radius:12px;padding:16px 28px;text-align:center;">
            <span style="display:inline-block;font-family:${SERIF_FONT};font-size:32px;font-weight:700;line-height:1.1;letter-spacing:0.3em;padding-left:0.3em;color:${NUZULNA_EMAIL_BRAND.forestDeep};font-variant-numeric:tabular-nums;">${safeCode}</span>
          </td>
        </tr>
      </table>
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;">
        <tr>
          <td style="background-color:${NUZULNA_EMAIL_BRAND.warningBg};border-radius:999px;padding:6px 14px;text-align:center;">
            <span style="font-family:${SANS_FONT};font-size:12px;font-weight:600;line-height:1.2;color:${NUZULNA_EMAIL_BRAND.warningText};">Expires ${safeExpiry}</span>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

export function renderPrimaryCtaBlock(options: {
  readonly label: string;
  readonly href: string;
  readonly expiresAt: Date;
}): string {
  const safeLabel = escapeHtml(options.label);
  const safeHref = escapeHtml(sanitizeHttpUrl(options.href) ?? '#');
  const safeExpiry = escapeHtml(formatEmailExpiry(options.expiresAt));

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 24px 0;">
  <tr>
    <td align="center" style="padding:0 0 16px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
        <tr>
          <td align="center" style="background-color:${NUZULNA_EMAIL_BRAND.forestPrimary};background-image:linear-gradient(135deg,#36402b 0%,${NUZULNA_EMAIL_BRAND.forestDeep} 100%);border-radius:999px;">
            <a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 30px;font-family:${SERIF_FONT};font-size:15px;font-weight:700;line-height:1.2;color:${NUZULNA_EMAIL_BRAND.cardBg};text-decoration:none;border-radius:999px;letter-spacing:-0.01em;">${safeLabel}&nbsp;&nbsp;<span style="color:${NUZULNA_EMAIL_BRAND.sandGold};font-family:${SANS_FONT};font-weight:600;">&#8594;</span></a>
          </td>
        </tr>
      </table>
    </td>
  </tr>
  <tr>
    <td align="center" style="padding:0 0 20px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
        <tr>
          <td style="background-color:${NUZULNA_EMAIL_BRAND.warningBg};border-radius:999px;padding:6px 14px;text-align:center;">
            <span style="font-family:${SANS_FONT};font-size:12px;font-weight:600;line-height:1.2;color:${NUZULNA_EMAIL_BRAND.warningText};">Expires ${safeExpiry}</span>
          </td>
        </tr>
      </table>
    </td>
  </tr>
  <tr>
    <td style="background-color:${NUZULNA_EMAIL_BRAND.elevatedBg};border:1px solid ${NUZULNA_EMAIL_BRAND.borderDivider};border-radius:12px;padding:14px 16px;">
      <p style="margin:0 0 6px 0;font-family:${SANS_FONT};font-size:11px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;color:${NUZULNA_EMAIL_BRAND.forestMuted};">Button not working? Copy this link</p>
      <p style="margin:0;font-family:${SANS_FONT};font-size:12px;line-height:1.5;word-break:break-all;overflow-wrap:anywhere;">
        <a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="color:${NUZULNA_EMAIL_BRAND.earthText};text-decoration:underline;">${safeHref}</a>
      </p>
    </td>
  </tr>
</table>`;
}

export function renderSecurityNotice(text: string): string {
  const safeText = escapeHtml(text);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0;">
  <tr>
    <td style="background-color:${NUZULNA_EMAIL_BRAND.elevatedBg};border-left:3px solid ${NUZULNA_EMAIL_BRAND.sandGold};border-radius:0 10px 10px 0;padding:12px 16px;">
      <p style="margin:0;font-family:${SANS_FONT};font-size:13px;font-weight:400;line-height:1.55;color:${NUZULNA_EMAIL_BRAND.forestMuted};">${safeText}</p>
    </td>
  </tr>
</table>`;
}

export function renderNuzulnaEmail(
  options: NuzulnaEmailOptions,
): RenderedEmail {
  const safePreheader = escapeHtml(options.preheader);
  const safeBadge = escapeHtml(options.badge);
  const safeEyebrow = escapeHtml(options.eyebrow);
  const safeHeadingPrefix = escapeHtml(options.headingPrefix);
  const safeHeadingAccent = escapeHtml(options.headingAccent);
  const safeSubtitle = escapeHtml(options.subtitle);
  const year = options.year ?? new Date().getUTCFullYear();
  const safeFrontendUrl = sanitizeHttpUrl(options.frontendUrl);

  const footerExploreLink =
    safeFrontendUrl !== undefined
      ? `<a href="${escapeHtml(safeFrontendUrl)}" target="_blank" rel="noopener noreferrer" style="font-family:${SANS_FONT};font-size:12px;font-weight:600;color:${NUZULNA_EMAIL_BRAND.forestPrimary};text-decoration:none;white-space:nowrap;">Explore Nuzulna &#8594;</a>`
      : '';

  const html = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <meta name="color-scheme" content="light only" />
  <meta name="supported-color-schemes" content="light only" />
  <title>${safeHeadingPrefix} ${safeHeadingAccent} — Nuzulna</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Libre+Caslon+Text:ital,wght@0,400;0,700;1,400&display=swap" rel="stylesheet" />
  <style>
    @media only screen and (max-width: 620px) {
      .email-shell { padding: 20px 10px !important; }
      .email-card { border-radius: 16px !important; }
      .email-hero { padding: 26px 22px 28px !important; }
      .email-body { padding: 26px 22px 24px !important; }
      .email-footer { padding: 20px 22px 22px !important; }
      .email-headline { font-size: 24px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:${NUZULNA_EMAIL_BRAND.canvasBg};color:${NUZULNA_EMAIL_BRAND.forestText};-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${NUZULNA_EMAIL_BRAND.canvasBg};">${safePreheader}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${NUZULNA_EMAIL_BRAND.canvasBg};border-collapse:collapse;">
    <tr>
      <td class="email-shell" align="center" style="padding:36px 16px;">
        <table role="presentation" class="email-card" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:${NUZULNA_EMAIL_BRAND.cardBg};border:1px solid ${NUZULNA_EMAIL_BRAND.borderSoft};border-radius:20px;overflow:hidden;box-shadow:0 16px 40px rgba(27,31,20,0.12);border-collapse:separate;">
          <tr>
            <td style="height:4px;line-height:4px;font-size:4px;background-color:${NUZULNA_EMAIL_BRAND.sandGold};background-image:linear-gradient(90deg,${NUZULNA_EMAIL_BRAND.sandDeep} 0%,${NUZULNA_EMAIL_BRAND.sandGold} 52%,${NUZULNA_EMAIL_BRAND.sandLight} 100%);">&nbsp;</td>
          </tr>
          <tr>
            <td class="email-hero" style="background-color:${NUZULNA_EMAIL_BRAND.forestPrimary};background-image:linear-gradient(135deg,#36402b 0%,${NUZULNA_EMAIL_BRAND.forestPrimary} 45%,${NUZULNA_EMAIL_BRAND.forestDeep} 100%);padding:30px 36px 34px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 26px 0;">
                <tr>
                  <td align="left" valign="middle">
                    <img src="cid:${NUZULNA_EMAIL_BRAND.logoLightCid}" width="144" height="35" alt="Nuzulna." style="display:block;border:0;outline:none;text-decoration:none;width:144px;height:35px;max-width:100%;" />
                  </td>
                  <td align="right" valign="middle" style="padding-left:12px;">
                    <span style="display:inline-block;background-color:${NUZULNA_EMAIL_BRAND.forestText};border:1px solid ${NUZULNA_EMAIL_BRAND.forestBorder};border-radius:999px;padding:5px 12px;font-family:${SANS_FONT};font-size:10px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:${NUZULNA_EMAIL_BRAND.sandLight};white-space:nowrap;">${safeBadge}</span>
                  </td>
                </tr>
              </table>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px 0;">
                <tr>
                  <td valign="middle" style="padding-right:10px;">
                    <div style="width:22px;height:2px;background-color:${NUZULNA_EMAIL_BRAND.sandGold};font-size:0;line-height:0;">&nbsp;</div>
                  </td>
                  <td valign="middle">
                    <span style="font-family:${SANS_FONT};font-size:11px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:${NUZULNA_EMAIL_BRAND.sandLight};">${safeEyebrow}</span>
                  </td>
                </tr>
              </table>
              <h1 class="email-headline" style="margin:0 0 10px 0;font-family:${SERIF_FONT};font-size:28px;font-weight:700;line-height:1.22;letter-spacing:-0.02em;color:${NUZULNA_EMAIL_BRAND.cardBg};">${safeHeadingPrefix}<br /><span style="color:${NUZULNA_EMAIL_BRAND.sandLight};">${safeHeadingAccent}</span></h1>
              <p style="margin:0;font-family:${SANS_FONT};font-size:14px;font-weight:400;line-height:1.55;color:${NUZULNA_EMAIL_BRAND.sageMuted};">${safeSubtitle}</p>
            </td>
          </tr>
          <tr>
            <td class="email-body" style="background-color:${NUZULNA_EMAIL_BRAND.cardBg};padding:34px 36px 32px;">
              ${options.bodyHtml}
            </td>
          </tr>
          <tr>
            <td class="email-footer" style="background-color:${NUZULNA_EMAIL_BRAND.footerBg};border-top:1px solid ${NUZULNA_EMAIL_BRAND.borderDivider};padding:22px 36px 26px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px 0;">
                <tr>
                  <td align="left" valign="middle">
                    <img src="cid:${NUZULNA_EMAIL_BRAND.logoDarkCid}" width="102" height="25" alt="Nuzulna." style="display:block;border:0;outline:none;text-decoration:none;width:102px;height:25px;max-width:100%;" />
                  </td>
                  <td align="right" valign="middle" style="padding-left:12px;">
                    ${footerExploreLink}
                  </td>
                </tr>
              </table>
              <div style="border-top:1px solid ${NUZULNA_EMAIL_BRAND.borderDivider};padding-top:14px;">
                <p style="margin:0 0 6px 0;font-family:${SERIF_FONT};font-size:12px;font-style:italic;line-height:1.5;color:${NUZULNA_EMAIL_BRAND.forestMuted};">Whole apartments &amp; private rooms across Egypt &#8212; each inspected in person before it&#8217;s listed.</p>
                <p style="margin:0;font-family:${SANS_FONT};font-size:11px;font-weight:400;line-height:1.5;color:${NUZULNA_EMAIL_BRAND.forestMuted};">&#169; ${year} Nuzulna &#183; Automated transactional email &#8212; please do not reply directly.</p>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    html,
    attachments: getBrandLogoAttachments(),
  };
}
