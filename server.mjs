// Mogu Novel Studio Server v4.0 (Cross-Platform Zero-Dependency Node.js Server)
// Features: Multi-user Account Auth, Per-user Isolated Storage, AES-256-GCM Cloud Settings Sync,
//           Optional GitHub Private Vault Persistence (for free cloud hosts), Atomic Write & Rev Lock, SSE Proxy.

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT_DIR = path.dirname(__filename);
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, 'data'));
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const USERS_ROOT = path.join(DATA_DIR, 'users');
const SECRET_FILE = path.join(DATA_DIR, '.auth_secret');
const CLAIMED_FLAG = path.join(DATA_DIR, '.legacy_claimed');

// Legacy single-user folders (for smooth migration on local upgrades)
const LEGACY_PROJECTS_DIR = path.join(DATA_DIR, 'projects');
const LEGACY_HISTORY_DIR = path.join(DATA_DIR, 'history');
const LEGACY_BACKUPS_DIR = path.join(DATA_DIR, 'backups');

const PORT = Number(process.env.PORT || 3888);
const HOST = process.env.HOST || '0.0.0.0';
const AUTH_REQUIRED = process.env.AUTH_DISABLED !== '1';
const GH_STORAGE_REPO = (process.env.GITHUB_STORAGE_REPO || '').trim(); // e.g. "username/mogu-novel-vault"
const GH_STORAGE_TOKEN = (process.env.GITHUB_STORAGE_TOKEN || '').trim();
const GH_STORAGE_BRANCH = (process.env.GITHUB_STORAGE_BRANCH || 'main').trim();

