// Live smoke test of the production deployment. Reads real data; writes only clearly-named
// temporary records (SMOKE-<run>) and always cleans them up in `finally`, even after a failure.
import crypto from 'node:crypto';

const W = 'https://stock-management-web-nu.vercel.app';
const A = 'https://stock-management-api-eight.vercel.app';
const API = A + '/api/v1';
const RUN = 'SMOKE-' + (process.env.GITHUB_RUN_ID || Date.now()) + '-' + (process.env.GITHUB_RUN_ATTEMPT || '1');
let fails = 0;
const results = [];
const ok = (cond, label, extra = '') => { const line = `${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  (' + extra + ')' : ''}`; console.log(line); results.push(line); if (!cond) fails++; };
const info = (m) => console.log('INFO  ' + m);
async function req(path, opts = {}, base = API) {
  const s = performance.now();
  const r = await fetch(base + path, { ...opts, headers: { 'Content-Type': 'application/json', Origin: W, ...(opts.headers || {}) } });
  const ms = Math.round(performance.now() - s);
  const txt = await r.text(); let body; try { body = JSON.parse(txt); } catch { body = txt; }
  return { status: r.status, body, ms, headers: r.headers };
}
const auth = (tok) => ({ Authorization: 'Bearer ' + tok });
const rows = (b) => (Array.isArray(b?.data) ? b.data.length : Array.isArray(b?.data?.items) ? b.data.items.length : undefined);
const total = (b) => b?.meta?.total ?? rows(b);
function tempPassword() { const p = 'Tmp' + crypto.randomBytes(18).toString('base64url') + '9a'; console.log('::add-mask::' + p); return p; }

// ---- cleanup registry: everything created is recorded here first, removed in finally ----
const created = { categories: [], units: [], users: [] };
let adminToken;

