import type { Page, Request } from '@playwright/test';

// A fake CureSense backend for the browser tests. Every request the web app
// makes to the API (http://localhost:5000) is answered here, so no real
// backend, database or network is needed.
//
//   const api = await fakeBackend(page, { signedInAs: DOCTOR });
//   api.on('GET', '/api/appointments/doctor', () => [ ...appointments ]);
//   await page.goto('/');
//   expect(api.calls('PATCH', /\/review$/)[0].body).toEqual({ decision: 'approve' });
//
// signedInAs: the user whose session is restored on page load (the refresh
// cookie in real life); null = signed out. Unmocked calls get a 404 and are
// listed in api.unmocked, so a test can show what it forgot to fake.

export const API = 'http://localhost:5000';

export type PortalUser = {
  id: string;
  name: string;
  email: string;
  role: 'doctor' | 'admin' | 'patient';
  doctor_profile: { id: string; status: 'verified' | 'pending' | 'rejected'; specialty?: string; photo_url?: string } | null;
};

export const DOCTOR: PortalUser = {
  id: 'u-doc', name: 'Dr Sara Ahmed', email: 'sara@example.com', role: 'doctor',
  doctor_profile: { id: 'dp-1', status: 'verified', specialty: 'Cardiologist', photo_url: '' },
};
export const PENDING_DOCTOR: PortalUser = { ...DOCTOR, id: 'u-pending', doctor_profile: { id: 'dp-2', status: 'pending', specialty: 'Cardiologist' } };
export const REJECTED_DOCTOR: PortalUser = { ...DOCTOR, id: 'u-rejected', doctor_profile: { id: 'dp-3', status: 'rejected', specialty: 'Cardiologist' } };
export const ADMIN: PortalUser = { id: 'u-admin', name: 'Admin', email: 'admin@curesense.com', role: 'admin', doctor_profile: null };

type Reply = unknown | { status: number; body?: unknown };
type Handler = (ctx: { req: Request; url: URL; body: any }) => Reply | Promise<Reply>;
type Call = { method: string; path: string; body: any };

const isReply = (r: any): r is { status: number; body?: unknown } =>
  r && typeof r === 'object' && typeof r.status === 'number' && Object.keys(r).every((k) => k === 'status' || k === 'body');

export async function fakeBackend(page: Page, { signedInAs = null as PortalUser | null } = {}) {
  const handlers: { method: string; path: string | RegExp; fn: Handler }[] = [];
  const log: Call[] = [];
  const unmocked: string[] = [];
  let session: PortalUser | null = signedInAs;

  const api = {
    /** Answer METHOD path (exact pathname, or a RegExp). Later registrations win. */
    on(method: string, path: string | RegExp, fn: Handler) {
      handlers.unshift({ method, path, fn });
      return api;
    },
    /** Requests made so far, optionally filtered. */
    calls(method?: string, path?: string | RegExp) {
      return log.filter((c) => (!method || c.method === method) &&
        (!path || (typeof path === 'string' ? c.path.split('?')[0] === path : path.test(c.path))));
    },
    unmocked,
    get session() { return session; },
  };

  // Auth: the session the page restores on load, sign-in, sign-out
  api.on('POST', '/api/auth/refresh', () => (session
    ? { access_token: `token-${session.id}`, expires_in: 900, user: session }
    : { status: 401, body: { error: 'No session' } }));
  api.on('POST', '/api/auth/logout', () => { session = null; return { message: 'Signed out' }; });
  api.on('POST', '/api/auth/login', () => ({ status: 401, body: { error: 'Invalid email or password' } }));
  api.on('GET', '/api/auth/me', () => session ?? { status: 401, body: { error: 'Not signed in' } });
  // The navbar bell loads notifications on every signed-in page
  api.on('GET', '/api/notifications', () => ({ results: [], unread_count: 0, total: 0 }));

  /** Make POST /api/auth/login succeed for this user (and start their session). */
  (api as any).allowLogin = (user: PortalUser) =>
    api.on('POST', '/api/auth/login', () => { session = user; return { access_token: `token-${user.id}`, expires_in: 900, user }; });

  await page.route(`${API}/**`, async (route) => {
    const req = route.request();
    const origin = req.headers()['origin'] || 'http://localhost:5173';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Auth-Mode',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });

    const url = new URL(req.url());
    let body: any = null;
    try { body = req.postDataJSON(); } catch { body = req.postData(); }
    log.push({ method: req.method(), path: url.pathname + url.search, body });

    const h = handlers.find((x) => x.method === req.method() &&
      (typeof x.path === 'string' ? x.path === url.pathname : x.path.test(url.pathname)));
    if (!h) {
      unmocked.push(`${req.method()} ${url.pathname}${url.search}`);
      return route.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: 'Not mocked in the browser test' }) });
    }
    const out = await h.fn({ req, url, body });
    const { status, body: payload } = isReply(out) ? out : { status: 200, body: out };
    return route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(payload ?? {}) });
  });

  // A returning browser remembers who was signed in (localStorage "cs_user", display
  // only); the app then restores the session through POST /api/auth/refresh.
  if (signedInAs) {
    await page.addInitScript((user) => {
      if (!sessionStorage.getItem('e2e-seeded')) {
        localStorage.setItem('cs_user', JSON.stringify(user));
        sessionStorage.setItem('e2e-seeded', '1');
      }
    }, signedInAs);
  }

  // Live chat (Socket.io) isn't part of these tests; refuse it quietly.
  await page.routeWebSocket(/localhost:5000/, (ws) => ws.close());

  return api as typeof api & { allowLogin: (user: PortalUser) => typeof api };
}
