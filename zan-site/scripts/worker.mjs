import { submission } from './submissions.mjs';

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
  if (!origin || !['GET','HEAD'].includes(method)) return null;
  const detail=/^\/(?:zh-cn\/)?(?:packages\/[a-zA-Z]\w*(?:\.\w+)*|publishers\/(?:official|[a-f0-9]{64}))\/$/.test(url.pathname);
  if (!detail && !['/','/zh-cn/','/api/v1/packages.json','/packages/','/zh-cn/packages/','/developers/','/zh-cn/developers/',
    '/learn/','/zh-cn/learn/','/api/v1/courses.json'].includes(url.pathname)) return null;
  const target = new URL(url.pathname, origin);
  target.search = url.search;
  return fetch(target, {redirect: 'error', signal: AbortSignal.timeout(8000)});
}

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (['/api/v1/submissions','/api/v1/reports'].includes(url.pathname)) {
      return submission(request, env.RELEASE_INBOX && env.RELEASE_LIMITER ? {
        async allow() {
          const result = await env.RELEASE_LIMITER.limit({key:request.headers.get('CF-Connecting-IP') || 'unknown'});
          return result.success;
        },
        async catalog() {
          const path = new URL('/api/v1/packages.json',url);
          const res = await (catalogResponse(path,env.ZAN_MVC_ORIGIN,'GET') ?? env.ASSETS.fetch(new Request(path)));
          const body = await res.json();
          if (!res.ok || body.schema!==1 || !Array.isArray(body.packages) || !body.packages.length) throw Error('catalog');
          return body.packages;
        },
        async save(name,body) {
          const prefix = name.startsWith('report-')?'reports':'pending';
          return !!await env.RELEASE_INBOX.put(`${prefix}/${name}`,body,{onlyIf:{etagDoesNotMatch:'*'}});
        }
      } : null);
    }
    return siteResponse(url, request.cf?.country) ?? catalogResponse(url, env.ZAN_MVC_ORIGIN, request.method) ?? env.ASSETS.fetch(request);
  },
};
