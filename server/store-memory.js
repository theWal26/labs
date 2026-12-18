/**
 * Memory + JSON-file backend.
 *
 * Used when DATABASE_URL is not set — local testing, or a quick trial before
 * Postgres is wired up. NOT suitable for the deployed app: Replit's deployment
 * filesystem resets on publish, so this data would not survive.
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'data-store.json');

let users = [];
let records = new Map();   // id -> {id, data, city, rev, deleted, updated_at, updated_by}
let cursor = 0;
let epoch = 1;   // bumped on truncate; forces every client to resync from scratch
let dirty = false;

const normCity = v => String(v || '').trim().toUpperCase().replace(/\s+/g, ' ');

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    users = raw.users || [];
    cursor = raw.cursor || 0;
    epoch = raw.epoch || 1;
    records = new Map((raw.records || []).map(r => [Number(r.id), r]));
  } catch (e) { /* first run */ }
}

// Debounced so a burst of edits doesn't rewrite the file each time
let timer = null;
function persist() {
  dirty = true;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    if (!dirty) return;
    dirty = false;
    const tmp = FILE + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify({ users, cursor, epoch, records: [...records.values()] }));
      fs.renameSync(tmp, FILE);
    } catch (e) { console.error('persist failed:', e.message); }
  }, 1000);
}

module.exports = {
  kind: 'memory',

  async init() { load(); return this; },

  /* ---------------- users ---------------- */
  async listUsers() { return users.slice(); },
  async getUser(email) { return users.find(u => u.email === email) || null; },
  async addUser(u) { users.push(u); persist(); return u; },
  async updateUser(email, patch) {
    const i = users.findIndex(u => u.email === email);
    if (i === -1) return null;
    users[i] = { ...users[i], ...patch };
    persist();
    return users[i];
  },
  async deleteUser(email) {
    users = users.filter(u => u.email !== email);
    persist();
    return true;
  },

  /* ---------------- records ---------------- */
  async recordsSince(since, limit, cities) {
    const set = cities ? new Set(cities.map(normCity)) : null;
    const rows = [...records.values()]
      .filter(r => r.rev > since && (!set || set.has(r.city)))
      .sort((a, b) => a.rev - b.rev)
      .slice(0, limit);
    const maxRev = rows.length ? rows[rows.length - 1].rev : since;
    const more = rows.length === limit;
    return {
      rows: rows.map(r => (r.deleted ? { id: r.id, deleted: true } : { ...r.data, id: r.id })),
      cursor: more ? maxRev : cursor,
      hasMore: more
    };
  },

  async countRecords(cities) {
    const set = cities ? new Set(cities.map(normCity)) : null;
    let n = 0;
    for (const r of records.values()) if (!r.deleted && (!set || set.has(r.city))) n++;
    return n;
  },

  async citiesForIds(ids) {
    const out = new Map();
    ids.forEach(id => {
      const r = records.get(Number(id));
      if (r && !r.deleted) out.set(Number(id), r.city);
    });
    return out;
  },

  async patchRecord(id, changes, base, byEmail) {
    const cur = records.get(Number(id));
    if (!cur || cur.deleted) return null;
    const conflicts = [];
    if (base) {
      for (const k of Object.keys(changes)) {
        const server = cur.data[k] === undefined ? '' : String(cur.data[k]);
        const expected = base[k] === undefined ? '' : String(base[k]);
        if (server !== expected) conflicts.push(k);
      }
    }
    const data = { ...cur.data, ...changes };
    data.last_modified_by = byEmail;
    data.last_modified_date = new Date().toISOString().slice(0, 19).replace('T', ' ');
    if (conflicts.length) {
      data.conflict_note = 'Changed by someone else while you were editing: ' + conflicts.join(', ');
      data.conflict_with = (cur.data.last_modified_by || 'unknown') + ' / ' + byEmail;
    }
    cur.data = data;
    cur.city = normCity(data.City);
    cur.rev = ++cursor;
    cur.updated_by = byEmail;
    cur.updated_at = new Date().toISOString();
    persist();
    return { record: { ...data, id: cur.id }, conflicts };
  },

  async bulkUpsert(list, byEmail) {
    let added = 0, updated = 0;
    let maxId = 0;
    for (const r of records.values()) if (r.id > maxId) maxId = r.id;
    for (const incoming of list) {
      const id = Number(incoming.id);
      const existing = (id && records.get(id)) || null;
      if (existing) {
        existing.data = { ...existing.data, ...incoming };
        existing.city = normCity(existing.data.City);
        existing.rev = ++cursor;
        existing.updated_by = byEmail;
        existing.deleted = false;
        updated++;
      } else {
        const newId = id && !records.has(id) ? id : ++maxId;
        if (newId > maxId) maxId = newId;
        const data = { ...incoming, id: newId };
        records.set(newId, {
          id: newId, data, city: normCity(data.City),
          rev: ++cursor, deleted: false, updated_by: byEmail,
          updated_at: new Date().toISOString()
        });
        added++;
      }
    }
    persist();
    return { added, updated, cursor };
  },

  async bulkPatch(updates, byEmail) {
    let n = 0;
    for (const u of updates) {
      const cur = records.get(Number(u.id));
      if (!cur || cur.deleted) continue;
      cur.data = { ...cur.data, ...u.changes, last_modified_by: byEmail,
        last_modified_date: new Date().toISOString().slice(0, 19).replace('T', ' ') };
      cur.city = normCity(cur.data.City);
      cur.rev = ++cursor;
      cur.updated_by = byEmail;
      n++;
    }
    persist();
    return { updated: n, cursor };
  },

  async deleteRecord(id, byEmail) {
    const cur = records.get(Number(id));
    if (!cur) return false;
    cur.deleted = true;
    cur.rev = ++cursor;
    cur.updated_by = byEmail;
    persist();
    return true;
  },

  // A truncate can't be expressed as a delta, so the epoch changes and every
  // client throws its cache away and reloads.
  async clearRecords() {
    records = new Map();
    cursor++;
    epoch++;
    persist();
    return true;
  },

  async currentCursor() { return cursor; },
  async currentEpoch() { return epoch; }
};
