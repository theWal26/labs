/**
 * PostgreSQL backend — the one used in production.
 *
 * Records are stored as JSONB so a new spreadsheet column never needs a schema
 * migration. A global sequence supplies a monotonic `rev` per row, which is what
 * makes cheap delta sync possible: the client remembers the highest rev it has
 * seen and asks only for rows above it.
 */
const { Pool } = require('pg');

const normCity = v => String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');

let pool = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS app_users (
  email           TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  role            TEXT NOT NULL DEFAULT 'user',
  assigned_cities JSONB NOT NULL DEFAULT '[]'::jsonb,
  created         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE SEQUENCE IF NOT EXISTS record_rev_seq;

CREATE TABLE IF NOT EXISTS records (
  id         BIGINT PRIMARY KEY,
  data       JSONB NOT NULL,
  city       TEXT,
  rev        BIGINT NOT NULL,
  deleted    BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS app_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO app_meta (key, value) VALUES ('epoch', '1')
  ON CONFLICT (key) DO NOTHING;

CREATE INDEX IF NOT EXISTS records_rev_idx  ON records (rev);
CREATE INDEX IF NOT EXISTS records_city_idx ON records (city);
`;

module.exports = {
  kind: 'postgres',

  async init() {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || '')
        ? false : { rejectUnauthorized: false },
      max: 5,
      idleTimeoutMillis: 30000
    });
    await pool.query(SCHEMA);
    return this;
  },

  /* ---------------- users ---------------- */
  async listUsers() {
    const { rows } = await pool.query(
      'SELECT email, name, role, assigned_cities, created FROM app_users ORDER BY created');
    return rows.map(r => ({
      email: r.email, name: r.name, role: r.role,
      assignedCities: r.assigned_cities || [], created: r.created
    }));
  },

  async getUser(email) {
    const { rows } = await pool.query(
      'SELECT email, name, role, assigned_cities, created FROM app_users WHERE email=$1', [email]);
    if (!rows[0]) return null;
    const r = rows[0];
    return { email: r.email, name: r.name, role: r.role,
      assignedCities: r.assigned_cities || [], created: r.created };
  },

  async addUser(u) {
    await pool.query(
      `INSERT INTO app_users (email, name, role, assigned_cities, created)
       VALUES ($1,$2,$3,$4::jsonb, now())`,
      [u.email, u.name, u.role, JSON.stringify(u.assignedCities || [])]);
    return u;
  },

  async updateUser(email, patch) {
    const cur = await this.getUser(email);
    if (!cur) return null;
    const next = { ...cur, ...patch };
    await pool.query(
      'UPDATE app_users SET name=$2, role=$3, assigned_cities=$4::jsonb WHERE email=$1',
      [email, next.name, next.role, JSON.stringify(next.assignedCities || [])]);
    return next;
  },

  async deleteUser(email) {
    await pool.query('DELETE FROM app_users WHERE email=$1', [email]);
    return true;
  },

  /* ---------------- records ---------------- */
  async recordsSince(since, limit, cities) {
    const params = [since, limit];
    let where = 'rev > $1';
    if (cities) { params.push(cities.map(normCity)); where += ' AND city = ANY($3)'; }
    const { rows } = await pool.query(
      `SELECT id, data, rev, deleted FROM records WHERE ${where} ORDER BY rev ASC LIMIT $2`, params);
    const more = rows.length === limit;
    const cursor = more ? Number(rows[rows.length - 1].rev) : await this.currentCursor();
    return {
      rows: rows.map(r => (r.deleted ? { id: Number(r.id), deleted: true }
                                     : { ...r.data, id: Number(r.id) })),
      cursor, hasMore: more
    };
  },

  async countRecords(cities) {
    const params = [];
    let where = 'deleted = false';
    if (cities) { params.push(cities.map(normCity)); where += ' AND city = ANY($1)'; }
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM records WHERE ${where}`, params);
    return rows[0].n;
  },

  async citiesForIds(ids) {
    if (!ids.length) return new Map();
    const { rows } = await pool.query(
      'SELECT id, city FROM records WHERE id = ANY($1) AND deleted = false', [ids.map(Number)]);
    return new Map(rows.map(r => [Number(r.id), r.city]));
  },

  // Row-level lock so two simultaneous saves can't interleave into a lost update
  async patchRecord(id, changes, base, byEmail) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'SELECT data, deleted FROM records WHERE id=$1 FOR UPDATE', [id]);
      if (!rows[0] || rows[0].deleted) { await client.query('ROLLBACK'); return null; }

      const current = rows[0].data;
      const conflicts = [];
      if (base) {
        for (const k of Object.keys(changes)) {
          const server = current[k] === undefined ? '' : String(current[k]);
          const expected = base[k] === undefined ? '' : String(base[k]);
          if (server !== expected) conflicts.push(k);
        }
      }
      const data = { ...current, ...changes };
      data.last_modified_by = byEmail;
      data.last_modified_date = new Date().toISOString().slice(0, 19).replace('T', ' ');
      if (conflicts.length) {
        data.conflict_note = 'Changed by someone else while you were editing: ' + conflicts.join(', ');
        data.conflict_with = (current.last_modified_by || 'unknown') + ' / ' + byEmail;
      }
      await client.query(
        `UPDATE records SET data=$2::jsonb, city=$3, rev=nextval('record_rev_seq'),
                            updated_at=now(), updated_by=$4 WHERE id=$1`,
        [id, JSON.stringify(data), normCity(data.City), byEmail]);
      await client.query('COMMIT');
      return { record: { ...data, id: Number(id) }, conflicts };
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  },

  async bulkUpsert(list, byEmail) {
    if (!list.length) return { added: 0, updated: 0 };
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: mx } = await client.query('SELECT COALESCE(MAX(id),0)::bigint AS m FROM records');
      let maxId = Number(mx[0].m);

      const ids = list.map(r => Number(r.id)).filter(n => Number.isFinite(n) && n > 0);
      const existing = new Map();
      if (ids.length) {
        const { rows } = await client.query('SELECT id, data FROM records WHERE id = ANY($1)', [ids]);
        rows.forEach(r => existing.set(Number(r.id), r.data));
      }

      let added = 0, updated = 0;
      const values = [];
      for (const incoming of list) {
        const id = Number(incoming.id);
        const prev = id ? existing.get(id) : null;
        let finalId, data;
        if (prev) { finalId = id; data = { ...prev, ...incoming }; updated++; }
        else { finalId = (id && !existing.has(id)) ? id : ++maxId;
               if (finalId > maxId) maxId = finalId;
               data = { ...incoming }; added++; }
        data.id = finalId;
        values.push([finalId, JSON.stringify(data), normCity(data.City), byEmail]);
      }

      // chunked multi-row upsert keeps the parameter count under Postgres' limit
      const CHUNK = 200;
      for (let i = 0; i < values.length; i += CHUNK) {
        const slice = values.slice(i, i + CHUNK);
        const params = [];
        const tuples = slice.map((v, j) => {
          const b = j * 4;
          params.push(v[0], v[1], v[2], v[3]);
          return `($${b + 1}::bigint, $${b + 2}::jsonb, $${b + 3}, nextval('record_rev_seq'), false, now(), $${b + 4})`;
        }).join(',');
        await client.query(
          `INSERT INTO records (id, data, city, rev, deleted, updated_at, updated_by)
           VALUES ${tuples}
           ON CONFLICT (id) DO UPDATE SET
             data = EXCLUDED.data, city = EXCLUDED.city,
             rev = EXCLUDED.rev, deleted = false,
             updated_at = now(), updated_by = EXCLUDED.updated_by`, params);
      }
      await client.query('COMMIT');
      return { added, updated };
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  },

  async bulkPatch(updates, byEmail) {
    if (!updates.length) return { updated: 0 };
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
      let n = 0;
      const CHUNK = 200;
      for (let i = 0; i < updates.length; i += CHUNK) {
        for (const u of updates.slice(i, i + CHUNK)) {
          const patch = { ...u.changes, last_modified_by: byEmail, last_modified_date: stamp };
          const { rowCount } = await client.query(
            `UPDATE records
                SET data = data || $2::jsonb,
                    city = COALESCE(NULLIF(upper(trim($2::jsonb->>'City')),''), city),
                    rev = nextval('record_rev_seq'), updated_at = now(), updated_by = $3
              WHERE id = $1 AND deleted = false`,
            [Number(u.id), JSON.stringify(patch), byEmail]);
          n += rowCount;
        }
      }
      await client.query('COMMIT');
      return { updated: n };
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  },

  async deleteRecord(id, byEmail) {
    const { rowCount } = await pool.query(
      `UPDATE records SET deleted=true, rev=nextval('record_rev_seq'),
                          updated_at=now(), updated_by=$2 WHERE id=$1`, [id, byEmail]);
    return rowCount > 0;
  },

  // A truncate can't be expressed as a delta, so the epoch changes and every
  // client throws its cache away and reloads.
  async clearRecords() {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM records');
      await client.query(
        `INSERT INTO app_meta (key, value) VALUES ('epoch','2')
         ON CONFLICT (key) DO UPDATE SET value = ((app_meta.value)::bigint + 1)::text`);
      await client.query('COMMIT');
      return true;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally { client.release(); }
  },

  async currentCursor() {
    const { rows } = await pool.query('SELECT COALESCE(MAX(rev),0)::bigint AS c FROM records');
    return Number(rows[0].c);
  },

  async currentEpoch() {
    const { rows } = await pool.query(`SELECT value FROM app_meta WHERE key='epoch'`);
    return Number((rows[0] && rows[0].value) || 1);
  }
};
