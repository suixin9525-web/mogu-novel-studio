// Core v2 De-AI & Tomato Vertical-Scroll Rulebook

export const TOMATO_TARGETS = {
  nonWsMin: 2250,
  nonWsIdealMin: 2400,
  nonWsIdealMax: 2700,
  nonWsHardMax: 3000,
  parasMin: 95,
  parasMax: 180,
  avgParaMin: 14,
  avgParaMax: 25,
  avgSentMin: 13,
  avgSentMax: 26,
  sentStdMin: 6.0,
  cpMin: 0.6,
  cpMax: 1.15,
  quotesPer10kMin: 105,
  emDashMax: 0,
  longWallChars: 95
};

export const L1_BANNED_TERMS = [
  '缓缓', '仿佛', '宛如', '犹如', '好似',
  '静静地', '深深', '悄然', '隐隐',
  '莫名', '不由自主', '赫然', '陡然', '骤然', '刹那',
  '死死', '狠狠', '疯狂', '冷笑', '深邃', '清冷', '玩味', '矜贵', '美强惨',
  '嘴角勾起', '一抹弧度', '笑意不达眼底', '眸子里闪过', '眼中闪过一丝', '瞳孔微缩', '眉心微皱',
  '骨节泛白', '指节发白', '指节因用力而发白', '指甲陷入掌心', '下颌线绷紧',
  '空气仿佛凝固', '时间仿佛静止', '呼吸一窒', '呼吸一滞', '倒吸一口凉气', '倒吸凉气',
  '内心五味杂陈', '心情复杂', '喉咙一甜', '肉眼可见', '深吸一口气',
  '挑了挑眉', '翻了个白眼', '额头冷汗直冒', '喉结滚了两下', '魂飞魄散', '惊疑不定',
  '眼底一沉', '嘴角拉平', '脸皮抽搐', '嗓音不高', '语气平静',
  '精准无误地', '冷静得吓人', '压根没多想', '货真价实',
  '命运的齿轮', '灵魂深处', '难以言喻', '说不清道不明', '波澜壮阔', '复杂而微妙', '冰冷而坚硬',
  '像一把重锤', '铁箍般', '砂纸磨过', '像刀子一样锋利', '月色如水', '夜色如墨',
  '像疯了一样'
];

export const AI_NAME_BLACKLIST = [
  '林辰', '陆沉', '顾晏', '林逸', '陈默', '顾夜琛', '陆景深',
  '苏沐', '沈清', '沈清歌', '林晚', '苏晴', '苏清寒', '林浅', '夏初', '顾晚', '林婉儿', '艾莉亚',
  'Elara', 'Kael', 'Voss', 'Vance'
];

