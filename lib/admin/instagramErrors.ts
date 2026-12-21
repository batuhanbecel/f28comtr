/** Instagram Graph API errors → Turkish messages (pure, no server imports). */

export class InstagramError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly subcode?: number,
  ) {
    super(message);
    this.name = 'InstagramError';
  }
}

/** Turkish message for a Graph API error body. */
export function describeGraphError(body: unknown, status: number): InstagramError {
  const err = (body as { error?: Record<string, unknown> } | null)?.error ?? {};
  const code = typeof err.code === 'number' ? err.code : undefined;
  const subcode = typeof err.error_subcode === 'number' ? err.error_subcode : undefined;
  const raw = String(err.error_user_msg || err.message || `HTTP ${status}`).slice(0, 200);
  let text: string;
  if (code === 190) text = 'Instagram erişim anahtarı geçersiz ya da süresi dolmuş; yeni bir anahtar girin.';
  else if (code === 4 || code === 17 || code === 32 || code === 613) text = 'Instagram istek sınırına ulaşıldı; biraz sonra tekrar deneyin.';
  else if (code === 9 || subcode === 2207042) text = 'Günlük Instagram paylaşım sınırına ulaşıldı.';
  else if (code === 10 || code === 200) text = 'Uygulamanın bu işlem için izni yok (instagram_business_content_publish).';
  else if (subcode === 2207026 || subcode === 2207052) text = 'Instagram görseli indiremedi ya da biçimi uygun değil.';
  else if (subcode === 2207009 || subcode === 2207004) text = 'Görsel oranı ya da boyutu Instagram sınırlarının dışında.';
  else text = 'Instagram isteği reddetti.';
  return new InstagramError(`${text} (${raw})`, code, subcode);
}
