/**
 * Optional Free-Tier Cloudflare Worker (100,000 free requests/day)
 *
 * Serves OTA files from a Cloudflare R2 bucket binding (`OTA_BUCKET`) and
 * automatically attaches RFC 0001 `expo-signature`, `expo-protocol-version`,
 * and `expo-sfv-version` headers whenever `manifest.json` is requested.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const key = url.pathname.replace(/^\/+/, '');
    if (!key) return new Response('RN Zero-Trust OTA Edge', { status: 200 });

    const object = await env.OTA_BUCKET.get(key);
    if (!object) return new Response('Not Found', { status: 404 });

    const headers = new Headers();
    object.writeHttpMetadata(headers);

    if (key.endsWith('/manifest.json') || key === 'manifest.json') {
      const sigKey = key.replace(/manifest\.json$/, 'manifest.sig');
      const sigObj = await env.OTA_BUCKET.get(sigKey);
      if (sigObj) {
        headers.set('expo-signature', (await sigObj.text()).trim());
      }
      headers.set('expo-protocol-version', '1');
      headers.set('expo-sfv-version', '0');
      headers.set('content-type', 'application/json; charset=utf-8');
      headers.set('cache-control', 'no-cache, no-store, must-revalidate');
    }

    return new Response(object.body, { headers });
  },
};
