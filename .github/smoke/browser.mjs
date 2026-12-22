// Loads the live website in a real browser (Chromium) and reports page errors, console errors,
// failed requests, and whether the login form renders and can reach the API.
import { chromium } from 'playwright';
const W = 'https://stock-management-web-nu.vercel.app';
let fails = 0;
const ok = (c, l, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${x ? '  (' + x + ')' : ''}`); if (!c) fails++; };
const browser = await chromium.launch();
for (const [name, viewport] of [['desktop', { width: 1366, height: 800 }], ['mobile', { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport });
  const errors = [], failed = [], apiCalls = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('requestfailed', (r) => failed.push(r.url() + ' ' + r.failure()?.errorText));
  page.on('response', (r) => { if (r.url().includes('stock-management-api-eight')) apiCalls.push(r.status() + ' ' + r.url().replace(/^https:\/\/[^/]+/, '')); });
  const resp = await page.goto(W + '/login', { waitUntil: 'networkidle', timeout: 45000 });
  ok(resp?.status() === 200, `[${name}] /login loads`, String(resp?.status()));
  const email = await page.locator('input[type="email"], input[name="email"]').count();
  const pass = await page.locator('input[type="password"]').count();
  ok(email > 0 && pass > 0, `[${name}] login form renders`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(overflow <= 2, `[${name}] no horizontal overflow`, `${overflow}px`);
  // A wrong-password attempt proves the browser can reach the API through CORS.
  if (email && pass) {
    await page.locator('input[type="email"], input[name="email"]').first().fill('nobody@example.invalid');
    await page.locator('input[type="password"]').first().fill('Wrong-password-1');
    await Promise.all([page.waitForResponse((r) => r.url().includes('/auth/login'), { timeout: 30000 }).catch(() => null), page.locator('button[type="submit"]').first().click()]);
    await page.waitForTimeout(1500);
    ok(apiCalls.some((c) => c.startsWith('401') && c.includes('/auth/login')), `[${name}] browser reaches the API (wrong password -> 401)`, apiCalls.join(', ') || 'no API call seen');
  }
  for (const p of ['/', '/dashboard', '/products']) { const r = await page.goto(W + p, { waitUntil: 'networkidle' }); ok(r?.status() === 200, `[${name}] ${p} loads (redirects to login when signed out)`, page.url().replace(W, '')); }
  const real = errors.filter((e) => !/401|Unauthorized|Invalid email or password/i.test(e));
  ok(real.length === 0, `[${name}] no browser errors`, real.slice(0, 3).join(' | '));
  ok(failed.length === 0, `[${name}] no failed requests`, failed.slice(0, 3).join(' | '));
  if (name === 'mobile') await page.screenshot({ path: 'mobile-login.png' });
  await page.close();
}
await browser.close();
console.log(fails ? `${fails} browser check(s) failed` : 'ALL BROWSER CHECKS PASSED');
process.exit(fails ? 1 : 0);
