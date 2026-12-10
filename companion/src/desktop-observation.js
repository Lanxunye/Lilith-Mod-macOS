'use strict';
const { randomInt, randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { existsSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const execute = promisify(execFile);
const MINUTE = 60_000;
const TICK = 10_000;
const RETENTION = 30 * 86_400_000;
const ID = /^[a-f0-9]{64}$/;
const DEFAULTS = { enabled: false, start: '09:00', end: '22:00', allow_vision: false, allow_chat: false };
const fault = code => Object.assign(new Error(code), { code });
const time = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value || '');
const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const dateOf = at => new Date(at).toLocaleDateString('en-CA');
const minuteOf = at => new Date(at).getHours() * 60 + new Date(at).getMinutes();
const clip = (value, size) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, size) : '';

function chooseSlots(now, config, draw = randomInt) {
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  const candidates = [];
  for (let at = Math.ceil((now + MINUTE) / MINUTE) * MINUTE; at < +next; at += MINUTE) {
    const local = minuteOf(at);
    if (local >= minutes(config.start) && local < minutes(config.end)) candidates.push(at);
  }
  if (!candidates.length) return [];
  const pairs = candidates.filter(at => candidates.at(-1) - at >= 60 * MINUTE);
  if (!pairs.length) return [candidates[draw(candidates.length)]];
  const first = pairs[draw(pairs.length)];
  const later = candidates.filter(at => at - first >= 60 * MINUTE);
  return [first, later[draw(later.length)]];
}

function validWindow(window) {
  return window && ID.test(window.id) && typeof window.app === 'string' && typeof window.title === 'string';
}

function candidatePaths() {
  const suffix = 'LilithWindowObserver.app/Contents/MacOS/LilithWindowObserver';
  return [path.resolve(__dirname, '../native-tools', suffix), path.resolve(__dirname, '../../.local-state', suffix), path.resolve(__dirname, '../../../../LilithMod/helpers', suffix)];
}

function nativeSource() {
  const helper = () => candidatePaths().find(existsSync);
  const supported = process.platform === 'darwin' && Number(os.release().split('.')[0]) >= 23;
  const availability = () => !supported ? 'unsupported' : helper() ? 'available' : 'helper_missing';
  return {
    availability,
    async run(command, args = []) {
      if (availability() !== 'available') return { status: availability() };
      try {
        const { stdout } = await execute(helper(), [command, ...args], { timeout: command === 'list' ? 8_000 : 30_000, maxBuffer: 3 * 1024 * 1024 });
        return JSON.parse(stdout);
      } catch { return { status: 'helper_failed' }; }
    }
  };
}

// Avoid retaining obvious credentials. The window grant and separate processing
// switches remain the primary boundary because OCR/redaction can miss text.
function localText(lines) {
  const normalized = Array.isArray(lines) ? lines.map(line => clip(line, 160)).filter(Boolean) : [];
  const sensitive = /(?:pass(?:word|code|phrase)|token|secret|api[ _-]?key|private key|verification code|验证码|驗證碼|密码|密碼|密钥|金鑰|口令|银行卡|信用卡|sk-[a-z0-9_-]{12,})/i;
  if (normalized.some(line => sensitive.test(line))) return { sensitive: true, text: '' };
  const substantial = normalized.filter(line => line.length >= 8);
  const relevant = substantial.filter(line => /error|fail|passed|warn|success|错误|报错|失败|成功|通过|警告/i.test(line));
  return { sensitive: false, text: [...new Set([...relevant, ...substantial])].slice(0, 3).join(' / ').slice(0, 360) };
}

