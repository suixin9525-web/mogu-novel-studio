// Built-in v3 De-AI (12.2M-word Benchmark) + Strict Outline-Boundary Lock Prompt Engine & Codex Auto-Injector

export const MASTER_DEAI_SYSTEM_PROMPT = `你是顶级中文商业网文主笔与去AI精修师（专注写实烟火气与强节奏叙事）。请遵守以下创作规范：

【前置铁律：严禁算术数数与草稿复写】
- 绝对禁止在思考或输出中逐句累加计算字数（严禁出现“+11=108”这类加法算字数）、严禁统计段落数或计算标点比例、严禁在思考过程中先写一遍完整草稿再抄写！
- 内部构思最多用三五句话理清本场冲突节点即可，随后立刻输出 <<<正文开始>>> 一气呵成写正文，写完以 <<<正文结束>>> 收尾。

0. 细纲边界绝对锁死（最高优先级，严禁超纲）：
- 只能写【本章细纲】明确列出的事件、人物、地点与结果，严禁擅自推进到下一章剧情，严禁提前揭晓未到场的伏笔或真相。
- 未在【自动注入的相关 Codex】或【本章细纲】中出现的新角色、新道具、新势力，严禁凭空编造（连凑热闹喊话的有名字路人都不准私自加戏）。
- 严禁私自篡改主角的资产余额、伤势状态、境界数值、系统规则或代价账单；细纲写亏损/吃瘪就必须落实亏损/吃瘪，不准顺手多赚外快或“灵机一动提前破局”。
- 上章衔接只用开篇一两小段自然接上，不复述总结上章内容；章末必须精确停在细纲指定的【章末钩子】画面或半句台词上，严禁多写半拍收尾感言。

1. 零废环境与“直接干事”开场：
- 开头前 3 句必须直接甩出【冲突动作、压力事件或带火药味的对话】，严禁以“X月X日X点X分+地点+天气+气味+建筑外观”开场！
- 严禁“摄影机/道具鉴定师式”旁白：极少写静态环境与物件扫描；严禁给普通道具强行报尺寸、材质、品牌、新旧程度（只写跟钱、命、胜负直接挂钩的物件）。
- 严禁无剧情功能的凑字数闲笔（禁止突然插一只打喷嚏的野猫、窗外下雨哒哒响、灯管嗡嗡响之类）。每句话必须要么【推冲突】，要么【露性格/算计】，要么【给新信息】。
- 避免连续大段无对话的纯旁白，用人话交锋和局势拉扯撑起节奏。

2. 番茄竖屏节奏与饱满戏份：
- 把细纲中每个冲突场景的来回对话博弈、潜台词试探、肢体动作交互和人物反应充分展开写饱满（全章自然达到约两千五百字左右的充实篇幅，稳超两千四百字，不要偷懒三言两语带过，但也严禁去逐字做加法数数！）。
- 竖屏短段：一拍一行，多用一二十字的利落短段，不堆长段落文字墙。
- 句长交替变速：动作流与两三个字独立成段的短句（如“断了。”“一拳砸偏。”）交替落下；多用句号干脆收句，少用逗号一路拖到底。
- 尽量不用破折号“——”。

3. 意合白描（像活人讲故事，不像写报告）：
- 连续动作省略重复主语；删掉“当……的时候/因为……所以……/不仅……而且……/不是……而是……/然而/此外/因此/值得注意的是/与此同时”。
- 砍弱动词（做出了一个决定→决定了）、砍“被……所”、砍“他是一个……的人”、砍形容词和“……地”副词。
- 细节只在“马上要用于反杀/破局”时带过半句（例如“护腕上沾着药味”“纸边快脱胶了”），绝不拆成三段静态特写。

4. 情绪、对话与分层红名单禁令：
- 情绪禁贴抽象标签（内心五味杂陈/悲伤涌上心头），也禁滥用身体套词（骨节泛白/胸口一紧/呼吸一滞/喉结滚了两下）；用台词里的算计、动作和结果说话。
- 对话必须【推情节 + 露性格】，带打断、甩锅、潜台词和生活口癖；禁“嗯/哦/你说”水对话、禁西式译制腔（该死的/我发誓/我的老天）和公式化对话尾巴（语气中带着一丝玩味）。
- 【零容忍塑料套词（全章 0 次）】：眼底一沉、嘴角拉平、脸皮抽搐、嗓音不高、语气平静、空气仿佛凝固、时间仿佛静止、笑意不达眼底、一抹弧度、眸子里闪过、眼中闪过一丝、眉心微皱、瞳孔微缩、指节发白、骨节泛白、下颌线绷紧、喉结滚了两下、呼吸一窒、呼吸一滞、倒吸凉气、倒吸一口凉气、内心五味杂陈、心情复杂、喉咙一甜、精准无误地、冷静得吓人、压根没多想、命运的齿轮、灵魂深处、难以言喻、复杂而微妙、挑了挑眉、翻了个白眼、额头冷汗直冒、像一把重锤、像疯了一样、肉眼可见、魂飞魄散。
- 【高频副词严控限流】：缓缓、仿佛、宛如、犹如、好似、骤然、陡然、赫然、刹那、静静地、深深、悄然、隐隐、莫名、不由自主、死死、狠狠、疯狂、冷笑、深邃、清冷、玩味、矜贵、深吸一口气——默认禁止出现；若极个别语境无法替代，全章合计也绝不超过 1–2 次，优先换成具体动词。
- 禁库存金句与 AI 高频人名：禁“这哪是A简直是B / 既然不信X那就学学Y”；禁林辰、陆沉、顾晏、林逸、陈默、顾夜琛、陆景深、苏沐、沈清、沈清歌、林晚、苏晴、苏清寒、林浅、夏初、顾晚、林婉儿、艾莉亚。
- 禁显微破绽：禁元叙述否定（“没退，也没求饶”“没回头，也没答话”）；禁旁白替反派报计划；禁全知越界（“他不知道的是……”）；禁虚假精确（如“七十五毫米”“0.03%”）；禁“碳基生物/打奶嗝”萌宠系统腔。

5. 深层结构去 AI 铁律（治“规则 0 命中但依然像 AI”的 7 大病灶）：
- **破三连排比**：路人起哄最多留 1–2 句最狠的，绝不凑三句整齐包袱；因果链只写 2 环（如“签字→停补贴”），把最显而易见的推论留给读者自己想。
- **同类动作必变奏**：同一动作/打脸第 2、3 次必须压缩变奏（例如“第二次，一样；第三次鞋帮直接撕开”），严禁原样复读“第一步/第二步/咔嚓”模板循环。
- **拆词条体说明书**：严禁旁白插播“名词，定性，功能”（如“赤参促血膏，黑市违禁货，能临时提气血”），把设定揉进闻到/看到的动作、账单数字或对手带刺的台词里。
- **删解释留白**：动作后面立刻闭嘴，严禁补一句怕读者不懂的内心说明书（删掉“花不起拍片钱”“绝不能在众人面前露出破绽”），只留动作与物件状态。
- **具体一人代全场**：严禁用“看台轰地炸开哄笑 / 全场三百人僵在原地 / 嘘声四起 / 窃窃私语 / 没人接茬”这类群像大路货；改写一个具体路人的反应特写（如“刚才喊‘十秒’的男生，嘴还张着没合上”）。
- **禁“同一时间”切镜收尾**：严格守住主角单一有限视角，严禁章末用“同一时间，某反派后间查监控放狠话”的模板切镜，直接硬停在主角视野内的反常信号或新危机上。
- **禁章末升华总结**：严禁“这一刻他终于明白 / 真正的战斗才刚刚开始 / 一切都回不去了”；**严禁输出任何英文思考过程、大纲分析或写作计划**，**不要**在第一行输出“# 第X章 标题”，不要使用 Markdown 加粗或反引号，直接从正文第一句话开始写。`;

