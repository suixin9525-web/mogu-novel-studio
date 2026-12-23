// Smart Outline & Chapter-Beat File Importer (.md / .txt)
// Supports both bracketed 【...】 studio format and structured Markdown/TXT outlines.

const CN_NUM_MAP = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

export function parseChineseOrArabicInt(raw) {
  const s = String(raw || '').trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (!s) return NaN;
  let total = 0;
  let cur = 0;
  for (const ch of s) {
    if (ch in CN_NUM_MAP) {
      cur = CN_NUM_MAP[ch];
    } else if (ch === '十') {
      total += (cur || 1) * 10;
      cur = 0;
    } else if (ch === '百') {
      total += (cur || 1) * 100;
      cur = 0;
    } else if (ch === '千') {
      total += (cur || 1) * 1000;
      cur = 0;
    } else {
      return NaN;
    }
  }
  total += cur;
  return total > 0 ? total : NaN;
}

export function decodeTextBuffer(buffer) {
  const bytes = new Uint8Array(buffer);
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return utf8.replace(/^\uFEFF/, '');
  } catch {
    try {
      return new TextDecoder('gb18030').decode(bytes).replace(/^\uFEFF/, '');
    } catch {
      return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
    }
  }
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripMdInline(str) {
  return String(str || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

export function extractBracketFields(text, aliasMap) {
  const matches = [];
  for (const [canonical, aliases] of Object.entries(aliasMap)) {
    const alts = aliases.map(escapeRegExp).join('|');
    const re = new RegExp(`(?:^|\\n)\\s*(?:\\*{0,2}|#{1,4}\\s*)?[【\\[](?:${alts})[】\\]]\\s*(?:\\*{0,2})?[:：]?`, 'g');
    let m;
    while ((m = re.exec(text)) !== null) {
      matches.push({ canonical, matchIndex: m.index, contentStart: m.index + m[0].length });
    }
  }
  matches.sort((a, b) => a.contentStart - b.contentStart);
  const out = {};
  matches.forEach((m, i) => {
    const end = i + 1 < matches.length ? matches[i + 1].matchIndex : text.length;
    const val = text.slice(m.contentStart, end).replace(/^[:：\s\n]+/, '').trim();
    if (val && !out[m.canonical]) out[m.canonical] = val;
  });
  return out;
}

function splitMarkdownSections(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const sections = [];
  let cur = { level: 0, title: '__root__', lines: [] };
  for (const line of lines) {
    const hm = line.match(/^(#{1,4})\s+(.+?)\s*$/);
    if (hm) {
      sections.push({ level: cur.level, title: cur.title, body: cur.lines.join('\n').trim() });
      cur = { level: hm[1].length, title: stripMdInline(hm[2]), lines: [] };
    } else {
      cur.lines.push(line);
    }
  }
  sections.push({ level: cur.level, title: cur.title, body: cur.lines.join('\n').trim() });
  return sections;
}

function collectSectionWithChildren(sections, startIdx) {
  const baseLevel = sections[startIdx].level;
  const parts = [];
  if (sections[startIdx].body) parts.push(sections[startIdx].body);
  for (let i = startIdx + 1; i < sections.length; i++) {
    if (sections[i].level <= baseLevel) break;
    const prefix = sections[i].title ? `【${sections[i].title}】\n` : '';
    if (sections[i].body) parts.push(`${prefix}${sections[i].body}`);
  }
  return parts.join('\n\n').trim();
}

export function extractSingleBeat(text) {
  const beatAliases = {
    pov: ['严格视角', 'POV', '视角'],
    goalConflict: ['目标—阻碍—代价', '目标-阻碍-代价', '三元冲突', '核心冲突'],
    fiveFacts: ['写前 5 件具体事实与感官锚点', '写前5件具体事实与感官锚点', '写前 5 件具体事实与脏物件锚点', '写前5件具体事实', '关键破局筹码'],
    emoQuestions: ['情绪 3 问', '情绪3问', '情绪三问'],
    actionNodes: ['动作链状态推进节点', '动作链节点', '动作链', '本章细纲', '剧情节点'],
    dialogueTaboo: ['对话禁区', '对话禁忌'],
    hook: ['章末钩子', '钩子', '章末悬念']
  };
  return extractBracketFields(text, beatAliases);
}

export function extractBatchChapters(text) {
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const chapters = [];
  const seen = new Map();

  const bulletLineRe = /^\s*(?:[-*•+]\s*)?(?:\*\*|__)?第\s*([0-9零〇一二两三四五六七八九十百千]+)\s*章\s*(?:[《【「\[]([^》】」\]]{1,40})[》】」\]]|[:：\s]+([^\s:：，。；]{1,28}))?\s*(?:\*\*|__)?\s*[:：\-—]?\s*(.+)$/;
  const headingLineRe = /^\s*(?:#{1,4}\s+)?(?:\*\*|__)?第\s*([0-9零〇一二两三四五六七八九十百千]+)\s*章(?:[\s:：·—-]+|[《【「\[])?([^》】」\]\n]{0,40})[》】」\]]?(?:\*\*|__)?\s*$/;

  const addChapter = (num, rawTitle, rawSummary) => {
    if (!Number.isFinite(num) || num <= 0 || num > 9999) return;
    const title = stripMdInline(rawTitle || '').replace(/^[《【「\[:：\s-]+|[》】」\]:：\s-]+$/g, '').trim();
    const summary = stripMdInline(rawSummary || '').trim();
    if (!summary && !title) return;
    const sevenGrid = extractSingleBeat(rawSummary || '');
    const hasSevenGrid = Object.keys(sevenGrid).length >= 2;
    let beatSheet;
    if (hasSevenGrid) {
      beatSheet = {
        pov: sevenGrid.pov || '第三人称有限视角',
        goalConflict: sevenGrid.goalConflict || '',
        fiveFacts: sevenGrid.fiveFacts || '',
        emoQuestions: sevenGrid.emoQuestions || '',
        actionNodes: sevenGrid.actionNodes || '',
        dialogueTaboo: sevenGrid.dialogueTaboo || '',
        hook: sevenGrid.hook || ''
      };
    } else {
      const sents = summary.split(/(?<=[。！？])/).map(s => s.trim()).filter(Boolean);
      const firstSent = sents[0] || '';
      const lastSent = sents.length >= 2 ? sents[sents.length - 1] : '';
      beatSheet = {
        pov: '第三人称有限视角',
        goalConflict: firstSent.length <= 90 ? firstSent : firstSent.slice(0, 90) + '…',
        fiveFacts: '',
        emoQuestions: '',
        actionNodes: summary,
        dialogueTaboo: '',
        hook: lastSent && lastSent !== firstSent ? (lastSent.length <= 80 ? lastSent : lastSent.slice(0, 80) + '…') : ''
      };
    }
    const entry = { number: num, title: title || `第${num}章`, summary, beatSheet };
    if (seen.has(num)) {
      const prev = seen.get(num);
      if (summary.length > prev.summary.length) {
        const idx = chapters.indexOf(prev);
        if (idx >= 0) chapters[idx] = entry;
        seen.set(num, entry);
      }
    } else {
      seen.set(num, entry);
      chapters.push(entry);
    }
  };

  let inlineCount = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('|') || trimmed.startsWith('#')) continue;
    const m = trimmed.match(bulletLineRe);
    if (m) {
      const num = parseChineseOrArabicInt(m[1]);
      const title = m[2] || m[3] || '';
      const body = (m[4] || '').trim();
      if (Number.isFinite(num) && body.length >= 12) {
        inlineCount++;
        addChapter(num, title, body);
      }
    }
  }

  if (inlineCount < 2) {
    let cur = null;
    for (const line of lines) {
      const hm = line.match(headingLineRe);
      if (hm) {
        const num = parseChineseOrArabicInt(hm[1]);
        const title = (hm[2] || '').trim();
        if (Number.isFinite(num) && !/^[—\-~～到至]\s*\d+/.test(title)) {
          if (cur && cur.lines.join('\n').trim().length >= 8) {
            addChapter(cur.number, cur.title, cur.lines.join('\n'));
          }
          cur = { number: num, title, lines: [] };
          continue;
        }
      }
      if (cur && /^#{1,2}\s+/.test(line)) {
        if (cur.lines.join('\n').trim().length >= 8) {
          addChapter(cur.number, cur.title, cur.lines.join('\n'));
        }
        cur = null;
        continue;
      }
      if (cur) cur.lines.push(line);
    }
    if (cur && cur.lines.join('\n').trim().length >= 8) {
      addChapter(cur.number, cur.title, cur.lines.join('\n'));
    }
  }

  chapters.sort((a, b) => a.number - b.number);
  return chapters;
}

export function extractCodexFromTables(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const codex = [];
  const seenNames = new Set();

  let i = 0;
  while (i < lines.length - 2) {
    const headerLine = lines[i].trim();
    const sepLine = (lines[i + 1] || '').trim();
    if (headerLine.startsWith('|') && /^\|[\s:|\-]+\|$/.test(sepLine)) {
      const headers = headerLine.split('|').slice(1, -1).map(s => stripMdInline(s));
      const isCharTable = headers.some(h => /^(人物|角色|姓名)$/.test(h));
      const isVillainTable = headers.some(h => /^反派$/.test(h));
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i].trim().split('|').slice(1, -1).map(s => stripMdInline(s).replace(/<br\s*\/?>/gi, '；'));
        if ((isCharTable || isVillainTable) && cells.length >= 2 && cells[0]) {
          const name = cells[0].trim();
          if (name && !seenNames.has(name)) {
            seenNames.add(name);
            if (isVillainTable) {
              codex.push({
                name,
                type: 'villain',
                aliases: [],
                alwaysInject: false,
                summary: '反派利益链',
                desire: cells[1] || '',
                boundary: [cells[2], cells[3]].filter(Boolean).join('｜'),
                flaw: '',
                exitPlan: cells[4] || ''
              });
            } else {
              const role = cells[1] || '';
              const desc = cells.slice(2).join('；');
              const isAntagonist = /反派|幕后|太上长老|教务主任|副校长|经理/.test(role);
              codex.push({
                name,
                type: isAntagonist ? 'villain' : 'character',
                aliases: [],
                alwaysInject: codex.length === 0,
                summary: role,
                desire: '',
                boundary: '',
                flaw: desc,
                exitPlan: ''
              });
            }
          }
        }
        i++;
      }
      continue;
    }
    i++;
  }
  return codex;
}

