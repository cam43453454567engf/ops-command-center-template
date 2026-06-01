// HotListClient is API-agnostic — accepts a `HotListApi` adapter so the
// SAME UI works for:
//   1. Internal /sales/hotlists/[closer] (dashboard cookie auth) →
//      makeInternalApi(closerEmail)
//   2. Public /h/[token] (token auth, no cookie) →
//      makePublicApi(token)

export interface HotListApi {
  list:    () => Promise<Response>;
  create:  (body: Record<string, unknown>) => Promise<Response>;
  patch:   (id: string, body: Record<string, unknown>) => Promise<Response>;
  remove:  (id: string) => Promise<Response>;
  logFu:   (id: string, bumpDays: number) => Promise<Response>;
  reorder: (orderedIds: string[]) => Promise<Response>;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' } as const;

/** Internal-dashboard API client. Auth = the dashboard cookie. */
export function makeInternalApi(closerEmail: string): HotListApi {
  const closer = closerEmail.toLowerCase().trim();
  return {
    list: () => fetch(`/api/hotlist?closer=${encodeURIComponent(closer)}`),
    create: (body) => fetch('/api/hotlist', {
      method: 'POST', headers: JSON_HEADERS,
      body: JSON.stringify({ ...body, closer_email: closer }),
    }),
    patch: (id, body) => fetch(`/api/hotlist/${id}`, {
      method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify(body),
    }),
    remove: (id) => fetch(`/api/hotlist/${id}`, { method: 'DELETE' }),
    logFu: (id, bumpDays) => fetch(`/api/hotlist/${id}/log-fu`, {
      method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ bump_days: bumpDays }),
    }),
    reorder: (orderedIds) => fetch('/api/hotlist/reorder', {
      method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ ordered_ids: orderedIds }),
    }),
  };
}

/** Public closer-share API client. Auth = the per-closer share token,
 *  OR a manager-scope token with an explicit `closerEmail` argument
 *  (manager drills into a specific closer). */
export function makePublicApi(token: string, closerEmail?: string): HotListApi {
  const t = encodeURIComponent(token);
  const c = closerEmail ? `&closer=${encodeURIComponent(closerEmail.toLowerCase().trim())}` : '';
  return {
    list: () => fetch(`/api/hotlist/public?t=${t}${c}`),
    create: (body) => fetch(`/api/hotlist/public?t=${t}${c}`, {
      method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body),
    }),
    patch: (id, body) => fetch(`/api/hotlist/public?t=${t}&id=${id}${c}`, {
      method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify(body),
    }),
    remove: (id) => fetch(`/api/hotlist/public?t=${t}&id=${id}${c}`, { method: 'DELETE' }),
    logFu: (id, bumpDays) => fetch(`/api/hotlist/public?t=${t}&id=${id}${c}&action=log_fu`, {
      method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ bump_days: bumpDays }),
    }),
    reorder: (orderedIds) => fetch(`/api/hotlist/public?t=${t}${c}&action=reorder`, {
      method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ ordered_ids: orderedIds }),
    }),
  };
}