class DesktopObservation {
  constructor({ store, source = nativeSource(), now = Date.now, draw = randomInt, vision, visionDestination, recall, autoTick = true } = {}) {
    Object.assign(this, { store, source, now, draw, vision, visionDestination, recall });
    this.owner = store.ownerId;
    const db = store.db;
    db.exec(`CREATE TABLE IF NOT EXISTS screen_settings(owner TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS screen_grants(owner TEXT NOT NULL, id TEXT NOT NULL, app TEXT NOT NULL, PRIMARY KEY(owner,id));
      CREATE TABLE IF NOT EXISTS screen_days(owner TEXT NOT NULL, day TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(owner,day));
      CREATE TABLE IF NOT EXISTS screen_slots(owner TEXT NOT NULL, day TEXT NOT NULL, due INTEGER NOT NULL, result TEXT NOT NULL, PRIMARY KEY(owner,day,due));
      CREATE TABLE IF NOT EXISTS screen_observations(owner TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, mode TEXT NOT NULL, app TEXT NOT NULL, summary TEXT NOT NULL, source TEXT NOT NULL, destination TEXT NOT NULL DEFAULT '', PRIMARY KEY(owner,id));
      CREATE INDEX IF NOT EXISTS screen_observation_time ON screen_observations(owner,at DESC);`);
    this.prune();
    if (autoTick) this.timer = setInterval(() => { void this.tick().catch(() => { this.lastStatus = 'observer_failed'; }); }, TICK).unref();
  }

  config() {
    const row = this.store.db.prepare('SELECT body FROM screen_settings WHERE owner=?').get(this.owner);
    return { ...DEFAULTS, ...(row && JSON.parse(row.body)) };
  }

  settings(update) {
    if (!update || Array.isArray(update) || typeof update !== 'object' || Object.keys(update).some(key => !Object.hasOwn(DEFAULTS, key))) throw fault('desktop_observation_invalid_settings');
    const next = { ...this.config(), ...update };
    if (![next.enabled, next.allow_vision, next.allow_chat].every(v => typeof v === 'boolean') || !time(next.start) || !time(next.end) || minutes(next.end) <= minutes(next.start)) throw fault('desktop_observation_invalid_settings');
    if (Object.hasOwn(update, 'allow_vision')) {
      next.vision_approved = next.allow_vision ? this.visionDestination?.() || '' : '';
      if (next.allow_vision && !next.vision_approved) throw fault('desktop_observation_vision_unavailable');
    }
    this.store.db.prepare('INSERT INTO screen_settings VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET body=excluded.body').run(this.owner, JSON.stringify(next));
    this.active = null;
    this.revision = (this.revision || 0) + 1;
    return this.status();
  }

  grants() {
    return this.store.db.prepare('SELECT id,app FROM screen_grants WHERE owner=? ORDER BY app,id').all(this.owner);
  }

  async windows(requestPermission = false) {
    const result = await this.source.run(requestPermission ? 'request' : 'list');
    this.lastStatus = result.status;
    const windows = Array.isArray(result.windows) ? result.windows.filter(validWindow).map(w => ({ id: w.id, app: clip(w.app, 80), title: clip(w.title, 150), foreground: w.foreground === true })) : [];
    return { status: result.status, windows };
  }

  async grant(id) {
    if (!ID.test(id || '')) throw fault('desktop_observation_invalid_window');
    const { windows } = await this.windows();
    const match = windows.find(window => window.id === id);
    if (!match) throw fault('desktop_observation_window_gone');
    const grants = this.grants();
    if (grants.length >= 30 && !grants.some(window => window.id === id)) throw fault('desktop_observation_grant_limit');
    this.store.db.prepare('INSERT OR IGNORE INTO screen_grants VALUES (?,?,?)').run(this.owner, id, match.app);
    return this.status();
  }

  revoke(id) {
    if (!ID.test(id || '')) throw fault('desktop_observation_invalid_window');
    this.store.db.prepare('DELETE FROM screen_grants WHERE owner=? AND id=?').run(this.owner, id);
    if (this.active?.id === id) this.active = null;
    return this.status();
  }

  history() {
    return this.store.db.prepare('SELECT id,at,mode,app,summary,source,destination FROM screen_observations WHERE owner=? AND at>=? ORDER BY at DESC LIMIT 40').all(this.owner, this.now() - RETENTION);
  }