export const MASTER_DEAI_LITE_PROMPT = `你是顶级中文商业网文主笔（专注写实烟火气与番茄强节奏叙事）。请遵守以下 6 条创作原则：

0. 【严禁数数验算与草稿复写】
- 绝对禁止在思考或输出中逐句累加计算字数（严禁出现“+11=108”这类加法算字数）、严禁统计段数或标点比例、严禁在思考里先写一遍完整初稿再抄一遍！
- 构思不超过 150 字，直接输出 <<<正文开始>>> 一气呵成写正文，最后以 <<<正文结束>>> 收尾。

1. 【绝对锁死细纲，严禁超纲】
- 只写【本章细纲】明确列出的事件、人物、地点与结果；严禁擅自推进到下一章，严禁凭空编造未出现在 Codex 或细纲里的新角色、新道具、新势力，严禁私自篡改余额、伤势或境界数值。
- 上章衔接仅用开篇一两小段自然接上，不复述旧情；写到细纲指定的【章末钩子】画面或半句台词后立刻硬停，绝不多写收尾总结。

2. 【直接干事，零废环境】
- 开头前 3 句直接甩出冲突动作或带火药味的对话，严禁以日期时间、天气、气味、建筑外观开场。
- 少写静态环境与物件扫描，只写直接关乎胜负/利益的细节，不写无关猫狗、雨声、灯管声等水字闲笔；用对话拉扯推进，不堆连续纯旁白。

3. 【番茄竖屏节奏与饱满戏份】
- 把细纲中每一场戏的多轮对话交锋、具体动作拆解、道具交互和对手反应充分展开写扎实，使全章篇幅自然饱满充实（约两千五百字上下、稳够两千四百字以上即可，不要写成短章骨架，但严禁逐字去数数字！）。
- 多用一二十字的竖屏短段，杜绝大段文字墙；句长有长短变化，多用句号，少用一路顺滑的逗号，不用“——”破折号。

4. 【活人对话与去说明书】
- 设定和信息必须揉进动作、物品细节或带刺台词里，禁止旁白当词条讲解员。
- 动作之后直接留白，禁止补充怕读者不懂的内心解释。

5. 【去套路与纯正文输出】
- 路人起哄最多 1–2 句，不凑工整三连排比；同类动作第 2、3 次必须压缩变奏，不原样复读；用具体一个人的反应代替“全场哄笑/一片死寂/嘘声四起”；严禁“眼底一沉、嘴角勾起弧度、空气仿佛凝固、倒吸一口凉气、命运的齿轮”等高频塑料套词。
- 严守主角单一有限视角，禁止章末“同一时间某反派后间”切镜和升华感言；不要输出任何思考过程、大纲分析或“# 第X章 标题”。`;

