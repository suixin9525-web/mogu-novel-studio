import {
  API_PRESETS,
  TOMATO_TARGETS,
  FIVE_DIM_CHECKLIST,
  BLIND_READ_QUESTIONS
} from './rules.js';
import {
  auditChapterText,
  renderHighlightedHtml,
  renderTomatoMobilePreview
} from './auditor.js';
import {
  PREV_TAIL_CHARS,
  WORKFLOW_TOOLS,
  detectInjectedCodex,
  getPreviousChapter,
  buildPrompt
} from './prompts.js';
import {
  CHAPTER_STATUSES,
  computeBookStats,
  recordDailyWords,
  getTodayWords,
  getLast7DaysWords,
  saveLocalDraft,
  loadLocalDraft,
  clearLocalDraft,
  buildCoverGradient,
  formatRelativeTime,
  exportChapterTxt,
  exportFullBookTxt,
  exportFullBookMarkdown,
  exportProjectBackupJson,
  triggerBrowserDownload,
  simpleLineDiffSummary
} from './writer_platform.js';
import {
  decodeTextBuffer,
  parseOutlineDocument
} from './outline_importer.js';

const state = {
  projectsMeta: [],
  brokenFiles: [],
  project: null,
  activeChapterId: null,
  activeView: 'write',
  editorMode: 'edit',
  codexFilter: 'all',
  lastAudit: null,
  lastSavedAt: null,
  lastKnownChWords: 0,
  snapshotsCache: [],
  selectedSnapshotId: null,
  pendingDraft: null,
  dirty: false,
  dirtyScope: null,
  syncError: false,
  hasConflict: false,
  chapterAuditCache: new Map(),
  auditTimer: null,
  saveTimer: null,
  lastApplyUndo: null,
  deleteTargetMeta: null,
  llmAbortController: null,
  lastParsedOutlineImport: null,
  authEnabled: false,
  authUser: null,
  authMode: 'login',
  unclaimedBooksCount: 0,
  apiConfig: loadApiConfig()
};

const LAST_CH_MAP_KEY = 'moguba_last_ch_v1';
const CUSTOM_MODELS_KEY = 'novel_studio_custom_models_v1';
const FETCHED_MODELS_KEY = 'novel_studio_fetched_models_v1';

function loadCustomModels() {
  try {
    const raw = localStorage.getItem(CUSTOM_MODELS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveCustomModels(list) {
  try {
    localStorage.setItem(CUSTOM_MODELS_KEY, JSON.stringify(list));
  } catch {}
}

function normalizeUrlKey(url) {
  return String(url || '').trim().replace(/\/+$/, '').toLowerCase();
}

function loadFetchedModels(baseUrl) {
  const key = normalizeUrlKey(baseUrl);
  if (!key) return [];
  try {
    const raw = localStorage.getItem(FETCHED_MODELS_KEY);
    const map = raw ? JSON.parse(raw) : {};
    return Array.isArray(map[key]) ? map[key] : [];
  } catch {
    return [];
  }
}

function saveFetchedModels(baseUrl, models) {
  const key = normalizeUrlKey(baseUrl);
  if (!key) return;
  try {
    const raw = localStorage.getItem(FETCHED_MODELS_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[key] = Array.isArray(models) ? models : [];
    localStorage.setItem(FETCHED_MODELS_KEY, JSON.stringify(map));
  } catch {}
}

function saveLastActiveChapter(projectId, chapterId) {
  if (!projectId || !chapterId) return;
  try {
    const raw = localStorage.getItem(LAST_CH_MAP_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[projectId] = chapterId;
    localStorage.setItem(LAST_CH_MAP_KEY, JSON.stringify(map));
  } catch {}
}

function loadLastActiveChapter(projectId) {
  if (!projectId) return null;
  try {
    const raw = localStorage.getItem(LAST_CH_MAP_KEY);
    const map = raw ? JSON.parse(raw) : {};
    return map[projectId] || null;
  } catch {
    return null;
  }
}

function setSyncStatus(mode, text = '') {
  const ind = $('saveIndicator');
  state.syncError = (mode === 'error');
  let retryBtn = $('btnRetrySync');
  if (!retryBtn && ind && ind.parentNode) {
    retryBtn = document.createElement('button');
    retryBtn.id = 'btnRetrySync';
    retryBtn.type = 'button';
    retryBtn.className = 'btn btn-ghost btn-xs btn-retry-sync hidden';
    retryBtn.textContent = '重试';
    retryBtn.onclick = () => {
      if (state.project) persistProject(false, null);
      else boot();
    };
    ind.parentNode.insertBefore(retryBtn, ind.nextSibling);
  }
  if (ind) {
    ind.classList.remove('dirty', 'error', 'ok');
    if (mode === 'dirty') {
      ind.classList.add('dirty');
      ind.textContent = text || '未保存…';
    } else if (mode === 'error') {
      ind.classList.add('error');
      ind.textContent = text || '后端未连接';
    } else {
      ind.classList.add('ok');
      ind.textContent = text || '已同步';
    }
  }
  if (retryBtn) {
    retryBtn.classList.toggle('hidden', mode !== 'error');
  }
}

function getChapterAuditCached(ch) {
  if (!ch) return auditChapterText('');
  const content = ch.content || '';
  const cached = state.chapterAuditCache.get(ch.id);
  if (cached && cached.content === content) {
    return cached.audit;
  }
  const audit = auditChapterText(content);
  state.chapterAuditCache.set(ch.id, { content, audit });
  return audit;
}

function renumberActiveChapters() {
  getActiveChapters().forEach((c, i) => { c.number = i + 1; });
}

function loadApiConfig() {
  const defaults = {
    preset: 'deepseek',
    provider: 'openai',
    baseUrl: API_PRESETS.deepseek.baseUrl,
    apiKey: '',
    planModel: API_PRESETS.deepseek.planModel,
    writeModel: API_PRESETS.deepseek.writeModel,
    temperature: 0.6,
    promptMode: 'auto',
    presencePenalty: 0,
    disableStream: false,
    cloudSync: true
  };
  try {
    const raw = localStorage.getItem('novel_studio_api_v1');
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch {}
  return defaults;
}

function saveApiConfig(cfg) {
  state.apiConfig = cfg;
  localStorage.setItem('novel_studio_api_v1', JSON.stringify(cfg));
}

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 2600);
}

function getActiveChapters() {
  return (state.project?.chapters || []).filter(c => !c.isDeleted);
}

function getDeletedChapters() {
  return (state.project?.chapters || []).filter(c => c.isDeleted);
}

function getActiveChapter() {
  const active = getActiveChapters();
  if (!active.length) return null;
  return active.find(c => c.id === state.activeChapterId) || active[0];
}

function showConflictBanner(diskRev, clientRev) {
  state.hasConflict = true;
  const banner = $('conflictBanner');
  const txt = $('conflictBannerText');
  if (txt) {
    txt.textContent = `另一窗口已修改本书（服务端版本 v${diskRev ?? '?'}，当前窗口 v${clientRev ?? '?'}），已暂停覆盖保存，请刷新加载最新版后继续。`;
  }
  if (banner) banner.classList.remove('hidden');
}

function hideConflictBanner() {
  state.hasConflict = false;
  const banner = $('conflictBanner');
  if (banner) banner.classList.add('hidden');
}

function showBrokenFilesBanner(brokenList) {
  state.brokenFiles = Array.isArray(brokenList) ? brokenList : [];
  const banner = $('brokenFilesBanner');
  const txt = $('brokenFilesText');
  if (!banner || !txt) return;
  if (!state.brokenFiles.length) {
    banner.classList.add('hidden');
    return;
  }
  const detail = state.brokenFiles.map(b => `${b.file}（${b.error || 'JSON 损坏'}）`).join('；');
  txt.textContent = `⚠ 检测到 ${state.brokenFiles.length} 个损坏的作品文件无法读取：${detail}。请从 data/backups/ 恢复或手工检查。`;
  banner.classList.remove('hidden');
}

function markDirty(scope = 'full') {
  state.dirty = true;
  if (state.dirtyScope !== 'full') {
    state.dirtyScope = scope === 'chapter' ? 'chapter' : 'full';
  }
  setSyncStatus('dirty', '未保存…');
  clearTimeout(state.saveTimer);
  const snapProj = state.project;
  const snapCh = getActiveChapter();
  const snapScope = state.dirtyScope;
  state.saveTimer = setTimeout(() => {
    state.saveTimer = null;
    if (state.hasConflict) return;
    if (snapScope === 'chapter' && snapProj && snapCh) {
      persistChapter(true, { project: snapProj, chapter: snapCh });
    } else {
      persistProject(true, null, snapProj ? { project: snapProj, chapter: snapCh } : null);
    }
  }, 1200);
}

async function createSnapshot(reason = '手动快照', chapterOverride = null, projectOverride = null) {
  const proj = projectOverride || state.project;
  const ch = chapterOverride || (proj === state.project ? getActiveChapter() : null);
  if (!proj || !proj.id || !ch) return { ok: false, error: '未找到有效作品或章节' };
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(proj.id)}/snapshots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chapterId: ch.id,
        title: ch.title || '',
        content: ch.content || '',
        reason
      })
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return { ok: false, error: errData.error || `HTTP ${res.status}` };
    }
    const data = await res.json();
    if (!data.ok) {
      return { ok: false, error: data.error || '快照写入失败' };
    }
    return { ok: true, saved: data.saved !== false };
  } catch (err) {
    return { ok: false, error: err.message || '网络异常' };
  }
}

async function persistChapter(silent = false, targetOverride = null) {
  const proj = targetOverride?.project || state.project;
  const ch = targetOverride?.chapter || (proj === state.project ? getActiveChapter() : null);
  if (!proj || !proj.id || !ch || !ch.id) return false;
  const projId = proj.id;
  const clientRev = Number.isFinite(Number(proj.rev)) ? Number(proj.rev) : 0;
  const nowIso = new Date().toISOString();
  ch.updatedAt = nowIso;
  proj.updatedAt = nowIso;
  const chapterPayload = {
    title: ch.title || '',
    content: ch.content || '',
    status: ch.status || 'draft',
    beatSheet: ch.beatSheet || {},
    checklist: ch.checklist || { fiveDim: {}, blindRead: {} },
    number: ch.number,
    updatedAt: nowIso
  };
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(projId)}/chapters/${encodeURIComponent(ch.id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Project-Rev': String(clientRev)
      },
      body: JSON.stringify({ rev: clientRev, chapter: chapterPayload })
    });
    if (res.status === 409) {
      const errData = await res.json().catch(() => ({}));
      setSyncStatus('error', '版本冲突 (409)');
      showConflictBanner(errData.diskRev, clientRev);
      showToast(errData.message || '另一窗口已修改本书，请刷新后继续');
      return false;
    }
    if (res.status === 404) {
      // Chapter doesn't exist on disk yet — fall back to full project save
      return persistProject(silent, null, { project: proj, chapter: ch });
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }
    const data = await res.json();
    if (typeof data.rev === 'number') proj.rev = data.rev;
    clearLocalDraft(projId, ch.id);
    if (state.project && state.project.id === projId) {
      hideConflictBanner();
      if (!state.saveTimer) {
        state.dirty = false;
        state.dirtyScope = null;
      }
      state.lastSavedAt = data.updatedAt || nowIso;
      setSyncStatus('ok', `已按章保存 ${formatRelativeTime(state.lastSavedAt)}`);
      updateWriterStatusBar();
    }
    if (!silent) showToast('已按章保存到本地');
    return true;
  } catch (err) {
    setSyncStatus('error', '保存失败');
    showToast('按章保存出错：' + err.message);
    return false;
  }
}

async function persistProject(silent = false, snapshotReason = null, targetOverride = null) {
  const proj = targetOverride?.project || state.project;
  if (!proj || !proj.id) return false;
  const projId = proj.id;
  const ch = targetOverride?.chapter || (proj === state.project ? getActiveChapter() : null);
  const clientRev = Number.isFinite(Number(proj.rev)) ? Number(proj.rev) : 0;
  const nowIso = new Date().toISOString();
  proj.updatedAt = nowIso;
  if (ch) ch.updatedAt = nowIso;
  const payloadJson = JSON.stringify({ ...proj, rev: clientRev });
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(projId)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Project-Rev': String(clientRev)
      },
      body: payloadJson
    });
    if (res.status === 409) {
      const errData = await res.json().catch(() => ({}));
      setSyncStatus('error', '版本冲突 (409)');
      showConflictBanner(errData.diskRev, clientRev);
      showToast(errData.message || '另一窗口已修改本书，请刷新后继续');
      return false;
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }
    const data = await res.json();
    if (typeof data.rev === 'number') proj.rev = data.rev;
    if (ch) clearLocalDraft(projId, ch.id);
    if (state.project && state.project.id === projId) {
      hideConflictBanner();
      if (!state.saveTimer) {
        state.dirty = false;
        state.dirtyScope = null;
      }
      state.lastSavedAt = nowIso;
      setSyncStatus('ok', `已保存 ${formatRelativeTime(nowIso)}`);
      updateWriterStatusBar();
    }
    if (snapshotReason && ch) {
      const snap = await createSnapshot(snapshotReason, ch, proj);
      if (!snap.ok) {
        showToast('正文已保存，但快照失败：' + snap.error);
      } else if (!silent) {
        showToast(snap.saved ? '已保存并写入历史快照' : '已保存到本地 JSON（快照内容无变化）');
      }
      return true;
    }
    if (!silent) showToast('已保存到本地 JSON');
    return true;
  } catch (err) {
    setSyncStatus('error', '保存失败');
    showToast('保存出错：' + err.message);
    return false;
  }
}

async function flushPendingSave() {
  if (state.saveTimer) {
    clearTimeout(state.saveTimer);
    state.saveTimer = null;
  }
  if (state.dirty && state.project && !state.hasConflict) {
    const ch = getActiveChapter();
    if (state.dirtyScope === 'chapter' && ch) {
      await persistChapter(true, { project: state.project, chapter: ch });
    } else {
      await persistProject(true, null, { project: state.project, chapter: ch });
    }
  }
}

async function fetchProjectsList() {
  try {
    const res = await fetch('/api/projects');
    if (res.status === 401) {
      openAuthOverlay('login');
      return null;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.projectsMeta = data.projects || [];
    showBrokenFilesBanner(data.broken || []);
    const sel = $('projectSelect');
    sel.innerHTML = '';
    for (const p of state.projectsMeta) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = `${p.title} (${p.chapterCount}章)`;
      sel.appendChild(opt);
    }
    if (state.project) sel.value = state.project.id;
    if (state.syncError && !state.dirty && !state.hasConflict) setSyncStatus('ok', '已同步');
    return state.projectsMeta;
  } catch (err) {
    setSyncStatus('error', '后端未连接');
    showToast('无法连接本地服务：' + err.message);
    return null;
  }
}

