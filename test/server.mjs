// Máy chủ sync/ thật, chạy trên Postgres trong bộ nhớ thay cho Neon. Mỗi file kiểm tra có một máy chủ và dữ liệu riêng.
import { PGlite } from '@electric-sql/pglite';
import http from 'node:http';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SYNC = pathToFileURL(path.join(import.meta.dirname, '../sync/')).href;
const db = globalThis.testDb = new PGlite();
const NEON = 'data:text/javascript,' + encodeURIComponent(`export const neon = () => async (s, ...v) =>
  (await globalThis.testDb.query(s.reduce((a, x, i) => a + (i ? '$' + i : '') + x, ''), v)).rows;`);
let deploy = 0; // mỗi lần "deploy" nạp lại toàn bộ mã, như Vercel sau khi đổi biến môi trường
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === '@neondatabase/serverless') return { url: NEON, shortCircuit: true };
    const r = next(spec, ctx);
    return r.url.startsWith(SYNC) && !r.url.includes('?') ? { ...r, url: r.url + '?deploy=' + deploy } : r;
  },
});

export const PASSWORD = 'mật khẩu 1';
const ROUTES = ['app-users', 'apps', 'log', 'login', 'ticket', 'users', 'verify'];
let api = {}, server = null, delay = 0, port = 0;

export async function redeploy({ password = PASSWORD, setup = true, homes } = {}) {
  deploy++;
  delete process.env.DATABASE_URL; delete process.env.APP_PASSWORD;
  if (setup) Object.assign(process.env, { DATABASE_URL: 'pglite', APP_PASSWORD: password });
  api = Object.fromEntries(await Promise.all(ROUTES.map(async n => ['/api/' + n, (await import(`${SYNC}api/${n}.js`)).default])));
  if (homes) Object.assign((await import(SYNC + 'lib/hub.js')).LINKS.homes, homes);
}
async function handle(req, res) {
  let body = '';
  for await (const c of req) body += c;
  try { req.body = body && JSON.parse(body); } catch { /* để trống như Vercel */ }
  if (req.method === 'PUT' && delay) { const ms = delay; delay = 0; await new Promise(r => setTimeout(r, ms)); }
  res.status = c => { res.statusCode = c; return res; };
  res.json = o => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
  const run = api[req.url.split('?')[0]];
  if (run) await run(req, res); else res.status(404).end('khong co');
}
// stop() rồi start() là mất mạng rồi có lại: dữ liệu và cổng giữ nguyên.
export const start = async options => {
  if (!deploy) await redeploy(options);
  server = http.createServer(handle);
  await new Promise(done => server.listen(port, '127.0.0.1', done));
  port = server.address().port;
  return url();
};
export const stop = () => new Promise(done => { server.close(done); server.closeAllConnections(); });
export const url = () => 'http://127.0.0.1:' + port;
export const slowPut = ms => { delay = ms; };
export const sql = async q => (await db.query(q)).rows;

export const owner = (password = PASSWORD) => ({ 'x-app-password': encodeURIComponent(password) });
export const bearer = token => ({ authorization: 'Bearer ' + token });
export async function call(route, method = 'GET', headers = {}, body) {
  const r = await fetch(url() + '/api/' + route, { method, headers: { ...headers, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
}
export const login = (username, password) => call('login', 'POST', {}, { username, password });
