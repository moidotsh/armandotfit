// __tests__/utils/partnerInvite.test.ts
// The partner invite builders (Q2): the link is `<origin>/partner?code=<code>`
// with the code kept whole, and the mailto carries the link on its own
// line under the one sentence.

import { describe, expect, it } from 'vitest';
import {
  PARTNER_INVITE_EMAIL_SENTENCE,
  PARTNER_INVITE_EMAIL_SUBJECT,
  buildPartnerInviteMailto,
  buildPartnerInviteUrl,
} from '../../utils';

describe('buildPartnerInviteUrl', () => {
  it('builds <origin>/partner?code=<code>', () => {
    expect(buildPartnerInviteUrl('pc_ABC123', 'https://armandotfit.com')).toBe(
      'https://armandotfit.com/partner?code=pc_ABC123',
    );
  });

  it('keeps a pc_ code whole (no encoding loss) and trims it', () => {
    const url = buildPartnerInviteUrl('  pc_Tina_2026 ', 'https://armandotfit.com/');
    expect(url).toBe('https://armandotfit.com/partner?code=pc_Tina_2026');
    expect(decodeURIComponent(new URL(url).searchParams.get('code') ?? '')).toBe('pc_Tina_2026');
  });

  it('encodes a code with reserved characters exactly once', () => {
    const url = buildPartnerInviteUrl('a&b c', 'https://armandotfit.com');
    expect(url).toBe('https://armandotfit.com/partner?code=a%26b%20c');
    expect(new URL(url).searchParams.get('code')).toBe('a&b c');
  });

  it('accepts a scheme origin from a native build', () => {
    expect(buildPartnerInviteUrl('pc_X', 'armandotfit://')).toBe('armandotfit://partner?code=pc_X');
  });
});

describe('buildPartnerInviteMailto', () => {
  it('opens a mailto with no address, the sentence, and the link on its own line', () => {
    const link = 'https://armandotfit.com/partner?code=pc_ABC123';
    const mailto = buildPartnerInviteMailto(link);
    expect(mailto.startsWith('mailto:?subject=')).toBe(true);
    const query = mailto.slice('mailto:?'.length);
    const params = new URLSearchParams(query);
    expect(params.get('subject')).toBe(PARTNER_INVITE_EMAIL_SUBJECT);
    expect(params.get('body')).toBe(`${PARTNER_INVITE_EMAIL_SENTENCE}\n${link}`);
    expect(params.get('body')?.split('\n')[1]).toBe(link);
  });
});