async function loadProject(id, { skipFlush = false } = {}) {
  if (!skipFlush) await flushPendingSave();
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(id)}`);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    state.project = await res.json();
    if (!Number.isFinite(Number(state.project.rev))) state.project.rev = 0;
    state.chapterAuditCache = new Map();
    state.dirty = false;
    state.dirtyScope = null;
    hideConflictBanner();
    state.lastSavedAt = state.project.updatedAt || null;
    const activeChs = getActiveChapters();
    const rememberedId = loadLastActiveChapter(state.project.id);
    const hit = activeChs.find(c => c.id === rememberedId);
    state.activeChapterId = hit ? hit.id : (activeChs[0]?.id || null);
    if (state.activeChapterId) saveLastActiveChapter(state.project.id, state.activeChapterId);
    $('projectSelect').value = state.project.id;
    setSyncStatus('ok', state.lastSavedAt ? `已同步` : '已加载');
    renderAll();
    return true;
  } catch (err) {
    setSyncStatus('error', '后端未连接');
    showToast('无法加载作品：' + err.message);
    return false;
  }
}

function renderAll() {
  updateEmptyState();
  if (!state.project) return;
  renderShelfView();
  renderChapterList();
  renderActiveChapter();
  renderOutlineView();
  renderCodexView();
  renderLedgerView();
  runLiveAudit();
  renderCopilotContext();
  updateWriterStatusBar();
}

function updateWriterStatusBar() {
  const ch = getActiveChapter();
  const stats = computeBookStats(state.project);
  const chWords = (ch?.content || '').replace(/\s+/g, '').length;
  const todayWords = getTodayWords(state.project?.id);
  $('sbChapterWords').textContent = `本章 ${chWords.toLocaleString()} 字`;
  $('sbBookWords').textContent = `全书 ${stats.totalWords.toLocaleString()} 字`;
  $('sbTodayWords').textContent = `今日码字 +${todayWords.toLocaleString()}`;
  $('sbLastSaved').textContent = state.dirty
    ? '编辑中（本地草稿已双保险备份）'
    : `上次保存：${state.lastSavedAt ? formatRelativeTime(state.lastSavedAt) : '已同步'}`;
}

function renderShelfView() {
  const metas = state.projectsMeta || [];
  const totalAllWords = metas.reduce((s, p) => s + (Number(p.totalWords) || 0), 0);
  const totalAllChapters = metas.reduce((s, p) => s + (Number(p.chapterCount) || 0), 0);
  const todayGlobal = getTodayWords();
  const seven = getLast7DaysWords();

  $('writerKpiGrid').innerHTML = [
    { label: '今日净增码字', val: `+${todayGlobal.toLocaleString()}`, sub: '自动记录于本地浏览器' },
    { label: '名下作品总数', val: `${metas.length}`, sub: `共 ${totalAllChapters} 章有效章节` },
    { label: '累计总字数', val: totalAllWords >= 10000 ? `${(totalAllWords / 10000).toFixed(2)}万` : totalAllWords.toLocaleString(), sub: '不含回收站章节' },
    { label: '近 7 日累计', val: `${seven.total7Days.toLocaleString()}`, sub: '持续更新拉高平台留存' }
  ].map(k => `
    <div class="kpi-card">
      <div class="kpi-label">${k.label}</div>
      <div class="kpi-val">${k.val}</div>
      <div class="kpi-sub">${k.sub}</div>
    </div>
  `).join('');

  $('last7TotalLabel').textContent = `累计 ${seven.total7Days.toLocaleString()} 字`;
  const maxDay = Math.max(200, ...seven.list.map(x => x.words));
  $('dailyBarChart').innerHTML = seven.list.map(d => {
    const pct = Math.max(6, Math.round((d.words / maxDay) * 100));
    const md = d.date.slice(5);
    return `
      <div class="bar-col">
        <span class="bar-num">${d.words > 0 ? d.words : ''}</span>
        <div class="bar-fill ${d.isToday ? 'today' : ''}" style="height:${d.words > 0 ? pct : 6}%"></div>
        <span class="bar-date">${d.isToday ? '今天' : md}</span>
      </div>
    `;
  }).join('');

  $('shelfBookCount').textContent = metas.length;
  const grid = $('shelfGrid');
  grid.innerHTML = '';

  for (const m of metas) {
    const isCurrent = state.project && state.project.id === m.id;
    const displayStats = isCurrent
      ? computeBookStats(state.project)
      : computeBookStats({
          targetWords: m.targetWords,
          updatedAt: m.updatedAt,
          chapters: new Array(m.chapterCount || 0).fill(null).map(() => ({ content: '' }))
        });
    const words = isCurrent ? displayStats.totalWords : (Number(m.totalWords) || 0);
    const targetNum = displayStats.targetWords || 2000000;
    const pct = Math.min(100, +((words / targetNum) * 100).toFixed(2));
    const cover = buildCoverGradient(m.title);

    const card = document.createElement('div');
    card.className = `book-card ${isCurrent ? 'current' : ''}`;
    card.innerHTML = `
      <div class="book-cover-row">
        <div class="book-cover-tile" style="background:${cover.background}; color:${cover.textColor}">
          <span class="cover-seal">${escapeHtml(cover.stampChar)}</span>
        </div>
        <div class="book-meta">
          <h4 class="book-title">${escapeHtml(m.title)}</h4>
          <div class="book-genre">${escapeHtml(m.genre || '未分类')}</div>
          <div class="book-stats-line">${m.chapterCount || 0} 章 · ${words.toLocaleString()} 字 · 进度 ${pct}%</div>
          <div class="book-progress-track"><div class="book-progress-fill" style="width:${Math.max(2, pct)}%"></div></div>
        </div>
      </div>
      <div class="book-card-foot">
        <span class="book-time">${formatRelativeTime(m.updatedAt)}更新</span>
        <div class="row-actions">
          <button class="btn btn-danger-ghost btn-xs" data-act="delete">删除</button>
          <button class="btn btn-ghost btn-xs" data-act="export">导出</button>
          <button class="btn btn-primary btn-xs" data-act="open">${isCurrent ? '继续写作' : '打开作品'}</button>
        </div>
      </div>
    `;
    card.querySelector('[data-act="delete"]').onclick = () => {
      openDeleteProjectModal(m);
    };
    card.querySelector('[data-act="open"]').onclick = async () => {
      if (!isCurrent) await loadProject(m.id);
      switchMainView('write');
    };
    card.querySelector('[data-act="export"]').onclick = async () => {
      if (!isCurrent) await loadProject(m.id);
      $('exportModal').classList.remove('hidden');
    };
    grid.appendChild(card);
  }
}

function openDeleteProjectModal(meta) {
  if (!meta) return;
  state.deleteTargetMeta = meta;
  const nameEl = $('deleteProjName');
  if (nameEl) nameEl.textContent = `《${meta.title || meta.id}》`;
  const chk = $('chkDeleteCleanup');
  if (chk) chk.checked = false;
  $('deleteProjectModal').classList.remove('hidden');
}

async function confirmDeleteProject() {
  const meta = state.deleteTargetMeta;
  if (!meta || !meta.id) return;
  const cleanup = Boolean($('chkDeleteCleanup')?.checked);
  const btn = $('btnConfirmDeleteProject');
  if (btn) { btn.disabled = true; btn.textContent = '删除中…'; }
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(meta.id)}?cleanup=${cleanup ? '1' : '0'}`, {
      method: 'DELETE'
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }
    $('deleteProjectModal').classList.add('hidden');
    state.deleteTargetMeta = null;
    const wasCurrent = state.project && state.project.id === meta.id;
    const list = await fetchProjectsList();
    if (wasCurrent) {
      state.dirty = false;
      state.dirtyScope = null;
      if (list && list.length > 0) {
        await loadProject(list[0].id, { skipFlush: true });
      } else {
        state.project = null;
        state.activeChapterId = null;
        updateEmptyState();
      }
    } else {
      renderShelfView();
    }
    showToast(`已删除《${meta.title}》${cleanup ? '（含历史快照与导出）' : ''}`);
  } catch (err) {
    showToast('删除作品失败：' + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '确认删除'; }
  }
}

async function downloadFullBackupWithHistory() {
  if (!state.project) return showToast('请先打开作品');
  const projId = state.project.id;
  await flushPendingSave();
  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(projId)}/full-export`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rawJson = await res.text();
    const safeTitle = (state.project.title || '墨骨作品备份').replace(/[\\/:*?"<>|\r\n]+/g, '').trim().slice(0, 80) || '墨骨作品备份';
    const d = new Date();
    const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    triggerBrowserDownload(`${safeTitle}_完整备份含快照_${dateStr}.json`, rawJson, 'application/json;charset=utf-8');
    showToast('已下载完整 JSON 备份（含历史快照）');
  } catch (err) {
    exportProjectBackupJson(state.project);
    showToast('服务端打包失败，已降级导出当前内存备份：' + err.message);
  }
}

function getStatusMeta(statusKey) {
  return CHAPTER_STATUSES.find(s => s.key === statusKey) || CHAPTER_STATUSES[0];
}

function getChapterDotStatus(audit) {
  if (!audit || audit.scores?.isEmpty || audit.metrics?.nonWs === 0) return 'empty';
  return audit.scores.aiScore >= 85 && audit.scores.formatScore >= 80
    ? 'ok'
    : (audit.scores.aiScore >= 65 ? 'warn' : 'bad');
}

function getChapterDotTitle(audit) {
  if (!audit || audit.scores?.isEmpty || audit.metrics?.nonWs === 0) return '待写作';
  return `去AI ${audit.scores.aiScore} / 格式 ${audit.scores.formatScore}`;
}

function updateChapterListItem(ch) {
  if (!ch) return;
  const item = document.querySelector(`#chapterList .chapter-item[data-ch-id="${ch.id}"]`);
  if (!item) return;
  const audit = getChapterAuditCached(ch);
  const status = getChapterDotStatus(audit);
  const stMeta = getStatusMeta(ch.status);

  const titleEl = item.querySelector('.ch-item-title');
  if (titleEl) titleEl.textContent = `第${ch.number}章 ${ch.title || '未命名'}`;
  const dotEl = item.querySelector('.dot');
  if (dotEl) {
    dotEl.className = `dot ${status}`;
    dotEl.title = getChapterDotTitle(audit);
  }
  const metaSpan = item.querySelector('.ch-item-meta > span:first-child');
  if (metaSpan) metaSpan.textContent = `${audit.metrics.nonWs} 字 · ${audit.metrics.paraCount} 段`;
  const badgeEl = item.querySelector('.status-badge');
  if (badgeEl) {
    badgeEl.className = `status-badge ${stMeta.colorClass}`;
    badgeEl.textContent = stMeta.label;
  }
}

function renderChapterList() {
  const container = $('chapterList');
  container.innerHTML = '';
  const chapters = getActiveChapters();
  chapters.forEach((ch, idx) => {
    const audit = getChapterAuditCached(ch);
    const status = getChapterDotStatus(audit);
    const stMeta = getStatusMeta(ch.status);

    const div = document.createElement('div');
    div.className = `chapter-item ${ch.id === state.activeChapterId ? 'active' : ''}`;
    div.dataset.chId = ch.id;
    div.innerHTML = `
      <div class="ch-item-top">
        <span class="ch-item-title">第${ch.number}章 ${escapeHtml(ch.title || '未命名')}</span>
        <span class="dot ${status}" title="${escapeAttr(getChapterDotTitle(audit))}"></span>
      </div>
      <div class="ch-item-meta">
        <span>${audit.metrics.nonWs} 字 · ${audit.metrics.paraCount} 段</span>
        <span class="status-badge ${stMeta.colorClass}">${stMeta.label}</span>
      </div>
      <div class="ch-item-actions">
        <button class="mini-act" data-move="up" title="上移" ${idx === 0 ? 'disabled' : ''}>▲</button>
        <button class="mini-act" data-move="down" title="下移" ${idx === chapters.length - 1 ? 'disabled' : ''}>▼</button>
        <button class="mini-act danger" data-move="trash" title="移入回收站">删</button>
      </div>
    `;
    div.onclick = (e) => {
      const actBtn = e.target.closest('[data-move]');
      if (actBtn) {
        e.stopPropagation();
        const act = actBtn.dataset.move;
        if (act === 'trash') {
          ch.isDeleted = true;
          ch.deletedAt = new Date().toISOString();
          renumberActiveChapters();
          if (state.activeChapterId === ch.id) {
            state.activeChapterId = getActiveChapters()[0]?.id || null;
          }
          if (state.activeChapterId) saveLastActiveChapter(state.project.id, state.activeChapterId);
          markDirty();
          renderChapterList();
          renderActiveChapter();
          runLiveAudit();
          renderCopilotContext();
          updateWriterStatusBar();
          showToast(`已将“${ch.title || '未命名'}”移入回收站，并重排剩余章节号`);
        } else {
          const all = state.project.chapters;
          const curAllIdx = all.indexOf(ch);
          const swapTarget = act === 'up' ? chapters[idx - 1] : chapters[idx + 1];
          if (swapTarget) {
            const targetIdx = all.indexOf(swapTarget);
            [all[curAllIdx], all[targetIdx]] = [all[targetIdx], all[curAllIdx]];
            renumberActiveChapters();
            markDirty();
            renderChapterList();
            renderActiveChapter();
          }
        }
        return;
      }
      state.activeChapterId = ch.id;
      saveLastActiveChapter(state.project.id, ch.id);
      renderChapterList();
      renderActiveChapter();
      runLiveAudit();
      renderCopilotContext();
      updateWriterStatusBar();
    };
    container.appendChild(div);
  });

  // Render recycle bin
  const trashed = getDeletedChapters();
  $('trashCount').textContent = trashed.length;
  const trashList = $('trashList');
  trashList.innerHTML = '';
  for (const ch of trashed) {
    const row = document.createElement('div');
    row.className = 'trash-item';
    row.innerHTML = `
      <span class="trash-item-name">第${ch.number}章 ${escapeHtml(ch.title || '未命名')}</span>
      <div class="row-actions">
        <button class="mini-act" data-act="restore">恢复</button>
        <button class="mini-act danger" data-act="purge">彻底删</button>
      </div>
    `;
    row.querySelector('[data-act="restore"]').onclick = () => {
      ch.isDeleted = false;
      delete ch.deletedAt;
      renumberActiveChapters();
      state.activeChapterId = ch.id;
      saveLastActiveChapter(state.project.id, ch.id);
      markDirty();
      renderChapterList();
      renderActiveChapter();
      renderCopilotContext();
      showToast('章节已恢复并重新编号');
    };
    row.querySelector('[data-act="purge"]').onclick = () => {
      if (!confirm(`确定要彻底删除《${ch.title || '未命名'}》吗？删除后无法从回收站恢复！`)) return;
      state.project.chapters = state.project.chapters.filter(x => x.id !== ch.id);
      state.chapterAuditCache.delete(ch.id);
      renumberActiveChapters();
      markDirty();
      renderChapterList();
      renderCopilotContext();
      showToast('已彻底删除并重排编号');
    };
    trashList.appendChild(row);
  }
}

function renderActiveChapter(options = {}) {
  if (!options.keepBeatHighlights) {
    document.querySelectorAll('#beatDrawer .field-missing').forEach(el => el.classList.remove('field-missing'));
  }
  const ch = getActiveChapter();
  if (!ch) return;
  state.activeChapterId = ch.id;
  $('activeChNum').textContent = `第${ch.number}章`;
  $('chapterTitleInput').value = ch.title || '';
  $('chapterStatusSelect').value = ch.status || 'draft';
  const b = ch.beatSheet || {};
  $('beatPov').value = b.pov || '';
  $('beatGoalConflict').value = b.goalConflict || '';
  $('beatFiveFacts').value = b.fiveFacts || '';
  $('beatEmoQuestions').value = b.emoQuestions || '';
  $('beatActionNodes').value = b.actionNodes || '';
  $('beatDialogueTaboo').value = b.dialogueTaboo || '';
  $('beatHook').value = b.hook || '';
  const nextContent = ch.content || '';
  const editorEl = $('chapterEditor');
  if (editorEl.value !== nextContent) {
    editorEl.value = nextContent;
  }
  state.lastKnownChWords = nextContent.replace(/\s+/g, '').length;

  // Check local emergency draft recovery
  const draft = loadLocalDraft(state.project.id, ch.id);
  const serverTime = new Date(ch.updatedAt || state.project.updatedAt || 0).getTime();
  const draftTime = draft?.updatedAt ? new Date(draft.updatedAt).getTime() : 0;
  if (draft && draft.content !== (ch.content || '') && draftTime > serverTime) {
    state.pendingDraft = draft;
    $('draftRecoveryText').textContent = `发现较新的本地自动草稿（${formatRelativeTime(draft.updatedAt)} · ${(draft.content || '').replace(/\s+/g, '').length} 字），是否恢复？`;
    $('draftRecoveryBanner').classList.remove('hidden');
  } else {
    state.pendingDraft = null;
    $('draftRecoveryBanner').classList.add('hidden');
  }

  renderInjectedCodex();
  syncChecklists();
  syncEditorModeView();
  updateWriterStatusBar();
}

function renderInjectedCodex() {
  const ch = getActiveChapter();
  const matched = detectInjectedCodex(state.project, ch);
  $('injectedCount').textContent = matched.length;
  const wrap = $('injectedCodexTags');
  wrap.innerHTML = '';
  if (!matched.length) {
    wrap.innerHTML = '<span class="tiny-hint">细纲或上章尾暂未命中角色/道具关键词</span>';
    return;
  }
  for (const item of matched) {
    const chip = document.createElement('span');
    chip.className = `codex-chip ${item.type}`;
    chip.textContent = item.name;
    chip.title = `${item.summary || ''}\n欲望：${item.desire || ''}\n边界：${item.boundary || ''}`;
    chip.onclick = () => switchMainView('codex');
    wrap.appendChild(chip);
  }
}

function syncEditorModeView() {
  const ch = getActiveChapter();
  const editor = $('chapterEditor');
  const hl = $('highlightView');
  const mob = $('mobileView');

  editor.classList.toggle('hidden', state.editorMode !== 'edit');
  hl.classList.toggle('hidden', state.editorMode !== 'highlight');
  mob.classList.toggle('hidden', state.editorMode !== 'mobile');

  if (state.editorMode === 'highlight') {
    const audit = state.lastAudit || auditChapterText(ch?.content || '');
    hl.innerHTML = renderHighlightedHtml(ch?.content || '', audit.spans);
  } else if (state.editorMode === 'mobile') {
    mob.innerHTML = renderTomatoMobilePreview(`第${ch?.number || 1}章 ${ch?.title || ''}`, ch?.content || '');
  }
}

function runLiveAudit() {
  const ch = getActiveChapter();
  const audit = getChapterAuditCached(ch);
  state.lastAudit = audit;

  const setScore = (id, val, isEmpty) => {
    const el = $(id);
    if (isEmpty || val === null || val === undefined) {
      el.textContent = '待写作';
      el.className = 'score-value empty';
      return;
    }
    el.textContent = val;
    el.className = 'score-value ' + (val >= 85 ? 'ok' : (val >= 65 ? 'warn' : 'bad'));
  };
  setScore('scoreAi', audit.scores.aiScore, audit.scores.isEmpty);
  setScore('scoreFormat', audit.scores.formatScore, audit.scores.isEmpty);

  const aiSub = $('scoreAiSub');
  if (aiSub) {
    aiSub.textContent = audit.scores.isEmpty
      ? '输入正文后自动评估'
      : (audit.scores.aiCapped ? '部分类别扣分已触封顶，请看明细' : 'L1/L2/L3 与突发度');
  }
  const fixBtn = $('btnFixHitsShortcut');
  if (fixBtn) {
    fixBtn.disabled = (!audit.issues || audit.issues.totalCount === 0);
  }

  const m = audit.metrics;
  const s = audit.statuses;
  const tiles = [
    { k: '有效字数', v: `${m.nonWs}`, t: `目标 ${TOMATO_TARGETS.nonWsIdealMin}–${TOMATO_TARGETS.nonWsIdealMax} (底线${TOMATO_TARGETS.nonWsMin})`, st: s.nonWs },
    { k: '竖屏短段数', v: `${m.paraCount} 段`, t: `目标 ${TOMATO_TARGETS.parasMin}–${TOMATO_TARGETS.parasMax} 段`, st: s.paras },
    { k: '段均字数', v: `${m.avgPara} 字`, t: `目标 ${TOMATO_TARGETS.avgParaMin}–${TOMATO_TARGETS.avgParaMax} 字/段`, st: s.avgPara },
    { k: '平均句长', v: `${m.avgSent} 字`, t: `目标 ${TOMATO_TARGETS.avgSentMin}–${TOMATO_TARGETS.avgSentMax} 字`, st: s.avgSent },
    { k: '句长波动(突发度)', v: `σ ${m.sentStd}`, t: `≥${TOMATO_TARGETS.sentStdMin.toFixed(1)} 有长短呼吸感`, st: s.sentStd },
    { k: '逗句比', v: `${m.cpRatio}`, t: `目标 ${TOMATO_TARGETS.cpMin.toFixed(2)}–${TOMATO_TARGETS.cpMax.toFixed(2)}`, st: s.cpRatio },
    { k: '对话密度', v: `${m.quotesPer10k}/万`, t: `共 ${m.quotes} 句 (≥${TOMATO_TARGETS.quotesPer10kMin})`, st: s.quotesPer10k },
    { k: '破折号', v: `${m.emDash} 个`, t: `番茄竖屏建议 ≤${TOMATO_TARGETS.emDashMax}`, st: s.emDash }
  ];

  $('metricsGrid').innerHTML = tiles.map(t => `
    <div class="metric-tile ${t.st}">
      <div class="metric-k"><span>${t.k}</span></div>
      <div class="metric-v">${t.v}</div>
      <div class="metric-t">${t.t}</div>
    </div>
  `).join('');

  const list = $('issuesList');
  const rows = [];
  const iss = audit.issues;

  if (iss.l1Hits.length) {
    rows.push(`<div class="issue-row"><b>L1 硬禁词（${iss.l1Hits.reduce((a, b) => a + b.count, 0)} 处）</b>：${iss.l1Hits.map(x => `${escapeHtml(x.term)}×${x.count}`).join('、')}</div>`);
  }
  if (iss.nameHits.length) {
    rows.push(`<div class="issue-row"><b>AI 高频人名（${iss.nameHits.reduce((a, b) => a + b.count, 0)} 处）</b>：${iss.nameHits.map(x => `${escapeHtml(x.term)}×${x.count}`).join('、')}</div>`);
  }
  for (const h of iss.l2Hits) {
    rows.push(`<div class="issue-row l2"><b>L2 ${escapeHtml(h.label)}（×${h.count}）</b>：${escapeHtml(h.examples.join(' / '))}<br><small>${escapeHtml(h.tip)}</small></div>`);
  }
  for (const h of iss.l3Hits) {
    rows.push(`<div class="issue-row l3"><b>L3 ${escapeHtml(h.label)}（×${h.count}）</b>：${escapeHtml(h.examples.join(' / '))}<br><small>${escapeHtml(h.tip)}</small></div>`);
  }
  if (iss.longWalls.length) {
    rows.push(`<div class="issue-row l2"><b>超长文字墙（${iss.longWalls.length} 段）</b>：第 ${iss.longWalls.map(w => `${w.paraIndex}段(${w.len}字)`).join('、')}，建议拆碎。</div>`);
  }
  if (!rows.length && m.nonWs > 0) {
    rows.push('<div class="issue-row clean">✓ L1 / L2 / L3 自动脚本 0 命中！请配合下方五维信息与 6 问盲读终审。</div>');
  } else if (m.nonWs === 0) {
    rows.push('<div class="tiny-hint">输入或生成正文后，实时显示 AI 味破绽与番茄格式诊断。</div>');
  }
  list.innerHTML = rows.join('');

  if (state.editorMode !== 'edit') {
    syncEditorModeView();
  }
}

