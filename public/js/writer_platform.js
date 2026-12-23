/**
 * 墨骨写作台 (Mogu Writer Platform) - 核心领域与业务逻辑引擎
 * 架构规范: 纯原生 ES Module / 无外部依赖 / 绝不污染全局作用域
 * 文件路径: public/js/writer_platform.js
 */

export const CHAPTER_STATUSES = [
  { key: 'draft', label: '草稿', colorClass: 'status-draft', badgeColor: '#8c8c8c', bgLight: '#f5f5f5' },
  { key: 'revise', label: '待修', colorClass: 'status-revise', badgeColor: '#d46b08', bgLight: '#fff7e6' },
  { key: 'final', label: '已定稿', colorClass: 'status-final', badgeColor: '#389e0d', bgLight: '#f6ffed' },
  { key: 'published', label: '已发布', colorClass: 'status-published', badgeColor: '#0958d9', bgLight: '#e6f4ff' }
];

const DAILY_WORDS_STORAGE_KEY = 'moguba_daily_words_v1';
const LOCAL_DRAFT_PREFIX = 'moguba_draft_v1_';

function countPureWords(text) {
  if (!text || typeof text !== 'string') return 0;
  return text.replace(/\s+/g, '').length;
}

function parseTargetWordsNum(target) {
  if (typeof target === 'number') return Math.max(0, target);
  if (!target || typeof target !== 'string') return 1000000;

  const cleanStr = target.trim().replace(/字/g, '');
  if (cleanStr.includes('万') || cleanStr.toLowerCase().includes('w')) {
    const numPart = parseFloat(cleanStr.replace(/万|w/gi, ''));
    return isNaN(numPart) ? 1000000 : Math.round(numPart * 10000);
  }
  const parsed = parseInt(cleanStr, 10);
  return isNaN(parsed) ? 1000000 : parsed;
}

function getFormatDateKey(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeBookStats(project) {
  if (!project) {
    return {
      totalWords: 0,
      chapterCount: 0,
      finalizedCount: 0,
      publishedCount: 0,
      draftCount: 0,
      avgWordsPerChapter: 0,
      targetWords: 1000000,
      progressPercent: 0,
      lastUpdatedFormatted: '暂无更新'
    };
  }

  const chapters = Array.isArray(project.chapters) ? project.chapters : [];
  let totalWords = 0;
  let finalizedCount = 0;
  let publishedCount = 0;
  let draftCount = 0;
  let latestTimestamp = project.updatedAt ? new Date(project.updatedAt).getTime() : 0;

  chapters.forEach(ch => {
    if (ch.isDeleted) return;
    const words = countPureWords(ch.content);
    totalWords += words;
    if (ch.status === 'final') finalizedCount++;
    else if (ch.status === 'published') publishedCount++;
    else draftCount++;
    if (ch.updatedAt) {
      const chTime = new Date(ch.updatedAt).getTime();
      if (!isNaN(chTime) && chTime > latestTimestamp) latestTimestamp = chTime;
    }
  });

  const chapterCount = chapters.filter(c => !c.isDeleted).length;
  const avgWordsPerChapter = chapterCount > 0 ? Math.round(totalWords / chapterCount) : 0;
  const targetWordsNum = parseTargetWordsNum(project.targetWords);
  const rawPercent = targetWordsNum > 0 ? (totalWords / targetWordsNum) * 100 : 0;
  const progressPercent = Math.min(100, parseFloat(rawPercent.toFixed(1)));

  return {
    totalWords,
    chapterCount,
    finalizedCount,
    publishedCount,
    draftCount,
    avgWordsPerChapter,
    targetWords: targetWordsNum,
    progressPercent,
    lastUpdatedFormatted: latestTimestamp > 0 ? formatRelativeTime(latestTimestamp) : '暂无更新'
  };
}

export function recordDailyWords(projectId, deltaChars) {
  if (!projectId || typeof deltaChars !== 'number' || isNaN(deltaChars) || deltaChars === 0) return;
  const todayKey = getFormatDateKey();
  let store = {};
  try {
    const raw = localStorage.getItem(DAILY_WORDS_STORAGE_KEY);
    if (raw) store = JSON.parse(raw);
  } catch {}
  if (!store[todayKey]) store[todayKey] = { global: 0 };
  store[todayKey].global = Math.max(0, (store[todayKey].global || 0) + deltaChars);
  store[todayKey][projectId] = Math.max(0, (store[todayKey][projectId] || 0) + deltaChars);
  try {
    localStorage.setItem(DAILY_WORDS_STORAGE_KEY, JSON.stringify(store));
  } catch {}
}

export function getTodayWords(projectId) {
  const todayKey = getFormatDateKey();
  try {
    const raw = localStorage.getItem(DAILY_WORDS_STORAGE_KEY);
    if (!raw) return 0;
    const store = JSON.parse(raw);
    if (!store[todayKey]) return 0;
    return projectId ? (store[todayKey][projectId] || 0) : (store[todayKey].global || 0);
  } catch {
    return 0;
  }
}

export function getLast7DaysWords(projectId) {
  let store = {};
  try {
    const raw = localStorage.getItem(DAILY_WORDS_STORAGE_KEY);
    if (raw) store = JSON.parse(raw);
  } catch {}
  const result = [];
  let total7Days = 0;
  const todayKey = getFormatDateKey();
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dateStr = getFormatDateKey(d);
    const dayData = store[dateStr] || {};
    const count = projectId ? (dayData[projectId] || 0) : (dayData.global || 0);
    total7Days += count;
    result.push({ date: dateStr, words: count, isToday: dateStr === todayKey });
  }
  return { list: result, total7Days };
}

