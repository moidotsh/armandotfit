// utils/partnerInvite.ts
//
// THE PARTNER INVITE (Q2, 2026-12-22) - nobody types a code. The
// invite is a link with the code inside it, shown as a QR code on
// Settings and sendable as a link or an email; the typed code stays
// only as the fallback. The builders here are pure (a string in, a
// string out) so they are tested without a platform. The one reader
// of the platform is getPartnerInviteOrigin, which names where the
// origin comes from: the page's own origin on the web,
// Linking.createURL('/partner') on a native build (expo-linking's
// Linking namespace).

import * as Linking from 'expo-linking';
import { Platform } from 'react-native';

/** The route that reads a code (app/partner.tsx). */
export const PARTNER_INVITE_PATH = '/partner';

/** The share sheet's title on the web (navigator.share) and native. */
export const PARTNER_INVITE_SHARE_TITLE = 'Train together on armandotfit';

/** The email's subject. No address is ever typed by the sender. */
export const PARTNER_INVITE_EMAIL_SUBJECT = 'Train together on armandotfit';

/** The email's one sentence; the link follows on its own line. */
export const PARTNER_INVITE_EMAIL_SENTENCE =
  'Scan this or tap it to log as my training partner on armandotfit.';

/** Strip one trailing slash (never the scheme's own pair). */
function withPath(origin: string, path: string): string {
  return origin.endsWith('/') ? `${origin}${path}` : `${origin}/${path}`;
}

/**
 * The invite link: `<origin>/partner?code=<code>`. The code is one
 * query value, encoded once - `pc_` codes have no reserved character
 * and come through whole (encodeURIComponent leaves them untouched).
 */
export function buildPartnerInviteUrl(code: string, origin: string): string {
  return `${withPath(origin.trim(), 'partner')}?code=${encodeURIComponent(code.trim())}`;
}

/**
 * The email as a mailto: `mailto:?subject=<subject>&body=<body>`,
 * the sentence on the first line and the link alone on the second.
 * Opened through Linking.openURL; the mail app takes the address.
 */
export function buildPartnerInviteMailto(url: string): string {
  const body = `${PARTNER_INVITE_EMAIL_SENTENCE}\n${url}`;
  return `mailto:?subject=${encodeURIComponent(PARTNER_INVITE_EMAIL_SUBJECT)}&body=${encodeURIComponent(body)}`;
}

/**
 * Where the invite lives. On the web the page's own origin (the PWA
 * is served from one). On a native build, Linking.createURL('/partner')
 * is the app's URL for the route (its scheme, or its universal link
 * when one is configured); the route path is taken off the end so the
 * builder can set it exactly once.
 */
export function getPartnerInviteOrigin(): string {
  if (Platform.OS === 'web') {
    return typeof window !== 'undefined' ? window.location.origin : '';
  }
  return Linking.createURL(PARTNER_INVITE_PATH).replace(/partner\/?$/, '');
}