function renderOutlineView() {
  const o = state.project.outline || {};
  $('outTitle').value = state.project.title || '';
  if ($('outAuthor')) $('outAuthor').value = state.project.author || '';
  $('outGenre').value = state.project.genre || '';
  $('outTargetWords').value = state.project.targetWords || '';
  if ($('outDescription')) $('outDescription').value = state.project.description || '';
  $('outHighConcept').value = o.highConcept || '';
  $('outGoldenFinger').value = o.goldenFinger || '';
  $('outFlaw').value = o.protagonistFlaw || '';
  $('outAntiCollapse').value = o.antiCollapse || '';
  $('outVolumeMap').value = o.volumeMap || '';
  $('outCurrentVolume').value = o.currentVolume || '';
}

function renderCodexView() {
  const grid = $('codexGrid');
  grid.innerHTML = '';
  const items = (state.project.codex || []).filter(e => state.codexFilter === 'all' || e.type === state.codexFilter);

  if (!items.length) {
    grid.innerHTML = '<div class="empty-hint">当前分类暂无条目，点右上角“+ 新增设定条目”。</div>';
    return;
  }

  for (const entry of items) {
    const card = document.createElement('div');
    card.className = 'codex-card';
    const typeLabels = { character: '角色卡', villain: '反派利益链', location: '地点', rule: '规则/道具' };
    card.innerHTML = `
      <div class="codex-card-head">
        <span class="codex-badge ${entry.type}">${typeLabels[entry.type] || entry.type}</span>
        <div class="row-between">
          <label style="font-size:11px;display:flex;align-items:center;gap:4px;color:var(--ink-muted)">
            <input type="checkbox" data-k="alwaysInject" ${entry.alwaysInject ? 'checked' : ''} />常驻注入
          </label>
          <button class="btn-icon" data-del="${entry.id}" title="删除">✕</button>
        </div>
      </div>
      <div class="form-grid-2">
        <label class="field"><span>名称</span><input type="text" data-k="name" value="${escapeAttr(entry.name)}" /></label>
        <label class="field"><span>分类</span>
          <select data-k="type">
            <option value="character" ${entry.type === 'character' ? 'selected' : ''}>角色卡</option>
            <option value="villain" ${entry.type === 'villain' ? 'selected' : ''}>反派利益链</option>
            <option value="location" ${entry.type === 'location' ? 'selected' : ''}>地点</option>
            <option value="rule" ${entry.type === 'rule' ? 'selected' : ''}>规则/道具</option>
          </select>
        </label>
      </div>
      <label class="field"><span>触发别名（逗号分隔，命中即自动注入）</span><input type="text" data-k="aliases" value="${escapeAttr((entry.aliases || []).join(', '))}" /></label>
      <label class="field"><span>身份与定位</span><textarea rows="2" data-k="summary">${escapeHtml(entry.summary || '')}</textarea></label>
      <label class="field"><span>核心欲望 / 既得利益</span><textarea rows="2" data-k="desire">${escapeHtml(entry.desire || '')}</textarea></label>
      <label class="field"><span>行为边界 / 底牌与顾虑</span><textarea rows="2" data-k="boundary">${escapeHtml(entry.boundary || '')}</textarea></label>
      <label class="field"><span>缺陷 / 口癖 / 说话方式</span><input type="text" data-k="flaw" value="${escapeAttr(entry.flaw || '')}" /></label>
      <label class="field"><span>演变或退场规划</span><textarea rows="2" data-k="exitPlan">${escapeHtml(entry.exitPlan || '')}</textarea></label>
    `;

    card.querySelectorAll('input, select, textarea').forEach(el => {
      const syncCodexField = (isChange) => {
        const key = el.dataset.k;
        if (!key) return;
        if (key === 'alwaysInject') entry.alwaysInject = el.checked;
        else if (key === 'aliases') entry.aliases = el.value.split(/[,，、]/).map(s => s.trim()).filter(Boolean);
        else entry[key] = el.value;
        markDirty();
        renderInjectedCodex();
        renderCopilotContext();
        if (isChange && key === 'type') renderCodexView();
      };
      if (el.tagName === 'SELECT' || el.type === 'checkbox') {
        el.addEventListener('change', () => syncCodexField(true));
      } else {
        el.addEventListener('input', () => syncCodexField(false));
        el.addEventListener('change', () => syncCodexField(true));
      }
    });

    card.querySelector(`[data-del="${entry.id}"]`).onclick = () => {
      if (!confirm(`确定删除设定条目「${entry.name || '未命名'}」吗？`)) return;
      state.project.codex = state.project.codex.filter(x => x.id !== entry.id);
      markDirty();
      renderCodexView();
      renderInjectedCodex();
      renderCopilotContext();
    };

    grid.appendChild(card);
  }
}