for (const dir of [PUBLIC_DIR, DATA_DIR, USERS_ROOT, LEGACY_PROJECTS_DIR, LEGACY_HISTORY_DIR, LEGACY_BACKUPS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

function loadOrCreateAuthSecret() {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim().length >= 16) {
    return process.env.AUTH_SECRET.trim();
  }
  if (fs.existsSync(SECRET_FILE)) {
    const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
  return generated;
}

const AUTH_SECRET = loadOrCreateAuthSecret();
const SETTINGS_ENC_KEY = crypto.scryptSync(AUTH_SECRET, 'mogu-settings-aes-salt-v1', 32);

// Per-key async mutex for atomic project mutations
const lockChains = new Map();
async function withLock(lockKey, fn) {
  const prev = lockChains.get(lockKey) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => { release = resolve; });
  lockChains.set(lockKey, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (lockChains.get(lockKey) === next) {
      lockChains.delete(lockKey);
    }
  }
}

function sanitizeId(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

async function writeTextAtomic(targetPath, content) {
  const dir = path.dirname(targetPath);
  await fsp.mkdir(dir, { recursive: true });
  const tmpPath = `${targetPath}.${crypto.randomUUID()}.tmp`;
  await fsp.writeFile(tmpPath, content, 'utf8');
  try {
    await fsp.rename(tmpPath, targetPath);
  } catch {
    await fsp.copyFile(tmpPath, targetPath);
    await fsp.unlink(tmpPath).catch(() => {});
  }
}

// ============================================================================
// Optional Free-Cloud Persistence via Private GitHub Repo Vault
// ============================================================================
let vaultSyncTimer = null;
let vaultSyncRunning = false;
let vaultSyncPending = false;
let vaultRemoteSha = null;

async function ghApiRequest(method, apiPath, bodyObj = null) {
  const res = await fetch(`https://api.github.com${apiPath}`, {
    method,
    headers: {
      'Authorization': `Bearer ${GH_STORAGE_TOKEN}`,
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'MoguNovelStudio/4.0',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(bodyObj ? { 'Content-Type': 'application/json' } : {})
    },
    body: bodyObj ? JSON.stringify(bodyObj) : undefined
  });
  return res;
}

async function collectRelativeFiles(baseDir, relPrefix = '') {
  const out = {};
  if (!fs.existsSync(baseDir)) return out;
  const entries = await fsp.readdir(baseDir, { withFileTypes: true });
  for (const ent of entries) {
    const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
    const full = path.join(baseDir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === 'backups' || ent.name === 'exports') continue;
      Object.assign(out, await collectRelativeFiles(full, rel));
    } else if (ent.isFile() && (ent.name.endsWith('.json') || ent.name === '.legacy_claimed')) {
      out[rel] = await fsp.readFile(full, 'utf8');
    }
  }
  return out;
}

async function restoreFromGitHubVaultIfNeeded() {
  if (!GH_STORAGE_REPO || !GH_STORAGE_TOKEN) return;
  try {
    const res = await ghApiRequest('GET', `/repos/${GH_STORAGE_REPO}/contents/vault/state.json.gz?ref=${encodeURIComponent(GH_STORAGE_BRANCH)}`);
    if (res.status === 404) {
      console.log('[Vault] No existing snapshot in private GitHub vault yet.');
      return;
    }
    if (!res.ok) {
      console.warn(`[Vault] Failed to check GitHub vault: HTTP ${res.status}`);
      return;
    }
    const meta = await res.json();
    vaultRemoteSha = meta.sha || null;
    if (!meta.content) return;
    const gzBuf = Buffer.from(meta.content.replace(/\s+/g, ''), 'base64');
    const jsonStr = zlib.gunzipSync(gzBuf).toString('utf8');
    const snapshot = JSON.parse(jsonStr);
    if (!snapshot || typeof snapshot.files !== 'object') return;

    const localUsersExist = fs.existsSync(USERS_FILE);
    if (!localUsersExist) {
      for (const [relPath, fileContent] of Object.entries(snapshot.files)) {
        const safeRel = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
        const dest = path.join(DATA_DIR, safeRel);
        if (!dest.startsWith(DATA_DIR)) continue;
        await writeTextAtomic(dest, String(fileContent));
      }
      console.log(`[Vault] Restored ${Object.keys(snapshot.files).length} files from GitHub vault (${GH_STORAGE_REPO}).`);
    }
  } catch (err) {
    console.warn('[Vault] Restore warning:', err.message);
  }
}

async function flushGitHubVaultSync() {
  if (!GH_STORAGE_REPO || !GH_STORAGE_TOKEN) return;
  if (vaultSyncRunning) {
    vaultSyncPending = true;
    return;
  }
  vaultSyncRunning = true;
  try {
    const files = {};
    if (fs.existsSync(USERS_FILE)) {
      files['users.json'] = await fsp.readFile(USERS_FILE, 'utf8');
    }
    if (fs.existsSync(CLAIMED_FLAG)) {
      files['.legacy_claimed'] = '1';
    }
    const userFiles = await collectRelativeFiles(USERS_ROOT, 'users');
    Object.assign(files, userFiles);

    const payloadJson = JSON.stringify({ updatedAt: new Date().toISOString(), files });
    const gzBase64 = zlib.gzipSync(Buffer.from(payloadJson, 'utf8')).toString('base64');

    if (!vaultRemoteSha) {
      const check = await ghApiRequest('GET', `/repos/${GH_STORAGE_REPO}/contents/vault/state.json.gz?ref=${encodeURIComponent(GH_STORAGE_BRANCH)}`);
      if (check.ok) {
        const meta = await check.json();
        vaultRemoteSha = meta.sha || null;
      }
    }

    const putBody = {
      message: `sync: mogu novel vault (${new Date().toISOString()})`,
      content: gzBase64,
      branch: GH_STORAGE_BRANCH,
      ...(vaultRemoteSha ? { sha: vaultRemoteSha } : {})
    };
    const putRes = await ghApiRequest('PUT', `/repos/${GH_STORAGE_REPO}/contents/vault/state.json.gz`, putBody);
    if (putRes.ok) {
      const putData = await putRes.json();
      vaultRemoteSha = putData?.content?.sha || vaultRemoteSha;
    } else if (putRes.status === 409) {
      vaultRemoteSha = null;
      vaultSyncPending = true;
    } else {
      console.warn(`[Vault] Push failed HTTP ${putRes.status}`);
    }
  } catch (err) {
    console.warn('[Vault] Sync error:', err.message);
  } finally {
    vaultSyncRunning = false;
    if (vaultSyncPending) {
      vaultSyncPending = false;
      scheduleGitHubVaultSync(2000);
    }
  }
}

function scheduleGitHubVaultSync(delayMs = 3000) {
  if (!GH_STORAGE_REPO || !GH_STORAGE_TOKEN) return;
  clearTimeout(vaultSyncTimer);
  vaultSyncTimer = setTimeout(() => {
    flushGitHubVaultSync();
  }, delayMs);
}

// ============================================================================
// User Accounts, Scrypt Hashing, Signed Sessions & AES-256-GCM Settings Sync
// ============================================================================
function readUsersDb() {
  if (!fs.existsSync(USERS_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeUsersDb(users) {
  await writeTextAtomic(USERS_FILE, JSON.stringify(users, null, 2));
  scheduleGitHubVaultSync();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function signSessionToken(user, ttlDays = 30) {
  const payload = Buffer.from(JSON.stringify({
    uid: user.id,
    u: user.username,
    exp: Date.now() + ttlDays * 86400 * 1000
  }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.uid || !data.exp || Date.now() > data.exp) return null;
    const users = readUsersDb();
    const found = users.find((x) => x.id === data.uid);
    if (!found) return null;
    return { id: found.id, username: found.username, displayName: found.displayName || found.username };
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function getAuthenticatedUser(req) {
  if (!AUTH_REQUIRED) {
    return { id: 'local-default', username: 'local', displayName: '本地作者' };
  }
  const authHeader = req.headers['authorization'] || '';
  if (authHeader.startsWith('Bearer ')) {
    const u = verifySessionToken(authHeader.slice(7).trim());
    if (u) return u;
  }
  const cookies = parseCookies(req.headers['cookie']);
  if (cookies.mogu_session) {
    return verifySessionToken(cookies.mogu_session);
  }
  return null;
}

function getUserDirs(userId) {
  if (!AUTH_REQUIRED || userId === 'local-default') {
    return {
      projectsDir: LEGACY_PROJECTS_DIR,
      historyDir: LEGACY_HISTORY_DIR,
      backupsDir: LEGACY_BACKUPS_DIR,
      exportsDir: path.join(DATA_DIR, 'exports'),
      settingsFile: path.join(DATA_DIR, 'settings.enc.json')
    };
  }
  const base = path.join(USERS_ROOT, sanitizeId(userId));
  const dirs = {
    projectsDir: path.join(base, 'projects'),
    historyDir: path.join(base, 'history'),
    backupsDir: path.join(base, 'backups'),
    exportsDir: path.join(base, 'exports'),
    settingsFile: path.join(base, 'settings.enc.json')
  };
  for (const d of [dirs.projectsDir, dirs.historyDir, dirs.backupsDir, dirs.exportsDir]) {
    fs.mkdirSync(d, { recursive: true });
  }
  return dirs;
}

function countUnclaimedLegacyBooks() {
  if (fs.existsSync(CLAIMED_FLAG)) return 0;
  try {
    return fs.readdirSync(LEGACY_PROJECTS_DIR).filter((f) => f.endsWith('.json')).length;
  } catch {
    return 0;
  }
}

async function claimLegacyBooksForUser(userId) {
  if (fs.existsSync(CLAIMED_FLAG)) return 0;
  const dirs = getUserDirs(userId);
  let count = 0;
  try {
    const files = await fsp.readdir(LEGACY_PROJECTS_DIR);
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      const src = path.join(LEGACY_PROJECTS_DIR, f);
      const dest = path.join(dirs.projectsDir, f);
      if (!fs.existsSync(dest)) {
        await fsp.copyFile(src, dest);
        count++;
      }
      const bookId = path.basename(f, '.json');
      const legacyHist = path.join(LEGACY_HISTORY_DIR, bookId);
      if (fs.existsSync(legacyHist)) {
        const destHist = path.join(dirs.historyDir, bookId);
        await fsp.mkdir(destHist, { recursive: true });
        for (const hf of await fsp.readdir(legacyHist)) {
          if (hf.endsWith('.json')) {
            await fsp.copyFile(path.join(legacyHist, hf), path.join(destHist, hf));
          }
        }
      }
    }
    if (count > 0) {
      await writeTextAtomic(CLAIMED_FLAG, new Date().toISOString());
    }
  } catch {}
  return count;
}

function encryptJson(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SETTINGS_ENC_KEY, iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: enc.toString('base64')
  };
}

function decryptJson(payload) {
  if (!payload || !payload.iv || !payload.tag || !payload.data) return null;
  const decipher = crypto.createDecipheriv('aes-256-gcm', SETTINGS_ENC_KEY, Buffer.from(payload.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
  const dec = Buffer.concat([decipher.update(Buffer.from(payload.data, 'base64')), decipher.final()]);
  return JSON.parse(dec.toString('utf8'));
}

// Simple login brute-force rate limiter (per IP)
const loginAttempts = new Map();
function checkLoginRateLimit(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec) return true;
  if (now - rec.firstAt > 10 * 60 * 1000) {
    loginAttempts.delete(ip);
    return true;
  }
  return rec.count < 12;
}
function recordLoginFailure(ip) {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now - rec.firstAt > 10 * 60 * 1000) {
    loginAttempts.set(ip, { count: 1, firstAt: now });
  } else {
    rec.count++;
  }
}

// ============================================================================
// HTTP Helpers & Project File Helpers
// ============================================================================
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8'
};

function sendJson(res, obj, statusCode = 200, extraHeaders = {}) {
  const body = Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': body.length,
    ...extraHeaders
  });
  res.end(body);
}

function readBodyUtf8(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function ensureProjectArrays(proj) {
  if (!Array.isArray(proj.chapters)) proj.chapters = proj.chapters ? [proj.chapters] : [];
  if (!Array.isArray(proj.codex)) proj.codex = proj.codex ? [proj.codex] : [];
  if (!Array.isArray(proj.foreshadowing)) proj.foreshadowing = proj.foreshadowing ? [proj.foreshadowing] : [];
  return proj;
}

async function backupProjectFile(backupsDir, projId, projPath) {
  if (!fs.existsSync(projPath)) return;
  const targetDir = path.join(backupsDir, projId);
  await fsp.mkdir(targetDir, { recursive: true });
  const ts = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 17);
  await fsp.copyFile(projPath, path.join(targetDir, `backup_${ts}.json`));
  const files = (await fsp.readdir(targetDir))
    .filter((f) => f.startsWith('backup_') && f.endsWith('.json'))
    .sort()
    .reverse();
  for (const old of files.slice(20)) {
    await fsp.unlink(path.join(targetDir, old)).catch(() => {});
  }
}

// ============================================================================
// Upstream LLM Request Builder & Streaming/Compat Proxy
// ============================================================================
function stripThinkTags(text) {
  if (!text) return '';
  let cleaned = String(text).replace(/<(think|thought|thinking|reasoning)>[\s\S]*?<\/\1>\s*/gi, '');
  cleaned = cleaned.replace(/^[\s\S]*?<\/(think|thought|thinking|reasoning)>\s*/i, '');
  return cleaned;
}

function normalizeFinishReason(reason) {
  if (!reason) return 'stop';
  const r = String(reason).trim().toLowerCase();
  if (r === 'max_tokens' || r === 'length' || r === 'max_output_tokens') return 'length';
  return r;
}

function extractOpenAiChoiceText(choice) {
  if (!choice) return '';
  const raw = choice.message?.content ?? choice.delta?.content ?? choice.delta?.text ?? choice.text ?? null;
  if (raw == null) return '';
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) {
    return raw.map((item) => (typeof item === 'string' ? item : (item?.text || ''))).join('');
  }
  return String(raw);
}

function extractUpstreamError(parsed) {
  if (!parsed || !parsed.error) return null;
  if (typeof parsed.error === 'string') return parsed.error;
  if (parsed.error.message) return String(parsed.error.message);
  return JSON.stringify(parsed.error);
}

function buildUpstreamSpec(payload, streamMode = false, compatOpts = {}) {
  let provider = String(payload.provider || 'openai').trim().toLowerCase();
  let baseUrl = String(payload.baseUrl || '').trim().replace(/\/+$/, '');
  const apiKey = payload.apiKey != null ? String(payload.apiKey) : '';
  let model = String(payload.model || '').trim();
  const systemPrompt = payload.systemPrompt ? String(payload.systemPrompt) : '';
  const userPrompt = payload.userPrompt != null ? String(payload.userPrompt) : '';
  const hasTemp = payload.temperature !== undefined && payload.temperature !== null && payload.temperature !== '';
  const temperature = hasTemp ? Number(payload.temperature) : 0.6;
  const maxTokens = Number(payload.maxTokens) || 4096;
  const thinkingLevel = String(payload.thinkingLevel || '').trim().toLowerCase();
  const presencePenalty = Number(payload.presencePenalty) || 0;
  const frequencyPenalty = Number(payload.frequencyPenalty) || 0;

  if (!baseUrl || !model) {
    throw new Error('Missing baseUrl or model in LLM request.');
  }
  if (provider === 'gemini' && /\/openai(\/|$)/i.test(baseUrl)) {
    provider = 'openai';
  }

  const omitTemp = Boolean(compatOpts.omitTemp) || !hasTemp;
  const omitPenalty = Boolean(compatOpts.omitPenalty);
  const useMaxCompletionTokens = Boolean(compatOpts.useMaxCompletionTokens);

  if (provider === 'anthropic') {
    const url = /\/v1\/messages$/i.test(baseUrl) ? baseUrl : `${baseUrl}/v1/messages`;
    const body = {
      model,
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: userPrompt }],
      ...(omitTemp ? {} : { temperature }),
      ...(streamMode ? { stream: true } : {}),
      ...(systemPrompt.trim() ? { system: systemPrompt } : {})
    };
    return {
      provider,
      model,
      url,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent': 'MoguNovelStudio/4.0',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body)
    };
  }

  if (provider === 'gemini') {
    baseUrl = baseUrl.replace(/\/models$/i, '');
    model = model.replace(/^models\//i, '');
    const isOfficial = baseUrl.includes('generativelanguage.googleapis.com');
    const endpoint = streamMode ? 'streamGenerateContent?alt=sse' : 'generateContent';
    let url = `${baseUrl}/models/${model}:${endpoint}`;
    if (!isOfficial && apiKey) {
      url += `${url.includes('?') ? '&' : '?'}key=${encodeURIComponent(apiKey)}`;
    }
    const genConfig = { maxOutputTokens: maxTokens };
    if (/^gemini-4/i.test(model)) {
      const lvl = ['low', 'medium', 'high', 'xhigh'].includes(thinkingLevel) ? thinkingLevel : 'high';
      genConfig.thinkingConfig = { thinkingLevel: lvl };
    } else if (!omitTemp) {
      genConfig.temperature = temperature;
    }
    const body = {
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: genConfig,
      ...(systemPrompt.trim() ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {})
    };
    const headers = {
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': 'MoguNovelStudio/4.0',
      ...(isOfficial && apiKey ? { 'x-goog-api-key': apiKey } : {})
    };
    return { provider, model, url, headers, body: JSON.stringify(body) };
  }

  // OpenAI-compatible
  const url = /\/chat\/completions$/i.test(baseUrl) ? baseUrl : `${baseUrl}/chat/completions`;
  const messages = [];
  if (systemPrompt.trim()) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: userPrompt });

  const isTempLocked = /^o[134](-|$)|^gpt-5|kimi[-_]?k?2\.5|kimi[-_]?k?3/i.test(model);
  const body = {
    model,
    messages,
    ...(useMaxCompletionTokens ? { max_completion_tokens: maxTokens } : { max_tokens: maxTokens }),
    ...(!isTempLocked && !omitTemp ? { temperature } : {}),
    ...(!isTempLocked && !omitPenalty && presencePenalty > 0 ? { presence_penalty: Math.min(2.0, presencePenalty) } : {}),
    ...(!isTempLocked && !omitPenalty && frequencyPenalty > 0 ? { frequency_penalty: Math.min(2.0, frequencyPenalty) } : {}),
    ...(streamMode ? { stream: true } : {})
  };
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'User-Agent': 'MoguNovelStudio/4.0',
    ...(apiKey ? { 'Authorization': `Bearer ${apiKey}` } : {})
  };
  return { provider, model, url, headers, body: JSON.stringify(body) };
}

