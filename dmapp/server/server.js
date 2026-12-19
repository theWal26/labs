/**
 * Bergen Records server — shared data edition.
 *
 * Users AND records both live in Postgres. There is exactly one dataset: the
 * admin imports it once, everyone else reads and edits the same rows.
 *
 * Set DATABASE_URL to use Postgres (required in production — Replit's deployment
 * filesystem resets on publish). Without it the server falls back to a local
 * JSON file, which is fine for trying things out and nothing more.
 */
const http = require('http');
const fs   = require('fs');
const path = require('path');
const zlib = require('zlib');

const PORT     = process.env.PORT || 3000;
const PUBLIC   = path.join(__dirname, 'public');
const PASSCODE = (process.env.APP_PASSCODE || '').trim();
const PAGE     = 2000;   // records per sync page

let store = null;

/* ---------------------------------------------------------------- helpers */
function send(res, code, obj, req) {
  let body = Buffer.from(JSON.stringify(obj));
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, x-user-email',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS'
  };
  // The full dataset is ~12.6 MB of JSON but ~0.76 MB gzipped, so this matters
  const accepts = req && String(req.headers['accept-encoding'] || '').includes('gzip');
  if (accepts && body.length > 1024) {
    body = zlib.gzipSync(body, { level: 6 });
    headers['Content-Encoding'] = 'gzip';
  }
  headers['Content-Length'] = body.length;
  res.writeHead(code, headers);
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > 64 * 1024 * 1024) { req.destroy(); return reject(new Error('body too large')); }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new Error('invalid JSON')); }
    });
    req.on('error', reject);
  });
}

const norm = e => String(e || '').trim().toLowerCase();
const caller = req => store.getUser(norm(req.headers['x-user-email']));
// null means "no restriction"; admins and users with no cities assigned see everything
const scopeFor = u => (u.role === 'admin' || !(u.assignedCities || []).length) ? null : u.assignedCities;
const normCity = v => String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');
// Reads are scoped by city; writes must be too, or a user could edit records
// they cannot even see.
async function allowedIds(me, ids) {
  const scope = scopeFor(me);
  if (!scope) return null;                       // no restriction
  const allow = new Set(scope.map(normCity));
  const cities = await store.citiesForIds(ids);
  return new Set([...cities.entries()].filter(([, c]) => allow.has(c)).map(([id]) => id));
}

/* ---------------------------------------------------------------- static */
const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8',
  '.png':'image/png', '.jpg':'image/jpeg', '.svg':'image/svg+xml', '.ico':'image/x-icon' };