function renderLedgerView() {
  $('ledgerInput').value = state.project.ledger || '';
  const tbody = $('foreshadowBody');
  tbody.innerHTML = '';
  for (const f of state.project.foreshadowing || []) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input type="text" data-k="code" value="${escapeAttr(f.code)}" /></td>
      <td><textarea rows="2" data-k="content">${escapeHtml(f.content)}</textarea></td>
      <td><input type="text" data-k="plant" value="${escapeAttr(f.plant || '')}" /></td>
      <td><input type="text" data-k="advance" value="${escapeAttr(f.advance || '')}" /></td>
      <td><input type="text" data-k="payoff" value="${escapeAttr(f.payoff || '')}" /></td>
      <td>
        <select data-k="status">
          <option value="已埋设" ${f.status === '已埋设' ? 'selected' : ''}>已埋设</option>
          <option value="推进中" ${f.status === '推进中' ? 'selected' : ''}>推进中</option>
          <option value="已回收" ${f.status === '已回收' ? 'selected' : ''}>已回收</option>
        </select>
      </td>
      <td><button class="btn-icon" data-del="${f.id}">✕</button></td>
    `;
    tr.querySelectorAll('input, select, textarea').forEach(el => {
      const syncFsField = () => {
        f[el.dataset.k] = el.value;
        markDirty();
      };
      if (el.tagName === 'SELECT') {
        el.addEventListener('change', syncFsField);
      } else {
        el.addEventListener('input', syncFsField);
        el.addEventListener('change', syncFsField);
      }
    });
    tr.querySelector(`[data-del="${f.id}"]`).onclick = () => {
      if (!confirm(`确定删除伏笔「${f.code || ''} ${f.content || ''}」吗？`)) return;
      state.project.foreshadowing = state.project.foreshadowing.filter(x => x.id !== f.id);
      markDirty();
      renderLedgerView();
    };
    tbody.appendChild(tr);
  }
}

function renderStaticChecklists() {
  $('fiveDimList').innerHTML = FIVE_DIM_CHECKLIST.map(c => `
    <label class="check-item"><input type="checkbox" data-cl-type="fiveDim" data-cl-key="${escapeAttr(c.id)}" /><span><b>${c.name}</b>：${c.desc}</span></label>
  `).join('');
  $('blindReadList').innerHTML = BLIND_READ_QUESTIONS.map((q, i) => `
    <label class="check-item"><input type="checkbox" data-cl-type="blindRead" data-cl-key="q${i}" /><span>${i + 1}. ${q}</span></label>
  `).join('');
  document.querySelectorAll('#fiveDimList input[data-cl-type], #blindReadList input[data-cl-type]').forEach(chk => {
    chk.addEventListener('change', () => {
      const ch = getActiveChapter();
      if (!ch) return;
      ch.checklist = ch.checklist || { fiveDim: {}, blindRead: {} };
      const t = chk.dataset.clType;
      ch.checklist[t] = ch.checklist[t] || {};
      ch.checklist[t][chk.dataset.clKey] = chk.checked;
      markDirty('chapter');
    });
  });
  syncChecklists();
}

function syncChecklists() {
  const ch = getActiveChapter();
  const cl = ch?.checklist || { fiveDim: {}, blindRead: {} };
  document.querySelectorAll('#fiveDimList input[data-cl-type], #blindReadList input[data-cl-type]').forEach(chk => {
    const t = chk.dataset.clType;
    chk.checked = Boolean(cl[t] && cl[t][chk.dataset.clKey]);
  });
}

function initCopilotTools() {
  const sel = $('toolSelect');
  const groups = ['执笔精修', '剧情大纲', '防崩审计'];
  sel.innerHTML = '';
  for (const g of groups) {
    const og = document.createElement('optgroup');
    og.label = g;
    WORKFLOW_TOOLS.filter(t => t.group === g).forEach(t => {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.name;
      og.appendChild(opt);
    });
    sel.appendChild(og);
  }
  sel.onchange = () => {
    renderCopilotContext();
  };
  renderCopilotContext();
}

function renderCopilotContext() {
  const tool = WORKFLOW_TOOLS.find(t => t.id === $('toolSelect').value) || WORKFLOW_TOOLS[0];
  $('toolDesc').textContent = tool.desc;
  const ch = getActiveChapter();
  const injected = state.project ? detectInjectedCodex(state.project, ch) : [];
  const prev = state.project ? getPreviousChapter(state.project, ch) : null;
  const modelName = tool.stage === 'write' ? state.apiConfig.writeModel : state.apiConfig.planModel;
  const prevTailLen = prev ? Math.min(PREV_TAIL_CHARS, (prev.content || '').length) : 0;
  const pMode = state.apiConfig.promptMode || 'auto';
  const isLiteAuto = pMode === 'lite' || (pMode === 'auto' && /qwen|qwq|glm|yi-|baichuan|llama|mistral|mixtral|gemma|flash|mini|lite|7b|8b|14b|32b/i.test(modelName || ''));
  const modeTag = isLiteAuto ? '轻量防崩版' : '标准去AI';
  const streamTag = state.apiConfig.disableStream ? '｜非流式兼容' : '';
  $('copilotContextBar').textContent =
    `自动注入：Codex ${injected.length} 条｜上章尾 ${prevTailLen} 字｜模型：${modelName || '未设'}（${modeTag}${streamTag}）`;

  const applyBtn = $('btnApplyOutput');
  const appendBtn = $('btnAppendOutput');
  if (tool.applyTarget === 'none') {
    applyBtn.disabled = true;
    appendBtn.disabled = true;
    applyBtn.textContent = '仅参考·不可回填';
    appendBtn.textContent = '仅参考';
  } else {
    applyBtn.disabled = false;
    appendBtn.disabled = false;
    appendBtn.textContent = '追加';
    if (tool.applyTarget === 'master_outline') applyBtn.textContent = '回填总纲';
    else if (tool.applyTarget === 'ledger') applyBtn.textContent = '回填账本';
    else if (tool.applyTarget === 'volume') applyBtn.textContent = '回填卷纲';
    else if (tool.applyTarget === 'beat') applyBtn.textContent = '拆填细纲';
    else applyBtn.textContent = '回填正文';
  }
}

function toggleRightDrawer(force) {
  const isOpen = typeof force === 'boolean'
    ? document.body.classList.toggle('right-drawer-open', force)
    : document.body.classList.toggle('right-drawer-open');
  const backdrop = $('rightDrawerBackdrop');
  if (backdrop) backdrop.classList.toggle('hidden', !isOpen);
}

function updateEmptyState() {
  const welcome = $('welcomeEmptyState');
  const panes = document.querySelectorAll('.view-pane');
  if (!state.project) {
    if (welcome) welcome.classList.remove('hidden');
    panes.forEach(p => p.classList.remove('active'));
    document.body.classList.remove('view-write');
    toggleRightDrawer(false);
  } else {
    if (welcome) welcome.classList.add('hidden');
    document.body.classList.toggle('view-write', state.activeView === 'write');
    panes.forEach(p => p.classList.toggle('active', p.id === `view-${state.activeView}`));
  }
}

function switchMainView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.nav-tab').forEach(b => b.classList.toggle('active', b.dataset.view === viewName));
  if (viewName !== 'write') {
    toggleRightDrawer(false);
  }
  updateEmptyState();
  if (viewName === 'shelf') {
    fetchProjectsList().then((list) => { if (list) renderShelfView(); });
  }
}

function switchRightTab(tabName) {
  document.querySelectorAll('.right-tab').forEach(b => b.classList.toggle('active', b.dataset.rtab === tabName));
  document.querySelectorAll('.right-pane').forEach(p => p.classList.toggle('active', p.id === `rtab-${tabName}`));
}

function resolveMaxTokens(provider, model, isProseWrite = false) {
  const m = String(model || '').toLowerCase();
  const p = String(provider || '').toLowerCase();
  const isReasoning = m.startsWith('gemini-4') || m.includes('reasoner') || m.includes('thinking') || m.includes('-r1') || m.includes('qwq') || m.includes('qwen') || m.includes('glm-5') || m.includes('glm-4.5') || m.includes('kimi') || m.includes('v4') || m.includes('flash') || m.startsWith('o3') || m.startsWith('o1');
  if (isProseWrite) {
    // Thinking models on relays often merge CoT + prose into max_tokens; give 16384 so CoT never starves final prose
    return isReasoning ? 16384 : 4096;
  }
  if (m.startsWith('gemini-4') || isReasoning) {
    return 16384;
  }
  if (p === 'gemini' || p === 'anthropic' || m.includes('gemini') || m.includes('claude') || m.includes('gpt-4.1')) {
    return 12288;
  }
  return 8192;
}

function stripAccidentalLineNumbers(text) {
  const lines = String(text || '').split(/\r?\n/);
  const strictNumRe = /^\s*\d{1,3}(?:\.(?!\d)|[、)])\s*/;
  let numberedCount = 0;
  let nonEmptyCount = 0;
  for (const l of lines) {
    const t = l.trim();
    if (!t) continue;
    nonEmptyCount++;
    if (strictNumRe.test(l)) numberedCount++;
  }
  // If model accidentally numbered paragraphs (e.g. "53. 折腾到后半夜..."), strip leading numbers cleanly
  if (numberedCount >= 8 && numberedCount / Math.max(1, nonEmptyCount) >= 0.45) {
    return lines.map(l => l.replace(strictNumRe, '')).join('\n').trim();
  }
  return text;
}

function stripLeakedChineseCoT(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return '';
  // Look for explicit Chinese final-prose handoff markers after leaked analysis/draft
  const handoffRe = /(?:^|\n)\s*(?:#{1,4}\s*|\*{2}\s*)?(?:以下是|下面(?:输出|是)|最终(?:修改后|定稿|纯)?正文|修改后的(?:完整)?(?:纯)?正文|定稿正文|正文如下)[：:\s]*\*{0,2}\s*\n+/g;
  let lastEnd = -1;
  let m;
  while ((m = handoffRe.exec(trimmed)) !== null) {
    lastEnd = m.index + m[0].length;
  }
  if (lastEnd > 0) {
    const tail = trimmed.slice(lastEnd).trim();
    const tailCjk = (tail.match(/[\u4e00-\u9fff]/g) || []).length;
    if (tailCjk >= 280) {
      return tail;
    }
  }
  // Handle leaked numbered-draft pass followed by unnumbered final prose (e.g., 1..85 check pass + clean prose)
  const lines = trimmed.split(/\r?\n/);
  const strictNumRe = /^\s*\d{1,3}(?:\.(?!\d)|[、)])\s*/;
  let lastNumIdx = -1;
  let totalNumLines = 0;
  for (let i = 0; i < lines.length; i++) {
    if (strictNumRe.test(lines[i])) {
      totalNumLines++;
      lastNumIdx = i;
    }
  }
  if (totalNumLines >= 15 && lastNumIdx < lines.length - 10) {
    const afterNum = lines.slice(lastNumIdx + 1).join('\n').trim();
    const afterCjk = (afterNum.match(/[\u4e00-\u9fff]/g) || []).length;
    if (afterCjk >= 500) {
      // Also trim any 1-2 line Chinese meta transition right after numbered block
      return afterNum.replace(/^(?:好的|检查完毕|确认无误|下面输出|最终正文)[^\n]*\n+/i, '').trim();
    }
  }
  return text;
}

function extractFencedProse(text) {
  const startTag = '<<<正文开始>>>';
  const endTag = '<<<正文结束>>>';
  const sIdx = text.lastIndexOf(startTag);
  if (sIdx < 0) return { fenced: false, text };
  const afterStart = text.slice(sIdx + startTag.length);
  const eIdx = afterStart.indexOf(endTag);
  const inner = eIdx >= 0 ? afterStart.slice(0, eIdx) : afterStart;
  return { fenced: true, text: inner.trim() };
}

function stripThinkTags(text, isProseWrite = false) {
  if (!text) return '';
  let out = String(text).replace(/<(think|thought|thinking|reasoning)>[\s\S]*?<\/\1>\s*/gi, '');
  // Handle vLLM/OneAPI relays where <think> was in prompt template and only closing </think> is emitted
  out = out.replace(/^[\s\S]*?<\/(think|thought|thinking|reasoning)>\s*/i, '');
  const openIdx = out.search(/<(think|thought|thinking|reasoning)>/i);
  if (openIdx >= 0) {
    out = out.slice(0, openIdx);
  }
  if (isProseWrite) {
    const f = extractFencedProse(out);
    if (f.fenced) {
      out = stripAccidentalLineNumbers(f.text);
    } else {
      out = stripLeakedEnglishCoT(out);
      out = stripLeakedChineseCoT(out);
      out = stripAccidentalLineNumbers(out);
    }
    // Strip stray fence tags or leading "# 第X章" markdown headings if any
    out = out.replace(/<<<正文(?:开始|结束)>>>/g, '').trim();
  }
  return out;
}

function isValidChineseProse(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  // Reject arithmetic word-counting CoT leaks like "+9=97, +11=108, +7=115"
  if (/(?:\+\s*\d+\s*=\s*\d+[,，\s]*){4,}/.test(s)) return false;
  const nonWs = s.replace(/\s+/g, '').length;
  const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
  if (cjk < 400 || cjk / Math.max(1, nonWs) < 0.5) return false;
  if (/^(?:let me |let's |thinking process|thought process|analysis:)/i.test(s)) return false;
  return true;
}

function stripLeakedEnglishCoT(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return '';
  const cotStartRe = /^(?:let me |let's |okay[,.\s!:]|alright[,.\s!:]|first[,.\s!:]|i need to |i will |i should |i'll |thinking process[:：]?|thought process[:：]?|analysis[:：]?|here(?:'s| is) (?:my |the )?(?:plan|analysis|draft)|step\s*1[:.\s]|drafting plan|reviewing the )/i;
  if (!cotStartRe.test(trimmed)) return text;

  const lines = trimmed.split(/\r?\n/);
  const isMetaOrEngLine = (line) => {
    const s = line.trim();
    if (!s) return false;
    if (/^[-=*_]{3,}$/.test(s)) return true;
    if (/^(?:#{1,4}\s*|\*{2}\s*)?(?:正文|第\s*\d+\s*章|draft|final|output|chapter\s*\d+)/i.test(s)) return true;
    const engWords = (s.match(/[A-Za-z]{2,}/g) || []).length;
    const cjkCount = (s.match(/[\u4e00-\u9fff]/g) || []).length;
    // English reasoning / mixed bullet analysis lines
    if (engWords >= 3 && engWords * 2 >= cjkCount) return true;
    if (/^(?:\d+[.)、]|[-*•])\s+/.test(s) && engWords >= 2) return true;
    if (/(?:word count|character|outline|perspective|pov|hook|requirements|let's write|let me|drafting|check|verify|scene\s*\d)/i.test(s)) return true;
    return false;
  };

  let lastMetaIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (isMetaOrEngLine(lines[i])) {
      lastMetaIdx = i;
    }
  }
  if (lastMetaIdx < 0 || lastMetaIdx >= lines.length - 1) return text;

  const prefix = lines.slice(0, lastMetaIdx + 1).join('\n');
  const suffix = lines.slice(lastMetaIdx + 1).join('\n').trim();
  const prefixEngWords = (prefix.match(/[A-Za-z]{2,}/g) || []).length;
  const suffixCjk = (suffix.match(/[\u4e00-\u9fff]/g) || []).length;
  if (prefixEngWords >= 18 && suffixCjk >= 280) {
    return suffix;
  }
  return text;
}

function detectRunawayLoop(rawText, isProseWrite = false) {
  const rawStr = String(rawText || '');
  const hasFence = isProseWrite && rawStr.includes('<<<正文开始>>>');
  const clean = stripThinkTags(rawStr, isProseWrite);
  const cleanNonWs = clean.replace(/\s+/g, '').length;
  const rawNonWs = rawStr.replace(/\s+/g, '').length;

  // Detect CoT arithmetic character-counting madness ("+9=97, +11=108, +7=115...")
  if (isProseWrite && !hasFence && /(?:\+\s*\d+\s*=\s*\d+[,，\s]*){6,}/.test(rawStr)) {
    return {
      tripped: true,
      reason: '模型陷入思考逐字数数死循环（+11=108…），已自动熔断止损（建议取消勾选“关闭流式”或切换非思考模型如 deepseek-chat）',
      cleanText: ''
    };
  }

  if (isProseWrite && rawNonWs > 22000) {
    return {
      tripped: true,
      reason: `原始输出严重失控（累计 ${rawNonWs} 字，已自动熔断止损）`,
      cleanText: hasFence ? clean : ''
    };
  }
  if (isProseWrite && hasFence && cleanNonWs > 5200) {
    return {
      tripped: true,
      reason: `正文超出单章安全上限（已达 ${cleanNonWs} 字，已自动熔断省额度）`,
      cleanText: clean
    };
  }
  if (isProseWrite && !hasFence && cleanNonWs > 5200) {
    // Without <<<正文开始>>>, >5200 chars on a relay is almost always leaked CoT before prose fence
    if (cleanNonWs > 15000) {
      return {
        tripped: true,
        reason: `中转站泄露了过长思考草稿（累计 ${cleanNonWs} 字且未输出正文标记），已自动熔断止损`,
        cleanText: ''
      };
    }
  }
  if (clean.length >= 160) {
    const tail = clean.slice(-280);
    const mShort = tail.match(/([^\s]{2,4})\1{5,}/);
    const mLong = tail.match(/([^\n]{4,28}?)\1{4,}/);
    const hit = mShort || mLong;
    if (hit) {
      const cutAt = clean.lastIndexOf(hit[0]);
      const trimmed = cutAt > 60 ? clean.slice(0, cutAt).trimEnd() : clean;
      return {
        tripped: true,
        reason: `检测到模型复读崩坏（重复片段“${hit[1].slice(0, 12)}”），已自动熔断止损`,
        cleanText: trimmed
      };
    }
  }
  return { tripped: false, reason: '', cleanText: clean };
}

function countAuditHits(audit) {
  if (!audit || !audit.issues) return 0;
  const iss = audit.issues;
  return (iss.l1Hits?.length || 0)
    + (iss.nameHits?.length || 0)
    + (iss.l2Hits?.length || 0)
    + (iss.l3Hits?.length || 0)
    + (iss.longWalls?.length || 0)
    + ((audit.metrics?.emDash || 0) > 1 ? 1 : 0);
}

async function callLlmOnce({ cfg, model, systemPrompt, userPrompt, maxTokens, controller, isProseWrite, onDelta, onThinking, onStatus }) {
  const tempVal = Number(cfg.temperature);
  const safeTemp = Number.isFinite(tempVal) ? tempVal : 0.6;
  const penVal = Number(cfg.presencePenalty);
  let safePenalty = Number.isFinite(penVal) && penVal > 0 ? penVal : 0;
  const endpoint = cfg.disableStream ? '/api/llm/chat' : '/api/llm/stream';

  const makePayload = (usePenalty) => JSON.stringify({
    provider: cfg.provider,
    baseUrl: cfg.baseUrl,
    apiKey: cfg.apiKey,
    model,
    temperature: safeTemp,
    presencePenalty: usePenalty ? safePenalty : 0,
    maxTokens,
    systemPrompt,
    userPrompt
  });

  let res = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: makePayload(true),
      signal: controller.signal
    });
    // If a strict relay rejects presence_penalty with HTTP 400, retry once without it
    if (res.status === 400 && safePenalty > 0 && attempt === 0) {
      const errPeek = await res.clone().text().catch(() => '');
      if (/penalty|unsupported|invalid/i.test(errPeek)) {
        safePenalty = 0;
        if (onStatus) onStatus('中转站不支持防复读参数，自动降级重试中…');
        continue;
      }
    }
    if ((res.status === 429 || res.status >= 500) && attempt === 0) {
      if (onStatus) onStatus(`上游返回 ${res.status}，1.5 秒后自动重试 (1/1)…`);
      await new Promise((resolve, reject) => {
        const t = setTimeout(resolve, 1500);
        controller.signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
      });
      continue;
    }
    break;
  }

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `HTTP ${res.status}`);
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || '上游接口返回失败');
    const cleaned = stripThinkTags(data.content || '', isProseWrite).trim();
    const guard = detectRunawayLoop(cleaned, isProseWrite);
    if (onDelta) onDelta(guard.cleanText);
    return {
      text: guard.cleanText,
      finishReason: data.finishReason || 'stop',
      runawayReason: guard.tripped ? guard.reason : ''
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let sseBuffer = '';
  let rawText = '';
  let finishReason = 'stop';
  let runawayReason = '';
  let lastGuardLen = 0;

  const processBlock = (block) => {
    for (const rawLine of block.split(/\r?\n/)) {
      if (!rawLine.startsWith('data:')) continue;
      const payloadStr = rawLine.slice(5).trim();
      if (!payloadStr || payloadStr === '[DONE]') continue;
      let ev;
      try { ev = JSON.parse(payloadStr); } catch { continue; }
      if (ev.error) throw new Error(ev.error);
      if (ev.thinking && onThinking) {
        onThinking();
      }
      if (ev.delta) {
        rawText += ev.delta;
        const hasFence = isProseWrite && rawText.includes('<<<正文开始>>>');
        const visible = stripThinkTags(rawText, isProseWrite);
        if (isProseWrite && !hasFence && /^(?:let me |let's |okay|first|thinking process|analysis|好的[，,。]|我来|首先|让我|1\.\s)/i.test(rawText.trim())) {
          if (onThinking) onThinking();
        } else if (onDelta) {
          onDelta(visible);
        }
        if (rawText.length - lastGuardLen >= 100) {
          lastGuardLen = rawText.length;
          const guard = detectRunawayLoop(rawText, isProseWrite);
          if (guard.tripped) {
            runawayReason = guard.reason;
            rawText = guard.cleanText;
            if (onDelta) onDelta(rawText);
            return 'STOP_RUNAWAY';
          }
        }
      }
      if (ev.done && ev.finishReason) {
        finishReason = ev.finishReason;
      }
    }
    return null;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      sseBuffer += decoder.decode();
      if (sseBuffer.trim()) {
        processBlock(sseBuffer);
      }
      break;
    }
    sseBuffer += decoder.decode(value, { stream: true });
    const events = sseBuffer.split(/\r?\n\r?\n/);
    sseBuffer = events.pop() || '';
    let tripped = false;
    for (const block of events) {
      if (processBlock(block) === 'STOP_RUNAWAY') {
        tripped = true;
        break;
      }
    }
    if (tripped) {
      try { await reader.cancel(); } catch {}
      break;
    }
  }

  return {
    text: stripThinkTags(rawText, isProseWrite).trim(),
    finishReason,
    runawayReason
  };
}

async function runCopilotTool(mode) {
  if (!state.project) return showToast('请先加载或创建作品');
  const toolId = $('toolSelect').value;
  const tool = WORKFLOW_TOOLS.find(t => t.id === toolId);
  const ch = getActiveChapter();
  const extra = $('copilotExtra').value.trim();
  const cfg = state.apiConfig;
  const model = tool.stage === 'write' ? cfg.writeModel : cfg.planModel;
  const promptOpts = { model, promptMode: cfg.promptMode || 'auto' };
  const built = buildPrompt(toolId, state.project, ch, state.lastAudit, extra, promptOpts);
  const fullText = `【SYSTEM PROMPT】\n${built.systemPrompt}\n\n【USER PROMPT】\n${built.userPrompt}`;

  if (mode === 'preview') {
    $('copilotOutput').value = fullText;
    $('copilotStatus').textContent = `已预览完整组装 Prompt（共 ${fullText.length} 字符）`;
    return;
  }

  if (mode === 'copy' || mode === 'copy_system' || mode === 'copy_user') {
    const payloadText = mode === 'copy_system'
      ? built.systemPrompt
      : (mode === 'copy_user' ? built.userPrompt : fullText);
    const tag = mode === 'copy_system'
      ? 'System Prompt（贴入 AI Studio System Instructions 或 Gem）'
      : (mode === 'copy_user' ? 'User Prompt（直接贴入对话输入框）' : '完整 Prompt');
    try {
      await navigator.clipboard.writeText(payloadText);
    } catch {
      $('copilotOutput').value = payloadText;
      $('copilotOutput').select();
      document.execCommand('copy');
    }
    $('copilotOutput').value = payloadText;
    $('copilotStatus').textContent = `已复制 ${tag}（${payloadText.length} 字符）`;
    showToast(`已复制 ${tag}`);
    return;
  }

  // mode === 'run'
  if (!cfg.baseUrl || !model || (cfg.preset !== 'ollama' && !cfg.apiKey)) {
    openApiModal();
    showToast('请先填写 API Key（或点“复制提示词”免 Key 使用）');
    return;
  }

  if (toolId === 'auto_deai_polish' && ((ch?.content || '').replace(/\s+/g, '').length < 40)) {
    showToast('当前章正文为空或字数太少，请改用“⚡ 一键全流程：生成 + 砍废话 + 定向除味”');
    return;
  }

  if (state.llmAbortController) {
    try { state.llmAbortController.abort(); } catch {}
  }
  const controller = new AbortController();
  state.llmAbortController = controller;
  const isPipeline = (toolId === 'auto_deai_pipeline' || toolId === 'auto_deai_polish');
  let timedOut = false;
  const timeoutMs = isPipeline ? 420000 : 180000;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const btn = $('btnRunTool');
  const oneClickBtn = $('btnOneClickDeAi');
  const cancelBtn = $('btnCancelTool');
  const outEl = $('copilotOutput');
  const statusEl = $('copilotStatus');
  btn.disabled = true;
  btn.textContent = isPipeline ? '全流程执行中…' : (cfg.disableStream ? '生成中…' : '流式生成中…');
  if (oneClickBtn) oneClickBtn.disabled = true;
  if (cancelBtn) cancelBtn.classList.remove('hidden');
  outEl.value = '';

  const isProseWrite = ['auto_deai_pipeline', 'auto_deai_polish', 'draft_tomato', 'draft_script', 'polish_cut40', 'fix_ai_hits'].includes(toolId);
  const maxTokens = resolveMaxTokens(cfg.provider, model, isProseWrite);

  try {
    if (toolId === 'auto_deai_pipeline' || toolId === 'auto_deai_polish') {
      const stages = [];
      let safeBestText = '';

      if (toolId === 'auto_deai_pipeline') {
        statusEl.textContent = `⚡ [1/2] 正在按细纲一气呵成生成去 AI 正文（${model}）…`;
        const p1 = buildPrompt('draft_tomato', state.project, ch, state.lastAudit, extra, promptOpts);
        const r1 = await callLlmOnce({
          cfg, model, systemPrompt: p1.systemPrompt, userPrompt: p1.userPrompt,
          maxTokens, controller, isProseWrite: true,
          onDelta: (txt) => {
            outEl.value = txt;
            outEl.scrollTop = outEl.scrollHeight;
            statusEl.textContent = `⚡ [1/2] 生成正文中… ${txt.replace(/\s+/g, '').length} 字 · ${model}`;
          },
          onThinking: () => { statusEl.textContent = `⚡ [1/2] 模型思考构思中… · ${model}`; },
          onStatus: (s) => { statusEl.textContent = `⚡ [1/2] ${s}`; }
        });
        if (!isValidChineseProse(r1.text)) {
          outEl.value = '';
          throw new Error(r1.runawayReason || '模型思考耗尽额度未能输出有效正文，建议切换非思考模型（如 deepseek-chat / claude）重试');
        }
        safeBestText = r1.text;
        outEl.value = safeBestText;
        stages.push(`初稿 ${safeBestText.replace(/\s+/g, '').length}字`);
      } else {
        safeBestText = (ch?.content || '').trim();
        outEl.value = safeBestText;
        stages.push(`原稿 ${safeBestText.replace(/\s+/g, '').length}字`);
      }

      // Smart Audit-Driven Step 2: only rewrite if there are AI hits, bloat, or insufficient length; ALWAYS preserve safeBestText on failure!
      const curAudit = auditChapterText(safeBestText);
      const curHits = countAuditHits(curAudit);
      const curLen = safeBestText.replace(/\s+/g, '').length;
      const curAiScore = curAudit.scores?.aiScore ?? 100;
      const needPolish = (toolId === 'auto_deai_polish') || curHits > 0 || curLen < 2350 || curLen > 3100;

      if (needPolish) {
        const polishTool = (toolId === 'auto_deai_polish' || curLen > 3100) ? 'polish_cut40' : 'fix_ai_hits';
        const reasonDesc = curHits > 0 && curLen < 2350
          ? `检出 ${curHits} 处 AI 味且字数 ${curLen} 字未满 2,400，自动除味并扩充戏份…`
          : (curLen < 2350
            ? `字数 ${curLen} 字未满 2,400，自动在不超纲前提下补实对话与动作细节…`
            : (curHits > 0 ? `审计检出 ${curHits} 处 AI 味命中，自动定点除味…` : '正在执行删水换肉精修（稳守 2,400+ 字）…'));
        statusEl.textContent = `⚡ [2/2] ${reasonDesc}`;
        const p2 = buildPrompt(polishTool, state.project, ch, curAudit, extra, { ...promptOpts, draftText: safeBestText });
        try {
          const r2 = await callLlmOnce({
            cfg, model, systemPrompt: p2.systemPrompt, userPrompt: p2.userPrompt,
            maxTokens, controller, isProseWrite: true,
            onDelta: (txt) => {
              if (txt && !/(?:\+\s*\d+\s*=\s*\d+[,，\s]*){3,}/.test(txt)) {
                outEl.value = txt;
                outEl.scrollTop = outEl.scrollHeight;
                statusEl.textContent = `⚡ [2/2] 精修除味中… ${txt.replace(/\s+/g, '').length} 字 · ${model}`;
              }
            },
            onThinking: () => { statusEl.textContent = `⚡ [2/2] 模型思考改稿中（已锁定保护上一版正文）… · ${model}`; },
            onStatus: (s) => { statusEl.textContent = `⚡ [2/2] ${s}`; }
          });
          const r2Len = (r2.text || '').replace(/\s+/g, '').length;
          if (!r2.runawayReason && isValidChineseProse(r2.text) && r2Len >= Math.min(1850, Math.floor(curLen * 0.8))) {
            safeBestText = r2.text;
            stages.push(`精修终稿 ${r2Len}字`);
          } else {
            stages.push(`第2步思考异常·已保护保留初稿(${curLen}字)`);
            showToast('第 2 步模型思考超时，已自动为你保留第 1 步完整纯净正文！');
          }
        } catch (step2Err) {
          if (step2Err.name === 'AbortError') throw step2Err;
          stages.push(`第2步异常·已保护保留初稿(${curLen}字)`);
          showToast('第 2 步精修异常，已自动保留第 1 步完整正文');
        }
        outEl.value = safeBestText;
      } else {
        outEl.value = safeBestText;
        stages.push(`初稿直接达标(0命中·${curAiScore}分·免二次扣费)`);
      }

      const finalAudit = auditChapterText(safeBestText);
      const finalAi = finalAudit.scores?.aiScore ?? '--';
      const finalFmt = finalAudit.scores?.formatScore ?? '--';
      statusEl.textContent = `✅ 一键去AI完成：${stages.join(' → ')}（去AI ${finalAi}分 / 格式 ${finalFmt}分）`;
      showToast(`✅ 完成（${safeBestText.replace(/\s+/g, '').length}字 · 去AI ${finalAi}分），点“回填正文”即可写入`);
      return;
    }

    // Single tool execution
    statusEl.textContent = cfg.disableStream
      ? `正在以非流式兼容模式调用 ${model}（maxTokens ${maxTokens}）…`
      : `正在流式调用 ${model}（maxTokens ${maxTokens}）…`;

    const result = await callLlmOnce({
      cfg, model,
      systemPrompt: built.systemPrompt,
      userPrompt: built.userPrompt,
      maxTokens,
      controller,
      isProseWrite,
      onDelta: (txt) => {
        outEl.value = txt;
        outEl.scrollTop = outEl.scrollHeight;
        const liveLen = txt.replace(/\s+/g, '').length;
        statusEl.textContent = `生成中… ${liveLen} 有效字 · ${model}`;
      },
      onThinking: () => {
        statusEl.textContent = `模型深度思考中… · ${model}`;
      },
      onStatus: (s) => {
        statusEl.textContent = s;
      }
    });

    outEl.value = result.text;
    const finalLen = result.text.replace(/\s+/g, '').length;
    if (result.runawayReason) {
      statusEl.textContent = `⚠ ${result.runawayReason}（已保留前 ${finalLen} 有效字，建议在 API 设置中点“千问/中转防崩参数”）`;
      showToast('⚠ 检测到复读/超长失控，已自动熔断止损');
    } else if (!finalLen) {
      statusEl.textContent = `⚠ 模型返回为空（${model}），建议在 API 设置中勾选“关闭流式输出”后重试`;
      showToast('模型返回空内容，建议开启非流式兼容模式重试');
    } else if (result.finishReason === 'length') {
      if (isProseWrite && finalLen > 3200) {
        statusEl.textContent = `⚠ 输出超长并撞到上限（${finalLen} 有效字），疑似复读或失控，请先检查再回填！`;
        showToast('⚠ 输出异常超长，请先检查正文是否重复');
      } else {
        statusEl.textContent = `⚠ 输出已截断（${finalLen} 有效字 · finish_reason=length），可点“追加”续写`;
        showToast('⚠ 输出已截断（达到 maxTokens 上限），建议续写');
      }
    } else {
      statusEl.textContent = `生成完成（${finalLen} 有效字 · ${model}）`;
      showToast('AI 生成完成');
    }
  } catch (err) {
    if (err.name === 'AbortError') {
      const curLen = outEl.value.replace(/\s+/g, '').length;
      if (timedOut) {
        statusEl.textContent = `生成超时，已保留当前 ${curLen} 有效字`;
        showToast('AI 请求超时，可切换更快模型或勾选非流式模式重试');
      } else {
        statusEl.textContent = `已取消生成（保留当前 ${curLen} 有效字）`;
        showToast('已取消 AI 生成');
      }
    } else {
      statusEl.textContent = '调用失败';
      if (!outEl.value.trim()) {
        outEl.value = `错误详情：\n${err.message}\n\n排查建议：\n1. 若使用千问（Qwen）或第三方中转站，点右上角「API 设置」→ 点「🔧 一键套用千问/中转防崩参数」并保存；\n2. 勾选「关闭流式输出（非流式兼容模式）」可绕开大部分中转站流式兼容 Bug；\n3. 点「测试连接」核对 Base URL / Key / 模型 ID 是否准确。`;
      }
      showToast('API 调用失败：' + err.message);
    }
  } finally {
    clearTimeout(timeoutId);
    if (state.llmAbortController === controller) {
      state.llmAbortController = null;
    }
    btn.disabled = false;
    btn.textContent = '▶ 调用 API 生成';
    if (oneClickBtn) oneClickBtn.disabled = false;
    if (cancelBtn) cancelBtn.classList.add('hidden');
  }
}

function extractBracketSections(text, keys) {
  if (!text) return {};
  const normalizedMap = {};
  if (Array.isArray(keys)) {
    keys.forEach(k => {
      normalizedMap[String(k).replace(/\s+/g, '')] = k;
    });
  } else if (keys && typeof keys === 'object') {
    Object.keys(keys).forEach(canonical => {
      const aliases = Array.isArray(keys[canonical]) ? keys[canonical] : [keys[canonical]];
      [canonical, ...aliases].forEach(alias => {
        normalizedMap[String(alias).replace(/\s+/g, '')] = canonical;
      });
    });
  }

  const headerRegex = /(?:^|\n)\s*(?:#+\s*)?(?:\*\*\s*)?(?:【|\[)\s*([^】\]\n]{1,40})\s*(?:】|\])(?:\s*\*\*)?\s*[:：]?/g;
  const matches = [];
  let match;
  while ((match = headerRegex.exec(text)) !== null) {
    const rawTitle = match[1].trim();
    const normTitle = rawTitle.replace(/\s+/g, '');
    let matchedCanonical = normalizedMap[normTitle];
    if (!matchedCanonical) {
      for (const normKey of Object.keys(normalizedMap)) {
        if (normTitle.includes(normKey) || normKey.includes(normTitle)) {
          matchedCanonical = normalizedMap[normKey];
          break;
        }
      }
    }
    if (matchedCanonical) {
      matches.push({
        canonical: matchedCanonical,
        matchIndex: match.index,
        contentStart: match.index + match[0].length
      });
    }
  }
  matches.sort((a, b) => a.contentStart - b.contentStart);
  const result = {};
  matches.forEach((m, idx) => {
    const end = idx + 1 < matches.length ? matches[idx + 1].matchIndex : text.length;
    result[m.canonical] = text.slice(m.contentStart, end).replace(/^[:：\s\n]+/, '').trim();
  });
  return result;
}

function parseForeshadowUpdates(text) {
  if (!text) return [];
  const results = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^[-*•]\s*/, '');
    if (!line || line === '无' || line.startsWith('（无') || line.startsWith('(无')) continue;
    const parts = line.split(/[|｜]/).map(s => s.trim());
    if (parts.length >= 2 && parts[0].startsWith('#')) {
      results.push({
        code: parts[0],
        status: parts[1],
        chapter: parts[2] || '',
        note: parts[3] || ''
      });
    }
  }
  return results;
}

function saveApplyUndo(record) {
  state.lastApplyUndo = record;
  const btn = $('btnUndoApply');
  if (btn) btn.classList.remove('hidden');
}

function undoLastApply() {
  const rec = state.lastApplyUndo;
  if (!rec || !state.project || rec.projectId !== state.project.id) {
    showToast('没有可撤销的回填记录');
    return;
  }
  if (rec.type === 'content') {
    const ch = (state.project.chapters || []).find(c => c.id === rec.chapterId);
    if (ch) {
      ch.content = rec.data;
      state.chapterAuditCache.delete(ch.id);
      renderActiveChapter();
      runLiveAudit();
      updateChapterListItem(ch);
      updateWriterStatusBar();
    }
  } else if (rec.type === 'master_outline') {
    state.project.outline = JSON.parse(JSON.stringify(rec.data));
    renderOutlineView();
  } else if (rec.type === 'volume') {
    state.project.outline = state.project.outline || {};
    state.project.outline.currentVolume = rec.data;
    renderOutlineView();
  } else if (rec.type === 'beat') {
    const ch = (state.project.chapters || []).find(c => c.id === rec.chapterId);
    if (ch) {
      ch.beatSheet = JSON.parse(JSON.stringify(rec.data));
      renderActiveChapter();
    }
  } else if (rec.type === 'ledger') {
    state.project.ledger = rec.data.ledger;
    state.project.foreshadowing = JSON.parse(JSON.stringify(rec.data.foreshadowing || []));
    renderLedgerView();
  }
  state.lastApplyUndo = null;
  const btn = $('btnUndoApply');
  if (btn) btn.classList.add('hidden');
  markDirty();
  showToast('已撤销上次 AI 回填');
}

async function applyCopilotOutput(append = false) {
  if (!state.project) return showToast('请先创建或打开作品');
  const text = $('copilotOutput').value.trim();
  if (!text) return showToast('输出框为空');
  const tool = WORKFLOW_TOOLS.find(t => t.id === $('toolSelect').value);
  if (!tool) return;
  if (tool.applyTarget === 'none') {
    return showToast('当前工具仅作参考，不可回填覆盖正文');
  }
  if (text.includes('【SYSTEM PROMPT】') || text.includes('【USER PROMPT】')) {
    return showToast('这是提示词，不是正文，已拦截回填');
  }
  const ch = getActiveChapter();

  if (tool.applyTarget === 'master_outline') {
    const outlineAliases = {
      highConcept: ['高概念', '高概念一句话'],
      goldenFinger: ['金手指与硬限制', '核心能力与硬限制', '金手指'],
      protagonistFlaw: ['主角缺陷与执念', '主角性格缺陷与执念'],
      antiCollapse: ['长篇防崩铁律', '防崩铁律'],
      volumeMap: ['分卷大地图', '五卷大地图'],
      currentVolume: ['第一卷滚动卷纲', '第1卷滚动卷纲', '当前滚动卷纲']
    };
    const outlineLabels = {
      highConcept: '高概念',
      goldenFinger: '金手指与硬限制',
      protagonistFlaw: '主角缺陷与执念',
      antiCollapse: '长篇防崩铁律',
      volumeMap: '分卷大地图',
      currentVolume: '第一卷滚动卷纲'
    };
    const secs = extractBracketSections(text, outlineAliases);
    const matchedKeys = Object.keys(secs).filter(k => secs[k]);
    if (matchedKeys.length === 0) {
      showToast('未识别到标准格式，请手动粘贴');
      return;
    }
    const previewLines = matchedKeys.map(k => `- ${outlineLabels[k]}（${secs[k].length} 字符）`).join('\n');
    if (!confirm(`将覆盖填入以下 ${matchedKeys.length} 项总纲字段（旧总纲会保留供“撤销回填”）：\n\n${previewLines}\n\n确认继续？`)) {
      return;
    }
    state.project.outline = state.project.outline || {};
    saveApplyUndo({
      type: 'master_outline',
      projectId: state.project.id,
      data: JSON.parse(JSON.stringify(state.project.outline))
    });
    for (const k of matchedKeys) {
      state.project.outline[k] = append && state.project.outline[k]
        ? `${state.project.outline[k]}\n\n${secs[k]}`
        : secs[k];
    }
    showToast(`已解析并回填 ${matchedKeys.length} 项总纲字段（可点“撤销回填”）`);
    renderOutlineView();
    switchMainView('outline');
  } else if (tool.applyTarget === 'ledger') {
    saveApplyUndo({
      type: 'ledger',
      projectId: state.project.id,
      data: {
        ledger: state.project.ledger || '',
        foreshadowing: JSON.parse(JSON.stringify(state.project.foreshadowing || []))
      }
    });
    const secs = extractBracketSections(text, {
      ledger: ['状态账本', '当前状态账本'],
      foreshadow: ['伏笔更新', '伏笔状态更新']
    });
    let ledgerUpdated = false;
    if (secs.ledger) {
      state.project.ledger = append && state.project.ledger ? `${state.project.ledger}\n\n${secs.ledger}` : secs.ledger;
      ledgerUpdated = true;
    } else if (!secs.foreshadow && !text.includes('【伏笔更新】')) {
      state.project.ledger = append && state.project.ledger ? `${state.project.ledger}\n\n${text}` : text;
      ledgerUpdated = true;
    }
    let fsUpdatedCount = 0;
    if (secs.foreshadow) {
      const updates = parseForeshadowUpdates(secs.foreshadow);
      state.project.foreshadowing = state.project.foreshadowing || [];
      const validStatuses = ['已埋设', '推进中', '已回收'];
      for (const u of updates) {
        const normStatus = validStatuses.find(s => u.status.includes(s)) || '';
        const existing = state.project.foreshadowing.find(f => (f.code || '').trim() === u.code);
        if (existing) {
          if (normStatus) existing.status = normStatus;
          if (u.chapter) {
            if (normStatus === '已回收') existing.payoff = u.chapter;
            else if (normStatus === '推进中') existing.advance = existing.advance ? `${existing.advance}/${u.chapter}` : u.chapter;
            else if (normStatus === '已埋设' && !existing.plant) existing.plant = u.chapter;
          }
          if (u.note && !existing.content.includes(u.note)) {
            existing.content = existing.content ? `${existing.content}（${u.note}）` : u.note;
          }
        } else {
          state.project.foreshadowing.push({
            id: `fs-${Date.now()}-${fsUpdatedCount}`,
            code: u.code,
            content: u.note || `AI 提取伏笔 ${u.code}`,
            plant: normStatus === '已埋设' ? u.chapter : '',
            advance: normStatus === '推进中' ? u.chapter : '',
            payoff: normStatus === '已回收' ? u.chapter : '',
            status: normStatus || '已埋设'
          });
        }
        fsUpdatedCount++;
      }
    }
    renderLedgerView();
    switchMainView('ledger');
    const summaryParts = [];
    if (ledgerUpdated) summaryParts.push('已更新状态账本');
    if (fsUpdatedCount > 0) summaryParts.push(`同步更新 ${fsUpdatedCount} 条伏笔`);
    showToast(summaryParts.length ? summaryParts.join('，') : '未识别到有效账本或伏笔变更');
  } else if (tool.applyTarget === 'volume') {
    state.project.outline = state.project.outline || {};
    saveApplyUndo({
      type: 'volume',
      projectId: state.project.id,
      data: state.project.outline.currentVolume || ''
    });
    state.project.outline.currentVolume = append && state.project.outline.currentVolume
      ? `${state.project.outline.currentVolume}\n\n${text}`
      : text;
    renderOutlineView();
    switchMainView('outline');
    showToast('已更新滚动卷纲（可点“撤销回填”）');
  } else if (tool.applyTarget === 'beat' && ch) {
    ch.beatSheet = ch.beatSheet || {};
    saveApplyUndo({
      type: 'beat',
      projectId: state.project.id,
      chapterId: ch.id,
      data: JSON.parse(JSON.stringify(ch.beatSheet))
    });
    const beatDefs = [
      { key: 'pov', elId: 'beatPov', label: '严格视角', aliases: ['严格视角', 'POV'] },
      { key: 'goalConflict', elId: 'beatGoalConflict', label: '目标—阻碍—代价', aliases: ['目标—阻碍—代价', '目标-阻碍-代价', '三元冲突'] },
      { key: 'fiveFacts', elId: 'beatFiveFacts', label: '写前5件具体事实', aliases: ['写前 5 件具体事实与感官锚点', '写前5件具体事实与感官锚点', '写前 5 件具体事实与脏物件锚点', '写前5件具体事实'] },
      { key: 'emoQuestions', elId: 'beatEmoQuestions', label: '情绪3问', aliases: ['情绪 3 问', '情绪3问'] },
      { key: 'actionNodes', elId: 'beatActionNodes', label: '动作链节点', aliases: ['动作链状态推进节点', '动作链节点'] },
      { key: 'dialogueTaboo', elId: 'beatDialogueTaboo', label: '对话禁区', aliases: ['对话禁区', '对话禁忌'] },
      { key: 'hook', elId: 'beatHook', label: '章末钩子', aliases: ['章末钩子'] }
    ];
    const aliasMap = {};
    beatDefs.forEach(d => { aliasMap[d.key] = d.aliases; });
    const secs = extractBracketSections(text, aliasMap);
    let filled = 0;
    const missing = [];
    for (const d of beatDefs) {
      const fieldWrap = $(d.elId)?.closest('.field');
      if (secs[d.key]) {
        ch.beatSheet[d.key] = append && ch.beatSheet[d.key] ? `${ch.beatSheet[d.key]}\n${secs[d.key]}` : secs[d.key];
        filled++;
        if (fieldWrap) fieldWrap.classList.remove('field-missing');
      } else {
        missing.push(d.label);
        if (fieldWrap) fieldWrap.classList.add('field-missing');
      }
    }
    if (filled === 0) {
      showToast('未识别到标准 7 格细纲小标题，已保留原细纲（缺失全部 7 项）');
      return;
    }
    renderActiveChapter({ keepBeatHighlights: true });
    $('beatDrawer').classList.remove('collapsed');
    $('btnToggleBeat').textContent = '收起细纲';
    switchMainView('write');
    if (missing.length) {
      showToast(`已填 ${filled}/7，缺失（已高亮保留旧值）：${missing.join('、')}`);
    } else {
      showToast('已完整拆填细纲 7/7 项');
    }
  } else if (ch) {
    const oldWords = (ch.content || '').replace(/\s+/g, '').length;
    const incomingWords = text.replace(/\s+/g, '').length;
    const newWords = append ? oldWords + incomingWords : incomingWords;
    if (text.includes('=== 待修正正文 ===') || text.includes('请严格使用以下') || incomingWords > 6000) {
      const reasons = [];
      if (text.includes('=== 待修正正文 ===')) reasons.push('包含“=== 待修正正文 ===”提示词标记');
      if (text.includes('请严格使用以下')) reasons.push('包含“请严格使用以下”指令标记');
      if (incomingWords > 6000) reasons.push(`输出偏长（${incomingWords.toLocaleString()} 有效字）`);
      const ok = confirm(
        `检测到异常回填风险：${reasons.join('；')}\n\n` +
        `当前正文：${oldWords.toLocaleString()} 字\n` +
        `回填后：${newWords.toLocaleString()} 字（${append ? '追加' : '覆盖'}）\n\n` +
        `确定仍要写入本章正文吗？`
      );
      if (!ok) return;
    }
    // Always await snapshot before overwriting/appending non-empty body
    if ((ch.content || '').trim().length > 0) {
      const snap = await createSnapshot('AI 覆盖前自动备份', ch);
      if (!snap.ok) {
        showToast('覆盖前自动备份失败，已中止回填：' + snap.error);
        return;
      }
    }
    saveApplyUndo({
      type: 'content',
      projectId: state.project.id,
      chapterId: ch.id,
      data: ch.content || ''
    });
    ch.content = append ? `${ch.content}\n\n${text}` : text;
    const finalWords = ch.content.replace(/\s+/g, '').length;
    recordDailyWords(state.project.id, finalWords - oldWords);
    state.lastKnownChWords = finalWords;
    state.chapterAuditCache.delete(ch.id);
    renderActiveChapter();
    runLiveAudit();
    updateChapterListItem(ch);
    updateWriterStatusBar();
    switchRightTab('audit');
    showToast(append ? '已追加到正文并自动备份旧版' : '已回填到正文（旧版已存历史快照）');
  }
  markDirty();
}

async function openHistoryModal() {
  const ch = getActiveChapter();
  if (!state.project || !ch) return showToast('请先选择章节');
  $('historyModalTitle').textContent = `历史版本快照 · 第${ch.number}章《${ch.title || '未命名'}》`;
  $('historyList').innerHTML = '<div class="tiny-hint" style="padding:10px">加载中…</div>';
  $('historyPreviewText').value = '';
  $('historyDiffBar').textContent = '选择左侧版本查看字数差异与全文';
  $('btnRestoreSnapshot').disabled = true;
  state.selectedSnapshotId = null;
  $('historyModal').classList.remove('hidden');

  try {
    const res = await fetch(`/api/projects/${encodeURIComponent(state.project.id)}/snapshots/${encodeURIComponent(ch.id)}`);
    const data = await res.json();
    const snaps = Array.isArray(data.snapshots) ? data.snapshots : (data.snapshots ? [data.snapshots] : []);
    state.snapshotsCache = snaps;
    const listEl = $('historyList');
    if (!snaps.length) {
      listEl.innerHTML = '<div class="tiny-hint" style="padding:10px">暂无历史快照。点击“存快照”、按 Ctrl+S 保存，或 AI 覆盖正文前都会自动生成快照。</div>';
      return;
    }
    listEl.innerHTML = '';
    snaps.forEach((snap, idx) => {
      const diff = simpleLineDiffSummary(snap.content || '', ch.content || '');
      const item = document.createElement('div');
      item.className = 'snap-item';
      item.innerHTML = `
        <div class="snap-reason">${escapeHtml(snap.reason || '快照')}</div>
        <div class="snap-meta"><span>${formatRelativeTime(snap.createdAt)}</span><span>${snap.wordCount || 0} 字</span></div>
        <div class="tiny-hint" style="margin:0">${idx === 0 ? '最新快照 · ' : ''}相对当前 ${diff.wordDelta} 字</div>
      `;
      item.onclick = () => {
        listEl.querySelectorAll('.snap-item').forEach(el => el.classList.remove('active'));
        item.classList.add('active');
        state.selectedSnapshotId = snap.id;
        $('historyPreviewText').value = snap.content || '';
        $('historyDiffBar').textContent = `【${snap.reason}】${formatRelativeTime(snap.createdAt)} ｜ 若恢复：${simpleLineDiffSummary(ch.content || '', snap.content || '').summary}`;
        $('btnRestoreSnapshot').disabled = false;
      };
      listEl.appendChild(item);
    });
  } catch (err) {
    $('historyList').innerHTML = `<div class="tiny-hint" style="padding:10px">加载失败：${escapeHtml(err.message)}</div>`;
  }
}

async function importBackupJsonFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed.title || !Array.isArray(parsed.chapters)) {
      throw new Error('JSON 缺少 title 或 chapters 字段');
    }
    const newId = parsed.id ? String(parsed.id).replace(/[^a-zA-Z0-9_-]/g, '') : `book-${Date.now()}`;
    const existing = state.projectsMeta.find(p => p.id === newId);
    if (existing) {
      if (!confirm(`已存在同 ID 作品《${existing.title}》（${newId}）。\n导入将直接覆盖原有数据，确定继续吗？`)) return;
    }
    await flushPendingSave();
    parsed.id = newId;
    parsed.updatedAt = new Date().toISOString();
    const res = await fetch(`/api/projects/${encodeURIComponent(newId)}?force=1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await fetchProjectsList();
    await loadProject(newId);
    $('exportModal').classList.add('hidden');
    showToast(`已导入恢复《${parsed.title}》`);
  } catch (err) {
    setSyncStatus('error', '导入失败');
    showToast('导入失败：' + err.message);
  }
}