async function fetchUpstreamWithCompatRetry(payload, streamMode = false, timeoutMs = 180000, abortSignal = null) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (abortSignal) {
    abortSignal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  try {
    let spec = buildUpstreamSpec(payload, streamMode, {});
    let resp = await fetch(spec.url, {
      method: 'POST',
      headers: spec.headers,
      body: spec.body,
      signal: controller.signal
    });
    if (resp.status === 400) {
      const errText = await resp.text();
      if (/temperature|presence_penalty|frequency_penalty|max_tokens|max_completion_tokens|not supported|unsupported/i.test(errText)) {
        spec = buildUpstreamSpec(payload, streamMode, {
          omitTemp: true,
          omitPenalty: true,
          useMaxCompletionTokens: /max_completion_tokens/i.test(errText)
        });
        resp = await fetch(spec.url, {
          method: 'POST',
          headers: spec.headers,
          body: spec.body,
          signal: controller.signal
        });
      } else {
        const err = new Error(`HTTP 400 ${errText}`);
        err.statusCode = 400;
        throw err;
      }
    }
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      const err = new Error(`HTTP ${resp.status} ${errBody}`.trim());
      err.statusCode = resp.status;
      throw err;
    }
    return { spec, resp, cleanup: () => clearTimeout(timer) };
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

// ============================================================================
// HTTP Server Request Router
// ============================================================================
const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;
  const method = (req.method || 'GET').toUpperCase();
  const clientIp = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();

  try {
    // Public Health Endpoint
    if (pathname === '/api/health' && method === 'GET') {
      return sendJson(res, {
        ok: true,
        port: PORT,
        version: '4.0',
        runtime: 'nodejs',
        authEnabled: AUTH_REQUIRED,
        cloudVaultEnabled: Boolean(GH_STORAGE_REPO && GH_STORAGE_TOKEN)
      });
    }

    // Auth Endpoints (Public)
    if (pathname === '/api/auth/me' && method === 'GET') {
      const user = getAuthenticatedUser(req);
      const users = readUsersDb();
      return sendJson(res, {
        ok: true,
        authEnabled: AUTH_REQUIRED,
        user,
        hasUsers: users.length > 0,
        unclaimedBooksCount: countUnclaimedLegacyBooks()
      });
    }

    if (pathname === '/api/auth/register' && method === 'POST') {
      const payload = JSON.parse(await readBodyUtf8(req));
      const rawUser = String(payload.username || '').trim();
      const password = String(payload.password || '');
      const displayName = String(payload.displayName || rawUser).trim().slice(0, 32);
      const claimLocal = Boolean(payload.claimLocalBooks);

      if (rawUser.length < 2 || rawUser.length > 32 || /\s/.test(rawUser)) {
        return sendJson(res, { ok: false, error: '账号名需为 2–32 个字符且不含空格' }, 400);
      }
      if (password.length < 6) {
        return sendJson(res, { ok: false, error: '密码长度至少需要 6 位' }, 400);
      }

      return await withLock('users-db', async () => {
        const users = readUsersDb();
        const norm = rawUser.toLowerCase();
        if (users.some((u) => u.usernameLower === norm)) {
          return sendJson(res, { ok: false, error: '该账号名已被注册，请直接登录或换一个名称' }, 409);
        }
        const newUser = {
          id: 'u-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex'),
          username: rawUser,
          usernameLower: norm,
          displayName: displayName || rawUser,
          passwordHash: hashPassword(password),
          createdAt: new Date().toISOString()
        };
        users.push(newUser);
        await writeUsersDb(users);
        getUserDirs(newUser.id);

        let claimedCount = 0;
        if (claimLocal) {
          claimedCount = await claimLegacyBooksForUser(newUser.id);
          if (claimedCount > 0) scheduleGitHubVaultSync();
        }

        const token = signSessionToken(newUser, 30);
        const isSecure = req.headers['x-forwarded-proto'] === 'https';
        const cookie = `mogu_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${isSecure ? '; Secure' : ''}`;
        return sendJson(res, {
          ok: true,
          user: { id: newUser.id, username: newUser.username, displayName: newUser.displayName },
          token,
          claimedCount
        }, 200, { 'Set-Cookie': cookie });
      });
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      if (!checkLoginRateLimit(clientIp)) {
        return sendJson(res, { ok: false, error: '登录尝试过于频繁，请 10 分钟后再试' }, 429);
      }
      const payload = JSON.parse(await readBodyUtf8(req));
      const rawUser = String(payload.username || '').trim().toLowerCase();
      const password = String(payload.password || '');
      const users = readUsersDb();
      const found = users.find((u) => u.usernameLower === rawUser);
      if (!found || !verifyPassword(password, found.passwordHash)) {
        recordLoginFailure(clientIp);
        return sendJson(res, { ok: false, error: '账号或密码错误' }, 401);
      }
      loginAttempts.delete(clientIp);
      const token = signSessionToken(found, 30);
      const isSecure = req.headers['x-forwarded-proto'] === 'https';
      const cookie = `mogu_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${isSecure ? '; Secure' : ''}`;
      return sendJson(res, {
        ok: true,
        user: { id: found.id, username: found.username, displayName: found.displayName || found.username },
        token
      }, 200, { 'Set-Cookie': cookie });
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const cookie = 'mogu_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
      return sendJson(res, { ok: true }, 200, { 'Set-Cookie': cookie });
    }

    // Protect all remaining /api/* routes with authentication
    if (pathname.startsWith('/api/')) {
      const currentUser = getAuthenticatedUser(req);
      if (!currentUser) {
        return sendJson(res, { ok: false, error: '未登录或登录已过期，请先登录账号', authRequired: true }, 401);
      }
      const userDirs = getUserDirs(currentUser.id);

      // Change Password
      if (pathname === '/api/auth/password' && method === 'POST') {
        const payload = JSON.parse(await readBodyUtf8(req));
        const oldPwd = String(payload.oldPassword || '');
        const newPwd = String(payload.newPassword || '');
        if (newPwd.length < 6) {
          return sendJson(res, { ok: false, error: '新密码至少需要 6 位' }, 400);
        }
        return await withLock('users-db', async () => {
          const users = readUsersDb();
          const target = users.find((u) => u.id === currentUser.id);
          if (!target || !verifyPassword(oldPwd, target.passwordHash)) {
            return sendJson(res, { ok: false, error: '原密码不正确' }, 400);
          }
          target.passwordHash = hashPassword(newPwd);
          await writeUsersDb(users);
          return sendJson(res, { ok: true });
        });
      }

      // Claim local books after login (if unclaimed books still exist)
      if (pathname === '/api/auth/claim-local' && method === 'POST') {
        const claimedCount = await claimLegacyBooksForUser(currentUser.id);
        if (claimedCount > 0) scheduleGitHubVaultSync();
        return sendJson(res, { ok: true, claimedCount });
      }

      // Encrypted User Settings Sync (API Config + Custom Models across Company & Home PCs)
      if (pathname === '/api/user/settings' && method === 'GET') {
        if (!fs.existsSync(userDirs.settingsFile)) {
          return sendJson(res, { ok: true, settings: null });
        }
        try {
          const raw = JSON.parse(await fsp.readFile(userDirs.settingsFile, 'utf8'));
          const settings = decryptJson(raw);
          return sendJson(res, { ok: true, settings });
        } catch {
          return sendJson(res, { ok: true, settings: null });
        }
      }

      if (pathname === '/api/user/settings' && method === 'PUT') {
        const payload = JSON.parse(await readBodyUtf8(req));
        if (payload.clear) {
          await fsp.unlink(userDirs.settingsFile).catch(() => {});
          scheduleGitHubVaultSync();
          return sendJson(res, { ok: true, cleared: true });
        }
        const enc = encryptJson(payload.settings || {});
        await writeTextAtomic(userDirs.settingsFile, JSON.stringify(enc));
        scheduleGitHubVaultSync();
        return sendJson(res, { ok: true, syncedAt: new Date().toISOString() });
      }

      // GET /api/projects
      if (pathname === '/api/projects' && method === 'GET') {
        const list = [];
        const broken = [];
        const entries = (await fsp.readdir(userDirs.projectsDir, { withFileTypes: true }))
          .filter((e) => e.isFile() && e.name.endsWith('.json'));
        const statsEntries = await Promise.all(entries.map(async (e) => {
          const full = path.join(userDirs.projectsDir, e.name);
          const st = await fsp.stat(full);
          return { name: e.name, full, mtimeMs: st.mtimeMs };
        }));
        statsEntries.sort((a, b) => b.mtimeMs - a.mtimeMs);

        for (const item of statsEntries) {
          try {
            const p = JSON.parse(await fsp.readFile(item.full, 'utf8'));
            if (!p || !p.id) throw new Error('Missing project id field');
            const activeChs = Array.isArray(p.chapters) ? p.chapters.filter((c) => !c.isDeleted) : [];
            let totalWords = 0;
            let finalCount = 0;
            let pubCount = 0;
            for (const ch of activeChs) {
              if (ch.content) totalWords += String(ch.content).replace(/\s+/g, '').length;
              if (ch.status === 'final') finalCount++;
              else if (ch.status === 'published') pubCount++;
            }
            list.push({
              id: String(p.id),
              title: String(p.title || ''),
              author: p.author ? String(p.author) : '',
              genre: String(p.genre || ''),
              targetWords: String(p.targetWords || ''),
              highConcept: p.outline?.highConcept ? String(p.outline.highConcept) : '',
              updatedAt: String(p.updatedAt || ''),
              rev: Number.isInteger(p.rev) ? p.rev : 0,
              chapterCount: activeChs.length,
              totalWords,
              finalCount,
              publishedCount: pubCount
            });
          } catch (err) {
            broken.push({ file: item.name, error: err.message });
          }
        }
        return sendJson(res, { ok: true, projects: list, broken });
      }

      // GET /api/projects/:id/full-export
      const fullExpMatch = pathname.match(/^\/api\/projects\/([^/]+)\/full-export$/);
      if (fullExpMatch && method === 'GET') {
        const projId = sanitizeId(fullExpMatch[1]);
        const projPath = path.join(userDirs.projectsDir, `${projId}.json`);
        if (!projId || !fs.existsSync(projPath)) {
          return sendJson(res, { ok: false, error: 'Project not found' }, 404);
        }
        return await withLock(`${currentUser.id}:${projId}`, async () => {
          const projObj = ensureProjectArrays(JSON.parse(await fsp.readFile(projPath, 'utf8')));
          const histMap = {};
          const projHistDir = path.join(userDirs.historyDir, projId);
          if (fs.existsSync(projHistDir)) {
            for (const sf of await fsp.readdir(projHistDir)) {
              if (!sf.endsWith('.json')) continue;
              try {
                const parsed = JSON.parse(await fsp.readFile(path.join(projHistDir, sf), 'utf8'));
                histMap[path.basename(sf, '.json')] = Array.isArray(parsed) ? parsed : [parsed];
              } catch {}
            }
          }
          projObj._historySnapshots = histMap;
          projObj._exportedAt = new Date().toISOString();
          return sendJson(res, projObj);
        });
      }

      // PUT /api/projects/:id/chapters/:chId
      const chMatch = pathname.match(/^\/api\/projects\/([^/]+)\/chapters\/([^/]+)$/);
      if (chMatch && method === 'PUT') {
        const projId = sanitizeId(chMatch[1]);
        const chId = sanitizeId(chMatch[2]);
        if (!projId || !chId) return sendJson(res, { ok: false, error: 'Invalid projectId or chapterId' }, 400);
        const payload = JSON.parse(await readBodyUtf8(req));
        const projPath = path.join(userDirs.projectsDir, `${projId}.json`);

        return await withLock(`${currentUser.id}:${projId}`, async () => {
          if (!fs.existsSync(projPath)) return sendJson(res, { ok: false, error: 'Project not found' }, 404);
          const projObj = ensureProjectArrays(JSON.parse(await fsp.readFile(projPath, 'utf8')));
          const diskRev = Number.isInteger(projObj.rev) ? projObj.rev : 0;
          const headerRev = req.headers['x-project-rev'];
          const clientRev = payload.rev != null ? Number(payload.rev) : (headerRev != null ? Number(headerRev) : null);
          if (clientRev != null && !Number.isNaN(clientRev) && clientRev !== diskRev) {
            return sendJson(res, {
              ok: false,
              error: 'conflict',
              diskRev,
              clientRev,
              message: '另一台电脑或窗口已修改本书，请刷新加载最新版后继续'
            }, 409);
          }
          const targetCh = projObj.chapters.find((c) => String(c.id) === chId);
          if (!targetCh) return sendJson(res, { ok: false, error: 'Chapter not found' }, 404);

          const chData = payload.chapter || payload;
          const allowed = ['title', 'content', 'status', 'beatSheet', 'checklist', 'updatedAt', 'number', 'isDeleted', 'deletedAt'];
          for (const k of allowed) {
            if (Object.prototype.hasOwnProperty.call(chData, k)) targetCh[k] = chData[k];
          }
          const nowIso = new Date().toISOString();
          targetCh.updatedAt = nowIso;
          projObj.updatedAt = nowIso;
          const nextRev = diskRev + 1;
          projObj.rev = nextRev;

          await backupProjectFile(userDirs.backupsDir, projId, projPath);
          await writeTextAtomic(projPath, JSON.stringify(projObj));
          scheduleGitHubVaultSync();
          return sendJson(res, { ok: true, id: projId, chapterId: chId, rev: nextRev, updatedAt: nowIso });
        });
      }

      // POST /api/projects/:id/snapshots
      const snapPostMatch = pathname.match(/^\/api\/projects\/([^/]+)\/snapshots$/);
      if (snapPostMatch && method === 'POST') {
        const projId = sanitizeId(snapPostMatch[1]);
        const payload = JSON.parse(await readBodyUtf8(req));
        const chId = sanitizeId(payload.chapterId);
        if (!projId || !chId) return sendJson(res, { ok: false, error: 'Invalid projectId or chapterId' }, 400);

        return await withLock(`${currentUser.id}:${projId}`, async () => {
          const projHistDir = path.join(userDirs.historyDir, projId);
          await fsp.mkdir(projHistDir, { recursive: true });
          const histFile = path.join(projHistDir, `${chId}.json`);
          let snaps = [];
          if (fs.existsSync(histFile)) {
            try {
              const ex = JSON.parse(await fsp.readFile(histFile, 'utf8'));
              snaps = Array.isArray(ex) ? ex : [ex];
            } catch { snaps = []; }
          }
          const contentStr = payload.content != null ? String(payload.content) : '';
          const newSnap = {
            id: 'snap-' + Date.now(),
            createdAt: new Date().toISOString(),
            reason: payload.reason ? String(payload.reason) : '手动快照',
            title: payload.title ? String(payload.title) : '',
            wordCount: contentStr.replace(/\s+/g, '').length,
            content: contentStr
          };
          const isDup = snaps.length > 0
            && snaps[0].content === contentStr
            && snaps[0].title === newSnap.title
            && (newSnap.reason === '手动保存' || newSnap.reason === '手动快照');
          if (!isDup) {
            const merged = [newSnap, ...snaps].slice(0, 30);
            await writeTextAtomic(histFile, JSON.stringify(merged));
            scheduleGitHubVaultSync();
            return sendJson(res, { ok: true, count: merged.length, saved: true });
          }
          return sendJson(res, { ok: true, count: snaps.length, saved: false });
        });
      }

      // GET /api/projects/:id/snapshots/:chId
      const snapGetMatch = pathname.match(/^\/api\/projects\/([^/]+)\/snapshots\/([^/]+)$/);
      if (snapGetMatch && method === 'GET') {
        const projId = sanitizeId(snapGetMatch[1]);
        const chId = sanitizeId(snapGetMatch[2]);
        const histFile = path.join(userDirs.historyDir, projId, `${chId}.json`);
        if (!fs.existsSync(histFile)) return sendJson(res, { ok: true, snapshots: [] });
        try {
          const parsed = JSON.parse(await fsp.readFile(histFile, 'utf8'));
          return sendJson(res, { ok: true, snapshots: Array.isArray(parsed) ? parsed : [parsed] });
        } catch {
          return sendJson(res, { ok: true, snapshots: [] });
        }
      }

      // GET | PUT | POST | DELETE /api/projects/:id
      const projMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
      if (projMatch) {
        const projId = sanitizeId(projMatch[1]);
        if (!projId) return sendJson(res, { ok: false, error: 'Invalid project id' }, 400);
        const projPath = path.join(userDirs.projectsDir, `${projId}.json`);

        if (method === 'GET') {
          if (!fs.existsSync(projPath)) return sendJson(res, { ok: false, error: 'Project not found' }, 404);
          const pObj = ensureProjectArrays(JSON.parse(await fsp.readFile(projPath, 'utf8')));
          if (pObj.rev == null) pObj.rev = 0;
          return sendJson(res, pObj);
        }

        if (method === 'PUT' || method === 'POST') {
          const parsed = JSON.parse(await readBodyUtf8(req));
          if (!parsed.id) return sendJson(res, { ok: false, error: 'Missing project id in payload' }, 400);
          const forceOverwrite = reqUrl.searchParams.get('force') === '1';

          return await withLock(`${currentUser.id}:${projId}`, async () => {
            const diskExists = fs.existsSync(projPath);
            let diskRev = 0;
            if (diskExists) {
              try {
                const oldObj = JSON.parse(await fsp.readFile(projPath, 'utf8'));
                if (Number.isInteger(oldObj.rev)) diskRev = oldObj.rev;
              } catch {}
            }
            const headerRev = req.headers['x-project-rev'];
            const clientRev = parsed.rev != null ? Number(parsed.rev) : (headerRev != null ? Number(headerRev) : null);
            if (diskExists && !forceOverwrite && clientRev != null && !Number.isNaN(clientRev) && clientRev !== diskRev) {
              return sendJson(res, {
                ok: false,
                error: 'conflict',
                diskRev,
                clientRev,
                message: '另一台电脑或窗口已修改本书，请刷新加载最新版后继续'
              }, 409);
            }
            const nextRev = diskRev + 1;
            parsed.rev = nextRev;
            ensureProjectArrays(parsed);

            if (parsed._historySnapshots && typeof parsed._historySnapshots === 'object') {
              const projHistDir = path.join(userDirs.historyDir, projId);
              await fsp.mkdir(projHistDir, { recursive: true });
              for (const [k, val] of Object.entries(parsed._historySnapshots)) {
                const cId = sanitizeId(k);
                if (cId) {
                  await writeTextAtomic(path.join(projHistDir, `${cId}.json`), JSON.stringify(Array.isArray(val) ? val : [val]));
                }
              }
              delete parsed._historySnapshots;
              delete parsed._exportedAt;
            }

            if (diskExists) await backupProjectFile(userDirs.backupsDir, projId, projPath);
            await writeTextAtomic(projPath, JSON.stringify(parsed));
            scheduleGitHubVaultSync();
            return sendJson(res, { ok: true, id: projId, rev: nextRev });
          });
        }

        if (method === 'DELETE') {
          const cleanup = reqUrl.searchParams.get('cleanup') === '1';
          return await withLock(`${currentUser.id}:${projId}`, async () => {
            if (fs.existsSync(projPath)) {
              await backupProjectFile(userDirs.backupsDir, projId, projPath);
              await fsp.unlink(projPath);
            }
            if (cleanup) {
              await fsp.rm(path.join(userDirs.historyDir, projId), { recursive: true, force: true });
              await fsp.rm(path.join(userDirs.exportsDir, projId), { recursive: true, force: true });
            }
            scheduleGitHubVaultSync();
            return sendJson(res, { ok: true, id: projId, cleaned: cleanup });
          });
        }
      }

      // POST /api/export
      if (pathname === '/api/export' && method === 'POST') {
        const payload = JSON.parse(await readBodyUtf8(req));
        const projId = sanitizeId(payload.id) || 'book';
        const outDir = path.join(userDirs.exportsDir, projId);
        const chDir = path.join(outDir, 'chapters');
        await fsp.mkdir(chDir, { recursive: true });
        if (payload.bibleMarkdown) {
          await writeTextAtomic(path.join(outDir, 'story_bible.md'), String(payload.bibleMarkdown));
        }
        let count = 0;
        for (const ch of payload.chapters || []) {
          if (ch.isDeleted) continue;
          const num = String(ch.number || count + 1).padStart(3, '0');
          const rawTitle = String(ch.title || '').trim();
          const heading = /^第\s*\d+\s*章/.test(rawTitle) ? rawTitle : `第${ch.number}章 ${rawTitle}`;
          const cleanContent = String(ch.content || '').replace(/^\s*#\s*第\s*\d+\s*章[^\r\n]*(\r?\n)+/, '');
          await writeTextAtomic(path.join(chDir, `ch${num}.md`), `# ${heading}\n\n${cleanContent}`);
          count++;
        }
        return sendJson(res, { ok: true, path: outDir, exportedChapters: count });
      }

      // POST /api/llm/test
      if (pathname === '/api/llm/test' && method === 'POST') {
        const payload = JSON.parse(await readBodyUtf8(req));
        const testPayload = {
          provider: payload.provider || 'openai',
          baseUrl: payload.baseUrl,
          apiKey: payload.apiKey,
          model: payload.model,
          temperature: null,
          maxTokens: 512,
          thinkingLevel: 'low',
          systemPrompt: '',
          userPrompt: '只回复OK两个字母'
        };
        const t0 = Date.now();
        try {
          const { spec, resp, cleanup } = await fetchUpstreamWithCompatRetry(testPayload, false, 25000);
          const respText = await resp.text();
          cleanup();
          const parsed = JSON.parse(respText);
          const upErr = extractUpstreamError(parsed);
          if (upErr) return sendJson(res, { ok: false, error: `上游返回错误：${upErr}` }, 502);

          let sample = '';
          if (spec.provider === 'anthropic' && parsed.content?.length) {
            sample = String(parsed.content[0].text || '');
          } else if (spec.provider === 'gemini' && parsed.candidates?.length) {
            const cand = parsed.candidates[0];
            const parts = (cand.content?.parts || []).filter((p) => !p.thought && p.text != null);
            sample = parts.map((p) => String(p.text)).join('');
            if (!sample.trim() && cand.finishReason) sample = `(${cand.finishReason})`;
          } else if (parsed.choices?.length) {
            sample = stripThinkTags(extractOpenAiChoiceText(parsed.choices[0]));
            if (!sample.trim() && parsed.choices[0].message?.reasoning_content) {
              sample = '(已连接·模型返回思考过程)';
            }
          }
          return sendJson(res, {
            ok: true,
            model: spec.model,
            latencyMs: Date.now() - t0,
            sample: sample.trim()
          });
        } catch (err) {
          return sendJson(res, { ok: false, error: err.message }, err.statusCode || 502);
        }
      }

      // POST /api/llm/models
      if (pathname === '/api/llm/models' && method === 'POST') {
        const payload = JSON.parse(await readBodyUtf8(req));
        let provider = String(payload.provider || 'openai').trim().toLowerCase();
        const baseUrl = String(payload.baseUrl || '').trim().replace(/\/+$/, '');
        const apiKey = payload.apiKey != null ? String(payload.apiKey) : '';
        if (!baseUrl) return sendJson(res, { ok: false, error: '请先填写 Base URL' }, 400);
        if (provider === 'gemini' && /\/openai(\/|$)/i.test(baseUrl)) provider = 'openai';

        const t0 = Date.now();
        try {
          let url = '';
          const headers = { 'User-Agent': 'MoguNovelStudio/4.0' };
          if (provider === 'gemini') {
            const cleanBase = baseUrl.replace(/\/models$/i, '');
            const isOfficial = cleanBase.includes('generativelanguage.googleapis.com');
            url = `${cleanBase}/models?pageSize=100`;
            if (!isOfficial && apiKey) url += `&key=${encodeURIComponent(apiKey)}`;
            if (isOfficial && apiKey) headers['x-goog-api-key'] = apiKey;
          } else if (provider === 'anthropic') {
            const cleanBase = baseUrl.replace(/\/v1\/messages$/i, '').replace(/\/v1$/i, '');
            url = `${cleanBase}/v1/models`;
            if (apiKey) headers['x-api-key'] = apiKey;
            headers['anthropic-version'] = '2023-06-01';
          } else {
            const cleanBase = baseUrl
              .replace(/\/chat\/completions$/i, '')
              .replace(/\/completions$/i, '')
              .replace(/\/responses$/i, '')
              .replace(/\/models$/i, '');
            url = `${cleanBase}/models`;
            if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
          }

          const resp = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(20000) });
          const respText = await resp.text();
          if (!resp.ok) return sendJson(res, { ok: false, error: `HTTP ${resp.status} ${respText}` }, resp.status);
          const parsed = JSON.parse(respText);
          const seen = new Set();
          const items = [];

          if (provider === 'gemini' && Array.isArray(parsed.models)) {
            for (const m of parsed.models) {
              const rawId = String(m.name || '').replace(/^models\//i, '').trim();
              if (!rawId || seen.has(rawId)) continue;
              if (Array.isArray(m.supportedGenerationMethods) && !m.supportedGenerationMethods.includes('generateContent')) continue;
              seen.add(rawId);
              items.push({ id: rawId, label: m.displayName ? String(m.displayName) : rawId });
            }
          } else {
            const rawList = Array.isArray(parsed.data) ? parsed.data : (Array.isArray(parsed.models) ? parsed.models : (Array.isArray(parsed) ? parsed : []));
            for (const m of rawList) {
              const rawId = (typeof m === 'string' ? m : (m?.id || m?.name || '')).trim();
              if (!rawId || seen.has(rawId)) continue;
              seen.add(rawId);
              const lbl = typeof m === 'object' && m
                ? (m.display_name || (m.name && m.name !== rawId ? m.name : rawId))
                : rawId;
              items.push({ id: rawId, label: String(lbl) });
            }
          }
          items.sort((a, b) => a.id.localeCompare(b.id));
          return sendJson(res, { ok: true, models: items, count: items.length, latencyMs: Date.now() - t0, endpoint: url });
        } catch (err) {
          return sendJson(res, { ok: false, error: err.message }, 502);
        }
      }

      // POST /api/llm/chat (Non-streaming)
      if (pathname === '/api/llm/chat' && method === 'POST') {
        const payload = JSON.parse(await readBodyUtf8(req));
        try {
          const { spec, resp, cleanup } = await fetchUpstreamWithCompatRetry(payload, false, 180000);
          const respText = await resp.text();
          cleanup();
          const parsed = JSON.parse(respText);
          const upErr = extractUpstreamError(parsed);
          if (upErr) return sendJson(res, { ok: false, error: `上游返回错误：${upErr}` }, 502);

          let content = '';
          let rawReason = 'stop';
          if (spec.provider === 'anthropic') {
            content = (parsed.content || []).map((p) => p.text || '').join('\n');
            rawReason = String(parsed.stop_reason || 'stop');
          } else if (spec.provider === 'gemini') {
            const cand = parsed.candidates?.[0];
            if (cand) {
              content = (cand.content?.parts || []).filter((p) => !p.thought && p.text != null).map((p) => String(p.text)).join('\n');
              rawReason = String(cand.finishReason || 'stop');
            }
          } else if (parsed.choices?.length) {
            content = stripThinkTags(extractOpenAiChoiceText(parsed.choices[0]));
            rawReason = String(parsed.choices[0].finish_reason || 'stop');
          }
          return sendJson(res, {
            ok: true,
            content,
            model: spec.model,
            finishReason: normalizeFinishReason(rawReason)
          });
        } catch (err) {
          return sendJson(res, { ok: false, error: err.message }, err.statusCode || 502);
        }
      }

      // POST /api/llm/stream (SSE Proxy)
      if (pathname === '/api/llm/stream' && method === 'POST') {
        const payload = JSON.parse(await readBodyUtf8(req));
        const clientAbort = new AbortController();
        res.on('close', () => {
          if (!res.writableEnded) clientAbort.abort();
        });

        let headersSent = false;
        let cleanupTimer = () => {};
        try {
          const { spec, resp, cleanup } = await fetchUpstreamWithCompatRetry(payload, true, 180000, clientAbort.signal);
          cleanupTimer = cleanup;
          const upContentType = String(resp.headers.get('content-type') || '').toLowerCase();

          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'X-Accel-Buffering': 'no'
          });
          headersSent = true;

          const writeSse = (obj) => {
            res.write(`data: ${JSON.stringify(obj)}\n\n`);
          };

          let finalReason = 'stop';

          if (upContentType.includes('application/json') || !resp.body) {
            const rawJson = await resp.text();
            if (rawJson.trim()) {
              const parsed = JSON.parse(rawJson);
              const upErr = extractUpstreamError(parsed);
              if (upErr) throw new Error(`Upstream error: ${upErr}`);
              let fullText = '';
              if (parsed.choices?.length) {
                fullText = stripThinkTags(extractOpenAiChoiceText(parsed.choices[0]));
                if (parsed.choices[0].finish_reason) finalReason = normalizeFinishReason(parsed.choices[0].finish_reason);
              } else if (parsed.candidates?.length) {
                const cand = parsed.candidates[0];
                fullText = (cand.content?.parts || []).filter((p) => !p.thought && p.text != null).map((p) => String(p.text)).join('');
                if (cand.finishReason) finalReason = normalizeFinishReason(cand.finishReason);
              } else if (parsed.content?.length) {
                fullText = parsed.content.map((p) => p.text || '').join('\n');
                if (parsed.stop_reason) finalReason = normalizeFinishReason(parsed.stop_reason);
              }
              if (fullText) writeSse({ delta: fullText });
            }
          } else {
            const reader = resp.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let lineBuf = '';
            let sawSseData = false;
            let plainJsonBuf = '';
            let lastThinkPing = 0;

            const processLine = (line) => {
              const trimmed = line.trim();
              if (!trimmed) return false;
              if (!sawSseData && (trimmed.startsWith('{') || plainJsonBuf) && !trimmed.startsWith('data:')) {
                plainJsonBuf += line + '\n';
                return false;
              }
              if (!line.startsWith('data:')) return false;
              sawSseData = true;
              const dataStr = line.slice(5).trim();
              if (dataStr === '[DONE]') return true;

              let ev;
              try { ev = JSON.parse(dataStr); } catch { return false; }
              const upErr = extractUpstreamError(ev);
              if (upErr) throw new Error(`Upstream stream error: ${upErr}`);

              let deltaText = '';
              let localReason = null;
              let isThinking = false;

              if (spec.provider === 'anthropic') {
                if (ev.type === 'content_block_delta' && ev.delta?.text != null) deltaText = String(ev.delta.text);
                else if (ev.type === 'message_delta' && ev.delta?.stop_reason) localReason = String(ev.delta.stop_reason);
              } else if (spec.provider === 'gemini') {
                const cand = ev.candidates?.[0];
                if (cand) {
                  const vis = (cand.content?.parts || []).filter((p) => !p.thought && p.text != null);
                  deltaText = vis.map((p) => String(p.text)).join('');
                  if (!deltaText && (cand.content?.parts || []).some((p) => p.thought)) isThinking = true;
                  if (cand.finishReason) localReason = String(cand.finishReason);
                }
              } else if (ev.choices?.length) {
                const choice = ev.choices[0];
                deltaText = extractOpenAiChoiceText(choice);
                if (!deltaText && (choice.delta?.reasoning_content || choice.delta?.reasoning)) isThinking = true;
                if (choice.finish_reason) localReason = String(choice.finish_reason);
              }

              if (localReason) finalReason = normalizeFinishReason(localReason);
              if (deltaText) {
                writeSse({ delta: deltaText });
              } else if (isThinking && Date.now() - lastThinkPing >= 900) {
                lastThinkPing = Date.now();
                writeSse({ thinking: true });
              }
              return false;
            };

            while (true) {
              const { done, value } = await reader.read();
              if (done) {
                lineBuf += decoder.decode();
                if (lineBuf) {
                  for (const l of lineBuf.split(/\r?\n/)) {
                    if (processLine(l)) break;
                  }
                }
                break;
              }
              lineBuf += decoder.decode(value, { stream: true });
              const lines = lineBuf.split(/\r?\n/);
              lineBuf = lines.pop() || '';
              let stopNow = false;
              for (const l of lines) {
                if (processLine(l)) { stopNow = true; break; }
              }
              if (stopNow) break;
            }

            if (!sawSseData && plainJsonBuf.trim()) {
              const parsed = JSON.parse(plainJsonBuf.trim());
              const upErr = extractUpstreamError(parsed);
              if (upErr) throw new Error(`Upstream error: ${upErr}`);
              if (parsed.choices?.length) {
                const fullText = stripThinkTags(extractOpenAiChoiceText(parsed.choices[0]));
                if (parsed.choices[0].finish_reason) finalReason = normalizeFinishReason(parsed.choices[0].finish_reason);
                if (fullText) writeSse({ delta: fullText });
              }
            }
          }

          writeSse({ done: true, finishReason: finalReason, model: spec.model });
          res.end();
        } catch (err) {
          if (!headersSent) {
            sendJson(res, { ok: false, error: err.message }, err.statusCode || 502);
          } else {
            try {
              res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
              res.end();
            } catch {}
          }
        } finally {
          cleanupTimer();
        }
        return;
      }

      return sendJson(res, { ok: false, error: 'API endpoint not found' }, 404);
    }

    // Static File Serving (Frontend Assets)
    const relPath = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
    const fullPath = path.resolve(PUBLIC_DIR, relPath);
    const pubResolved = path.resolve(PUBLIC_DIR);
    if (fullPath !== pubResolved && !fullPath.startsWith(pubResolved + path.sep)) {
      return sendJson(res, { ok: false, error: 'Forbidden' }, 403);
    }
    if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
      const ext = path.extname(fullPath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const bytes = await fsp.readFile(fullPath);
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'no-store',
        'Content-Length': bytes.length
      });
      return res.end(bytes);
    }
    return sendJson(res, { ok: false, error: 'Not found' }, 404);
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, { ok: false, error: err.message || 'Internal Server Error' }, 500);
    } else {
      try { res.end(); } catch {}
    }
  }
});

await restoreFromGitHubVaultIfNeeded();

server.listen(PORT, HOST, () => {
  console.log('==========================================================');
  console.log(` Mogu Novel Studio Server v4.0 at http://localhost:${PORT}`);
  console.log(` Data folder   : ${DATA_DIR}`);
  console.log(` Multi-user    : ${AUTH_REQUIRED ? 'Enabled (Account Login & Per-User Isolation)' : 'Disabled'}`);
  console.log(` Cloud Vault   : ${GH_STORAGE_REPO && GH_STORAGE_TOKEN ? `GitHub (${GH_STORAGE_REPO})` : 'Local Disk / Volume'}`);
  console.log('==========================================================');
});