  forget(id) {
    if (!/^[0-9a-f-]{36}$/.test(id || '')) throw fault('desktop_observation_invalid_record');
    this.store.db.prepare('DELETE FROM screen_observations WHERE owner=? AND id=?').run(this.owner, id);
    this.revision = (this.revision || 0) + 1;
    return this.status();
  }

  status() {
    const slots = this.store.db.prepare('SELECT result FROM screen_slots WHERE owner=? AND day=? ORDER BY due').all(this.owner, dateOf(this.now()));
    return { config: this.config(), grants: this.grants(), records: this.history(), slots: slots.map(row => row.result),
      availability: this.source.availability(), last_status: this.lastStatus || '', vision_destination: this.visionDestination?.() || '', chat_available: !!this.recall,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
  }

  prune() {
    const cutoff = this.now() - RETENTION, db = this.store.db;
    db.prepare('DELETE FROM screen_slots WHERE owner=? AND due<?').run(this.owner, cutoff);
    db.prepare('DELETE FROM screen_days WHERE owner=? AND created_at<?').run(this.owner, cutoff);
    db.prepare('DELETE FROM screen_observations WHERE owner=? AND at<?').run(this.owner, cutoff);
  }

  plan(day, now, config) {
    const db = this.store.db;
    if (db.prepare('SELECT 1 FROM screen_days WHERE owner=? AND day=?').get(this.owner, day)) return;
    db.exec('BEGIN IMMEDIATE');
    try {
      const created = db.prepare('INSERT OR IGNORE INTO screen_days VALUES (?,?,?)').run(this.owner, day, now);
      if (created.changes) for (const due of chooseSlots(now, config, this.draw)) db.prepare("INSERT INTO screen_slots VALUES (?,?,?,'pending')").run(this.owner, day, due);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    this.prune();
  }

  async tick() {
    if (this.closed || this.runningTick) return;
    this.runningTick = this.runTick();
    try { await this.runningTick; } finally { this.runningTick = null; }
  }

  async runTick() {
    const now = this.now(), day = dateOf(now), db = this.store.db;
    if (this.prunedDay !== day) { this.prune(); this.prunedDay = day; }
    const config = this.config();
    if (!config.enabled || this.source.availability() !== 'available') return;
    this.plan(day, now, config);
    db.prepare("UPDATE screen_slots SET result='missed' WHERE owner=? AND result IN ('pending','claimed') AND due<?").run(this.owner, now - 2 * TICK);
    const slot = db.prepare("SELECT due FROM screen_slots WHERE owner=? AND day=? AND result='pending' AND due<=? ORDER BY due LIMIT 1").get(this.owner, day, now + MINUTE);
    if (!slot) { this.active = null; return; }
    const revision = this.revision;
    const inHours = minuteOf(now) >= minutes(config.start) && minuteOf(now) < minutes(config.end);
    const grants = this.grants();
    const scan = inHours && grants.length ? await this.windows() : { windows: [], status: inHours ? 'no_grants' : 'outside_hours' };
    if (this.closed || this.revision !== revision) return;
    const current = scan.windows.find(window => window.foreground);
    const allowed = current && this.grants().some(g => g.id === current.id);
    if (allowed) {
      const previous = this.active;
      const since = previous?.id === current.id && now - previous.last <= 2 * TICK ? previous.since : now;
      this.active = { id: current.id, since, last: now };
    } else this.active = null;
    if (slot.due > now) return;
    const claim = db.prepare("UPDATE screen_slots SET result='claimed' WHERE owner=? AND day=? AND due=? AND result='pending'").run(this.owner, day, slot.due);
    if (!claim.changes) return;
    let outcome;
    if (!this.active) outcome = scan.status === 'ready' ? 'no_allowed_foreground' : scan.status;
    else if (now - this.active.since < 45_000) outcome = 'window_unstable';
    else if (this.runningCapture) outcome = 'busy';
    else outcome = (await this.capture(this.active.id, 'random')).status;
    db.prepare('UPDATE screen_slots SET result=? WHERE owner=? AND day=? AND due=?').run(outcome, this.owner, day, slot.due);
  }

  async capture(id, mode = 'manual') {
    if (!ID.test(id || '')) throw fault('desktop_observation_invalid_window');
    if (this.closed || this.runningCapture) return { status: 'busy' };
    this.runningCapture = this.readFrame(id, mode);
    try { return await this.runningCapture; } finally { this.runningCapture = null; }
  }

  async readFrame(id, mode) {
    const config = this.config(), revision = this.revision;
    const automatic = mode === 'random';
    const stillAllowed = () => !this.closed && this.revision === revision && (!automatic || this.grants().some(w => w.id === id));
    if (!stillAllowed() || automatic && !config.enabled) return { status: 'cancelled' };
    const visionDestination = config.allow_vision && config.vision_approved === this.visionDestination?.() ? config.vision_approved : '';
    const result = await this.source.run('capture', [id, ...(automatic ? ['--foreground'] : []), ...(visionDestination ? ['--image'] : [])]);
    if (!stillAllowed()) return { status: 'cancelled' };
    if (result.status !== 'observed') return { status: result.status };
    if (!validWindow(result.window) || result.window.id !== id || automatic && !result.window.foreground) return { status: 'window_changed' };
    const ocr = localText(result.lines);
    if (ocr.sensitive) return { status: 'sensitive_text' };
    const app = clip(result.window.app, 80);
    let summary = ocr.text, source = 'ocr', destination = '';
    if (summary.length < 32 && visionDestination && visionDestination === this.visionDestination?.() && this.vision && typeof result.image === 'string' && result.image.length <= 2_800_000) {
      try {
        destination = visionDestination;
        const description = await this.vision(Buffer.from(result.image, 'base64'), visionDestination, stillAllowed);
        if (!stillAllowed()) return { status: 'cancelled' };
        const cleaned = localText([clip(description, 160)]);
        if (cleaned.sensitive) return { status: 'sensitive_text' };
        if (cleaned.text) { summary = cleaned.text; source = 'vision'; }
      } catch { /* OCR remains usable on visual service failure. */ }
    }
    if (!stillAllowed()) return { status: 'cancelled' };
    if (!summary) return { status: 'no_readable_content', destination };
    const record = { id: randomUUID(), at: this.now(), mode, app, summary, source, destination };
    this.store.db.prepare('INSERT INTO screen_observations VALUES (?,?,?,?,?,?,?,?)').run(this.owner, record.id, record.at, mode, app, summary, source, destination);
    this.prune();
    return { status: 'observed', record };
  }

  async ask(question) {
    const query = clip(question, 500);
    if (!query || !this.config().allow_chat || !this.recall) throw fault('desktop_observation_chat_unavailable');
    if (this.recalling) throw fault('desktop_observation_busy');
    const revision = this.revision;
    const history = this.history();
    const older = query.match(/前天|昨天|昨日|今天|今日/)?.[0];
    const day = older ? new Date(this.now()) : null;
    if (day) day.setDate(day.getDate() - (older === '前天' ? 2 : ['昨天','昨日'].includes(older) ? 1 : 0));
    const observations = history.filter(record => !day || dateOf(record.at) === dateOf(+day)).slice(0, 6).map(({ at, app, summary, source, mode }) => ({ at: new Date(at).toISOString(), app, summary, source, mode }));
    if (!observations.length) return { status: 'no_observations', text: '' };
    this.recalling = this.recall(query, observations);
    try {
      const reply = await this.recalling;
      return this.closed || revision !== this.revision ? { status: 'cancelled', text: '' } : { status: 'ok', text: clip(reply, 1000) };
    } finally { this.recalling = null; }
  }

  async close() {
    this.closed = true;
    clearInterval(this.timer);
    await Promise.allSettled([this.runningTick, this.runningCapture, this.recalling]);
  }
}

module.exports = { DesktopObservation, chooseSlots, localText };