function openImportOutlineModal(defaultMode = 'smart') {
  const modal = $('importOutlineModal');
  if (!modal) return;
  $('importOutlineMode').value = defaultMode;
  $('importOutlineTarget').value = state.project ? 'current' : 'new_book';
  $('importOutlineTarget').disabled = (defaultMode === 'beat_single');
  if (defaultMode === 'beat_single') $('importOutlineTarget').value = 'current';
  $('importOutlineTextarea').value = '';
  $('importOutlineFileName').textContent = '支持 UTF-8 与 Windows GBK/GB18030 编码，也可直接把内容粘贴到下方文本框';
  state.lastParsedOutlineImport = null;
  updateImportOutlinePreview();
  modal.classList.remove('hidden');
}

function updateImportOutlinePreview() {
  const text = $('importOutlineTextarea')?.value || '';
  const mode = $('importOutlineMode')?.value || 'smart';
  const targetEl = $('importOutlineTarget');
  if (targetEl) {
    if (mode === 'beat_single') {
      targetEl.value = 'current';
      targetEl.disabled = true;
    } else {
      targetEl.disabled = false;
    }
  }
  const previewBox = $('importOutlinePreview');
  const confirmBtn = $('btnConfirmImportOutline');
  if (!text.trim()) {
    state.lastParsedOutlineImport = null;
    if (previewBox) {
      previewBox.innerHTML = '<div class="tiny-hint">选择文件或粘贴文本后，这里会实时显示解析预览（已识别总纲项、逐章细纲数与前几章标题），确认无误再导入。</div>';
    }
    if (confirmBtn) confirmBtn.disabled = true;
    return;
  }

  const parsed = parseOutlineDocument(text, mode);
  state.lastParsedOutlineImport = parsed;

  const metaLabels = { title: '书名', author: '作者', genre: '题材', targetWords: '目标体量', description: '简介' };
  const outLabels = {
    highConcept: '高概念',
    goldenFinger: '金手指与硬限制',
    protagonistFlaw: '主角缺陷与执念',
    antiCollapse: '长篇防崩铁律',
    volumeMap: '分卷大地图',
    currentVolume: '当前滚动卷纲'
  };
  const beatLabels = {
    pov: '严格视角', goalConflict: '目标—阻碍—代价', fiveFacts: '关键破局筹码',
    emoQuestions: '情绪3问', actionNodes: '动作链节点', dialogueTaboo: '对话禁区', hook: '章末钩子'
  };

  const foundMeta = Object.keys(parsed.meta).filter(k => parsed.meta[k]);
  const foundOutline = Object.keys(parsed.outline).filter(k => parsed.outline[k]);
  const foundBeat = Object.keys(parsed.singleBeat).filter(k => parsed.singleBeat[k]);
  const chCount = parsed.chapters.length;
  const codexCount = parsed.codex.length;
  const totalAnything = foundMeta.length + foundOutline.length + foundBeat.length + chCount + codexCount;

  const lines = [];
  if (foundMeta.length || foundOutline.length) {
    const names = [...foundMeta.map(k => metaLabels[k]), ...foundOutline.map(k => outLabels[k])];
    lines.push(`<div><strong>✓ 总纲与元数据（${names.length} 项）</strong>：${escapeHtml(names.join('、'))}${parsed.meta.title ? `（书名：《${escapeHtml(parsed.meta.title)}》）` : ''}</div>`);
  }
  if (foundBeat.length) {
    const bNames = foundBeat.map(k => beatLabels[k] || k);
    lines.push(`<div><strong>✓ 当前章细纲（${bNames.length} 格）</strong>：${escapeHtml(bNames.join('、'))}</div>`);
  }
  if (chCount > 0) {
    const existingNums = new Set(getActiveChapters().map(c => Number(c.number)));
    const isNewBook = ($('importOutlineTarget')?.value === 'new_book') || !state.project;
    const matchCount = isNewBook ? 0 : parsed.chapters.filter(c => existingNums.has(c.number)).length;
    const createCount = chCount - matchCount;
    const sample = parsed.chapters.slice(0, 4).map(c => `第${c.number}章《${escapeHtml(c.title)}》`).join('、');
    lines.push(`<div><strong>✓ 逐章细纲（共 ${chCount} 章）</strong>：${isNewBook ? `新建 ${chCount} 章` : `匹配已有 ${matchCount} 章，新建 ${createCount} 章`}（例：${sample}${chCount > 4 ? '…' : ''}）</div>`);
  }
  if (codexCount > 0) {
    const sampleCx = parsed.codex.slice(0, 6).map(c => escapeHtml(c.name)).join('、');
    lines.push(`<div><strong>✓ 设定库角色/反派卡（${codexCount} 条）</strong>：${sampleCx}${codexCount > 6 ? '…' : ''}</div>`);
  }
  for (const w of parsed.warnings) {
    lines.push(`<div class="import-warn">⚠ ${escapeHtml(w)}</div>`);
  }
  if (!lines.length) {
    lines.push('<div class="import-warn">⚠ 未识别到可导入的总纲或逐章细纲内容，请切换上方“导入模式”或检查文件格式。</div>');
  }

  if (previewBox) previewBox.innerHTML = lines.join('');
  if (confirmBtn) confirmBtn.disabled = (totalAnything === 0);
}

