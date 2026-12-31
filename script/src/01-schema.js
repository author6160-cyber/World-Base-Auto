  const SCHEMA_VER = 2;
  const CAT_DEFS = [
    { name: '世界规则', fields: [ { k: '适用范围', req: true, t: 'line' }, { k: '规则内容', req: true, t: 'text' } ] },
    { name: '地理环境', tree: true, fields: [ { k: '位置', t: 'line' }, { k: '介绍', req: true, t: 'text' } ] },
    { name: '律法制度', fields: [ { k: '内容', req: true, t: 'text' }, { k: '适用范围', req: true, t: 'line' } ] },
    { name: '势力组织', subs: ['国家', '政府机构', '军队', '协会', '宗门帮派', '教会', '家族', '公司', '学校', '医院', '基金会', '俱乐部', '其他'], defaultSub: '其他', fields: [
      { k: '介绍', req: true, t: 'text' }, { k: '位置', t: 'rel', rel: 'place', agg: true },
      { k: '主要成员', t: 'rel', rel: 'member', agg: true } ] },
    { name: '角色', subs: ['人物', '动物'], defaultSub: '人物', subFields: {
      '人物': [
        { k: '性别', req: true, t: 'line' }, { k: '年龄', req: true, t: 'line' }, { k: '性格', req: true, t: 'line' },
        { k: '种族', req: true, t: 'line' }, { k: '外貌', req: true, t: 'text' },
        { k: '衣装', t: 'text' },      // v5.2.0 优化 6：衣装从玩家独有扩为所有角色可空字段（放在 外貌 后、关系字段前）
        { k: '技能', t: 'text' },      // v6.13.0：纯文字事实能力/专长/境界（仅限人物与玩家；动物无此项）
        { k: '所属势力组织', t: 'rel', rel: 'affil' }, { k: '器物', t: 'rel', rel: 'own', agg: true },
        { k: '爱好', t: 'line' }, { k: '习惯', t: 'line' }, { k: '性癖', t: 'line' }, { k: '宠物', t: 'rel', rel: 'pet', agg: true },
        { k: '补充', t: 'text' },
        /* v6.0.0：状态页两格（下一步计划已取消 → 全局「下一步剧情」） */
        { k: '当前动作', t: 'text' }, { k: '内心想法', t: 'text' },
        /* v6.6.0：人物长期规划（作者锁定）+ 规划进展（副 API 只记已发生的事实；只对在场人物以软背景注入） */
        { k: '长期规划', t: 'text' }, { k: '规划进展', t: 'text' } ],
      '动物': [
        { k: '性别', req: true, t: 'line' }, { k: '年龄', t: 'line' }, { k: '性格', t: 'line' },
        { k: '种族', req: true, t: 'line' }, { k: '外貌', t: 'text' }, { k: '衣装', t: 'text' },
        { k: '习惯', t: 'line' },      // v6.1.0：动物可写 习惯；明确不加「性癖」
        { k: '主人', t: 'rel', rel: 'master' },
        { k: '补充', t: 'text' }, { k: '当前动作', t: 'text' }, { k: '内心想法', t: 'text' } ] } },
    { name: '器物', fields: [ { k: '介绍', req: true, t: 'text' }, { k: '特殊功能', t: 'text' }, { k: '属于', t: 'rel', rel: 'owner' } ] },
    { name: '历史', fields: [
      { k: '历史内容', req: true, t: 'text' },
      { k: '关联人物', t: 'rel', rel: 'aboutRole' }, { k: '关联势力', t: 'rel', rel: 'aboutOrg' },
      { k: '关联地理环境', t: 'rel', rel: 'aboutGeo' } ] },
    { name: '力量体系', fields: [ { k: '体系内容', req: true, t: 'text' }, { k: '适用范围', req: true, t: 'line' } ] },
  ];
  const CAT_NAMES = CAT_DEFS.map((c) => c.name);
  const PLAN_FIELD_KEYS = ['长期规划', '规划进展'];
  /* v6.0.0 分类提示词：默认提示词 = 03 写入协议里该类键行 + 归属写法行（与 ext/rules.js CAT_DEFAULT_PROMPTS 由 test-drift 守一致） */
  const CAT_DEFAULT_PROMPTS = {
    "世界规则": "世界规则（必填：适用范围、规则内容）",
    "地理环境": "地理环境（必填：介绍。可写 位置:方位、上级:地名 —— 地理是树，子条目挂上级下；仅纯地域/建筑空间，学校/医院/警局/公司等有人员编制的机构勿只建进地理环境）\n地理：需要上级时才建上级；建好上级，就把该挂其下的现有条目用 ~ 地理环境｜子条目｜上级:新上级 移入。",
    "律法制度": "律法制度（必填：内容、适用范围）",
    "势力组织": "势力组织（必填：介绍。可写 类型:国家 / 政府机构 / 军队 / 协会 / 宗门帮派 / 教会 / 家族 / 公司 / 学校 / 医院 / 基金会 / 俱乐部 / 其他；凡有师生/职员/成员编制的机构一律建入本类再用 位置 挂地理）",
    "角色": "角色（可写 类别:人物 / 动物。人物必填：性别、年龄、性格、种族、外貌，另有 衣装、技能、爱好、习惯、性癖、补充、当前动作、内心想法。动物必填：性别、种族，另有 年龄、性格、外貌、衣装、习惯、补充、当前动作、内心想法；动物没有技能和性癖）\n衣装：此刻穿着；换装 / 衣着明显变化时 ~ 角色｜名｜衣装:当前穿戴（不写换衣过程，不把衣服写进外貌）。\n技能：事实能力 / 专长 / 境界（只写人物与玩家，无数值等级；动物没有技能）；正文明确展示、习得或变动时 ~ 角色｜名｜技能:…，没写到空着不编造。\n秘密：客观隐藏事实（只写人物与玩家，动物无秘密）；仅在正文明确交代秘密或有人明确得知秘密时写 % 角色名｜秘密内容｜知晓:人1,人2（省略或「仅本人」= 仅本人；追加知晓人用 % 角色名｜关键词｜知晓+:新知晓人）；严禁编造或删除秘密。\n习惯与性癖：习惯 = 长期稳定的日常小习惯 / 癖好，性癖 = 亲密关系里的长期偏好（只写人物与玩家，动物没有性癖）；正文明确写到或新揭示时用 ~ 角色｜名｜习惯:…（或 性癖:…）补写 / 覆盖；没写到就空着，不编造、不每轮复述。\n当前状态：当前动作 = 此刻正在做的事 / 处境（客观可见）；内心想法 = 此刻心里的念头（未必说出口）；都只写当下、二三十字以内，不复述性格。变了才用 ~ 角色｜名｜当前动作:…（或 内心想法:…）覆盖，没变不要每轮复述。",
    "器物": "器物（必填：介绍。可选：特殊功能）",
    "历史": "历史（必填：历史内容）\n「历史」只记正文没演出来的世界背景与旧事（只被暗示的前置旧事、从未交代的背景）；正文已写出的不记。",
    "力量体系": "力量体系（必填：体系内容、适用范围）"
  };
  const CATS_KEY = 'sjda_cats';
  /* 归一分类配置（存 chatMetadata.sjda_cats = { v:1, cats: { 分类: { off?:true, prompt?:string } } }） */
  function normCatsMapE(raw) {
    let o = raw;
    if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { o = null; } }
    const src = (o && typeof o === 'object')
      ? ((o.cats && typeof o.cats === 'object' && !Array.isArray(o.cats)) ? o.cats : (Array.isArray(o) ? {} : o))
      : {};
    const out = {};
    for (const cat of CAT_NAMES) {
      const one = src[cat];
      if (!one || typeof one !== 'object') continue;
      const off = one.off === true || one.off === 'true' || one.off === 1;
      let prompt = String(one.prompt == null ? '' : one.prompt).replace(/\r\n?/g, '\n').trim();
      if (prompt && prompt === String(CAT_DEFAULT_PROMPTS[cat] || '').trim()) prompt = '';
      if (!off && !prompt) continue;
      const it = {};
      if (off) it.off = true;
      if (prompt) it.prompt = prompt;
      out[cat] = it;
    }
    return out;
  }
  function readCatsCfg() {
    try {
      const raw = meta()[CATS_KEY];
      if (!raw) return { v: 1, cats: {} };
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return { v: 1, cats: normCatsMapE(o) };
    } catch (e) { return { v: 1, cats: {} }; }
  }
  function writeCatsCfg(cfg) {
    try {
      const map = normCatsMapE(cfg && cfg.cats ? cfg : {});
      const m = meta();
      if (!Object.keys(map).length) delete m[CATS_KEY];
      else m[CATS_KEY] = JSON.stringify({ v: 1, cats: map });
      schedulePersist();
    } catch (e) { warn('写分类配置失败', e); }
  }
  function isCatOff(name) {
    const m = readCatsCfg().cats;
    return !!(m[name] && m[name].off === true);
  }
  function catPromptOverride(name) {
    const m = readCatsCfg().cats;
    const p = m[name] && m[name].prompt;
    const d = String(CAT_DEFAULT_PROMPTS[name] || '').trim();
    return (p && p !== d) ? p : '';
  }
  function catsOffList() {
    const m = readCatsCfg().cats;
    return CAT_NAMES.filter((n) => !!(m[n] && m[n].off === true));
  }
  /* 分类配置变更后：通知扩展层（index.js）重算内存世界书 / 回退世界书里的 03 内容（复用维护模式刷新入口） */
  function applyCatsRuntime() {
    try {
      const w = hostWin();
      const f = w && w.__sjdaExtApplyMode;
      if (typeof f === 'function') f();
    } catch (e) { warn('刷新分类规则失败', e); }
  }
  function catDef(name) {
    const n = String(name == null ? '' : name).trim();
    return CAT_DEFS.find((c) => c.name === n) || null;
  }
  function subsOf(cat) { const d = catDef(cat); return (d && Array.isArray(d.subs)) ? d.subs.slice() : []; }
  function defaultSub(cat) { const d = catDef(cat); return (d && d.defaultSub) ? d.defaultSub : ''; }
  function fieldsOf(cat, sub) {
    const d = catDef(cat);
    if (!d) return [];
    if (d.subFields) {
      const s = String(sub == null ? '' : sub).trim() || d.defaultSub || '';
      return (d.subFields[s] || d.subFields[d.defaultSub] || []).slice();
    }
    return (d.fields || []).slice();
  }
  function requiredOf(cat, sub) { return fieldsOf(cat, sub).filter((f) => f.req).map((f) => f.k); }
  /* 分类同义词（AI 常写偏；先归一，对不上就挡下 —— 绝不自动建类）。
   * 注意：**没有**「人类 → 人物」这条 —— 避免与字段 `种族:人类` 相撞。 */
  const CAT_ALIAS = {
    '人物': ['角色', '人物'], '动物': ['角色', '动物'], '宠物': ['角色', '动物'], '重要动物': ['角色', '动物'],
    '物品': ['器物'], '道具': ['器物'], '装备': ['器物'], '法宝': ['器物'],
    '法律': ['律法制度'], '法规': ['律法制度'], '法令': ['律法制度'], '律法': ['律法制度'],
    '势力': ['势力组织'], '组织': ['势力组织'],
    '帮派': ['势力组织', '宗门帮派'], '宗门': ['势力组织', '宗门帮派'], '教会': ['势力组织', '教会'],
    '国家': ['势力组织', '国家'], '协会': ['势力组织', '协会'], '公司': ['势力组织', '公司'],
    '规则': ['世界规则'], '法则': ['世界规则'],
    '修炼': ['力量体系'], '魔法': ['力量体系'], '异能': ['力量体系'],
    '旧事': ['历史'], '背景': ['历史'], '地理': ['地理环境'], '地点': ['地理环境'],
  };
  /* 二级同义词（`类型/类别/二级` 的值） */
  const SUB_ALIAS = {
    '宗门': '宗门帮派', '帮派': '宗门帮派', '门派': '宗门帮派', '宗门帮派': '宗门帮派',
    '教团': '教会', '教会': '教会', '教派': '教会', '宗教': '教会',
    '企业': '公司', '公司': '公司', '集团': '公司', '工作室': '公司',
    '学会': '协会', '协会': '协会', '商会': '协会',
    '国家': '国家', '国': '国家', '王国': '国家', '帝国': '国家',
    '政府': '政府机构', '政府机关': '政府机构', '机关': '政府机构', '部门': '政府机构', '警察局': '政府机构', '法院': '政府机构',
    '军队': '军队', '军团': '军队', '部队': '军队', '佣兵团': '军队', '骑士团': '军队',
    '家族': '家族', '世家': '家族', '宗族': '家族', '氏族': '家族',
    '学校': '学校', '学院': '学校', '大学': '学校', '中学': '学校', '小学': '学校', '高校': '学校',
    '医院': '医院', '诊所': '医院', '医疗机构': '医院',
    '基金会': '基金会', '基金': '基金会',
    '俱乐部': '俱乐部', '社团': '俱乐部', '兴趣小组': '俱乐部',
    '其他': '其他', '其它': '其他',
    '兽': '动物', '宠物': '动物', '重要动物': '动物', '动物': '动物', '人物': '人物',
  };
  /* 字段别名（AI 常截断）：统一归一到 Schema 键后按模板键落库。 */
  const FIELD_ALIAS = {
    '所属势力': '所属势力组织', '所属势力组织': '所属势力组织', '所属组织': '所属势力组织',
    '关联地理': '关联地理环境', '关联地点': '关联地理环境', '关联地理环境': '关联地理环境',
    '特殊能力': '特殊功能', '功能': '特殊功能', '特殊功能': '特殊功能',
    /* v5.3.0 状态页：旧「当前状态」并入「当前动作」（v5.2.0 单字段 → 三字段；旧楼层补丁 / 旧导入 JSON 走这里归一） */
    '状态': '当前动作', '当前状况': '当前动作', '近况': '当前动作', '当前状态': '当前动作',
    /* v5.2.2：角色「衣装」的常见别名（角色·人物 / 动物 模板现已含 衣装） */
    '服装': '衣装', '衣着': '衣装', '穿着': '衣装', '服饰': '衣装',
    /* v6.13.0：角色·人物 / 玩家「技能」的常见别名（动物无技能字段，normFieldKey 会自动挡下） */
    '能力': '技能', '特长': '技能', '武功': '技能', '法术': '技能', '擅长': '技能',
  };
  function normFieldKey(cat, sub, rawKey) {
    const key = String(rawKey == null ? '' : rawKey).trim();
    if (!key) return '';
    const fs = fieldsOf(cat, sub);
    if (fs.some((f) => f.k === key)) return key;
    let cand = FIELD_ALIAS[key] || key;
    if (cat === '历史' && (cand === '内容' || cand === '历史' || cand === '历史内容')) cand = '历史内容';
    if (cat === '世界规则' && (cand === '规则' || cand === '规则内容')) cand = '规则内容';
    if (cat === '力量体系' && (cand === '体系' || cand === '规则内容' || cand === '体系内容')) cand = '体系内容';
    if (cat === '律法制度' && (cand === '法律内容' || cand === '内容')) cand = '内容';
    if (cat === '器物' && cand === '介绍') cand = '介绍';
    return fs.some((f) => f.k === cand) ? cand : '';
  }
  /* ---------- 固定关系定义（R1–R7）----------
   * 规范名 = 导出 `类型` = 内部 kind 展示名。
   * ends: [主语端, 宾语端]；限定 = { cat, sub? } 或 { anyOf:[…] }（按 (分类, 二级) 校验）。 */
  const REL_DEFS = {
    role:   { kind: 'role',   label: '角色关系', ends: [{ cat: '角色', sub: '人物' }, { cat: '角色', sub: '人物' }], labelMode: 'ab/ba', multi: true },
    addr:   { kind: 'addr',   label: '常住地址', ends: [{ cat: '角色', sub: '人物' }, { cat: '地理环境' }], labelMode: 'none', perA: 1 },
    own:    { kind: 'own',    label: '归属',     ends: [{ cat: '器物' }, { cat: '角色', sub: '人物' }], labelMode: 'none', perA: 1 },
    affil:  { kind: 'affil',  label: '隶属',     ends: [{ cat: '角色', sub: '人物' }, { cat: '势力组织' }], labelMode: 'a', perPair: 1 },
    place:  { kind: 'place',  label: '位置',     ends: [{ cat: '势力组织' }, { cat: '地理环境' }], labelMode: 'a?', perPair: 1 },
    orgrel: { kind: 'orgrel', label: '势力关系', ends: [{ cat: '势力组织' }, { cat: '势力组织' }], labelMode: 'ab/ba', multi: true },
    master: { kind: 'master', label: '主人',     ends: [{ cat: '角色', sub: '动物' }, { cat: '角色', sub: '人物' }], labelMode: 'none', perA: 1 },
    about:  { kind: 'about',  label: '关联',     ends: [{ cat: '历史' }, { anyOf: [{ cat: '地理环境' }, { cat: '角色', sub: '人物' }, { cat: '势力组织' }] }], labelMode: 'none', multi: true },
  };
  const REL_KINDS = Object.keys(REL_DEFS);
  const REL_LABEL_TO_KIND = { '角色关系': 'role', '常住地址': 'addr', '归属': 'own', '属于': 'own', '隶属': 'affil', '位置': 'place', '所在地': 'place', '势力关系': 'orgrel', '主人': 'master', '关联': 'about', '有关': 'about' };
  /* v5.0.0 修：能参与固定关系的分类（R1–R8 任一端点）→「跟随关系」只对这些分类有意义；
   * 世界规则 / 律法制度 / 力量体系 不参与任何关系，勾了也永远不会被唤醒，表单里不再显示该选项。 */
  const REL_CATS = (() => {
    const s = {};
    const walk = (e) => { if (!e) return; if (Array.isArray(e.anyOf)) { e.anyOf.forEach(walk); return; } if (e.cat) s[e.cat] = 1; };
    for (const k of Object.keys(REL_DEFS)) (REL_DEFS[k].ends || []).forEach(walk);
    return s;
  })();
  const canRelCat = (cat) => !!REL_CATS[String(cat || '')];
  /* 关系型字段 → 关系映射：[kind, 端点('a'|'b'), 可选按目标分类过滤] */
  const FIELD_REL = {
    member:  { kind: 'affil', end: 'b', agg: true },
    affil:   { kind: 'affil', end: 'a' },
    place:   { kind: 'place', end: 'a', agg: true },
    own:     { kind: 'own',   end: 'b', agg: true },
    owner:   { kind: 'own',   end: 'a' },
    pet:     { kind: 'master', end: 'b', agg: true },
    master:  { kind: 'master', end: 'a' },
    aboutRole: { kind: 'about', end: 'a', cat: '角色' },
    aboutOrg:  { kind: 'about', end: 'a', cat: '势力组织' },
    aboutGeo:  { kind: 'about', end: 'a', cat: '地理环境' },
  };
  const AUTOSAVE_DELAY = 1500;         // 改动后多久自动落盘（毫秒）

  /* ---------- 触发分流（2026-10-14 新增） ----------
   * 背景：以前所有设定都是"常驻"（每轮都注入）。但设定里混着两种东西：
   *   · 世界底色（任何时刻都成立）→ 本来就该常驻；
   *   · 只在特定情境相关的细节（某势力的规矩、某人的旧事）→ 每轮都发是纯浪费，
   *     而且每轮重复强化同一句话，会把行为**压平**（本项目已验证过四次）。
   * 于是给条目加「触发词」：填了就只在相关时才注入。留空 = 常驻（老数据行为不变）。 */
  const SCAN_DEPTH     = 4;            // 触发词扫描窗口：最近几条消息
  const MAX_INJECT_HIT = 20;           // 单轮最多注入多少条"靠触发激活"的条目（防爆；v5.3.1：12 → 20，跟随唤醒不占此配额）
  /* 注入体量的**建议**上限（只影响提示颜色，不截断、不挡操作）。
   * v2.9.0 从 1200 放宽到 3000：关系不再截断，实际体量本来就上去了；
   * 1200 会让面板长期亮着琥珀色，提示反而失去意义（一直红 = 没有红）。
   * ⚠️ 只改这一处：标题栏、注入页、反馈页的「繁」判据都读它。 */
  const SIZE_WARN      = 5000;         // 注入体量「建议上限」（v5.3.1：3000 → 5000；只提示不截断）
  /* ---------- v2.22.0：命名空间前缀已取消 ----------
   * v2.20–v2.21 曾用 GNS 把两版的模板库 / 条目模板分开（扮演 '' / 上帝 'god_'）。
   * 上帝版封存后只剩一套，前缀恒为空 —— 直接写字面量 key，少一层间接：
   * 以后看到 `sjda_templates` 就知道它是什么，不用再跳去看 GNS 当前取值。
   * 老数据不受影响：前缀本来就是空串，key 与从前逐字相同。 */

  /* 关系条目统一放这个分类（不存在就自动建）。
   * 为什么不给用户选分类：关系混进「人物」会让"选人"的下拉里冒出关系条目，
   * 集中放还便于一眼看全、整体停用。 */
  const REL_CAT_NAME    = '人物关系';
  const HITS_KEY       = 'sjda_hits';  // 命中记录（存本聊天：{条目id: 最后命中消息索引}）
  const FORCE_KEY      = 'sjda_force'; // v5.3.3：本轮强制注入（存本聊天：{ ids:[条目id…], at: 点击时的 AI 回复数 }）
  /* v2.0：反馈清单。存**本聊天**（不是全局）—— 反馈针对的是「这份聊天的设定 + 这份聊天的正文」，
   * 换个聊天不该把上一本的待办带过去。 */
  const FB_KEY         = 'sjda_feedback';
  /* v4.0.7 诊断日志（本聊天 ring buffer）：每轮 <world_edit> 消费结果 / 注入体量变化 / 警告。
   * 设置 → 诊断日志：可读、复制、导出；不注入，不随设定导出。 */
  const DIAG_KEY       = 'sjda_diaglog';
  const DIAG_MAX       = 60;

  const log  = (...a) => console.log(TAG, ...a);
  const warn = (...a) => {
    console.warn(TAG, ...a);
    try { diagPushWarn(a.map((x) => (x && x.message) ? x.message : String(x)).join(' ')); } catch (e) {}
  };



  /* ---------- 0. 取 ST 上下文 ----------
   * ⚠️ 关键：**绝不能缓存 ctx**。
   * ST 的 chat_metadata 是 `export let`，且 updateChatMetadata() 会
   *   chat_metadata = { ...chat_metadata, ...newValues }
   * **整个对象被换成新的**（切聊天、重开应用、别家扩展调用它时都会发生）。
   * 若在加载时缓存一次 getContext()，那个 ctx.chatMetadata 会指向**已被抛弃的旧对象**，
   * 之后所有读写都落到孤儿对象上 → 表现为「重启后设定丢失」。
   * 所以一律用 ctx() 现场取，每次都是最新的。
   */
  const getCtx = () => {
    try {
      if (globalThis.SillyTavern && typeof globalThis.SillyTavern.getContext === 'function') {
        return globalThis.SillyTavern.getContext();
      }
    } catch (e) { warn('取上下文失败', e); }
    return null;
  };
  const ctx = () => getCtx() || {};      // 现场取，永不缓存

  const _boot = getCtx();
  if (!_boot) { warn('拿不到 SillyTavern 上下文，脚本未生效（请确认在酒馆助手里加载）。'); return; }

  // 事件类型表 / 注入位置表都是**常量**，可以安全地取一次
  const ET = _boot.event_types || _boot.eventTypes || {};
  const PT = _boot.extension_prompt_types || _boot.extensionPromptTypes || {};

  /* ---------- 酒馆助手能力探测（全部可选） ---------- */
  const TH = (() => {
    const g = globalThis;
    const has = (n) => typeof g[n] === 'function';
    return {
      /* v2.6.3：**不再**回退到 replaceScriptButtons —— 那个是整份替换，
       * 会跟别的插件互相清空按钮表（占位冲突的根源）。没有 append 就不注册，
       * 只用魔棒入口 + document 委托。 */
      appendButtons: has('appendInexistentScriptButtons') ? g.appendInexistentScriptButtons : null,
      onButton:       has('eventOnButton') ? g.eventOnButton : null,
      eventOn:        has('eventOn') ? g.eventOn : null,
      getButtonEvent: has('getButtonEvent') ? g.getButtonEvent : null,
      /* v2.6.7：为了把历史版本留下的那颗顶栏按钮**摘掉**，必须能读列表 + 写回。
       * ⚠️ 但用法被严格限定在 clearOwnScriptButton() 里：
       *   ① 只有"当前列表里确实有我们那一项"才写（干净安装一次都不碰）；
       *   ② 写回去的是"读出来的整份列表减去我们这一项"，别人的按钮一个不动；
       *   ③ 只在魔棒可用时做（菜单挂不上时那颗按钮是唯一入口）。
       * 这与 v2.6.3 前的错法（`replaceScriptButtons([{name:我们, visible:false}])`
       * 整份覆盖、清空别人）是两件事 —— 那条注释还在下面，别把它们混为一谈。 */
      listButtons:    has('getScriptButtons') ? g.getScriptButtons : null,
      replaceButtons: has('replaceScriptButtons') ? g.replaceScriptButtons : null,
    };
  })();
  const TH_OK = !!(TH.appendButtons && (TH.onButton || (TH.eventOn && TH.getButtonEvent)));