export const L2_TRANSLATIONESE_PATTERNS = [
  { id: 'weak-verb', label: '欧化弱动词+名词', regex: /(做出|作出)了?一[个项份][^，。！？\n]{1,6}|进行了?一[番次场][^，。！？\n]{1,6}/g, tip: '改成直白动词，如“做出了一个决定”→“决定了”' },
  { id: 'not-but', label: '负平行“不是…而是…”', regex: /不是[^，。！？\n]{1,16}[，,]而是|并非[^，。！？\n]{1,16}[，,]而是|不仅[^，。！？\n]{1,16}[，,]?(而且|更)|与其说[^，。！？\n]{1,14}[，,]不如说/g, tip: '删掉逻辑脚手架，用画面并置代替' },
  { id: 'slogan-is', label: '口号句“这哪是…简直是…”', regex: /这哪是[^，。！？\n]{1,14}[，,]这?简直是|既然不信[^，。！？\n]{1,10}[，,]那就/g, tip: '删掉俏皮口号，用短话或动作给压迫感' },
  { id: 'officialese', label: '公文过渡词', regex: /然而[，,]|此外[，,]|因此[，,]|值得注意的是|不可否认的是|与此同时[，,]|事实上[，,]|综上所述/g, tip: '小说里删掉报告过渡词，直接切场景或动作' },
  { id: 'passive-bei', label: '欧化“被…所”', regex: /被[^，。！？\n]{1,10}所/g, tip: '改回中文主动语态或“把”字句' },
  { id: 'is-a-person', label: '英式判断句“是一个…的人”', regex: /[他她]是一个[^，。！？\n]{2,18}的人/g, tip: '别用判断句贴标签，用具体动作或物件表现' },
  { id: 'dub-dialogue', label: '西式译制片口吻', regex: /该死的|哦[，,]我的老天|你这个混蛋|我发誓/g, tip: '换成地道中文市井口语' },
  { id: 'dialogue-tail', label: '公式化对话尾巴', regex: /语气中?带着一丝|声音低沉而富有磁性|带着几分玩味/g, tip: '砍掉修饰尾巴，用台词本身和动作表现语气' },
  { id: 'crowd-cliche', label: '群像大路货（爆/炸/轰/僵）', regex: /看台[^，。！？\n]{0,8}(轰地炸开|炸开一片哄笑|又是一阵起哄|嘘声四起)|全[场馆][^，。！？\n]{0,8}(僵在原地|鸦雀无声|死寂|哄笑)|爆出[^，。！？\n]{0,6}哄笑|哄笑一刀切停|窃窃私语|没人接茬/g, tip: '用一个具体路人的反应特写代替“全场/看台”群像套词' },
  { id: 'codex-inline', label: '旁白词条体说明书', regex: /[，,]\s*(黑市违禁|黑市才有的|违禁货|专门用来)[^，。！？\n]{0,14}(能|可以|用来)[^，。！？\n]{2,14}/g, tip: '别让旁白当讲解员，拆进感官细节或对手带刺台词里' }
];

export const L3_MICRO_PATTERNS = [
  { id: 'meta-negation', label: '元叙述否定（没…也没…）', regex: /没[^，。！？\n]{1,12}[，,]也没[^，。！？\n]{1,14}/g, tip: '别跟套路撇清关系，直接写角色当下做了什么' },
  { id: 'exact-decimal', label: '强迫症精确小数', regex: /\d+\.\d+%/g, tip: '非专业台账场景请糙化，如“百分之一出头”“大半”' },
  { id: 'summary-ending', label: '章末强行升华/总结', regex: /这一刻[，,]?[他她][^，。！？\n]{0,6}(终于)?明白|真正[^，。！？\n]{0,8}才刚刚开始|一切都回不去了|经过这件事/g, tip: '严禁总结升华，硬停在动作、半句话或钩子上' },
  { id: 'narrator-plan', label: '旁白替反派报计划', regex: /打算先[^，。！？\n]{2,14}|心中暗想|他不知道的是/g, tip: '直接写动作，不泄露天机也不报计划' },
  { id: 'over-explain', label: '解释型内心戏（说明书）', regex: /绝不能在[^，。！？\n]{1,10}面前露出|绝不能露出[^，。！？\n]{1,10}破绽|花不起|省下医药费|省了拍片钱|半步不能迈/g, tip: '写完动作就闭嘴，删掉怕读者不懂的内心解释，留白更像真人' },
  { id: 'same-time-cut', label: '上帝视角切镜收尾', regex: /(?:^|\n)\s*(同一时间|与此同时|另一边)[，,]/g, tip: '严禁“同一时间，某处后间”切镜拉反派放狠话，守住单一有限视角' },
  { id: 'pet-system', label: 'AI 萌宠系统腔', regex: /碳基生物|打奶嗝|开机变砖|恒星炉|卧槽！+/g, tip: '剥离科幻高武拼盘与直播系口癖' }
];

export const FIVE_DIM_CHECKLIST = [
  { id: 'info-new', name: '新信息', desc: '是否透露了读者此前不知道的具体事实、价格、物件或破绽？' },
  { id: 'info-char', name: '人物信息', desc: '是否暴露了角色的新侧面、口癖、私心、缺陷或算计？' },
  { id: 'info-emo', name: '情绪信息', desc: '情绪是否有前文来处、错位小动作或后续代价（非贴标签）？' },
  { id: 'info-plot', name: '剧情信息', desc: '是否改变了事件走向、空间位置或敌我信息差？' },
  { id: 'info-world', name: '世界信息', desc: '是否让读者理解了新的规则、成本、利益链或运行逻辑？' }
];