async function handleOutlineFileSelected(file) {
  if (!file) return;
  try {
    const buf = await file.arrayBuffer();
    const decoded = decodeTextBuffer(buf);
    $('importOutlineFileName').textContent = `已读取：${file.name}（${(decoded.length / 1000).toFixed(1)}k 字符）`;
    $('importOutlineTextarea').value = decoded;
    updateImportOutlinePreview();
  } catch (err) {
    showToast('读取文件失败：' + err.message);
  }
}

async function executeImportOutline() {
  const parsed = state.lastParsedOutlineImport;
  if (!parsed) return showToast('请先选择文件或粘贴内容');

  const mode = $('importOutlineMode').value;
  const targetMode = $('importOutlineTarget').value;
  const overwriteOutline = $('chkImportOverwriteOutline')?.checked ?? true;
  const overwriteBeats = $('chkImportOverwriteBeats')?.checked ?? true;
  const importCodex = $('chkImportCodex')?.checked ?? true;

  if (targetMode === 'current' && !state.project) {
    return showToast('当前没有打开的作品，请改选“自动新建一本独立作品并导入”');
  }

  let proj = state.project;
  let createdNewBook = false;

  if (targetMode === 'new_book') {
    await flushPendingSave();
    const newTitle = parsed.meta.title || '导入的新作品';
    const newId = 'book-' + Date.now();
    proj = {
      id: newId,
      title: newTitle,
      author: parsed.meta.author || '',
      description: parsed.meta.description || '',
      genre: parsed.meta.genre || '都市高武',
      targetWords: parsed.meta.targetWords || '200万字',
      updatedAt: new Date().toISOString(),
      outline: {
        highConcept: '',
        goldenFinger: '',
        protagonistFlaw: '',
        antiCollapse: '',
        volumeMap: '',
        currentVolume: ''
      },
      codex: [],
      ledger: '【当前时间】第 1 章起始\n【地点】\n【主角状态与资产】',
      foreshadowing: [],
      chapters: []
    };
    createdNewBook = true;
  }

  const summaryParts = [];

  // 1. Apply single-chapter 7-grid beat
  if (mode === 'beat_single') {
    const ch = getActiveChapter();
    if (!ch) return showToast('当前没有选中的章节');
    ch.beatSheet = ch.beatSheet || {};
    saveApplyUndo({
      type: 'beat',
      projectId: proj.id,
      chapterId: ch.id,
      data: JSON.parse(JSON.stringify(ch.beatSheet))
    });
    let filled = 0;
    for (const [k, v] of Object.entries(parsed.singleBeat)) {
      if (!v) continue;
      if (overwriteBeats || !ch.beatSheet[k]) {
        ch.beatSheet[k] = v;
        filled++;
      }
    }
    renderActiveChapter();
    renderInjectedCodex();
    renderCopilotContext();
    markDirty('chapter');
    $('importOutlineModal').classList.add('hidden');
    showToast(`已导入当前章细纲（更新 ${filled} 格）`);
    return;
  }

  // 2. Apply metadata & master outline
  proj.outline = proj.outline || {};
  let outApplied = 0;
  for (const k of ['title', 'author', 'genre', 'targetWords', 'description']) {
    if (parsed.meta[k] && (createdNewBook || overwriteOutline || !proj[k])) {
      proj[k] = parsed.meta[k];
      outApplied++;
    }
  }
  for (const k of ['highConcept', 'goldenFinger', 'protagonistFlaw', 'antiCollapse', 'volumeMap', 'currentVolume']) {
    if (parsed.outline[k] && (createdNewBook || overwriteOutline || !proj.outline[k])) {
      proj.outline[k] = parsed.outline[k];
      outApplied++;
    }
  }
  if (outApplied > 0) summaryParts.push(`总纲 ${outApplied} 项`);

  // 3. Apply batch chapter outlines (NEVER touches existing ch.content!)
  if (parsed.chapters.length > 0) {
    proj.chapters = proj.chapters || [];
    const activeByNum = new Map();
    proj.chapters.filter(c => !c.isDeleted).forEach(c => activeByNum.set(Number(c.number), c));
    let updatedCh = 0;
    let createdCh = 0;
    const baseTs = Date.now();

    for (let idx = 0; idx < parsed.chapters.length; idx++) {
      const imp = parsed.chapters[idx];
      const existing = activeByNum.get(imp.number);
      if (existing) {
        existing.beatSheet = existing.beatSheet || {};
        if (overwriteBeats || !existing.title || existing.title === '开篇' || existing.title === '待定标题') {
          if (imp.title) existing.title = imp.title;
        }
        for (const [bk, bv] of Object.entries(imp.beatSheet)) {
          if (bv && (overwriteBeats || !existing.beatSheet[bk])) {
            existing.beatSheet[bk] = bv;
          }
        }
        updatedCh++;
      } else {
        const newCh = {
          id: `ch-${baseTs}-${imp.number}-${idx}`,
          number: imp.number,
          title: imp.title || `第${imp.number}章`,
          status: 'draft',
          beatSheet: { ...imp.beatSheet },
          content: ''
        };
        proj.chapters.push(newCh);
        activeByNum.set(imp.number, newCh);
        createdCh++;
      }
    }
    // Sort active chapters by chapter number cleanly
    const deleted = proj.chapters.filter(c => c.isDeleted);
    const activeSorted = proj.chapters.filter(c => !c.isDeleted).sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
    proj.chapters = [...activeSorted, ...deleted];
    summaryParts.push(`细纲 ${updatedCh + createdCh} 章（新增 ${createdCh} / 更新 ${updatedCh}）`);
  } else if (createdNewBook && (!proj.chapters || !proj.chapters.length)) {
    proj.chapters = [{
      id: 'ch-1',
      number: 1,
      title: '开篇',
      status: 'draft',
      beatSheet: { pov: '第三人称有限视角', goalConflict: '', fiveFacts: '', emoQuestions: '', actionNodes: '', dialogueTaboo: '', hook: '' },
      content: ''
    }];
  }

  // 4. Apply Codex entries (merge by name)
  if (importCodex && parsed.codex.length > 0) {
    proj.codex = proj.codex || [];
    const existingNames = new Set(proj.codex.map(c => (c.name || '').trim()));
    let addedCx = 0;
    const baseTs = Date.now();
    parsed.codex.forEach((cx, idx) => {
      if (!existingNames.has(cx.name)) {
        proj.codex.push({ id: `cx-${baseTs}-${idx}`, ...cx });
        existingNames.add(cx.name);
        addedCx++;
      }
    });
    if (addedCx > 0) summaryParts.push(`角色卡 ${addedCx} 条`);
  }

  try {
    if (createdNewBook) {
      const res = await fetch(`/api/projects/${encodeURIComponent(proj.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(proj)
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `HTTP ${res.status}`);
      }
      await fetchProjectsList();
      await loadProject(proj.id);
    } else {
      const ok = await persistProject(true);
      if (!ok) throw new Error('写入服务端失败');
      renderOutlineView();
      renderChapterList();
      renderActiveChapter();
      renderCodexView();
      renderInjectedCodex();
      renderCopilotContext();
      await fetchProjectsList();
    }
    $('importOutlineModal').classList.add('hidden');
    if (mode === 'outline_only') switchMainView('outline');
    else if (parsed.chapters.length > 0) switchMainView('write');
    showToast(`导入成功：${summaryParts.join('｜') || '已完成'}`);
  } catch (err) {
    showToast('导入保存失败：' + err.message);
  }
}

async function exportMarkdown() {
  if (!state.project) return;
  const p = state.project;
  const o = p.outline || {};
  const bibleMd = [
    `# 《${p.title}》设定集与大纲`,
    '',
    `- 题材：${p.genre}`,
    `- 目标体量：${p.targetWords}`,
    `- 高概念：${o.highConcept || ''}`,
    '',
    '## 金手指与硬限制', o.goldenFinger || '',
    '',
    '## 主角缺陷与执念', o.protagonistFlaw || '',
    '',
    '## 防崩铁律', o.antiCollapse || '',
    '',
    '## 分卷大地图', o.volumeMap || '',
    '',
    '## 当前滚动卷纲', o.currentVolume || '',
    '',
    '## 状态账本', p.ledger || ''
  ].join('\n');

  try {
    const res = await fetch('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: p.id,
        bibleMarkdown: bibleMd,
        chapters: (p.chapters || []).filter(c => !c.isDeleted)
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.ok) {
      showToast(`已导出 ${data.exportedChapters} 章到 ${data.path}`);
    } else {
      showToast('导出失败：' + data.error);
    }
  } catch (err) {
    showToast('导出失败：' + err.message);
  }
}

function populateModelSelects(presetKey, planVal = null, writeVal = null) {
  const preset = API_PRESETS[presetKey] || API_PRESETS.deepseek;
  const builtin = Array.isArray(preset.models) ? preset.models : [];
  const custom = loadCustomModels();
  const baseUrl = $('apiBaseUrl')?.value || state.apiConfig.baseUrl || '';
  const fetched = loadFetchedModels(baseUrl);

  const buildOptions = () => {
    const parts = [];
    if (fetched.length) {
      parts.push(`<optgroup label="接口拉取的可用模型（${fetched.length} 个）">` +
        fetched.map(m => `<option value="${escapeAttr(m.id)}">${escapeHtml(m.label && m.label !== m.id ? `${m.label} [${m.id}]` : m.id)}</option>`).join('') +
        '</optgroup>');
    }
    if (custom.length) {
      parts.push('<optgroup label="我的自定义模型">' +
        custom.map(m => `<option value="${escapeAttr(m.id)}">${escapeHtml(m.label ? `${m.label} [${m.id}]` : m.id)}</option>`).join('') +
        '</optgroup>');
    }
    if (builtin.length) {
      parts.push(`<optgroup label="内置推荐（${escapeAttr(preset.name)}）">` +
        builtin.map(m => `<option value="${escapeAttr(m.id)}">${escapeHtml(m.label || m.id)} [${escapeHtml(m.id)}]</option>`).join('') +
        '</optgroup>');
    }
    parts.push('<option value="__custom__">✎ 手动输入下方自定义模型 ID…</option>');
    return parts.join('');
  };

  const allIds = new Set([
    ...fetched.map(m => m.id),
    ...custom.map(m => m.id),
    ...builtin.map(m => m.id)
  ]);
  const curPlan = planVal !== null ? planVal : ($('apiPlanModel')?.value.trim() || '');
  const curWrite = writeVal !== null ? writeVal : ($('apiWriteModel')?.value.trim() || '');

  const planSel = $('apiPlanModelSelect');
  const writeSel = $('apiWriteModelSelect');
  if (planSel) {
    planSel.innerHTML = buildOptions();
    planSel.value = allIds.has(curPlan) ? curPlan : '__custom__';
  }
  if (writeSel) {
    writeSel.innerHTML = buildOptions();
    writeSel.value = allIds.has(curWrite) ? curWrite : '__custom__';
  }
  renderCustomModelChips();
}

async function fetchRemoteModels() {
  const btn = $('btnFetchModels');
  const resultEl = $('apiTestResult');
  const provider = $('apiProvider')?.value || 'openai';
  const baseUrl = ($('apiBaseUrl')?.value || '').trim();
  const apiKey = ($('apiKey')?.value || '').trim();
  if (!baseUrl) {
    if (resultEl) {
      resultEl.className = 'api-test-result bad';
      resultEl.textContent = '❌ 请先填写 Base URL 再获取可用模型';
    }
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '拉取中…'; }
  if (resultEl) {
    resultEl.className = 'api-test-result';
    resultEl.textContent = `正在从 ${baseUrl} 获取可用模型列表…`;
  }
  try {
    const res = await fetch('/api/llm/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, baseUrl, apiKey })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    const models = Array.isArray(data.models) ? data.models : [];
    if (!models.length) {
      throw new Error('接口连接成功，但返回模型列表为空，请手动添加模型 ID');
    }
    saveFetchedModels(baseUrl, models);
    // If current model inputs are empty, auto-fill first fetched model
    const curPlan = ($('apiPlanModel')?.value || '').trim();
    const curWrite = ($('apiWriteModel')?.value || '').trim();
    const nextPlan = curPlan || models[0].id;
    const nextWrite = curWrite || models[0].id;
    if (!curPlan && $('apiPlanModel')) $('apiPlanModel').value = nextPlan;
    if (!curWrite && $('apiWriteModel')) $('apiWriteModel').value = nextWrite;
    populateModelSelects($('apiPresetSelect').value, nextPlan, nextWrite);
    if (resultEl) {
      resultEl.className = 'api-test-result ok';
      resultEl.textContent = `✅ 已拉取 ${models.length} 个可用模型（耗时 ${data.latencyMs}ms），请直接在上方下拉框选择！`;
    }
    showToast(`成功获取 ${models.length} 个可用模型`);
  } catch (err) {
    if (resultEl) {
      resultEl.className = 'api-test-result bad';
      resultEl.textContent = `❌ 获取模型失败：${err.message}`;
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🔄 获取可用模型'; }
  }
}

function renderCustomModelChips() {
  const wrap = $('customModelsChips');
  if (!wrap) return;
  const list = loadCustomModels();
  if (!list.length) {
    wrap.innerHTML = '<span class="tiny-hint">暂无自定义模型，可在上方输入模型 ID 添加到下拉选项。</span>';
    return;
  }
  wrap.innerHTML = '';
  list.forEach((m, idx) => {
    const chip = document.createElement('span');
    chip.className = 'custom-model-chip';
    chip.innerHTML = `<span>${escapeHtml(m.label ? `${m.label} (${m.id})` : m.id)}</span>`;
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'chip-del-btn';
    delBtn.title = '移除此自定义模型';
    delBtn.textContent = '×';
    delBtn.onclick = () => {
      const next = loadCustomModels().filter((_, i) => i !== idx);
      saveCustomModels(next);
      populateModelSelects($('apiPresetSelect').value);
      showToast(`已移除自定义模型：${m.id}`);
    };
    chip.appendChild(delBtn);
    wrap.appendChild(chip);
  });
}

function openApiModal() {
  const presetSel = $('apiPresetSelect');
  presetSel.innerHTML = Object.entries(API_PRESETS).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
  const presetKey = state.apiConfig.preset || 'deepseek';
  presetSel.value = presetKey;
  $('apiProvider').value = state.apiConfig.provider || 'openai';
  $('apiBaseUrl').value = state.apiConfig.baseUrl || '';
  $('apiKey').value = state.apiConfig.apiKey || '';
  $('apiKey').type = 'password';
  if ($('btnToggleApiKey')) $('btnToggleApiKey').textContent = '显示';
  const planVal = state.apiConfig.planModel || '';
  const writeVal = state.apiConfig.writeModel || '';
  $('apiPlanModel').value = planVal;
  $('apiWriteModel').value = writeVal;
  populateModelSelects(presetKey, planVal, writeVal);
  $('apiTemp').value = state.apiConfig.temperature ?? 0.6;
  if ($('apiPromptMode')) $('apiPromptMode').value = state.apiConfig.promptMode || 'auto';
  if ($('apiPresencePenalty')) $('apiPresencePenalty').value = state.apiConfig.presencePenalty ?? 0;
  if ($('apiDisableStream')) $('apiDisableStream').checked = Boolean(state.apiConfig.disableStream);
  if ($('apiCloudSync')) $('apiCloudSync').checked = state.apiConfig.cloudSync !== false;
  if ($('apiCloudSyncWrap')) $('apiCloudSyncWrap').classList.toggle('hidden', !state.authEnabled);
  const testRes = $('apiTestResult');
  if (testRes) {
    testRes.textContent = '';
    testRes.className = 'api-test-result hidden';
  }
  $('apiModal').classList.remove('hidden');
}

async function testApiConnection() {
  const resultEl = $('apiTestResult');
  const testBtn = $('btnTestApi');
  const provider = $('apiProvider').value;
  const baseUrl = $('apiBaseUrl').value.trim();
  const apiKey = $('apiKey').value.trim();
  const model = $('apiWriteModel').value.trim() || $('apiPlanModel').value.trim();
  if (!baseUrl || !model) {
    if (resultEl) {
      resultEl.className = 'api-test-result bad';
      resultEl.textContent = '❌ 请先填写 Base URL 与模型名称';
    }
    return;
  }
  if (testBtn) { testBtn.disabled = true; testBtn.textContent = '测试中…'; }
  if (resultEl) {
    resultEl.className = 'api-test-result';
    resultEl.textContent = `正在经由服务端转发测试 ${model}…`;
  }
  try {
    const res = await fetch('/api/llm/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, baseUrl, apiKey, model })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    if (resultEl) {
      resultEl.className = 'api-test-result ok';
      resultEl.textContent = `✅ 连接成功：${data.model} ｜ 耗时 ${data.latencyMs}ms ｜ 回复：${data.sample || 'OK'}`;
    }
  } catch (err) {
    if (resultEl) {
      resultEl.className = 'api-test-result bad';
      resultEl.textContent = `❌ 连接失败：${err.message}`;
    }
  } finally {
    if (testBtn) { testBtn.disabled = false; testBtn.textContent = '🔌 测试连接'; }
  }
}

function escapeHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

function bindEvents() {
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.onclick = () => switchMainView(btn.dataset.view);
  });
  document.querySelectorAll('.right-tab').forEach(btn => {
    btn.onclick = () => switchRightTab(btn.dataset.rtab);
  });
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.onclick = () => {
      state.editorMode = btn.dataset.mode;
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b === btn));
      syncEditorModeView();
    };
  });
  document.querySelectorAll('.filter-pill').forEach(btn => {
    btn.onclick = () => {
      state.codexFilter = btn.dataset.type;
      document.querySelectorAll('.filter-pill').forEach(b => b.classList.toggle('active', b === btn));
      renderCodexView();
    };
  });
  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.onclick = () => $(btn.dataset.closeModal).classList.add('hidden');
  });

  $('btnToggleBeat').onclick = () => {
    const d = $('beatDrawer');
    d.classList.toggle('collapsed');
    $('btnToggleBeat').textContent = d.classList.contains('collapsed') ? '展开细纲' : '收起细纲';
  };

  $('btnToggleFocus').onclick = () => {
    const isFocus = document.body.classList.toggle('focus-mode');
    $('btnToggleFocus').textContent = isFocus ? '退出专注' : '专注';
  };

  $('chapterTitleInput').oninput = (e) => {
    const ch = getActiveChapter();
    if (!ch) return;
    ch.title = e.target.value;
    markDirty('chapter');
    updateChapterListItem(ch);
    renderInjectedCodex();
  };

  $('chapterEditor').oninput = (e) => {
    const ch = getActiveChapter();
    if (!ch) return;
    const val = e.target.value;
    const newWords = val.replace(/\s+/g, '').length;
    const delta = newWords - state.lastKnownChWords;
    if (delta !== 0) {
      recordDailyWords(state.project.id, delta);
      state.lastKnownChWords = newWords;
    }
    ch.content = val;
    saveLocalDraft(state.project.id, ch.id, ch.title, val);
    markDirty('chapter');
    updateWriterStatusBar();
    clearTimeout(state.auditTimer);
    state.auditTimer = setTimeout(() => {
      runLiveAudit();
      updateChapterListItem(ch);
    }, 300);
  };

  $('chapterStatusSelect').onchange = (e) => {
    const ch = getActiveChapter();
    if (!ch) return;
    ch.status = e.target.value;
    markDirty('chapter');
    updateChapterListItem(ch);
    showToast(`已设为：${getStatusMeta(ch.status).label}`);
  };

  $('btnSaveSnapshot').onclick = async () => {
    const ok = await persistProject(true);
    if (!ok) {
      showToast('正文保存失败，未创建快照');
      return;
    }
    const snap = await createSnapshot('手动快照');
    if (!snap.ok) {
      showToast('快照写入失败：' + snap.error);
    } else if (snap.saved) {
      showToast('已存为独立历史快照');
    } else {
      showToast('当前内容与最新快照完全一致');
    }
  };
  $('btnOpenHistory').onclick = openHistoryModal;
  $('btnRestoreSnapshot').onclick = async () => {
    const snap = state.snapshotsCache.find(s => s.id === state.selectedSnapshotId);
    const ch = getActiveChapter();
    if (!snap || !ch) return;
    const bak = await createSnapshot('回滚前自动备份', ch);
    if (!bak.ok) {
      showToast('回滚前自动备份失败，已中止回滚：' + bak.error);
      return;
    }
    ch.content = snap.content || '';
    if (snap.title) ch.title = snap.title;
    state.chapterAuditCache.delete(ch.id);
    renderActiveChapter();
    runLiveAudit();
    updateChapterListItem(ch);
    await persistProject(true);
    $('historyModal').classList.add('hidden');
    showToast(`已恢复到快照版本（${formatRelativeTime(snap.createdAt)}）`);
  };

  $('btnToggleTrash').onclick = () => $('trashList').classList.toggle('hidden');
  $('btnRestoreDraft').onclick = () => {
    const ch = getActiveChapter();
    if (!ch || !state.pendingDraft) return;
    ch.content = state.pendingDraft.content || '';
    if (state.pendingDraft.title) ch.title = state.pendingDraft.title;
    state.pendingDraft = null;
    $('draftRecoveryBanner').classList.add('hidden');
    renderActiveChapter();
    runLiveAudit();
    markDirty();
    showToast('已恢复本地草稿');
  };
  $('btnDiscardDraft').onclick = () => {
    const ch = getActiveChapter();
    if (ch) clearLocalDraft(state.project.id, ch.id);
    state.pendingDraft = null;
    $('draftRecoveryBanner').classList.add('hidden');
  };

  // Global Ctrl+S save, Escape & backdrop close for modals/drawer, and beforeunload safety warning
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (state.project) persistProject(false, '手动保存');
    } else if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop').forEach(modal => modal.classList.add('hidden'));
      toggleRightDrawer(false);
    }
  });
  document.querySelectorAll('.modal-backdrop').forEach(modal => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  });
  if ($('btnToggleRightDrawer')) {
    $('btnToggleRightDrawer').onclick = () => toggleRightDrawer();
  }
  if ($('rightDrawerBackdrop')) {
    $('rightDrawerBackdrop').onclick = () => toggleRightDrawer(false);
  }
  if ($('btnWelcomeNewProject')) {
    $('btnWelcomeNewProject').onclick = () => $('newProjectModal').classList.remove('hidden');
  }
  if ($('btnWelcomeImport')) {
    $('btnWelcomeImport').onclick = () => $('importJsonInput').click();
  }
  window.addEventListener('beforeunload', (e) => {
    if (state.dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  const beatMap = [
    ['beatPov', 'pov'],
    ['beatGoalConflict', 'goalConflict'],
    ['beatFiveFacts', 'fiveFacts'],
    ['beatEmoQuestions', 'emoQuestions'],
    ['beatActionNodes', 'actionNodes'],
    ['beatDialogueTaboo', 'dialogueTaboo'],
    ['beatHook', 'hook']
  ];
  for (const [elId, key] of beatMap) {
    $(elId).oninput = (e) => {
      const ch = getActiveChapter();
      if (!ch) return;
      ch.beatSheet = ch.beatSheet || {};
      ch.beatSheet[key] = e.target.value;
      const fieldWrap = $(elId).closest('.field');
      if (fieldWrap) fieldWrap.classList.remove('field-missing');
      markDirty('chapter');
      renderInjectedCodex();
      renderCopilotContext();
    };
  }

  // Outline bindings
  const outBindings = [
    ['outTitle', (v) => { state.project.title = v; }],
    ['outAuthor', (v) => { state.project.author = v; }],
    ['outGenre', (v) => { state.project.genre = v; }],
    ['outTargetWords', (v) => { state.project.targetWords = v; }],
    ['outDescription', (v) => { state.project.description = v; }],
    ['outHighConcept', (v) => { state.project.outline.highConcept = v; }],
    ['outGoldenFinger', (v) => { state.project.outline.goldenFinger = v; }],
    ['outFlaw', (v) => { state.project.outline.protagonistFlaw = v; }],
    ['outAntiCollapse', (v) => { state.project.outline.antiCollapse = v; }],
    ['outVolumeMap', (v) => { state.project.outline.volumeMap = v; }],
    ['outCurrentVolume', (v) => { state.project.outline.currentVolume = v; }]
  ];
  for (const [elId, setter] of outBindings) {
    const el = $(elId);
    if (!el) continue;
    el.oninput = (e) => {
      if (!state.project) return;
      state.project.outline = state.project.outline || {};
      setter(e.target.value);
      markDirty();
    };
  }

  $('ledgerInput').oninput = (e) => {
    if (!state.project) return;
    state.project.ledger = e.target.value;
    markDirty();
  };

  $('btnAddChapter').onclick = () => {
    if (!state.project) return showToast('请先创建或选择作品');
    const chs = state.project.chapters;
    const nextNum = chs.length ? Math.max(...chs.map(c => Number(c.number) || 0)) + 1 : 1;
    const newCh = {
      id: `ch-${Date.now()}`,
      number: nextNum,
      title: `待定标题`,
      beatSheet: { pov: '第三人称有限视角', goalConflict: '', fiveFacts: '', emoQuestions: '', actionNodes: '', dialogueTaboo: '', hook: '' },
      content: ''
    };
    chs.push(newCh);
    renumberActiveChapters();
    state.activeChapterId = newCh.id;
    saveLastActiveChapter(state.project.id, newCh.id);
    markDirty();
    renderChapterList();
    renderActiveChapter();
    runLiveAudit();
    renderCopilotContext();
    switchMainView('write');
  };

  $('btnAddCodex').onclick = () => {
    if (!state.project) return showToast('请先创建或选择作品');
    state.project.codex = state.project.codex || [];
    state.project.codex.unshift({
      id: `cx-${Date.now()}`,
      type: state.codexFilter === 'all' ? 'character' : state.codexFilter,
      name: '新条目',
      aliases: [],
      alwaysInject: false,
      summary: '',
      desire: '',
      boundary: '',
      flaw: '',
      exitPlan: ''
    });
    markDirty();
    renderCodexView();
  };

  $('btnAddForeshadow').onclick = () => {
    if (!state.project) return showToast('请先创建或选择作品');
    state.project.foreshadowing = state.project.foreshadowing || [];
    const idx = state.project.foreshadowing.length + 1;
    state.project.foreshadowing.push({
      id: `fs-${Date.now()}`,
      code: `#${idx}`,
      content: '',
      plant: '',
      advance: '',
      payoff: '',
      status: '已埋设'
    });
    markDirty();
    renderLedgerView();
  };

  $('btnSaveNow').onclick = () => {
    if (!state.project) return showToast('当前还没有作品可保存');
    persistProject(false, '手动保存');
  };
  $('btnOpenExport').onclick = () => {
    if (!state.project) return showToast('请先创建或导入一部作品');
    $('exportModal').classList.remove('hidden');
  };
  $('btnQuickExportChTxt').onclick = () => {
    const ch = getActiveChapter();
    if (!ch) return showToast('当前没有可导出的章节');
    exportChapterTxt(ch);
    showToast('已下载本章 TXT（番茄/起点标准缩进）');
  };
  $('btnDoExportChTxt').onclick = () => {
    const ch = getActiveChapter();
    if (!ch) return showToast('当前没有可导出的章节');
    exportChapterTxt(ch);
    showToast('已下载本章 TXT');
  };
  $('btnDoExportBookTxt').onclick = () => {
    exportFullBookTxt(state.project);
    showToast('已下载全书 TXT 合集');
  };
  $('btnDoExportBookMd').onclick = () => {
    exportFullBookMarkdown(state.project);
    showToast('已下载全书 Markdown');
  };
  $('btnDoExportFolder').onclick = exportMarkdown;
  $('btnDoBackupJson').onclick = downloadFullBackupWithHistory;
  $('btnDoImportJson').onclick = () => $('importJsonInput').click();
  if ($('btnDoImportOutlineModal')) {
    $('btnDoImportOutlineModal').onclick = () => {
      $('exportModal').classList.add('hidden');
      openImportOutlineModal('smart');
    };
  }
  if ($('btnImportOutlineView')) {
    $('btnImportOutlineView').onclick = () => openImportOutlineModal('smart');
  }
  if ($('btnImportBeatFile')) {
    $('btnImportBeatFile').onclick = () => openImportOutlineModal('beat_single');
  }
  if ($('btnImportChaptersRail')) {
    $('btnImportChaptersRail').onclick = () => openImportOutlineModal('chapters_batch');
  }
  if ($('btnPickOutlineFile')) {
    $('btnPickOutlineFile').onclick = () => $('importOutlineFileInput').click();
  }
  if ($('importOutlineFileInput')) {
    $('importOutlineFileInput').onchange = (e) => {
      handleOutlineFileSelected(e.target.files?.[0]);
      e.target.value = '';
    };
  }
  if ($('importOutlineTextarea')) {
    $('importOutlineTextarea').oninput = () => updateImportOutlinePreview();
  }
  if ($('importOutlineMode')) {
    $('importOutlineMode').onchange = () => updateImportOutlinePreview();
  }
  if ($('importOutlineTarget')) {
    $('importOutlineTarget').onchange = () => updateImportOutlinePreview();
  }
  if ($('btnConfirmImportOutline')) {
    $('btnConfirmImportOutline').onclick = executeImportOutline;
  }
  $('btnImportBackupShelf').onclick = () => $('importJsonInput').click();
  $('importJsonInput').onchange = (e) => {
    importBackupJsonFile(e.target.files?.[0]);
    e.target.value = '';
  };
  $('btnNewProjectShelf').onclick = () => $('newProjectModal').classList.remove('hidden');
  $('btnApiSettings').onclick = openApiModal;

  if ($('btnDismissBroken')) {
    $('btnDismissBroken').onclick = () => $('brokenFilesBanner').classList.add('hidden');
  }
  if ($('btnReloadLatest')) {
    $('btnReloadLatest').onclick = async () => {
      if (!state.project) return;
      const ok = await loadProject(state.project.id, { skipFlush: true });
      if (ok) showToast('已加载服务端最新版本');
    };
  }
  if ($('btnConfirmDeleteProject')) {
    $('btnConfirmDeleteProject').onclick = confirmDeleteProject;
  }
  if ($('btnToggleApiKey')) {
    $('btnToggleApiKey').onclick = () => {
      const inp = $('apiKey');
      const isPwd = inp.type === 'password';
      inp.type = isPwd ? 'text' : 'password';
      $('btnToggleApiKey').textContent = isPwd ? '隐藏' : '显示';
    };
  }
  if ($('btnClearApiKey')) {
    $('btnClearApiKey').onclick = () => {
      $('apiKey').value = '';
      saveApiConfig({ ...state.apiConfig, apiKey: '' });
      showToast('已清除本地保存的 API Key');
    };
  }
  if ($('btnTestApi')) {
    $('btnTestApi').onclick = testApiConnection;
  }
  if ($('btnCancelTool')) {
    $('btnCancelTool').onclick = () => {
      if (state.llmAbortController) state.llmAbortController.abort();
    };
  }

  $('apiPresetSelect').onchange = (e) => {
    const p = API_PRESETS[e.target.value];
    if (!p) return;
    $('apiProvider').value = p.provider;
    $('apiBaseUrl').value = p.baseUrl;
    $('apiPlanModel').value = p.planModel;
    $('apiWriteModel').value = p.writeModel;
    populateModelSelects(e.target.value, p.planModel, p.writeModel);
  };

  if ($('apiPlanModelSelect')) {
    $('apiPlanModelSelect').onchange = (e) => {
      if (e.target.value !== '__custom__') {
        $('apiPlanModel').value = e.target.value;
      } else {
        $('apiPlanModel').focus();
      }
    };
  }
  if ($('apiWriteModelSelect')) {
    $('apiWriteModelSelect').onchange = (e) => {
      if (e.target.value !== '__custom__') {
        $('apiWriteModel').value = e.target.value;
      } else {
        $('apiWriteModel').focus();
      }
    };
  }
  if ($('apiPlanModel')) {
    $('apiPlanModel').oninput = () => populateModelSelects($('apiPresetSelect').value);
  }
  if ($('apiWriteModel')) {
    $('apiWriteModel').oninput = () => populateModelSelects($('apiPresetSelect').value);
  }
  if ($('apiBaseUrl')) {
    $('apiBaseUrl').onchange = () => populateModelSelects($('apiPresetSelect').value);
  }
  if ($('btnFetchModels')) {
    $('btnFetchModels').onclick = fetchRemoteModels;
  }
  if ($('btnAddCustomModel')) {
    $('btnAddCustomModel').onclick = () => {
      const id = ($('newCustomModelId')?.value || '').trim();
      const label = ($('newCustomModelLabel')?.value || '').trim();
      if (!id) return showToast('请先输入模型 ID');
      const list = loadCustomModels();
      const existing = list.find(m => m.id === id);
      if (existing) {
        if (label) existing.label = label;
      } else {
        list.push({ id, label });
      }
      saveCustomModels(list);
      $('newCustomModelId').value = '';
      $('newCustomModelLabel').value = '';
      // Also select the newly added model right away if inputs are empty, or refresh dropdowns
      populateModelSelects($('apiPresetSelect').value);
      showToast(`已添加模型「${id}」，现在可在上方下拉选择`);
    };
  }

  if ($('btnApplyQwenSafe')) {
    $('btnApplyQwenSafe').onclick = () => {
      $('apiTemp').value = 0.5;
      if ($('apiPromptMode')) $('apiPromptMode').value = 'lite';
      if ($('apiPresencePenalty')) $('apiPresencePenalty').value = 0.3;
      if ($('apiDisableStream')) $('apiDisableStream').checked = true;
      showToast('已填入千问/中转防崩参数（温度0.5 + 轻量防崩版 + 防复读0.3 + 非流式），请点“保存配置”');
    };
  }

  $('btnSaveApi').onclick = async () => {
    const tVal = Number($('apiTemp').value);
    const pVal = Number($('apiPresencePenalty')?.value);
    const cloudSync = $('apiCloudSync') ? Boolean($('apiCloudSync').checked) : true;
    saveApiConfig({
      preset: $('apiPresetSelect').value,
      provider: $('apiProvider').value,
      baseUrl: $('apiBaseUrl').value.trim(),
      apiKey: $('apiKey').value.trim(),
      planModel: $('apiPlanModel').value.trim(),
      writeModel: $('apiWriteModel').value.trim(),
      temperature: Number.isFinite(tVal) ? tVal : 0.6,
      promptMode: $('apiPromptMode')?.value || 'auto',
      presencePenalty: Number.isFinite(pVal) && pVal >= 0 ? pVal : 0,
      disableStream: Boolean($('apiDisableStream')?.checked),
      cloudSync
    });
    $('apiModal').classList.add('hidden');
    renderCopilotContext();
    if (state.authEnabled && state.authUser) {
      await pushCloudUserSettings(!cloudSync);
      showToast(cloudSync ? 'API 配置已保存并加密同步至账号云端' : 'API 配置已仅保存在当前浏览器（已清除云端副本）');
    } else {
      showToast('API 配置已保存');
    }
  };

  $('btnNewProject').onclick = () => $('newProjectModal').classList.remove('hidden');
  $('btnCreateProject').onclick = async () => {
    const title = $('newProjTitle').value.trim();
    if (!title) return showToast('请先输入书名');
    const id = 'book-' + Date.now();
    const newProj = {
      id,
      title,
      author: ($('newProjAuthor')?.value || '').trim(),
      description: ($('newProjDesc')?.value || '').trim(),
      genre: $('newProjGenre').value.trim() || '都市日常',
      targetWords: $('newProjWords').value.trim() || '200万字',
      updatedAt: new Date().toISOString(),
      outline: {
        highConcept: $('newProjConcept').value.trim(),
        goldenFinger: '',
        protagonistFlaw: '',
        antiCollapse: '每章 2,400–2,700 字；每 100–200 章换地图/业态；卷纲滚动推进；反派必须有理性利益链。',
        volumeMap: '',
        currentVolume: ''
      },
      codex: [],
      ledger: '【当前时间】第 1 章起始\n【地点】\n【主角状态与资产】',
      foreshadowing: [],
      chapters: [{
        id: 'ch-1',
        number: 1,
        title: '开篇',
        beatSheet: { pov: '第三人称有限视角', goalConflict: '', fiveFacts: '', emoQuestions: '', actionNodes: '', dialogueTaboo: '', hook: '' },
        content: ''
      }]
    };
    try {
      await flushPendingSave();
      const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newProj)
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `HTTP ${res.status}`);
      }
      $('newProjectModal').classList.add('hidden');
      $('newProjTitle').value = '';
      if ($('newProjAuthor')) $('newProjAuthor').value = '';
      if ($('newProjDesc')) $('newProjDesc').value = '';
      $('newProjGenre').value = '';
      $('newProjWords').value = '200万字';
      $('newProjConcept').value = '';
      await fetchProjectsList();
      await loadProject(id);
      showToast(`已创建《${title}》`);
    } catch (err) {
      setSyncStatus('error', '创建失败');
      showToast('创建作品失败，请重试：' + err.message);
    }
  };

  $('projectSelect').onchange = (e) => loadProject(e.target.value);

  if ($('btnOneClickDeAi')) {
    $('btnOneClickDeAi').onclick = () => {
      $('toolSelect').value = 'auto_deai_pipeline';
      renderCopilotContext();
      runCopilotTool('run');
    };
  }
  $('btnRunTool').onclick = () => runCopilotTool('run');
  $('btnCopyPrompt').onclick = () => runCopilotTool('copy');
  $('btnCopySystem').onclick = () => runCopilotTool('copy_system');
  $('btnCopyUser').onclick = () => runCopilotTool('copy_user');
  $('btnPreviewPrompt').onclick = () => runCopilotTool('preview');
  $('btnPasteOutput').onclick = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip) return showToast('剪贴板为空');
      $('copilotOutput').value = clip;
      $('copilotStatus').textContent = `已从剪贴板贴入 ${clip.length} 字符，点右侧“回填”即可生效`;
      showToast('已粘贴到输出框');
    } catch {
      showToast('浏览器拦截了自动读剪贴板，请直接点输出框 Ctrl+V 粘贴');
    }
  };
  $('btnCopyOutput').onclick = async () => {
    const val = $('copilotOutput').value;
    if (!val) return showToast('输出框为空');
    try {
      await navigator.clipboard.writeText(val);
      showToast('已复制输出结果');
    } catch {
      try {
        $('copilotOutput').select();
        document.execCommand('copy');
        showToast('已复制输出结果');
      } catch {
        showToast('复制失败，请手动选中复制');
      }
    }
  };
  $('btnApplyOutput').onclick = () => applyCopilotOutput(false);
  $('btnAppendOutput').onclick = () => applyCopilotOutput(true);
  if ($('btnUndoApply')) {
    $('btnUndoApply').onclick = undoLastApply;
  }

  $('btnJumpHighlight').onclick = () => {
    state.editorMode = 'highlight';
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === 'highlight'));
    switchMainView('write');
    syncEditorModeView();
  };

  $('btnFixHitsShortcut').onclick = () => {
    $('toolSelect').value = 'fix_ai_hits';
    renderCopilotContext();
    switchRightTab('copilot');
    if (window.innerWidth <= 1200) toggleRightDrawer(true);
    runCopilotTool('preview');
  };

  $('btnQuickGenBeat').onclick = () => {
    $('toolSelect').value = 'chapter_beat';
    renderCopilotContext();
    switchRightTab('copilot');
    if (window.innerWidth <= 1200) toggleRightDrawer(true);
    runCopilotTool('preview');
  };

  $('btnQuickDraft').onclick = () => {
    $('toolSelect').value = 'auto_deai_pipeline';
    renderCopilotContext();
    switchRightTab('copilot');
    if (window.innerWidth <= 1200) toggleRightDrawer(true);
    runCopilotTool('preview');
  };

  $('btnExtractLedgerQuick').onclick = () => {
    $('toolSelect').value = 'extract_ledger';
    renderCopilotContext();
    switchRightTab('copilot');
    if (window.innerWidth <= 1200) toggleRightDrawer(true);
    runCopilotTool('preview');
  };

  // Account Login / Register / Logout bindings
  if ($('tabAuthLogin')) {
    $('tabAuthLogin').onclick = () => switchAuthTab('login');
  }
  if ($('tabAuthRegister')) {
    $('tabAuthRegister').onclick = () => switchAuthTab('register');
  }
  if ($('authForm')) {
    $('authForm').onsubmit = handleAuthSubmit;
  }
  if ($('btnLogout')) {
    $('btnLogout').onclick = handleLogout;
  }
}