function serveStatic(req, res) {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.join(PUBLIC, path.normalize(rel).replace(/^(\.\.[\/\\])+/, ''));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    if (String(req.headers['accept-encoding'] || '').includes('gzip') && data.length > 1024) {
      const gz = zlib.gzipSync(data, { level: 6 });
      res.writeHead(200, { 'Content-Type': type, 'Content-Encoding': 'gzip',
        'Content-Length': gz.length, 'Cache-Control': 'no-cache' });
      return res.end(gz);
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

/* ---------------------------------------------------------------- routes */
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {}, req);
  const [url, qs] = req.url.split('?');
  const q = new URLSearchParams(qs || '');
  if (!url.startsWith('/api/')) return serveStatic(req, res);

  try {
    /* ---- status / setup / login ---- */
    if (url === '/api/status' && req.method === 'GET') {
      const users = await store.listUsers();
      return send(res, 200, {
        ok: true, storage: store.kind,
        epoch: await store.currentEpoch(),
        hasAdmin: users.some(u => u.role === 'admin'),
        userCount: users.length,
        passcodeRequired: !!PASSCODE
      }, req);
    }

    if (url === '/api/setup' && req.method === 'POST') {
      const b = await readBody(req);
      const users = await store.listUsers();
      if (users.some(u => u.role === 'admin'))
        return send(res, 409, { error: 'An admin already exists. Ask them to add you.' }, req);
      if (PASSCODE && String(b.passcode || '').trim() !== PASSCODE)
        return send(res, 401, { error: 'Incorrect passcode' }, req);
      if (!b.email || !b.name)
        return send(res, 400, { error: 'Name and email are required' }, req);
      const admin = { email: norm(b.email), name: String(b.name).trim(), role: 'admin',
        assignedCities: [], created: new Date().toISOString() };
      await store.addUser(admin);
      console.log('admin created:', admin.email);
      return send(res, 200, { user: admin }, req);
    }

    if (url === '/api/login' && req.method === 'POST') {
      const b = await readBody(req);
      if (PASSCODE && String(b.passcode || '').trim() !== PASSCODE)
        return send(res, 401, { error: 'Incorrect passcode' }, req);
      const u = await store.getUser(norm(b.email));
      if (!u) return send(res, 404, { error: 'That email is not registered. Ask your admin to add you.' }, req);
      return send(res, 200, { user: u }, req);
    }

    /* ---- everything below needs a known caller ---- */
    const me = await caller(req);

    if (url === '/api/users' && req.method === 'GET') {
      if (!me) return send(res, 401, { error: 'Not logged in' }, req);
      const users = await store.listUsers();
      return send(res, 200, { users: me.role === 'admin' ? users : [me] }, req);
    }

    if (url === '/api/users' && req.method === 'POST') {
      if (!me || me.role !== 'admin') return send(res, 403, { error: 'Admin access required' }, req);
      const b = await readBody(req);
      if (!b.email || !b.name) return send(res, 400, { error: 'Name and email are required' }, req);
      if (await store.getUser(norm(b.email)))
        return send(res, 409, { error: 'That email already exists' }, req);
      const u = { email: norm(b.email), name: String(b.name).trim(),
        role: b.role === 'admin' ? 'admin' : 'user',
        assignedCities: Array.isArray(b.assignedCities) ? b.assignedCities : [],
        created: new Date().toISOString() };
      await store.addUser(u);
      return send(res, 200, { user: u }, req);
    }

    if (url.startsWith('/api/users/') && req.method === 'PATCH') {
      if (!me || me.role !== 'admin') return send(res, 403, { error: 'Admin access required' }, req);
      const target = norm(decodeURIComponent(url.slice('/api/users/'.length)));
      const b = await readBody(req);
      const users = await store.listUsers();
      const victim = users.find(u => u.email === target);
      if (!victim) return send(res, 404, { error: 'User not found' }, req);
      if (b.role === 'user' && victim.role === 'admin' && users.filter(u => u.role === 'admin').length === 1)
        return send(res, 409, { error: 'Promote another admin before stepping down — this is the only one.' }, req);
      const patch = {};
      if (b.name !== undefined) patch.name = String(b.name).trim();
      if (b.role === 'admin' || b.role === 'user') patch.role = b.role;
      if (Array.isArray(b.assignedCities)) patch.assignedCities = b.assignedCities;
      return send(res, 200, { user: await store.updateUser(target, patch) }, req);
    }

    if (url.startsWith('/api/users/') && req.method === 'DELETE') {
      if (!me || me.role !== 'admin') return send(res, 403, { error: 'Admin access required' }, req);
      const target = norm(decodeURIComponent(url.slice('/api/users/'.length)));
      const users = await store.listUsers();
      const victim = users.find(u => u.email === target);
      if (!victim) return send(res, 404, { error: 'User not found' }, req);
      if (victim.role === 'admin' && users.filter(u => u.role === 'admin').length === 1)
        return send(res, 409, { error: 'This is the only admin — promote someone else first.' }, req);
      await store.deleteUser(target);
      return send(res, 200, { ok: true }, req);
    }

    /* ---- records ---- */
    if (url === '/api/records' && req.method === 'GET') {
      if (!me) return send(res, 401, { error: 'Not logged in' }, req);
      const since = Math.max(0, parseInt(q.get('since') || '0', 10) || 0);
      const limit = Math.min(PAGE, Math.max(1, parseInt(q.get('limit') || PAGE, 10) || PAGE));
      const out = await store.recordsSince(since, limit, scopeFor(me));
      return send(res, 200, { records: out.rows, cursor: out.cursor, hasMore: out.hasMore,
        epoch: await store.currentEpoch() }, req);
    }

    if (url === '/api/records/stats' && req.method === 'GET') {
      if (!me) return send(res, 401, { error: 'Not logged in' }, req);
      return send(res, 200, {
        total: await store.countRecords(scopeFor(me)),
        cursor: await store.currentCursor(),
        epoch: await store.currentEpoch()
      }, req);
    }

    if (url === '/api/records/bulk' && req.method === 'POST') {
      if (!me || me.role !== 'admin') return send(res, 403, { error: 'Admin access required' }, req);
      const b = await readBody(req);
      if (!Array.isArray(b.records)) return send(res, 400, { error: 'records array required' }, req);
      let removed = 0;
      if (b.replace) {
        removed = await store.countRecords(null);
        await store.clearRecords();
      }
      const r = await store.bulkUpsert(b.records, me.email);
      return send(res, 200, { ...r, removed, replaced: !!b.replace,
        cursor: await store.currentCursor(), epoch: await store.currentEpoch() }, req);
    }

    if (url === '/api/records/bulk-patch' && req.method === 'POST') {
      if (!me) return send(res, 401, { error: 'Not logged in' }, req);
      const b = await readBody(req);
      if (!Array.isArray(b.updates)) return send(res, 400, { error: 'updates array required' }, req);
      const permitted = await allowedIds(me, b.updates.map(u => Number(u.id)));
      const list = permitted ? b.updates.filter(u => permitted.has(Number(u.id))) : b.updates;
      const skipped = b.updates.length - list.length;
      const r = await store.bulkPatch(list, me.email);
      return send(res, 200, { ...r, skipped, cursor: await store.currentCursor(),
        epoch: await store.currentEpoch() }, req);
    }

    if (url === '/api/records/clear' && req.method === 'POST') {
      if (!me || me.role !== 'admin') return send(res, 403, { error: 'Admin access required' }, req);
      const removed = await store.countRecords(null);
      await store.clearRecords();
      return send(res, 200, { ok: true, removed,
        cursor: await store.currentCursor(), epoch: await store.currentEpoch() }, req);
    }

    if (url.startsWith('/api/records/') && req.method === 'PATCH') {
      if (!me) return send(res, 401, { error: 'Not logged in' }, req);
      const id = Number(url.slice('/api/records/'.length));
      const b = await readBody(req);
      if (!b.changes || typeof b.changes !== 'object')
        return send(res, 400, { error: 'changes object required' }, req);
      const permitted = await allowedIds(me, [id]);
      if (permitted && !permitted.has(id))
        return send(res, 403, { error: 'That record is outside the cities assigned to you.' }, req);
      const out = await store.patchRecord(id, b.changes, b.base || null, me.email);
      if (!out) return send(res, 404, { error: 'Record not found' }, req);
      return send(res, 200, { ...out, cursor: await store.currentCursor() }, req);
    }

    if (url.startsWith('/api/records/') && req.method === 'DELETE') {
      if (!me || me.role !== 'admin') return send(res, 403, { error: 'Admin access required' }, req);
      const id = Number(url.slice('/api/records/'.length));
      const ok = await store.deleteRecord(id, me.email);
      return send(res, ok ? 200 : 404, ok ? { ok: true } : { error: 'Record not found' }, req);
    }

    return send(res, 404, { error: 'Unknown endpoint' }, req);
  } catch (err) {
    console.error(err);
    return send(res, 500, { error: err.message || 'Server error' }, req);
  }
});

/* ---------------------------------------------------------------- boot */
(async () => {
  const usePg = !!process.env.DATABASE_URL;
  try {
    store = await require(usePg ? './store-pg' : './store-memory').init();
  } catch (e) {
    console.error('\nStorage failed to start: ' + e.message);
    if (usePg) console.error('Check DATABASE_URL, and that "pg" is installed (npm install pg).');
    process.exit(1);
  }

  server.listen(PORT, '0.0.0.0', async () => {
    const users = await store.listUsers();
    const total = await store.countRecords(null);
    console.log('─'.repeat(62));
    console.log('  Bergen Records server on port ' + PORT);
    console.log('  Storage : ' + store.kind + (usePg ? '' : '   <-- NOT SAFE FOR DEPLOYMENT'));
    console.log('  Users   : ' + users.length + (users.some(u => u.role === 'admin') ? '' : '  (no admin yet)'));
    console.log('  Records : ' + total);
    console.log('  Passcode: ' + (PASSCODE ? 'ON' : 'off'));
    if (!usePg) console.log('\n  DATABASE_URL is not set, so data is in a local JSON file.\n' +
                            '  Replit resets the deployment filesystem on publish — set DATABASE_URL.');
    console.log('─'.repeat(62));
  });
})();