export function saveLocalDraft(projectId, chapterId, title, content) {
  if (!projectId || !chapterId) return false;
  const key = `${LOCAL_DRAFT_PREFIX}${projectId}_${chapterId}`;
  const payload = { projectId, chapterId, title: title || '', content: content || '', updatedAt: new Date().toISOString() };
  try {
    localStorage.setItem(key, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadLocalDraft(projectId, chapterId) {
  if (!projectId || !chapterId) return null;
  const key = `${LOCAL_DRAFT_PREFIX}${projectId}_${chapterId}`;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearLocalDraft(projectId, chapterId) {
  if (!projectId || !chapterId) return;
  const key = `${LOCAL_DRAFT_PREFIX}${projectId}_${chapterId}`;
  try { localStorage.removeItem(key); } catch {}
}

const CULTURAL_COLOR_PALETTES = [
  { name: '玄墨丹砂', bg: 'linear-gradient(135deg, #2b2b2b 0%, #4a2424 100%)', stampColor: '#b83b32', textColor: '#f0e6d2' },
  { name: '竹青松绿', bg: 'linear-gradient(135deg, #1c3326 0%, #2e4e3f 100%)', stampColor: '#528362', textColor: '#e6edd9' },
  { name: '琥珀木香', bg: 'linear-gradient(135deg, #3d2b1f 0%, #63432b 100%)', stampColor: '#a66e38', textColor: '#f7eeea' },
  { name: '靛青冷绛', bg: 'linear-gradient(135deg, #1f2a38 0%, #34465d 100%)', stampColor: '#4c7499', textColor: '#e8f1f5' },
  { name: '胭脂沉香', bg: 'linear-gradient(135deg, #422026 0%, #69323c 100%)', stampColor: '#9e4b56', textColor: '#faecee' },
  { name: '古檀秋黄', bg: 'linear-gradient(135deg, #36291b 0%, #594324 100%)', stampColor: '#967137', textColor: '#fbf4e8' }
];

export function buildCoverGradient(seedText) {
  const safeText = (seedText || '墨').trim();
  let hash = 0;
  for (let i = 0; i < safeText.length; i++) {
    hash = (hash << 5) - hash + safeText.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % CULTURAL_COLOR_PALETTES.length;
  const palette = CULTURAL_COLOR_PALETTES[index];
  const match = safeText.match(/[\u4e00-\u9fa5a-zA-Z]/);
  const stampChar = match ? match[0].toUpperCase() : safeText.charAt(0) || '墨';
  return { background: palette.bg, stampChar, textColor: palette.textColor, stampColor: palette.stampColor };
}

export function formatRelativeTime(isoStr) {
  if (!isoStr) return '未知时间';
  const targetDate = new Date(isoStr);
  const time = targetDate.getTime();
  if (isNaN(time)) return '未知时间';

  const now = Date.now();
  const diffSec = Math.floor((now - time) / 1000);
  if (diffSec < 45) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分钟前`;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const targetDay = new Date(time);
  targetDay.setHours(0, 0, 0, 0);
  const dayDiff = Math.floor((today.getTime() - targetDay.getTime()) / 86400000);
  const hoursStr = String(targetDate.getHours()).padStart(2, '0');
  const minsStr = String(targetDate.getMinutes()).padStart(2, '0');

  if (dayDiff === 0) return `今天 ${hoursStr}:${minsStr}`;
  if (dayDiff === 1) return `昨天 ${hoursStr}:${minsStr}`;
  if (dayDiff === 2) return `前天 ${hoursStr}:${minsStr}`;
  const m = String(targetDate.getMonth() + 1).padStart(2, '0');
  const d = String(targetDate.getDate()).padStart(2, '0');
  if (targetDate.getFullYear() === new Date().getFullYear()) return `${m}-${d} ${hoursStr}:${minsStr}`;
  return `${targetDate.getFullYear()}-${m}-${d}`;
}

export function triggerBrowserDownload(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.style.display = 'none';
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 200);
}

export function formatChapterHeading(chapter) {
  const rawTitle = (chapter?.title || '未命名章节').trim();
  if (/^第\s*\d+\s*章/.test(rawTitle)) return rawTitle;
  const num = chapter?.number || 1;
  return `第${num}章 ${rawTitle}`;
}

function stripLeadingChapterHeading(content) {
  return (content || '').replace(/^\s*#\s*第\s*\d+\s*章[^\r\n]*(\r?\n)+/, '');
}

function formatChapterBodyTxt(title, content) {
  const safeTitle = (title || '未命名章节').trim();
  const rawLines = stripLeadingChapterHeading(content).split(/\r?\n/);
  const formattedLines = rawLines
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .map(line => `　　${line}`);
  return `${safeTitle}\n${formattedLines.join('\n')}\n`;
}

function sanitizeFilename(name, fallback = 'untitled') {
  if (!name || typeof name !== 'string') return fallback;
  const sanitized = name.replace(/[\\/:*?"<>|\r\n]+/g, '').trim().slice(0, 80);
  return sanitized || fallback;
}

export function exportChapterTxt(chapter) {
  if (!chapter) return;
  const heading = formatChapterHeading(chapter);
  const safeTitle = sanitizeFilename(heading, '单章草稿');
  triggerBrowserDownload(`${safeTitle}.txt`, formatChapterBodyTxt(heading, chapter.content));
}

export function exportFullBookTxt(project) {
  if (!project) return;
  const title = project.title || '墨骨作品合集';
  const author = (project.author || '').trim() || '佚名';
  const desc = (project.description || project.outline?.highConcept || '').trim();
  const chapters = Array.isArray(project.chapters) ? project.chapters : [];

  let header = `《${title}》\n作者：${author}\n生成时间：${new Date().toLocaleString('zh-CN')}\n`;
  if (desc) header += `简介：\n${desc}\n`;
  header += `--------------------------------------------------------\n\n`;

  const bodyParts = chapters
    .filter(c => !c.isDeleted)
    .map(ch => formatChapterBodyTxt(formatChapterHeading(ch), ch.content));

  const safeTitle = sanitizeFilename(title, '墨骨作品合集');
  triggerBrowserDownload(`${safeTitle}_全书正文.txt`, header + bodyParts.join('\n\n'));
}

export function exportFullBookMarkdown(project) {
  if (!project) return;
  const title = project.title || '墨骨作品';
  const author = (project.author || '').trim() || '佚名';
  const desc = (project.description || project.outline?.highConcept || '').trim();
  const chapters = Array.isArray(project.chapters) ? project.chapters : [];

  let md = `# ${title}\n\n> 作者：${author}  \n> 导出时间：${new Date().toLocaleString('zh-CN')}\n\n`;
  if (desc) md += `### 作品简介\n\n${desc}\n\n---\n\n`;

  chapters.filter(c => !c.isDeleted).forEach((ch) => {
    md += `## ${formatChapterHeading(ch)}\n\n`;
    const paragraphs = stripLeadingChapterHeading(ch.content || '').split(/\r?\n/).filter(p => p.trim());
    md += paragraphs.join('\n\n') + '\n\n';
  });

  const safeTitle = sanitizeFilename(title, '墨骨作品');
  triggerBrowserDownload(`${safeTitle}_全集.md`, md, 'text/markdown;charset=utf-8');
}

export function exportProjectBackupJson(project) {
  if (!project) return;
  const title = project.title || '墨骨作品备份';
  const dateStr = getFormatDateKey();
  const safeTitle = sanitizeFilename(title, '墨骨作品备份');
  triggerBrowserDownload(`${safeTitle}_完整备份_${dateStr}.json`, JSON.stringify(project, null, 2), 'application/json;charset=utf-8');
}

export function simpleLineDiffSummary(oldText = '', newText = '') {
  const oldWords = countPureWords(oldText);
  const newWords = countPureWords(newText);
  const wordDiff = newWords - oldWords;
  const oldParas = oldText.split(/\r?\n/).filter(p => p.trim().length > 0).length;
  const newParas = newText.split(/\r?\n/).filter(p => p.trim().length > 0).length;
  const paraDiff = newParas - oldParas;
  const wordDeltaStr = wordDiff >= 0 ? `+${wordDiff}` : `${wordDiff}`;
  const paraDeltaStr = paraDiff >= 0 ? `+${paraDiff}` : `${paraDiff}`;
  const summary = (wordDiff === 0 && paraDiff === 0)
    ? '文字与段落数量无变化'
    : `${wordDiff >= 0 ? '扩写/新增' : '精简/删减'} ${Math.abs(wordDiff)} 字，段落变动 ${paraDeltaStr} 段`;

  return { oldWords, newWords, wordDeltaNum: wordDiff, wordDelta: wordDeltaStr, paragraphDelta: paraDeltaStr, summary };
}