function switchAuthTab(mode) {
  state.authMode = mode === 'register' ? 'register' : 'login';
  $('tabAuthLogin')?.classList.toggle('active', state.authMode === 'login');
  $('tabAuthRegister')?.classList.toggle('active', state.authMode === 'register');
  $('authDisplayNameField')?.classList.toggle('hidden', state.authMode !== 'register');
  if ($('authClaimBox')) {
    $('authClaimBox').classList.toggle('hidden', !(state.authMode === 'register' && state.unclaimedBooksCount > 0));
  }
  if ($('authPassword')) {
    $('authPassword').autocomplete = state.authMode === 'register' ? 'new-password' : 'current-password';
  }
  if ($('btnAuthSubmit')) {
    $('btnAuthSubmit').textContent = state.authMode === 'register' ? '注册并进入写作台' : '登录进入写作台';
  }
  if ($('authErrorMsg')) {
    $('authErrorMsg').classList.add('hidden');
    $('authErrorMsg').textContent = '';
  }
}

function openAuthOverlay(defaultMode = 'login', isFirstSetup = false) {
  const overlay = $('authOverlay');
  if (!overlay) return;
  if ($('authSetupHint')) {
    $('authSetupHint').classList.toggle('hidden', !isFirstSetup);
  }
  if ($('authClaimText') && state.unclaimedBooksCount > 0) {
    $('authClaimText').textContent = `将本机已有书稿（共 ${state.unclaimedBooksCount} 本，含章节与历史快照）自动迁入此账号`;
  }
  switchAuthTab(defaultMode);
  overlay.classList.remove('hidden');
  setTimeout(() => $('authUsername')?.focus(), 40);
}