export const BLIND_READ_QUESTIONS = [
  '这一章是不是只装了 1 个核心冲突 + 最多 2–3 个转折，留了闲笔与呼吸位？',
  '删掉 70% 形容词和“……地”副词后，动作和物件是不是更狠更干净？',
  '捂住人名，能不能分清谁在说话？有没有“全员段子手”或“审计员问答”？',
  '有没有元叙述否定（没…也没…）、两句拆开亮道具、旁白报计划或全知越界？',
  '把这一章念出声，有没有卡壳、端着、绕舌、不像活人说话的句子？',
  '结尾是不是硬停在动作/话头/悬念上（蔡格尼克效应），没有偷偷总结升华？'
];

export const API_PRESETS = {
  deepseek: {
    name: 'DeepSeek (OpenAI兼容)',
    provider: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    planModel: 'deepseek-reasoner',
    writeModel: 'deepseek-chat',
    models: [
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner / R1（大纲与逻辑推理）' },
      { id: 'deepseek-chat', label: 'DeepSeek Chat / V3（正文执笔推荐）' }
    ]
  },
  openrouter: {
    name: 'OpenRouter (可切 Claude/Gemini/GPT)',
    provider: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    planModel: 'google/gemini-2.5-pro',
    writeModel: 'anthropic/claude-sonnet-4',
    models: [
      { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4（文笔/去AI味推荐）' },
      { id: 'anthropic/claude-3.7-sonnet', label: 'Claude 3.7 Sonnet' },
      { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro（长上下文/规划推荐）' },
      { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash（高速性价比）' },
      { id: 'openai/gpt-4.1', label: 'GPT-4.1' },
      { id: 'deepseek/deepseek-r1', label: 'DeepSeek R1' },
      { id: 'deepseek/deepseek-chat-v3-0324', label: 'DeepSeek V3' }
    ]
  },
  gemini: {
    name: 'Google Gemini (原生 REST)',
    provider: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    planModel: 'gemini-4-neon',
    writeModel: 'gemini-4-neon',
    models: [
      { id: 'gemini-4-neon', label: 'Gemini 4 Neon（旗舰推荐）' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro（长篇大纲/推理）' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash（均衡极速）' },
      { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite（低成本极速）' },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' }
    ]
  },
  anthropic: {
    name: 'Anthropic Claude (原生 API)',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    planModel: 'claude-sonnet-4-20250514',
    writeModel: 'claude-sonnet-4-20250514',
    models: [
      { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4（推荐）' },
      { id: 'claude-opus-4-20250514', label: 'Claude Opus 4（顶级旗舰）' },
      { id: 'claude-3-7-sonnet-20250219', label: 'Claude 3.7 Sonnet' },
      { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku（高速）' }
    ]
  },
  openai: {
    name: 'OpenAI / 兼容中转站',
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    planModel: 'gpt-4.1',
    writeModel: 'gpt-4.1',
    models: [
      { id: 'gpt-4.1', label: 'GPT-4.1（推荐）' },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini（性价比）' },
      { id: 'gpt-4o', label: 'GPT-4o' },
      { id: 'o3-mini', label: 'o3-mini（深度推理）' },
      { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4（中转常用）' },
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro（中转常用）' },
      { id: 'deepseek-chat', label: 'DeepSeek Chat（中转常用）' }
    ]
  },
  ollama: {
    name: '本地 Ollama (免 Key)',
    provider: 'openai',
    baseUrl: 'http://localhost:11434/v1',
    planModel: 'qwen2.5:14b',
    writeModel: 'qwen2.5:14b',
    models: [
      { id: 'qwen2.5:14b', label: 'Qwen 2.5 14B（中文推荐）' },
      { id: 'qwen2.5:32b', label: 'Qwen 2.5 32B' },
      { id: 'qwen3:14b', label: 'Qwen 3 14B' },
      { id: 'deepseek-r1:14b', label: 'DeepSeek R1 14B' },
      { id: 'llama3.1:8b', label: 'Llama 3.1 8B' }
    ]
  }
};