export function parseOutlineDocument(rawText, mode = 'smart') {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  const res = { mode, meta: {}, outline: {}, singleBeat: {}, chapters: [], codex: [], warnings: [] };
  if (!text) return res;

  if (mode === 'beat_single') {
    const beat = extractSingleBeat(text);
    if (Object.keys(beat).length > 0) {
      res.singleBeat = beat;
    } else {
      const firstLine = text.split('\n').find(l => l.trim()) || '';
      res.singleBeat = { actionNodes: text, goalConflict: stripMdInline(firstLine).slice(0, 90) };
      res.warnings.push('未检测到标准【严格视角/目标—阻碍—代价…】7 格标签，已整体填入“动作链状态推进节点”');
    }
    return res;
  }

  if (mode === 'smart' || mode === 'chapters_batch') {
    res.chapters = extractBatchChapters(text);
    if (mode === 'chapters_batch') {
      if (!res.chapters.length) {
        res.warnings.push('未识别到“第X章”格式的逐章细纲，请检查每章是否以“第1章 标题 内容…”或“### 第1章”开头');
      }
      return res;
    }
  }

  const bracketOutline = extractBracketFields(text, {
    title: ['书名'],
    author: ['作者', '笔名'],
    genre: ['题材', '分类', '平台定位'],
    targetWords: ['目标体量', '全书体量', '字数'],
    description: ['作品简介', '简介'],
    highConcept: ['高概念', '高概念一句话', '核心卖点一句话'],
    goldenFinger: ['金手指与硬限制', '核心能力与硬限制', '金手指'],
    protagonistFlaw: ['主角缺陷与执念', '主角性格缺陷与执念'],
    antiCollapse: ['长篇防崩铁律', '防崩铁律', '写作节奏铁律'],
    volumeMap: ['分卷大地图', '五卷大地图', '全书总览'],
    currentVolume: ['第一卷滚动卷纲', '第1卷滚动卷纲', '当前滚动卷纲', '卷一三幕总览']
  });

  if (bracketOutline.title) res.meta.title = stripMdInline(bracketOutline.title).replace(/^[《「]|[》」]$/g, '');
  if (bracketOutline.author) res.meta.author = stripMdInline(bracketOutline.author);
  if (bracketOutline.genre) res.meta.genre = stripMdInline(bracketOutline.genre);
  if (bracketOutline.targetWords) res.meta.targetWords = stripMdInline(bracketOutline.targetWords);
  if (bracketOutline.description) res.meta.description = bracketOutline.description;
  for (const k of ['highConcept', 'goldenFinger', 'protagonistFlaw', 'antiCollapse', 'volumeMap', 'currentVolume']) {
    if (bracketOutline[k]) res.outline[k] = bracketOutline[k];
  }

  const h1Match = text.match(/^#\s+.*《([^》]{1,40})》/m) || text.match(/^#\s+([^\n#]{2,36})/m);
  if (!res.meta.title && h1Match) {
    res.meta.title = stripMdInline(h1Match[1]).replace(/总纲.*|细纲.*|大纲.*/g, '').trim();
  }
  const genreM = text.match(/(?:平台定位|题材(?:标签|分类)?)[：:]\s*([^\n]+)/);
  if (!res.meta.genre && genreM) res.meta.genre = stripMdInline(genreM[1]);
  const wordsM = text.match(/(?:全书体量|目标体量)[：:]\s*([^\n]+)/);
  if (!res.meta.targetWords && wordsM) res.meta.targetWords = stripMdInline(wordsM[1]);
  const authorM = text.match(/(?:作者(?:笔名)?)[：:]\s*([^\n]+)/);
  if (!res.meta.author && authorM) res.meta.author = stripMdInline(authorM[1]);
  const conceptM = text.match(/(?:核心卖点一句话|高概念(?:一句话)?)[：:]\s*([^\n]+)/);
  if (!res.outline.highConcept && conceptM) res.outline.highConcept = stripMdInline(conceptM[1]);

  const sections = splitMarkdownSections(text);
  const volumeMapParts = [];
  const antiCollapseParts = [];

  sections.forEach((sec, idx) => {
    const t = sec.title;
    if (!t || t === '__root__') return;
    if (/逐章细纲|分章细纲/.test(t)) return;

    if (!res.meta.description && /简介/.test(t)) {
      res.meta.description = collectSectionWithChildren(sections, idx);
    } else if (/全书总览|分卷.*地图|后续.*卷|卷级大纲/.test(t)) {
      const content = collectSectionWithChildren(sections, idx);
      if (content) volumeMapParts.push(`## ${t}\n${content}`);
    } else if (!res.outline.goldenFinger && /系统|金手指|词条.*锁|核心能力/.test(t) && sec.level >= 2) {
      res.outline.goldenFinger = collectSectionWithChildren(sections, idx);
    } else if (!res.outline.currentVolume && /三幕总览|滚动卷纲|第一卷|卷一/.test(t) && !/逐章/.test(t)) {
      res.outline.currentVolume = collectSectionWithChildren(sections, idx);
    } else if (/护城河|防崩|节奏铁律|防雷同|反派.*矩阵/.test(t) && sec.level === 2) {
      const content = collectSectionWithChildren(sections, idx);
      if (content) antiCollapseParts.push(`## ${t}\n${content}`);
    }
  });

  if (!res.outline.volumeMap && volumeMapParts.length) res.outline.volumeMap = volumeMapParts.join('\n\n').trim();
  if (!res.outline.antiCollapse && antiCollapseParts.length) res.outline.antiCollapse = antiCollapseParts.join('\n\n').trim();

  if (mode === 'smart') {
    res.codex = extractCodexFromTables(text);
    if (!res.outline.protagonistFlaw && res.codex.length > 0 && res.codex[0].flaw) {
      res.outline.protagonistFlaw = `${res.codex[0].name}：${res.codex[0].flaw}`;
    }
  }

  return res;
}