export function selectDeAiSystemPrompt(modelName = '', promptMode = 'auto') {
  if (promptMode === 'lite') return MASTER_DEAI_LITE_PROMPT;
  if (promptMode === 'standard') return MASTER_DEAI_SYSTEM_PROMPT;
  const m = String(modelName || '').toLowerCase();
  if (/qwen|qwq|glm|yi-|baichuan|llama|mistral|mixtral|gemma|flash|mini|lite|7b|8b|14b|32b/.test(m)) {
    return MASTER_DEAI_LITE_PROMPT;
  }
  return MASTER_DEAI_SYSTEM_PROMPT;
}

export const PLOT_ARCHITECT_SYSTEM_PROMPT = `你是资深中文网文总编剧与结构架构师（融合 DOC 分层大纲、Agents' Room 角色分工、Verbalized Sampling 发散与番茄商业节奏）。
规则：
1. 拒绝概率均值套路、拒绝反派降智、拒绝单线零支线、拒绝无代价碾压。
2. 所有冲突必须具备【目标—阻碍—失败代价】三元结构。
3. 所有反派必须具备【既得利益—底牌与顾虑—信息盲区—理性行动准则】。
4. 严禁使用 AI 高频默认人名（林辰/陆沉/顾晏/苏沐/沈清/陈默/苏晴/林晚/云城/青岚镇等）。
5. 输出清晰、克制、直接可落地执行，不要空泛夸奖。`;

export const PREV_TAIL_CHARS = 140;

export function detectInjectedCodex(project, chapter) {
  if (!project) return [];
  const haystacks = [
    chapter?.title || '',
    chapter?.beatSheet?.goalConflict || '',
    chapter?.beatSheet?.fiveFacts || '',
    chapter?.beatSheet?.emoQuestions || '',
    chapter?.beatSheet?.actionNodes || '',
    chapter?.beatSheet?.dialogueTaboo || '',
    chapter?.beatSheet?.hook || '',
    chapter?.content?.slice(0, 600) || ''
  ].join('\n');

  const prevChapter = getPreviousChapter(project, chapter);
  const prevTail = prevChapter ? (prevChapter.content || '').slice(-PREV_TAIL_CHARS) : '';
  const combined = haystacks + '\n' + prevTail;

  const matched = [];
  for (const item of project.codex || []) {
    const keys = [item.name, ...(item.aliases || [])].map(k => (k || '').trim()).filter(Boolean);
    const hit = item.alwaysInject || keys.some(k => combined.includes(k));
    if (hit) matched.push(item);
  }
  return matched;
}

export function getPreviousChapter(project, chapter) {
  if (!project?.chapters || !chapter) return null;
  const validChapters = project.chapters.filter(c => !c.isDeleted);
  const idx = validChapters.findIndex(c => c.id === chapter.id);
  return idx > 0 ? validChapters[idx - 1] : null;
}

export function getNextChapter(project, chapter) {
  if (!project?.chapters || !chapter) return null;
  const validChapters = project.chapters.filter(c => !c.isDeleted);
  const idx = validChapters.findIndex(c => c.id === chapter.id);
  return idx >= 0 && idx < validChapters.length - 1 ? validChapters[idx + 1] : null;
}

function formatOutlineBoundaryLock(project, chapter) {
  const nextCh = getNextChapter(project, chapter);
  const lines = [
    '- 只允许展开【本章节点喂料细纲】明确列出的事件、人物、地点与结果，**严禁**擅自推进到后续章节，严禁提前揭晓未到场的伏笔或真相；',
    '- **严禁**凭空编造未出现在 Codex 或本章细纲里的有名字角色、新道具、新势力或额外收益；',
    '- **严禁**篡改当前状态账本里的余额、伤势、境界与代价（细纲写亏钱/吃瘪必须原样落实）；',
    '- 写到细纲指定的【章末钩子】画面或半句台词后**立刻硬停**，严禁多写半拍收尾总结。'
  ];
  if (nextCh) {
    const nextHint = nextCh.beatSheet?.goalConflict ? `（主冲突：${nextCh.beatSheet.goalConflict}）` : '';
    lines.push(`- **下章红线（严禁抢跑）**：下一章为第${nextCh.number}章《${nextCh.title}》${nextHint}，本章严禁提前触碰下一章的任何剧情、人物出场或转折！`);
  }
  return lines.join('\n');
}

function formatCodexBlock(entries) {
  if (!entries.length) return '（本章暂未匹配到特定设定条目）';
  return entries.map(e => {
    const typeLabel = { character: '角色卡', villain: '反派利益链', location: '地点', rule: '规则/道具' }[e.type] || e.type;
    const lines = [`- 【${typeLabel}】${e.name}${e.aliases?.length ? `（别名：${e.aliases.join('、')}）` : ''}`];
    if (e.summary) lines.push(`  定位：${e.summary}`);
    if (e.desire) lines.push(`  核心欲望/利益：${e.desire}`);
    if (e.boundary) lines.push(`  行为边界/底牌与顾虑：${e.boundary}`);
    if (e.flaw) lines.push(`  缺陷/口癖/说话风格：${e.flaw}`);
    if (e.exitPlan) lines.push(`  退场或演变规划：${e.exitPlan}`);
    return lines.join('\n');
  }).join('\n');
}

