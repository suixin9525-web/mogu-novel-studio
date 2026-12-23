import {
  TOMATO_TARGETS,
  L1_BANNED_TERMS,
  AI_NAME_BLACKLIST,
  L2_TRANSLATIONESE_PATTERNS,
  L3_MICRO_PATTERNS
} from './rules.js';

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function auditChapterText(rawText) {
  const text = (rawText || '').replace(/\r\n/g, '\n');
  const rawLines = text.split('\n');
  const bodyLines = rawLines.map(l => l.trim()).filter(l => l.length > 0 && !l.startsWith('#'));
  const body = bodyLines.join('\n');
  const nonWs = body.replace(/\s+/g, '').length;
  const paraCount = bodyLines.length;
  const avgPara = paraCount > 0 ? +(nonWs / paraCount).toFixed(1) : 0;

  const sentences = body
    .split(/[。！？]+/)
    .map(s => s.replace(/["“”\s]/g, '').trim())
    .filter(s => s.length > 0);

  let avgSent = 0;
  let sentStd = 0;
  if (sentences.length > 0) {
    const lens = sentences.map(s => s.length);
    const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
    avgSent = +mean.toFixed(1);
    const variance = lens.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / lens.length;
    sentStd = +Math.sqrt(variance).toFixed(1);
  }

  const commas = (body.match(/，/g) || []).length;
  const periods = (body.match(/。/g) || []).length;
  const cpRatio = periods > 0 ? +(commas / periods).toFixed(2) : 0;
  const quotes = (body.match(/[“「『]/g) || []).length + Math.floor((body.match(/"/g) || []).length / 2);
  const quotesPer10k = nonWs > 0 ? +((quotes * 10000) / nonWs).toFixed(1) : 0;
  const emDash = (body.match(/——/g) || []).length;

  const longWalls = [];
  let curNoDialRun = 0;
  let maxNoDialRun = 0;
  let maxNoDialEndIdx = 0;
  bodyLines.forEach((line, idx) => {
    const len = line.replace(/\s+/g, '').length;
    if (len > TOMATO_TARGETS.longWallChars) {
      longWalls.push({ paraIndex: idx + 1, len, preview: line.slice(0, 26) + '…' });
    }
    if (/[“「『"]/.test(line)) {
      curNoDialRun = 0;
    } else {
      curNoDialRun++;
      if (curNoDialRun > maxNoDialRun) {
        maxNoDialRun = curNoDialRun;
        maxNoDialEndIdx = idx + 1;
      }
    }
  });

  // Collect issue hits
  const l1Hits = [];
  const nameHits = [];
  const l2Hits = [];
  const l3Hits = [];
  const spans = [];

  for (const term of L1_BANNED_TERMS) {
    const re = new RegExp(escapeRegex(term), 'g');
    let m;
    let count = 0;
    while ((m = re.exec(text)) !== null) {
      count++;
      spans.push({ start: m.index, end: m.index + m[0].length, level: 'L1', label: `L1 禁词：${term}`, tip: '删除或替换为具体动词/脏物件' });
    }
    if (count > 0) l1Hits.push({ term, count });
  }

  for (const name of AI_NAME_BLACKLIST) {
    const re = new RegExp(escapeRegex(name), 'g');
    let m;
    let count = 0;
    while ((m = re.exec(text)) !== null) {
      count++;
      spans.push({ start: m.index, end: m.index + m[0].length, level: 'NAME', label: `AI 高频名：${name}`, tip: '换成接地气、有地域/年代感的冷门名' });
    }
    if (count > 0) nameHits.push({ term: name, count });
  }

  for (const pat of L2_TRANSLATIONESE_PATTERNS) {
    const re = new RegExp(pat.regex.source, pat.regex.flags);
    let m;
    const matched = [];
    while ((m = re.exec(text)) !== null) {
      matched.push(m[0]);
      spans.push({ start: m.index, end: m.index + m[0].length, level: 'L2', label: `L2 ${pat.label}`, tip: pat.tip });
    }
    if (matched.length > 0) {
      l2Hits.push({ label: pat.label, tip: pat.tip, count: matched.length, examples: [...new Set(matched)].slice(0, 3) });
    }
  }

  for (const pat of L3_MICRO_PATTERNS) {
    const re = new RegExp(pat.regex.source, pat.regex.flags);
    let m;
    const matched = [];
    while ((m = re.exec(text)) !== null) {
      matched.push(m[0]);
      spans.push({ start: m.index, end: m.index + m[0].length, level: 'L3', label: `L3 ${pat.label}`, tip: pat.tip });
    }
    if (matched.length > 0) {
      l3Hits.push({ label: pat.label, tip: pat.tip, count: matched.length, examples: [...new Set(matched)].slice(0, 3) });
    }
  }

  // Detect second-gen AI bloat: excessive scenery/smell/weather & prop-price cataloguing
  const envPat = /(混着[^，。！？\n]{1,12}味|直往鼻孔里钻|渗着[^，。！？\n]{0,8}凉气|雨点敲打|刚落过小雨|泛着油光|铁皮穹顶|灯管嗡嗡|散发着[^，。！？\n]{1,10}味|湿漉漉的门楼|青石板泛着|顺着缝隙[^，。！？\n]{0,10}往外钻|静了下来[，,]雨|空气里[^，。！？\n]{0,10}味|^\s*\d{1,2}月\d{1,2}日[上下]午\d{1,2}点\d{1,2}分)/gm;
  const envMatches = [];
  let em;
  while ((em = envPat.exec(text)) !== null) {
    envMatches.push(em[0]);
    spans.push({ start: em.index, end: em.index + em[0].length, level: 'L2', label: '废环境/感官旁白', tip: '删掉不直接参与冲突/破局的天气、气味、建筑扫描描写' });
  }
  if (envMatches.length > 0) {
    l2Hits.push({
      label: '废环境/气味旁白',
      tip: '删掉与冲突无关的天气、气味、时间播报与场景扫描',
      count: envMatches.length,
      examples: [...new Set(envMatches)].slice(0, 3)
    });
  }

  const pricePat = /(市价[^，。！？\n]{1,8}|成本[^，。！？\n]{1,8}|[一二三四五六七八九十两\d]+块[一二三四五六七八九十\d]?毛?[一二三四五六七八九十\d]?|[一二三四五六七八九十\d]+毫米见?方?|[一二三四五六七八九十\d]+厘米)/g;
  const priceMatches = [];
  let pm;
  while ((pm = pricePat.exec(text)) !== null) {
    priceMatches.push(pm[0]);
  }
  if (priceMatches.length >= 8) {
    l3Hits.push({
      label: '报菜名式物价/尺寸堆砌',
      tip: '普通道具不必密集报价格和毫米尺寸，只留决定剧情生死的关键数字',
      count: 1,
      examples: [...new Set(priceMatches)].slice(0, 4)
    });
  }

  let curNoDialChars = 0;
  let maxNoDialChars = 0;
  let curRun2 = 0;
  bodyLines.forEach((line) => {
    const len = line.replace(/\s+/g, '').length;
    if (/[“「『"]/.test(line)) {
      curRun2 = 0;
      curNoDialChars = 0;
    } else {
      curRun2++;
      curNoDialChars += len;
      if (curRun2 === maxNoDialRun && curNoDialChars > maxNoDialChars) {
        maxNoDialChars = curNoDialChars;
      }
    }
  });

  if (maxNoDialRun >= 10 && maxNoDialChars >= 220 && nonWs >= 400) {
    const startP = maxNoDialEndIdx - maxNoDialRun + 1;
    l3Hits.push({
      label: `连续 ${maxNoDialRun} 段无对话纯旁白`,
      tip: `第 ${startP}–${maxNoDialEndIdx} 段连续纯旁白过长（${maxNoDialChars}字），建议打散插入对话拉扯`,
      count: 1,
      examples: [`第${startP}–${maxNoDialEndIdx}段`]
    });
  }

  const stepLoopCount = (body.match(/第一步/g) || []).length;
  const step2LoopCount = (body.match(/第二步/g) || []).length;
  if (stepLoopCount >= 2 && step2LoopCount >= 2) {
    l3Hits.push({
      label: '同类动作模板复读（第一步/第二步）',
      tip: '同一动作出现第2、3次必须压缩变奏，严禁原样复制“第一步/第二步”结构',
      count: Math.min(stepLoopCount, step2LoopCount),
      examples: ['第一步…第二步…']
    });
  }

  // Dual-track scores: AI Cleanliness vs Tomato Format Fit
  const isEmpty = nonWs === 0;
  let aiScore = 100;
  const totalL1 = l1Hits.reduce((s, x) => s + x.count, 0);
  const totalNames = nameHits.reduce((s, x) => s + x.count, 0);
  const totalL2 = l2Hits.reduce((s, x) => s + x.count, 0);
  const totalL3 = l3Hits.reduce((s, x) => s + x.count, 0);

  const rawL1 = totalL1 * 5;
  const rawNames = totalNames * 6;
  const rawL2 = totalL2 * 6;
  const rawL3 = totalL3 * 7;
  const aiCapped = (rawL1 > 45) || (rawNames > 18) || (rawL2 > 25) || (rawL3 > 25);
  const rawAiPenalty = rawL1 + rawNames + rawL2 + rawL3 + (nonWs > 300 && sentStd < TOMATO_TARGETS.sentStdMin ? 8 : 0);

  aiScore -= Math.min(45, rawL1);
  aiScore -= Math.min(18, rawNames);
  aiScore -= Math.min(25, rawL2);
  aiScore -= Math.min(25, rawL3);
  if (nonWs > 300 && sentStd < TOMATO_TARGETS.sentStdMin) {
    aiScore -= 8;
  }
  aiScore = Math.max(0, Math.round(aiScore));

  let formatScore = 100;
  if (nonWs < TOMATO_TARGETS.nonWsMin) formatScore -= 28;
  else if (nonWs < TOMATO_TARGETS.nonWsIdealMin || nonWs > TOMATO_TARGETS.nonWsHardMax) formatScore -= 10;

  if (paraCount < TOMATO_TARGETS.parasMin && nonWs >= 1200) formatScore -= 15;
  if (avgPara > TOMATO_TARGETS.avgParaMax) formatScore -= 12;
  if (cpRatio > TOMATO_TARGETS.cpMax) formatScore -= 14;
  if (quotesPer10k < TOMATO_TARGETS.quotesPer10kMin && nonWs >= 600) formatScore -= 14;
  if (emDash > 0) formatScore -= Math.min(15, emDash * 5);
  if (longWalls.length > 0) formatScore -= Math.min(16, longWalls.length * 4);
  formatScore = Math.max(0, Math.round(formatScore));

  if (isEmpty) {
    aiScore = null;
    formatScore = null;
  }

  const statuses = {
    nonWs: nonWs >= TOMATO_TARGETS.nonWsIdealMin && nonWs <= TOMATO_TARGETS.nonWsIdealMax
      ? 'ok' : (nonWs >= TOMATO_TARGETS.nonWsMin && nonWs <= TOMATO_TARGETS.nonWsHardMax ? 'warn' : 'bad'),
    paras: paraCount >= TOMATO_TARGETS.parasMin && paraCount <= TOMATO_TARGETS.parasMax ? 'ok' : (paraCount >= 60 ? 'warn' : 'bad'),
    avgPara: avgPara >= TOMATO_TARGETS.avgParaMin && avgPara <= TOMATO_TARGETS.avgParaMax ? 'ok' : (avgPara <= 32 ? 'warn' : 'bad'),
    avgSent: avgSent >= TOMATO_TARGETS.avgSentMin && avgSent <= TOMATO_TARGETS.avgSentMax ? 'ok' : (avgSent <= 32 ? 'warn' : 'bad'),
    sentStd: sentStd >= TOMATO_TARGETS.sentStdMin ? 'ok' : 'warn',
    cpRatio: cpRatio >= TOMATO_TARGETS.cpMin && cpRatio <= TOMATO_TARGETS.cpMax ? 'ok' : (cpRatio <= 1.45 ? 'warn' : 'bad'),
    quotesPer10k: quotesPer10k >= TOMATO_TARGETS.quotesPer10kMin ? 'ok' : (quotesPer10k >= 80 ? 'warn' : 'bad'),
    emDash: emDash === 0 ? 'ok' : 'bad'
  };

  return {
    metrics: { nonWs, paraCount, avgPara, avgSent, sentStd, cpRatio, quotes, quotesPer10k, emDash },
    statuses,
    scores: { aiScore, formatScore, isEmpty, aiCapped, rawAiPenalty },
    issues: { l1Hits, nameHits, l2Hits, l3Hits, longWalls, totalCount: totalL1 + totalNames + totalL2 + totalL3 + longWalls.length },
    spans
  };
}

export function renderHighlightedHtml(rawText, spans) {
  const text = (rawText || '').replace(/\r\n/g, '\n');
  if (!text) return '<div class="empty-hint">正文为空，开始写作或使用右侧 AI 副导演生成。</div>';

  // Deduplicate & sort non-overlapping spans
  const sorted = [...spans].sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const clean = [];
  let cursor = 0;
  for (const s of sorted) {
    if (s.start >= cursor) {
      clean.push(s);
      cursor = s.end;
    }
  }

  let out = '';
  let pos = 0;
  for (const s of clean) {
    if (s.start > pos) {
      out += escapeHtml(text.slice(pos, s.start));
    }
    const cls = `hl-${s.level.toLowerCase()}`;
    const title = escapeHtml(`${s.label} — ${s.tip}`);
    out += `<mark class="${cls}" title="${title}">${escapeHtml(text.slice(s.start, s.end))}</mark>`;
    pos = s.end;
  }
  if (pos < text.length) {
    out += escapeHtml(text.slice(pos));
  }

  // Convert lines to visual paragraphs and flag long walls
  return out
    .split('\n')
    .map(line => {
      const plain = line.replace(/<[^>]+>/g, '').trim();
      if (!plain) return '';
      const isWall = !plain.startsWith('#') && plain.replace(/\s+/g, '').length > TOMATO_TARGETS.longWallChars;
      return `<p class="${isWall ? 'hl-wall' : ''}">${line}${isWall ? '<span class="wall-tag">超长文字墙</span>' : ''}</p>`;
    })
    .filter(Boolean)
    .join('');
}

export function renderTomatoMobilePreview(title, rawText) {
  const text = (rawText || '').replace(/\r\n/g, '\n');
  const paras = text
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 0 && !l.startsWith('#'));
  const htmlParas = paras.map(p => `<p>${escapeHtml(p)}</p>`).join('');
  return `
    <div class="phone-frame">
      <div class="phone-status"><span>9:41</span><span>番茄竖屏 375px 模拟</span><span>5G</span></div>
      <div class="phone-scroll">
        <h3 class="phone-ch-title">${escapeHtml(title || '未命名章节')}</h3>
        ${htmlParas || '<p class="empty-hint">暂无正文</p>'}
      </div>
    </div>
  `;
}
