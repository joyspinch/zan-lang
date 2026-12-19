// Shared with the local preview. Only Cloudflare provides the visitor's country.
export function siteResponse(url, country) {
  if (url.pathname === '/api/region') {
    const known = typeof country === 'string' && /^[A-Z]{2}$/.test(country) && country !== 'XX';
    return Response.json({ country: known ? country : null }, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
  // Keep links to the former English directory working, including query strings.
  if (url.pathname === '/en' || url.pathname.startsWith('/en/')) {
    url.pathname = '/' + url.pathname.slice(3).replace(/^\/+/, '');
    return Response.redirect(url, 301);
  }
  return null;
}

// Forward only public, read-only catalog routes. Never relay credentials or user headers.
export function catalogResponse(url, origin, method) {
  if (!origin || !['GET','HEAD'].includes(method) ||
      !['/','/zh-cn/','/api/v1/packages.json','/packages/','/zh-cn/packages/'].includes(url.pathname)) return null;
  const target = new URL(url.pathname, origin);
  target.search = url.search;
  return fetch(target, {redirect: 'error', signal: AbortSignal.timeout(8000)});
}

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    return siteResponse(url, request.cf?.country) ?? catalogResponse(url, env.ZAN_MVC_ORIGIN, request.method) ?? env.ASSETS.fetch(request);
  },
};