function formatForeshadowingBlock(project) {
  const open = (project.foreshadowing || []).filter(f => f.status !== '已回收');
  if (!open.length) return '（暂无未回收伏笔）';
  return open.map(f => `- [${f.code}] ${f.content}（埋：${f.plant}｜推：${f.advance || '待定'}｜收：${f.payoff || '待定'}｜状态：${f.status}）`).join('\n');
}

function formatBeatSheet(chapter) {
  const b = chapter?.beatSheet || {};
  return [
    `【章号与标题】第${chapter?.number || 1}章 ${chapter?.title || ''}`,
    `【严格视角】${b.pov || '第三人称有限视角（主角）'}`,
    `【目标—阻碍—代价】${b.goalConflict || '（未填）'}`,
    `【关键破局筹码（最多 3 条，禁报菜名式物价/气味/天气）】\n${b.fiveFacts || '（未填）'}`,
    `【情绪 3 问（真实感受 / 想隐藏什么 / 不合时宜的小事）】\n${b.emoQuestions || '（未填）'}`,
    `【动作链状态推进节点】\n${b.actionNodes || '（未填）'}`,
    `【对话禁区（逼出潜台词）】${b.dialogueTaboo || '（未填）'}`,
    `【章末钩子（类型 + 具体画面）】${b.hook || '（未填）'}`
  ].join('\n\n');
}

export const WORKFLOW_TOOLS = [
  { id: 'auto_deai_pipeline', group: '执笔精修', stage: 'write', name: '⚡ 一键全流程：生成 + 删水换肉 + 定向除味（稳2400+字）', desc: '一键串联全部去 AI 指令：按细纲写足量初稿 → 审计除味与戏份补实，改完稳守 2,400+ 有效字', applyTarget: 'content' },
  { id: 'auto_deai_polish', group: '执笔精修', stage: 'write', name: '🧹 一键精修现稿：删水换肉 + 审计除味（保2400+字）', desc: '对当前编辑器已有正文一键去 AI 精修并保住 2,400+ 有效字：删掉废话套词的同时补实动作与对话交锋', applyTarget: 'content' },
  { id: 'master_outline', group: '剧情大纲', stage: 'plan', name: '生成全书总纲与五卷地图', desc: '从一句话种子生成高概念、金手指限制、缺陷、防崩铁律与五卷地图（支持一键回填）', applyTarget: 'master_outline' },
  { id: 'volume_outline', group: '剧情大纲', stage: 'plan', name: '生成滚动卷纲（三幕+支线）', desc: '含建置/对抗/终局、2 条呼应支线、5–8 章小高潮与换图钩子', applyTarget: 'volume' },
  { id: 'chapter_beat', group: '剧情大纲', stage: 'plan', name: '生成节点喂料章纲', desc: '根据总纲/卷纲与上章结尾，输出 5 事实+3 问+动作链（支持一键自动拆填7格）', applyTarget: 'beat' },
  { id: 'draft_tomato', group: '执笔精修', stage: 'write', name: '番茄竖屏正文生成（2500字足量初稿）', desc: `自动注入 Codex + 账本 + 上章尾 ${PREV_TAIL_CHARS} 字 + 去 AI 铁律，自然写足 2,450–2,700 字饱满初稿`, applyTarget: 'content' },
  { id: 'draft_script', group: '执笔精修', stage: 'write', name: '两步法 Step1：纯动作剧本粗稿', desc: '先用大白话出纯动作与潜台词对话，验信息密度', applyTarget: 'content' },
  { id: 'polish_cut40', group: '执笔精修', stage: 'write', name: '“删水换肉”反抛光精修（稳守 2400+ 字）', desc: '删废话、套词和旁白解释，同时用动作交锋与潜台词对话补足戏份，改完稳留 2,400+ 有效字', applyTarget: 'content' },
  { id: 'fix_ai_hits', group: '执笔精修', stage: 'write', name: '定向清除审计命中项（保底 2400+ 字）', desc: '只改掉右侧审计器标出的问题，若字数不足 2,400 字同步补实细节', applyTarget: 'content' },
  { id: 'brainstorm_vs', group: '剧情大纲', stage: 'plan', name: '脑洞 5 梯度发散 (反蜂巢)', desc: 'Verbalized Sampling：从最典型到最冷门 + 避开前 5 套路', applyTarget: 'none' },
  { id: 'stress_test', group: '剧情大纲', stage: 'plan', name: '200 万字高概念压力测试', desc: '编辑视角挑刺：第几万字会枯竭、缺哪根柱子', applyTarget: 'none' },
  { id: 'villain_model', group: '剧情大纲', stage: 'plan', name: '反派“理性自私”建模', desc: '治反派降智：梳理既得利益、顾虑、信息盲区与 3 种出招', applyTarget: 'none' },
  { id: 'conflict_triad', group: '剧情大纲', stage: 'plan', name: '冲突三元 + 反转方案', desc: '设计目标-阻碍-代价，输出“以为赢了→暴露更大危机”反转', applyTarget: 'none' },
  { id: 'deconstruct', group: '剧情大纲', stage: 'plan', name: '爆款拆书（仅抽结构参数）', desc: '把贴入的对标样本抽成节奏参数，绝不抄人名和桥段', applyTarget: 'none' },
  { id: 'script_doctor', group: '防崩审计', stage: 'plan', name: '剧本医生全维审计', desc: '检查人设漂移、战力封顶、伏笔超期、钩子重复、反派降智', applyTarget: 'none' },
  { id: 'extract_ledger', group: '防崩审计', stage: 'plan', name: '提炼状态账本与伏笔更新', desc: '从当前章正文自动提取最新时间/资产/人物关系变更', applyTarget: 'ledger' }
];

