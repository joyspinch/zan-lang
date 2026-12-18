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

export default {
  fetch(request, env) {
    return siteResponse(new URL(request.url), request.cf?.country) ?? env.ASSETS.fetch(request);
  },
};