function updateTopbarAuthUI() {
  const pill = $('userAccountPill');
  const nameEl = $('userAccountName');
  const logoutBtn = $('btnLogout');
  if (state.authEnabled && state.authUser) {
    if (nameEl) nameEl.textContent = state.authUser.displayName || state.authUser.username;
    pill?.classList.remove('hidden');
    logoutBtn?.classList.remove('hidden');
  } else {
    pill?.classList.add('hidden');
    logoutBtn?.classList.add('hidden');
  }
}

async function pullCloudUserSettings() {
  if (!state.authEnabled || !state.authUser) return;
  try {
    const res = await fetch('/api/user/settings');
    if (!res.ok) return;
    const data = await res.json();
    if (!data.ok || !data.settings) return;
    const s = data.settings;
    if (s.apiConfig && typeof s.apiConfig === 'object') {
      // If cloud has an apiKey or current browser has no apiKey, adopt cloud config seamlessly
      if (s.apiConfig.apiKey || !state.apiConfig.apiKey) {
        saveApiConfig({ ...state.apiConfig, ...s.apiConfig, cloudSync: true });
      }
    }
    if (Array.isArray(s.customModels) && s.customModels.length > 0) {
      const merged = [...loadCustomModels()];
      const existingIds = new Set(merged.map(m => m.id));
      for (const m of s.customModels) {
        if (m?.id && !existingIds.has(m.id)) {
          merged.push(m);
          existingIds.add(m.id);
        }
      }
      saveCustomModels(merged);
    }
    if (s.fetchedModelsMap && typeof s.fetchedModelsMap === 'object') {
      try {
        const curRaw = localStorage.getItem(FETCHED_MODELS_KEY);
        const curMap = curRaw ? JSON.parse(curRaw) : {};
        localStorage.setItem(FETCHED_MODELS_KEY, JSON.stringify({ ...s.fetchedModelsMap, ...curMap }));
      } catch {}
    }
    renderCopilotContext();
  } catch {}
}

async function pushCloudUserSettings(clearOnly = false) {
  if (!state.authEnabled || !state.authUser) return;
  try {
    if (clearOnly) {
      await fetch('/api/user/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clear: true })
      });
      return;
    }
    let fetchedModelsMap = {};
    try {
      fetchedModelsMap = JSON.parse(localStorage.getItem(FETCHED_MODELS_KEY) || '{}');
    } catch {}
    await fetch('/api/user/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        settings: {
          apiConfig: state.apiConfig,
          customModels: loadCustomModels(),
          fetchedModelsMap
        }
      })
    });
  } catch {}
}

async function loadWorkspaceAfterAuth() {
  await pullCloudUserSettings();
  // Also auto-push local API settings if user already configured Key locally before registering!
  if (state.apiConfig.apiKey && state.apiConfig.cloudSync !== false) {
    pushCloudUserSettings(false);
  }
  const list = await fetchProjectsList();
  if (!list) return;
  if (list.length > 0) {
    await loadProject(list[0].id, { skipFlush: true });
  } else {
    state.project = null;
    updateEmptyState();
  }
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const errEl = $('authErrorMsg');
  const btn = $('btnAuthSubmit');
  const username = ($('authUsername')?.value || '').trim();
  const password = $('authPassword')?.value || '';
  const displayName = ($('authDisplayName')?.value || '').trim();
  const claimLocalBooks = Boolean($('chkClaimLocalBooks')?.checked);

  if (!username || !password) {
    if (errEl) {
      errEl.textContent = '请填写账号和密码';
      errEl.classList.remove('hidden');
    }
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = state.authMode === 'register' ? '注册中…' : '登录中…';
  }
  if (errEl) errEl.classList.add('hidden');

  try {
    const endpoint = state.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, displayName, claimLocalBooks })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    state.authUser = data.user;
    state.unclaimedBooksCount = 0;
    $('authOverlay')?.classList.add('hidden');
    if ($('authPassword')) $('authPassword').value = '';
    updateTopbarAuthUI();
    await loadWorkspaceAfterAuth();
    const claimNote = data.claimedCount > 0 ? `（已自动迁入本机 ${data.claimedCount} 部作品）` : '';
    showToast(`欢迎回来，${data.user.displayName || data.user.username}！${claimNote}`);
  } catch (err) {
    if (errEl) {
      errEl.textContent = `❌ ${err.message}`;
      errEl.classList.remove('hidden');
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = state.authMode === 'register' ? '注册并进入写作台' : '登录进入写作台';
    }
  }
}

async function handleLogout() {
  await flushPendingSave();
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } catch {}
  state.authUser = null;
  state.project = null;
  state.projectsMeta = [];
  $('projectSelect').innerHTML = '';
  updateTopbarAuthUI();
  updateEmptyState();
  openAuthOverlay('login', false);
  showToast('已退出登录');
}

async function boot() {
  $('chapterStatusSelect').innerHTML = CHAPTER_STATUSES.map(s => `<option value="${s.key}">${s.label}</option>`).join('');
  renderStaticChecklists();
  initCopilotTools();
  bindEvents();

  // Check multi-device account session (gracefully supports legacy single-user server.ps1 if /api/auth/me returns 404)
  try {
    const authRes = await fetch('/api/auth/me');
    if (authRes.ok) {
      const authData = await authRes.json();
      state.authEnabled = Boolean(authData.authEnabled);
      state.unclaimedBooksCount = Number(authData.unclaimedBooksCount) || 0;
      if (state.authEnabled && !authData.user) {
        updateEmptyState();
        openAuthOverlay(authData.hasUsers ? 'login' : 'register', !authData.hasUsers);
        return;
      }
      state.authUser = authData.user || null;
      updateTopbarAuthUI();
    }
  } catch {}

  await loadWorkspaceAfterAuth();
}

boot();