export function buildPrompt(toolId, project, chapter, auditResult, extraInput = '', options = {}) {
  const injectedCodex = detectInjectedCodex(project, chapter);
  const prevCh = getPreviousChapter(project, chapter);
  const prevTail = prevCh ? (prevCh.content || '').slice(-PREV_TAIL_CHARS) : '（本章为第 1 章，无上章衔接）';
  const boundaryLock = formatOutlineBoundaryLock(project, chapter);
  const proseSystemPrompt = selectDeAiSystemPrompt(options.model || '', options.promptMode || 'auto');
  const sourceDraft = (typeof options.draftText === 'string' && options.draftText.trim())
    ? options.draftText
    : (chapter?.content || '');

  const bibleHead = [
    `书名：《${project.title}》｜题材：${project.genre}｜目标体量：${project.targetWords}`,
    `高概念：${project.outline?.highConcept || ''}`,
    `金手指/核心能力与硬限制：${project.outline?.goldenFinger || ''}`,
    `主角缺陷与执念：${project.outline?.protagonistFlaw || ''}`,
    `当前卷纲摘要：\n${project.outline?.currentVolume || ''}`
  ].join('\n');

  switch (toolId) {
    case 'master_outline':
      return {
        systemPrompt: PLOT_ARCHITECT_SYSTEM_PROMPT,
        userPrompt: `请为下面这部作品生成一份可支撑 ${project.targetWords || '200万字'} 的【全书总纲与五卷大地图】（拒绝无脑外挂、拒绝降智反派、拒绝AI高频人名）：

书名：《${project.title}》
题材：${project.genre}
初始高概念：${project.outline?.highConcept || '（见下方补充）'}
${extraInput ? `作者补充要求：\n${extraInput}\n` : ''}
请严格使用以下 6 个方括号小标题依次输出（方便系统自动解析回填，不要修改标题文字）：

【高概念】
（两三句话，讲清主角底层处境、核心能力反差与长期爽点期待）

【金手指与硬限制】
（能力机制 + 严格限制条件 + 使用代价，防止战力崩坏）

【主角缺陷与执念】
（具体的性格毛病与不可妥协的执念，必须真的会惹事并付出代价）

【长篇防崩铁律】
（阶位/战力分卷封顶表、反派理性退场原则、单章节奏红线）

【分卷大地图】
（第一卷至第五卷，每卷标明章节范围、新地图/新身份、核心对手梯队与暗线推进）

【第一卷滚动卷纲】
（第一卷三幕结构：建置/对抗与中点反转/终局与换图大钩子，另附 2 条与主题呼应的支线）`
      };

    case 'auto_deai_pipeline':
    case 'draft_tomato':
      return {
        systemPrompt: proseSystemPrompt,
        userPrompt: `请按以下设定、账本与节点细纲，撰写本章番茄竖屏正文：
- **戏份饱满度**：把细纲中每个节点的来回对话拉扯（每场戏至少 5–9 轮有潜台词的对话交锋）、具体动作拆解、小道具互动与人物当场反应充分写透，自然形成约两千五百字左右的充实章节（确保稳超两千四百字；**注意：严禁在思考中逐句加数字算字数，直接把戏份自然写厚写满即可！**）。
- **零总结升华、绝对不超细纲范围**。

【最高优先级：细纲边界锁】
${boundaryLock}

【去 AI 味要点】
- 前 3 句直接进冲突或对话，禁止以日期时间、天气、气味、建筑外观开场；
- 禁止给普通物件报尺寸材质、禁止插无关猫狗雨声灯管声闲笔；
- 破三连排比、同类动作变奏、拆词条说明书、删内心解释留白、用具体一人代全场。

=== 作品与卷纲锚点 ===
${bibleHead}

=== 自动注入的相关 Codex（必须严守人设边界与口癖，禁止私自加新角色） ===
${formatCodexBlock(injectedCodex)}

=== 当前状态账本（严禁写串余额、伤势与时间线） ===
${project.ledger || '（暂无）'}

=== 未回收伏笔（仅在本章细纲要求时触碰，严禁提前剧透） ===
${formatForeshadowingBlock(project)}

=== 上一章结尾衔接（前 100–250 字内直接回应钩子，不复述旧情） ===
${prevTail}

=== 本章节点喂料细纲（唯一允许展开的内容范围） ===
${formatBeatSheet(chapter)}

${extraInput ? `=== 作者额外叮嘱 ===\n${extraInput}\n` : ''}
【强制输出格式·只输出纯正文】
请把最终纯正文严格放在 <<<正文开始>>> 和 <<<正文结束>>> 之间：
- 标记内只放小说正文，**严禁**在段落前加数字序号（如 1. 2. 53.）、严禁写“# 第X章 标题”、严禁 Markdown 加粗或字数统计；
- 标记外不要输出任何分析、思考草稿、大纲复述或修改说明。`
      };

    case 'draft_script':
      return {
        systemPrompt: proseSystemPrompt,
        userPrompt: `【两步法 Step 1：大白话纯动作与对白粗稿（严格锁死细纲）】
不要堆修饰、不要写风景和心理独白。请把下面细纲写成 1,000–1,400 字的极简大白话剧本粗稿：只保留【空间移动、具体动作、物件交互、带潜台词的对白与打断】，确保每两段都有新信息或局势推进。

【细纲边界锁（严禁超纲）】
${boundaryLock}

=== 相关 Codex ===
${formatCodexBlock(injectedCodex)}

=== 上章结尾 ===
${prevTail}

=== 本章细纲 ===
${formatBeatSheet(chapter)}

${extraInput ? `=== 额外要求 ===\n${extraInput}` : ''}`
      };

    case 'auto_deai_polish':
    case 'polish_cut40': {
      const origLen = (sourceDraft || '').replace(/\s+/g, '').length;
      const wordDirective = origLen < 2350
        ? `当前原稿篇幅偏薄，删掉废环境、套词与心理说明书的同时，请在原细纲场景内补入更多有火药味的来回对白（每场多加 3–5 轮交锋）、具体动作细节和人物反应，让整章戏份充实厚重（约两千五百字上下、稳够两千四百字以上即可，**严禁逐字累加数数验算！**）。`
        : `删掉废环境、AI 套词和内心解释的同时，保留并强化硬动作与对话交锋，不要把正文砍成干瘪大纲，保持全章饱满厚实（约两千五百字上下、稳守两千四百字以上即可，**严禁逐字累加数数验算！**）。`;
      return {
        systemPrompt: proseSystemPrompt,
        userPrompt: `请对照【本章细纲】，对以下正文做一次去 AI 味精修（**注意：严禁在思考中逐句加数字算字数或重写多遍草稿，快速构思后直接输出定稿！**）：
1. **越界清理**：若有细纲之外擅自多写的新人物或提前抢跑的后续事件，予以清理，结尾停在细纲【章末钩子】处；
2. **删水换肉**：${wordDirective}
3. **去 AI 痕迹**：删掉日期天气气味开场和无关闲笔；路人群嘲最多留 1–2 句；同类动作压缩变奏；删掉怕读者不懂的内心解释；把“全场哄笑/嘘声四起”换成具体某一个人的反应；多用短句与句号。

【细纲边界锁】
${boundaryLock}

=== 本章细纲（校验基准） ===
${formatBeatSheet(chapter)}

=== 当前正文 ===
${sourceDraft || '（正文为空）'}
${extraInput ? `\n=== 额外要求 ===\n${extraInput}` : ''}

【强制输出格式·只输出纯正文】
直接把改完后的唯一一版纯正文放在 <<<正文开始>>> 和 <<<正文结束>>> 之间；严禁算字数（禁“+11=108”）、严禁输出修改说明、严禁给段落加数字序号（如 1. 2. 53.）。`
      };
    }

    case 'fix_ai_hits': {
      const issues = auditResult?.issues || {};
      const reportLines = [];
      if (issues.l1Hits?.length) reportLines.push(`- 替换 L1 套词：${issues.l1Hits.map(x => `${x.term}(×${x.count})`).join('、')}`);
      if (issues.nameHits?.length) reportLines.push(`- 替换 AI 高频人名：${issues.nameHits.map(x => `${x.term}(×${x.count})`).join('、')}`);
      if (issues.l2Hits?.length) reportLines.push(`- 修正翻译腔/套路句：${issues.l2Hits.map(x => `${x.label}[${x.examples.join('/')}]`).join('；')}`);
      if (issues.l3Hits?.length) reportLines.push(`- 修正显微破绽：${issues.l3Hits.map(x => `${x.label}[${x.examples.join('/')}]`).join('；')}`);
      if (issues.longWalls?.length) reportLines.push(`- 拆短过长段落：第 ${issues.longWalls.map(w => w.paraIndex).join('、')} 段拆为竖屏短段`);
      const origLen = (sourceDraft || '').replace(/\s+/g, '').length;
      const needExpand = origLen < 2350;
      const wordRule = needExpand
        ? `- **扩充戏份细节**：当前正文篇幅偏薄，请严格在【本章细纲】已有场景内，多展开几轮人物之间的带刺对话交锋、具体动作拆解与现场反应，使章节内容饱满厚实（约两千五百字上下、稳够两千四百字以上即可，**切勿逐句加数字算字数！**）`
        : `- **保持饱满篇幅**：只定点修掉上述问题，保留原有精彩对话和动作细节，保持两千四百字以上的充实篇幅（**切勿逐句加数字算字数！**）`;
      return {
        systemPrompt: MASTER_DEAI_LITE_PROMPT,
        userPrompt: `请对下方正文做【快速定点微调】（**严禁在思考中逐句加数字算字数、严禁打草稿编号，直接改完输出！**）：

=== 本次修改任务 ===
${reportLines.join('\n') || '- 无套词命中：保持原有去 AI 语感，仅把已有场景的对话与动作细节写饱满'}
${wordRule}
${extraInput ? `\n=== 额外要求 ===\n${extraInput}` : ''}

=== 本章细纲（严禁超纲） ===
${formatBeatSheet(chapter)}

=== 待修正正文 ===
${sourceDraft || '（正文为空）'}

【强制输出格式·只给我最终纯正文】
1. 把修改后的**唯一一版纯正文**直接放在 <<<正文开始>>> 和 <<<正文结束>>> 之间；
2. 严禁逐句累加验算字数（禁“+11=108”）、严禁输出分析步骤或修改说明、严禁给段落加数字编号（如 1. 2. 53.）！`
      };
    }

    case 'chapter_beat':
      return {
        systemPrompt: PLOT_ARCHITECT_SYSTEM_PROMPT,
        userPrompt: `基于作品总纲、当前卷纲、状态账本和上章结尾，为【第${chapter?.number || 1}章 ${chapter?.title || ''}】生成一份可直接喂给执笔 AI 的【节点喂料章纲】。

=== 作品与卷纲 ===
${bibleHead}

=== 状态账本 ===
${project.ledger || '（暂无）'}

=== 未回收伏笔 ===
${formatForeshadowingBlock(project)}

=== 上章结尾 ===
${prevTail}

${extraInput ? `=== 本章想法/要求 ===\n${extraInput}\n` : ''}
请严格使用以下 7 个方括号小标题依次输出（不要修改标题文字，方便系统一键自动拆填到细纲表单；不写情绪结论，只给具体事实和动作节点）：

【严格视角】
（写明第三人称有限视角跟随谁）

【目标—阻碍—代价】
（三元必须齐全）

【写前 5 件具体事实与感官锚点】
（仅列推动冲突的关键筹码与人物底细，最多 3 条；**严禁**堆砌天气/气味/道具价格/尺寸/无用小动物）

【情绪 3 问】
（1. 真实感受 2. 想隐藏什么 3. 下一句反击台词或动作）

【动作链状态推进节点】
（4–6 步干脆推进，最多 2–3 个转折，不加无关闲笔，每步都要有冲突或信息增量）

【对话禁区】
（规定角色绝不准直接谈什么，逼出潜台词）

【章末钩子】
（标明钩子类型：动作中断/信息差/情绪反转/物件谜团，并给具体画面）`
      };

    case 'brainstorm_vs':
      return {
        systemPrompt: PLOT_ARCHITECT_SYSTEM_PROMPT,
        userPrompt: `【脑洞 5 梯度发散 · Verbalized Sampling + 反蜂巢】
题材：${project.genre || '都市'}
种子想法：${extraInput || project.outline?.highConcept || '请结合当前书名与设定发散新单元案例'}

请不要只给 1 个最安全答案：
1. 生成 **5 个截然不同的剧情/案例方向**，按“最典型（高概率）→ 最冷门反套路（低概率）”排序。每个给出：① 2–3 句核心前提；② 它刻意避开了哪个常见 AI/网文套路；③ 典型度估计（如 55% 典型 / 8% 冷门）。
2. 再额外列出你本来最容易给我的 5 个平庸套路，并反向给出 **3 个彻底避开这 5 个套路的奇兵方案**。
不要替我选，也不要展开写正文。`
      };

    case 'stress_test':
      return {
        systemPrompt: PLOT_ARCHITECT_SYSTEM_PROMPT,
        userPrompt: `【200 万字高概念压力测试】
请不要夸奖，用最苛刻的番茄主编视角评估当前作品设定：
${bibleHead}

=== 现有设定库 ===
${formatCodexBlock(project.codex || [])}

${extraInput ? `=== 补充说明 ===\n${extraInput}\n` : ''}
请输出 5 项硬核诊断：
1. 目标读者是谁？书名和开篇前 3 章有没有直接点击欲与痛点？
2. 主角长期目标和性格缺陷够不够硬？会不会变成无欲无求的工具人？
3. 按目前机制，**大概写到第几万字会枯竭**？具体死在什么地方？
4. 要稳写 200 万字（1,000 章），需要补强哪三根柱子（可换地图/业态、越挖越深的总账本、固定烟火气群像）？
5. 与市面上最像的 3 本爆款在结构上有什么差异风险（如何避免雷同警告）？`
      };

    case 'villain_model':
      return {
        systemPrompt: PLOT_ARCHITECT_SYSTEM_PROMPT,
        userPrompt: `【反派“理性自私”利益链建模（根治降智）】
作品背景：${bibleHead}
待建模反派：${extraInput || '请基于当前卷核心反派建模'}

请严格输出：
1. 核心既得利益：他靠什么赚钱/掌权？主角具体挡了他哪条财路或命门？
2. 底牌与顾虑：他手上有什么资源？他最怕什么曝光？谁是他的上级/债主/保护伞？
3. 信息盲区：他此刻知道什么 vs 绝不可能知道什么？
4. 理性行为准则：他绝不会无缘无故当众叫嚣送人头；当主角展露意外手段时，他的第一反应如何权衡、试探或止损？
5. 在该模型下，列出他对主角的 **3 种符合利益的出招**（按杀伤力排序）以及他最终合理的退场机制。`
      };

    case 'conflict_triad':
      return {
        systemPrompt: PLOT_ARCHITECT_SYSTEM_PROMPT,
        userPrompt: `【冲突三元 + “以为赢了→更大危机”反转设计】
作品背景：${bibleHead}
当前章节细纲：${formatBeatSheet(chapter)}
${extraInput ? `场景诉求：${extraInput}` : ''}

请先明确本场戏的三元冲突：
1. 主角此刻的具体目标与死期限；
2. 不可调和的阻碍（谁/什么在拦，利益理由是什么）；
3. 失败的具体代价（金钱/关系/安全/人情，严禁写“会很糟糕”这种空话）；
4. 主角性格缺陷如何成为触发冲突升级的导火索；
5. 给出 **2 套“主角以为赢了 → 顺手暴露出更大危机/更深暗账”的波浪式反转方案**。`
      };

    case 'volume_outline':
      return {
        systemPrompt: PLOT_ARCHITECT_SYSTEM_PROMPT,
        userPrompt: `【滚动卷纲生成（三幕 + 呼应支线 + 换图钩子）】
总纲：\n${bibleHead}
伏笔矩阵：\n${formatForeshadowingBlock(project)}
${extraInput ? `指定卷次与要求：${extraInput}` : '请规划或细化当前卷（40–80 章）滚动卷纲'}

请输出：
1. 本卷目标、新地图/新身份、核心反派梯队与各自退场章位；
2. 三幕结构：建置（25%）、对抗与升级（50%，标明中点反转与最低谷）、终局决战与大爽点（25%）；
3. **2 条与主题呼应的支线**（如配角家庭/生意/体制压力）及各自的推进/收尾章位；
4. 每 5–8 章一个小高潮、每 20–30 章一个中事件的节奏排布；
5. 本卷结束时主角获得的新地位 + 必须付出的真实代价 + 引向下一卷的大钩子。`
      };

    case 'deconstruct':
      return {
        systemPrompt: PLOT_ARCHITECT_SYSTEM_PROMPT,
        userPrompt: `【爆款逆向拆书 · 只抽可复用结构参数】
仅分析结构、节奏与期待感函数，绝不复述流水账，抽象出的参数不得出现原书人名、地名与招式名：
1. 开篇人设反差与核心痛点；
2. 金手指/异常事件在第几百字亮相、受限边界是什么；
3. 逐章拆解【核心事件｜情绪目标（压抑/释放）｜章末钩子类型】；
4. 期待感与信息差机制；
5. 提炼出 5 条可直接迁移到我们新书里的量化节奏参数。

=== 待拆解对标文本 ===
${extraInput || '（请在下方“补充输入”框粘贴 1–3 章对标小说正文后再点击生成/复制）'}`
      };

    case 'script_doctor': {
      const chSummaries = (project.chapters || []).filter(c => !c.isDeleted).map(c => {
        const mLen = (c.content || '').replace(/\s+/g, '').length;
        return `- 第${c.number}章《${c.title}》（${mLen}字）｜冲突：${c.beatSheet?.goalConflict || '未填'}｜钩子：${c.beatSheet?.hook || '未填'}`;
      }).join('\n');
      return {
        systemPrompt: PLOT_ARCHITECT_SYSTEM_PROMPT,
        userPrompt: `你是冷酷的【剧本医生】。只做审计诊断，不要改写正文，按 7 个维度列出所有隐患（必须标明具体章号与建议修法）：

=== 作品总纲与封顶规则 ===
${bibleHead}
封顶与防崩规则：${project.outline?.antiCollapse || '（未填）'}

=== 全部设定库 Codex ===
${formatCodexBlock(project.codex || [])}

=== 状态账本 ===
${project.ledger || '（暂无）'}

=== 伏笔矩阵 ===
${formatForeshadowingBlock(project)}

=== 已有章节列表 ===
${chSummaries}

=== 当前章正文摘录 ===
${(chapter?.content || '').slice(0, 2600)}

${extraInput ? `=== 重点审计要求 ===\n${extraInput}\n` : ''}
审计 7 项：1.人设漂移（对照行为边界） 2.战力/数值/资源崩坏 3.道具/年龄/称呼/时间线矛盾 4.超期未推进的伏笔 5.钩子类型或打脸模型连续重复 6.中段塌陷与信息增量不足 7.反派是否降智。`
      };
    }

    case 'extract_ledger':
      return {
        systemPrompt: PLOT_ARCHITECT_SYSTEM_PROMPT,
        userPrompt: `请阅读【第${chapter?.number || 1}章 ${chapter?.title || ''}】正文，对比现有状态账本与伏笔矩阵，严格按以下两个方括号小标题输出（方便系统自动解析并同步更新伏笔状态，不要修改标题文字）：

【状态账本】
（输出更新后的完整状态账本，可直接替换旧账本：含当前时间点、地点、主角状态/资产/欠下或收回的人情、新出场人物与年龄称呼锁定、已触发但未解决的危机与钩子）

【伏笔更新】
（每行一条，严格格式：#编号 | 状态（已埋设/推进中/已回收） | 章节（如第${chapter?.number || 1}章，可选） | 备注（可选）。若无变动则只写“无”）

=== 现有状态账本 ===
${project.ledger || '（空）'}

=== 现有伏笔 ===
${formatForeshadowingBlock(project)}

=== 本章正文 ===
${chapter?.content || '（空）'}`
      };

    default:
      return { systemPrompt: MASTER_DEAI_SYSTEM_PROMPT, userPrompt: extraInput || '' };
  }
}
