/** Only what is used here; the packages come without types. */
declare module 'web-push' {
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string }
  export function generateRequestDetails(
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string,
    options: { TTL: number; urgency: 'normal' | 'high'; topic: string; vapidDetails: { subject: string; publicKey: string; privateKey: string } },
  ): { method: string; headers: Record<string, string | number>; body: Buffer | null; endpoint: string }
}
declare module 'http_ece' {
  const ece: { decrypt(data: Buffer, params: { version: string; privateKey: import('node:crypto').ECDH; authSecret: string }): Buffer }
  export default ece
}