async function main() {
  // ---------- website ----------
  for (const p of ['/', '/login', '/dashboard', '/products', '/sales', '/purchases', '/users']) {
    const r = await req(p, { method: 'GET' }, W);
    ok(r.status === 200 && String(r.body).includes('<div id="root"'), `web ${p}`, `${r.status} ${r.ms}ms`);
  }
  const home = await req('/', {}, W);
  const js = String(home.body).match(/assets\/index-[^"]+\.js/)?.[0];
  const bundle = js ? String((await req('/' + js, {}, W)).body) : '';
  ok(bundle.includes('stock-management-api-eight.vercel.app/api/v1'), 'web bundle calls the production API');
  ok(home.headers.get('x-frame-options') === 'DENY' && home.headers.get('x-content-type-options') === 'nosniff', 'web security headers');
  ok(String(home.body).includes('name="viewport"'), 'web has a mobile viewport');

  // ---------- API, unauthenticated ----------
  let h = await req('/health', {}, A); ok(h.status === 200 && h.body?.data?.status === 'ok', 'api /health', `${h.ms}ms`);
  ok(!!h.headers.get('strict-transport-security') && h.headers.get('x-content-type-options') === 'nosniff', 'api security headers');
  const pre = await fetch(API + '/auth/login', { method: 'OPTIONS', headers: { Origin: W, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,authorization' } });
  ok(pre.headers.get('access-control-allow-origin') === W, 'CORS allows the website');
  const evil = await fetch(API + '/auth/login', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
  ok(evil.headers.get('access-control-allow-origin') !== 'https://evil.example', 'CORS refuses other sites');
  for (const p of ['/products', '/sales', '/users', '/analytics/overview']) { const r = await req(p); ok(r.status === 401, `no token -> 401 ${p}`, `${r.status}`); }
  const forged = await req('/products', { headers: { Authorization: 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.' } });
  ok(forged.status === 401 || forged.status === 403, 'unsigned (alg=none) token refused', `got ${forged.status}`);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = b64({ alg: 'HS256', typ: 'JWT' }), body = b64({ sub: '00000000-0000-0000-0000-000000000000', email: 'x@example.invalid', role: 'SUPER_ADMIN', permissions: ['*'], exp: Math.floor(Date.now() / 1000) + 600 });
  const wrongSig = crypto.createHmac('sha256', 'not-the-real-secret').update(head + '.' + body).digest('base64url');
  const wrongKey = await req('/users', { headers: { Authorization: `Bearer ${head}.${body}.${wrongSig}` } });
  ok(wrongKey.status === 401, 'SUPER_ADMIN token signed with the wrong key -> 401', `got ${wrongKey.status}`);
  const bad = await req('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'admin@example.com', password: 'wrong-' + RUN }) });
  ok(bad.status === 401 && !JSON.stringify(bad.body).includes('passwordHash'), 'wrong password -> 401, no leak');
  const def = await req('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'admin@example.com', password: 'Admin@12345' }) });
  ok(def.status === 401, 'README default admin password is rejected');
  const inval = await req('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'not-an-email' }) });
  ok(inval.status === 400 || inval.status === 422, 'invalid login body -> validation error', `${inval.status}`);
  const nf = await req('/no-such-route'); ok(nf.status === 404 && nf.body?.success === false, 'unknown route -> JSON 404');

  // ---------- administrator ----------
  if (!process.env.SMOKE_PASSWORD) { info('SMOKE_ADMIN_PASSWORD secret not set - signed-in checks skipped'); return; }
  const login = await req('/auth/login', { method: 'POST', body: JSON.stringify({ email: process.env.SMOKE_EMAIL || 'admin@example.com', password: process.env.SMOKE_PASSWORD }) });
  ok(login.status === 200 && !!login.body?.data?.accessToken, 'administrator sign-in', `${login.status} ${login.ms}ms`);
  if (login.status !== 200) return;
  ok(!JSON.stringify(login.body).includes('passwordHash'), 'login response has no password hash');
  adminToken = login.body.data.accessToken;
  const H = auth(adminToken);
  const me = await req('/auth/me', { headers: H });
  ok(me.status === 200 && (me.body?.data?.permissions || []).includes('users.create'), 'GET /auth/me (full permissions)', `role=${me.body?.data?.role?.name}`);

  // dashboard + business data (read-only)
  for (const period of ['TODAY', 'MONTH', 'ALL']) { const r = await req(`/analytics/overview?period=${period}&tz=-120`, { headers: H }); ok(r.status === 200 && r.body?.data, `dashboard overview ${period}`, `${r.ms}ms`); }
  for (const p of ['/products', '/sales', '/purchases', '/stock-movements', '/inventory', '/suppliers', '/warehouses', '/units', '/categories', '/expenses', '/requisitions', '/goods-receipts', '/returns', '/wastage', '/production', '/recipes', '/users', '/roles', '/permissions', '/audit-logs']) {
    const r = await req(p, { headers: H });
    ok(r.status === 200, `GET ${p}`, `${r.ms}ms, ${total(r.body) ?? 'n/a'} rows`);
  }
  const products = await req('/products?limit=1', { headers: H });
  const pid = products.body?.data?.[0]?.id ?? products.body?.data?.items?.[0]?.id;
  if (pid) { const r = await req('/products/' + pid, { headers: H }); ok(r.status === 200, 'GET /products/:id'); }
  const sales = await req('/sales?limit=1', { headers: H });
  const sid = sales.body?.data?.[0]?.id ?? sales.body?.data?.items?.[0]?.id;
  if (sid) { const r = await req('/sales/' + sid, { headers: H }); ok(r.status === 200, 'GET /sales/:id'); }
  const missing = await req('/products/00000000-0000-0000-0000-000000000000', { headers: H }); ok(missing.status === 404, 'missing record -> 404');
  const badBody = await req('/categories', { method: 'POST', headers: H, body: JSON.stringify({ name: '' }) }); ok(badBody.status === 400 || badBody.status === 422, 'invalid create -> validation error');

  // CRUD on temporary records only
  const c = await req('/categories', { method: 'POST', headers: H, body: JSON.stringify({ name: RUN + ' category', description: 'temporary smoke-test record' }) });
  if (c.body?.data?.id) created.categories.push(c.body.data.id);
  ok(c.status === 201 || c.status === 200, 'CREATE temp category', `${c.status}`);
  if (c.body?.data?.id) {
    const id = c.body.data.id;
    const g = await req('/categories/' + id, { headers: H }); ok(g.status === 200 && g.body?.data?.name === RUN + ' category', 'READ temp category');
    const u = await req('/categories/' + id, { method: 'PATCH', headers: H, body: JSON.stringify({ description: 'updated' }) }); ok(u.status === 200 && u.body?.data?.description === 'updated', 'UPDATE temp category');
    const d = await req('/categories/' + id, { method: 'DELETE', headers: H }); ok(d.status === 200 || d.status === 204, 'DELETE temp category');
    if (d.status === 200 || d.status === 204) created.categories = created.categories.filter((x) => x !== id);
    const gone = await req('/categories/' + id, { headers: H }); ok(gone.status === 404, 'deleted category is gone');
  }
  const un = await req('/units', { method: 'POST', headers: H, body: JSON.stringify({ name: RUN + ' unit', abbreviation: 'S' + crypto.randomBytes(3).toString('hex') }) });
  if (un.body?.data?.id) created.units.push(un.body.data.id);
  ok(un.status === 201 || un.status === 200, 'CREATE temp unit', `${un.status}`);
  const dup = await req('/categories', { method: 'POST', headers: H, body: JSON.stringify({ name: (await req('/categories?limit=1', { headers: H })).body?.data?.[0]?.name ?? 'x' }) });
  info(`duplicate category name -> ${dup.status}`); if (dup.body?.data?.id) created.categories.push(dup.body.data.id);

  // roles: temporary MANAGER and STAFF users
  const roleUsers = {};
  for (const roleName of ['MANAGER', 'STAFF']) {
    const password = tempPassword();
    const email = `${RUN.toLowerCase()}-${roleName.toLowerCase()}@example.invalid`;
    const cu = await req('/users', { method: 'POST', headers: H, body: JSON.stringify({ firstName: 'Smoke', lastName: roleName, email, password, roleName }) });
    if (cu.body?.data?.id) created.users.push(cu.body.data.id);
    ok(cu.status === 201 || cu.status === 200, `CREATE temp ${roleName} user`, `${cu.status}`);
    const l = await req('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    ok(l.status === 200, `temp ${roleName} can sign in`);
    roleUsers[roleName] = l.body?.data?.accessToken;
  }
  const expect = [
    // [role, method, path, expected status]
    ['MANAGER', 'GET', '/products', 200], ['MANAGER', 'GET', '/purchases', 200], ['MANAGER', 'GET', '/analytics/overview', 200],
    ['MANAGER', 'GET', '/users', 200], ['MANAGER', 'GET', '/roles', 403], ['MANAGER', 'GET', '/audit-logs', 403],
    ['MANAGER', 'POST', '/users', 403], ['MANAGER', 'DELETE', '/users/00000000-0000-0000-0000-000000000000', 403],
    ['STAFF', 'GET', '/products', 200], ['STAFF', 'GET', '/sales', 200], ['STAFF', 'GET', '/purchases', 403],
    ['STAFF', 'GET', '/suppliers', 403], ['STAFF', 'GET', '/users', 403], ['STAFF', 'GET', '/analytics/overview', 403],
    ['STAFF', 'GET', '/expenses', 403], ['STAFF', 'POST', '/categories', 403], ['STAFF', 'POST', '/users', 403],
  ];
  for (const [role, method, path, want] of expect) {
    if (!roleUsers[role]) continue;
    const body = method === 'POST' ? JSON.stringify(path === '/users' ? { firstName: 'x', lastName: 'x', email: 'x@example.invalid', password: 'Xxxxxxx1', roleName: 'SUPER_ADMIN' } : { name: RUN + ' should-not-exist' }) : undefined;
    const r = await req(path, { method, headers: auth(roleUsers[role]), body });
    if (r.body?.data?.id && method === 'POST') (path === '/users' ? created.users : created.categories).push(r.body.data.id);
    ok(r.status === want, `${role} ${method} ${path} -> ${want}`, `got ${r.status}`);
  }

  // session endpoints
  const rf = await req('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: login.body.data.refreshToken }) });
  ok(rf.status === 200 && !!rf.body?.data?.accessToken, 'POST /auth/refresh');
  const rfBad = await req('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: 'garbage' }) }); ok(rfBad.status === 401, 'bad refresh token -> 401');
}

async function cleanup() {
  if (!adminToken) return;
  const H = auth(adminToken);
  for (const id of created.categories) { const r = await req('/categories/' + id, { method: 'DELETE', headers: H }); info(`cleanup category ${id} -> ${r.status}`); }
  for (const id of created.units) { const r = await req('/units/' + id, { method: 'DELETE', headers: H }); info(`cleanup unit ${id} -> ${r.status}`); }
  // The API has no hard delete for users: DELETE deactivates. The ids are printed for later removal.
  for (const id of created.users) { const r = await req('/users/' + id, { method: 'DELETE', headers: H }); info(`cleanup user ${id} -> ${r.status} (deactivated)`); }
  const all = await req('/categories?limit=100', { headers: H });
  const list = Array.isArray(all.body?.data) ? all.body.data : all.body?.data?.items || [];
  const left = list.filter((c) => String(c.name).startsWith(RUN)).length;
  if (left) { fails++; console.log(`FAIL  ${left} temporary categories were not removed`); } else info('no temporary categories left behind');
}

try { await main(); }
catch (e) { fails++; console.log('FAIL  unexpected error: ' + (e?.message || e)); }
finally { try { await cleanup(); } catch (e) { console.log('FAIL  cleanup error: ' + (e?.message || e)); fails++; } }
console.log(`\n${results.filter((l) => l.startsWith('PASS')).length} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
