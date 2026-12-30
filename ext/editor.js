/* 由 ext/build-ext.mjs 从 script/编辑器.src.js 自动生成，请勿手改。 */
/* ============================================================
 * 世界基底（自动） · 设定编辑器脚本
 * ------------------------------------------------------------
 * 作用：给「世界基底（自动）」世界书配一个**可视化设定面板**——
 *       <user> 在酒馆助手脚本按钮里亲手增 / 删 / 改 / 排序设定条目，
 *       脚本把这份设定存进本聊天的元数据（chatMetadata），
 *       并在每次生成前注入提示词（IN_CHAT, depth 1，紧贴生成）。
 *
 * ================== 与「世界基底」的隔离（2026-12-02） ==================
 * 本文件由 `世界基底/`（v2.34.0）整体派生，当前阶段**只做隔离、不改功能**，
 * 目的是让两套可以同时安装、互不干扰，后续再针对「自动」做功能改造。
 *
 * 隔离面（任何一处退化为旧值，两套就会互相覆盖/串数据）：
 *   ① chatMetadata 键     sjda_base        （旧：sjdb_base）
 *   ② setExtensionPrompt  sjda_base / sjda_plot / sjda_req  （同 key 是覆盖写，最致命）
 *   ③ 全局存储键          sjda_templates / sjda_itemtpls / sjda_reltypes / sjda_subapi …
 *   ④ DOM id 与 CSS 前缀  sjda-*  （面板 sjda-panel、魔棒项 sjda-ext-menu-item/wrap）
 *   ⑤ window 标记         __sjdaEntryHandler / __sjdaOpen
 *   ⑥ 注入包裹标签        <world_auto> … </world_auto>   （旧：<world_base>）
 *   ⑦ 世界书 / 脚本名     【世界基底（自动）】 / 【世界基底（自动）】编辑器（脚本 id 种子不同）
 *   ⑧ 规则文案里的自称    「世界基底（自动）」
 *
 * ⚠️ 两套**世界书不要同时启用**：各自都会常驻注入，同时开会得到两份基底纪律。
 *    同一时间只用一套；切换前先停用另一套（世界书面板里取消勾选）。
 * ======================================================================
 *
 * 设计要点（取自 乐享/silly tavern/ST三方分工与架构选型.md 形态 4）：
 *   - 世界书管"世界法则/写作纪律"；脚本管"当前有哪些设定"。
 *   - 设定**只由用户维护**，AI 不输出区块 → 因此**不需要正则**。
 *   - 只用 ST 核心 API + chatMetadata，**不碰 MVU 的 stat_data**，
 *     可与任何自带 MVU 的角色卡共存。
 *   - 酒馆助手能力（脚本按钮 / 面板）全部存在性探测，缺了自动降级。
 *
 * 安装：酒馆助手 → 脚本库 → 新建脚本 → 粘贴本文件 → 启用；
 *       并导入同目录《世界基底-自动-世界书.json》。
 * ============================================================ */
export const EDITOR_VERSION = '7.0.0';
export function bootEditor() {
  'use strict';

  /* 版本线从 1.0.0 起：本版是独立产品线，不与「世界基底」的 2.x 共享版本号。
   * 面板标题旁显示的就是这里 —— 排查"装的是哪一版"时先看它。 */
  const VERSION = '7.0.0';
  const TAG        = '[世界基底（自动）]';
  const KEY        = 'sjda_base';      // 本聊天元数据键（独立命名空间，不碰 MVU）
  const TAG_INJECT = 'sjda_base';      // 提示词注入标识（设定 + 写入规则）
  /* BEFORE_PROMPT 单槽 TAG_BEFORE（v2.1.0 三槽合一）：v3.0.0 起只剩「设定方向」一段。
   * 旧三个 key（sjda_plot / sjda_goal / sjda_next）由 inject() 首跑各写一次空串清理，
   * teardown 再兜底清 —— 不清理的话老聊天里旧槽位会永久残留。 */
  const TAG_BEFORE = 'sjda_before';
  const LEGACY_BEFORE_KEYS = ['sjda_plot', 'sjda_goal', 'sjda_next'];
  let legacyCleared = false;           // 旧三槽只清一次，不必每轮陪跑三次空写
  const BEGIN      = '<world_auto>';
  const END        = '</world_auto>';
  // 注入深度：数值越小 = 离「要生成的那条」越近 = 权重越大。
  // 2026-10-11 由 4 改为 1：与「最高铁律 / 人物反应锚」同层、紧贴生成。
  // 原因：depth 4 离生成太远，冲突时会被更近的聊天历史（模型自己写下的行为）盖过。
  const INJECT_DEPTH = 1;

  /* ========== v2.4.1 新建条目也能加关系 ==========
   * 原来新建时关系区只显示一句「保存后可以在这里加关系」—— 用户得先保存、再点进来，
   * 中间还容易找不到入口（2026-11-16 真机反馈）。
   * 现在新建页直接给「＋ 添加关系」：点它**先把表单落盘**（拿到真实 id），再进关系浮层。
   * ⚠️ 这个"先落盘"同时修掉了另一个坑：编辑态点关系按钮会 rerender，
   *    而表单值只在 DOM 里 —— 不先写回 base，用户刚改的标题/正文会被旧值覆盖（静默丢字）。
   */
  /* ========== v2.4 模板三件小事 + 关系级联 ==========
   * ① 基础模板也能**挑条目**存（不再是"要么整套、要么不存"）：
   *    只存选中的条目 +「两端都被选中」的关系（只选一端就不带，否则是孤儿）。
   * ② 基础模板可以**用本聊天替换**：内容整体写回模板，名称与 persona 绑定不变。
   * ③ 删条目 / 删分类时**级联删除关联关系**（v1.12 起是"留着显示对方已删除"，用户要求改成自动删）。
   *    被连带删掉的关系同样进回收站，可以单独恢复。
   */
  /* ========== v2.2 模板分两种 ==========
   * 基础模板（原「设定模板」）：整套设定 + 绑用户 + 新聊天自动带入 + 套用时**整体替换**。
   * 条目模板（新）：若干条目的**片段**，不绑用户、不自动带入，只**合并**进当前设定 ——
   *   同分类已有同名条目一律跳过并报数，绝不改动已有内容（用户 2026-11-16 拍板）。
   * 为什么分两个库而不是一个 list 加 kind：基础模板要绑 persona / 有 def，
   *   二者都不该出现在片段上；且两者同名不该互相干扰。
   */
  /* ========== v2.1 模板绑定用户 ==========
   * 需求：不同 <user>（persona）自动用不同模板，于是 persona 里只留名字就够 ——
   *       主角的人设/来历/关系全写在模板的条目里。
   * 边界（不可越）：设定存在**聊天**里，切 persona 是全局动作、不换聊天。所以
   *   ① 自动套用只发生在「本聊天一条设定都没有」时；
   *   ② 已有设定的聊天只出提示条，点一下才替换（替换前照例存快照）。
   *   这是「绝不覆盖用户正在写的东西」的延续，不是省事。 */
  /* ========== 反馈页的三次演变（别再往"AI 评价"上退） ==========
   * v2.0 隐藏「设定共建 + AI 完善」；v2.3（11-16）整块真删（抽取器/待审区/改写/提示词库）。
   * v2.x 一度只剩「副 API 跑评价」，但那等于把设定权交给第二个模型。
   * 2026-12-02：副 API **整体下线**，反馈页改为「AI 提问箱」——
   *   主 API 在 <world_edit> 里拿不准时用 ? 行提问，作者裁决（去这条 / 已处理 / 忽略）。
   *   现在这一页只有 fbPageHtml + fbCardsHtml + 三个裁决动作，没有任何 generate 调用。 */
  /* 反馈箱只收 AI 的疑问（2026-12-02 起）。保留 kind 字段只是为了兼容老数据与卡片标签，
   * 新数据一律是「问」。 */
  const FB_KIND_DEFAULT = '问';

  const BTN_NAME   = '编辑世界基底（自动）';
  /* 魔棒菜单项的元素 id（v1.10.0）。入口从「顶栏脚本按钮」搬到 ST 输入框左侧的魔棒菜单里，
   * 与酒馆助手自己的「变量管理器 / 提示词查看器」并列 —— 面板是低频工具，
   * 不值得在顶栏常驻一个按钮。 */
  const EXT_ITEM_ID = 'sjda-ext-menu-item';
  const EXT_WRAP_ID = 'sjda-ext-menu-wrap';   // 我们**自己**的容器（绝不寄生在别人的 .extension_container 里）
  const PANEL_ID   = 'sjda-panel';

  /* v2.22.0：删掉了 `RULE_REF` 常量。它从来没有被代码读取，注释里说的"由测试守卫"
   * 也从来没实现过 —— 一个没人读、没人守的数字摆在那里只会过期误导。
   * 现在规则体量由 `_test/test-worldbook.mjs` 直接统计世界书 JSON 来守。 */

  const MAX_ITEMS  = 400;              // 条目上限（超出时提示，不静默丢弃）
  /* ---------- 单一真源 Schema（v4.0.0 设定页大改）----------
   * 固定 8 类 × 二级 × 字段（顺序 / 必填 / 类型）× 固定关系定义。
   * 面板表单、写入解析、注入渲染、导入导出、体量统计全部由它派生 ——
   * 改 Schema 即可，不要在任何别处硬编码分类名 / 字段名 / 二级枚举。
   * 字段：k 键 / req 必填 / t 类型（line 单行 | text 多行 | rel 关系型；预留 number/boolean/enum）
   * 预留：hint（提示）、order（排序）、maxLen（长度上限）——本轮不启用。 */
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
    "地理环境": "地理环境（必填：介绍。可写 位置:方位、上级:地名 —— 地理是树，子条目挂上级下）\n地理：需要上级时才建上级；建好上级，就把该挂其下的现有条目用 ~ 地理环境｜子条目｜上级:新上级 移入。",
    "律法制度": "律法制度（必填：内容、适用范围）",
    "势力组织": "势力组织（必填：介绍。可写 类型:国家 / 政府机构 / 军队 / 协会 / 宗门帮派 / 教会 / 家族 / 公司 / 学校 / 医院 / 基金会 / 俱乐部 / 其他）",
    "角色": "角色（可写 类别:人物 / 动物。人物必填：性别、年龄、性格、种族、外貌，另有 衣装、爱好、习惯、性癖、补充、当前动作、内心想法。动物必填：性别、种族，另有 年龄、性格、外貌、衣装、习惯、补充、当前动作、内心想法；动物没有性癖）\n衣装：此刻穿着；换装 / 衣着明显变化时 ~ 角色｜名｜衣装:当前穿戴（不写换衣过程，不把衣服写进外貌）。\n习惯与性癖：习惯 = 长期稳定的日常小习惯 / 癖好，性癖 = 亲密关系里的长期偏好（只写人物与玩家，动物没有性癖）；正文明确写到或新揭示时用 ~ 角色｜名｜习惯:…（或 性癖:…）补写 / 覆盖；没写到就空着，不编造、不每轮复述。\n当前状态：当前动作 = 此刻正在做的事 / 处境（客观可见）；内心想法 = 此刻心里的念头（未必说出口）；都只写当下、二三十字以内，不复述性格。变了才用 ~ 角色｜名｜当前动作:…（或 内心想法:…）覆盖，没变不要每轮复述。",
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

  /* ---------- 1. 数据模型 ----------
   * chatMetadata[KEY] 里存一个 JSON 字符串，结构：
   *   { v:1, cats:[{id,name,items:[{id,title,body}]}] }
   * 解析失败 / 为空 → 返回空结构（不抛异常）。
   */
  let uidSeq = 0;
  /* id 生成（v1.9.0 增加确定性分支）。
   *
   * 为什么需要：设定现在可以从"基线 + 每层补丁"重放出来。`+` 若每次都用
   * 时间戳+序号生成 id，同一份设定重放两次会得到两组不同的 id ——
   * 轻则外部写入守卫误判"内容变了"，重则**回收站（按 id 恢复）与关系端点
   * 全部失联**。所以凡是"由记录重放而来"的条目，id 必须由内容决定：
   * 同一条记录无论重放多少次都是同一个 id。
   * 用户手动新建（seed 为空）仍走随机路径 —— 它不参与重放，没必要确定。 */
  const newId = (seed) => {
    if (seed != null && String(seed) !== '') {
      const s0 = String(seed);
      let h = 0;
      for (let i = 0; i < s0.length; i++) h = ((h * 31) + s0.charCodeAt(i)) | 0;
      return 'k' + Math.abs(h).toString(36) + 'x' + s0.length.toString(36);
    }
    return 'i' + (Date.now().toString(36)) + (uidSeq++).toString(36);
  };

  function emptyBase() {
    return { v: 2, cats: CAT_DEFS.map((c) => ({ id: newId('cat|' + c.name), name: c.name, items: [] })) };
  }

  /* ---------- v1.9.0：名词库与 [[ ]] 引用一起下线 ----------
   * 理由：AI 本来就不写引用，<user> 也很少自己改；留着它只换来"改条目名 vs 改名词"两套概念，
   * 以及一堆永远用不上的界面。
   * 老数据里残留的 `[[名字]]` 在**读取时原地剥成纯文字**：不丢内容，只是不再联动。 */
  function stripRefs(s) {
    return String(s == null ? '' : s).replace(/\[\[([^\[\]]{1,200})\]\]/g, '$1');
  }

  function normTriggerList(v) {
    const rawTr = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[,，、]/) : []);
    const tr = [];
    for (const x of rawTr) {
      const t = String(x == null ? '' : x).trim();
      if (t && tr.indexOf(t) < 0) tr.push(t);
    }
    return tr;
  }

  /* 关系条目（隐藏分类 人物关系）：{ id, title, rel:{ kind, a, b, ab?, ba? } }。
   * 端点是否还在由使用方（渲染 / 索引）判断 —— 读时不删存储字段。 */
  function normRelItem(it) {
    if (!it || typeof it !== 'object') return null;
    const r = it.rel;
    if (!r || typeof r !== 'object') return null;
    const kind = String(r.kind || '').trim();
    const a = String(r.a == null ? '' : r.a).trim();
    const b = String(r.b == null ? '' : r.b).trim();
    if (!a || !b || a === b) return null;
    const out = { id: it.id || newId(), title: stripRefs(it.title), rel: { kind: REL_DEFS[kind] ? kind : 'role', a, b } };
    const ab = String(r.ab == null ? '' : r.ab).trim();
    const ba = String(r.ba == null ? '' : r.ba).trim();
    if (ab) out.rel.ab = ab;
    if (ba) out.rel.ba = ba;
    if (it.on === false) out.on = false;
    return out;
  }

  /* 条目归一（v2，非破坏性）：只做结构归一 —— 字符串化、二级缺省补齐、
   * 字段只保留模板键。**绝不因 parent 失效 / 关系端点缺失而删存储字段**
   * （渲染与索引层忽略悬空即可；否则「先恢复子条目再恢复父条目」会被读时清空）。 */
  function normItem(it, catName) {
    if (!it || typeof it !== 'object') return null;
    const cat = catName || (it._cat || '');
    const def = catDef(cat);
    if (!def) return null;
    if (it.rel && typeof it.rel === 'object') return normRelItem(it);
    /* v5.0.0：玩家条目走专用归一（保留 player / playerExt / 衣装；id 固定 player） */
    if (cat === '角色' && it.player === true) return normPlayerItem(it);
    const title = stripRefs(it.title);
    if (!title.trim()) return null;                   // v2 硬性要求：任何条目必有标题
    const out = { id: it.id || newId(), title };
    if (def.subs) {
      let sub = String(it.sub == null ? '' : it.sub).trim();
      if (!sub || def.subs.indexOf(sub) < 0) sub = def.defaultSub || def.subs[0];
      out.sub = sub;
    }
    const fs = fieldsOf(cat, out.sub);
    const fields = {};
    const src = (it.fields && typeof it.fields === 'object') ? it.fields : {};
    for (const f of fs) {
      if (f.t === 'rel') continue;
      /* v5.3.0 状态页：旧字段「当前状态」读归一为「当前动作」（存盘点仍是旧键时也不丢内容） */
      let v = src[f.k];
      if ((v == null || v === '') && f.k === '当前动作') v = src['当前状态'];
      if (v == null || v === '') continue;
      fields[f.k] = stripRefs(v);
    }
    out.fields = fields;
    if (def.tree && it.parent != null && String(it.parent).trim() !== '') out.parent = String(it.parent).trim();
    const tr = normTriggerList(it.trigger);
    if (tr.length) out.trigger = tr;
    const stRaw = it.sticky;
    const st = Math.floor(Number(stRaw));
    if (stRaw != null && stRaw !== '' && Number.isFinite(st) && st >= 0) out.sticky = Math.min(st, 9);
    if (it.follow === true) out.follow = true;
    if (it.lock === true) out.lock = true;
    if (it.orgLock === true) out.orgLock = true;   // v5.1.0：禁止自动整理（关系与触发词都不动）
    if (it.on === false) out.on = false;
    return out;
  }
  // 条目是否参与注入（缺字段视为启用）
  function isItemOn(it) { return !(it && it.on === false); }
  // 停用的条目数（表头展示用；countItems 仍按"全部条目"算）
  function countDisabled(base) {
    return ((base && base.cats) || []).reduce(
      (n, c) => n + ((c.items || []).filter((it) => it && it.on === false).length), 0);
  }
  /* v2 归一：无论输入如何，输出恒为「固定 8 类（CAT_DEFS 顺序）+ 可选的隐藏关系分类」。
   * 非 8 类的分类在 v2 里不应存在（旧结构走 legacy 只读通道，不经过这里）。 */
  function normBase(o) {
    if (!o || typeof o !== 'object' || !Array.isArray(o.cats)) return emptyBase();
    const byName = {};
    for (const c of o.cats) {
      if (!c || typeof c !== 'object') continue;
      const nm = String(c.name == null ? '' : c.name).trim();
      if (nm) byName[nm] = c;
    }
    const cats = CAT_DEFS.map((def) => {
      const src = byName[def.name];
      const items = (src && Array.isArray(src.items)) ? src.items.map((it) => normItem(it, def.name)).filter(Boolean) : [];
      return { id: newId('cat|' + def.name), name: def.name, items };
    });
    const relSrc = byName[REL_CAT_NAME];
    if (relSrc && Array.isArray(relSrc.items)) {
      const rels = relSrc.items.map(normRelItem).filter(Boolean);
      if (rels.length) cats.push({ id: newId('cat|' + REL_CAT_NAME), name: REL_CAT_NAME, items: rels });
    }
    return { v: 2, cats };
  }

  // 缺哪几个固定分类（只按"名字"算，不碰任何已有数据）。
  function missingDefaultCats(base) {
    const existing = new Set(((base && base.cats) || []).map((c) => c.name));
    return CAT_NAMES.filter((n) => !existing.has(n));
  }

  /* ---------- 命名引用（v1.9.0 已下线）----------
   * 名词库与 [[ ]] 一起删了：AI 本来不写引用，<user> 也很少自己改，留着只换来
   * "改条目名 vs 改名词"两套概念 + 一堆用不上的界面。
   * 老数据里的 [[X]] 由 normItem → stripRefs 在**读取时**剥成纯文字 X（不丢内容）。
   * 这里留两件东西给渲染/注入兜底：万一有漏网的原始字符串，也只去括号、保留文字，
   * 绝不把 [[ ]] 漏进 prompt（失败方向必须是"不好看"，而不是"坏数据"）。 */
  function resolveRefs(text) { return stripRefs(text); }
  function bodyHtml(text) { return esc(String(text == null ? '' : text)); }

  /* 地理祖先链（从根到父；坏链 / 环 → 截断，不抛异常）。 */
  function geoAncestors(base, it) {
    const out = [];
    const seen = {};
    let cur = it;
    while (cur && cur.parent && !seen[cur.id]) {
      seen[cur.id] = 1;
      const p = findItemById(base, cur.parent);
      if (!p || !p.item || p.cat !== '地理环境') break;
      if (isItemOn(p.item)) out.unshift(p.item);
      cur = p.item;
    }
    return out;
  }
  /* 地理树索引（按 id 查 parent / 条目）+ 祖先判定：只认「地理环境」分类里的父子链。
   * 位置关系 R8 的归并（v4.0.14）全靠它 —— 不看行政级别名，同人 / 原创世界的任意层级都通用。 */
  function geoTreeIndex(base) {
    const c = ((base && base.cats) || []).find((x) => x && x.name === '地理环境');
    const byId = {}, par = {};
    for (const it of ((c && c.items) || [])) {
      if (!it || !it.id) continue;
      byId[it.id] = it;
      par[it.id] = it.parent ? String(it.parent) : '';
    }
    return { byId: byId, par: par };
  }
  /* 祖先 id 列表（从根到父；坏链 / 环 → 截断）。 */
  function geoAncestorIdsIn(g, id) {
    const out = [];
    const seen = {};
    let cur = String(id || ''), n = 0;
    while (cur && g.par[cur] && !seen[cur] && n++ < 500) {
      seen[cur] = 1;
      const p = g.par[cur];
      if (!g.byId[p]) break;
      out.unshift(p);
      cur = p;
    }
    return out;
  }
  function geoIsStrictAncestorIn(g, ancId, descId) {
    if (!ancId || !descId || ancId === descId) return false;
    return geoAncestorIdsIn(g, descId).indexOf(ancId) >= 0;
  }
  /* 位置边折叠（v4.0.14）：同一势力的多条位置边落在同一条地理链上（A 是 B 的祖先）时：
   *   · 标签相同（都空 / 相同）→ 同一处：祖先被后代吸收（保留更具体的地点）；
   *   · 后代无标签、祖先有标签 → 同一处的细化：后代继承祖先标签，祖先被吸收；
   *   · 其余（两边都有标签且不同，或 祖先无标签 + 后代有标签）→ 视为两处，都保留
   *     （如 北京·本部 + 海淀区·分校区；北京（泛指）+ 海淀区·分校区）。
   * 输入 list: [{ edgeId, b, label }]；返回 { keep, dropped }（keep 保持原顺序，label 为归一后的标签）。 */
  function foldPlaceEdges(base, list) {
    const g = geoTreeIndex(base);
    /* v6.5.0：跳过停用子地理（on:false 的地理节点不参与折叠，也不作为继承目标） */
    const work = (list || []).filter((x) => {
      const loc = g.byId[String(x.b || '')];
      return !loc || isItemOn(loc);
    }).map((x) => ({ edgeId: x.edgeId, b: String(x.b || ''), label: String(x.label || '') }));
    const dropped = [];
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < work.length && !changed; i++) {
        for (let j = 0; j < work.length && !changed; j++) {
          if (i === j) continue;
          const A = work[i], B = work[j];
          if (!geoIsStrictAncestorIn(g, A.b, B.b)) continue;
          if (B.label && A.label !== B.label) continue;     // 后代有标签且与祖先不同 → 两处
          if (!B.label && A.label) B.label = A.label;       // 后代无标签、祖先有 → 继承
          dropped.push({ edgeId: A.edgeId, b: A.b, label: A.label, into: B.b });
          work.splice(i, 1);
          changed = true;
        }
      }
    }
    return { keep: work, dropped: dropped };
  }
  /* 写时归一（v4.0.14）：同一势力同一地理链上被吸收的位置边删掉（进回收站，可恢复），
   * 后代边继承祖先标签。opts: { aId?(只处理该势力), dry, noFx }。
   * 返回 { removed, relabeled, names:[{from,to}] }。 */
  function placeNormalize(base, opts) {
    opts = opts || {};
    const out = { removed: 0, relabeled: 0, names: [] };
    const rc = relCatOf(base);
    if (!rc || !(rc.items || []).length) return out;
    const dry = !!(opts.dry || opts.noFx);
    const onlyA = opts.aId ? String(opts.aId) : '';
    const groups = {};
    for (const e of rc.items) {
      if (!e || !e.rel || e.rel.kind !== 'place' || !isItemOn(e)) continue;
      const a = String(e.rel.a || ''), b = String(e.rel.b || '');
      if (!a || !b || (onlyA && a !== onlyA)) continue;
      const la = findItemById(base, a), lb = findItemById(base, b);
      if (!la || !lb || !isItemOn(la.item) || !isItemOn(lb.item)) continue;
      if (!relEndsOk('place', la, lb)) continue;
      (groups[a] = groups[a] || []).push({ edgeId: e.id, b: b, label: String(e.rel.ab || '') });
    }
    const kill = {};
    for (const a of Object.keys(groups)) {
      const list = groups[a];
      if (list.length < 2) continue;
      const fold = foldPlaceEdges(base, list);
      for (const d of (fold.dropped || [])) {
        kill[d.edgeId] = 1;
        out.names.push({ from: titleOf(base, d.b), to: titleOf(base, d.into) });
      }
      for (const k of (fold.keep || [])) {
        const src = list.find((x) => x.edgeId === k.edgeId);
        const e = rc.items.find((x) => x && x.id === k.edgeId);
        if (!src || !e || !e.rel) continue;
        if (String(k.label || '') === String(src.label || '')) continue;
        if (k.label) e.rel.ab = k.label; else delete e.rel.ab;
        e.title = relTitle(titleOf(base, e.rel.a), titleOf(base, e.rel.b), e.rel.ab || '', e.rel.ba || '');
        out.relabeled++;
      }
    }
    const ids = Object.keys(kill);
    if (ids.length) {
      let idx = 0;
      for (const id of ids) {
        const i = rc.items.findIndex((x) => x && x.id === id);
        if (i < 0) continue;
        const rec = { at: Date.now(), kind: 'item', catId: rc.id, catName: rc.name, idx: idx++, item: JSON.parse(JSON.stringify(rc.items[i])) };
        if (!dry) pushTrash(rec);
        rc.items.splice(i, 1);
        out.removed++;
      }
    }
    return out;
  }
  function geoPathTitles(base, it) {
    return geoAncestors(base, it).map((x) => String(x.title || '').trim()).concat([String(it.title || '').trim()]);
  }
  /* 合并 / 模板判重键：地理按路径（中国/北京/海淀区），其余按 (分类, 二级, 标题)。 */
  function itemMatchKey(base, cat, it) {
    if (cat === '地理环境') return 'geo|' + geoPathTitles(base, it).join('/');
    const def = catDef(cat);
    return 'it|' + cat + '|' + (def && def.subs ? String(it.sub || '') : '') + '|' + String(it.title || '').trim();
  }
  function fieldsSig(it) {
    const f = (it && it.fields) || {};
    const keys = Object.keys(f).sort();
    let sig = keys.map((k) => k + '=' + f[k]).join('\u0001');
    if (isPlayerItem(it)) {
      sig += '\u0002' + JSON.stringify(normPlayerExt(it && it.playerExt));
    }
    return sig;
  }

  /* 合并导入：把 src 并进 dst。**不修改 dst**，返回新对象 { base, report }。
   * v2 判重：同 (分类, 二级, 地理路径, 标题) 且字段完全一样 → 跳过；
   * 同键但字段不同 → 两条都留（记为冲突，除非 opts.skipSameTitle=true）；
   * 玩家条目单实例保护（绝不产生第二个 player:true）；关系边对称去重并保留 r.on。 */
  function mergeBase(dst, src, opts) {
    opts = opts || {};
    const out = normBase(JSON.parse(JSON.stringify((dst && Array.isArray(dst.cats)) ? dst : emptyBase())));
    const add = normBase(JSON.parse(JSON.stringify(src || {})));
    const report = { addedCats: [], addedItems: 0, addedRels: 0, skipped: [], conflicts: [] };
    const idMap = {};
    const pendingParent = [];
    const dstIndex = new Map();
    for (const c of out.cats) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) dstIndex.set(itemMatchKey(out, c.name, it), it);
    }
    const dstPlayer = playerOf(out);
    for (const sc of add.cats) {
      if (sc.name === REL_CAT_NAME) continue;
      const tgt = out.cats.find((c) => c.name === sc.name);
      if (!tgt) continue;
      for (const sit of (sc.items || [])) {
        if (isPlayerItem(sit)) {
          if (dstPlayer) {
            idMap[sit.id] = dstPlayer.id;
            let merged = false;
            dstPlayer.fields = dstPlayer.fields || {};
            const sf = sit.fields || {};
            for (const fk of Object.keys(sf)) {
              if ((dstPlayer.fields[fk] == null || String(dstPlayer.fields[fk]).trim() === '') && String(sf[fk] || '').trim() !== '') {
                dstPlayer.fields[fk] = sf[fk]; merged = true;
              }
            }
            if (fieldsSig(dstPlayer) === fieldsSig(sit) || !merged) {
              report.skipped.push({ kind: 'identical', cat: sc.name, title: sit.title });
            } else {
              report.conflicts.push({ cat: sc.name, title: sit.title });
            }
            continue;
          }
          const copyPl = normPlayerItem(JSON.parse(JSON.stringify(sit)));
          copyPl.id = PLAYER_ID;
          tgt.items.push(copyPl);
          idMap[sit.id] = PLAYER_ID;
          dstIndex.set(itemMatchKey(out, sc.name, copyPl), copyPl);
          report.addedItems++;
          continue;
        }
        const key = itemMatchKey(add, sc.name, sit);
        const hit = dstIndex.get(key);
        if (hit && fieldsSig(hit) === fieldsSig(sit)) {
          idMap[sit.id] = hit.id;
          report.skipped.push({ kind: 'identical', cat: sc.name, title: sit.title });
          continue;
        }
        if (hit && opts.skipSameTitle) {
          idMap[sit.id] = hit.id;
          report.skipped.push({ kind: 'sameTitle', cat: sc.name, title: sit.title });
          report.conflicts.push({ cat: sc.name, title: sit.title });
          continue;
        }
        const copy = JSON.parse(JSON.stringify(sit));
        copy.id = newId();
        const srcParent = copy.parent || '';
        delete copy.parent;
        tgt.items.push(copy);
        idMap[sit.id] = copy.id;
        if (srcParent) pendingParent.push([copy, srcParent]);
        if (hit) report.conflicts.push({ cat: sc.name, title: sit.title });
        report.addedItems++;
      }
    }
    for (const [copy, srcParent] of pendingParent) {
      const pid = idMap[srcParent];
      if (pid) copy.parent = pid;
    }
    const finalPl = playerOf(out);
    if (finalPl && finalPl.playerExt) {
      const ext = finalPl.playerExt;
      for (const d of ((ext.money && ext.money.debts) || [])) {
        if (d && d.ref && idMap[d.ref]) d.ref = idMap[d.ref];
        else if (d && d.ref && !findItemById(out, d.ref)) delete d.ref;
      }
      for (const pi of (ext.items || [])) {
        if (pi && pi.relic && idMap[pi.relic]) pi.relic = idMap[pi.relic];
        else if (pi && pi.relic && !findItemById(out, pi.relic)) delete pi.relic;
      }
    }
    let relCat = out.cats.find((c) => c.name === REL_CAT_NAME);
    const srcRelCat = add.cats.find((c) => c.name === REL_CAT_NAME);
    if (srcRelCat) {
      const relSig = (rr) => {
        const kd = rr.kind, a = rr.a, b = rr.b, ab = rr.ab || '', ba = rr.ba || '';
        if (kd === 'role' || kd === 'orgrel') {
          const s1 = kd + '|' + a + '|' + b + '|' + ab + '|' + ba;
          const s2 = kd + '|' + b + '|' + a + '|' + ba + '|' + ab;
          return s1 < s2 ? s1 : s2;
        }
        return kd + '|' + a + '|' + b + '|' + ab + '|' + ba;
      };
      for (const r of (srcRelCat.items || [])) {
        if (!r || !r.rel) continue;
        const a = idMap[r.rel.a], b = idMap[r.rel.b];
        if (!a || !b || a === b) continue;
        const probe = Object.assign({}, r.rel, { a, b });
        const sig = relSig(probe);
        const dup = relCat && relCat.items.some((x) => x && x.rel && relSig(x.rel) === sig);
        if (dup) { report.skipped.push({ kind: 'rel', cat: REL_CAT_NAME, title: r.title }); continue; }
        if (r.on !== false && (probe.kind === 'addr' || probe.kind === 'own' || probe.kind === 'master')
            && relCat && relCat.items.some((x) => x && x.rel && x.on !== false && x.rel.kind === probe.kind && x.rel.a === probe.a)) {
          report.skipped.push({ kind: 'rel', cat: REL_CAT_NAME, title: r.title });
          continue;
        }
        if (!relCat) {
          relCat = { id: newId('cat|' + REL_CAT_NAME), name: REL_CAT_NAME, items: [] };
          out.cats.push(relCat);
        }
        const nr = { id: newId(), title: r.title, rel: probe };
        if (r.on === false) nr.on = false;
        relCat.items.push(nr);
        report.addedRels++;
      }
    }
    if (report.addedRels > 0) {
      try { placeNormalize(out, { dry: true }); } catch (e) {}
    }
    return { base: out, report };
  }

  /* 读设定（v2 单一入口）：
   *   { legacy, empty, base, raw } —— legacy=true 表示当前聊天是旧结构（v1）或解析失败，
   *   旧结构**只读、不注入、不解析、不写**（全入口门挡）。 */
  /* v6.5.0：base 读取缓存（按 chatMetadata 引用 + 原始串命中）—— 一次 inject / 面板渲染内
   * 多次 readBase() 不再重复 JSON.parse + normBase（大库时是主要耗时）。写入与切聊天时清空。 */
  let baseInfoCache = { metaRef: null, raw: undefined, info: null };
  function resetBaseInfoCache() { baseInfoCache = { metaRef: null, raw: undefined, info: null }; }
  function readBaseInfo() {
    try {
      const m = meta();
      const raw = m[KEY];
      if (baseInfoCache.info && baseInfoCache.metaRef === m && baseInfoCache.raw === raw) return baseInfoCache.info;
      let info;
      if (raw == null || raw === '') info = { legacy: false, empty: true, base: emptyBase(), raw: null };
      else {
        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (obj && typeof obj === 'object' && obj.v === SCHEMA_VER && Array.isArray(obj.cats)) {
          info = { legacy: false, empty: false, base: normBase(obj), raw: obj };
        } else {
          info = { legacy: true, empty: false, base: emptyBase(), raw: obj };
        }
      }
      baseInfoCache = { metaRef: m, raw: raw, info: info };
      return info;
    } catch (e) {
      let text = '';
      try { const r = meta()[KEY]; text = typeof r === 'string' ? r : ''; } catch (e2) {}
      return { legacy: true, empty: false, base: emptyBase(), raw: null, rawText: text, broken: true };
    }
  }
  function isLegacyChat() { return readBaseInfo().legacy; }
  function readBase() {
    const info = readBaseInfo();
    return info.legacy ? emptyBase() : info.base;
  }
  /* 旧结构原文（旧版导出 / 快照 / 导入替换前备份用）—— 绝不归一、绝不覆盖 */
  function readRawLegacy() {
    const info = readBaseInfo();
    if (!info.legacy) return null;
    if (info.raw != null) return info.raw;
    if (info.rawText) return { v: 1, cats: [], _raw: String(info.rawText).slice(0, 20000), _broken: true };
    return null;
  }

  // 预置分类：一种**只补不覆盖**的修复（v2：只补缺失的固定分类；旧结构不补、不写）。
  function seedIfEmpty() {
    /* ⚠️ chat 还没载入时绝不写。CHAT_CHANGED 有可能早于聊天数据落位。 */
    if (!chatReady()) return false;
    const info = readBaseInfo();
    if (info.legacy) return false;
    if (info.empty) { writeBase(emptyBase()); return true; }
    const base = info.base;
    const missing = missingDefaultCats(base);
    if (!missing.length) return false;
    for (const name of missing) base.cats.push({ id: newId('cat|' + name), name, items: [] });
    writeBase(base);
    log('已补齐 ' + missing.length + ' 个固定分类：' + missing.join('、'));
    return true;
  }
  /* 回退机制的两个开关（v1.9.0）。WE_AI_WRITING：AI 写入时置位，writeBase 不推进基线；
   * WE_BASIS_READY：opsSlot 尚未定义时为 false（避免 TDZ）。 */
  let WE_AI_WRITING = false;
  let WE_BASIS_READY = false;
  /* v5.1.0：自动整理写入（关系/触发词）。它既不是 AI 楼层写入、也不是"用户外部写入"——
   * 不推进基线（否则每 10 轮清一次楼层回退）；改动记在 ops.org 里，重放时追加应用。 */
  let WE_ORG_WRITING = false;

  function writeBase(base, opts) {
    try {
      if (!(opts && opts.replaceLegacy) && isLegacyChat()) {
        warn('旧结构只读：已拒绝写入（请用桌面编辑器迁移后导入）');
        return false;
      }
      meta()[KEY] = JSON.stringify(normBase(base));
      resetBaseInfoCache();
      if (!WE_AI_WRITING && !WE_ORG_WRITING && WE_BASIS_READY) weMarkBasis();
      schedulePersist();     // 改动即排队自动落盘（1.5s 防抖）
      return true;
    } catch (e) { warn('写设定失败', e); return false; }
  }

  /* ---------- 1.5 误删恢复：最近删除的暂存（2026-10-20 · v1.6.0；v1.6.6 加入整体快照） ----------
   * 为什么必须有：设定整体是**一个**元数据键（sjda_base）。手机上误触一次「删分类」，
   * 一整类设定就永久消失 —— 没有回滚点，只能靠导出过的 JSON 救（而多数人不会每次导出）。
   *
   * 设计取舍（四条都刻意为之）：
   *   ① 局部删除存**增量**（被删的那个分类 / 那一条），不存整份 base：
   *      体积小一个量级，且恢复语义精确 —— 不会把用户之后的其它改动一起回滚掉。
   *   ② 整体覆盖（导入替换 / 套用模板）只能存**全量**：这两种操作是把 base 整个换掉，
   *      没有"增量"可存。所以这类记录用 kind='all'，单独计数（MAX_TRASH_ALL=2）。
   *      ⚠️ 为什么单独计数：局部记录很轻（几条），快照很重（一份就是全部设定）。
   *         共用上限会让"连删 5 次条目"把快照挤掉，或反过来让快照占满额度。
   *   ③ 局部恢复 = **插回原位**（记了 idx）；原分类已经不在了 → 并进同名分类；
   *      连同名分类都没有才新建。**绝不产生两个同名分类。**
   *   ④ 快照恢复 = 整体换回。换之前**先把当前这份也留一份**，所以"换回来"还能再换回去
   *      （否则恢复快照本身就是一次不可逆覆盖 —— 那就等于把问题搬了个位置）。
   *
   * ⚠️ 如实说明代价：每次删除会多存一份被删内容的 JSON。一个大分类（几十条）可能几十 KB；
   *    一份整体快照 ≈ 当前设定的全部体积。两类各留 5 / 2 份，最坏情况约 7 份。
   *    回收站**不进注入、不参与导出**（它是暂存，不是数据）。
   */
  const TRASH_KEY = 'sjda_trash';
  const MAX_TRASH = 5;          // 局部（分类 / 条目）记录上限
  const MAX_TRASH_ALL = 2;      // 整体覆盖快照上限（体积大，只留最近两次）

  function readTrash() {
    try {
      const raw = meta()[TRASH_KEY];
      if (!raw) return [];
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const list = (o && Array.isArray(o.list)) ? o.list : [];
      // 脏数据容错：只认认识的 kind；缺主体内容的记录直接跳过（渲染时才不会炸）
      // ⚠️ 快照必须要求 base.cats 是数组：normBase 对坏数据返回空 base，
      //    若不在这里拦住，"恢复一份坏快照"会把用户**整个设定清空**——比不恢复更糟。
      return list.filter((x) => x && (
        (x.kind === 'cat'  && x.cat  && typeof x.cat === 'object') ||
        (x.kind === 'item' && x.item && typeof x.item === 'object') ||
        (x.kind === 'all'  && x.base && typeof x.base === 'object' && Array.isArray(x.base.cats))));
    } catch (e) { return []; }
  }
  function writeTrash(list) {
    const m = meta();
    /* 两类**分开计数**（越靠前越新，所以溢出时丢的是最旧的）：
     * 局部记录最多 MAX_TRASH 条 —— **按组计**（同一 group 的多条回收记录只占 1 个槽，
     * 地理子树被整棵删掉时不会因为 MAX_TRASH=5 把半棵树挤掉）；整体快照最多 MAX_TRASH_ALL 份。 */
    const l = [];
    let nAll = 0, nPart = 0;
    const seenGroup = {};
    for (const r of (Array.isArray(list) ? list : [])) {
      if (!r) continue;
      if (r.kind === 'all') {
        if (nAll >= MAX_TRASH_ALL) continue;
        nAll++;
        l.push(r);
        continue;
      }
      const g = r.group ? String(r.group) : '';
      if (g) {
        if (!seenGroup[g]) {
          if (nPart >= MAX_TRASH) continue;
          nPart++;
          seenGroup[g] = 1;
        }
        l.push(r);
        continue;
      }
      if (nPart >= MAX_TRASH) continue;
      nPart++;
      l.push(r);
    }
    if (!l.length) { delete m[TRASH_KEY]; schedulePersist(); return; }
    m[TRASH_KEY] = JSON.stringify({ v: 1, list: l });
    schedulePersist();
  }
  function pushTrash(rec) {
    if (!rec) return;
    const list = readTrash();
    list.unshift(rec);
    writeTrash(list);
  }
  /* 整体覆盖前的快照（v1.6.6）：导入替换 / 套用模板 会把 sjda_base 整个换掉，
   * 而这两种操作原先只有一句 confirm —— 点错一次，全部设定没了且**无处可恢复**。
   * 这里在写盘前把当前 base 存一份进回收站（kind='all'）。
   * 返回 true 表示真的存了（空设定没什么可救 → 不占额度，也不要在文案里承诺"已留存"）。 */
  function pushSnapshot(reason) {
    const info = readBaseInfo();
    if (info.legacy) {
      /* 旧结构：存原始 v1 快照（只用于备份 / 导出，不参与恢复 —— 恢复时会被拒）。 */
      const raw = readRawLegacy();
      if (!raw) return false;
      pushTrash({ at: Date.now(), kind: 'all', reason: String(reason || '整体覆盖前'), base: raw, legacy: true });
      return true;
    }
    const cur = info.base;
    if (!countItems(cur)) return false;      // 空设定没什么可救 → 不占额度
    pushTrash({
      at: Date.now(),
      kind: 'all',
      reason: String(reason || '整体覆盖前'),
      base: JSON.parse(JSON.stringify(cur)),   // 深拷贝：之后写 base 不会改到快照
    });
    return true;
  }
  // 相对时间（只用于展示「多久之前删的」；abs 时间对用户没意义）
  function agoText(ts) {
    const d = Math.max(0, Date.now() - (Number(ts) || 0));
    const mi = Math.floor(d / 60000);
    if (mi < 1) return '刚刚';
    if (mi < 60) return mi + ' 分钟前';
    const h = Math.floor(mi / 60);
    if (h < 24) return h + ' 小时前';
    return Math.floor(h / 24) + ' 天前';
  }
  function clearTrash() {
    writeTrash([]);
  }
  /* 旧结构（v1）的回收站记录：v2 聊天里不恢复（只展示 / 可清空）。 */
  function isV1TrashRec(rec) {
    if (!rec) return false;
    if (rec.kind === 'cat') return true;
    if (rec.kind === 'item' && rec.item) {
      if (Object.prototype.hasOwnProperty.call(rec.item, 'body')) return true;
      if (rec.item.rel && !rec.item.rel.kind) return true;
    }
    if (rec.kind === 'all' && rec.base && rec.base.v !== 2) return true;
    return false;
  }
  /* 恢复一条（组记录 = 恢复整组）。返回 { ok, msg }（msg 是人话结论，toast 与测试都用它）。
   * 同 id 已在目标位置 → 不重复插入（防止"恢复两次变成两条"）。 */
  function restoreTrash(i) {
    if (isLegacyChat()) return { ok: false, msg: '旧结构为只读：回收站记录请先迁移或导出。' };
    const list = readTrash();
    const rec = list[Number(i)];
    if (!rec) return { ok: false, msg: '没有这条删除记录。' };
    if (isV1TrashRec(rec)) return { ok: false, msg: '这是旧结构（v1）的记录，不支持恢复到新结构。' };
    const base = readBase();
    let msg = '';

    /* 整体快照：把当前设定整个换成这一份；换之前先把当前这份也留一份。 */
    if (rec.kind === 'all') {
      if (!Array.isArray(rec.base.cats)) return { ok: false, msg: '这份快照已损坏，无法恢复。' };
      const snap = normBase(JSON.parse(JSON.stringify(rec.base)));
      const cur = base;
      const keep = countItems(cur) || (cur.cats || []).length;
      list.splice(Number(i), 1);
      if (keep) {
        list.unshift({
          at: Date.now(), kind: 'all', reason: '恢复快照前的当前设定',
          base: JSON.parse(JSON.stringify(cur)),
        });
      }
      writeTrash(list);
      UI.catId = null; UI.itemId = null; UI.mode = 'read';
      writeBase(snap);
      tplUsedWrite(null);
      inject(); rerender();
      return {
        ok: true,
        msg: '已整体换回「' + String(rec.reason || '覆盖前') + '」的设定（'
          + (snap.cats || []).length + ' 个分类 / ' + countRenderItems(snap) + ' 条）。'
          + (keep ? '换之前的这份也留了一份，可以再换回来。' : ''),
      };
    }

    if (rec.kind === 'item' && rec.group) {
      /* 组恢复：先父后子 / 先端点后关系 —— 插入顺序按原 idx 升序（parent 的 idx 通常在前）；
       * parent 与 rel.a/b 指向的都是 id，同组条目都在一次恢复里重建，天然重绑。
       * v6.5.0：恢复时逐条归一化（normItem / normRelItem），坏记录跳过。 */
      const gid = rec.group;
      const group = list.filter((x) => x && x.group === gid)
        .slice().sort((a, b) => (Number(a.idx) || 0) - (Number(b.idx) || 0));
      const rest = list.filter((x) => !(x && x.group === gid));
      let added = 0, rels = 0;
      for (const g of group) {
        const it = g.item;
        if (!it) continue;
        let c;
        if (it.rel) {
          const rit = normRelItem(it);
          if (!rit) continue;
          c = ensureRelCat(base);
          c.items = c.items || [];
          if (c.items.some((x) => x && x.id === rit.id)) continue;
          c.items.push(JSON.parse(JSON.stringify(rit)));
          rels++;
          continue;
        }
        c = findCat(base, g.catId) || (base.cats || []).find((x) => x.name === String(g.catName || '').trim());
        if (!c) continue;
        const nit = normItem(it, String(c.name || g.catName || '').trim());
        if (!nit) continue;
        c.items = c.items || [];
        if (c.items.some((x) => x && x.id === nit.id)) continue;
        const at = Math.max(0, Math.min(Number(g.idx) || 0, c.items.length));
        c.items.splice(at, 0, nit);
        added++;
      }
      writeTrash(rest);
      if (!added && !rels) return { ok: false, msg: '这些条目已经在设定里了，无需恢复。' };
      writeBase(base);
      inject(); rerender();
      return { ok: true, msg: '已恢复这一组共 ' + (added + rels) + ' 条' + (rels ? '（其中关系 ' + rels + ' 条）' : '') + '。' };
    }

    if (rec.kind === 'item') {
      if (rec.item && rec.item.rel) {
        const rit = normRelItem(rec.item);
        if (!rit) return { ok: false, msg: '这条记录已损坏，无法恢复。' };
        const rc = ensureRelCat(base);
        if (!rc.items.some((x) => x && x.id === rit.id)) rc.items.push(rit);
        writeBase(base);
        list.splice(Number(i), 1);
        writeTrash(list);
        inject(); rerender();
        return { ok: true, msg: '已恢复 1 条关系。' };
      }
      const it = normItem(rec.item, String(rec.catName || '').trim());
      if (!it) return { ok: false, msg: '这条记录已损坏，无法恢复。' };
      let c = findCat(base, rec.catId) ||
              (base.cats || []).find((x) => x.name === String(rec.catName || '').trim());
      if (!c) return { ok: false, msg: '原分类已不在（分类固定为 8 类），无法恢复。' };
      c.items = c.items || [];
      if (c.items.some((x) => x && x.id === it.id)) return { ok: false, msg: '这一条已经在分类里了，无需恢复。' };
      const at = Math.max(0, Math.min(Number(rec.idx) || 0, c.items.length));
      c.items.splice(at, 0, it);
      msg = '已恢复「' + c.name + '」里的 1 条。';
    } else {
      return { ok: false, msg: '不认识的删除记录。' };
    }

    writeBase(base);
    list.splice(Number(i), 1);
    writeTrash(list);
    inject(); rerender();
    return { ok: true, msg: msg };
  }

  // 始终返回**当前**聊天的元数据对象。
  // 注意：不能缓存这个对象——ST 可能在任意时刻用 updateChatMetadata() 换掉整个引用。
  function meta() {
    const c = ctx();
    if (!c.chatMetadata) {
      // 极端兜底：context 里没有 chatMetadata（版本差异）→ 自建一个挂在 context 上，
      // 但更可靠的是走 updateChatMetadata，这里只在两者都缺时用。
      if (typeof c.updateChatMetadata === 'function') c.updateChatMetadata({});
      const c2 = ctx();
      if (c2.chatMetadata) return c2.chatMetadata;
      return {};
    }
    return c.chatMetadata;
  }
  /* ---------- 1.4 聊单元数据槽位（v1.6.4 整理；语义与逐个手写时完全一致）----------
   * 背景：pending / miss / hits / req / draft 五组 read/write 原是手抄的同构代码
   *（读：坏数据返回默认值、绝不抛异常；写：空值即删键 + 排队落盘），合计约 70 行。
   * 抽成工厂后，新增一个槽位只要 4 行。
   *
   * ⚠️ 三条必须守住的语义（它们属于业务、不属于 KV，所以由调用方传进来）：
   *   ① **默认值必须是"工厂函数"**，不能是同一个字面量对象 ——
   *      调用方会就地修改 readPending() 的返回值（`pend.items = ...`），
   *      共享同一个引用会互相污染（这是最容易在抽取时踩的一脚）。
   *   ② accept：结构不对的脏数据一律退回默认值，绝不让它进业务层。
   *   ③ isEmpty：每个槽对"空"的定义不同（items 空 / 无键 / text 空），空即删键，不留空壳。
   */
  function kvSlot(key, makeFallback, accept, isEmpty) {
    return {
      read() {
        try {
          const raw = meta()[key];
          if (!raw) return makeFallback();
          const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
          return (accept ? accept(o) : o) || makeFallback();
        } catch (e) { return makeFallback(); }
      },
      write(v) {
        const m = meta();
        if (isEmpty ? isEmpty(v) : v == null) delete m[key];
        else m[key] = JSON.stringify(v);
        schedulePersist();
      },
    };
  }

  function persist() {
    try {
      const c = ctx();
      // 首选 saveMetadata（= saveChatConditional，真正落盘）。
      // 若不可用，退到 saveMetadataDebounced；再退到 saveChat。
      if (typeof c.saveMetadata === 'function') {
        const p = c.saveMetadata();
        if (p && p.catch) p.catch((e) => warn('保存元数据失败', e));
        return;
      }
      if (typeof c.saveMetadataDebounced === 'function') { c.saveMetadataDebounced(); return; }
      if (typeof c.saveChat === 'function') {
        const p = c.saveChat();
        if (p && p.catch) p.catch((e) => warn('保存聊天失败', e));
        return;
      }
      warn('没有可用的保存接口，设定可能无法落盘。');
    } catch (e) { warn('保存元数据失败', e); }
  }

  // 自动落盘：每次改动后延迟 persist 一次，避免刷屏式的 saveMetadata 请求。
  // 这是**主通道**——用户不该为了保存而记得点按钮。手动按钮只是保险。
  let autosaveTimer = null;
  let autosavePending = false;
  let autosaveMetaRef = null;
  function schedulePersist() {
    autosavePending = true;
    try { autosaveMetaRef = meta(); } catch (e) { autosaveMetaRef = null; }
    try {
      if (autosaveTimer) clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(() => {
        autosaveTimer = null;
        if (!autosavePending) return;
        let sameChat = true;
        try { if (autosaveMetaRef && meta() !== autosaveMetaRef) sameChat = false; } catch (e) {}
        autosavePending = false;
        autosaveMetaRef = null;
        if (!sameChat) { warn('检测到已切换聊天，取消上一个聊天的延迟落盘（避免误写新聊天）。'); return; }
        persist();
      }, AUTOSAVE_DELAY);
    } catch (e) { autosavePending = false; autosaveMetaRef = null; persist(); }   // 定时器不可用（极端环境）→ 立即落盘，宁多勿漏
  }
  // 真正落盘一次（若还有待落盘的改动）。用于关面板 / 切后台 / 卸载这些"必须结算"的时刻。
  function flushPersist() {
    try {
      if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
      if (autosavePending) {
        let sameChat = true;
        try { if (autosaveMetaRef && meta() !== autosaveMetaRef) sameChat = false; } catch (e) {}
        autosavePending = false;
        autosaveMetaRef = null;
        if (!sameChat) return false;
        persist();
        return true;
      }
    } catch (e) { warn('结账落盘失败', e); }
    return false;
  }
  // 手动保存（保险阀）：改动其实已自动落盘，这里只是让用户能主动确认一次。
  function saveNow() {
    try {
      const raw = meta()[KEY];
      if (typeof raw !== 'string' || !raw) {
        warn('保存失败：当前聊天元数据里没有 ' + KEY + '。');
        toast('warning', '没找到要保存的设定（可能还没写入过）。');
        return false;
      }
      flushPersist();      // 先结清待写的
      persist();           // 再无条件落一次盘，确保用户点这一下真的写进去了
      const n = countItems(readBase());
      log('手动保存：' + KEY + ' 长度 =', raw.length, '｜设定 =', n, '条');
      toast('success', `已保存到聊天文件（${n} 条设定）。`);
      return true;
    } catch (e) {
      warn('手动保存失败', e);
      toast('error', '保存失败：' + e.message);
      return false;
    }
  }

  /* ---------- 2. 把设定渲染成注入文本（v2：字段模板 + 地理树 + 固定关系） ---------- */
  function countItems(base) {
    /* v5.0.0：玩家条目不占 8 类条目数（模板判空 / 导入计数 / 设定统计都不含它）
     * v6.5.0：关系条目（人物关系隐藏分类）也不计入条目数 */
    return (base.cats || []).reduce((n, c) => {
      if (String(c.name || '') === REL_CAT_NAME) return n;
      return n + (c.items ? c.items.filter((x) => x && !isPlayerItem(x) && !x.rel).length : 0);
    }, 0);
  }
  function titleOf(base, id) {
    const loc = findItemById(base, id);
    if (!loc || !loc.item) return null;
    return String(loc.item.title || '').trim() || '（未命名条目）';
  }
  function relEndMatches(def, loc) {
    if (!def || !loc) return false;
    if (Array.isArray(def.anyOf)) return def.anyOf.some((x) => relEndMatches(x, loc));
    if (def.cat !== loc.cat) return false;
    if (def.sub) {
      const sub = String(loc.item.sub || defaultSub(loc.cat));
      if (sub !== def.sub) return false;
    }
    return true;
  }
  function relEndsOk(kind, la, lb) {
    const d = REL_DEFS[kind];
    if (!d) return false;
    return relEndMatches(d.ends[0], la) && relEndMatches(d.ends[1], lb);
  }

  /* 一次遍历建关系索引（渲染 / 表单 / 连带注入共用）。
   * 悬空端点（条目被删）与端点类型不符的边**直接忽略**，但不删存储 —— 读时非破坏。
   * 端点若被停用（on=false）也视为不在场。 */
  /* v6.5.0：关系索引按 base 对象缓存（同一轮 inject / 面板渲染里 playerBlockText / renderText / sizeReport 共用）。 */
  let relIndexCache = new WeakMap();
  function relIndex(base) {
    if (base && typeof base === 'object') {
      const hit = relIndexCache.get(base);
      if (hit) return hit;
    }
    const R = { role: [], orgrel: [], addrBy: {}, ownerOf: {}, ownBy: {}, affilBy: {}, membersOf: {}, placeBy: {}, placesAt: {}, placeMerged: {}, masterOf: {}, petsOf: {}, aboutOf: {}, linkedBy: {} };
    const placeRaw = [];
    const loc = {};
    for (const c of ((base && base.cats) || [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) if (it && it.id) loc[it.id] = { cat: c.name, item: it };
    }
    const nameOf = (id) => {
      const l = loc[id];
      if (!l) return null;
      return String(l.item.title || '').trim() || '（未命名条目）';
    };
    R.nameMap = {};
    for (const id of Object.keys(loc)) if (isItemOn(loc[id].item)) R.nameMap[id] = nameOf(id);
    const relCat = ((base && base.cats) || []).find((c) => c.name === REL_CAT_NAME);
    for (const r of ((relCat && relCat.items) || [])) {
      if (!r || !r.rel || !isItemOn(r)) continue;
      const kind = String(r.rel.kind || '');
      const a = String(r.rel.a || ''), b = String(r.rel.b || '');
      const la = loc[a], lb = loc[b];
      if (!la || !lb) continue;
      if (!isItemOn(la.item) || !isItemOn(lb.item)) continue;
      if (!relEndsOk(kind, la, lb)) continue;
      const ab = String(r.rel.ab || '').trim();
      const ba = String(r.rel.ba || '').trim();
      const na = nameOf(a), nb = nameOf(b);
      if (kind === 'role') R.role.push({ id: r.id, a, b, ab, ba, na, nb });
      else if (kind === 'place') placeRaw.push({ edgeId: r.id, a: a, b: b, label: ab });
      else if (kind === 'orgrel') R.orgrel.push({ id: r.id, a, b, ab, ba, na, nb });
      else if (kind === 'addr') R.addrBy[a] = { id: b, name: nb };
      else if (kind === 'own') {
        R.ownerOf[a] = { id: b, name: nb };
        (R.ownBy[b] = R.ownBy[b] || []).push({ id: a, name: na });
      } else if (kind === 'affil') {
        (R.affilBy[a] = R.affilBy[a] || []).push({ id: b, name: nb, label: ab });
        (R.membersOf[b] = R.membersOf[b] || []).push({ id: a, name: na, label: ab });
      } else if (kind === 'master') {
        R.masterOf[a] = { id: b, name: nb };
        (R.petsOf[b] = R.petsOf[b] || []).push({ id: a, name: na });
      }       else if (kind === 'about') {
        (R.aboutOf[a] = R.aboutOf[a] || []).push({ id: b, name: nb, cat: lb.cat });
        (R.linkedBy[b] = R.linkedBy[b] || []).push({ id: a, name: na });
      }
    }
    /* v4.0.14：R8 位置按地理树折叠 —— 同一势力同一地理链只保留最具体的一处（规则见 foldPlaceEdges）。
     * 读时兜底：旧数据里已有的冗余边（学校同时挂 北京 + 海淀区）不再重复显示 / 注入。 */
    const placeByA = {};
    for (const p of placeRaw) (placeByA[p.a] = placeByA[p.a] || []).push(p);
    for (const a of Object.keys(placeByA)) {
      const f = foldPlaceEdges(base, placeByA[a].map((p) => ({ edgeId: p.edgeId, b: p.b, label: p.label })));
      const keepLabel = {};
      for (const k of (f.keep || [])) keepLabel[k.b] = k.label || '';
      for (const d of (f.dropped || [])) {
        (R.placeMerged[a] = R.placeMerged[a] || []).push({
          from: nameOf(d.b), to: nameOf(d.into), fromLabel: d.label || '', toLabel: keepLabel[d.into] || '',
        });
      }
      for (const k of (f.keep || [])) {
        (R.placeBy[a] = R.placeBy[a] || []).push({ id: k.b, name: nameOf(k.b), label: k.label || '' });
        (R.placesAt[k.b] = R.placesAt[k.b] || []).push({ id: a, name: nameOf(a), label: k.label || '' });
      }
    }
    if (base && typeof base === 'object') { try { relIndexCache.set(base, R); } catch (e) {} }
    return R;
  }
  /* 渲染上下文：关系索引只建一次（renderText / sizeReport / 面板共用）。 */
  function renderCtx(base) {
    const full = base || emptyBase();
    return { full, rel: relIndex(full) };
  }

  /* 关系型字段的汇总串（t:'rel' 的字段在注入里输出什么）。 */
  function relFieldValue(it, f, ctx) {
    const R = (ctx && ctx.rel) || {};
    const fm = FIELD_REL[f.rel];
    if (!fm || !it) return '';
    const withLabel = (x) => x.name + (x.label ? '（' + x.label + '）' : '');
    if (f.rel === 'affil') return (R.affilBy[it.id] || []).map(withLabel).join('、');
    if (f.rel === 'place') return (R.placeBy[it.id] || []).map(withLabel).join('、');
    if (f.rel === 'member') return (R.membersOf[it.id] || []).map(withLabel).join('、');
    if (f.rel === 'own') return (R.ownBy[it.id] || []).map((x) => x.name).join('、');
    if (f.rel === 'pet') return (R.petsOf[it.id] || []).map((x) => x.name).join('、');
    if (f.rel === 'master') { const b = R.masterOf[it.id]; return b ? b.name : ''; }
    if (f.rel === 'owner') { const b = R.ownerOf[it.id]; return b ? b.name : ''; }
    if (f.rel === 'aboutRole' || f.rel === 'aboutOrg' || f.rel === 'aboutGeo') {
      const want = fm.cat;
      return (R.aboutOf[it.id] || []).filter((x) => x.cat === want).map((x) => x.name).join('、');
    }
    return '';
  }

  /* R1 / R5 的单边挂聚合行 + R2 常住地址行（v2）。
   *   · 只认**本轮注入里**的端点；两端都在 → 挂到文档顺序靠前的一端（单边挂，可预测、不重复）；
   *   · 同 (host, other) 的多条关系聚合为一行 `关系：沈砚（同学、恋人）`；
   *   · R2 只挂角色端：`常住地址：北京`。 */
  function relHangLines(base, full, R) {
    const out = {};
    const pos = {};
    let n = 0;
    for (const c of ((base && base.cats) || [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) if (it && isItemOn(it)) pos[it.id] = n++;
    }
    const rows = {}, at = {};
    const push = (host, otherId, role) => {
      if (!Object.prototype.hasOwnProperty.call(pos, host)) return;
      const nm = (R && R.nameMap && R.nameMap[otherId]) || null;
      const key = host + '\u0001' + otherId;
      if (at[key] == null) {
        at[key] = (rows[host] = rows[host] || []).length;
        rows[host].push({ id: otherId, roles: [] });
      }
      const row = rows[host][at[key]];
      if (role && row.roles.indexOf(role) < 0) row.roles.push(role);
    };
    const edges = [].concat((R && R.role) || [], (R && R.orgrel) || []);
    for (const e of edges) {
      const aOn = Object.prototype.hasOwnProperty.call(pos, e.a);
      const bOn = Object.prototype.hasOwnProperty.call(pos, e.b);
      if (!aOn && !bOn) continue;
      /* v4.0.2：两端称谓都有 → 两端各挂本端方向的词（a 端用 ba、b 端用 ab），不再拿一个词冒充双向；
       * 只写了一个方向（AI 常只写甲称）→ 只挂在「说得通」的那一端（b 端：a（ab）），不反着说。 */
      const ab = e.ab || '', ba = e.ba || '';
      if (ab && ba) {
        if (aOn) push(e.a, e.b, ba);
        if (bOn) push(e.b, e.a, ab);
      } else if (ab) {
        if (bOn) push(e.b, e.a, ab);
      } else if (ba) {
        if (aOn) push(e.a, e.b, ba);
      }
    }
    for (const hid of Object.keys(rows)) {
      out[hid] = rows[hid].map((x) => '关系：' + ((R && R.nameMap && R.nameMap[x.id]) || '（未命名条目）')
        + (x.roles.length ? '（' + x.roles.join('、') + '）' : ''));
    }
    for (const aid of Object.keys((R && R.addrBy) || {})) {
      if (!Object.prototype.hasOwnProperty.call(pos, aid)) continue;
      const geo = R.addrBy[aid];
      if (!geo) continue;
      const nm = (R && R.nameMap && R.nameMap[geo.id]) || geo.name || '';
      out[aid] = ['常住地址：' + nm].concat(out[aid] || []);
    }
    /* R8 位置：地理端也挂一行（势力端由模板字段「位置」输出）。
     * v4.0.14：折叠后某势力的最具体地点不在本轮注入集合（pos）里时，挂到最近的在场的祖先下，
     * 标注具体地点：`势力：青藤中学（海淀区·主校区）` —— 海淀区、学校都不在场也不丢「北京有这所学校」。 */
    const geoHang = {};
    const seenHang = {};
    const addHang = (gid, aId, name, label) => {
      if (!Object.prototype.hasOwnProperty.call(pos, gid)) return;
      /* v6.5.0：去重键带上标签 —— 同一势力在同一地理下挂多个校区（不同甲称）时不能误合并。 */
      const key = gid + '\u0001' + aId + '\u0001' + (label || '');
      if (seenHang[key]) return;
      seenHang[key] = 1;
      (geoHang[gid] = geoHang[gid] || []).push({ name: name, label: label || '' });
    };
    for (const gid of Object.keys((R && R.placesAt) || {})) {
      for (const x of (R.placesAt[gid] || [])) addHang(gid, x.id, x.name, x.label);
    }
    const gTree = geoTreeIndex(full || base);
    for (const aId of Object.keys((R && R.placeBy) || {})) {
      const aName = (R && R.nameMap && R.nameMap[aId]) || titleOf(full || base, aId) || '（未命名条目）';
      for (const x of (R.placeBy[aId] || [])) {
        if (!x || !x.id) continue;
        if (Object.prototype.hasOwnProperty.call(pos, x.id)) continue;   // 地点本身在场 → 上面已挂
        const anc = geoAncestorIdsIn(gTree, x.id);
        let host = '';
        for (let i = anc.length - 1; i >= 0; i--) {
          if (Object.prototype.hasOwnProperty.call(pos, anc[i])) { host = anc[i]; break; }
        }
        if (!host) continue;
        const bIt = gTree.byId[x.id];
        const bTitle = bIt ? (String(bIt.title || '').trim() || '（未命名条目）') : '';
        addHang(host, aId, aName, bTitle + (x.label ? '·' + x.label : ''));
      }
    }
    for (const gid of Object.keys(geoHang)) {
      if (!geoHang[gid].length) continue;
      const line = '势力：' + geoHang[gid].map((x) => x.name + (x.label ? '（' + x.label + '）' : '')).join('、');
      out[gid] = (out[gid] || []).concat([line]);
    }
    return out;
  }

  /* 单条的注入行（缩进由 depth 决定；地理树按层递归）。 */
  function itemRenderLines(it, cat, sub, full, R, hang, depth) {
    if (!it || !isItemOn(it)) return [];
    const ind = '  '.repeat(depth || 0);
    const cont = ind + '  ';
    const title = String(it.title || '').trim() || '（未命名条目）';
    let head = '- ' + title;
    if (cat === '地理环境') {
      const anc = geoAncestors(full, it);
      if (anc.length) head += '（所在：' + anc.map((x) => String(x.title || '').trim()).join(' > ') + '）';
    }
    const lines = [ind + head];
    const fs = fieldsOf(cat, sub);
    for (const f of fs) {
      if (PLAN_FIELD_KEYS.indexOf(f.k) >= 0) continue;     // v6.6.0：长期规划 / 规划进展不进普通条目正文（只在【人物长期规划 · 背景】块里按在场注入）
      let val = f.t === 'rel' ? relFieldValue(it, f, { rel: R }) : String((it.fields || {})[f.k] == null ? '' : it.fields[f.k]);
      val = val.replace(/\r\n?/g, '\n').replace(/\s+$/, '');
      if (!val) continue;                  // 空字段（可空）整行省略
      const parts = val.split('\n');
      lines.push(cont + f.k + '：' + parts[0]);
      for (let i = 1; i < parts.length; i++) lines.push(cont + '  ' + parts[i]);
    }
    for (const ln of ((hang && hang[it.id]) || [])) lines.push(cont + ln);
    if (isGodMode() && isPlayerItem(it) && it.playerExt) {
      const extG = normPlayerExt(it.playerExt);
      const curByIdG = {}; for (const cu of extG.money.currencies) curByIdG[cu.id] = cu;
      const acctParts = extG.money.accounts.map((a) => {
        const cu = curByIdG[a.cur];
        return cu ? (a.name + ' ' + fmtMoney(cu, a.balance)) : '';
      }).filter(Boolean);
      if (acctParts.length) lines.push(cont + '金钱：' + acctParts.join('、'));
      const debtParts = extG.money.debts.map((d) => {
        const cu = curByIdG[d.cur];
        return cu ? ('欠' + creditorName(full, d) + ' ' + fmtMoney(cu, d.amount) + (d.note ? '（' + d.note + '）' : '')) : '';
      }).filter(Boolean);
      if (debtParts.length) lines.push(cont + '负债：' + debtParts.join('、'));
      const carryParts = extG.items.filter((x) => !x.loc).map((x) => x.name + (x.qty > 1 ? '×' + x.qty : ''));
      if (carryParts.length) lines.push(cont + '随身物品：' + carryParts.join('、'));
    }
    return lines;
  }

  /* 地理环境：按父子关系缩进输出（祖先链由 activeBase 补齐，所以命中节点一定能在场）。 */
  function renderGeoLines(c, full, R, hang) {
    const items = (c.items || []).filter(isItemOn);
    const byId = {};
    for (const it of items) byId[it.id] = it;
    const children = {};
    const roots = [];
    for (const it of items) {
      const p = (it.parent && byId[it.parent] && it.parent !== it.id) ? it.parent : null;
      if (p) (children[p] = children[p] || []).push(it);
      else roots.push(it);
    }
    const out = [];
    const seen = {};
    const walk = (it, depth) => {
      if (seen[it.id]) return;
      seen[it.id] = 1;
      out.push(...itemRenderLines(it, '地理环境', '', full, R, hang, Math.min(depth, 6)));
      for (const ch of (children[it.id] || [])) walk(ch, depth + 1);
    };
    for (const r of roots) walk(r, 0);
    for (const it of items) if (!seen[it.id]) walk(it, 0);
    return out;
  }

  /* =====================================================================
   * 玩家（v5.0.0）：单玩家 = 隐藏「角色·人物」条目（id=player）+ playerExt
   * 需求 / 方案见 _docs/需求-玩家页.md、_docs/优化方案-玩家页.md
   * ===================================================================== */
  const PLAYER_ID = 'player';
  /* v5.0.0 修正：默认名存 ST 宏 `<user>` —— 注入前由 ST 的 substituteParams 换成当前用户角色名
   *（桌面编辑器没有 persona，也统一存宏；导入旧数据 / 旧默认「玩家」读取时迁移成宏）。 */
  const PLAYER_DEFAULT_NAME = '<user>';
  const PLAYER_LEGACY_NAME = '玩家';       // 初版默认名：迁移用 + AI 写 `~ 角色｜玩家｜…` 的兼容别名
  const PLAYER_FIELDS = [
    { k: '性别', t: 'line' }, { k: '年龄', t: 'line' }, { k: '性格', t: 'line' }, { k: '种族', t: 'line' },
    { k: '外貌', t: 'text' }, { k: '衣装', t: 'text' }, { k: '爱好', t: 'line' }, { k: '习惯', t: 'line' }, { k: '性癖', t: 'line' }, { k: '补充', t: 'text' },
    /* v6.3.0：补 性格 / 内心想法；内心想法仅上帝模式（用户不扮演该角色时）可写、注入、显示 */
    { k: '当前动作', t: 'text' }, { k: '内心想法', t: 'text' },
    /* v6.6.0：长期规划（作者锁定）/ 规划进展（副 API 记已发生；只注入在场） */
    { k: '长期规划', t: 'text' }, { k: '规划进展', t: 'text' },
  ];
  const PLAYER_AI_FIELDS = ['年龄', '性格', '种族', '外貌', '衣装', '爱好', '习惯', '性癖', '补充', '当前动作', '规划进展'];   // AI 可写；名称 / 性别 / 长期规划 禁改（上帝模式放开常规字段，见 weUpdV2Player）
  const ROLE_STATE_FIELDS = ['当前动作', '内心想法'];
  const STATE_FIELD_LIMIT = { '当前动作': 30, '内心想法': 30 };
  const PLAYER_INJECT_KEY = 'sjda_pinject';                                  // 全局开关（默认开；'0' 关）

  /* ---------- v6.3.0 叙事视角（玩法模式：玩家 / 观察 / 上帝）· 按聊天存 ----------
   * player   = 玩家做决定；AI 充分演活用户输入并在互动中自然写出日常动作/神态/简短应答（默认）
   * observer = AI 按性格与处境让玩家角色自主行动、发起对话与日常取舍，仅避免不可逆重大抉择
   * god      = 用户不扮演该角色：玩家条目按普通「角色·人物」渲染与写入，AI 自然演绎 */
  const PLAY_MODE_KEY = 'sjda_playmode';
  const PLAY_MODES = ['player', 'observer', 'god'];
  const PLAY_MODE_LABEL = { player: '玩家模式', observer: '观察模式', god: '上帝模式' };
  const playModeSlot = kvSlot(PLAY_MODE_KEY,
    () => 'player',
    (o) => (PLAY_MODES.indexOf(String(o)) >= 0 ? String(o) : 'player'),
    (v) => !v || v === 'player');
  function readPlayMode() { try { return playModeSlot.read(); } catch (e) { return 'player'; } }
  function writePlayMode(m) { playModeSlot.write(PLAY_MODES.indexOf(String(m)) >= 0 ? String(m) : 'player'); }
  function isGodMode() { return readPlayMode() === 'god'; }

  function isPlayerItem(it) { return !!(it && it.player === true); }
  function isUserMacroName(s) {
    const t = String(s == null ? '' : s).trim();
    return /^<\s*user\s*>$/i.test(t) || /^\{\{\s*user\s*\}\}$/i.test(t);
  }
  /* 名称命中（v5.0.0 修）：普通条目按标题全等；玩家条目标题为 <user> 宏时，额外认
   * <user> / {{user}} / 当前 persona 名 / 「玩家」——AI 在 prompt 里看到的是替换后的真名，
   * 写 ~ 或 = 时可能写真名；玩家改成自定义名字后只认自定义名（防与同名 persona 冲突）。 */
  function titleHitsItem(it, target) {
    if (!it) return false;
    const t = String(target == null ? '' : target).trim();
    if (!t) return false;
    if (String(it.title || '').trim() === t) return true;
    if (!isPlayerItem(it)) return false;
    const own = String(it.title || '').trim();
    if (!isUserMacroName(own)) return false;
    if (isUserMacroName(t) || t === PLAYER_LEGACY_NAME) return true;
    try { const w = curPersona(); const pn = String((w && w.name) || '').trim(); if (pn && pn === t) return true; } catch (e) {}
    return false;
  }
  function playerOf(base) {
    for (const c of ((base && base.cats) || [])) {
      if (!c || c.name !== '角色') continue;
      for (const it of (c.items || [])) if (isPlayerItem(it)) return it;
    }
    return null;
  }
  function playerCatOf(base) { return ((base && base.cats) || []).find((c) => c && c.name === '角色') || null; }
  function emptyPlayerExt() { return { money: { base: '', currencies: [], accounts: [], debts: [] }, items: [] }; }
  function playerExtOf(it) {
    if (!it) return emptyPlayerExt();
    if (!it.playerExt || typeof it.playerExt !== 'object') it.playerExt = emptyPlayerExt();
    if (!it.playerExt.money || typeof it.playerExt.money !== 'object') it.playerExt.money = emptyPlayerExt().money;
    for (const k of ['currencies', 'accounts', 'debts']) if (!Array.isArray(it.playerExt.money[k])) it.playerExt.money[k] = [];
    if (!Array.isArray(it.playerExt.items)) it.playerExt.items = [];
    return it.playerExt;
  }
  /* 玩家扩展数据归一：非破坏 + 确定性兜底 id（不发随机 id，保重放同构）。 */
  function normPlayerExt(ext) {
    const src = (ext && typeof ext === 'object') ? ext : {};
    const msrc = (src.money && typeof src.money === 'object') ? src.money : {};
    const money = { base: '', currencies: [], accounts: [], debts: [] };
    const curIds = {};
    (Array.isArray(msrc.currencies) ? msrc.currencies : []).forEach((c0, ci) => {
      if (!c0 || typeof c0 !== 'object') return;
      const name = String(c0.name == null ? '' : c0.name).trim();
      if (!name) return;
      let id = String(c0.id || '').trim() || ('c' + (ci + 1));
      if (curIds[id]) id = id + '_' + ci;
      const units = [];
      (Array.isArray(c0.units) ? c0.units : []).forEach((u0) => {
        const u = (u0 && typeof u0 === 'object') ? u0 : { name: String(u0 == null ? '' : u0) };
        const un = String(u.name == null ? '' : u.name).trim();
        if (!un) return;
        const step = units.length === 0 ? 1 : Math.max(2, Math.floor(Number(u.step) || 10));
        units.push({ name: un, step: step });
      });
      if (!units.length) units.push({ name: '元', step: 1 });
      const rateN = Number(c0.rate);
      const cur = { id, name, symbol: String(c0.symbol == null ? '' : c0.symbol).trim(), units, rate: (Number.isFinite(rateN) && rateN > 0) ? rateN : 1 };
      curIds[id] = cur;
      money.currencies.push(cur);
    });
    money.base = String(msrc.base || '').trim();
    if (!curIds[money.base]) money.base = money.currencies.length ? money.currencies[0].id : '';
    if (curIds[money.base]) curIds[money.base].rate = 1;
    (Array.isArray(msrc.accounts) ? msrc.accounts : []).forEach((a0, ai) => {
      if (!a0 || typeof a0 !== 'object') return;
      const name = String(a0.name == null ? '' : a0.name).trim();
      if (!name) return;
      const cur = curIds[String(a0.cur || '')] ? String(a0.cur) : money.base;
      if (!cur) return;
      money.accounts.push({ id: String(a0.id || '').trim() || ('a' + (ai + 1)), name, cur, balance: Math.max(0, Math.floor(Number(a0.balance) || 0)) });
    });
    (Array.isArray(msrc.debts) ? msrc.debts : []).forEach((d0, di) => {
      if (!d0 || typeof d0 !== 'object') return;
      const cred = String(d0.creditor == null ? '' : d0.creditor).trim();
      const amt = Math.max(0, Math.floor(Number(d0.amount) || 0));
      if (!cred || amt <= 0) return;
      const cur = curIds[String(d0.cur || '')] ? String(d0.cur) : money.base;
      if (!cur) return;
      const one = { id: String(d0.id || '').trim() || ('d' + (di + 1)), creditor: cred, cur, amount: amt };
      const ref = String(d0.ref || '').trim(); if (ref) one.ref = ref;
      const note = String(d0.note == null ? '' : d0.note).trim(); if (note) one.note = note;
      money.debts.push(one);
    });
    const items = [];
    (Array.isArray(src.items) ? src.items : []).forEach((i0, ii) => {
      if (!i0 || typeof i0 !== 'object') return;
      const name = String(i0.name == null ? '' : i0.name).trim();
      if (!name) return;
      const one = { id: String(i0.id || '').trim() || ('pi' + (ii + 1)), name, qty: Math.max(1, Math.floor(Number(i0.qty) || 1)), loc: String(i0.loc == null ? '' : i0.loc).trim() };
      const note = String(i0.note == null ? '' : i0.note).trim(); if (note) one.note = note;
      const relic = String(i0.relic || '').trim(); if (relic) one.relic = relic;
      items.push(one);
    });
    return { money, items };
  }
  function normPlayerItem(it) {
    let title = String(stripRefs(it && it.title)).trim();
    if (!title || title === PLAYER_LEGACY_NAME) title = PLAYER_DEFAULT_NAME;   // 旧默认「玩家」→ <user> 宏
    const src = (it && it.fields && typeof it.fields === 'object') ? it.fields : {};
    const fields = {};
    for (const f of PLAYER_FIELDS) {
      let v = src[f.k];
      /* v5.3.0 状态页：旧字段「当前状态」读归一为「当前动作」 */
      if ((v == null || v === '') && f.k === '当前动作') v = src['当前状态'];
      if (v == null || v === '') continue;
      fields[f.k] = stripRefs(v);
    }
    const out = { id: PLAYER_ID, title, sub: '人物', player: true, fields, playerExt: normPlayerExt(it && it.playerExt) };
    if (it && Array.isArray(it.trigger) && it.trigger.length) {
      const tr = it.trigger.map((x) => String(x == null ? '' : x).trim()).filter(Boolean).slice(0, 12);
      if (tr.length) out.trigger = tr;
    }
    if (it && it.sticky != null && Number.isFinite(Number(it.sticky))) out.sticky = Math.max(0, Math.min(9, Math.floor(Number(it.sticky))));
    if (it && it.follow === true) out.follow = true;
    if (it && it.lock === true) out.lock = true;
    if (it && it.orgLock === true) out.orgLock = true;
    if (it && it.on === false) out.on = false;
    return out;
  }
  /* 首次打开玩家页且本聊天无玩家 → 建条目。名称固定写 <user> 宏，注入时由 ST 换成当前用户角色名。读路径绝不调用。 */
  function ensurePlayer(base) {
    const pl = playerOf(base);
    if (pl) return { ok: true, item: pl, created: false };
    const c = playerCatOf(base);
    if (!c) return { ok: false, why: '缺少角色分类' };
    const it = { id: PLAYER_ID, title: PLAYER_DEFAULT_NAME, sub: '人物', player: true, fields: {}, playerExt: emptyPlayerExt() };
    c.items = c.items || [];
    c.items.push(it);
    return { ok: true, item: it, created: true };
  }
  /* ---------- 金钱换算（最小单位整数运算） ---------- */
  function curOf(ext, id) { const c = ((ext && ext.money && ext.money.currencies) || []).find((x) => x.id === id); return c || null; }
  function curFactor(cur) {
    let f = 1;
    for (let i = 1; i < ((cur && cur.units) || []).length; i++) f *= (cur.units[i].step || 1);
    return f;
  }
  /* 十进制币种返回小数位数（各级进位均为 10 的幂）；否则 -1（按逐级单位名显示）。 */
  function curDecimals(cur) {
    let digits = 0;
    const us = (cur && cur.units) || [];
    for (let i = 1; i < us.length; i++) {
      const s = us[i].step || 1;
      const lg = Math.log10(s);
      if (Math.abs(lg - Math.round(lg)) > 1e-9) return -1;
      digits += Math.round(lg);
    }
    return digits;
  }
  function fmtMoney(cur, minor) {
    if (!cur) return String(minor);
    const m = Math.max(0, Math.floor(Number(minor) || 0));
    const dig = curDecimals(cur);
    if (dig >= 0) {
      const v = m / curFactor(cur);
      return (dig > 0 ? v.toFixed(dig) : String(Math.round(v))) + cur.units[0].name;
    }
    const parts = [];
    let rem = m;
    for (let i = 0; i < cur.units.length; i++) {
      const uf = curFactor({ units: cur.units.slice(i) });
      const q = Math.floor(rem / uf);
      rem -= q * uf;
      if (q) parts.push(q + cur.units[i].name);
    }
    return parts.length ? parts.join(' ') : '0' + cur.units[0].name;
  }
  /* 金额表达式 → 最小单位整数（失败 null）：`320`、`10,000元`、`12.5`、`3银西可`、`2金加隆 3银西可`。 */
  function parseMoneyExpr(cur, expr) {
    if (!cur) return null;
    let s = String(expr == null ? '' : expr).trim();
    if (!s) return null;
    s = s.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
    s = s.replace(/[，,]/g, ' ').replace(/＋/g, '+').replace(/－/g, '-');
    if (/^[+-]/.test(s)) s = s.slice(1).trim();
    if (!s) return null;
    const f = curFactor(cur);
    const unitFactor = (idx) => { let x = 1; for (let i = idx + 1; i < cur.units.length; i++) x *= cur.units[i].step; return x; };
    let total = 0, any = false, pos = 0, m;
    const re = /(\d+(?:\.\d+)?)\s*([^\d\s+\-]+)?/g;
    while ((m = re.exec(s))) {
      if (s.slice(pos, m.index).trim()) return null;
      pos = re.lastIndex;
      const num = Number(m[1]);
      if (!Number.isFinite(num)) return null;
      const un = m[2] ? String(m[2]).trim() : '';
      if (un) {
        const idx = cur.units.findIndex((u) => u.name === un);
        if (idx < 0) return null;
        total += Math.round(num * unitFactor(idx));
      } else {
        if (!Number.isInteger(num) && curDecimals(cur) < 0) return null;
        total += Math.round(num * f);
      }
      any = true;
    }
    if (!any || s.slice(pos).trim()) return null;
    return total;
  }
  function parseSignedMoney(cur, expr) {
    const s = String(expr == null ? '' : expr).trim().replace(/＋/g, '+').replace(/－/g, '-');
    const m = s.match(/^([+-])?\s*(.+)$/);
    if (!m) return null;
    const minor = parseMoneyExpr(cur, m[2]);
    if (minor == null) return null;
    return { sign: (m[1] === '-') ? -1 : 1, minor };
  }
  /* 按表达式里的单位名推断币种（用于 `$ 负债｜债主｜+500元` 这类没写币种的写法）。 */
  function currencyForExpr(money, expr) {
    const s = String(expr || '').replace(/＋/g, '+').replace(/－/g, '-').replace(/^[+-]\s*/, '');
    const names = (s.match(/[^\d\s+\-.,，]+/g) || []).map((x) => x.trim()).filter(Boolean);
    const curs = (money && money.currencies) || [];
    for (const c of curs) for (const u of (c.units || [])) if (names.indexOf(u.name) >= 0) return c;
    if (!names.length && curs.length === 1) return curs[0];
    return null;
  }
  /* 币种 token → 币种对象（v5.2.0 优化 3：新建账户用）：认币种名 / 符号 / 任一单位名（如 人民币 / 元 / 金加隆），
   * 容忍「人民币（元/角/分）」这种带括号说明的写法。 */
  function curByToken(money, token) {
    const raw = String(token == null ? '' : token).trim().replace(/^(?:币种|货币)\s*[:：]\s*/, '');
    if (!raw) return null;
    const cands = [raw];
    const t2 = raw.replace(/[（(].*$/, '').trim();
    if (t2 && t2 !== raw) cands.push(t2);
    const curs = (money && money.currencies) || [];
    for (const t of cands) {
      const hit = curs.find((c) => String(c.name || '').trim() === t || (String(c.symbol || '').trim() && String(c.symbol || '').trim() === t));
      if (hit) return hit;
      for (const c of curs) if ((c.units || []).some((u) => String(u.name || '').trim() === t)) return c;
    }
    return null;
  }
  function toBaseMinor(cur, baseCur, minor) {
    if (!cur || !baseCur) return 0;
    if (cur.id === baseCur.id) return Math.floor(Number(minor) || 0);
    const f = curFactor(cur), bf = curFactor(baseCur);
    const rate = Number(cur.rate) > 0 ? Number(cur.rate) : 1;
    return Math.round((Math.floor(Number(minor) || 0)) / f * rate * bf);
  }
  function totalInBase(mny, baseCur, which) {
    let t = 0;
    const curs = (mny && mny.currencies) || [];
    if (which === 'accounts') for (const a of ((mny && mny.accounts) || [])) t += toBaseMinor(curs.find((x) => x.id === a.cur), baseCur, a.balance);
    else for (const d of ((mny && mny.debts) || [])) t += toBaseMinor(curs.find((x) => x.id === d.cur), baseCur, d.amount);
    return t;
  }
  function creditorName(base, d) {
    if (d && d.ref) { const loc = findItemById(base, d.ref); if (loc && loc.item && String(loc.item.title || '').trim()) return String(loc.item.title).trim(); }
    return (d && d.creditor) || '';
  }
  /* 债主名 → 唯一对应的 角色·人物 / 势力组织 条目（`$ 负债` 新建或累加时自动挂 ref，改条目名时负债里的债主名跟着变；不唯一不挂）。 */
  function findCreditorRef(base, name) {
    const nm = String(name == null ? '' : name).trim();
    if (!nm) return null;
    const hits = [];
    for (const cn of ['角色', '势力组织']) {
      const c = (base.cats || []).find((x) => x.name === cn);
      for (const it of ((c && c.items) || [])) {
        if (!it || it.rel || isPlayerItem(it)) continue;
        if (String(it.title || '').trim() === nm) hits.push(it);
      }
    }
    return hits.length === 1 ? hits[0] : null;
  }
  /* 改条目名时：触发词里与旧标题完全相同的词跟着换成新标题（地理默认触发词=标题 同理；别名可手动保留）。 */
  function followTriggerRename(item, oldTitle, newTitle) {
    const oldT = String(oldTitle == null ? '' : oldTitle).trim();
    const newT = String(newTitle == null ? '' : newTitle).trim();
    if (!item || !oldT || !newT || oldT === newT) return;
    if (!Array.isArray(item.trigger) || !item.trigger.length) return;
    let hit = false;
    const out = [];
    for (const x of item.trigger) {
      const nx = (String(x).trim() === oldT) ? (hit = true, newT) : x;
      if (out.indexOf(nx) < 0) out.push(nx);
    }
    if (hit) item.trigger = out;
  }
  function playerInjectOn() {
    try { const gs = globalStore(); if (!gs) return true; return String(gs.get(PLAYER_INJECT_KEY)) !== '0'; } catch (e) { return true; }
  }
  /* 常驻 `【玩家】` 块（放在 <world_auto> 最前；无玩家 / 开关关 → ''）。
   * withHowto=false（副 API 接管模式给主 AI 的注入）：去掉尾行「【玩家维护】…」——
   * 主 AI 只写正文，维护语法只给管理员看（mgrUserPrompt 走默认 true）。 */
  function playerBlockText(full, withHowto, keepInGod, relCtx) {
    if (!full || !playerInjectOn()) return '';
    if (isGodMode() && !keepInGod) return '';      // v6.3.0 上帝模式：玩家条目按普通角色条目渲染，不再走【玩家】块
    const pl = playerOf(full);
    if (!pl || !isItemOn(pl)) return '';
    const R = relCtx || relIndex(full);
    const F = pl.fields || {};
    const title = String(pl.title || '').trim() || PLAYER_DEFAULT_NAME;
    const lines = [];
    const headBits = [];
    for (const k of ['性别', '年龄', '种族']) { const v = String(F[k] || '').trim(); if (v) headBits.push(v); }
    lines.push(title + (headBits.length ? '（' + headBits.join('·') + '）' : '') + '｜玩家');
    const pushF = (k) => {
      const v = String(F[k] == null ? '' : F[k]).replace(/\s+$/, '');
      if (!v.trim()) return;
      const ps = v.replace(/\r\n?/g, '\n').split('\n');
      lines.push(k + '：' + ps[0]);
      for (let i = 1; i < ps.length; i++) lines.push('　' + ps[i]);
    };
    pushF('性格'); pushF('外貌'); pushF('衣装'); pushF('爱好'); pushF('习惯'); pushF('性癖'); pushF('补充'); pushF('当前动作');
    const withLabel = (x) => x.name + (x.label ? '（' + x.label + '）' : '');
    const aff = (R.affilBy[pl.id] || []).map(withLabel).join('、');
    if (aff) lines.push('所属：' + aff);
    const pets = (R.petsOf[pl.id] || []).map((x) => x.name).join('、');
    if (pets) lines.push('宠物：' + pets);
    const rels = [], at = {};
    for (const e of (R.role || [])) {
      let otherId = '', otherNm = '', role = '';
      if (e.a === pl.id) { otherId = e.b; otherNm = e.nb; role = e.ba || ''; }
      else if (e.b === pl.id) { otherId = e.a; otherNm = e.na; role = e.ab || ''; }
      else continue;
      if (at[otherId] == null) { at[otherId] = rels.length; rels.push({ nm: otherNm, roles: [] }); }
      if (role && rels[at[otherId]].roles.indexOf(role) < 0) rels[at[otherId]].roles.push(role);
    }
    if (rels.length) lines.push('关系：' + rels.map((x) => x.nm + (x.roles.length ? '（' + x.roles.join('、') + '）' : '')).join('、'));
    const addr = R.addrBy[pl.id];
    if (addr) lines.push('常住地址：' + (R.nameMap[addr.id] || addr.name || ''));
    const ext = normPlayerExt(pl.playerExt);
    const mny = ext.money;
    const curById = {}; for (const c of mny.currencies) curById[c.id] = c;
    const baseCur = curById[mny.base] || mny.currencies[0] || null;
    if (mny.accounts.length) {
      const parts = mny.accounts.map((a) => { const c = curById[a.cur]; return a.name + ' ' + (c ? fmtMoney(c, a.balance) : a.balance); });
      let line = '金钱：' + parts.join('、');
      if (baseCur && (mny.currencies.length > 1 || mny.accounts.length > 1)) line += '（资产合计 ' + fmtMoney(baseCur, totalInBase(mny, baseCur, 'accounts')) + '）';
      lines.push(line);
    }
    if (mny.debts.length) {
      const parts = mny.debts.map((d) => { const c = curById[d.cur]; return creditorName(full, d) + ' ' + (c ? fmtMoney(c, d.amount) : d.amount) + (d.note ? '（' + d.note + '）' : ''); });
      let line = '负债：' + parts.join('、');
      if (baseCur && mny.currencies.length > 1) line += '（负债合计 ' + fmtMoney(baseCur, totalInBase(mny, baseCur, 'debts')) + '）';
      lines.push(line);
    }
    const eq = ext.items.filter((x) => !x.loc);
    const oth = ext.items.filter((x) => x.loc);
    const fmtIt = (x) => x.name + (x.qty > 1 ? '×' + x.qty : '');
    if (eq.length) lines.push('物品：' + eq.map(fmtIt).join('、'));
    if (oth.length) lines.push('其他物品：' + oth.map((x) => fmtIt(x) + '（' + x.loc + '）').join('、'));
    if (withHowto !== false) {
      lines.push('【玩家维护】改年龄/性格/种族/外貌/衣装/爱好/习惯/性癖/补充/当前动作：~ 角色｜' + title + '｜字段:值（当前动作写此刻正在做的事 / 处境）；金钱：$ 金钱｜账户｜±金额；新建账户 $ 金钱｜+账户｜币种｜余额:金额（可省=0）；改名 $ 金钱｜~账户｜改名:新名；删除 $ 金钱｜-账户｜转入:另一同币种账户（余额不为 0 必须转入，不能虚空删）；负债：$ 负债｜债主｜±金额（须正文写明借贷）；物品：$ 物品｜+名｜随身｜数量:1（- 减 / ~ 改）；名称/性别不可改。');
    }
    return '【玩家】\n' + lines.join('\n');
  }
  /* 注入正文（核心）：【玩家】块置顶 + 设定正文（预览 / 统计 / 真正注入共用）。
   * withHowto=false：不带【玩家维护】尾行（副模式主 AI 注入用；管理员上下文保持 true）。 */
  function coreText(base, full, withHowto, withStory, keepPlayerInGod) {
    const fb = full || base;
    const rctx = renderCtx(fb);                    // v6.5.0：relIndex 只建一次（玩家块 / 正文共用）
    const ptext = playerBlockText(fb, withHowto, keepPlayerInGod, rctx.rel);
    /* v6.0.0 P4：注入布局 <world_auto> 内顺序 = 【玩家】 → 【当前场景】 → 【剧情纪事】 → 8 类条目。
     * withStory=false（管理员上下文）：场景 / 事件另用独立小节给出，不混进「设定正文」。 */
    const stext = (withStory === false) ? '' : storyInjectText(fb);
    const body = renderText(base, rctx);
    return [ptext, stext, body].filter(Boolean).join('\n\n');
  }

  /* 注入正文（v2）：按 CAT_DEFS 顺序；有二级的按「分类 · 二级」分组；每条必带标题名。 */
  function renderText(base, ctx) {
    const full = (ctx && ctx.full) || base;
    const R = (ctx && ctx.rel) || relIndex(full);
    if (!R.nameMap) {
      R.nameMap = {};
      for (const c of (full.cats || [])) {
        if (c.name === REL_CAT_NAME) continue;
        for (const it of (c.items || [])) if (it && it.id) R.nameMap[it.id] = String(it.title || '').trim() || '（未命名条目）';
      }
    }
    const hang = relHangLines(base, full, R);
    const blocks = [];
    /* v6.3.0 上帝模式：玩家条目当普通角色渲染（仍受「注入玩家状态」总开关约束） */
    const godPlayer = isGodMode() && playerInjectOn();
    for (const def of CAT_DEFS) {
      const c = (base.cats || []).find((x) => x.name === def.name);
      if (!c || !c.items || !c.items.length) continue;
      if (def.tree) {
        const lines = renderGeoLines(c, full, R, hang);
        if (lines.length) blocks.push('【' + def.name + '】\n' + lines.join('\n'));
        continue;
      }
      if (def.subs) {
        for (const sub of def.subs) {
          const lines = [];
          for (const it of c.items) {
            if (isPlayerItem(it) && !godPlayer) continue;          // 玩家单独走【玩家】块（上帝模式改为普通条目渲染）
            const isub = String(it.sub || def.defaultSub || def.subs[0]);
            if (isub !== sub) continue;
            lines.push(...itemRenderLines(it, def.name, sub, full, R, hang, 0));
          }
          if (lines.length) blocks.push('【' + def.name + ' · ' + sub + '】\n' + lines.join('\n'));
        }
        continue;
      }
      const lines = [];
      for (const it of c.items) { if (isPlayerItem(it) && !godPlayer) continue; lines.push(...itemRenderLines(it, def.name, '', full, R, hang, 0)); }
      if (lines.length) blocks.push('【' + def.name + '】\n' + lines.join('\n'));
    }
    return blocks.join('\n\n');
  }

  /* ---------- 3. 注入 ---------- */
  /* 触发分流判据（纯函数）。只依赖传入的参数、不碰任何全局状态 —— 这样手机脚本与桌面编辑器
   * 能用**同一份实现**，测试也才能喂"历史"来复现。
   *   it      条目
   *   texts   **最近 SCAN_DEPTH 条**消息的正文（调用方切好传进来，索引 0 = 最旧那条）
   *   hits    { 条目id: 最后一次命中的消息索引 }
   *   chatLen 当前消息总数（= ctx.chat.length）
   * 三条语义：
   *   ① 没填触发词 → 常驻，永远注入；
   *   ② 窗口内出现任一触发词 → 注入；
   *   ③ 距「最后一次命中」不超过 sticky 轮 → 仍注入（避免话题刚移开、这条就整条消失）。
   * ⚠️ 粘性**不用递减计数器**：swipe / 重新生成会重放事件，减法会漂移且无法自愈；
   *    这里只读「最后一次命中的索引」，是当前聊天状态的纯函数 → 天然自愈。
   */
  function isEntryActive(it, hits, chatLen) {
    const tr = (it && Array.isArray(it.trigger)) ? it.trigger : [];
    if (!tr.length) return true;
    const at = (hits && typeof hits[it.id] === 'number') ? hits[it.id] : null;
    if (at == null) return false;
    const sticky = (it.sticky != null) ? it.sticky : 1;   // 默认：命中后再多保持 1 轮
    return (chatLen - 1 - at) <= sticky;
  }

  /* 扫描窗口 → 算出新的命中记录（纯函数，不碰任何全局状态）。
   *   base    全部设定
   *   texts   **最近 SCAN_DEPTH 条**消息的正文（索引 0 = 最旧那条）
   *   chatLen 当前消息总数（于是 texts[0] 对应的消息索引 = chatLen - texts.length）
   *   prev    上一轮的命中记录
   * 返回 { hits, changed }。changed=false 时调用方**不要写盘**（避免每轮都触发一次落盘）。
   * 顺手清理已删除条目的脏键，否则改设定后 hits 会无限堆积。 */
  function computeHits(base, texts, chatLen, prev) {
    const hits = Object.assign({}, prev || {});
    const alive = {};
    const from = chatLen - ((texts || []).length);
    let changed = false;
    for (const c of ((base && base.cats) || [])) for (const it of (c.items || [])) {
      if (!isItemOn(it)) continue;
      const tr = Array.isArray(it.trigger) ? it.trigger : [];
      if (!tr.length) continue;                       // 常驻条目不需要命中记录
      alive[it.id] = 1;
      let at = null;
      for (let k = (texts || []).length - 1; k >= 0; k--) {
        const s = String(texts[k] == null ? '' : texts[k]);
        let hit = false;
        for (const kw of tr) if (kw && s.indexOf(kw) >= 0) { hit = true; break; }
        if (hit) { at = from + k; break; }            // 记「最靠近当前」的那条命中消息
      }
      if (at != null && hits[it.id] !== at) { hits[it.id] = at; changed = true; }
    }
    for (const k of Object.keys(hits)) {
      const v = Number(hits[k]);
      if (!alive[k] || !(v >= 0 && v < chatLen)) { delete hits[k]; changed = true; }
    }
    return { hits, changed };
  }

  /* 3A-1：触发词扫描前先剥离 <world_edit> 区块（只改临时扫描副本，绝不改动 chat[i].mes 原文），
   * 避免 AI 后台静默建/改未出场条目时把名字留在原始 mes 里导致下一轮自触发。 */
  const WE_SCAN_FENCE_RE = /(?:^|\n)[ \t]*```[a-zA-Z0-9_-]*[ \t]*\n[ \t]*[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][ \t]*\n[ \t]*```[ \t]*(?=\n|$)/gi;
  const WE_SCAN_BLOCK_RE = /(`[^`\n]*`)|[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*?[<＜]\s*[\/／]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/gi;
  function stripWorldEditForScan(text) {
    const raw = String(text == null ? '' : text);
    if (!raw || !/[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞]/i.test(raw)) return raw;
    let out = raw.replace(WE_SCAN_FENCE_RE, '\n').replace(WE_SCAN_BLOCK_RE, (m, code) => (code ? m : ''));
    /* v6.5.0：未闭合 <world_edit> 尾兜底（保留行内代码片段不被误剥） */
    out = out.replace(/(`[^`\n]*`)|[<＜]\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\s*[>＞][\s\S]*$/i, (m, code) => (code ? m : ''));
    return out;
  }

  /* ---------- v5.3.3 强制注入（本轮点名）----------
   * 作者在条目卡点「强制注入」→ 本轮（含重新生成 / swipe）注入一定带上该条目，
   * 不占触发 20 / 跟随 7 任何配额，也不写 sjda_hits（不产生粘性）。
   * 状态存本聊天元数据：{ ids: [...], at: aiDepth() }（at = 点击时的 AI 回复数）。
   * 生效判定（同 aiDepth 规则）：
   *   aiDepth() === at               → 还没回复：本轮生成必带；
   *   aiDepth() === at + 1 且末条是 AI → 已回复，仍属同一轮：swipe / 重新生成 / 删回复重发继续有效；
   *   其余（发出下一条用户消息后）→ 失效。读取时顺手删键，避免删楼后 aiDepth 回退让旧强注复活。 */
  const forceSlot = kvSlot(FORCE_KEY, () => ({ ids: [], at: -1 }),
    (o) => (o && typeof o === 'object' && Array.isArray(o.ids))
      ? { ids: Array.from(new Set(o.ids.filter((x) => typeof x === 'string' && x))).slice(0, 80),
          at: Number.isFinite(Number(o.at)) ? Number(o.at) : -1 }
      : null,
    (v) => !v || !Array.isArray(v.ids) || !v.ids.length);
  function forceStateAlive(st) {
    if (!st || !Array.isArray(st.ids) || !st.ids.length) return false;
    const at = Number.isFinite(Number(st.at)) ? Number(st.at) : -1;
    if (at < 0) return false;
    const now = aiDepth();
    if (at === now) return true;
    if (at === now - 1) {
      const arr = ctx().chat;
      const last = (Array.isArray(arr) && arr.length) ? arr[arr.length - 1] : null;
      return !!(last && !last.is_user);
    }
    return false;
  }
  function readForceState() {
    const st = forceSlot.read();
    if (st.ids.length && !forceStateAlive(st)) { forceSlot.write({ ids: [], at: -1 }); return { ids: [], at: -1 }; }
    return st;
  }
  /* 本轮生效的强制条目 id：剔除不存在 / 关系 / 玩家 / 已停用（停用 = 当它不在场）。 */
  function activeForceIds(base) {
    const st = readForceState();
    if (!st.ids.length) return [];
    const b = base || readBase();
    const out = [];
    for (const id of st.ids) {
      const oi = findItemById(b, id);
      if (!oi || !oi.item || oi.item.rel || oi.cat === REL_CAT_NAME || oi.cat === '人物关系') continue;
      if (isPlayerItem(oi.item) || !isItemOn(oi.item)) continue;
      out.push(id);
    }
    return out;
  }
  function forceSetNow(base) {
    const set = {};
    for (const id of activeForceIds(base)) set[id] = 1;
    return set;
  }
  function toggleForce(id) {
    const base = readBase();
    const oi = findItemById(base, id);
    if (!oi || !oi.item || oi.item.rel || oi.cat === REL_CAT_NAME || oi.cat === '人物关系') return;
    if (isPlayerItem(oi.item)) return;
    const title = String(oi.item.title || '（无标题）');
    if (!isItemOn(oi.item)) { toast('warning', '「' + title + '」已停用，先启用再强制注入。'); return; }
    let st = readForceState();
    if (!st.ids.length) st = { ids: [], at: aiDepth() };
    const k = st.ids.indexOf(id);
    if (k >= 0) {
      st.ids.splice(k, 1);
      forceSlot.write(st.ids.length ? st : { ids: [], at: -1 });
      toast('info', '已取消强制注入：' + title + '。');
    } else {
      st.at = aiDepth();
      st.ids.push(id);
      forceSlot.write(st);
      toast('success', '已强制注入：' + title + '（本轮生效，重新生成仍有效；发下一条消息后自动撤销）。');
    }
    inject(); rerender();
  }

  /* ---------- v6.0.0 剧情数据（本聊天 sjda_story：场景 / 下一步剧情 / 事件流水 / 大总结）----------
   * 不进 base、不进楼层补丁；P2 先接入 next（下一步剧情：仅作者、一次性、AI 回复落地后清空）。
   * scene / events / summaries 由 P4 使用，这里保留归一结构以免后续改槽格式。 */
  const STORY_KEY = 'sjda_story';
  function storySceneNorm(sc) {
    const o = (sc && typeof sc === 'object' && !Array.isArray(sc)) ? sc : {};
    return {
      time: String(o.time == null ? '' : o.time).trim(),
      place: String(o.place == null ? '' : o.place).trim(),
      present: Array.isArray(o.present) ? Array.from(new Set(o.present.filter((x) => typeof x === 'string' && x))).slice(0, 60) : [],
      note: String(o.note == null ? '' : o.note).trim(),
      at: Number(o.at) || 0,
    };
  }
  /* v6.7.0：下一步剧情 = 有序节拍列表（一条一拍：类型 + 内容；列表从上到下就是正文顺序）。
   * 旧的单段 text 继续兼容：没有 beats 时按单块引导；有 beats 时 text 由 beats 拼出（规范值，供旧版本 / 页签标记 / 回退用）。 */
  const NEXT_BEAT_TYPES = ['动作', '神态', '台词', '内心想法', '环境', '整段'];
  const NEXT_BEAT_MAX = 12;
  const NEXT_BEAT_TEXT_MAX = 200;
  function storyNextBeatsNorm(arr) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const raw of arr) {
      if (!raw || typeof raw !== 'object') continue;
      const ty = NEXT_BEAT_TYPES.indexOf(String(raw.type || '')) >= 0 ? String(raw.type) : '动作';
      const txt = String(raw.text == null ? '' : raw.text).replace(/\r\n?/g, '\n').trim().slice(0, NEXT_BEAT_TEXT_MAX);
      if (!txt) continue;
      const actor = String(raw.actor == null ? '' : raw.actor).trim().slice(0, 30);
      const beat = { type: ty, text: txt };
      if (actor) beat.actor = actor;
      out.push(beat);
      if (out.length >= NEXT_BEAT_MAX) break;
    }
    return out;
  }
  function storyNextTextOf(beats) {
    return (beats || []).map((b) => String((b && b.text) || '').trim()).filter(Boolean).join('\n').trim();
  }
  function storyNextNorm(nx) {
    const o = (nx && typeof nx === 'object' && !Array.isArray(nx)) ? nx : {};
    const beats = storyNextBeatsNorm(o.beats);
    let text = String(o.text == null ? '' : o.text).replace(/\r\n?/g, '\n').trim();
    if (beats.length) text = storyNextTextOf(beats);     // 节拍是规范源：旧 text 过期时以节拍为准
    return { text: text, beats: beats, keep: o.keep === true, at: Number(o.at) || 0 };
  }
  function storyNextLastNorm(nx) {
    const o = (nx && typeof nx === 'object' && !Array.isArray(nx)) ? nx : {};
    const beats = storyNextBeatsNorm(o.beats);
    let text = String(o.text == null ? '' : o.text).replace(/\r\n?/g, '\n').trim();
    if (beats.length) text = storyNextTextOf(beats);
    return { text: text, beats: beats, at: Number(o.at) || 0 };
  }
  const STORY_SCENE_LOG_MAX = 30;
  function storySceneLogNorm(arr) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const x of arr) {
      if (!x || typeof x !== 'object') continue;
      const mkey = String(x.mkey || '').trim();
      if (!mkey) continue;
      out.push({
        mkey,
        floor: (x.floor == null || x.floor === '') ? '' : String(x.floor),
        prev: storySceneNorm(x.prev),
        appliedAt: Number(x.appliedAt) || 0,
      });
    }
    return out.slice(-STORY_SCENE_LOG_MAX);
  }
  /* v6.0.0 P4：场景 / 事件流水 / 大总结（都在同一个聊天槽 sjda_story，不进 base、不进补丁）。
   * 事件：{ id, floor, mkey, time, place, text, at }；mkey = weKey(msg) 绑楼层（删楼/编辑/swipe 自动清）。
   * 大总结：{ id, text, fromFloor, toFloor, eventIds[], at, model }（保留最近 2 版）。 */
  const STORY_SCENE_FIELDS = ['时间', '地点', '在场', '在场+', '在场-', '备注'];
  const STORY_EVENT_MAX_INJECT = 8;
  const STORY_EVENT_TEXT_CLIP = 70;     // 注入里每条事件最多 70 字（超出截断加 …）
  const STORY_EVENT_TEXT_MAX = 100;     // 存的事件正文上限（给总结用，留足原文）
  const STORY_SUMMARY_MAX = 400;        // 大总结 ≤400 字
  const STORY_AUTO_SUM_ROUNDS = 20;     // 自动大总结：每 20 轮
  const STORY_AUTO_SUM_EVENTS = 12;     // 自动大总结：或未总结事件满 12 条
  function storyNewId(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function storyEventNorm(e) {
    const o = (e && typeof e === 'object') ? e : {};
    return {
      id: String(o.id || ''),
      floor: (o.floor == null || o.floor === '') ? '' : String(o.floor),
      mkey: String(o.mkey || ''),
      time: String(o.time == null ? '' : o.time).trim().slice(0, 40),
      place: String(o.place == null ? '' : o.place).trim().slice(0, 40),
      text: String(o.text == null ? '' : o.text).replace(/\r\n?/g, '\n').trim().slice(0, STORY_EVENT_TEXT_MAX),
      at: Number(o.at) || 0,
    };
  }
  function storySumNorm(s) {
    const o = (s && typeof s === 'object') ? s : {};
    const ids = Array.isArray(o.eventIds) ? Array.from(new Set(o.eventIds.map((x) => String(x || '')).filter(Boolean))) : [];
    return {
      id: String(o.id || ''),
      text: String(o.text == null ? '' : o.text).trim().slice(0, STORY_SUMMARY_MAX),
      fromFloor: (o.fromFloor == null || o.fromFloor === '') ? '' : String(o.fromFloor),
      toFloor: (o.toFloor == null || o.toFloor === '') ? '' : String(o.toFloor),
      eventIds: ids,
      at: Number(o.at) || 0,
      model: String(o.model || ''),
    };
  }
  const storySlot = kvSlot(STORY_KEY,
    () => ({ scene: storySceneNorm(null), sceneLog: [], next: storyNextNorm(null), nextLast: storyNextLastNorm(null), events: [], summaries: [], autoSum: false, autoSumAt: 0 }),
    (o) => {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
      return {
        scene: storySceneNorm(o.scene),
        sceneLog: storySceneLogNorm(o.sceneLog),
        next: storyNextNorm(o.next),
        nextLast: storyNextLastNorm(o.nextLast),
        events: Array.isArray(o.events) ? o.events.filter((x) => x && typeof x === 'object').map(storyEventNorm).filter((x) => x.id) : [],
        summaries: Array.isArray(o.summaries) ? o.summaries.filter((x) => x && typeof x === 'object').map(storySumNorm).filter((x) => x.text).slice(-2) : [],
        autoSum: o.autoSum === true,
        autoSumAt: Number(o.autoSumAt) || 0,
      };
    },
    (v) => {
      if (!v) return true;
      if (v.autoSum === true) return false;      // 自动大总结开关是配置，开着的聊天不能把槽删掉
      if (String((v.next && v.next.text) || '').trim() || ((v.next && v.next.beats) || []).length) return false;
      if (String((v.nextLast && v.nextLast.text) || '').trim() || ((v.nextLast && v.nextLast.beats) || []).length) return false;
      if ((v.events || []).length || (v.summaries || []).length || (v.sceneLog || []).length) return false;
      const sc = v.scene || {};
      return !String(sc.time || '').trim() && !String(sc.place || '').trim() && !String(sc.note || '').trim() && !(sc.present || []).length;
    });
  function readStory() { return storySlot.read(); }
  function writeStory(st) { storySlot.write(st); }
  function storyNextText() { return String(readStory().next.text || '').trim(); }
  /* v6.7.0 / v6.8.0：保存有序节拍（空文本行丢弃；全部为空 = 清空；可选 opts.keep 保留直到手动清空） */
  function setStoryNextBeats(beats, opts) {
    const arr = storyNextBeatsNorm(beats);
    const txt = storyNextTextOf(arr);
    const st = readStory();
    const keep = (opts && typeof opts.keep === 'boolean') ? opts.keep : (st.next && st.next.keep === true);
    st.next = { text: txt, beats: arr, keep: !!keep, at: (arr.length || txt) ? Date.now() : 0 };
    writeStory(st);
    return arr;
  }
  function clearConsumedNextStory() {
    const st = readStory();
    if (st.next && st.next.keep === true) return 0;
    const has = String(st.next.text || '').trim() || ((st.next.beats || []).length > 0);
    if (!has) return 0;
    st.nextLast = storyNextLastNorm({ text: st.next.text, beats: st.next.beats, at: Date.now() });
    st.next = { text: '', beats: [], keep: false, at: 0 };
    writeStory(st);
    return 1;
  }
  function restoreLastNextStory() {
    const st = readStory();
    const last = st.nextLast || {};
    const beats = (Array.isArray(last.beats) && last.beats.length)
      ? storyNextBeatsNorm(last.beats)
      : (String(last.text || '').trim() ? [{ type: '整段', text: String(last.text).trim().slice(0, NEXT_BEAT_TEXT_MAX) }] : []);
    if (!beats.length) return [];
    const keep = !!(st.next && st.next.keep === true);
    st.next = { text: storyNextTextOf(beats), beats, keep, at: Date.now() };
    writeStory(st);
    return beats;
  }
  /* ---- 场景 / 事件 / 大总结 派生与注入 ---- */
  function storyLatestSummary(st) {
    const arr = (st && st.summaries) || [];
    return arr.length ? arr[arr.length - 1] : null;
  }
  function storyUnsummarizedEvents(st, baseSum) {
    const all = ((st && st.events) || []).slice();
    const ref = baseSum || storyLatestSummary(st);
    const cov = {};
    if (ref && Array.isArray(ref.eventIds)) for (const id of ref.eventIds) cov[id] = 1;
    return all.filter((e) => e && e.id && !cov[e.id]);
  }
  function storySummaryStale(st) {
    const last = storyLatestSummary(st);
    if (!last || !Array.isArray(last.eventIds) || !last.eventIds.length) return false;
    const have = {};
    for (const e of (st.events || [])) if (e && e.id) have[e.id] = 1;
    return last.eventIds.some((id) => !have[id]);
  }
  function storySceneNames(base, ids) {
    return (ids || []).map((id) => {
      const loc = findItemById(base, id);
      return (loc && loc.item && !loc.item.rel) ? String(loc.item.title || '').trim() : '';
    }).filter(Boolean);
  }
  function storySceneInject(st, full) {
    const sc = (st && st.scene) || storySceneNorm(null);
    const bits = [];
    if (sc.time) bits.push('时间：' + sc.time);
    if (sc.place) bits.push('地点：' + sc.place);
    const names = storySceneNames(full, sc.present);
    if (names.length) bits.push('在场：' + names.join('、'));
    if (sc.note) bits.push('备注：' + sc.note);
    if (!bits.length) return '';
    return '【当前场景】' + bits.join(' ｜ ');
  }
  function storyEventLine(e, idx) {
    const tm = [e.time, e.place].filter(Boolean).join(' · ');
    let tx = String(e.text || '').replace(/\s+/g, ' ').trim();
    if (tx.length > STORY_EVENT_TEXT_CLIP) tx = tx.slice(0, STORY_EVENT_TEXT_CLIP - 1) + '…';
    return (idx + 1) + ') ' + (tm ? ('[' + tm + '] ') : '') + tx;
  }
  function storyChronicleInject(st) {
    const last = storyLatestSummary(st);
    const evs = storyUnsummarizedEvents(st, last).slice(-STORY_EVENT_MAX_INJECT);
    const parts = [];
    if (last && last.text) parts.push('大总结：' + last.text);
    if (evs.length) parts.push('最近事件：\n' + evs.map((e, i) => storyEventLine(e, i)).join('\n'));
    if (!parts.length) return '';
    return '【剧情纪事】\n' + parts.join('\n');
  }
  function storyInjectText(full) {
    if (isLegacyChat()) return '';
    const st = readStory();
    return [storySceneInject(st, full), storyChronicleInject(st)].filter(Boolean).join('\n\n');
  }
  /* 楼层清理：删楼 / 编辑 / swipe → 该层事件一并清，场景按 sceneLog 自动回退（尊重用户后续手改）。 */
  function storyEventNormSim(s) {
    return String(s == null ? '' : s)
      .replace(/[\s，。、；：！？“”‘’"'（）()【】\[\]《》<>·—\-…,.!?;:]+/g, '')
      .toLowerCase();
  }
  function storyEventSimilar(a, b) {
    const na = storyEventNormSim(a), nb = storyEventNormSim(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    const minL = Math.min(na.length, nb.length);
    if (minL >= 8 && (na.indexOf(nb) >= 0 || nb.indexOf(na) >= 0)) return true;
    if (na.length < 2 || nb.length < 2) return false;
    const bg = (s) => {
      const set = new Set();
      for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
      return set;
    };
    const sa = bg(na), sb = bg(nb);
    let inter = 0;
    for (const k of sa) if (sb.has(k)) inter++;
    const union = sa.size + sb.size - inter;
    return union > 0 && (inter / union) >= 0.75;
  }
  function storyPruneDeadSceneLog(st, alive) {
    const logArr = Array.isArray(st.sceneLog) ? st.sceneLog : [];
    if (!logArr.length) return false;
    const isDead = (x) => !!(x && x.mkey && !alive[String(x.mkey)]);
    if (!logArr.some(isDead)) return false;
    const lastLog = logArr[logArr.length - 1];
    if (isDead(lastLog)) {
      const userEdited = Number(st.scene && st.scene.at) > Number(lastLog.appliedAt || 0);
      if (!userEdited) {
        let i = logArr.length - 1;
        while (i > 0 && isDead(logArr[i - 1])) i--;
        st.scene = storySceneNorm(logArr[i].prev);
      }
    }
    st.sceneLog = logArr.filter((x) => !isDead(x));
    return true;
  }
  function storyRollbackSceneForKeys(st, kill) {
    const logArr = Array.isArray(st.sceneLog) ? st.sceneLog : [];
    if (!logArr.length) return false;
    const isHit = (x) => !!(x && x.mkey && kill[String(x.mkey)]);
    if (!logArr.some(isHit)) return false;
    const lastLog = logArr[logArr.length - 1];
    if (isHit(lastLog)) {
      let i = logArr.length - 1;
      while (i > 0 && isHit(logArr[i - 1])) i--;
      st.scene = storySceneNorm(logArr[i].prev);
    }
    st.sceneLog = logArr.filter((x) => !isHit(x));
    return true;
  }
  function storyPruneDeadEvents() {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const alive = {};
    for (const m of arr) if (m && !m.is_user) alive[weKey(m)] = 1;
    const st = readStory();
    const before = st.events.length;
    st.events = st.events.filter((e) => !(e && e.mkey && !alive[String(e.mkey)]));
    const scCh = storyPruneDeadSceneLog(st, alive);
    if (st.events.length !== before || scCh) writeStory(st);
    try { if (typeof bpPruneDeadFloors === 'function') bpPruneDeadFloors(); } catch (e) {}
    return before - st.events.length;
  }
  function storyDropFloorKeys(keys) {
    const kill = {};
    for (const k of (Array.isArray(keys) ? keys : [keys])) if (k) kill[String(k)] = 1;
    if (!Object.keys(kill).length) return 0;
    const st = readStory();
    const before = st.events.length;
    st.events = st.events.filter((e) => !(e && e.mkey && kill[String(e.mkey)]));
    const n = before - st.events.length;
    const scCh = storyRollbackSceneForKeys(st, kill);
    if (n || scCh) writeStory(st);
    try { if (typeof bpDropFloorKeys === 'function') bpDropFloorKeys(keys); } catch (e) {}
    return n;
  }
  /* ---- `@ 场景` / `@ 事件` 语义行（副 API 管理员同一次调用输出；主 AI 协议 / weApply 不碰它们） ---- */
  function isAtLine(raw) { return /^[@＠]\s*\S/.test(String(raw == null ? '' : raw).trim()); }
  function storyAtParse(raw) {
    const line = String(raw == null ? '' : raw).trim();
    const m = line.match(/^[@＠]\s*(.*)$/);
    if (!m) return null;
    let parts = String(m[1] || '').split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => String(x || '').trim());
    parts = parts.filter((x, i) => i === 0 || x !== '');
    const kind = parts.shift() || '';
    if (kind === '场景') {
      const alias = {
        '当前时间': '时间', '当前地点': '地点', '在场角色': '在场', '角色': '在场', '人物': '在场',
        '时间点': '时间', '地点位置': '地点',
        '加入': '在场+', '入场': '在场+', '新增在场': '在场+',
        '离开': '在场-', '离场': '在场-', '移除在场': '在场-',
      };
      const out = {};
      for (const p of parts) {
        const q = weKV(p);
        if (!q) continue;
        const kk = alias[q.k] || q.k;
        if (STORY_SCENE_FIELDS.indexOf(kk) >= 0) out[kk] = String(q.v == null ? '' : q.v).trim();
      }
      return { kind: 'scene', fields: out, raw: line };
    }
    if (kind === '事件') {
      const time = parts[0] || '', place = parts[1] || '', text = parts.slice(2).join('｜').trim();
      return { kind: 'event', time, place, text, raw: line };
    }
    return null;
  }
  function storyResolvePresent(base, raw) {
    const names = String(raw == null ? '' : raw).split(/[,，、;；\/]/).map((x) => x.trim()).filter(Boolean);
    const ids = [], unknown = [];
    if (!names.length) return { ids, unknown };
    const c = (base.cats || []).find((x) => x.name === '角色');
    const people = ((c && c.items) || []).filter((it) => it && !it.rel && String(it.sub || '') === '人物' && (isGodMode() || !isPlayerItem(it)));
    for (const rawNm of names) {
      const nm = rawNm
        .replace(/^(?:角色|人物)[·•．.]\s*/, '')
        .replace(/[（(]\s*(?:主角|玩家)\s*[)）]$/, '')
        .trim();
      if (!nm) continue;
      const hit = people.find((it) => String(it.title || '').trim() === nm)
        || people.find((it) => Array.isArray(it.trigger) && it.trigger.indexOf(nm) >= 0)
        || (isGodMode() && (nm === PLAYER_DEFAULT_NAME || nm === PLAYER_LEGACY_NAME || (String(ctx().name1 || '').trim() && nm === String(ctx().name1 || '').trim()))
          ? people.find((it) => isPlayerItem(it))
          : null);
      if (hit) { if (ids.indexOf(hit.id) < 0) ids.push(hit.id); }
      else unknown.push(rawNm);
    }
    return { ids, unknown };
  }
  /* 应用一条 @ 行（返回 { applied, kind, warns, why }）。layer = { floor, mkey }（手动记事件为空）。 */
  function storyApplyAt(base, raw, layer) {
    const p = storyAtParse(raw);
    if (!p) return { applied: false, why: '不认识的 @ 行（只认 @ 场景 / @ 事件）' };
    const st = readStory();
    if (p.kind === 'scene') {
      const fs = p.fields || {};
      const keys = Object.keys(fs);
      if (!keys.length) return { applied: false, why: '@ 场景 行没带任何字段（时间 / 地点 / 在场 / 在场+ / 在场- / 备注）' };
      const prevSnap = storySceneNorm(st.scene);
      const sc = Object.assign({}, st.scene);
      sc.present = Array.isArray(sc.present) ? sc.present.slice() : [];
      const warns = [];
      for (const k of keys) {
        if (k === '在场') {
          const rawNames = String(fs[k] == null ? '' : fs[k]).trim();
          if (!rawNames) { sc.present = []; continue; }       // 写空 = 明确清空
          const r = storyResolvePresent(base, rawNames);
          /* 全部名字都不认识（如模型误把玩家名写进在场）→ 不覆盖原名单，只提示 */
          if (r.ids.length) sc.present = r.ids;
          for (const nm of r.unknown) warns.push('在场角色「' + nm + '」不在「角色 · 人物」里（已忽略；' + (isGodMode() ? '上帝模式主角也要照条目标题写' : '玩家天然在场，不写进在场') + '）');
        } else if (k === '在场+') {
          const r = storyResolvePresent(base, fs[k]);
          for (const id of r.ids) if (sc.present.indexOf(id) < 0) sc.present.push(id);
          for (const nm of r.unknown) warns.push('在场+ 角色「' + nm + '」不在「角色 · 人物」里（已忽略；' + (isGodMode() ? '上帝模式主角也要照条目标题写' : '玩家天然在场，不写进在场') + '）');
        } else if (k === '在场-') {
          const r = storyResolvePresent(base, fs[k]);
          if (r.ids.length) sc.present = sc.present.filter((id) => r.ids.indexOf(id) < 0);
          for (const nm of r.unknown) warns.push('在场- 角色「' + nm + '」不在「角色 · 人物」里（已忽略）');
        } else if (k === '时间') sc.time = String(fs[k] || '').slice(0, 40);
        else if (k === '地点') sc.place = String(fs[k] || '').slice(0, 40);
        else if (k === '备注') sc.note = String(fs[k] || '').slice(0, 60);
      }
      sc.at = Date.now();
      const lay = layer || {};
      if (lay.mkey) {
        const mk = String(lay.mkey);
        st.sceneLog = Array.isArray(st.sceneLog) ? st.sceneLog : [];
        const existing = st.sceneLog.find((x) => x && x.mkey === mk);
        if (existing) existing.appliedAt = sc.at;
        else {
          st.sceneLog.push({ mkey: mk, floor: String(lay.floor || ''), prev: prevSnap, appliedAt: sc.at });
          if (st.sceneLog.length > STORY_SCENE_LOG_MAX) st.sceneLog = st.sceneLog.slice(-STORY_SCENE_LOG_MAX);
        }
      }
      st.scene = storySceneNorm(sc);
      writeStory(st);
      return { applied: true, kind: 'scene', warns };
    }
    if (p.kind === 'event') {
      const text = String(p.text || '').replace(/\r\n?/g, '\n').trim().slice(0, STORY_EVENT_TEXT_MAX);
      if (!text) return { applied: false, why: '@ 事件 行缺少事件内容（写法：@ 事件｜时间｜地点｜事件内容）' };
      const lay = layer || {};
      /* 同层已有同样 / 高度相似事件 → 忽略（防止模型复述） */
      if (lay.mkey && (st.events || []).some((e) => e && e.mkey === lay.mkey && storyEventSimilar(e.text, text))) return { applied: false, why: '本轮已记过同样的事件（忽略重复）' };
      const last3 = (st.events || []).slice(-3);
      if (last3.some((e) => e && storyEventSimilar(e.text, text))) return { applied: false, why: '最近已记过同样的事件（忽略重复）' };
      st.events = (st.events || []).concat([storyEventNorm({
        id: storyNewId('ev'), floor: lay.floor || '', mkey: lay.mkey || '', time: p.time, place: p.place, text, at: Date.now(),
      })]);
      writeStory(st);
      return { applied: true, kind: 'event' };
    }
    return { applied: false, why: '不认识的 @ 行（只认 @ 场景 / @ 事件）' };
  }

  // 最近 SCAN_DEPTH 条消息的正文（索引 0 = 最旧那条；已剥离 <world_edit> 区块）
  function scanTexts() {
    const arr = ctx().chat;
    const chat = Array.isArray(arr) ? arr : [];
    const out = [];
    for (let i = Math.max(0, chat.length - SCAN_DEPTH); i < chat.length; i++) {
      const raw = (chat[i] && typeof chat[i].mes === 'string') ? chat[i].mes : '';
      out.push(stripWorldEditForScan(raw));
    }
    return out;
  }
  function chatLen() { const a = ctx().chat; return Array.isArray(a) ? a.length : 0; }

  const hitsSlot = kvSlot(HITS_KEY, () => ({}),
    (o) => (o && typeof o === 'object' && !Array.isArray(o)) ? o : null,
    (v) => !v || !Object.keys(v).length);
  function readHits() { return hitsSlot.read(); }

  /* ---------- 反馈（v2.0）----------
   * 一条反馈 = 「哪一类问题 + 指向谁 + 问题是什么 + 建议怎么做」。
   * 2026-12-02：副 API 下线后，反馈只来自 AI 在 <world_edit> 里的 `?` 行；
   *    不再有"照建议改"（没有第二模型来改写），要改就点「去这条」自己改。
   *
   * state 三态：open（待处理）/ done（已采纳）/ ignored（不打算管）。
   * 重跑评价时**只替换 open**，done/ignored 作为历史保留 —— 否则你忽略过的问题会反复冒出来。 */
  const fbSlot = kvSlot(FB_KEY, () => ({ v: 1, at: 0, runs: 0, items: [] }),
    (o) => (o && typeof o === 'object' && Array.isArray(o.items)) ? o : null,
    (v) => !v || !(v.items || []).length);
  function readFb() {
    const o = fbSlot.read();
    return { v: 1, at: Number(o.at) || 0, runs: Number(o.runs) || 0, items: Array.isArray(o.items) ? o.items : [] };
  }
  function writeFb(o) { fbSlot.write(o); }

  /* ---------- 诊断日志（v4.0.7）----------
   * 出问题时用户只能口述/截图，脚本内部「读到了什么 / 哪行被挡 / 注入了多少字」看不到。
   * 存本聊天 meta（ring buffer，最多 DIAG_MAX 条）；条目三类：
   *   { k:'r', f 楼层, n 读到行数, ok 生效, sk 跳过, ch 是否有改动, rb 回退标记, d:[生效简述], s:[{r 原文,w 原因}] }
   *   { k:'i', c 注入字数, n 条数, g 是否有设定方向 }
   *   { k:'w', m 警告文本 } */
  const diagSlot = kvSlot(DIAG_KEY, () => ({ v: 1, list: [] }),
    (o) => (o && typeof o === 'object' && Array.isArray(o.list)) ? o : null,
    (v) => !v || !(v.list || []).length);
  function readDiag() {
    const o = diagSlot.read();
    return { v: 1, list: Array.isArray(o.list) ? o.list : [] };
  }
  function diagPush(entry) {
    try {
      const d = readDiag();
      d.list.push(Object.assign({ t: Date.now() }, entry));
      if (d.list.length > DIAG_MAX) d.list = d.list.slice(d.list.length - DIAG_MAX);
      diagSlot.write(d);
    } catch (e) {}
  }
  let diagWarnLast = { m: '', at: 0 };
  function diagPushWarn(msg) {
    const m = String(msg || '').slice(0, 200);
    if (!m) return;
    const now = Date.now();
    if (m === diagWarnLast.m && now - diagWarnLast.at < 3000) return;
    diagWarnLast = { m: m, at: now };
    diagPush({ k: 'w', m: m });
  }
  let diagInjSig = '';
  function diagPushInject(chars, n, goal) {
    const sig = chars + '|' + n + '|' + (goal ? 1 : 0);
    if (sig === diagInjSig) return;
    diagInjSig = sig;
    diagPush({ k: 'i', c: Number(chars) || 0, n: Number(n) || 0, g: goal ? 1 : 0 });
  }
  function clearDiag() {
    diagInjSig = '';                  // v6.5.0：清空后下次注入重新记一条
    try { const m = meta(); delete m[DIAG_KEY]; schedulePersist(); } catch (e) {}
  }
  function fbOpenItems() { return readFb().items.filter((x) => x && x.state === 'open'); }
  function fbKeyOf(x) { return String(x && x.kind || '') + '|' + String(x && x.title || ''); }
  function fbSetState(id, st) {
    const o = readFb();
    for (const it of o.items) if (it && it.id === id) it.state = st;
    writeFb(o);
  }
  /* 合并新一轮结果：同 kind+title 的老项若已处理/已忽略 → 保留判断，不再翻出来。
   * 这条是「忽略」有意义的前提 —— 否则每跑一次评价，你忽略过的东西都会回来。 */
  function fbMerge(oldItems, fresh) {
    const decided = {};
    for (const it of (oldItems || [])) {
      if (it && it.state && it.state !== 'open') decided[fbKeyOf(it)] = it.state;
    }
    const out = (oldItems || []).filter((it) => it && it.state && it.state !== 'open');
    for (const it of fresh) {
      const k = fbKeyOf(it);
      if (decided[k]) { it.state = decided[k]; }   // 保留"已忽略/已处理"，但内容按最新一次更新
      out.push(it);
    }
    return out;
  }
  function fbNewItem(o) {
    return {
      id: 'fb_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      kind: String(o.kind || '').trim() || FB_KIND_DEFAULT,
      cat: String(o.cat || '').trim(),
      title: String(o.title || '').trim(),
      itemId: String(o.itemId || '').trim(),
      problem: String(o.problem || '').trim(),
      advice: String(o.advice || '').trim(),
      /* 未生效记录的**完整原文**（2026-12-04）。只留 120 字摘要的话，
       * 「重试」建出来的会是半条设定 —— 比不让它重试更糟。 */
      raw: String(o.raw || '').trim().slice(0, 2000),
      floor: (o.floor == null || o.floor === '') ? '' : String(o.floor),
      /* v5.3.4：产生这条反馈的 AI 楼层键（weKey(msg)）。楼层被删 / 编辑 / swipe 换掉 → 它留下的反馈一并清掉；
       * 老数据没有 mkey（空串）→ 不动。 */
      mkey: String(o.mkey || ''),
      state: 'open',
      at: Number(o.at) || 0,
    };
  }
  /* v5.3.4：反馈挂楼层 —— 删除 / 编辑 / swipe AI 楼层时，把该楼层当时留下的「未生效的记录 / 提问」一并清掉
   * （否则删楼回退了设定改动，反馈页却还挂着「1 条待裁决」的旧失败记录）。 */
  function fbFloorTag(m, idx) {
    const fk = m ? String(weKey(m) || '') : '';
    const fl = (idx != null && Number.isFinite(Number(idx)) && Number(idx) >= 0) ? (Number(idx) + 1) : '';
    return { floor: fl, mkey: fk };
  }
  function fbDropFloorKeys(keys) {
    const kill = {};
    for (const k of (Array.isArray(keys) ? keys : [keys])) if (k) kill[String(k)] = 1;
    if (!Object.keys(kill).length) return 0;
    const o = readFb();
    const before = o.items.length;
    o.items = o.items.filter((x) => !(x && x.mkey && kill[String(x.mkey)]));
    const n = before - o.items.length;
    if (n) writeFb(o);
    return n;
  }
  function fbPruneDeadFloors() {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const alive = {};
    for (const m of arr) if (m && !m.is_user) alive[weKey(m)] = 1;
    const o = readFb();
    const before = o.items.length;
    o.items = o.items.filter((x) => !(x && x.mkey && !alive[String(x.mkey)]));
    const n = before - o.items.length;
    if (n) writeFb(o);
    return n;
  }

  function writeHits(h) { hitsSlot.write(h); }
  /* 每轮生成前刷新命中记录：
   *   ① 窗口内命中的条目 → 记下「最后一条消息」的索引（= chat.length - 1）；
   *   ② 顺手清理已删除条目的脏键（否则改设定后 hits 会无限堆积）。
   * 只在**真的变了**时才写盘，避免每轮都触发一次落盘。 */
  function refreshHits() {
    const r = computeHits(readBase(), scanTexts(), chatLen(), readHits());
    if (r.changed) writeHits(r.hits);
    return r.hits;
  }

  /* ---------- 注入视图 = 分流后的 base ----------
   * v2.6.1 曾在这里叠一层「想法里提到的人 / 物」（想法不进聊天记录，
   * 触发分流扫不到，模型看到「关系：沈砚（仇人）」却读不到沈砚是谁）。
   * v2.22.0 想法整套删除 → 这个补丁失去了来源，一并删掉。
   * 形状收敛成 `{ base }`：读的人不用再猜 minds / added 是什么、也不用防御性判空。 */
  function injectView() {
    return { base: activeBase() };
  }

  /* 分流后的 base：常驻全留，触发条目按 isEntryActive 取舍。
   * ⚠️ 面板 / 导出 / 桌面编辑器仍然用**全部**设定（readBase），只有注入走这里 ——
   *    否则用户会发现"我刚写的条目在面板里不见了"。 */
  /* ---------- 固定关系 R1–R7（v4.0.0：边存隐藏分类「人物关系」，关系定义见 REL_DEFS） ----------
   * 关系条目：{ id, title, rel:{ kind, a, b, ab?, ba? } }（隐藏分类，不进 8 类列表、不单独注入）。
   * 称谓全部自由填写（不再有关系类型库）。 */

  function relCatOf(base) {
    return ((base && base.cats) || []).find((c) => String(c.name || '') === REL_CAT_NAME) || null;
  }
  function ensureRelCat(base) {
    let c = relCatOf(base);
    if (!c) {
      c = { id: newId('cat|' + REL_CAT_NAME), name: REL_CAT_NAME, items: [] };
      base.cats.push(c);
    }
    if (!Array.isArray(c.items)) c.items = [];
    return c;
  }
  // 所有带 rel 的条目（含所属分类）—— 面板关系清单用它列清单
  function relItems(base) {
    const out = [];
    for (const c of ((base && base.cats) || [])) for (const it of (c.items || [])) {
      if (it && it.rel) out.push({ cat: c, item: it });
    }
    return out;
  }
  /* 本轮真正会被渲染的条目数（关系折进端点，不算独立条目）。 */
  function countRenderItems(base) {
    let n = 0;
    for (const c of ((base && base.cats) || [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) { if (it && !it.rel) n++; }   // 含玩家条目（注入时占【玩家】块一项）
    }
    return n;
  }

  /* 关系条目的标题：跟着两端名字 + 称谓走（只用于面板清单与回收站辨认）。 */
  function relTitle(na, nb, ab, ba) {
    const x = String(ab == null ? '' : ab).trim();
    const y = String(ba == null ? '' : ba).trim();
    const label = (x && y && x !== y) ? (x + '/' + y) : (x || y);
    return String(na || '?') + ' ↔ ' + String(nb || '?') + (label ? '（' + label + '）' : '');
  }

  /* 打开面板时同步一次关系标题（改名是低频事件；有一端不存在则不动）。
   * v2：关系条目没有 body/trigger/sticky，不再清理旧字段。 */
  function syncRels(base) {
    let changed = false;
    for (const c of ((base && base.cats) || [])) {
      if (c.name !== REL_CAT_NAME) continue;
      for (const it of (c.items || [])) {
        if (!it || !it.rel) continue;
        const na = titleOf(base, it.rel.a), nb = titleOf(base, it.rel.b);
        if (na && nb) {
          const want = relTitle(na, nb, it.rel.ab, it.rel.ba);
          if (String(it.title || '') !== want) { it.title = want; changed = true; }
        }
      }
    }
    if (changed) writeBase(base);
    return changed;
  }

  /* 建 / 更新一条固定关系。返回 { ok, id?, why?, created?, updated?, existed? }。
   * opts: { dry, noFx, id }（dry/noFx 时不写回收站、不进反馈） */
  function relUpsert(base, kind, aId, bId, ab, ba, opts) {
    opts = opts || {};
    const def = REL_DEFS[kind];
    if (!def) return { ok: false, why: '未知的关系类型' };
    if (!aId || !bId) return { ok: false, why: '关系两端必须都存在' };
    if (aId === bId) return { ok: false, why: '不能与自己建立关系' };
    const la = findItemById(base, aId), lb = findItemById(base, bId);
    if (!la || !lb) return { ok: false, why: '关系端点条目不存在' };
    if (!relEndsOk(kind, la, lb)) {
      return { ok: false, why: '「' + String(la.item.title || '') + '」与「' + String(lb.item.title || '') + '」之间不允许「' + def.label + '」关系（可用：' + relAllowedHint(la, lb) + '）' };
    }
    let x = String(ab == null ? '' : ab).trim();
    let y = String(ba == null ? '' : ba).trim();
    if (def.labelMode === 'none') { x = ''; y = ''; }
    else if (def.labelMode === 'a') { y = ''; if (!x) return { ok: false, why: '身份/职位必填，如 甲称:学生' }; }
    else if (def.labelMode === 'a?') { y = ''; }
    else if (!x && !y) return { ok: false, why: '称谓必填：写 甲称:称谓（甲是乙的X）' };
    const relCat = ensureRelCat(base);
    const items = relCat.items;
    const na = titleOf(base, aId), nb = titleOf(base, bId);
    const setLabels = (e) => {
      if (e.on === false) delete e.on;   // v6.5.0：upsert 重激活被停用的关系边
      if (e.rel.a === aId) {
        if (x) e.rel.ab = x; else delete e.rel.ab;
        if (y) e.rel.ba = y; else delete e.rel.ba;
      } else {
        if (y) e.rel.ab = y; else delete e.rel.ab;
        if (x) e.rel.ba = x; else delete e.rel.ba;
      }
      e.rel.b = e.rel.a === aId ? bId : e.rel.a;   // perA 替换时 b 可能变了
      e.title = relTitle(titleOf(base, aId), titleOf(base, bId), e.rel.ab, e.rel.ba);
    };
    /* v4.0.14：R8 位置的写时归一 —— 同一势力同一地理链只保留最具体的一处（规则见 foldPlaceEdges）：
     *   · 同一 (势力, 地点) 已存在 → 改标签，再按树归一；
     *   · 新边会被已有更具体地点吸收 → 不新建（后代无标签时把标签传给它）；
     *   · 新边更具体 → 用归一后的标签（可继承自祖先）新建，再删掉被吸收的祖先边（进回收站，可恢复）。 */
    if (kind === 'place') {
      const ex0 = items.find((e) => e && e.rel && e.rel.kind === 'place'
        && ((e.rel.a === aId && e.rel.b === bId) || (e.rel.a === bId && e.rel.b === aId)));
      if (ex0) {
        setLabels(ex0);
        const pn0 = placeNormalize(base, { aId: aId, dry: opts.dry || opts.noFx });
        return { ok: true, id: ex0.id, updated: true, names: pn0.names };
      }
      const rawList = items.filter((e) => e && e.rel && e.rel.kind === 'place' && isItemOn(e)
          && String(e.rel.a || '') === aId && e.rel.b
          && findItemById(base, e.rel.b) && isItemOn(findItemById(base, e.rel.b).item) && relEndsOk('place', la, findItemById(base, e.rel.b)))
        .map((e) => ({ edgeId: e.id, b: String(e.rel.b), label: String(e.rel.ab || '') }));
      const fold = foldPlaceEdges(base, rawList.concat([{ edgeId: '__new__', b: bId, label: x }]));
      const keptNew = (fold.keep || []).find((k) => k.edgeId === '__new__');
      if (!keptNew) {
        const into = (fold.dropped || []).find((d) => d.edgeId === '__new__');
        /* v6.5.0：3 级及以上折叠时 into.into 可能自己也被吸收 → 沿 dropped 链找到最终保留的边（标签不丢） */
        let targetB = into ? into.into : '';
        const seenT = {};
        while (targetB) {
          if (seenT[targetB]) break;
          seenT[targetB] = 1;
          const d2 = (fold.dropped || []).find((d) => d.b === targetB);
          if (!d2) break;
          targetB = d2.into;
        }
        const tgt = targetB ? (fold.keep || []).find((k) => k.b === targetB) : null;
        if (tgt) {
          const e = items.find((it2) => it2 && it2.id === tgt.edgeId);
          const tk = (fold.keep || []).find((k) => k.edgeId === tgt.edgeId);
          if (e && e.rel && tk && String(tk.label || '') !== String(e.rel.ab || '')) {
            if (tk.label) e.rel.ab = tk.label; else delete e.rel.ab;
            e.title = relTitle(titleOf(base, e.rel.a), titleOf(base, e.rel.b), e.rel.ab || '', e.rel.ba || '');
          }
        }
        return { ok: true, id: tgt ? tgt.edgeId : '', existed: true, absorbed: true,
          names: into ? [{ from: nb, to: titleOf(base, targetB) }] : [] };
      }
      x = String(keptNew.label || ''); y = '';
      const id = opts.id || newId();
      const rec = { id: id, title: relTitle(na, nb, x, y), rel: { kind: kind, a: aId, b: bId } };
      if (x) rec.rel.ab = x;
      items.push(rec);
      const pn = placeNormalize(base, { aId: aId, dry: opts.dry || opts.noFx });
      return { ok: true, id: id, created: true, names: pn.names };
    }
    if (def.perA) {
      const ex = items.find((e) => e && e.rel && e.rel.kind === kind && e.rel.a === aId);
      if (ex) { ex.rel.b = bId; setLabels(ex); return { ok: true, id: ex.id, updated: true }; }
    }
    if (def.perPair) {
      const ex = items.find((e) => e && e.rel && e.rel.kind === kind
        && ((e.rel.a === aId && e.rel.b === bId) || (e.rel.a === bId && e.rel.b === aId)));
      if (ex) { setLabels(ex); return { ok: true, id: ex.id, updated: true }; }
    }
    if (def.multi) {
      const dup = items.find((e) => {
        if (!e || !e.rel || e.rel.kind !== kind) return false;
        const same = (e.rel.a === aId && e.rel.b === bId) || (e.rel.a === bId && e.rel.b === aId);
        if (!same) return false;
        if (kind === 'role' || kind === 'orgrel') {
          const eab = e.rel.ab || '', eba = e.rel.ba || '';
          return (e.rel.a === aId) ? (eab === x && eba === y) : (eab === y && eba === x);
        }
        return true;      // about：同对去重
      });
      if (dup) { if (dup.on === false) delete dup.on; return { ok: true, id: dup.id, existed: true }; }
    }
    const id = opts.id || newId();
    const rec = { id, title: relTitle(na, nb, x, y), rel: { kind, a: aId, b: bId } };
    if (x) rec.rel.ab = x;
    if (y) rec.rel.ba = y;
    items.push(rec);
    return { ok: true, id, created: true };
  }

  /* 给非法组合的反馈提示：按两端分类给出可用关系。 */
  function relAllowedHint(la, lb) {
    const out = [];
    for (const kind of REL_KINDS) {
      if (relEndsOk(kind, la, lb)) out.push(REL_DEFS[kind].label);
    }
    return out.length ? out.join('、') : '这两类条目之间不能建立关系';
  }

  /* 删一条关系（无向匹配：a/b 顺序互换也命中）。
   * role/orgrel 省略称谓（ab/ba 都空）→ 删该对全部；给了称谓 → 只删匹配的那条。
   * 未命中返回 { ok:false, why:'没有这条关系' }。 */
  function relDelete(base, kind, aId, bId, ab, ba, opts) {
    opts = opts || {};
    if (!aId || !bId) return { ok: false, why: '关系两端必须都存在' };
    if (aId === bId) return { ok: false, why: '关系两端不能是同一条' };
    const relCat = relCatOf(base);
    if (!relCat || !relCat.items || !relCat.items.length) return { ok: false, why: '没有这条关系' };
    const x = String(ab == null ? '' : ab).trim();
    const y = String(ba == null ? '' : ba).trim();
    const labelSensitive = (kind === 'role' || kind === 'orgrel') && (x || y);
    const hits = [];
    for (const e of relCat.items) {
      if (!e || !e.rel || e.rel.kind !== kind) continue;
      const same = (e.rel.a === aId && e.rel.b === bId) || (e.rel.a === bId && e.rel.b === aId);
      if (!same) continue;
      if (labelSensitive) {
        const eab = e.rel.ab || '', eba = e.rel.ba || '';
        const eX = (e.rel.a === aId) ? eab : eba;
        const eY = (e.rel.a === aId) ? eba : eab;
        if (x && eX !== x) continue;
        if (y && eY !== y) continue;
      }
      hits.push(e);
    }
    if (!hits.length) return { ok: false, why: '没有这条关系' };
    relCat.items = relCat.items.filter((e) => hits.indexOf(e) < 0);
    if (!relCat.items.length) base.cats = base.cats.filter((c) => c !== relCat);
    if (!(opts.dry || opts.noFx)) {
      let i = 0;
      for (const e of hits) {
        const rec = { at: Date.now(), kind: 'item', catId: relCat.id, catName: REL_CAT_NAME, idx: i++, item: JSON.parse(JSON.stringify(e)) };
        if (opts.group) rec.group = opts.group;
        pushTrash(rec);
      }
    }
    return { ok: true, count: hits.length, ids: hits.map((e) => e.id) };
  }

  /* 删除条目后清理挂在它上面的全部关系（连带进回收站；dry/noFx 时不写）。 */
  function dropRelsFor(base, deadIds, opts) {
    if (!deadIds || !deadIds.size) return 0;
    const rc = relCatOf(base);
    if (!rc || !(rc.items || []).length) return 0;
    const dry = !!(opts && (opts.dry || opts.noFx));
    const keep = [];
    let n = 0;
    for (const it of rc.items) {
      if (it && it.rel && (deadIds.has(String(it.rel.a || '')) || deadIds.has(String(it.rel.b || '')))) {
        if (!dry) {
          const rec = { at: Date.now(), kind: 'item', catId: rc.id, catName: rc.name, idx: n, item: JSON.parse(JSON.stringify(it)) };
          if (opts && opts.group) rec.group = opts.group;
          pushTrash(rec);
        }
        n++;
        continue;
      }
      keep.push(it);
    }
    if (!n) return 0;
    rc.items = keep;
    if (!keep.length) base.cats = base.cats.filter((c) => c !== rc);
    return n;
  }

  /* 器物隐式跟随（v5.3.1）：器物有触发词 + 与「普通人物（非玩家）」有归属关系 → 返回该人物 id，否则 ''。
   * 与 activeBase 的唤醒判定同一口径；条目卡片「跟随」徽标用它（让作者看得到器物为何被带进来）。 */
  function implicitFollowOwnerId(base, it) {
    if (!it || !Array.isArray(it.trigger) || !it.trigger.length) return '';
    const loc = findItemById(base, it.id);
    if (!loc || loc.cat !== '器物') return '';
    const ow = (relIndex(base).ownerOf || {})[it.id];
    if (!ow || !ow.id) return '';
    const o = findItemById(base, ow.id);
    if (!o || !o.item || isPlayerItem(o.item)) return '';
    if (o.cat !== '角色' || String(o.item.sub || '') !== '人物') return '';
    return String(ow.id);
  }

  /* 本轮注入的 base（v2）：
   *   · 普通条目按 常驻 / 触发词 / 粘性 筛选，触发条目受 MAX_INJECT_HIT 截断；
   *   · 「跟随关系」唤醒（沿用）；
   *   · 地理祖先链补齐（只带祖先、不占配额）；
   *   · 历史连带：被注入的历史 → 关联目标（只一跳、不占配额；目标为地理再补祖先）；
   *   · 关系条目本身不输出（渲染时按 full 建索引）。 */
  function activeBase() {
    const base = readBase();
    const hits = refreshHits();
    const len = chatLen();
    let left = MAX_INJECT_HIT;
    const keep = {};
    const cats = (base.cats || []).map((c) => ({ id: c.id, name: c.name, items: [] }));
    const ciOf = (item) => (base.cats || []).findIndex((c) => (c.items || []).indexOf(item) >= 0);

    /* v5.3.3 强制注入：本轮作者点名的条目（不占 20 条触发配额、不写 hits；停用 / 已删自动作废）。 */
    const forcedIds = activeForceIds(base);
    const forceSet = {};
    for (const id of forcedIds) forceSet[id] = 1;

    const trigPicked = [];
    (base.cats || []).forEach((c, ci) => {
      if (c.name === REL_CAT_NAME) return;
      for (const it of (c.items || [])) {
        if (!it || !isItemOn(it)) continue;
        const isForced = !!forceSet[it.id];
        if (!isForced && !isEntryActive(it, hits, len)) continue;
        const tr = Array.isArray(it.trigger) ? it.trigger : [];
        if (tr.length && !isForced) {
          const at = (typeof hits[it.id] === 'number') ? hits[it.id] : -1;
          trigPicked.push({ it: it, ci: ci, at: at });
          continue;
        }
        cats[ci].items.push(it);
        keep[it.id] = 1;
      }
    });
    /* v6.5.0：触发命中按最近命中楼层倒序，再截 MAX_INJECT_HIT 条（最近提到的优先）。 */
    trigPicked.sort((x, y) => (y.at - x.at) || (x.ci - y.ci));
    for (const p of trigPicked) {
      if (left <= 0) break;
      if (keep[p.it.id]) continue;
      cats[p.ci].items.push(p.it);
      keep[p.it.id] = 1;
      left--;
    }

    /* 强注补齐：触发词没命中 / 被 20 条截掉的强制条目，在这里直接进注入（不占任何配额）。 */
    for (const id of forcedIds) {
      if (keep[id]) continue;
      const oi = findItemById(base, id);
      if (!oi || oi.cat === REL_CAT_NAME || !isItemOn(oi.item)) continue;
      const ci = ciOf(oi.item);
      if (ci < 0 || ci >= cats.length) continue;
      cats[ci].items.push(oi.item);
      keep[id] = 1;
    }

    /* 跟随关系唤醒（v5.3.1）：
     *   · 手动「跟随关系」（follow===true，任意可关系分类）；
     *   · 器物隐式跟随：器物有触发词 + 与「普通人物（非玩家）」有归属关系（own）→ 该人物本轮在场就跟着进来（不用勾）。
     * 只一跳（被唤醒条目不会再唤醒它的关系对象，关系扫描只跑一遍）、每轮最多 WOKE_MAX=7 条（隐式与手动共享、按关系条目顺序先到先得）。
     * 跟随唤醒**不占** MAX_INJECT_HIT 触发配额（独立计数，两套互不挤占）。
     * 玩家不算“在场对端”：归属玩家的器物 / 挂在玩家关系边上的 follow 条目，不因玩家常驻被每轮唤醒
     * （玩家要用自己的物品会在输入里写名字 → 触发词唤醒；要每轮在就设常驻=不填触发词）。 */
    const WOKE_MAX = 7;
    let wokeLeft = WOKE_MAX;
    const woke = [];
    const actOn = (id) => !!id && !!keep[id] && id !== PLAYER_ID;
    const relCat = (base.cats || []).find((c) => c.name === REL_CAT_NAME);
    for (const r of ((relCat && relCat.items) || [])) {
      if (!r || !r.rel || !isItemOn(r)) continue;
      const a = String(r.rel.a || ''), b = String(r.rel.b || '');
      const aOn = actOn(a), bOn = actOn(b);
      if (!aOn && !bOn) continue;
      const activeId = aOn ? a : b;
      const other = aOn ? b : a;
      if (!other || keep[other]) continue;
      const oi = findItemById(base, other);
      if (!oi || oi.cat === REL_CAT_NAME || !isItemOn(oi.item)) continue;
      let followOk = oi.item.follow === true;    // 手动勾「跟随关系」
      if (!followOk && oi.cat === '器物' && r.rel.kind === 'own') {
        /* 器物隐式跟随：归属端是普通人物（非玩家）才成立 */
        const act = findItemById(base, activeId);
        if (act && act.cat === '角色' && String(act.item.sub || '') === '人物' && !isPlayerItem(act.item)) followOk = true;
      }
      if (!followOk) continue;
      const tr = Array.isArray(oi.item.trigger) ? oi.item.trigger : [];
      if (!tr.length) continue;                 // 常驻的不需要唤醒
      if (woke.indexOf(other) < 0) woke.push(other);
    }
    for (const id of woke) {
      if (wokeLeft <= 0) break;
      if (keep[id]) continue;
      const oi = findItemById(base, id);
      if (!oi) continue;
      const ci = ciOf(oi.item);
      if (ci < 0) continue;
      cats[ci].items.push(oi.item);
      keep[id] = 1; wokeLeft--;
    }

    const addItem = (it) => {
      if (!it || keep[it.id] || !isItemOn(it)) return;
      const ci = ciOf(it);
      if (ci < 0) return;
      cats[ci].items.push(it);
      keep[it.id] = 1;
    };
    const addGeoAncestors = (it) => {
      for (const p of geoAncestors(base, it)) addItem(p);
    };

    /* 地理祖先链：任一地理条目在场 → 其全部祖先一并注入（不占触发配额）。 */
    (base.cats || []).forEach((c) => {
      if (c.name !== '地理环境') return;
      for (const it of (c.items || [])) if (it && keep[it.id]) addGeoAncestors(it);
    });

    /* 历史连带注入：历史在场 → 关联目标（只一跳、不占配额）；目标为地理再补祖先。
     * v6.5.0：只处理「初始就在场」的历史条目，防止被连带唤醒的历史再连锁唤醒（2-hop）。 */
    const R = relIndex(base);
    const histInit = {};
    for (const c of (base.cats || [])) {
      if (c.name !== '历史') continue;
      for (const it of (c.items || [])) if (it && keep[it.id]) histInit[it.id] = 1;
    }
    for (const c of (base.cats || [])) {
      if (c.name !== '历史') continue;
      for (const it of (c.items || [])) {
        if (!it || !histInit[it.id]) continue;
        for (const t of (R.aboutOf[it.id] || [])) {
          const loc = findItemById(base, t.id);
          if (!loc || !isItemOn(loc.item)) continue;
          addItem(loc.item);
          if (loc.cat === '地理环境') addGeoAncestors(loc.item);
        }
      }
    }

    return { v: 2, cats };
  }

  // 真正会注入的完整文本（预览与注入共用，保证所见即所得）
  function injectBody(baseOverride) {
    const full = readBase();
    if (!full || !(full.cats || []).length) return '';
    const base = baseOverride || full;
    // v5.0.0：【玩家】块置顶 + 设定正文；v5.2.0 副模式主 AI 只写正文 → 不带【玩家维护】行
    const text = coreText(base, full, !mgrIsSub());
    if (!text) return '';                 // 空设定（且无玩家）→ 注入空串，不污染上下文
    return BEGIN + '\n' + text + '\n' + END;
  }

  /* ⚠️ v2.3 已删（整块只剩下面那个 hasTargets 判断还在用 —— 副 API 点名时要用）。
   * 面板发来的「建设定」请求：读取 / 写入 / 生成注入文本。
   * 生命周期**照搬剧情指令**：一次性 —— 收到一次 AI 回复后无论成没成，请求都撤掉。
   * （v1.4.1 之前是"没补成就一直留着"，真机证明那是错的：模型不照办时，
   *   它会**每轮都重新注入**，等于在提示词里长期多挂一条被无视的指令。）
   * 没补成就 toast 提示「再点一次」，由 <user> 决定要不要重试。 */
  /* 一次请求 = 「文本」或「点名」**至少有一个**。
   * v1.7.4 起允许「点名 + 空文本」：点「AI 完善」时输入框刻意**留空**（见 startPolish），
   * 空着就表示"方向由 AI 自己判断"。所以这里不能再用"空文本 = 删键"这条老规则，
   * 否则点完「AI 完善」请求会当场消失。 */
  const hasTargets = (o) => !!(o && Array.isArray(o.targets) && o.targets.length);
  /* v1.9.0：`sjda_req` 槽位（readReq / writeReq）已删除。
   * 它存在的唯一理由是"请求要活到下一轮生成"；副 API 是当场跑完的，
   * 「当前这次要求」其实就是面板里那个文本框（+ 勾选 + 点名），不需要落盘。
   * 于是这里只剩**草稿**（下面 draftSlot）：文本框内容要跨面板开关活着。 */
  /* 条目 id → 所属分类 id（v1.9.0）。
   * 为什么不再用 UI.catId：条目卡现在渲染在**总览页**的分类下拉框里，
   * 而 UI.catId 只在"单条编辑页"有意义。动作（上移/下移/删除）必须自己带分类，
   * 否则从总览点删会删到"上次编辑过的那个分类"里去 —— 这是静默改错数据的经典形态。 */
  function catOfEl(itemId) {
    const base = readBase();
    for (const c of (base.cats || [])) {
      if ((c.items || []).some((x) => x && x.id === itemId)) return c.id;
    }
    return null;
  }

  // 按 id 找条目 → { cat, item }（改写通道要用它拿到"现状"和定位替换目标）
  function findItemById(base, id) {
    for (const c of ((base && base.cats) || [])) {
      const it = (c.items || []).find((x) => x && x.id === id);
      if (it) return { cat: String(c.name == null ? '' : c.name), item: it };
    }
    return null;
  }

  /* ⚠️ v2.3 已删（polishSel 等函数不在了，留着是记住为什么需要多选）。
   * 「AI 完善」的**多选**（改写点名制的选择态）。
   * 为什么需要：设定是**成组**的（一个势力 + 它的人物 + 它的规矩），一次只能点一条不成立 —— 真机反馈。
   * 选择态**跨分类累积**：可以在「人物」勾几条、再去「势力组织」勾几条，然后一次性送出去。
   *
   * ⚠️ 有意用**模块级**状态、而不是写进 chatMetadata：
   *    它是一次性的"编辑期选择"，不是数据。存进聊天元数据会留下一个看不见的残留 ——
   *    下次开面板莫名其妙已勾几条，用户会困惑。关面板就丢，是可接受的代价。
   * ⚠️ 用 data 属性定位勾选框（本项目铁律 4），且勾选时**不整块 rerender**
   *    （否则移动端会跳回列表顶部、丢失滚动位置）。 */

  /* ---------- 清理旧版自动建的隐藏正则 ----------
   * v2.12–v2.17 期间，脚本会替用户建一条把 `<mind_now>` 藏起来的正则
   * （聊天里不显示、提示词里保留）。`<mind_now>` 与想法功能在 v2.17.1 / v2.22.0
   * 先后删除，那条正则就成了"幽灵配置"：用户找不到它的来历，删了又不知道会不会坏。
   * 这里在启动与打开面板时各清一次（幂等）。名字用**旧值**匹配 —— 它只用于清理。 */
  const MIND_RX_ID   = 'sjda-mind-now';
  const MIND_RX_NAME = '【世界基底（自动）】隐藏 <mind_now>（自动）';

  function cleanupMindNowRegex() {
    try {
      const c = ctx();
      const es = c && c.extensionSettings;
      if (!es || !Array.isArray(es.regex)) return;
      const k = es.regex.findIndex((r) => r && (r.id === MIND_RX_ID || r.scriptName === MIND_RX_NAME));
      if (k < 0) return;
      es.regex.splice(k, 1);
      if (typeof c.saveSettingsDebounced === 'function') c.saveSettingsDebounced();
      log('已清理旧版自动建的 <mind_now> 隐藏正则');
    } catch (e) { /* 清理失败不影响任何功能 */ }
  }
  /* 真正走 IN_CHAT 的那一段（设定 + 写入规则）。
   * **只此一处拼** —— 注入与预览都调它，免得两处各拼一次、慢慢漂走（预览=产出同源）。 */
  /* v6.0.0：下一步剧情（仅作者填写的一次性引导）→ 发给主 AI 正文（主 / 副模式都发；不进 <world_auto> 既定事实区） */
  function nextStoryBlock(beatsOverride) {
    const nx = readStory().next || {};
    const beats = Array.isArray(beatsOverride) ? storyNextBeatsNorm(beatsOverride) : (Array.isArray(nx.beats) ? nx.beats : []);
    const conflictNote = isGodMode() ? '若与本轮用户输入冲突，以用户输入为准' : '若与玩家本轮输入冲突，以玩家输入为准';
    const prioNote = '作者在以上节拍中明确指定的动作 / 心理 / 情节优先于常规叙事视角限制，其余未指定部分仍遵循叙事视角';
    /* 单条「整段」且无 actor = 旧的自由文本用法：保持原来的单块措辞，不编号 */
    if (beats.length === 1 && beats[0].type === '整段' && !String(beats[0].actor || '').trim()) {
      const t1 = String(beats[0].text || '').trim();
      if (!t1) return '';
      return '\n【下一步剧情 · 本轮引导】\n' + t1
        + '\n（以上是作者为下一轮正文填写的剧情走向引导：请朝这个方向展开正文，不要把这条指引本身写进正文，也不要因此改动设定。）';
    }
    if (beats.length) {
      const list = beats.map((b, i) => {
        const act = String(b.actor || '').trim();
        return (i + 1) + '. 【' + (act ? (act + ' · ') : '') + b.type + '】' + String(b.text || '').trim();
      }).join('\n');
      if (beats.length === 1) {
        return '\n【下一步剧情 · 本轮引导】\n'
          + '把下面这一拍自然写进正文（作者给本轮的方向引导，不是正文；不要照抄序号 / 类型标签）：\n'
          + list
          + '\n（只写这一拍；' + prioNote + '；' + conflictNote + '；不要照抄标签；不要改写设定条目。）';
      }
      return '\n【下一步剧情 · 本轮引导】\n'
        + '按 1 → ' + beats.length + ' 的顺序把以下节拍自然写进正文（作者给本轮的方向引导，不是正文；不要照抄序号 / 类型标签）：\n'
        + list
        + '\n（按顺序写：上一拍发生后再写下一拍；不要调换顺序或跳过关键节拍；每拍自然展开、合理分配篇幅，确保全部 ' + beats.length + ' 拍都在本轮正文落地，不要前重后轻或草草略过末尾节拍；' + prioNote + '；' + conflictNote + '；不要照抄标签；不要改写设定条目。）';
    }
    if (Array.isArray(beatsOverride)) return '';
    const t = storyNextText();
    if (!t) return '';
    return '\n【下一步剧情 · 本轮引导】\n' + t
      + '\n（以上是作者为下一轮正文填写的剧情走向引导：请朝这个方向展开正文，不要把这条指引本身写进正文，也不要因此改动设定。）';
  }
  /* v6.6.0 人物长期规划：只注入「当前在场」角色（剧情页当前场景 · 在场；非上帝模式玩家天然在场）的
   * 长期规划 + 已发生进展。软背景、可忽略；带时间线护栏，不要求本轮推进、不安排动作。 */
  function planContextText(base) {
    try {
      if (isLegacyChat()) return '';
      const st = readStory();
      const god = isGodMode();
      const pInj = playerInjectOn();
      const ids = ((st.scene && st.scene.present) || []).slice();
      if (!god && pInj) {
        const plP = playerOf(base);
        if (plP && plP.id && ids.indexOf(plP.id) < 0) ids.push(plP.id);
      }
      if (!ids.length) return '';
      const lines = [];
      const seen = {};
      for (const id of ids) {
        if (!id || seen[id]) continue;
        seen[id] = 1;
        const loc = findItemById(base, id);
        const it = loc && loc.item;
        if (!it || it.rel || loc.cat !== '角色' || String(it.sub || '') !== '人物' || !isItemOn(it)) continue;
        if (it.player && !pInj) continue;
        const f = it.fields || {};
        const plan = String(f['长期规划'] == null ? '' : f['长期规划']).replace(/\s+/g, ' ').trim();
        const prog = String(f['规划进展'] == null ? '' : f['规划进展']).replace(/\s+/g, ' ').trim();
        if (!plan && !prog) continue;
        const name = String(it.title || '').trim() || (it.player ? PLAYER_DEFAULT_NAME : '（未命名人物）');
        let line = '- ' + name;
        if (plan) line += '｜长期规划：' + plan;
        if (prog) line += '｜已发生进展：' + prog;
        lines.push(line);
      }
      if (!lines.length) return '';
      const tailGuard = god
        ? '时间只随剧情与场景自然流动。'
        : '不得替玩家决定；时间只随玩家行动与场景自然流动。';
      return '\n【人物长期规划 · 背景】\n（只是角色自己的长期意愿与已发生的进展，不是本轮任务，可完全忽略；场景没有自然机会就不提。不得让角色凭空出现、瞬移、切场或快进 / 跳过时间；' + tailGuard + '）\n' + lines.join('\n');
    } catch (e) { return ''; }
  }
  function planContextBlock(base) { return planContextText(base) || ''; }

  /* v6.3.0 叙事视角（玩法模式）提示词：附在注入最末（最靠近用户输入，权重最高）。
   * 玩家模式 / 观察模式 / 上帝模式 三选一，按聊天存（sjda_playmode，默认玩家模式）。 */
  const PLAY_MODE_PROMPT = {
    player: [
      '【叙事视角 · 玩家模式】',
      '- <user> 由用户扮演：围绕用户输入（<latest_input>）充分展开 <user> 的动作、神态、走位、语气与肢体细节，把用户的意图自然演活，不要一笔带过。',
      '- 在场景互动中保持 <user> 持续在场并积极参与：照其性格、身份与习惯，自然写出 <user> 的日常动作、神态变化、移动、接物、观察、寒暄与简短应答（可穿插多处，不限于一两句），让 <user> 像活在场里的人而非旁观镜头。',
      '- 守住主导权边界：不得替 <user> 做有实质后果的决定 / 选择 / 立场表态 / 重大承诺，不擅自使用关键物品技能、花钱或发动攻击，不写 <user> 的心理独白；场景照常推进，不要停下来等用户回应。',
    ].join('\n'),
    observer: [
      '【叙事视角 · 观察模式】',
      '- <user> 由你按其性格、习惯、处境与长期规划自主演绎：<user> 是有独立意志的角色，主动推进自己的日常与事务——可自主发起对话、提问、拒绝、探索、调查、交涉、选择去向与常规取舍，不必等他人带动或只做被动跟随。',
      '- 若用户输入（<latest_input>）给出了具体言行或意图，自然顺应；用户未介入时，由 <user> 自行决定并展开行动；世界与他人也按各自逻辑自行推进，不必停下来等用户回应，也不要刻意让全场围着 <user> 转。',
      '- 仅保留不可逆红线：避免替 <user> 做彻底不可逆的重大人生抉择（背叛、告白、牺牲、杀人、终身承诺）；其余日常判断、行动与态度表态均可由 <user> 自主完成。',
    ].join('\n'),
    god: [
      '【叙事视角 · 上帝模式】',
      '- 用户不扮演 <user>：<user> 只是这世界里的一个普通角色，与其他角色同等对待，由你按性格与处境自然演绎其言行与决定。',
      '- 用户消息视为作者 / 导演的指示或场景提示，不是 <user> 的台词；不要用「你」称呼 <user>，不要向用户发问、不要等用户做决定。',
      '- <user> 的条目已作为普通角色列在设定中，照其性格、关系、处境演绎即可。',
    ].join('\n'),
  };
  function playPerspectiveText() {
    let txt = PLAY_MODE_PROMPT[readPlayMode()] || PLAY_MODE_PROMPT.player;
    if (!txt) return '';
    try {
      const pl = playerOf(readBase());
      const t = pl ? String(pl.title || '').trim() : '';
      if (t && t !== PLAYER_DEFAULT_NAME && t !== PLAYER_LEGACY_NAME) {
        txt = txt.replace(/<user>/g, t);
      }
    } catch (e) {}
    return txt;
  }
  function playPerspectiveBlock() {
    if (isLegacyChat()) return '';
    const t = playPerspectiveText();
    return t ? ('\n\n' + t) : '';
  }
  function injectCore(v, bodyOverride) {
    if (isLegacyChat()) return '';      // 旧结构只读 + 不注入
    const base = (v && v.base) || emptyBase();
    const body = (bodyOverride != null) ? bodyOverride : injectBody(base);
    const nextBlk = nextStoryBlock();
    const bpBlk = (typeof bpInjectBlock === 'function') ? bpInjectBlock(readBase()) : '';
    const planBlk = planContextBlock(readBase());   // v6.6.0：在场判定用完整 base（不依赖触发词命中）
    const hasAnyWorldContent = !!(body || nextBlk || bpBlk || planBlk);
    const playBlk = hasAnyWorldContent ? playPerspectiveBlock() : '';   // v6.3.0：叙事视角（玩家 / 观察 / 上帝）；空设定不注入
    /* v5.2.0 副 API 模式：主 AI 只写正文 —— 不注入写入规则（也不要求写 <world_edit>）。 */
    if (mgrIsSub()) return body + nextBlk + bpBlk + planBlk + playBlk;
    /* v3.1.1：有设定方向在跟踪时，即使当前没有可注入的设定正文（空设定 / 全部被触发词过滤掉）
     * 也要注入 <world_edit_rule> —— 否则 AI 拿不到「本轮必须按 <setting_goal> 写 +/~」的指令，
     * 设定方向就永远建不出来。 */
    return body + nextBlk + bpBlk + planBlk + recordBlock(hasAnyWorldContent || goalActive()) + playBlk;
  }
  /* 预览 / 字数 / 反馈材料用的**全部**内容：IN_CHAT 那段 + BEFORE_PROMPT 的设定方向层。
   * ⚠️ 注入时**不能**用它 —— 两段位置不同，必须分两次 setExtensionPrompt。 */
  /* BEFORE_PROMPT 单槽内容：只剩「设定方向」一段；空段剔除，全空返回 ''（= 不占位）。
   * v5.2.0 副 API 模式：设定方向由管理员读取并完成，不再发给主 AI（主 AI 只写正文）。 */
  function beforeBlock() {
    if (isLegacyChat()) return '';      // 旧结构只读 + 不注入
    if (mgrIsSub()) return '';
    return [goalBlock()].filter(Boolean).join('\n\n');
  }
  function injectFullText(v, bodyOverride) {
    const before = beforeBlock();
    return injectCore(v, bodyOverride)
      + (before ? '\n\n（以上走 IN_CHAT d1，以下走 BEFORE_PROMPT、位置在用户消息之前）\n' + before : '');
  }

  /* ST 宏解析（v5.0.0 修）：注入前交给 ST 的 substituteParams —— `<user>` / `{{user}}` / `<bot>` 等
   * 都会换成当前用户角色名 / 角色名（玩家默认名存 `<user>` 就靠它变成真名）。
   * 扩展注入槽（setExtensionPrompt）在部分 ST 版本不走宏替换，所以这里主动做一遍；没有该接口时
   * 只兜底替换 `<user>` / `{{user}}` → name1。 */
  function macroResolve(text) {
    const s = String(text == null ? '' : text);
    if (!s) return s;
    try {
      const c = ctx();
      if (c && typeof c.substituteParams === 'function') return String(c.substituteParams(s));
      const nm = String((c && c.name1) || '').trim();
      if (nm) return s.replace(/<\s*user\s*>/gi, () => nm).replace(/\{\{\s*user\s*\}\}/gi, () => nm);
    } catch (e) {}
    return s;
  }

  function inject() {
    const c = ctx();
    if (typeof c.setExtensionPrompt !== 'function') return;
    const posChat = (PT.IN_CHAT != null) ? PT.IN_CHAT : 1;   // 硬编码兜底：IN_CHAT = 1
    try {
      if (isLegacyChat()) {
        /* 旧结构聊天：一律注入空串（只读 + 不注入；也不刷新命中记录等副作用）。 */
        c.setExtensionPrompt(TAG_INJECT, '', posChat, INJECT_DEPTH, false);
        const posBefore = (PT.BEFORE_PROMPT != null) ? PT.BEFORE_PROMPT : 2;
        c.setExtensionPrompt(TAG_BEFORE, '', posBefore, 0, false);
        return;
      }
      /* 设定：IN_CHAT depth 1 —— 2026-10-11 实测出来的位置（再远就压不住聊天历史惯性）。 */
      const v = injectView();
      const injTxt = macroResolve(injectCore(v));
      c.setExtensionPrompt(TAG_INJECT, injTxt, posChat, INJECT_DEPTH, false);
      try {
        let nInj0 = 0;
        try { nInj0 = countRenderItems(v && v.base); } catch (e2) {}
        diagPushInject(String(injTxt || '').length, nInj0, goalActive());
      } catch (e2) {}
      /* v2.1.0：BEFORE_PROMPT 单槽（原 sjda_plot / sjda_goal / sjda_next 三槽合一，见 TAG_BEFORE 注释）。
       * 为什么每次都要设（哪怕为空）：不设会残留上一轮的内容 —— 清空的唯一方式是写入空串。
       * 空内容时 setExtensionPrompt 传空串，ST 不会为它占位，等于没有。 */
      const posBefore = (PT.BEFORE_PROMPT != null) ? PT.BEFORE_PROMPT : 2;
      c.setExtensionPrompt(TAG_BEFORE, macroResolve(beforeBlock()), posBefore, 0, false);
      /* 一次性清理 v2.1.0 之前的三个旧 key（首跑各写一次空串；ST 空串 = 删除该 key）。 */
      if (!legacyCleared) {
        legacyCleared = true;
        for (const k of LEGACY_BEFORE_KEYS) {
          try { c.setExtensionPrompt(k, '', posBefore, 0, false); } catch (e) {}
        }
      }
      /* v1.9.0：**只注入设定**。原来这里还有一条 BEFORE_PROMPT 的「请求通道」，
       * 把 <user> 的共建要求挂到下一轮生成上。副 API 验证可用之后它就没有存在意义了：
       *   ① 它天生"落后一轮"（正文按旧设定演完，区块才到）—— 这正是用户要解决的问题；
       *   ② 它要求 AI 在写正文的同时额外输出区块，模型经常不照办；
       *   ③ 区块会进聊天记录，得靠 3 条隐藏正则去遮 —— 而正则本身也是维护负担。
       * 删掉之后：设定共建只在副 API 里发生，聊天里一个多余字符都没有。 */
    } catch (e) { warn('注入失败', e); }
  }

  /* ---------- 4. 事件挂钩 ---------- */
  function hook(name, cb) {
    try {
      const es = ctx().eventSource;
      if (es && ET[name]) { es.on(ET[name], cb); return ET[name]; }
    } catch (e) { warn('挂事件失败 ' + name, e); }
    return null;
  }
  const hooked = [];
  const hookSave = (name, cb) => {
    const ev = hook(name, cb);
    if (ev) hooked.push([ev, cb]);
    // 挂不上就**说出来**：静默失败会让"功能没反应"变成查不出的悬案
    // （ET 表里没有这个事件名 = 当前 ST 版本不支持，功能会优雅降级而不是崩）
    else warn('事件未挂上（当前 ST 的 event_types 里没有它）：' + name);
    return ev;
  };

  hookSave('GENERATION_AFTER_COMMANDS', inject);          // 生成前注入（re-roll / continue / 兕底）
  /* MESSAGE_SENT -> inject（v1.14.1 修触发词漏检）：
   * ST Generate() 里 GENERATION_AFTER_COMMANDS 先于 chat.push() 发出 ——
   * inject() 跑时用户消息还没进 chat，scanTexts 扫不到触发词 -> 该注入的没注入。
   * 症状：首次不遵守设定、re-roll 又好（消息已在 chat）。
   * MESSAGE_SENT 在 chat.push() 之后 -> 此时重算命中，触发词在窗口里。 */
  hookSave('MESSAGE_SENT', inject);                       // 消息入 chat 后补一次
  // 切聊天 / 聊天载入完成：重新读取该聊天的设定并注入，并补齐缺失的默认分类骨架。
  // ⚠️ 必须重读（readBase 每次都现场取 meta()），因为 ST 此时刚刚换过 chat_metadata 引用。
  hookSave('CHAT_CHANGED', () => {
    try { resetBaseInfoCache(); } catch (e) {}
    diagInjSig = '';                  // v6.5.0：切聊天后诊断注入签名重新计
    try {
      if (autosaveMetaRef && meta() !== autosaveMetaRef) {
        if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; }
        autosavePending = false;
        autosaveMetaRef = null;
      }
    } catch (e) {}
    try { closeSheet(); } catch (e) {}
    try {
      UI.itemId = null; UI.catId = null; UI.prefill = null; UI.subDraft = ''; UI.parentDraft = ''; UI.formDraft = null;
      UI.playerEdit = false; UI.nextDraft = null; UI.nextKeepDraft = null; UI.nextPrev = false; UI.mgrDetail = false; UI.sumOld = false; UI.sumDone = false;
      UI.bpOpen = false; UI.bpTab = 'acts'; UI.bpActView = ''; UI.bpReveal = {};
      playerDraft = null; plotEdit = null;
      maintPreview = null; maintFormErr = '';
      if (typeof rlDlg !== 'undefined') rlDlg = null;
      if (typeof relAddDlg !== 'undefined') relAddDlg = null;
      if (typeof assistResetRuntime === 'function') assistResetRuntime();
      searchQuery = '';
    } catch (e) {}
    // 切到新聊天：本聊天为空 → 按当前用户绑定的模板（或默认模板）带入一份副本
    if (!applyTemplateIfEmpty()) seedIfEmpty();
    applyCatsRuntime();     // v6.0.0：按新聊天的分类配置重算主模式 03 内容
    inject(); refreshButton();
    try { if (panelRoot()) rerender({ top: true }); } catch (e) {}
  });
  /* 切 persona（v2.1）。**只对空聊天自动套用**；已有设定一律不动 ——
   * 切用户是全局动作，不该顺手把人家正在写的这份设定换掉（换了还要靠快照才能找回）。
   * 提示条不用在这里拼：rerender 每次都会现场取 curPersona() 重算。 */
  hookSave('PERSONA_CHANGED', () => {
    if (applyTemplateIfEmpty()) inject();
    rerender(); refreshButton();
  });
  // 有些版本 CHAT_CHANGED 早于聊天数据落位，载入完成事件再补一次（缺失时静默）
  hookSave('CHAT_LOADED', () => { if (!applyTemplateIfEmpty()) seedIfEmpty(); const weCh = consumeWorldEdit(); applyCatsRuntime(); inject(); if (weCh) rerender(); });
  /* swipe / 重新生成：被撤掉的那条没了，注入要按新的最后一条重算。
   * 2026-12-02：swipe 还会带来一个新的 <world_edit>，所以先消费（内部会回滚上一次）。 */
  /* swipe：**先把状态按现存楼层重建，再消费新区块**。
   * 顺序反了会踩外部写入守卫 —— 重放结果与元数据不一致时，守卫会以为"外部改过"，
   * 于是把旧版本的改动当成新基线留下（实测：甲撤不掉）。 */
  hookSave('MESSAGE_SWIPED', () => {
    rebuildFromChat(); consumeWorldEdit();
    try { clearConsumedNextStory(); } catch (e) {}   // v6.0.0：swipe / 重新生成落地同样消耗「下一步剧情」
    inject(); rerender();
    if (mgrIsSub()) { try { mgrAfterMessage({ delayMs: MGR_SWIPE_DELAY_MS }); } catch (e) {} }
  });
  /* 删楼 / 编辑消息（v1.9.0）：这两个事件以前**根本没监听**，所以删掉几轮之后
   * 设定停在删除前的状态，用户只能手动删条目。现在按现存楼层重放即可自动回退。 */
  hookSave('MESSAGE_DELETED', () => { rebuildFromChat(); inject(); rerender(); });
  hookSave('MESSAGE_EDITED', (mesId) => {
    let arr0 = [];
    try { arr0 = ctx().chat || []; } catch (e) { arr0 = []; }
    const idx0 = (typeof mesId === 'number' && mesId >= 0 && mesId < arr0.length) ? mesId : (arr0.length - 1);
    const nonLast = idx0 >= 0 && idx0 < arr0.length - 1;
    /* v6.5.0：非末楼被编辑 → 清理失效补丁并重扫该楼 <world_edit>（末楼走原流程） */
    if (nonLast) {
      rebuildFromChat();
      try { if (typeof rescanFloorEdit === 'function') rescanFloorEdit(idx0); } catch (e) {}
      try { rebuildFromChat(); } catch (e) {}
      inject(); rerender();
      return;
    }
    rebuildFromChat(); consumeWorldEdit(); inject(); rerender();
    if (mgrIsSub()) { try { const a = ctx().chat || []; const last = a[a.length - 1]; if (last && !last.is_user) mgrAfterMessage(); } catch (e) {} }
  });
  /* 主 API 写入（2026-12-02）：AI 回复落地后读正文末尾的 <world_edit>。
   * ⚠️ 必须挂 MESSAGE_RECEIVED 而不是 MESSAGE_SENT —— 后者是**用户**消息入 chat 时，
   *    那时 AI 还没回，读到的永远是上一条。 */
  hookSave('MESSAGE_RECEIVED', () => {
    const weCh = consumeWorldEdit();   // v6.5.0：consumeWorldEdit 不再自行 inject/rerender，避免钩子里重复注入
    /* v6.0.0：「下一步剧情」只对下一轮生效 —— 这一轮 AI 回复落地后自动清空（含主 / 副模式；删楼不复活） */
    let nextCleared = 0;
    try { nextCleared = clearConsumedNextStory(); } catch (e) {}
    inject();
    if (weCh || nextCleared) { try { rerender(); } catch (e) {} }
    if (mgrIsSub()) { try { mgrAfterMessage(); } catch (e) {} }
    else { try { orgAfterMessage(); } catch (e) {} }
  });

  /* ---------- 5. 跨 document 工具（UI 必须挂宿主页面） ---------- */
  function hostDoc() {
    try {
      const p = window.parent;
      if (p && p !== window && p.document && p.document.body) return p.document;
    } catch (e) { /* 跨域等异常，退回本 document */ }
    return document;
  }
  function hostWin() {
    try {
      const p = window.parent;
      if (p && p !== window) return p;
    } catch (e) {}
    return window;
  }
  function toast(level, msg) {
    try {
      const t = hostWin().toastr;
      if (t && typeof t[level] === 'function') { t[level](msg); return true; }
    } catch (e) {}
    return false;
  }

  /* 纯 UI 主题偏好（只存 localStorage，不写 chatMetadata；默认自动适配酒馆页面明暗） */
  const THEME_KEY = 'wba_ui_theme';
  function detectHostDark() {
    try {
      const w = hostWin(), d = hostDoc();
      const targets = [d && d.body, d && d.documentElement];
      for (const el of targets) {
        if (!el || !w || typeof w.getComputedStyle !== 'function') continue;
        const bg = String(w.getComputedStyle(el).backgroundColor || '');
        const m = bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
        if (!m) continue;
        const a = (m[4] == null) ? 1 : parseFloat(m[4]);
        if (a <= 0.1) continue;
        const lum = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
        return lum < 140;
      }
      if (w && typeof w.matchMedia === 'function' && w.matchMedia('(prefers-color-scheme: dark)').matches) return true;
    } catch (e) {}
    return false;
  }
  let themeMem = '';
  function isDarkTheme() {
    try {
      const attr = hostDoc() && hostDoc().documentElement && hostDoc().documentElement.getAttribute('data-wba-theme');
      if (attr === 'dark') return true;
      if (attr === 'light') return false;
      const v = hostWin().localStorage && hostWin().localStorage.getItem(THEME_KEY);
      if (v === 'dark') return true;
      if (v === 'light') return false;
    } catch (e) {}
    if (themeMem === 'dark') return true;
    if (themeMem === 'light') return false;
    return detectHostDark();
  }
  function toggleTheme() {
    const nextDark = !isDarkTheme();
    themeMem = nextDark ? 'dark' : 'light';
    try {
      const de = hostDoc() && hostDoc().documentElement;
      if (de && de.setAttribute) de.setAttribute('data-wba-theme', themeMem);
    } catch (e) {}
    try {
      const ls = hostWin().localStorage;
      if (ls) ls.setItem(THEME_KEY, themeMem);
    } catch (e) {}
    const root = panelRoot();
    if (root) {
      if (root.classList) root.classList.toggle('sjda-dark', nextDark);
      const btn = root.querySelector && root.querySelector('[data-sjda-theme]');
      if (btn) {
        btn.textContent = nextDark ? '☀' : '☾';
        btn.setAttribute('title', nextDark ? '切换为浅色主题' : '切换为深色主题');
      }
    }
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /* ---------- 5.5 手机端：软键盘不再由我们处理（v1.7.5 彻底改向）----------
   * 这一段记录了两版失败，别再走回去：
   *
   * 第一版：监听宿主 `visualViewport` 算键盘高度，再用 CSS 变量把面板抬起来。
   *   真机完全无效 ——「酒馆自己的聊天输入框上浮了，我们的面板纹丝不动」。
   *   原因：面板是 `position:fixed; inset:0`，属于**另一个定位上下文**；酒馆的
   *   "上浮"是它自己的 JS 在收窄 #sheld，fixed 层收不到。
   *
   * 第二版：干脆把面板钉到屏幕上半部（进编辑页 → 55vh），后来改成"聚焦时才切 55vh"。
   *   仍然错：聚焦瞬间高度从 92vh 骤减到 55vh，叠加键盘弹起动画的双重布局突变，
   *   真机报「点编辑、正要弹输入法时闪退」。
   *
   * 现在（正解）：**别跟键盘较劲，跟酒馆的容器走。**
   *   窄屏把面板 append 进 #sheld，root 用 `position:absolute;inset:0`。
   *   酒馆怎么收窄容器，面板就如影随形 —— 这就是别的应用"整体上移、中间没有缝隙"的观感，
   *   因为它们本来就是同一个布局。**零测量、零高度突变。**
   *
   * 由此，本脚本对软键盘**不有任何 JS 依赖**：没有 visualViewport、没有打字视图类、
   * 没有高度切换。搜索框/文本框/浮层输入框全部自动可见。
   * 唯一保留的是一个"滚进可视区"的兜底（个别 WebView 不自动滚）。
   *
   * 挂载点见 openPanel()；CSS 见 PANEL_CSS 顶部与窄屏媒体查询。 */

  /* 这个元素会不会弹键盘？只看标签与 type，不用类名 ——
   * 搜索框（.sjda-searchinput）也是文本框，聚焦时同样需要滚进可视区。 */
  function isTextFieldEl(el) {
    if (!el) return false;
    const tag = String(el.tagName || '').toLowerCase();
    if (tag === 'textarea') return true;
    if (tag !== 'input') return false;
    const t = String((el.getAttribute && el.getAttribute('type')) || 'text').toLowerCase();
    return t === 'text' || t === 'search' || t === 'number' || t === 'tel' || t === 'url' || t === 'email' || t === '';
  }
  /* 视图类（v1.7.0）：把"当前是哪一屏"写进根节点，交给 CSS 决定哪些外壳收起。
   * 目的很具体：编辑页要让出高度给键盘，如果还顶着「搜索框 + 勾选栏 + 说明段 + 注入原文」，
   * 输入区就只剩 150px —— 那等于把"半屏"搬进了编辑页。 */
  function syncViewClass() {
    const doc = hostDoc();
    const root = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (!root || !root.classList) return;
    const v = viewOf();
    try {
      root.classList.toggle('sjda-view-item', v === 'item');
      root.classList.toggle('sjda-view-read', v === 'read');
      root.classList.toggle('sjda-view-edit', v === 'edit');
      root.classList.toggle('sjda-view-overview', v === 'overview' || v === 'search');
    } catch (e) {}
  }
  /* 把正在编辑的输入框滚进**它自己的**滚动容器的可视区。
   * 只滚面板内部，不碰 visualViewport / innerHeight，也不滚宿主页面。
   * 为什么 v1.7.5 还留着它：面板现在跟着酒馆容器收缩，多数环境里浏览器会自动把
   * 聚焦元素滚进来；但个别 WebView 不会（尤其绝对定位层里的滚动容器），留一手兜底。
   * 浮层（模板 / 导入）里的输入框，滚动容器是 .sjda-sheetbody 而不是 body-wrap。
   * ⚠️ 所有入参都要先验证：el 可能已经被整块重绘换掉（isConnected=false），
   *    那时 getBoundingClientRect 全是 0，硬算会把面板滚到一个莫名其妙的位置。 */
  function scrollFieldIntoView(el) {
    if (!el || !el.isConnected || typeof el.getBoundingClientRect !== 'function') return false;
    const doc = hostDoc();
    const root = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (!root || !root.contains || !root.contains(el)) return false;
    const wrap = (el.closest && el.closest('.sjda-sheetbody')) || (root.querySelector ? root.querySelector('.sjda-body-wrap') : null);
    if (!wrap || typeof wrap.getBoundingClientRect !== 'function') return false;
    const vb = wrap.getBoundingClientRect();     // 滚动容器的可视矩形
    if (!vb.height) return false;                // 还没布局完 → 别乱滚
    const r = el.getBoundingClientRect();
    if (!r.height && !r.width) return false;     // 元素不可见 → 同上
    const M = 14;                                // 留点余量，别贴边
    if (r.bottom + M > vb.bottom) { wrap.scrollTop += (r.bottom + M - vb.bottom); return true; }
    if (r.top - M < vb.top) { wrap.scrollTop -= (vb.top + M - r.top); return true; }
    return false;
  }


  /* ---------- 6. 面板状态（每次打开重新从元数据读） ---------- */
  /* 视图状态（v1.7.0）。以前是 `editCatId` / `editingItemId` 两个变量 + "有没有表单"
   * 共同决定看到什么 —— 于是「进入分类」被迫等于「能编辑」，一进分类就得套打字视图
   * （怕键盘盖住表单），结果**只是看一眼也被压掉半屏**。
   * 现在把"看"和"改"显式分开：
   *   UI.mode   'read' | 'edit'   —— 只在分类页有意义
   *   UI.catId  null = 总览
   *   UI.itemId null = 不在编辑页；'' = 新建；其它 = 正在改这一条
   * 三者都**不落盘**：临时视图态，关面板即回到默认（总览 → 阅读）。
   */
  /* 页签白名单。顺序即 UI 顺序（v3.0.0 删剩四页）：
   *   设定 → 设定方向 → 反馈 → 注入
   * ⚠️ 注入放最后是用户明确要求。 */
  const TAB_IDS = ['player', 'cur', 'story', 'dirs', 'fb', 'inj', 'cfg'];   // v5.0.0：玩家页最前；v5.2.0：配置页；v6.0.0：剧情页

  const UI = {
    tab: 'player',             // 见 TAB_IDS（v5.0.0：默认打开玩家页）
    mode: 'read',
    catId: null,
    itemId: null,
    expanded: {},              // 阅读模式下展开了全文的条目 id
    catOpen: {},               // 总览里展开了「全部标题 / 排序 / 删除」的分类 id
    fbMore: false,             // 反馈页：已处理 / 已忽略是否展开（临时视图态）
    prefill: null,             // 从反馈「新建条目」进来时带的一次性预填 { title, advice }
    playerEdit: false,         // v5.3.2 玩家页：false = 资料页（查看态）｜true = 编辑模式（配合 playerDraft）
    nextDraft: null,           // v6.7.0 剧情页：下一步剧情节拍草稿（行数组；临时视图态，不落盘）
    sumOld: false,             // v6.0.0 P4 剧情页：大总结「看上一版」是否展开（临时视图态）
    sumDone: false,            // v6.0.0 P4 剧情页：已总结事件分组是否展开（临时视图态）
    subDraft: '',
    parentDraft: '',
    formDraft: null,           // v6.5.0：切换二级下拉时暂存未保存表单字段，避免直接写盘丢字段
  };
  /* 当前该渲染哪一屏。**唯一的分派依据**（render 与 typing-view 都读它）。 */
  function viewOf() {
    if (searchQuery.trim()) return 'search';
    /* v1.9.0：没有"分类页"了 —— 分类在总览里展开，所以只剩 总览 / 单条编辑 / 搜索 三种屏。 */
    return (UI.itemId !== null) ? 'item' : 'overview';
  }
  /* 搜索词（v1.6.3）。**刻意只是模块级状态**，不写 chatMetadata：
   * 它是"我现在想找点什么"的临时意图，不是数据；写进聊天会留下看不见的残留。
   * 关面板即清空（与 polishSel 同一条纪律）。 */
  let searchQuery = '';
  /* 分类行的「展开详情」（全部标题 + 排序 / 删分类）。默认收起 —— 总览要一眼看全 7 个分类。
   * 与条目的 UI.expanded 同构：临时视图态，不落盘。 */
  let pickInputEl = null;    // 「选择文件」用的 <input type=file>（挂在宿主 document 上，用完即弃）

  function findCat(base, id) { return (base.cats || []).find((c) => c.id === id) || null; }

  /* ---------- 7. 面板 HTML（v4.0.0：固定 8 类 + 字段模板 + 地理树 + 固定关系）---------- */
  const SEARCH_MAX = 100;

  function searchBarHtml() {
    const q = searchQuery;
    return `
      <div class="sjda-search">
        <input class="sjda-searchinput" data-sjda-search="1" type="search" autocomplete="off" enterkeyhint="search"
               placeholder="搜索设定（标题 / 字段 / 触发词 / 分类）" value="${esc(q)}">
        <button class="sjda-mini" data-sjda-searchclear="1"${q ? '' : ' hidden'}>清除</button>
      </div>`;
  }

  /* 把命中的片段包成 <mark>：先按原文切片、再逐段 esc。 */
  function hlText(text, q) {
    const s = String(text == null ? '' : text);
    const needle = String(q == null ? '' : q);
    if (!needle) return esc(s);
    const lower = s.toLowerCase(), nl = needle.toLowerCase();
    let out = '', i = 0, j;
    while ((j = lower.indexOf(nl, i)) >= 0) {
      out += esc(s.slice(i, j)) + '<mark class="sjda-mark">' + esc(s.slice(j, j + needle.length)) + '</mark>';
      i = j + needle.length;
    }
    return out + esc(s.slice(i));
  }

  function snippet(text, q, radius) {
    const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    const r = radius || 46;
    if (s.length <= r * 2) return { text: s, cutHead: false, cutTail: false };
    const at = q ? s.toLowerCase().indexOf(String(q).toLowerCase()) : -1;
    let start = at < 0 ? 0 : Math.max(0, at - r);
    if (start > 0) {
      const sp = s.lastIndexOf(' ', start);
      if (sp > 0 && start - sp < 12) start = sp + 1;
    }
    const end = Math.min(s.length, start + r * 2);
    return { text: s.slice(start, end), cutHead: start > 0, cutTail: end < s.length };
  }

  /* ---------- 条目文本工具（v2；不再读 it.body）---------- */
  function itemFieldLines(cat, it) {
    const out = [];
    for (const f of fieldsOf(cat, it && it.sub)) {
      if (f.t === 'rel') continue;
      const v = String(((it && it.fields) || {})[f.k] == null ? '' : it.fields[f.k]);
      if (v.trim() !== '') out.push({ k: f.k, v: v });
    }
    return out;
  }
  function fieldsText(it, cat, sub, skipKeys) {
    const out = [];
    for (const f of fieldsOf(cat, sub || (it && it.sub))) {
      if (f.t === 'rel') continue;
      if (skipKeys && skipKeys.indexOf(f.k) >= 0) continue;
      const v = String(((it && it.fields) || {})[f.k] == null ? '' : it.fields[f.k]);
      if (v.trim() !== '') out.push(v.trim());
    }
    return out.join('；');
  }
  function itemSummaryV2(cat, it) {
    const s = fieldsText(it, cat, it && it.sub);
    return s || '（还没填字段）';
  }
  function itemCharCount(cat, it) {
    let n = String((it && it.title) || '').length;
    for (const f of fieldsOf(cat, it && it.sub)) {
      if (f.t === 'rel') continue;
      n += String(((it && it.fields) || {})[f.k] || '').length;
    }
    return n;
  }
  function itemSearchText(cat, it) {
    const parts = [String(it.title || '')];
    for (const f of fieldsOf(cat, it.sub)) {
      if (f.t === 'rel') continue;
      const v = (it.fields || {})[f.k];
      if (v != null && String(v) !== '') parts.push(String(v));
    }
    if (Array.isArray(it.trigger)) parts.push(it.trigger.join(' '));
    return parts.join(' ');
  }
  function catPathLabel(base, cat, it) {
    if (cat === '地理环境') {
      const p = geoAncestors(base, it).map((x) => String(x.title || '').trim());
      return '地理环境 › ' + p.concat([String(it.title || '').trim()]).join(' › ');
    }
    const def = catDef(cat);
    return cat + (def && def.subs ? ' › ' + String(it.sub || def.defaultSub || '') : '');
  }
  function geoDescendants(cat, rootId) {
    const out = [];
    const items = (cat && cat.items) || [];
    const queue = [rootId];
    const seen = {};
    seen[rootId] = 1;
    while (queue.length) {
      const cur = queue.shift();
      for (const x of items) {
        if (x && x.parent === cur && !seen[x.id]) { seen[x.id] = 1; out.push(x); queue.push(x.id); }
      }
    }
    return out;
  }

  function searchResultsHtml(base, rawQ) {
    const q = String(rawQ == null ? '' : rawQ).trim();
    const ql = q.toLowerCase();
    const rows = [];
    let total = 0;
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      const catHit = !!ql && String(c.name || '').toLowerCase().indexOf(ql) >= 0;
      for (const it of (c.items || [])) {
        if (!it || it.rel || it.player) continue;
        const title = String(it.title == null ? '' : it.title);
        const body = fieldsText(it, c.name, it.sub);
        const trig = Array.isArray(it.trigger) ? it.trigger.join(' ') : '';
        const hitTitle = !!ql && title.toLowerCase().indexOf(ql) >= 0;
        const hitBody = !!ql && body.toLowerCase().indexOf(ql) >= 0;
        const hitTrig = !!ql && trig.toLowerCase().indexOf(ql) >= 0;
        if (!catHit && !hitTitle && !hitBody && !hitTrig) continue;
        total++;
        rows.push({ catId: c.id, catName: c.name, path: catPathLabel(base, c.name, it), item: it, hitTitle, hitBody, hitTrig, catHit });
      }
    }
    rows.sort((a, b) => (b.hitTitle ? 1 : 0) - (a.hitTitle ? 1 : 0));
    if (!total) {
      return `
      <div class="sjda-empty">没有匹配「<b>${esc(q)}</b>」的条目。<br>
      试试更短的词。搜索范围是<b>标题 / 字段内容 / 触发词 / 分类名</b>（不做同义或拼音匹配）。</div>`;
    }
    const shown = rows.slice(0, SEARCH_MAX);
    const list = shown.map((r) => {
      const t = String(r.item.title == null ? '' : r.item.title);
      const sn = snippet(fieldsText(r.item, r.catName, r.item.sub), r.hitBody ? q : '', 46);
      const why = r.hitTrig ? '触发词命中' : ((r.catHit && !r.hitTitle && !r.hitBody) ? '分类命中' : '');
      return `
      <div class="sjda-srow" data-sjda-sopen="${esc(r.catId)}|${esc(r.item.id)}" title="点一下：进入该分类并编辑这一条">
        <div class="sjda-srowhead">
          <span class="sjda-scat">${esc(r.path)}</span>
          <span class="sjda-stitle">${t ? hlText(t, q) : '（无标题）'}</span>
          ${r.item.on === false ? '<span class="sjda-offbadge">已停用</span>' : ''}
          ${why ? `<span class="sjda-swhy">${why}</span>` : ''}
        </div>
        ${sn.text ? `<div class="sjda-sbody">${sn.cutHead ? '…' : ''}${hlText(sn.text, r.hitBody ? q : '')}${sn.cutTail ? '…' : ''}</div>` : ''}
      </div>`;
    }).join('');
    return `
    <div class="sjda-searchsum">找到 <b>${total}</b> 条${total > shown.length
      ? '（只显示前 ' + shown.length + ' 条，请把词写具体些）' : ''}
      <button class="sjda-mini" data-sjda-searchclear="1">清除搜索</button></div>
    <div class="sjda-srows">${list}</div>`;
  }

  function hitBadge(it, hits, len) {
    const tr = (it && Array.isArray(it.trigger)) ? it.trigger : [];
    if (!tr.length) return '';
    const kw = '触发词：' + tr.join('、') + '｜';
    const at = (hits && typeof hits[it.id] === 'number') ? hits[it.id] : null;
    if (at == null) {
      return `<span class="sjda-hit sjda-hit-no" title="${esc(kw)}最近 ${SCAN_DEPTH} 条消息里没有出现 → 这一条目前不注入">未命中</span>`;
    }
    const ago = Math.max(0, len - 1 - at);
    const st = (it.sticky != null) ? it.sticky : 1;
    return isEntryActive(it, hits, len)
      ? `<span class="sjda-hit sjda-hit-on" title="${esc(kw)}上次命中在 ${ago} 条消息前（粘性 ${st} 轮）→ 本轮会注入">本轮注入</span>`
      : `<span class="sjda-hit sjda-hit-off" title="${esc(kw)}上次命中在 ${ago} 条消息前，已超出粘性 ${st} 轮 → 本轮不注入">已失效</span>`;
  }

  /* 条目卡（非地理分类）：标题 + 摘要（展开看全部字段）+ 操作。 */
  function itemCardHtml(c, it, arr, hits, len, forceSet, base) {
    const on = isItemOn(it);
    const open = !!UI.expanded[it.id];
    const hasTrig = Array.isArray(it.trigger) && it.trigger.length;
    const forcedNow = !!(forceSet && forceSet[it.id]);
    const live = on && (forcedNow || !hasTrig || isEntryActive(it, hits, len));
    const itChars = itemCharCount(c.name, it);
    const ii = arr.indexOf(it);
    const fl = open ? itemFieldLines(c.name, it).map((x) => `<div class="sjda-fv"><span class="sjda-fk">${esc(x.k)}：</span>${bodyHtml(x.v)}</div>`).join('') : '';
    return `
      <div class="sjda-item${on ? (live ? ' sjda-item-live' : ' sjda-item-idle') : ' sjda-item-off'}${open ? ' sjda-item-open' : ''}" data-sjda-itemcard="${esc(it.id)}" data-sjda-incat="${esc(c.id)}">
        <div class="sjda-itemhead">
          <span class="sjda-itemtitle">${it.title ? bodyHtml(it.title) : '（无标题）'}</span>
          ${it.lock === true ? '<span class="sjda-lockbadge" title="已锁定：AI 不能改或删这一条">🔒</span>' : ''}
          ${it.orgLock === true ? '<span class="sjda-kind" title="禁止整理：副 API 管理员不改/不删这一条，也不动它的关系与触发词">禁整</span>' : ''}
          ${on ? '' : '<span class="sjda-offbadge">已停用</span>'}
          ${(on && hasTrig) ? '<span class="sjda-kind">触发</span>' : ''}
          ${(on && forcedNow) ? '<span class="sjda-kind sjda-forcebadge" title="本轮强制注入：这一轮一定注入（不占 20 条上限）；重新生成 / swipe 仍有效；发下一条消息后自动撤销">强注</span>' : ''}
          ${(on && it.follow === true && canRelCat(c.name)) ? '<span class="sjda-kind" title="跟随关系：与它有关系的人在场时也注入">跟随</span>'
            : (on && c.name === '器物' && implicitFollowOwnerId(base || readBase(), it)) ? '<span class="sjda-kind" title="器物归属自动跟随：归属的人物在场时自动注入（不用勾「跟随关系」）">跟随</span>' : ''}
          ${on ? hitBadge(it, hits, len) : ''}
          <button class="sjda-mini sjda-more" data-sjda-itemexpand="${esc(it.id)}" aria-expanded="${open ? 'true' : 'false'}" title="${open ? '收起：只留标题与摘要' : '看全部字段与操作'}">${open ? '收起' : '⋯'}</button>
        </div>
        ${open && fl ? `<div class="sjda-itemfields">${fl}</div>` : `<div class="sjda-itembody sjda-itemsum">${bodyHtml(itemSummaryV2(c.name, it))}</div>`}
        <div class="sjda-itemmeta"><span class="sjda-len" title="标题 + 字段共 ${itChars} 字（注入时还会加上分类标题与格式）">${itChars} 字</span>${on ? (hasTrig ? ' · 触发：' + esc(it.trigger.join('、')) : ' · 常驻（每轮都注入）') : ' · 停用（不注入）'}</div>
        <div class="sjda-itemacts">
          <button class="sjda-mini${on ? ' sjda-tgl-on' : ''}" data-sjda-itemtoggle="${esc(it.id)}" title="${on ? '这一条会注入给 AI。点一下停用（内容保留，随时开回来）' : '已停用：不注入给 AI。点一下启用'}">${on ? '开' : '关'}</button>
          <button class="sjda-mini" data-sjda-itemup="${esc(it.id)}"${ii === 0 ? ' disabled' : ''} title="上移">↑</button>
          <button class="sjda-mini" data-sjda-itemdown="${esc(it.id)}"${ii === arr.length - 1 ? ' disabled' : ''} title="下移">↓</button>
          <button class="sjda-mini${forcedNow ? ' sjda-tgl-on' : ''}" data-sjda-forceitem="${esc(it.id)}" title="强制注入本轮：这一轮 AI 生成一定带上它，不占 20 条上限；重新生成 / swipe 仍有效；发下一条消息后自动撤销${forcedNow ? '（点一下取消）' : ''}">${forcedNow ? '已强注' : '强制注入'}</button>
          ${(c.name === '角色' && !isPlayerItem(it)) ? `<button class="sjda-mini" data-sjda-itemstate="${esc(it.id)}" title="当前状态：当前动作 / 内心想法">状态</button>` : ''}
          <button class="sjda-mini" data-sjda-edititem="${esc(it.id)}">改</button>
          <button class="sjda-mini sjda-mini-danger" data-sjda-delitem="${esc(it.id)}">删</button>
        </div>
      </div>`;
  }

  /* 地理树：全部节点以缩进树形展示（按需展开 = 字段点开才渲染）。 */
  function geoTreeHtml(base, c, hits, len, forceSet) {
    const items = (c.items || []).filter((x) => x && !x.rel);
    if (!items.length) return `<div class="sjda-empty">这个分类还没有条目。<br>点上面的「<b>＋</b>」建一条。</div>`;
    const byId = {};
    for (const it of items) byId[it.id] = it;
    const children = {}, roots = [];
    for (const it of items) {
      const p = (it.parent && byId[it.parent] && it.parent !== it.id) ? it.parent : null;
      if (p) (children[p] = children[p] || []).push(it); else roots.push(it);
    }
    const seen = {};
    const row = (it, depth) => {
      if (seen[it.id]) return '';
      seen[it.id] = 1;
      const on = isItemOn(it);
      const open = !!UI.expanded[it.id];
      const hasTrig = Array.isArray(it.trigger) && it.trigger.length;
      const forcedNow = !!(forceSet && forceSet[it.id]);
      const live = on && (forcedNow || !hasTrig || isEntryActive(it, hits, len));
      const ind = Math.min(depth, 5) * 14;
      const fl = open ? itemFieldLines('地理环境', it).map((x) => `<div class="sjda-fv"><span class="sjda-fk">${esc(x.k)}：</span>${bodyHtml(x.v)}</div>`).join('') : '';
      return `<div class="sjda-georow${on ? '' : ' sjda-item-off'}" data-sjda-itemcard="${esc(it.id)}" data-sjda-incat="${esc(c.id)}" style="padding-left:${ind}px">
        <div class="sjda-geohead">
          <span class="sjda-geotitle">${esc(it.title || '（无标题）')}</span>
          ${it.lock === true ? '<span class="sjda-lockbadge" title="已锁定：AI 不能改或删这一条">🔒</span>' : ''}
          ${it.orgLock === true ? '<span class="sjda-kind" title="禁止整理：副 API 管理员不改/不删这一条，也不动它的关系与触发词">禁整</span>' : ''}
          ${on ? '' : '<span class="sjda-offbadge">已停用</span>'}
          ${(on && hasTrig) ? '<span class="sjda-kind">触发</span>' : ''}
          ${(on && forcedNow) ? '<span class="sjda-kind sjda-forcebadge" title="本轮强制注入：这一轮一定注入（不占 20 条上限）；重新生成 / swipe 仍有效；发下一条消息后自动撤销">强注</span>' : ''}
          ${on ? hitBadge(it, hits, len) : ''}
          <span class="sjda-grow"></span>
          <button class="sjda-mini${on ? ' sjda-tgl-on' : ''}" data-sjda-itemtoggle="${esc(it.id)}" title="${on ? '这一条会注入给 AI。点一下停用（内容保留，随时开回来）' : '已停用：不注入给 AI。点一下启用'}">${on ? '开' : '关'}</button>
          <button class="sjda-mini" data-sjda-itemexpand="${esc(it.id)}" aria-expanded="${open ? 'true' : 'false'}" title="${open ? '收起' : '看位置 / 介绍'}">${open ? '收起' : '⋯'}</button>
          <button class="sjda-mini" data-sjda-addchild="${esc(it.id)}" title="在「${esc(it.title || '')}」下面新建子条目">＋子</button>
          <button class="sjda-mini${forcedNow ? ' sjda-tgl-on' : ''}" data-sjda-forceitem="${esc(it.id)}" title="强制注入本轮：这一轮 AI 生成一定带上它，不占 20 条上限；重新生成 / swipe 仍有效；发下一条消息后自动撤销${forcedNow ? '（点一下取消）' : ''}">${forcedNow ? '已强注' : '强制注入'}</button>
          <button class="sjda-mini" data-sjda-edititem="${esc(it.id)}">改</button>
          <button class="sjda-mini sjda-mini-danger" data-sjda-delitem="${esc(it.id)}">删</button>
        </div>
        ${fl ? `<div class="sjda-geofields">${fl}</div>` : ''}
      </div>` + (children[it.id] || []).map((ch) => row(ch, depth + 1)).join('');
    };
    let html = '';
    for (const r of roots) html += row(r, 0);
    for (const it of items) if (!seen[it.id]) html += row(it, 0);
    return `<div class="sjda-geotree">${html}</div>`;
  }

  function catItemsHtml(base, c) {
    const def = catDef(c.name);
    const arr = (c.items || []).filter((x) => x && !x.rel && !x.player);   // v5.0.0：玩家不在设定页列出
    if (!arr.length) return `<div class="sjda-empty">这个分类还没有条目。<br>点上面的「<b>＋</b>」建一条。</div>`;
    const hits = readHits();
    const len = chatLen();
    const forceSet = forceSetNow(base);
    if (def && def.tree) return geoTreeHtml(base, c, hits, len, forceSet);
    if (def && def.subs) {
      let html = '';
      for (const sub of def.subs) {
        const list = arr.filter((it) => String(it.sub || def.defaultSub || '') === sub);
        if (!list.length) continue;
        html += `<div class="sjda-subhead">${esc(sub)}<span class="sjda-subn">${list.length}</span></div>`
          + `<div class="sjda-items">${list.map((it) => itemCardHtml(c, it, arr, hits, len, forceSet, base)).join('')}</div>`;
      }
      return html;
    }
    return `<div class="sjda-items">${arr.map((it) => itemCardHtml(c, it, arr, hits, len, forceSet, base)).join('')}</div>`;
  }

  /* 分类总览：固定 8 行（CAT_DEFS 顺序）；不可增删改名。 */
  function catsOverviewHtml(base) {
    const all = base.cats || [];
    const rows = CAT_DEFS.map((def) => {
      const c = all.find((x) => x.name === def.name) || { id: newId('cat|' + def.name), name: def.name, items: [] };
      const arr = (c.items || []).filter((x) => x && !x.rel && !x.player);
      const n = arr.length;
      const open = !!UI.catOpen[c.id];
      const nOff = arr.filter((it) => it.on === false).length;
      let prevTxt = '（空分类）';
      if (n) {
        if (def.subs) prevTxt = def.subs.map((s) => s + ' ' + arr.filter((it) => String(it.sub || def.defaultSub || '') === s).length).join(' · ');
        else prevTxt = arr.slice(0, 3).map((it) => String(it.title || '').trim()).filter(Boolean).join(' · ') + (n > 3 ? ' …' : '');
      }
      return `
      <div class="sjda-card sjda-catrow${open ? ' sjda-catrow-open' : ''}" data-sjda-card="${esc(c.id)}">
        <div class="sjda-cardhead">
          <span class="sjda-cardinfo" data-sjda-opencat="${esc(c.id)}" role="button" tabindex="0" aria-expanded="${open ? 'true' : 'false'}" title="${open ? '收起' : '展开'}「${esc(c.name)}」">
            <span class="sjda-catcaret">${open ? '▾' : '▸'}</span>
            <b class="sjda-cardname">${esc(c.name)}</b>
            ${isCatOff(c.name) ? '<span class="sjda-offbadge" title="该分类已停用：提示词不注入、AI 不能写（已有条目仍注入，作者仍可手动编辑）">已停用</span>' : ''}
            ${open ? '' : `<em class="sjda-catprev">${esc(prevTxt)}</em>`}
          </span>
          <span class="sjda-badge" title="${n} 条${nOff ? '，其中 ' + nOff + ' 条停用' : ''}">${n}</span>
          <button class="sjda-mini sjda-additem" data-sjda-additem="${esc(c.id)}" title="在「${esc(c.name)}」里新建一条">＋</button>
        </div>
        <div class="sjda-cardbody"${open ? '' : ' style="display:none"'}>${open ? catItemsHtml(base, c) : ''}</div>
      </div>`;
    }).join('');
    return `<div class="sjda-cards">${rows}</div>`;
  }

  /* ---------- 表单（v4.0.0：Schema 驱动；字段标签在输入框上方，禁止把字段名当占位）---------- */
  function relFieldHtml(base, cat, sub, f, itOrNull) {
    const itId = itOrNull ? itOrNull.id : '';      // 新建页 = ''：按钮照样有；点击时先落盘拿 id（panelRelAdd）
    const R = relIndex(base);
    const delAttr = (kind, a, b, ab, ba) => esc([kind, a, b, encodeURIComponent(ab || ''), encodeURIComponent(ba || '')].join('|'));
    const delBtn = (kind, a, b, ab, ba) => '<button class="sjda-mini sjda-mini-danger" data-sjda-reldelr="' + delAttr(kind, a, b, ab, ba) + '">删</button>';
    const addBtn = (key, label) => '<button class="sjda-mini sjda-mini-ai" data-sjda-reladdk="' + esc(key + '|' + itId) + '">＋ ' + label + '</button>';
    /* v4.0.4：每一行关系都要能「改」——称谓类改称谓，无称谓类换对象（选条目框预选当前）。 */
    const editBtn = (key, selfId, otherId) => '<button class="sjda-mini" data-sjda-reledge="' + esc([key, selfId, otherId].join('|')) + '">改</button>';
    const rowOf = (txt, acts) => '<div class="sjda-relrow"><span>' + txt + '</span><span class="sjda-grow"></span>' + acts + '</div>';
    const L = (label) => '<div class="sjda-formhint">' + label + '</div>';
    if (f.rel === 'affil') {
      const list = R.affilBy[itId] || [];
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)) + '（' + esc(x.label || '') + '）',
          '<button class="sjda-mini" data-sjda-reledge="' + esc('affil|' + itId + '|' + x.id) + '">改</button>' + delBtn('affil', itId, x.id))).join('')
        : L('还没有所属势力。')) + '<div class="sjda-itemrelacts">' + addBtn('affil', '添加势力') + '</div>';
    }
    if (f.rel === 'place') {
      const list = R.placeBy[itId] || [];
      const merged = (R.placeMerged && R.placeMerged[itId]) || [];
      /* v4.0.14：旧数据里同链冗余的位置（北京 + 海淀区）读时已折叠，这里明说并到了哪（保存任一位置/地理后落盘归一）。 */
      const mgHtml = merged.length
        ? '<div class="sjda-formhint">已按地理层级合并：' + merged.map((m) => esc(m.from) + ' → ' + esc(m.to) + (m.toLabel ? '（' + esc(m.toLabel) + '）' : '')).join('；') + '</div>'
        : '';
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)) + (x.label ? '（' + esc(x.label) + '）' : ''),
          editBtn('place', itId, x.id) + delBtn('place', itId, x.id))).join('') : L('还没设位置（所在地 / 校区）。'))
        + mgHtml + '<div class="sjda-itemrelacts">' + addBtn('place', '添加位置') + '</div>';
    }
    if (f.rel === 'own') {
      const list = R.ownBy[itId] || [];
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)), editBtn('own', itId, x.id) + delBtn('own', x.id, itId))).join('') : L('还没有器物。'))
        + '<div class="sjda-itemrelacts">' + addBtn('own', '添加器物') + '</div>';
    }
    if (f.rel === 'addr') {
      const x = R.addrBy[itId];
      return (x ? rowOf(esc(playerTagged(base, x.id, x.name)), editBtn('addr', itId, x.id) + delBtn('addr', itId, x.id)) : L('还没设常住地址。'))
        + (x ? '' : '<div class="sjda-itemrelacts">' + addBtn('addr', '选择常住地址') + '</div>');
    }
    if (f.rel === 'owner') {
      const x = R.ownerOf[itId];
      return (x ? rowOf(esc(playerTagged(base, x.id, x.name)), editBtn('owner', itId, x.id) + delBtn('own', itId, x.id)) : L('还没有主人。'))
        + (x ? '' : '<div class="sjda-itemrelacts">' + addBtn('owner', '选择角色') + '</div>');
    }
    if (f.rel === 'master') {
      const x = R.masterOf[itId];
      return (x ? rowOf(esc(playerTagged(base, x.id, x.name)), editBtn('master', itId, x.id) + delBtn('master', itId, x.id)) : L('还没有主人。'))
        + (x ? '' : '<div class="sjda-itemrelacts">' + addBtn('master', '选择主人') + '</div>');
    }
    if (f.rel === 'pet') {
      const list = R.petsOf[itId] || [];
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)), editBtn('pet', itId, x.id) + delBtn('master', x.id, itId))).join('') : L('没有宠物就空着。'))
        + '<div class="sjda-itemrelacts">' + addBtn('pet', '添加宠物') + '</div>';
    }
    if (f.rel === 'member') {
      const list = R.membersOf[itId] || [];
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)) + '（' + esc(x.label || '') + '）', editBtn('affil', x.id, itId) + delBtn('affil', x.id, itId))).join('') : L('还没有主要成员。'))
        + '<div class="sjda-itemrelacts">' + addBtn('member', '添加成员') + '</div>';
    }
    if (f.rel === 'aboutRole' || f.rel === 'aboutOrg' || f.rel === 'aboutGeo') {
      const want = FIELD_REL[f.rel].cat;
      const list = (R.aboutOf[itId] || []).filter((x) => x.cat === want);
      return (list.length ? list.map((x) => rowOf(esc(playerTagged(base, x.id, x.name)), editBtn(f.rel, itId, x.id) + delBtn('about', itId, x.id))).join('') : L('空着也行。'))
        + '<div class="sjda-itemrelacts">' + addBtn(f.rel, '添加') + '</div>';
    }
    return '';
  }

  function itemRelEdges(base, selfId, kind) {
    const rc = relCatOf(base);
    return ((rc && rc.items) || []).filter((e) => e && e.rel && e.rel.kind === kind && isItemOn(e)
      && (e.rel.a === selfId || e.rel.b === selfId));
  }

  function itemFormHtml(base) {
    const c = findCat(base, UI.catId);
    if (!c) { UI.catId = null; UI.itemId = null; return catsOverviewHtml(base); }
    const def = catDef(c.name);
    if (!def) { UI.catId = null; UI.itemId = null; return catsOverviewHtml(base); }
    const arr = c.items || [];
    const editing = UI.itemId ? arr.find((i) => i.id === UI.itemId) : null;
    if (UI.itemId && !editing) { UI.itemId = null; return catsOverviewHtml(base); }
    const pre = (!editing && UI.prefill) ? UI.prefill : null;
    const preBanner = pre
      ? ('<div class="sjda-fbprefill"><b>来自反馈</b><div>' + esc(pre.advice || '（没有给出建议）') + '</div></div>')
      : '';
    const fdDraft = (UI.formDraft && UI.formDraft.catId === UI.catId && String(UI.formDraft.itemId || '') === String(UI.itemId || '')) ? UI.formDraft : null;
    let sub = '';
    if (def.subs) {
      sub = (UI.subDraft && def.subs.indexOf(UI.subDraft) >= 0) ? UI.subDraft
        : (editing ? String(editing.sub || def.defaultSub || def.subs[0]) : (def.defaultSub || def.subs[0]));
    }
    const fields = fieldsOf(c.name, sub);
    const fval = (k) => {
      if (fdDraft && fdDraft.fields && Object.prototype.hasOwnProperty.call(fdDraft.fields, k)) return String(fdDraft.fields[k]);
      return (editing && editing.fields && editing.fields[k] != null) ? String(editing.fields[k]) : '';
    };
    const subSel = def.subs ? `
        <div class="sjda-field" data-sjda-field="二级">
          <label class="sjda-flabel">${c.name === '角色' ? '类别' : '类型'}<span class="sjda-freq">*</span></label>
          <select class="sjda-input sjda-finput" data-sjda-f-sub>
            ${def.subs.map((s) => `<option value="${esc(s)}"${s === sub ? ' selected' : ''}>${esc(s)}</option>`).join('')}
          </select>
        </div>` : '';
    let parentSel = '';
    if (def.tree) {
      const banned = {};
      if (editing) { banned[editing.id] = 1; for (const ch of geoDescendants(c, editing.id)) banned[ch.id] = 1; }
      const byId = {};
      for (const it of arr) if (it && !it.rel) byId[it.id] = it;
      const kids = {}, roots = [];
      for (const it of arr) {
        if (!it || it.rel) continue;
        const p = (it.parent && byId[it.parent]) ? it.parent : null;
        if (p) (kids[p] = kids[p] || []).push(it); else roots.push(it);
      }
      const curParent = (fdDraft && fdDraft.parent != null) ? String(fdDraft.parent) : (editing ? String(editing.parent || '') : String(UI.parentDraft || ''));
      const opts = ['<option value="">（顶级）</option>'];
      const seen = {};
      const walk = (it, depth) => {
        if (banned[it.id] || seen[it.id]) return;
        seen[it.id] = 1;
        opts.push(`<option value="${esc(it.id)}"${it.id === curParent ? ' selected' : ''}>${'　'.repeat(Math.min(depth + 1, 6))}${esc(it.title || '（无标题）')}</option>`);
        for (const ch of (kids[it.id] || [])) walk(ch, depth + 1);
      };
      for (const r of roots) walk(r, 0);
      for (const it of arr) if (it && !it.rel && !seen[it.id]) walk(it, 0);
      parentSel = `
        <div class="sjda-field" data-sjda-field="上级">
          <label class="sjda-flabel">上级<span class="sjda-formnote">「位置」写相对上级的位置；不选 = 顶级</span></label>
          <select class="sjda-input sjda-finput" data-sjda-f-parent>${opts.join('')}</select>
        </div>`;
    }
    /* v4.0.12：编辑页分区——直接填写的字段在上，关系类（选条目）字段统一放到下方，方便先填完本条目再连关系。 */
    const fieldOne = (f) => {
      const req = f.req ? '<span class="sjda-freq">*</span>' : '';
      if (f.t === 'rel') {
        return `<div class="sjda-field" data-sjda-field="${esc(f.k)}"><label class="sjda-flabel">${esc(f.k)}</label>${relFieldHtml(base, c.name, sub, f, editing)}</div>`;
      }
      const val = fval(f.k);
      const input = f.t === 'text'
        ? `<textarea class="sjda-textarea sjda-finput" data-sjda-f="${esc(f.k)}" placeholder="">${esc(val)}</textarea>`
        : `<input class="sjda-input sjda-finput" data-sjda-f="${esc(f.k)}" placeholder="" value="${esc(val)}">`;
      return `
        <div class="sjda-field" data-sjda-field="${esc(f.k)}">
          <label class="sjda-flabel">${esc(f.k)}${req}</label>
          ${input}
        </div>`;
    };
    const plainFieldsHtml = fields.filter((f) => f.t !== 'rel').map(fieldOne).join('');
    const relFieldsHtml = fields.filter((f) => f.t === 'rel').map(fieldOne).join('');
    /* R1 角色关系 / R2 常住地址 / R5 势力关系：不是模板字段，以「关系」区追加在字段后 */
    let extraRel = '';
    if (c.name === '角色' && sub === '人物') {
      extraRel += `
        <div class="sjda-field" data-sjda-field="常住地址">
          <label class="sjda-flabel">常住地址<span class="sjda-formnote">角色的常住地点（可不设）</span></label>
          ${relFieldHtml(base, c.name, sub, { k: '常住地址', rel: 'addr' }, editing)}
        </div>`;
    }
    if ((c.name === '角色' && sub === '人物') || c.name === '势力组织') {
      const kind = c.name === '角色' ? 'role' : 'orgrel';
      const asked = c.name === '角色' ? '关系' : '势力关系';
      const edges = editing ? itemRelEdges(base, editing.id, kind) : [];
      const rows = edges.map((e) => {
        const isA = e.rel.a === editing.id;
        const otherId = isA ? e.rel.b : e.rel.a;
        const other = playerTagged(base, otherId, titleOf(base, otherId) || '（已删除）');
        /* v4.0.2：只显示本方向的称谓（关系不是同词，不拿另一方向的词冒充）；空了就明说「未写称谓」。 */
        const myRole = isA ? (e.rel.ba || '') : (e.rel.ab || '');
        const role = myRole || '未写称谓';
        const edgeAttr = esc([kind, e.rel.a, e.rel.b, encodeURIComponent(e.rel.ab || ''), encodeURIComponent(e.rel.ba || ''), editing.id].join('|'));
        return '<div class="sjda-relrow"><span>' + esc(other) + '（' + esc(role) + '）</span><span class="sjda-grow"></span>'
          + '<button class="sjda-mini" data-sjda-reledge="' + edgeAttr + '">改</button>'
          + '<button class="sjda-mini sjda-mini-danger" data-sjda-reldelr="' + edgeAttr + '">删</button></div>';
      }).join('');
      extraRel += `
        <div class="sjda-field" data-sjda-field="${asked}">
          <label class="sjda-flabel">${asked}<span class="sjda-formnote">对方是此人的什么（可不设）</span></label>
          ${rows || '<div class="sjda-formhint">还没有' + asked + '。</div>'}
          <div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-reladdk="${esc(kind + '|' + (editing ? editing.id : ''))}">＋ 添加${asked}</button></div>
        </div>`;
    }
    const canFollow = canRelCat(c.name);
    const relFollowNote = (canFollow && c.name !== '地理环境')
      ? '<div class="sjda-formhint sjda-relfollowhint">想让它跟着关系里的对方出现（成员在场 → 势力也来；相关人物在场 → 旧事也来）？展开下面「高级」勾<b>跟随关系</b>并填<b>触发词</b>。（<b>器物</b>有归属人物关系时会<b>自动跟随</b>，不用勾。）</div>'
      : '';
    const advOpen = editing && (editing.sticky != null || (Array.isArray(editing.trigger) && editing.trigger.length) || (canFollow && editing.follow === true) || editing.orgLock === true);
    const followVal = fdDraft ? !!fdDraft.follow : !!(editing && editing.follow === true);
    const lockVal = fdDraft ? !!fdDraft.lock : !!(editing && editing.lock === true);
    const orgLockVal = fdDraft ? !!fdDraft.orgLock : !!(editing && editing.orgLock === true);
    const titleVal = fdDraft ? String(fdDraft.title || '') : (editing ? String(editing.title || '') : (pre ? String(pre.title || '') : ''));
    const trigVal = fdDraft ? String(fdDraft.trigger || '') : (editing && Array.isArray(editing.trigger) ? editing.trigger.join('，') : '');
    const stickyVal = fdDraft ? String(fdDraft.sticky || '') : (editing && editing.sticky != null ? String(editing.sticky) : '');
    const followRow = canFollow
      ? `<label class="sjda-secrow" style="margin-top:8px"><input type="checkbox" data-sjda-f-follow${followVal ? ' checked' : ''}> 跟随关系
            <span>勾上后：<b>与它有关系的条目在场时（主人 / 所属势力 / 关联人物 / 关联地点…），这条没被点名也会一起注入</b>（只拉一跳、每轮最多 7 条，与器物自动跟随共用）。<b>必须先填触发词</b>，否则本来就常驻，勾了没用。器物与普通人物有「归属」关系时会自动跟随，不用勾（归属玩家不自动跟随）。</span></label>`
      : '';
    const advHintGeo = c.name === '地理环境' ? '地理子条目新建时默认用标题作触发词。' : '';
    return `
      <div class="sjda-detailhead sjda-detailhead-edit">
        <button class="sjda-mini" data-sjda-canceledit="1">‹ 返回</button>
        <span class="sjda-detailname">${editing ? esc(editing.title || '（无标题）') : '新建条目'}</span>
        <span class="sjda-grow"></span>
        <button class="sjda-btn sjda-btn-primary" data-sjda-saveitem="1">${editing ? '保存' : '添加'}</button>
      </div>
      <div class="sjda-form sjda-formpage">
        ${preBanner}
        ${subSel}
        <div class="sjda-field" data-sjda-field="标题">
          <label class="sjda-flabel">标题<span class="sjda-freq">*</span><span class="sjda-formnote">条目名，会原样注入给 AI</span></label>
          <input class="sjda-input sjda-finput" data-sjda-f-title placeholder="" value="${esc(titleVal)}">
        </div>
        ${parentSel}
        ${plainFieldsHtml}
        ${relFieldsHtml}
        ${extraRel}
        ${relFollowNote}
        <details class="sjda-adv"${advOpen ? ' open' : ''}>
          <summary>高级：触发词 / 粘性${canFollow ? ' / 跟随关系' : ''} / 锁定 / 禁止整理</summary>
          <div class="sjda-frow">
            <input class="sjda-input sjda-f-trigger" data-sjda-f-trigger placeholder="触发词（留空 = 常驻）" value="${esc(trigVal)}">
            <input class="sjda-input sjda-f-sticky" data-sjda-f-sticky type="number" min="0" max="9" inputmode="numeric" placeholder="粘性轮数" value="${esc(stickyVal)}">
          </div>
          <div class="sjda-formhint"><b>留空 = 常驻</b>（每轮都注入）。填了<b>触发词</b>（逗号分隔）→ 这条只在最近几条消息里出现该词、或还在<b>粘性轮数</b>内时才注入。${advHintGeo}</div>
          ${followRow}
          <label class="sjda-secrow" style="margin-top:8px"><input type="checkbox" data-sjda-f-lock${lockVal ? ' checked' : ''}> 锁定
            <span><b>AI 不能改、不能删这一条。</b>你自己仍可随时改。</span></label>
          <label class="sjda-secrow" style="margin-top:6px"><input type="checkbox" data-sjda-f-orglock${orgLockVal ? ' checked' : ''}> 禁止整理
            <span><b>副 API 接管时管理员不改 / 不删这一条，也不动它的关系与触发词</b>（主 API 写入模式只约束旧版整理；和「锁定」相互独立）。</span></label>
        </details>
        ${editing ? `<button class="sjda-btn sjda-formdel" data-sjda-delitem="${esc(editing.id)}">删除这一条</button>` : ''}
      </div>`;
  }

  /* 体量分布（v2：共用 renderCtx；单条按 itemRenderLines 计）。 */
  function sizeReport(base, full) {
    const fullBase = full || base;
    const ctx = renderCtx(fullBase);
    const hang = relHangLines(base, fullBase, ctx.rel);
    const cats = [];
    let sumCats = 0;
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      const chars = renderText({ v: 2, cats: [c] }, ctx).length;
      if (!chars) continue;
      cats.push({ name: String(c.name || ''), chars });
      sumCats += chars;
    }
    cats.sort((a, b) => b.chars - a.chars);
    const items = [];
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      const def = catDef(c.name);
      for (const it of (c.items || [])) {
        if ((isPlayerItem(it) && !(isGodMode() && playerInjectOn())) || !isItemOn(it)) continue;
        const sub = def && def.subs ? String(it.sub || def.defaultSub || '') : '';
        const chars = itemRenderLines(it, c.name, sub, fullBase, ctx.rel, hang, 0).join('\n').length;
        if (!chars) continue;
        const label = c.name === '地理环境'
          ? (geoAncestors(fullBase, it).map((x) => String(x.title || '').trim()).concat([String(it.title || '')]).join(' > '))
          : String(it.title || '（无标题）');
        items.push({ title: label, chars });
      }
    }
    items.sort((a, b) => b.chars - a.chars);
    const withHowto = !mgrIsSub();
    const ptext = macroResolve(playerBlockText(fullBase, withHowto, undefined, ctx.rel));    // 玩家名含 <user> 时按解析后长度计
    return { cats, items, player: ptext.length, total: macroResolve(coreText(base, fullBase, withHowto)).length, sumCats };
  }

  /* 旧结构只读壳（legacy）：不渲染表单 / 树 / 不调 activeBase。 */
  function legacyNoticeHtml() {
    return `<div class="sjda-legacy">
      <div class="sjda-legacytitle">这是旧结构（版本 1）的聊天设定</div>
      <div class="sjda-legacytext">旧结构<b>只读</b>：不会注入给 AI、不接受 AI 写入，也不能在这里编辑。<br>
      请点下面「导出旧数据」，用离线<b>桌面编辑器</b>迁移成新格式（版本 2），再用「导入」替换成新设定。</div>
      <div class="sjda-legacyacts"><button class="sjda-btn" data-sjda-export="1">导出旧数据（版本 1）</button></div>
    </div>`;
  }

  function bodyInnerHtml() {
    if (isLegacyChat()) {
      if (UI.tab === 'cur' || UI.tab === 'dirs' || UI.tab === 'inj' || UI.tab === 'player' || UI.tab === 'cfg' || UI.tab === 'story') return legacyNoticeHtml();
    }
    if (UI.tab === 'cfg') return cfgPageHtml();
    const base = readBase();
    if (UI.tab === 'player') return playerPageHtml(base);
    if (UI.tab === 'story') return storyPageHtml();
    if (UI.tab === 'fb') return fbPageHtml();
    if (UI.tab === 'inj') return injPageHtml();
    if (UI.tab === 'dirs') return dirsPageHtml();
    const v = viewOf();
    if (v === 'search') return searchResultsHtml(base, searchQuery);
    if (v === 'item') return itemFormHtml(base);
    return personaNoticeHtml() + curToolbarHtml() + curHeadHtml(base) + catsOverviewHtml(base);
  }

  /* =====================================================================
   * 玩家页（v5.0.0）：面板第一页签 —— 身份 / 关系（复用 relFieldHtml）/ 金钱 / 物品
   * 方案见 _docs/优化方案-玩家页.md §7
   * ===================================================================== */
  function ensurePlayerForPanel() {
    if (isLegacyChat()) return;
    try {
      const base = readBase();
      const r = ensurePlayer(base);
      if (r.ok && r.created) { writeBase(base); inject(); }
    } catch (e) { warn('创建玩家失败', e); }
  }
  function playerMutate(fn, okMsg) {
    const base = readBase();
    const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return false; }
    const ext = normPlayerExt(pl.playerExt);
    const r = fn(base, pl, ext);
    if (!r || !r.ok) { toast('warning', (r && r.why) || '没保存成功'); return false; }
    pl.playerExt = ext;
    writeBase(base); inject(); rerender();
    if (okMsg) toast('success', okMsg);
    return true;
  }
  /* v5.3.2 玩家资料：编辑模式「保存资料」——只写回你改过的字段（未改字段保留 base 最新值，AI 期间更新不会被覆盖）；
   * 没改动就直接退出编辑、不写盘（不推基线）。当前动作已并入表单字段（PLAYER_EDIT_FIELDS）。 */
  function playerSaveIdentity() {
    const root = panelRoot(); if (!root || !playerDraft) return false;
    const base = readBase(); const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return false; }
    const val = (k) => { const el = root.querySelector('[data-sjda-pf="' + k + '"]'); return el ? String(el.value || '').trim() : ''; };
    const name = val('名称');
    if (!name) { toast('warning', '玩家名称不能为空。'); return false; }
    const c = playerCatOf(base);
    const dup = c && (c.items || []).find((x) => x && !x.rel && !isPlayerItem(x) && String(x.title || '').trim() === name);
    if (dup) { toast('warning', '已有同名角色「' + name + '」—— 玩家名不能与角色重名（关系按名字认人）。'); return false; }
    const snap = playerDraft.base;
    const F = Object.assign({}, pl.fields || {});   // 以 base 最新值为底（保留 AI 更新的值）
    let changed = false;
    if (name !== String(snap.title || '').trim()) { pl.title = name; changed = true; }
    for (const k of playerEditFields()) {
      const nv = val(k);
      const ov = String(snap.f[k] == null ? '' : snap.f[k]).trim();
      if (nv === ov) continue;                       // 没改过 → 保留 base 最新值
      if (nv) F[k] = nv; else delete F[k];
      changed = true;
    }
    if (isGodMode()) {
      const trigRaw = val('触发词');
      if (trigRaw !== String(snap.trigger || '')) {
        const trig = normTriggerList(trigRaw);
        if (trig.length) pl.trigger = trig; else delete pl.trigger;
        changed = true;
      }
      const stickyRaw = val('粘性');
      if (stickyRaw !== String(snap.sticky || '')) {
        const n = Math.floor(Number(stickyRaw));
        if (stickyRaw !== '' && Number.isFinite(n) && n >= 0) pl.sticky = Math.min(n, 9); else delete pl.sticky;
        changed = true;
      }
    }
    if (!changed) { playerEditExit(); rerender({ top: true }); return true; }
    pl.fields = F;
    writeBase(base); inject();
    playerEditExit(); rerender({ top: true });
    toast('success', '玩家资料已保存。');
    return true;
  }
  function parseUnitsText(s) {
    const out = [];
    for (const raw of String(s || '').split(/[,，、]/)) {
      const seg = raw.trim(); if (!seg) continue;
      const m = seg.split(/[:：]/);
      const nm = String(m[0] || '').trim(); if (!nm) return null;
      if (out.length === 0) out.push({ name: nm, step: 1 });
      else {
        const st = Math.floor(Number(m[1]));
        if (!Number.isFinite(st) || st < 2) return null;
        out.push({ name: nm, step: st });
      }
    }
    return out.length ? out : null;
  }
  function playerSheetVal(sh, attr) { const el = sh.querySelector('[' + attr + ']'); return el ? String(el.value || '').trim() : ''; }
  /* v5.0.0 修：无币种时点「＋ 账户 / ＋ 负债」→ 先弹添加币种（`after` 记住下一步），保存后自动接着弹对应浮层 */
  let playerCurAfter = '';
  function openPlayerCurSheet(id, after) {
    const base = readBase(); const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const cur = id ? ext.money.currencies.find((c) => c.id === id) : null;
    if (id && !cur) { toast('warning', '找不到这个币种。'); return; }
    playerCurAfter = after || '';
    const isNew = !cur;
    const isBase = !!cur && ext.money.base === cur.id;
    const unitsTxt = cur ? cur.units.map((u, i) => (i === 0 ? u.name : (u.name + ':' + u.step))).join(',') : '元,角:10,分:10';
    const chainNote = (playerCurAfter === 'acct') ? '<div class="sjda-formhint"><b>保存这个币种后会接着弹出「添加账户」。</b></div>'
      : (playerCurAfter === 'debt') ? '<div class="sjda-formhint"><b>保存这个币种后会接着弹出「添加负债」。</b></div>' : '';
    const presetRow = isNew
      ? '<div class="sjda-itemrelacts" style="margin:8px 0 0"><span class="sjda-formnote">快捷预设：</span>'
        + '<button type="button" class="sjda-mini" data-sjda-pcpreset="cny">人民币（元/角/分）</button>'
        + '<button type="button" class="sjda-mini" data-sjda-pcpreset="usd">美元（美元/美分）</button>'
        + '<button type="button" class="sjda-mini" data-sjda-pcpreset="hp">金加隆（金加隆/银西可/铜纳特）</button></div>'
      : '';
    openSheet({
      title: isNew ? '添加币种' : '修改币种',
      body: '<div class="sjda-sheetnote" style="margin-top:0">单位链：第 1 个是主单位，后面写「名称:进位」（多少个该单位 = 1 个上一级）。例：<b>元,角:10,分:10</b> 或 <b>金加隆,银西可:17,铜纳特:29</b>。十进制（各级进位是 10 的幂）按小数显示，其余按逐级单位名显示。</div>'
        + chainNote + presetRow
        + '<div class="sjda-field"><label class="sjda-flabel">名称<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pc-name value="' + esc(cur ? cur.name : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">符号<span class="sjda-formnote">可空，如 ￥ / $</span></label><input class="sjda-input sjda-finput" data-sjda-pc-sym value="' + esc(cur ? cur.symbol : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">单位链<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pc-units value="' + esc(unitsTxt) + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">汇率<span class="sjda-formnote">1 该币种主单位 = ? 基准币种主单位（基准币种固定 1）</span></label><input class="sjda-input sjda-finput" data-sjda-pc-rate value="' + esc(isBase ? '1' : String(cur ? cur.rate : 1)) + '"></div>'
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-pcurok="' + esc(id || '') + '">' + (isNew ? '添加' : '保存') + '</button>',
    });
  }
  function playerCurPreset(kind) {
    const sh = sheetEl(); if (!sh) return;
    const P = {
      cny: { name: '人民币', sym: '¥', units: '元,角:10,分:10' },
      usd: { name: '美元', sym: '$', units: '美元,美分:100' },
      hp: { name: '金加隆', sym: '', units: '金加隆,银西可:17,铜纳特:29' },
    }[kind];
    if (!P) return;
    const set = (attr, val) => { const el = sh.querySelector('[' + attr + ']'); if (el) el.value = val; };
    set('data-sjda-pc-name', P.name); set('data-sjda-pc-sym', P.sym); set('data-sjda-pc-units', P.units);
  }
  function playerCurOk(id) {
    const sh = sheetEl(); if (!sh) return;
    const name = playerSheetVal(sh, 'data-sjda-pc-name');
    if (!name) { relLabelErr('币种名称必填。'); return; }
    const units = parseUnitsText(playerSheetVal(sh, 'data-sjda-pc-units'));
    if (!units) { relLabelErr('单位链写不对：如 元,角:10,分:10（第 1 个是主单位，后面每个写「名称:进位」，进位是 ≥2 的整数）。'); return; }
    const base = readBase(); const pl = playerOf(base); if (!pl) { relLabelErr('还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const cur0 = id ? ext.money.currencies.find((c) => c.id === id) : null;
    if (id && !cur0) { relLabelErr('找不到这个币种。'); return; }
    if (ext.money.currencies.some((c) => c.id !== id && c.name === name)) { relLabelErr('已有同名币种「' + name + '」。'); return; }
    const isBase = !!cur0 && ext.money.base === cur0.id;
    const rateN = Number(playerSheetVal(sh, 'data-sjda-pc-rate'));
    const rate = (isBase || (!cur0 && !ext.money.currencies.length)) ? 1 : rateN;
    if (!(rate > 0)) { relLabelErr('汇率要写正数（1 该币种 = ? 基准币种）。'); return; }
    if (cur0) { cur0.name = name; cur0.symbol = playerSheetVal(sh, 'data-sjda-pc-sym'); cur0.units = units; cur0.rate = rate; }
    else {
      const nc = { id: nextListId(ext.money.currencies, 'c'), name, symbol: playerSheetVal(sh, 'data-sjda-pc-sym'), units, rate: ext.money.currencies.length ? rate : 1 };
      ext.money.currencies.push(nc);
      if (!ext.money.base) ext.money.base = nc.id;
    }
    pl.playerExt = ext;
    const after = playerCurAfter; playerCurAfter = '';
    closeSheet(); writeBase(base); inject(); rerender();
    toast('success', cur0 ? '已保存币种。' : '已添加币种。');
    if (after === 'acct') openPlayerAcctSheet('');
    else if (after === 'debt') openPlayerDebtSheet('');
  }
  function playerCurDel(id) {
    const base0 = readBase(); const pl0 = playerOf(base0);
    if (!pl0) { toast('warning', '还没有玩家。'); return; }
    const ext0 = normPlayerExt(pl0.playerExt);
    if (ext0.money.currencies.length <= 1) { toast('warning', '至少保留 1 个币种。'); return; }
    if (!ext0.money.currencies.some((c) => c.id === id)) { toast('warning', '找不到这个币种。'); return; }
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('删除这个币种？（用它记的账户 / 负债会一起删除）')) return;
    playerMutate((base, pl, ext) => {
      const cur = ext.money.currencies.find((c) => c.id === id);
      if (!cur) return { ok: false, why: '找不到这个币种。' };
      if (ext.money.currencies.length <= 1) return { ok: false, why: '至少保留 1 个币种。' };
      ext.money.currencies = ext.money.currencies.filter((c) => c.id !== id);
      ext.money.accounts = ext.money.accounts.filter((a) => a.cur !== id);
      ext.money.debts = ext.money.debts.filter((d) => d.cur !== id);
      if (ext.money.base === id) {
        const nb = ext.money.currencies[0];
        const oldRate = Number(nb.rate) > 0 ? Number(nb.rate) : 1;
        if (oldRate !== 1) {
          for (const c of ext.money.currencies) {
            if (c.id === nb.id) continue;
            const r = Number(c.rate) > 0 ? Number(c.rate) : 1;
            c.rate = Math.round((r / oldRate) * 1e6) / 1e6;
          }
        }
        ext.money.base = nb.id; nb.rate = 1;
      }
      return { ok: true };
    }, '已删除币种。');
  }
  function playerCurSetBase(id) {
    const base0 = readBase(); const pl0 = playerOf(base0);
    if (!pl0) { toast('warning', '还没有玩家。'); return; }
    const ext0 = normPlayerExt(pl0.playerExt);
    if (ext0.money.currencies.length <= 1) { toast('warning', '至少保留 1 个币种。'); return; }
    const cur0 = ext0.money.currencies.find((c) => c.id === id);
    if (!cur0) { toast('warning', '找不到这个币种。'); return; }
    if (ext0.money.base === id) { toast('info', '这已经是基准币种。'); return; }
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('把「' + cur0.name + '」设为基准币种？其余币种的汇率会按比例重算。')) return;
    playerMutate((base, pl, ext) => {
      const cur = ext.money.currencies.find((c) => c.id === id);
      if (!cur) return { ok: false, why: '找不到这个币种。' };
      if (ext.money.currencies.length <= 1) return { ok: false, why: '至少保留 1 个币种。' };
      const oldRate = Number(cur.rate) > 0 ? Number(cur.rate) : 1;
      for (const c of ext.money.currencies) {
        if (c.id === id) continue;
        const r = Number(c.rate) > 0 ? Number(c.rate) : 1;
        c.rate = Math.round((r / oldRate) * 1e6) / 1e6;
      }
      ext.money.base = id; cur.rate = 1;
      return { ok: true };
    }, '已设为基准币种。');
  }
  function openPlayerAcctSheet(id) {
    const base = readBase(); const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    if (!ext.money.currencies.length) { openPlayerCurSheet('', 'acct'); return; }   // 先建币种，保存后自动接着建账户
    const acct = id ? ext.money.accounts.find((a) => a.id === id) : null;
    if (id && !acct) { toast('warning', '找不到这个账户。'); return; }
    const cur = acct ? curOf(ext, acct.cur) : null;
    const curOpts = ext.money.currencies.map((c) => '<option value="' + esc(c.id) + '"' + ((acct ? acct.cur : ext.money.base) === c.id ? ' selected' : '') + '>' + esc(c.name + '（' + c.units.map((u) => u.name).join('/') + '）') + '</option>').join('');
    openSheet({
      title: acct ? '修改账户' : '添加账户',
      body: '<div class="sjda-sheetnote" style="margin-top:0">账户是资产（余额不能为负）；欠钱请记在「负债」里。金额可写纯数字（按主单位）或带单位（如 2金加隆 3银西可）。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">名称<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pa-name value="' + esc(acct ? acct.name : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">币种<span class="sjda-freq">*</span></label><select class="sjda-input sjda-finput" data-sjda-pa-cur>' + curOpts + '</select></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">余额<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pa-bal value="' + esc(acct && cur ? fmtMoney(cur, acct.balance) : '0') + '"></div>'
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-pacctok="' + esc(id || '') + '">' + (acct ? '保存' : '添加') + '</button>',
    });
  }
  function playerAcctOk(id) {
    const sh = sheetEl(); if (!sh) return;
    const name = playerSheetVal(sh, 'data-sjda-pa-name');
    if (!name) { relLabelErr('账户名称必填。'); return; }
    const base = readBase(); const pl = playerOf(base); if (!pl) { relLabelErr('还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const curId = playerSheetVal(sh, 'data-sjda-pa-cur');
    const cur = curOf(ext, curId);
    if (!cur) { relLabelErr('先选一个币种。'); return; }
    if (ext.money.accounts.some((a) => a.id !== id && a.name === name)) { relLabelErr('已有同名账户「' + name + '」。'); return; }
    const bal = parseMoneyExpr(cur, playerSheetVal(sh, 'data-sjda-pa-bal'));
    if (bal == null || bal < 0) { relLabelErr('余额写不对：如 320元 / 2金加隆 3银西可 / 12.50（按主单位）；余额不能为负（欠钱记「负债」）。'); return; }
    const acct = id ? ext.money.accounts.find((a) => a.id === id) : null;
    if (id && !acct) { relLabelErr('找不到这个账户。'); return; }
    if (acct) { acct.name = name; acct.cur = cur.id; acct.balance = bal; }
    else ext.money.accounts.push({ id: nextListId(ext.money.accounts, 'a'), name, cur: cur.id, balance: bal });
    pl.playerExt = ext;
    closeSheet(); writeBase(base); inject(); rerender();
    toast('success', acct ? '已保存账户。' : '已添加账户。');
  }
  function playerAcctDel(id) {
    const w = hostWin();
    const base0 = readBase(); const pl0 = playerOf(base0);
    if (!pl0) { toast('warning', '还没有玩家。'); return; }
    const ext0 = normPlayerExt(pl0.playerExt);
    const acct0 = ext0.money.accounts.find((a) => a.id === id);
    if (!acct0) { toast('warning', '找不到这个账户。'); return; }
    const cur0 = curOf(ext0, acct0.cur);
    const doDel = (targetName) => {
      let okMsg = '已删除账户。';
      const ok = playerMutate((base, pl, ext) => {
        const a = ext.money.accounts.find((x) => x.id === id);
        if (!a) return { ok: false, why: '找不到这个账户。' };
        if (a.balance > 0) {
          const t = ext.money.accounts.find((x) => x.id !== id && x.name === targetName && x.cur === a.cur);
          if (!t) return { ok: false, why: '找不到可用于转入的同币种账户「' + targetName + '」。' };
          t.balance += a.balance;
          const c = curOf(ext, a.cur);
          okMsg = '已删除账户，余额 ' + (c ? fmtMoney(c, a.balance) : String(a.balance)) + ' 已转入「' + t.name + '」。';
        }
        ext.money.accounts = ext.money.accounts.filter((x) => x.id !== id);
        return { ok: true };
      }, null);
      if (ok) toast('success', okMsg);
    };
    /* v5.2.0 优化 3：删除账户不能虚空删 —— 有余额时必须选一个同币种账户接收全部余额（与 AI `$ 金钱｜- 账户｜转入:…` 同规则）。 */
    if (acct0.balance > 0) {
      const cands = ext0.money.accounts.filter((a) => a.id !== acct0.id && a.cur === acct0.cur);
      const balTxt = cur0 ? fmtMoney(cur0, acct0.balance) : String(acct0.balance);
      if (!cands.length) {
        toast('warning', '账户「' + acct0.name + '」还有 ' + balTxt + '，没有其他同币种账户可接收余额；先添加一个同币种账户，或把余额清零后再删（不能虚空删）。');
        return;
      }
      openPromptSheet({
        title: '删除账户 · 转入余额',
        note: '账户「' + esc(acct0.name) + '」还有 ' + esc(balTxt) + '。删除前把余额全额转入一个同币种账户。可用：'
          + esc(cands.map((a) => a.name + '（' + (cur0 ? fmtMoney(cur0, a.balance) : String(a.balance)) + '）').join('、')),
        label: '转入账户名',
        value: cands[0].name,
        okText: '转入并删除',
        onOk: (ans) => {
          const targetName = String(ans || '').trim();
          if (!targetName) return '请填写转入账户名。';
          if (targetName === acct0.name) return '不能转入被删除的账户本身。';
          if (!cands.some((a) => a.name === targetName)) return '找不到可用于转入的同币种账户「' + targetName + '」。';
          return () => doDel(targetName);
        },
      });
      return;
    }
    if (w && typeof w.confirm === 'function' && !w.confirm('删除这个账户？')) return;
    doDel('');
  }
  function openPlayerDebtSheet(id) {
    const base = readBase(); const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    if (!ext.money.currencies.length) { openPlayerCurSheet('', 'debt'); return; }   // 先建币种，保存后自动接着建负债
    const dbt = id ? ext.money.debts.find((d) => d.id === id) : null;
    if (id && !dbt) { toast('warning', '找不到这笔负债。'); return; }
    const cur = dbt ? curOf(ext, dbt.cur) : null;
    const curOpts = ext.money.currencies.map((c) => '<option value="' + esc(c.id) + '"' + ((dbt ? dbt.cur : ext.money.base) === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('');
    const refs = [];
    for (const cn of ['角色', '势力组织']) {
      const c = (base.cats || []).find((x) => x.name === cn);
      for (const it of ((c && c.items) || [])) if (it && !it.rel && !isPlayerItem(it) && String(it.title || '').trim()) refs.push({ id: it.id, txt: String(it.title).trim() + '（' + cn + '）' });
    }
    const refOpts = '<option value="">（不关联条目，只写名字）</option>' + refs.map((r) => '<option value="' + esc(r.id) + '"' + (dbt && dbt.ref === r.id ? ' selected' : '') + '>' + esc(r.txt) + '</option>').join('');
    openSheet({
      title: dbt ? '修改负债' : '添加负债',
      body: '<div class="sjda-sheetnote" style="margin-top:0">负债单独记（和手上现金/存款分开）：可以欠多个个人或组织。金额写带单位，如 500元 / 2金加隆；日常增减由 AI 按正文借贷写 $ 行。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">债主<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pd-cred value="' + esc(dbt ? creditorName(base, dbt) : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">关联条目<span class="sjda-formnote">可空（角色 / 势力组织）</span></label><select class="sjda-input sjda-finput" data-sjda-pd-ref>' + refOpts + '</select></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">金额<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pd-amt value="' + esc(dbt && cur ? fmtMoney(cur, dbt.amount) : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">币种<span class="sjda-freq">*</span></label><select class="sjda-input sjda-finput" data-sjda-pd-cur>' + curOpts + '</select></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">说明<span class="sjda-formnote">可空，如 赌债</span></label><input class="sjda-input sjda-finput" data-sjda-pd-note value="' + esc(dbt && dbt.note ? dbt.note : '') + '"></div>'
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-pdbtok="' + esc(id || '') + '">' + (dbt ? '保存' : '添加') + '</button>',
    });
  }
  function playerDebtOk(id) {
    const sh = sheetEl(); if (!sh) return;
    const base = readBase(); const pl = playerOf(base); if (!pl) { relLabelErr('还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const refId = playerSheetVal(sh, 'data-sjda-pd-ref');
    let cred = playerSheetVal(sh, 'data-sjda-pd-cred');
    /* 选了关联条目 → 债主名以条目当前标题为准（改条目名后这里也始终是现行名字） */
    if (refId) { const loc = findItemById(base, refId); if (loc && loc.item) cred = String(loc.item.title || '').trim(); }
    if (!cred) { relLabelErr('债主必填（写名字，或选一个关联条目）。'); return; }
    const cur = curOf(ext, playerSheetVal(sh, 'data-sjda-pd-cur'));
    if (!cur) { relLabelErr('先选一个币种。'); return; }
    const amt = parseMoneyExpr(cur, playerSheetVal(sh, 'data-sjda-pd-amt'));
    if (amt == null || amt <= 0) { relLabelErr('金额写不对：如 500元 / 2金加隆；金额要大于 0。'); return; }
    const dbt = id ? ext.money.debts.find((d) => d.id === id) : null;
    if (id && !dbt) { relLabelErr('找不到这笔负债。'); return; }
    const note = playerSheetVal(sh, 'data-sjda-pd-note');
    if (dbt) { dbt.creditor = cred; dbt.cur = cur.id; dbt.amount = amt; if (note) dbt.note = note; else delete dbt.note; if (refId) dbt.ref = refId; else delete dbt.ref; }
    else { const one = { id: nextListId(ext.money.debts, 'd'), creditor: cred, cur: cur.id, amount: amt }; if (note) one.note = note; if (refId) one.ref = refId; ext.money.debts.push(one); }
    pl.playerExt = ext;
    closeSheet(); writeBase(base); inject(); rerender();
    toast('success', dbt ? '已保存负债。' : '已添加负债。');
  }
  function playerDebtDel(id) {
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('删除这笔负债？')) return;
    playerMutate((base, pl, ext) => {
      if (!ext.money.debts.some((d) => d.id === id)) return { ok: false, why: '找不到这笔负债。' };
      ext.money.debts = ext.money.debts.filter((d) => d.id !== id);
      return { ok: true };
    }, '已删除负债。');
  }
  function openPlayerItemSheet(id) {
    const base = readBase(); const pl = playerOf(base);
    if (!pl) { toast('warning', '还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const item = id ? ext.items.find((x) => x.id === id) : null;
    if (id && !item) { toast('warning', '找不到这个物品。'); return; }
    const rcat = (base.cats || []).find((c) => c.name === '器物');
    const relicOpts = '<option value="">（不关联）</option>' + ((rcat && rcat.items) || []).filter((x) => x && !x.rel).map((x) => '<option value="' + esc(x.id) + '"' + (item && item.relic === x.id ? ' selected' : '') + '>' + esc(String(x.title || '')) + '</option>').join('');
    openSheet({
      title: item ? '修改物品' : '添加物品',
      body: '<div class="sjda-sheetnote" style="margin-top:0">「位置」留空 = 随身物品；填了（如 家中 / 储物戒）就归到「其他物品」。同名同位置的物品会自动累加数量。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">名称<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pi-name value="' + esc(item ? item.name : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">数量<span class="sjda-freq">*</span></label><input class="sjda-input sjda-finput" data-sjda-pi-qty type="number" min="1" step="1" value="' + esc(item ? String(item.qty) : '1') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">位置<span class="sjda-formnote">留空 = 随身；其他物品填自由文本</span></label><input class="sjda-input sjda-finput" data-sjda-pi-loc value="' + esc(item ? item.loc : '') + '"></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">关联器物<span class="sjda-formnote">可空（设定页 · 器物）</span></label><select class="sjda-input sjda-finput" data-sjda-pi-relic>' + relicOpts + '</select></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">说明<span class="sjda-formnote">可空</span></label><input class="sjda-input sjda-finput" data-sjda-pi-note value="' + esc(item && item.note ? item.note : '') + '"></div>'
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-pitemok="' + esc(id || '') + '">' + (item ? '保存' : '添加') + '</button>',
    });
  }
  function playerItemOk(id) {
    const sh = sheetEl(); if (!sh) return;
    const name = playerSheetVal(sh, 'data-sjda-pi-name');
    if (!name) { relLabelErr('物品名称必填。'); return; }
    const qty = Math.floor(Number(playerSheetVal(sh, 'data-sjda-pi-qty')));
    if (!Number.isFinite(qty) || qty < 1) { relLabelErr('数量要是正整数。'); return; }
    const locRaw = playerSheetVal(sh, 'data-sjda-pi-loc');
    const loc = (locRaw === '随身') ? '' : locRaw;
    const relic = playerSheetVal(sh, 'data-sjda-pi-relic');
    const note = playerSheetVal(sh, 'data-sjda-pi-note');
    const base = readBase(); const pl = playerOf(base); if (!pl) { relLabelErr('还没有玩家。'); return; }
    const ext = normPlayerExt(pl.playerExt);
    const item = id ? ext.items.find((x) => x.id === id) : null;
    if (id && !item) { relLabelErr('找不到这个物品。'); return; }
    if (item) {
      const dup = ext.items.find((x) => x.id !== item.id && x.name === name && (x.loc || '') === loc);
      if (dup) { relLabelErr('已有同名同位置的物品「' + name + '」；改数量或换个位置再保存。'); return; }
      item.name = name; item.qty = qty; item.loc = loc;
      if (note) item.note = note; else delete item.note;
      if (relic) item.relic = relic; else delete item.relic;
    } else {
      const same = ext.items.find((x) => x.name === name && (x.loc || '') === loc);
      if (same) { same.qty += qty; if (note) same.note = note; if (relic) same.relic = relic; }
      else {
        const one = { id: nextListId(ext.items, 'pi'), name, qty, loc };
        if (note) one.note = note; if (relic) one.relic = relic;
        ext.items.push(one);
      }
    }
    pl.playerExt = ext;
    closeSheet(); writeBase(base); inject(); rerender();
    toast('success', item ? '已保存物品。' : '已添加物品。');
  }
  function playerItemDel(id) {
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('删除这个物品？')) return;
    playerMutate((base, pl, ext) => {
      if (!ext.items.some((x) => x.id === id)) return { ok: false, why: '找不到这个物品。' };
      ext.items = ext.items.filter((x) => x.id !== id);
      return { ok: true };
    }, '已删除物品。');
  }
  function playerRow(txt, acts) {
    return '<div class="sjda-relrow"><span>' + txt + '</span><span class="sjda-grow"></span>' + acts + '</div>';
  }
  /* ---------- v5.3.2 玩家资料页（默认查看态）/ 编辑模式（按钮进入）----------
   * · 资料页 playerProfileHtml：只读、按内容排版（卡片高度随内容；不出现常驻输入框 / 固定 132px 多行框）；
   * · 编辑模式 playerEditHtml：点「编辑资料」进入（UI.playerEdit + playerDraft 草稿，临时态不落盘）；
   *   「保存资料」只写回你改过的字段（未改字段保留 base 最新值，AI 期间更新不被覆盖）；「取消」丢弃；没改动直接退出不写盘。
   * · AI 修改玩家资料：直接写 base 并自动重绘（自动保存，不需要点保存资料）；
   *   编辑期间 AI 更新 → 草稿保留你正在输入的内容 + 顶部提示「设定已被 AI 更新」，保存时只写回改过的字段。
   * · 关系 / 金钱 / 物品：在资料页上仍为行内「改 / 删 / ＋」按钮，弹层即改即存。
   * · v6.0.0：玩家状态页浮层取消；「当前动作」并入编辑资料表单（资料页只读展示；保存仍按字段级 diff）。 */
  /* v6.3.0：玩家资料编辑字段（含 性格；上帝模式再加 内心想法） */
  function playerEditFields() {
    const list = ['性别', '年龄', '性格', '种族', '外貌', '衣装', '爱好', '习惯', '性癖', '补充', '当前动作'];
    if (isGodMode()) list.push('内心想法');
    list.push('长期规划', '规划进展');
    return list;
  }
  let playerDraft = null;   // { base: { title, f }, cur: { title, f } } 进入编辑时的基线快照 + 当前草稿
  function playerEditSnapshot(pl) {
    const F = (pl && pl.fields) || {};
    const f = {};
    for (const k of playerEditFields()) f[k] = String(F[k] == null ? '' : F[k]);
    const trig = Array.isArray(pl && pl.trigger) ? pl.trigger.join(',') : '';
    const sticky = (pl && pl.sticky != null) ? String(pl.sticky) : '';
    return { title: String((pl && pl.title) || ''), f: f, trigger: trig, sticky: sticky };
  }
  function playerEditStart() {
    const base = readBase(); const pl = playerOf(base);
    if (!pl) return;
    const snap = playerEditSnapshot(pl);
    playerDraft = { base: snap, cur: JSON.parse(JSON.stringify(snap)) };
    UI.playerEdit = true;
    rerender({ top: true });
  }
  function playerEditExit() { UI.playerEdit = false; playerDraft = null; }
  function playerEditCancel() { playerEditExit(); rerender({ top: true }); }
  /* v6.3.0：叙事视角（玩法模式）三选一 —— 放玩家页最顶 */
  function playModeBarHtml() {
    const cur = readPlayMode();
    const desc = {
      player: '玩家做决定；AI 会充分演活你的输入并在场景互动中自然写出你的动作、神态与简短应答，不替你做有后果的决定。适合自己主导剧情（预设里旧的玩家主导权条目请停用）。',
      observer: 'AI 按性格与处境让玩家角色自主行动、发起对话与日常取舍（不再只是被动跟随）；仅避免替你做不可逆重大抉择，随时可插手。',
      god: '用户不扮演该角色：它按普通角色由 AI 自然演绎（无触发词则常驻）；玩家页仍可编辑资料、金钱与物品。',
    };
    const btn = (m) => '<button class="sjda-playmode-btn' + (cur === m ? ' sjda-playmode-on' : '') + '" data-sjda-playmode="' + m + '"' + (cur === m ? ' aria-pressed="true"' : '') + '>' + PLAY_MODE_LABEL[m] + '</button>';
    return '<div class="sjda-pfcard sjda-playmodecard" data-sjda-playmodebar="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">叙事视角</span><span class="sjda-pftag">每局独立 · 当前：' + esc(PLAY_MODE_LABEL[cur]) + '</span></div>'
      + '<div class="sjda-playmode-row">' + btn('player') + btn('observer') + btn('god') + '</div>'
      + '<div class="sjda-formhint" data-sjda-playmodehint="1">' + esc(desc[cur] || desc.player) + '</div>'
      + '</div>';
  }
  function setPlayMode(m) {
    const mode = PLAY_MODES.indexOf(String(m)) >= 0 ? String(m) : 'player';
    if (readPlayMode() === mode) return;
    if (UI.playerEdit && playerDraft && playerDraft.base && playerDraft.cur) {
      const b = playerDraft.base, c = playerDraft.cur;
      const dirty = (String(c.title || '') !== String(b.title || ''))
        || Object.keys(b.f || {}).some((k) => String((c.f || {})[k] || '') !== String(b.f[k] || ''))
        || (isGodMode() && (String(c.trigger || '') !== String(b.trigger || '') || String(c.sticky || '') !== String(b.sticky || '')));
      if (dirty) {
        const w = hostWin();
        if (w && typeof w.confirm === 'function' && !w.confirm('玩家资料有未保存的修改，切换叙事视角会丢弃这些修改。继续切换？')) return;
      }
    }
    writePlayMode(mode);
    try { playerEditExit(); } catch (e) {}
    inject(); rerender({ top: true });
    toast('success', '已切换为「' + PLAY_MODE_LABEL[mode] + '」。');
  }

  function playerProfileHtml(base) {
    const pl = playerOf(base);
    if (!pl) return '<div class="sjda-empty">还没有玩家。<br>重新打开面板会自动创建。</div>';
    const F = pl.fields || {};
    const ext = normPlayerExt(pl.playerExt);
    const name = String(pl.title || '').trim() || PLAYER_DEFAULT_NAME;
    const val = (k) => String(F[k] == null ? '' : F[k]).replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    const tags = ['性别', '年龄', '种族'].map((k) => val(k)).filter(Boolean);
    const kv = (k, label) => {
      const v = val(k);
      return '<div class="sjda-pfkv" data-sjda-pfview="' + esc(k) + '"><span class="sjda-pfkv-k">' + esc(label || k) + '</span>'
        + (v ? '<span class="sjda-pfkv-v">' + bodyHtml(v) + '</span>' : '<span class="sjda-pfempty">未填写</span>') + '</div>';
    };
    const para = (k, label) => {
      const v = val(k);
      return '<div class="sjda-pfpara-w" data-sjda-pfview="' + esc(k) + '"><div class="sjda-pfsec-t">' + esc(label || k) + '</div>'
        + (v ? '<div class="sjda-pfpara">' + bodyHtml(v) + '</div>' : '<div class="sjda-pfempty">未填写</div>') + '</div>';
    };
    const head = '<div class="sjda-pfhead">'
      + '<div class="sjda-pfavatar" aria-hidden="true">' + esc(Array.from(name)[0] || '?') + '</div>'
      + '<div class="sjda-pfwho"><div class="sjda-pfname" data-sjda-pfview="名称">' + esc(name) + '</div>'
      + '<div class="sjda-pftags">' + (tags.length ? tags.map((t) => '<span class="sjda-pftag2">' + esc(t) + '</span>').join('') : '<span class="sjda-pfempty">未填写基本资料</span>') + '</div></div>'
      + '<div class="sjda-pfacts"><button class="sjda-btn sjda-btn-primary" data-sjda-pedit="1" title="进入编辑模式修改玩家资料">编辑资料</button></div></div>';
    const act = val('当前动作');
    const innerRow = isGodMode()
      ? '<div class="sjda-pfkv" data-sjda-pfview="内心想法"><span class="sjda-pfkv-k">内心想法</span>'
        + (val('内心想法') ? '<span class="sjda-pfkv-v">' + bodyHtml(val('内心想法')) + '</span>' : '<span class="sjda-pfempty">未填写</span>') + '</div>'
      : '';
    const stateCard = '<div class="sjda-pfcard sjda-pfstate" data-sjda-pfview="状态">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">当前状态</span></div>'
      + '<div class="sjda-pfkv" data-sjda-pfview="当前动作"><span class="sjda-pfkv-k">当前动作</span>' + (act ? '<span class="sjda-pfkv-v">' + bodyHtml(act) + '</span>' : '<span class="sjda-pfempty">未填写</span>') + '</div>'
      + innerRow + '</div>';
    const lookCard = '<div class="sjda-pfcard"><div class="sjda-pfcard-h"><span class="sjda-pfcard-t">外在</span></div>'
      + kv('性格')
      + '<div class="sjda-pfgrid">' + para('外貌') + para('衣装') + '</div>'
      + kv('爱好') + kv('习惯') + kv('性癖') + para('补充') + '</div>';
    const planCard = '<div class="sjda-pfcard" data-sjda-pfplan="1"><div class="sjda-pfcard-h"><span class="sjda-pfcard-t">长期规划</span><span class="sjda-pftag">仅在场时作为背景注入</span></div>'
      + kv('长期规划') + kv('规划进展') + '</div>';
    /* 关系（复用设定页组件；角色关系单独一组用于标注玩家） */
    const relBlk = (label, f, note) => '<div class="sjda-field" data-sjda-pfield="' + esc(label) + '"><label class="sjda-flabel">' + esc(label) + (note ? '<span class="sjda-formnote">' + esc(note) + '</span>' : '') + '</label>' + relFieldHtml(base, '角色', '人物', f, pl) + '</div>';
    const roleEdges = itemRelEdges(base, pl.id, 'role');
    const roleRows = roleEdges.map((e) => {
      const isA = e.rel.a === pl.id;
      const otherId = isA ? e.rel.b : e.rel.a;
      const other = playerTagged(base, otherId, titleOf(base, otherId) || '（已删除）');
      const myRole = isA ? (e.rel.ba || '') : (e.rel.ab || '');
      const edgeAttr = esc(['role', e.rel.a, e.rel.b, encodeURIComponent(e.rel.ab || ''), encodeURIComponent(e.rel.ba || ''), pl.id].join('|'));
      return playerRow(esc(other) + '（' + esc(myRole || '未写称谓') + '）',
        '<button class="sjda-mini" data-sjda-reledge="' + edgeAttr + '">改</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-reldelr="' + edgeAttr + '">删</button>');
    }).join('');
    const roleBlk = '<div class="sjda-field" data-sjda-pfield="角色关系"><label class="sjda-flabel">关系<span class="sjda-formnote">对方是此人的什么（可不设）</span></label>'
      + (roleRows || '<div class="sjda-formhint">还没有关系。</div>')
      + '<div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-reladdk="role|' + esc(pl.id) + '">＋ 添加关系</button></div></div>';
    /* 金钱 */
    const mny = ext.money;
    const curById = {}; for (const c of mny.currencies) curById[c.id] = c;
    const baseCur = curById[mny.base] || mny.currencies[0] || null;
    const moneySummary = baseCur
      ? '<div class="sjda-formhint"><b>资产合计</b> ' + esc(fmtMoney(baseCur, totalInBase(mny, baseCur, 'accounts')))
        + '　<b>负债合计</b> ' + esc(fmtMoney(baseCur, totalInBase(mny, baseCur, 'debts')))
        + '　<b>净资产</b> ' + esc((() => { const net = totalInBase(mny, baseCur, 'accounts') - totalInBase(mny, baseCur, 'debts'); return net < 0 ? '-' + fmtMoney(baseCur, -net) : fmtMoney(baseCur, net); })())
        + '（按 ' + esc(baseCur.name) + ' 折算）</div>'
      : '<div class="sjda-formhint">还没有币种。点下面「＋ 币种」添加（如 人民币：元,角:10,分:10）。</div>';
    const curRows = mny.currencies.map((c) => {
      const isBase = c.id === mny.base;
      const txt = esc(c.name) + (c.symbol ? '（' + esc(c.symbol) + '）' : '') + ' · 单位链：' + esc(c.units.map((u, i) => (i === 0 ? u.name : ('1 ' + c.units[i - 1].name + ' = ' + u.step + ' ' + u.name))).join('、')) + (isBase ? ' · 基准' : (' · 汇率 1:' + c.rate));
      return playerRow(txt,
        (isBase ? '' : '<button class="sjda-mini" data-sjda-pcurbase="' + esc(c.id) + '">设为基准</button>')
        + '<button class="sjda-mini" data-sjda-pcutedit="' + esc(c.id) + '">改</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-pcutdel="' + esc(c.id) + '">删</button>');
    }).join('');
    const acctRows = mny.accounts.map((a) => {
      const c = curById[a.cur];
      return playerRow(esc(a.name) + ' · ' + esc(c ? fmtMoney(c, a.balance) : String(a.balance)),
        '<button class="sjda-mini" data-sjda-pacctedit="' + esc(a.id) + '">改</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-pacctdel="' + esc(a.id) + '">删</button>');
    }).join('');
    const debtRows = mny.debts.map((d) => {
      const c = curById[d.cur];
      return playerRow('欠 ' + esc(creditorName(base, d)) + ' · ' + esc(c ? fmtMoney(c, d.amount) : String(d.amount)) + (d.note ? '（' + esc(d.note) + '）' : ''),
        '<button class="sjda-mini" data-sjda-pdbtedit="' + esc(d.id) + '">改</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-pdbtdel="' + esc(d.id) + '">删</button>');
    }).join('');
    /* v5.0.0 修：币种设置不再折在 <details> 里（默认看不见 → 用户以为货币没法用）；与账户 / 负债并列常显 */
    const moneySec = '<div class="sjda-field" data-sjda-pfield="金钱"><label class="sjda-flabel">金钱</label>' + moneySummary
      + '<div class="sjda-subhead">币种<span class="sjda-subn">' + mny.currencies.length + '</span></div>'
      + (curRows || '<div class="sjda-formhint">还没有币种。</div>')
      + '<div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-pcutnew="1">＋ 币种</button></div>'
      + '<div class="sjda-formhint">基准币种用于资产 / 负债汇总折算；汇率填「1 该币种主单位 = ? 基准币种主单位」（单位链例：元,角:10,分:10 或 金加隆,银西可:17,铜纳特:29）。玩家页随设定模板保存。</div>'
      + '<div class="sjda-subhead">账户<span class="sjda-subn">' + mny.accounts.length + '</span></div>'
      + (acctRows || '<div class="sjda-formhint">还没有账户（如 现金 / 银行卡）。</div>')
      + '<div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-pacctnew="1">＋ 账户</button></div>'
      + '<div class="sjda-subhead">负债<span class="sjda-subn">' + mny.debts.length + '</span></div>'
      + (debtRows || '<div class="sjda-formhint">没有负债。</div>')
      + '<div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-pdbtnew="1">＋ 负债</button></div>'
      + '</div>';
    /* 物品 */
    const eq = ext.items.filter((x) => !x.loc);
    const oth = ext.items.filter((x) => x.loc);
    const itemRow = (x) => playerRow(esc(x.name) + (x.qty > 1 ? ' ×' + x.qty : '') + (x.loc ? ' · 位置：' + esc(x.loc) : '') + (x.relic ? ' · 关联器物：' + esc((() => { const loc = findItemById(base, x.relic); return loc && loc.item ? String(loc.item.title || '') : ''; })()) : '') + (x.note ? '（' + esc(x.note) + '）' : ''),
      '<button class="sjda-mini" data-sjda-pitemedit="' + esc(x.id) + '">改</button>'
      + '<button class="sjda-mini sjda-mini-danger" data-sjda-pitemdel="' + esc(x.id) + '">删</button>');
    const itemSec = '<div class="sjda-field" data-sjda-pfield="物品"><label class="sjda-flabel">物品</label>'
      + '<div class="sjda-subhead">随身物品<span class="sjda-subn">' + eq.length + '</span></div>'
      + (eq.length ? eq.map(itemRow).join('') : '<div class="sjda-formhint">身上没带东西。</div>')
      + '<div class="sjda-subhead">其他物品（带位置）<span class="sjda-subn">' + oth.length + '</span></div>'
      + (oth.length ? oth.map(itemRow).join('') : '<div class="sjda-formhint">没有放在别处的物品。</div>')
      + '<div class="sjda-itemrelacts"><button class="sjda-mini sjda-mini-ai" data-sjda-pitemnew="1">＋ 物品</button></div>'
      + '</div>';
    return '<div class="sjda-profile sjda-formpage sjda-playerpage" data-sjda-player="1" data-sjda-pmode="view">'
      + playModeBarHtml()
      + head + stateCard + lookCard + planCard
      + relBlk('所属势力', { k: '所属势力组织', rel: 'affil' }, '身份 / 职位必填') + relBlk('宠物', { k: '宠物', rel: 'pet' }) + roleBlk + relBlk('常住地址', { k: '常住地址', rel: 'addr' })
      + moneySec + itemSec
      + '</div>';
  }
  function playerEditHtml(base) {
    const pl = playerOf(base);
    if (!pl) return '<div class="sjda-empty">还没有玩家。<br>重新打开面板会自动创建。</div>';
    const cur = (playerDraft && playerDraft.cur) || playerEditSnapshot(pl);
    const fld = (k) => {
      const fd = PLAYER_FIELDS.find((x) => x.k === k) || { k, t: 'line' };
      const v = String(cur.f[k] == null ? '' : cur.f[k]);
      const inp = fd.t === 'text'
        ? '<textarea class="sjda-textarea sjda-pinput" data-sjda-pf="' + esc(k) + '">' + esc(v) + '</textarea>'
        : '<input class="sjda-input sjda-pinput" data-sjda-pf="' + esc(k) + '" value="' + esc(v) + '">';
      return '<div class="sjda-field" data-sjda-pfield="' + esc(k) + '"><label class="sjda-flabel">' + esc(k) + '</label>' + inp + '</div>';
    };
    const nameField = '<div class="sjda-field" data-sjda-pfield="名称"><label class="sjda-flabel">名称<span class="sjda-freq">*</span><span class="sjda-formnote">&lt;user&gt; 注入时自动换成用户角色名；也可改成固定名字</span></label><input class="sjda-input sjda-pinput" data-sjda-pf="名称" value="' + esc(cur.title) + '"></div>';
    /* AI 在编辑期间更新了资料 → 顶部提示（草稿保留；保存只写回你改过的字段） */
    let aiNote = '';
    if (playerDraft) {
      const now = playerEditSnapshot(pl);
      const chg = [];
      if (now.title !== playerDraft.base.title) chg.push('名称 ' + (playerDraft.base.title || '（空）') + ' → ' + (now.title || '（空）'));
      for (const k of playerEditFields()) {
        if (String(now.f[k] || '') !== String(playerDraft.base.f[k] || '')) chg.push(k + '：' + (playerDraft.base.f[k] || '（空）') + ' → ' + (now.f[k] || '（空）'));
      }
      if (isGodMode()) {
        if (String(now.trigger || '') !== String(playerDraft.base.trigger || '')) chg.push('触发词：' + (playerDraft.base.trigger || '（空）') + ' → ' + (now.trigger || '（空）'));
        if (String(now.sticky || '') !== String(playerDraft.base.sticky || '')) chg.push('粘性：' + (playerDraft.base.sticky || '（空）') + ' → ' + (now.sticky || '（空）'));
      }
      if (chg.length) aiNote = '<div class="sjda-formhint sjda-pfainote">设定已被 AI 更新（' + esc(chg.join('；')) + '）；保存时只写回你改过的字段，其余保留 AI 的最新值。</div>';
    }
    return '<div class="sjda-form sjda-formpage sjda-playerpage sjda-playeredit" data-sjda-player="1" data-sjda-pmode="edit">'
      + playModeBarHtml()
      + '<div class="sjda-detailhead sjda-detailhead-edit"><span class="sjda-detailname">编辑玩家资料</span><span class="sjda-grow"></span>'
      + '<button class="sjda-btn" data-sjda-pcancel="1">取消</button>'
      + '<button class="sjda-btn sjda-btn-primary" data-sjda-psave="1">保存资料</button></div>'
      + aiNote
      + nameField + fld('性别') + fld('年龄') + fld('性格') + fld('种族') + fld('外貌') + fld('衣装') + fld('爱好') + fld('习惯') + fld('性癖') + fld('补充') + fld('当前动作')
      + (isGodMode() ? fld('内心想法') : '')
      + fld('长期规划') + fld('规划进展')
      + (isGodMode()
        ? '<div class="sjda-field" data-sjda-pfield="触发词"><label class="sjda-flabel">触发词<span class="sjda-formnote">逗号分隔；留空 = 常驻</span></label><input class="sjda-input sjda-pinput" data-sjda-pf="触发词" value="' + esc(cur.trigger || '') + '"></div>'
          + '<div class="sjda-field" data-sjda-pfield="粘性"><label class="sjda-flabel">粘性<span class="sjda-formnote">触发后继续注入的轮数（0–9，可空）</span></label><input class="sjda-input sjda-pinput" data-sjda-pf="粘性" value="' + esc(cur.sticky || '') + '"></div>'
        : '')
      + '<div class="sjda-formhint">只写回你改过的字段（含当前动作）；AI 修改的资料会自动保存，不需要点这里。</div>'
      + '</div>';
  }
  function playerPageHtml(base) {
    if (UI.playerEdit && playerDraft && !isLegacyChat()) return playerEditHtml(base);
    return playerProfileHtml(base);
  }

  /* ---------- v6.0.0「剧情」页 ----------
   * 自上而下：① 下一步剧情栏（仅作者 · 一次性）→ ② 当前场景卡（副 API 自动 / 手动改）
   *          → ③ 大总结卡（手动生成 + 可选每 20 轮自动）→ ④ 事件流水（绑楼层，最新在上）。 */
  /* v6.7.0：下一步剧情 = 有序节拍（类型 + 内容；渲染/编辑都按行顺序）。
   * 草稿 UI.nextDraft = 行数组（不落盘）；旧聊天只有 text 时显示为一条「整段」。 */
  function nextBeatActors(base) {
    const out = [];
    const seen = {};
    const st = readStory();
    const presentIds = new Set(((st.scene && st.scene.present) || []).map((x) => String(x || '')));
    const roleCat = ((base && base.cats) || []).find((c) => c && c.name === '角色');
    const people = ((roleCat && roleCat.items) || []).filter((it) => it && !it.rel && String(it.sub || '') === '人物' && isItemOn(it));
    const nameOf = (it) => {
      let nm = String(it.title || '').trim() || (it.player ? PLAYER_DEFAULT_NAME : '');
      if (it.player && (isUserMacroName(nm) || nm === PLAYER_LEGACY_NAME)) {
        let pn = '';
        try { const w = curPersona(); pn = String((w && w.name) || '').trim(); } catch (e) {}
        if (!pn) { try { pn = String(ctx().name1 || '').trim(); } catch (e) {} }
        if (pn) nm = pn;
      }
      return nm;
    };
    const pushItem = (it, tag) => {
      const nm = nameOf(it);
      if (!nm || seen[nm]) return;
      seen[nm] = 1;
      out.push({ value: nm, label: nm + (tag ? (' · ' + tag) : '') });
    };
    for (const it of people) if (presentIds.has(String(it.id))) pushItem(it, '在场');
    for (const it of people) if (it.player) pushItem(it, isGodMode() ? '主角' : '玩家');
    for (const it of people) pushItem(it, '');
    return out;
  }
  function nextBeatRowsFromStory() {
    const st = readStory();
    const b = (st.next && Array.isArray(st.next.beats)) ? st.next.beats : [];
    if (b.length) {
      return b.map((x) => {
        const o = { type: x.type, text: x.text };
        if (x.actor) o.actor = x.actor;
        return o;
      });
    }
    const t = String((st.next && st.next.text) || '').trim();
    if (t) return [{ type: '整段', text: t }];
    return [{ type: '动作', text: '' }];
  }
  function nextBeatRowsRender() {
    if (Array.isArray(UI.nextDraft)) return UI.nextDraft;
    return nextBeatRowsFromStory();
  }
  /* 把当前 DOM 里的行同步回草稿（输入 / 改类型 / 改角色 / 增删移 / 保存前都走这里，避免漏事件丢字） */
  function syncNextDraftFromDom() {
    const root = panelRoot();
    if (!root) return Array.isArray(UI.nextDraft) ? UI.nextDraft : [];
    const keepEl = root.querySelector('[data-sjda-nextkeep]');
    if (keepEl && typeof keepEl.checked === 'boolean') UI.nextKeepDraft = !!keepEl.checked;
    const rows = Array.from(root.querySelectorAll('[data-sjda-beat-row]'));
    if (!rows.length) return Array.isArray(UI.nextDraft) ? UI.nextDraft : [];
    UI.nextDraft = rows.map((row) => {
      const sel = row.querySelector('[data-sjda-beat-type]');
      const act = row.querySelector('[data-sjda-beat-actor]');
      const ta = row.querySelector('[data-sjda-beat-text]');
      const o = { type: String((sel && sel.value) || '动作'), text: String((ta && ta.value) || '') };
      const av = String((act && act.value) || '').trim();
      if (av) o.actor = av;
      return o;
    });
    return UI.nextDraft;
  }
  function nextKeepRender() {
    if (typeof UI.nextKeepDraft === 'boolean') return UI.nextKeepDraft;
    return !!(readStory().next && readStory().next.keep === true);
  }
  function nextDraftDirty(rows, keepVal) {
    const stNx = readStory().next || {};
    const savedNorm = storyNextBeatsNorm(Array.isArray(stNx.beats) && stNx.beats.length
      ? stNx.beats
      : (String(stNx.text || '').trim() ? [{ type: '整段', text: String(stNx.text).trim() }] : []));
    const curNorm = storyNextBeatsNorm(rows);
    return JSON.stringify(savedNorm) !== JSON.stringify(curNorm) || (stNx.keep === true) !== !!keepVal;
  }
  function refreshNextDraftUi() {
    const root = panelRoot();
    if (!root) return;
    const card = root.querySelector('[data-sjda-nextcard]');
    if (!card) return;
    const rows = nextBeatRowsRender();
    const keepVal = nextKeepRender();
    const dirty = nextDraftDirty(rows, keepVal);
    const savedNorm = storyNextBeatsNorm(rows);
    const statusText = dirty ? '有未保存修改' : (savedNorm.length ? ('待生效 · ' + savedNorm.length + ' 拍') : '');
    let badge = card.querySelector('[data-sjda-nbstatus]');
    if (statusText) {
      if (!badge) {
        const hdr = card.querySelector('.sjda-pfcard-h');
        if (hdr) {
          badge = root.ownerDocument.createElement('span');
          badge.className = 'sjda-nbstatus';
          badge.setAttribute('data-sjda-nbstatus', '1');
          hdr.appendChild(badge);
        }
      }
      if (badge) {
        badge.textContent = statusText;
        if (badge.classList) badge.classList.toggle('is-dirty', !!dirty);
      }
    } else if (badge && badge.parentNode) {
      badge.parentNode.removeChild(badge);
    }
    const prevBox = card.querySelector('[data-sjda-nextprevbox]');
    if (prevBox) prevBox.textContent = nextStoryBlock(rows) || '（当前草稿为空，不会注入）';
  }
  function nextBeatPlaceholder(type) {
    return (type === '整段')
      ? '整段自由文本（不编号，按原来的单块方式引导）'
      : '这一拍写什么（如：沈砚推门走进茶馆，目光扫过堂内……）';
  }
  function nextBeatRowHtml(b, i, n, actors) {
    const typeOpts = NEXT_BEAT_TYPES.map((t) => '<option value="' + esc(t) + '"' + (b.type === t ? ' selected' : '') + '>' + esc(t) + '</option>').join('');
    const curAct = String(b.actor || '').trim();
    const actorOpts = ['<option value="">（不限角色）</option>']
      .concat((actors || []).map((a) => '<option value="' + esc(a.value) + '"' + (curAct === a.value ? ' selected' : '') + '>' + esc(a.label) + '</option>'));
    if (curAct && !(actors || []).some((a) => a.value === curAct)) {
      actorOpts.push('<option value="' + esc(curAct) + '" selected>' + esc(curAct) + '</option>');
    }
    const ph = nextBeatPlaceholder(b.type);
    return '<div class="sjda-nextbeat" data-sjda-beat-row="' + i + '">'
      + '<div class="sjda-nbhead"><span class="sjda-nbnum" title="正文顺序">' + (i + 1) + '</span>'
      + '<select class="sjda-input sjda-nbtype" data-sjda-beat-type="' + i + '" title="这一拍的类型（只作标记；顺序按行位置）">' + typeOpts + '</select>'
      + '<select class="sjda-input sjda-nbactor" data-sjda-beat-actor="' + i + '" title="可选：绑定这一拍的主体角色">' + actorOpts.join('') + '</select>'
      + '<button class="sjda-mini" data-sjda-beatinsert="' + i + '" title="在下方插入一拍"' + (n >= NEXT_BEAT_MAX ? ' disabled' : '') + '>＋</button>'
      + '<button class="sjda-mini" data-sjda-beatup="' + i + '" title="上移"' + (i === 0 ? ' disabled' : '') + '>↑</button>'
      + '<button class="sjda-mini" data-sjda-beatdown="' + i + '" title="下移"' + (i >= n - 1 ? ' disabled' : '') + '>↓</button>'
      + '<button class="sjda-mini" data-sjda-beatdel="' + i + '" title="删除这一拍">删</button>'
      + '</div>'
      + '<textarea class="sjda-textarea sjda-nbtext" data-sjda-beat-text="' + i + '" rows="2" maxlength="' + NEXT_BEAT_TEXT_MAX + '" placeholder="' + esc(ph) + '">' + esc(b.text || '') + '</textarea>'
      + '</div>';
  }
  function storyMgrBarHtml() {
    if (!mgrIsSub()) return '';
    const ml = (readOps().mgrLast) || null;
    let text = '';
    if (mgrRunning && mgrRunning.floor) {
      text = '副 API：正在处理第 ' + mgrRunning.floor + ' 楼…';
    } else if (ml && ml.err) {
      text = '副 API · 第 ' + (ml.floor || '?') + ' 楼失败：' + String(ml.err).slice(0, 60);
    } else if (ml) {
      const wn = ml.worldN != null ? ml.worldN : (ml.n || 0);
      const sn = ml.storyN != null ? ml.storyN : 0;
      const sk = ml.skipN || 0;
      text = '副 API · 第 ' + (ml.floor || '?') + ' 楼：设定 ' + wn + ' · 场景/事件 ' + sn + (sk ? ('（跳过 ' + sk + '）') : '') + (ml.undo ? ' · 已撤销' : '');
    } else if (mgrOpeningOnlyNow() && mgrCfg().skipOpeningFloor !== false) {
      text = '等待开局（第 0 楼未自动整理；选好开场白后可点「管理本层」或发首条消息后一并整理）';
    } else {
      text = '副 API：尚未处理过楼层';
    }
    const briefs = (ml && Array.isArray(ml.briefs)) ? ml.briefs : [];
    const skips = (ml && Array.isArray(ml.skips)) ? ml.skips : [];
    const detailHtml = (UI.mgrDetail && ml)
      ? '<div class="sjda-mgrdetail" data-sjda-mgrdetailbox="1">'
        + (briefs.length ? ('<div><b>生效：</b>' + briefs.map(esc).join('；') + '</div>') : '<div>无生效变更</div>')
        + (skips.length ? ('<div style="margin-top:3px"><b>跳过：</b>' + skips.map(esc).join('；') + '</div>') : '')
        + '</div>'
      : '';
    return '<div class="sjda-mgrbar" data-sjda-mgrbar="1">'
      + '<div class="sjda-mgrbar-h"><span class="sjda-mgrbar-t">' + esc(text) + '</span>'
      + '<span class="sjda-grow"></span>'
      + (ml ? '<button class="sjda-mini" data-sjda-mgrdetail="1">' + (UI.mgrDetail ? '收起' : '明细') + '</button>' : '')
      + '<button class="sjda-mini" data-sjda-mgrnow="1">重跑</button>'
      + '<button class="sjda-mini" data-sjda-mgrundo="1">撤销</button>'
      + '</div>'
      + detailHtml
      + '</div>';
  }
  function storyPageHtml() {
    const base = readBase();
    const st = readStory();
    const rows = nextBeatRowsRender();
    const actors = nextBeatActors(base);
    const keepVal = nextKeepRender();
    const dirty = nextDraftDirty(rows, keepVal);
    const savedNorm = storyNextBeatsNorm(rows);
    const n = rows.length;
    const lastNx = st.nextLast || {};
    const lastBeatsN = (Array.isArray(lastNx.beats) && lastNx.beats.length) ? lastNx.beats.length : (String(lastNx.text || '').trim() ? 1 : 0);
    const listHtml = n
      ? '<div class="sjda-nblist" data-sjda-beatlist="1">' + rows.map((b, i) => nextBeatRowHtml(b, i, n, actors)).join('') + '</div>'
      : '<div class="sjda-nbempty">还没有节拍：点下面「＋ 添加一条节拍」添加第一拍。</div>';
    const addHtml = (n < NEXT_BEAT_MAX)
      ? '<div class="sjda-itemrelacts"><button class="sjda-btn" data-sjda-beatadd="1">＋ 添加一条节拍</button><button class="sjda-btn" data-sjda-nextsplit="1">批量拆拍</button></div>'
      : '<div class="sjda-formhint">已达上限 ' + NEXT_BEAT_MAX + ' 拍（可删除后再添加）。</div>';
    const tip = n
      ? '共 ' + n + ' 拍（最多 ' + NEXT_BEAT_MAX + ' 拍 · 每拍 ' + NEXT_BEAT_TEXT_MAX + ' 字以内）；从上到下就是正文顺序；类型（动作 / 神态 / 台词 / 内心想法 / 环境 / 整段）只作标记，可交错、不必连续同类。'
      : '一条一拍；类型只作标记，顺序按行位置。也可以只写一条并选「整段」当自由文本用（不编号）。';
    const statusText = dirty ? '有未保存修改' : (savedNorm.length ? ('待生效 · ' + savedNorm.length + ' 拍') : '');
    const previewHtml = UI.nextPrev
      ? '<pre class="sjda-nbprev" data-sjda-nextprevbox="1">' + esc(nextStoryBlock(rows) || '（当前草稿为空，不会注入）') + '</pre>'
      : '';
    return '<div class="sjda-form sjda-formpage sjda-storypage" data-sjda-story="1">'
      + storyMgrBarHtml()
      + (typeof bpStoryBarHtml === 'function' ? bpStoryBarHtml(base) : '')
      + '<div class="sjda-pfcard sjda-storynextcard" data-sjda-nextcard="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">下一步剧情</span><span class="sjda-pftag">' + (keepVal ? '仅你填写 · 持续保留' : '仅你填写 · 一次性') + '</span>'
      + (statusText ? '<span class="sjda-nbstatus' + (dirty ? ' is-dirty' : '') + '" data-sjda-nbstatus="1">' + esc(statusText) + '</span>' : '')
      + '</div>'
      + '<div class="sjda-formhint">按顺序给下一轮正文列节拍（动作 / 神态 / 台词 / 内心想法 / 环境 …）：一条一拍，<b>从上到下就是正文顺序</b>，需要交错就把某条移到对应位置。填了之后下一轮 AI 生成一定带上它；<b>' + (keepVal ? '已开启持续保留，直到你手动清空' : 'AI 回复落地后自动清空') + '</b>（删掉该回复也不会复活）。</div>'
      + listHtml
      + addHtml
      + '<label class="sjda-mgrpick" style="margin-top:6px"><input type="checkbox" data-sjda-nextkeep="1"' + (keepVal ? ' checked' : '') + '><span>保留直到手动清空（不勾 = 本轮 AI 回复落地后自动清空）</span></label>'
      + '<div class="sjda-formhint">' + tip + '</div>'
      + '<div class="sjda-itemrelacts">'
      + '<button class="sjda-btn sjda-btn-primary" data-sjda-nextsave="1">保存</button>'
      + '<button class="sjda-btn" data-sjda-nextclear="1">清空</button>'
      + (lastBeatsN ? '<button class="sjda-btn" data-sjda-nextrestore="1">恢复上次（' + lastBeatsN + ' 拍）</button>' : '')
      + '<button class="sjda-btn" data-sjda-nextprev="1">' + (UI.nextPrev ? '收起预览' : '预览注入') + '</button>'
      + '</div>'
      + previewHtml
      + '</div>'
      + storySceneCardHtml(base)
      + storySummaryCardHtml()
      + storyEventsCardHtml()
      + '</div>';
  }
  function storySaveNext() {
    const rows = syncNextDraftFromDom();
    const keepVal = nextKeepRender();
    const beats = setStoryNextBeats(rows, { keep: keepVal });
    UI.nextDraft = null;
    UI.nextKeepDraft = null;
    inject(); rerender({ top: true });
    if (beats.length) toast('success', '下一步剧情已保存（共 ' + beats.length + ' 拍，' + (keepVal ? '持续保留直到手动清空' : 'AI 回复落地后自动清空') + '）。');
    else toast('info', '下一步剧情已清空。');
  }
  function storyClearNext() {
    setStoryNextBeats([], { keep: false });
    UI.nextDraft = null;
    UI.nextKeepDraft = null;
    inject(); rerender({ top: true });
    toast('info', '下一步剧情已清空。');
  }
  function storyRestoreNext() {
    const beats = restoreLastNextStory();
    UI.nextDraft = null;
    UI.nextKeepDraft = null;
    inject(); rerender({ top: true });
    if (beats.length) toast('success', '已恢复上次的 ' + beats.length + ' 拍节拍。');
    else toast('info', '没有可恢复的上次节拍。');
  }
  function nextBeatAdd() {
    const rows = syncNextDraftFromDom().slice();
    if (rows.length >= NEXT_BEAT_MAX) { toast('info', '最多 ' + NEXT_BEAT_MAX + ' 条节拍。'); return; }
    rows.push({ type: '动作', text: '' });
    UI.nextDraft = rows;
    rerender();
  }
  function nextBeatInsert(i) {
    const rows = syncNextDraftFromDom().slice();
    if (rows.length >= NEXT_BEAT_MAX) { toast('info', '最多 ' + NEXT_BEAT_MAX + ' 条节拍。'); return; }
    const at = (i >= 0 && i < rows.length) ? i + 1 : rows.length;
    rows.splice(at, 0, { type: '动作', text: '' });
    UI.nextDraft = rows;
    rerender();
  }
  function nextBeatDel(i) {
    const rows = syncNextDraftFromDom().slice();
    if (!(i >= 0 && i < rows.length)) return;
    rows.splice(i, 1);
    UI.nextDraft = rows;
    rerender();
  }
  function nextBeatMove(i, dir) {
    const rows = syncNextDraftFromDom().slice();
    const j = i + dir;
    if (!(i >= 0 && i < rows.length) || !(j >= 0 && j < rows.length)) return;
    const tmp = rows[i]; rows[i] = rows[j]; rows[j] = tmp;
    UI.nextDraft = rows;
    rerender();
  }
  function openNextSplitSheet() {
    syncNextDraftFromDom();
    openSheet({
      title: '批量拆拍',
      body: '<div class="sjda-sheetnote" style="margin-top:0">粘贴多行文本，每一非空行自动拆成一拍（最多 ' + NEXT_BEAT_MAX + ' 拍，每拍 ' + NEXT_BEAT_TEXT_MAX + ' 字内）。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">多行内容</label>'
        + '<textarea class="sjda-textarea" data-sjda-split-ta="1" rows="7" placeholder="第一行：推门走进茶馆&#10;第二行：低声询问掌柜&#10;第三行：注意到角落里的陌生人"></textarea></div>'
        + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-split-rep="1"><span>替换当前草稿（不勾 = 追加到末尾）</span></label>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-nextsplitok="1">拆拍填入</button>',
    });
  }
  function nextSplitOk() {
    const sh = sheetEl();
    const ta = sh && sh.querySelector('[data-sjda-split-ta]');
    const rep = sh && sh.querySelector('[data-sjda-split-rep]');
    const lines = String((ta && ta.value) || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (!lines.length) { toast('info', '请输入至少一行内容。'); return; }
    const add = lines.map((tx) => ({ type: '动作', text: tx.slice(0, NEXT_BEAT_TEXT_MAX) }));
    const cur = (rep && rep.checked) ? [] : syncNextDraftFromDom().filter((r) => String((r && r.text) || '').trim());
    UI.nextDraft = cur.concat(add).slice(0, NEXT_BEAT_MAX);
    closeSheet();
    rerender();
    toast('success', '已拆入 ' + Math.min(add.length, NEXT_BEAT_MAX) + ' 拍（请点「保存」生效）。');
  }
  function storyMgrDetailToggle() { UI.mgrDetail = !UI.mgrDetail; rerender(); }
  function storyNextPrevToggle() { syncNextDraftFromDom(); UI.nextPrev = !UI.nextPrev; rerender(); }

  /* ---- 场景卡 ---- */
  function storySceneCardHtml(base) {
    const st = readStory();
    const sc = st.scene || storySceneNorm(null);
    const names = storySceneNames(base, sc.present);
    const kv = (label, v) => '<div class="sjda-pfkv" data-sjda-sceneview="' + esc(label) + '"><span class="sjda-pfkv-k">' + esc(label) + '</span>'
      + (v ? '<span class="sjda-pfkv-v">' + esc(v) + '</span>' : '<span class="sjda-pfempty">未填写</span>') + '</div>';
    const sub = mgrIsSub() ? '副 API 自动维护 · 也可手改' : '主模式 · 仅作者手填';
    return '<div class="sjda-pfcard" data-sjda-scenecard="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">当前场景</span><span class="sjda-pftag">' + esc(sub) + '</span>'
      + '<span class="sjda-grow"></span><button class="sjda-mini" data-sjda-sceneedit="1" title="手动修改当前场景：时间 / 地点 / 在场角色 / 备注">改</button></div>'
      + kv('时间', sc.time) + kv('地点', sc.place) + kv('在场', names.join('、')) + kv('备注', sc.note)
      + '</div>';
  }
  function openSceneSheet() {
    const base = readBase();
    const sc = readStory().scene || storySceneNorm(null);
    const c = (base.cats || []).find((x) => x.name === '角色');
    const godSc = isGodMode();
    const people = ((c && c.items) || []).filter((it) => it && !it.rel && String(it.sub || '') === '人物' && (godSc || !isPlayerItem(it)));
    const onIds = sc.present || [];
    const plist = people.length
      ? people.map((it) => '<label class="sjda-mgrpick" style="margin:2px 0"><input type="checkbox" data-sjda-scenep="' + esc(it.id) + '"' + (onIds.indexOf(it.id) >= 0 ? ' checked' : '') + '><span>' + esc(String(it.title || '').trim() || '（未命名）') + '</span></label>').join('')
      : '<div class="sjda-formhint">还没有「角色 · 人物」条目。</div>';
    const body = '<div class="sjda-sheetnote" style="margin-top:0">'
      + (mgrIsSub()
        ? '副 API 模式：管理员每轮按正文变化自动更新（<code>@ 场景</code>）；你也可以在这里手动改，保存直写。'
        : '主模式（未配副 API）：场景只能手动填；<code>@ 场景</code> 自动维护需副 API 模式。')
      + '</div>'
      + '<div class="sjda-field"><label class="sjda-flabel">当前时间<span class="sjda-formnote">如 第三天 傍晚 18:20（建议 ≤40 字）</span></label>'
      + '<input class="sjda-input" data-sjda-scenetime="1" value="' + esc(sc.time) + '" placeholder="如 第三天 傍晚 18:20"></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">当前地点<span class="sjda-formnote">建议 ≤40 字（可填地理环境条目名）</span></label>'
      + '<input class="sjda-input" data-sjda-sceneplace="1" value="' + esc(sc.place) + '" placeholder="如 城南钟楼顶层"></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">在场角色<span class="sjda-formnote">角色·人物（可多选；' + (godSc ? '上帝模式主角按普通角色列' : '玩家天然在场，不列') + '；动物不列）</span></label>'
      + '<div class="sjda-scenelist">' + plist + '</div></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">场景备注<span class="sjda-formnote">氛围 / 天气 / 特殊状况，可选（建议 ≤60 字）</span></label>'
      + '<input class="sjda-input" data-sjda-scenenote="1" value="' + esc(sc.note) + '" placeholder="如 暴雨夜，钟楼顶层只有一盏油灯"></div>'
      + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>';
    openSheet({
      title: '当前场景',
      body: body,
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-sceneok="1">保存</button>',
    });
  }
  function sceneSheetOk() {
    const sh = sheetEl(); if (!sh) return;
    const val = (attr) => { const el = sh.querySelector('[' + attr + ']'); return el ? String(el.value || '').trim() : ''; };
    const present = Array.from(sh.querySelectorAll('[data-sjda-scenep]')).filter((el) => el.checked)
      .map((el) => String(el.getAttribute('data-sjda-scenep') || '')).filter(Boolean);
    const st = readStory();
    st.scene = storySceneNorm({ time: val('data-sjda-scenetime'), place: val('data-sjda-sceneplace'), present, note: val('data-sjda-scenenote'), at: Date.now() });
    writeStory(st);
    closeSheet();
    inject(); rerender();
    toast('success', '当前场景已保存。');
  }

  /* ---- 事件流水 ---- */
  function openEventSheet(id) {
    const st = readStory();
    const ev = id ? (st.events || []).find((e) => e && e.id === String(id)) : null;
    const body = '<div class="sjda-field"><label class="sjda-flabel">时间<span class="sjda-formnote">如 第三天 傍晚（可留空）</span></label>'
      + '<input class="sjda-input" data-sjda-evt="1" value="' + esc(ev ? ev.time : '') + '"></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">地点<span class="sjda-formnote">可留空</span></label>'
      + '<input class="sjda-input" data-sjda-evplace="1" value="' + esc(ev ? ev.place : '') + '"></div>'
      + '<div class="sjda-field"><label class="sjda-flabel">事件<span class="sjda-freq">*</span><span class="sjda-formnote">一句写清发生了什么（建议 ≤40 字）</span></label>'
      + '<textarea class="sjda-textarea" data-sjda-evtext="1" rows="3" placeholder="如 林知夏在钟楼顶层拿到半张地图">' + esc(ev ? ev.text : '') + '</textarea></div>'
      + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>';
    openSheet({
      title: ev ? '改事件' : '记一条事件',
      body: body,
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-evok="' + esc(id ? String(id) : '') + '">保存</button>',
    });
  }
  function eventSheetOk(id) {
    const sh = sheetEl(); if (!sh) return;
    const get = (attr) => { const el = sh.querySelector('[' + attr + ']'); return el ? String(el.value == null ? '' : el.value) : ''; };
    const text = get('data-sjda-evtext').replace(/\r\n?/g, '\n').trim();
    if (!text) { relLabelErr('事件内容不能为空。'); return; }
    const st = readStory();
    const time = get('data-sjda-evt').trim().slice(0, 40);
    const place = get('data-sjda-evplace').trim().slice(0, 40);
    if (id) {
      const ev = (st.events || []).find((e) => e && e.id === String(id));
      if (!ev) { relLabelErr('找不到这条事件（可能已被删除）。'); return; }
      const next = storyEventNorm(Object.assign({}, ev, { time, place, text, at: Date.now() }));
      st.events = (st.events || []).map((e) => (e && e.id === next.id) ? next : e);
    } else {
      st.events = (st.events || []).concat([storyEventNorm({ id: storyNewId('ev'), floor: '', mkey: '', time, place, text, at: Date.now() })]);
    }
    writeStory(st);
    closeSheet();
    inject(); rerender();
    toast('success', id ? '事件已更新。' : '已记一条事件。');
  }
  function eventDel(id) {
    const w = hostWin();
    const st0 = readStory();
    const ev0 = (st0.events || []).find((e) => e && e.id === String(id));
    if (w && typeof w.confirm === 'function') {
      if (!w.confirm('删除这条事件流水？' + (ev0 && ev0.text ? ('\n「' + String(ev0.text).slice(0, 60) + '」') : ''))) return;
    }
    const st = readStory();
    const before = (st.events || []).length;
    st.events = (st.events || []).filter((e) => !(e && e.id === String(id)));
    if (st.events.length === before) return;
    writeStory(st);
    inject(); rerender();
    toast('info', '事件已删除。');
  }
  function storyEventsCardHtml() {
    const st = readStory();
    const evs = st.events || [];
    const last = storyLatestSummary(st);
    const cov = {};
    if (last && Array.isArray(last.eventIds)) for (const id of last.eventIds) cov[id] = 1;
    const isDone = (e) => !!cov[e && e.id];
    const row = (e) => {
      const tm = [e.time, e.place].filter(Boolean).join(' · ');
      const fl = e.floor ? '<span class="sjda-pfempty">第 ' + esc(e.floor) + ' 楼</span>' : '';
      return '<div class="sjda-storyev" data-sjda-ev="' + esc(e.id) + '">'
        + '<div class="sjda-storyevmain"><span class="sjda-storyevtx">' + (tm ? '[' + esc(tm) + '] ' : '') + esc(e.text) + '</span> ' + fl + '</div>'
        + '<div class="sjda-diracts"><button class="sjda-mini" data-sjda-evedit="' + esc(e.id) + '">改</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-evdel="' + esc(e.id) + '">删</button></div>'
        + '</div>';
    };
    const openList = evs.filter((e) => !isDone(e));
    const doneList = evs.filter(isDone);
    const openHtml = openList.length
      ? openList.slice().reverse().map(row).join('')
      : '<div class="sjda-formhint" data-sjda-evempty="1">还没有未总结的事件。' + (mgrIsSub() ? '副 API 模式会自动记录；' : '主模式不自动记录，可手动记一条；') + '</div>';
    const doneHtml = doneList.length
      ? '<div class="sjda-subhead" style="margin-top:8px"><span class="sjda-formhint">已总结 ' + doneList.length + ' 条</span>'
        + '<span class="sjda-grow"></span><button class="sjda-mini" data-sjda-sumdone="1">' + (UI.sumDone ? '收起' : '展开') + '</button></div>'
        + (UI.sumDone ? '<div class="sjda-storyevlist sjda-storyevdone" data-sjda-evdonelist="1">' + doneList.slice().reverse().map(row).join('') + '</div>' : '')
      : '';
    return '<div class="sjda-pfcard" data-sjda-evcard="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">事件流水</span><span class="sjda-pftag">最新在上 · 绑楼层</span><span class="sjda-grow"></span>'
      + '<button class="sjda-mini" data-sjda-evnew="1">＋ 记一条</button></div>'
      + '<div class="sjda-formhint">只记「正文已演、会影响后续」的事件（每轮 0–2 条）；事件 ≠「历史」条目（历史只记正文没演的旧背景 / 旧事）。删楼 / 编辑 / swipe 自动清该层事件。</div>'
      + '<div class="sjda-storyevlist" data-sjda-evlist="1">' + openHtml + '</div>'
      + doneHtml
      + '</div>';
  }


  /* ============================================================
   * v7.0.0：长篇剧情蓝图、伏笔记忆与分卷归档引擎（独立模块）
   * ------------------------------------------------------------
   * 设计原则：
   *   1. 存储槽 sjda_blueprint（按聊天隔离 kvSlot），零倒计时、零每轮递增、零自动跳幕。
   *   2. 幕后真相（premise.secret / node.secret / foreshadow.secret）物理隔离：
   *      bpInjectBlock() 永不读取这些字段，仅作者面板与副 API 编剧模式可见。
   *   3. 按需软注入：仅注入当前活跃幕触发/钉选的 ≤2 条节点、≤2 条伏笔、≤1 条归档卷（含钉选 ≤2）。
   *   4. 副 API 每轮 <story_edit> 仅做已发生事实核销（@ 节点 / @ 伏笔），绑定 floorLog 随删楼/重跑回退。
   *   5. 剧情页顶栏使用独立 .sjda-bpbox 容器（绝不使用 .sjda-pfcard）。
   * ============================================================ */
  const BP_KEY = 'sjda_blueprint';
  const BP_MAX_ACTS = 12;
  const BP_MAX_NODES = 16;
  const BP_MAX_FORESHADOWS = 40;
  const BP_MAX_VOLUMES = 12;
  const BP_LOG_MAX = 40;
  const BP_INJECT_MAX_NODES = 2;
  const BP_INJECT_MAX_FS = 2;
  const BP_INJECT_MAX_VOL = 1;
  const BP_INJECT_MAX_VOL_PIN = 2;

  const BP_ACT_STATUS = ['planned', 'active', 'done'];
  const BP_NODE_STATUS = ['pending', 'active', 'done', 'skipped'];
  const BP_FS_STATUS = ['unplanted', 'planted', 'resolved', 'dropped'];

  const BP_ACT_LABEL = { planned: '筹备', active: '进行中', done: '已完结' };
  const BP_NODE_LABEL = { pending: '待触发', active: '进行中', done: '已达成', skipped: '已略过' };
  const BP_FS_LABEL = { unplanted: '未埋设', planted: '已埋待收', resolved: '已回收', dropped: '已放弃' };

  function bpNewId(prefix) {
    return (prefix || 'bp') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }
  function bpSplitList(raw, maxN) {
    const arr = Array.isArray(raw)
      ? raw
      : String(raw == null ? '' : raw).split(/[,，、;；]/);
    const out = [];
    const seen = new Set();
    for (const x of arr) {
      const s = String(x == null ? '' : x).trim().slice(0, 24);
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
      if (out.length >= (maxN || 8)) break;
    }
    return out;
  }
  function bpNormBool(v, defVal) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      if (/^(1|true|yes|on|是|开|启用|钉选)$/.test(s)) return true;
      if (/^(0|false|no|off|否|关|停用|取消)$/.test(s)) return false;
    }
    return defVal;
  }
  function bpNormActStatus(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'active' || /^(进行中|当前|活跃|开启)$/.test(s)) return 'active';
    if (s === 'done' || /^(已完结|完结|完成|结束|收束)$/.test(s)) return 'done';
    return 'planned';
  }
  function bpNormNodeStatus(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'active' || /^(进行中|推进|推进中|已触发|活跃)$/.test(s)) return 'active';
    if (s === 'done' || /^(已达成|达成|完成|已完成)$/.test(s)) return 'done';
    if (s === 'skipped' || /^(已略过|略过|跳过|放弃)$/.test(s)) return 'skipped';
    return 'pending';
  }
  function bpNormFsStatus(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === 'planted' || /^(已埋设|埋设|已埋|已埋待收|埋下)$/.test(s)) return 'planted';
    if (s === 'resolved' || /^(已回收|回收|已收|揭晓|已揭晓|兑现)$/.test(s)) return 'resolved';
    if (s === 'dropped' || /^(已放弃|放弃|作废|废弃)$/.test(s)) return 'dropped';
    return 'unplanted';
  }
  function bpNormNode(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const title = String(src.title == null ? '' : src.title).trim().slice(0, 50);
    if (!title) return null;
    return {
      id: String(src.id || bpNewId('nd')).slice(0, 48),
      title,
      status: BP_NODE_STATUS.indexOf(src.status) >= 0 ? src.status : bpNormNodeStatus(src.status),
      trigger: bpSplitList(src.trigger, 8),
      onstage: String(src.onstage == null ? '' : src.onstage).trim().slice(0, 200),
      secret: String(src.secret == null ? '' : src.secret).trim().slice(0, 240),
      progress: String(src.progress == null ? '' : src.progress).trim().slice(0, 160),
      pin: !!src.pin,
      doneFloor: String(src.doneFloor == null ? '' : src.doneFloor).trim().slice(0, 16),
      doneMkey: String(src.doneMkey == null ? '' : src.doneMkey).trim().slice(0, 64),
    };
  }
  function bpNormAct(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const title = String(src.title == null ? '' : src.title).trim().slice(0, 60);
    if (!title) return null;
    const rawNodes = Array.isArray(src.nodes) ? src.nodes : [];
    const nodes = [];
    for (const rn of rawNodes) {
      const nd = bpNormNode(rn);
      if (nd) nodes.push(nd);
      if (nodes.length >= BP_MAX_NODES) break;
    }
    return {
      id: String(src.id || bpNewId('act')).slice(0, 48),
      title,
      goal: String(src.goal == null ? '' : src.goal).trim().slice(0, 200),
      status: BP_ACT_STATUS.indexOf(src.status) >= 0 ? src.status : bpNormActStatus(src.status),
      nodes,
    };
  }
  function bpNormFs(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const title = String(src.title == null ? '' : src.title).trim().slice(0, 50);
    if (!title) return null;
    return {
      id: String(src.id || bpNewId('fs')).slice(0, 48),
      title,
      detail: String(src.detail == null ? '' : src.detail).trim().slice(0, 200),
      secret: String(src.secret == null ? '' : src.secret).trim().slice(0, 200),
      trigger: bpSplitList(src.trigger, 8),
      status: BP_FS_STATUS.indexOf(src.status) >= 0 ? src.status : bpNormFsStatus(src.status),
      pin: !!src.pin,
      plantFloor: String(src.plantFloor == null ? '' : src.plantFloor).trim().slice(0, 16),
      plantMkey: String(src.plantMkey == null ? '' : src.plantMkey).trim().slice(0, 64),
      resolveFloor: String(src.resolveFloor == null ? '' : src.resolveFloor).trim().slice(0, 16),
      resolveMkey: String(src.resolveMkey == null ? '' : src.resolveMkey).trim().slice(0, 64),
    };
  }
  function bpNormVol(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const title = String(src.title == null ? '' : src.title).trim().slice(0, 60);
    const summary = String(src.summary == null ? '' : src.summary).trim().slice(0, 500);
    if (!title && !summary) return null;
    return {
      id: String(src.id || bpNewId('vol')).slice(0, 48),
      title: title || '未命名卷',
      actId: String(src.actId == null ? '' : src.actId).trim().slice(0, 48),
      fromFloor: String(src.fromFloor == null ? '' : src.fromFloor).trim().slice(0, 16),
      toFloor: String(src.toFloor == null ? '' : src.toFloor).trim().slice(0, 16),
      summary,
      keywords: bpSplitList(src.keywords, 10),
      pin: !!src.pin,
      at: Number(src.at) || 0,
    };
  }
  function bpEmpty() {
    return {
      v: 1,
      enabled: true,
      premise: { idea: '', outline: '', tone: '', secret: '' },
      activeActId: '',
      acts: [],
      foreshadows: [],
      volumes: [],
      floorLog: [],
    };
  }
  function bpNorm(raw) {
    const src = (raw && typeof raw === 'object') ? raw : {};
    const pSrc = (src.premise && typeof src.premise === 'object') ? src.premise : {};
    const premise = {
      idea: String(pSrc.idea == null ? '' : pSrc.idea).trim().slice(0, 500),
      outline: String(pSrc.outline == null ? '' : pSrc.outline).trim().slice(0, 800),
      tone: String(pSrc.tone == null ? '' : pSrc.tone).trim().slice(0, 120),
      secret: String(pSrc.secret == null ? '' : pSrc.secret).trim().slice(0, 600),
    };
    const acts = [];
    for (const ra of (Array.isArray(src.acts) ? src.acts : [])) {
      const a = bpNormAct(ra);
      if (a) acts.push(a);
      if (acts.length >= BP_MAX_ACTS) break;
    }
    const foreshadows = [];
    for (const rf of (Array.isArray(src.foreshadows) ? src.foreshadows : [])) {
      const f = bpNormFs(rf);
      if (f) foreshadows.push(f);
      if (foreshadows.length >= BP_MAX_FORESHADOWS) break;
    }
    const volumes = [];
    for (const rv of (Array.isArray(src.volumes) ? src.volumes : [])) {
      const v = bpNormVol(rv);
      if (v) volumes.push(v);
      if (volumes.length >= BP_MAX_VOLUMES) break;
    }
    const floorLog = [];
    for (const rl of (Array.isArray(src.floorLog) ? src.floorLog : []).slice(-BP_LOG_MAX)) {
      if (!rl || typeof rl !== 'object' || !rl.mkey || !rl.targetId) continue;
      if (rl.kind !== 'node' && rl.kind !== 'foreshadow') continue;
      floorLog.push({
        mkey: String(rl.mkey).slice(0, 64),
        floor: String(rl.floor == null ? '' : rl.floor).slice(0, 16),
        kind: rl.kind,
        targetId: String(rl.targetId).slice(0, 48),
        prev: (rl.prev && typeof rl.prev === 'object') ? JSON.parse(JSON.stringify(rl.prev)) : {},
        at: Number(rl.at) || 0,
      });
    }
    let activeActId = String(src.activeActId == null ? '' : src.activeActId).trim().slice(0, 48);
    if (activeActId && !acts.some((a) => a.id === activeActId && a.status !== 'done')) {
      const fb = acts.find((a) => a.status !== 'done');
      activeActId = fb ? fb.id : '';
    } else if (!activeActId) {
      const fb = acts.find((a) => a.status !== 'done');
      if (fb) activeActId = fb.id;
    }
    return {
      v: 1,
      enabled: src.enabled !== false,
      premise,
      activeActId,
      acts,
      foreshadows,
      volumes,
      floorLog,
    };
  }
  function bpIsEmpty(o) {
    if (!o || typeof o !== 'object') return true;
    const p = o.premise || {};
    const hasP = !!(String(p.idea || '').trim() || String(p.outline || '').trim() || String(p.tone || '').trim() || String(p.secret || '').trim());
    return !hasP
      && o.enabled !== false
      && (!Array.isArray(o.acts) || o.acts.length === 0)
      && (!Array.isArray(o.foreshadows) || o.foreshadows.length === 0)
      && (!Array.isArray(o.volumes) || o.volumes.length === 0)
      && (!Array.isArray(o.floorLog) || o.floorLog.length === 0);
  }
  const bpSlot = kvSlot(BP_KEY, bpEmpty, bpNorm, bpIsEmpty);
  function readBlueprint() { return bpNorm(bpSlot.read()); }
  function writeBlueprint(bp) {
    const n = bpNorm(bp);
    bpSlot.write(n);
    return n;
  }
  function bpStable(bp) {
    const n = bpNorm(bp);
    return JSON.stringify({
      enabled: n.enabled,
      premise: n.premise,
      activeActId: n.activeActId,
      acts: n.acts,
      foreshadows: n.foreshadows,
      volumes: n.volumes,
    });
  }
  function bpActiveAct(bp) {
    const n = bp || readBlueprint();
    if (!n || !Array.isArray(n.acts) || !n.acts.length) return null;
    if (n.activeActId) {
      const hit = n.acts.find((a) => a.id === n.activeActId && a.status !== 'done');
      if (hit) return hit;
    }
    return n.acts.find((a) => a.status !== 'done') || null;
  }
  function bpMatchTriggers(triggers, hay) {
    if (!Array.isArray(triggers) || !triggers.length || !hay) return false;
    const low = String(hay).toLowerCase();
    for (const tr of triggers) {
      const s = String(tr || '').trim().toLowerCase();
      if (s && low.indexOf(s) >= 0) return true;
    }
    return false;
  }

  /* ---- 主 AI 按需软注入（物理隔离一切 secret 字段） ---- */
  function bpPlayerDisplayName() {
    try {
      const pl = playerOf(readBase());
      const t = pl ? String(pl.title || '').trim() : '';
      if (t && t !== PLAYER_DEFAULT_NAME && t !== PLAYER_LEGACY_NAME) return t;
    } catch (e) {}
    return '<user>';
  }
  function bpInjectBlock(base) {
    if (isLegacyChat()) return '';
    const bp = readBlueprint();
    if (!bp.enabled) return '';
    const full = base || readBase();
    const st = readStory();
    const sc = st && st.scene ? st.scene : {};
    const partsHay = [];
    try { partsHay.push(scanTexts().join('\n')); } catch (e) {}
    if (sc.place) partsHay.push(String(sc.place));
    if (sc.note) partsHay.push(String(sc.note));
    try {
      const names = storySceneNames(full, sc.present);
      if (names && names.length) partsHay.push(names.join(' '));
    } catch (e) {}
    const hay = partsHay.join('\n');

    const act = bpActiveAct(bp);
    const pickNodes = [];
    if (act && Array.isArray(act.nodes)) {
      const cands = act.nodes.filter((nd) => nd.status === 'pending' || nd.status === 'active');
      for (const nd of cands) {
        if (nd.pin) pickNodes.push(nd);
        if (pickNodes.length >= BP_INJECT_MAX_NODES) break;
      }
      if (pickNodes.length < BP_INJECT_MAX_NODES) {
        for (const nd of cands) {
          if (nd.pin) continue;
          if (bpMatchTriggers(nd.trigger, hay)) pickNodes.push(nd);
          if (pickNodes.length >= BP_INJECT_MAX_NODES) break;
        }
      }
    }

    const pickFs = [];
    const fsCands = (bp.foreshadows || []).filter((fs) => fs.status === 'planted' || (fs.status === 'unplanted' && fs.pin));
    for (const fs of fsCands) {
      if (fs.pin) pickFs.push(fs);
      if (pickFs.length >= BP_INJECT_MAX_FS) break;
    }
    if (pickFs.length < BP_INJECT_MAX_FS) {
      for (const fs of fsCands) {
        if (fs.pin) continue;
        if (bpMatchTriggers(fs.trigger, hay)) pickFs.push(fs);
        if (pickFs.length >= BP_INJECT_MAX_FS) break;
      }
    }

    const pickVols = [];
    const vols = bp.volumes || [];
    for (const vol of vols) {
      if (vol.pin) pickVols.push(vol);
      if (pickVols.length >= BP_INJECT_MAX_VOL_PIN) break;
    }
    if (pickVols.length < BP_INJECT_MAX_VOL) {
      for (const vol of vols) {
        if (vol.pin) continue;
        if (bpMatchTriggers(vol.keywords, hay)) pickVols.push(vol);
        if (pickVols.length >= BP_INJECT_MAX_VOL) break;
      }
    }

    const showActGoal = !!(act && (pickNodes.length > 0 || (act.status === 'active' && act.goal)));
    if (!showActGoal && !pickNodes.length && !pickFs.length && !pickVols.length) return '';

    const pName = bpPlayerDisplayName();
    const mode = readPlayMode();
    const tail = mode === 'observer'
      ? '可由角色按性格与处境自然流露线索或顺势接触，但仍不得快进时间或替 ' + pName + ' 做不可逆重大抉择。）'
      : (mode === 'god'
        ? '可将以下节点与伏笔作为群像叙事的潜在线索，在场景契合时自然铺陈，时间仍须随当下情节连续推进。）'
        : '严禁替 ' + pName + ' 做决定或强推主线；一切线索只在 ' + pName + ' 主动探索或场景自然触及时顺势浮现。）');

    const lines = [
      '【长篇蓝图 · 软背景】',
      '（以下仅为长篇软背景、相关伏笔与历史卷备忘，不是本轮必须完成的任务，场景没有自然契机可完全忽略。严禁为了引出节点或回收伏笔而强行跳时间、凭空切场、瞬移不在场角色或提前揭晓未到来的转折。' + tail,
    ];
    if (bp.premise && bp.premise.tone) lines.push('基调：' + bp.premise.tone);
    if (showActGoal && act) {
      lines.push('当前篇章：' + act.title + (act.goal ? ('｜' + act.goal) : ''));
    }
    for (const nd of pickNodes) {
      const segs = [nd.title + '（' + (BP_NODE_LABEL[nd.status] || nd.status) + '）'];
      if (nd.onstage) segs.push(nd.onstage);
      if (nd.progress) segs.push('已发生：' + nd.progress);
      lines.push('- [节点] ' + segs.join('｜'));
    }
    for (const fs of pickFs) {
      const segs = [fs.title + '（' + (BP_FS_LABEL[fs.status] || fs.status) + '）'];
      if (fs.detail) segs.push(fs.detail);
      lines.push('- [伏笔] ' + segs.join('｜'));
    }
    for (const vol of pickVols) {
      const rng = (vol.fromFloor || vol.toFloor) ? ('（第 ' + (vol.fromFloor || '?') + '–' + (vol.toFloor || '?') + ' 楼）') : '';
      lines.push('- [归档卷] ' + vol.title + rng + '：' + vol.summary);
    }
    if (storyNextText()) {
      lines.push('（本轮以【下一步剧情】为准，以上蓝图仅作背景参考。）');
    }
    return '\n\n' + lines.join('\n');
  }

  /* ---- 副 API 每轮事实核销与 floorLog 回退 ---- */
  function bpAtParse(raw) {
    const line = String(raw == null ? '' : raw).trim();
    const m = line.match(/^[@＠]\s*(.*)$/);
    if (!m) return null;
    const parts = String(m[1] || '').split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => String(x || '').trim()).filter((x, i) => i === 0 || x !== '');
    const kind = parts.shift() || '';
    if (kind === '节点') {
      const title = String(parts.shift() || '').trim();
      if (!title) return null;
      let status = '', progress = '';
      for (const p of parts) {
        const kv = weKV(p);
        if (!kv) {
          if (!progress) progress = p;
          continue;
        }
        const k = kv.k.replace(/\s+/g, '');
        if (/^(状态|status)$/.test(k)) status = bpNormNodeStatus(kv.v);
        else if (/^(进展|说明|事实|progress|note)$/.test(k)) progress = kv.v.slice(0, 160);
      }
      if (!status && !progress) return null;
      return { kind: 'node', title, status, progress, raw: line };
    }
    if (kind === '伏笔') {
      const title = String(parts.shift() || '').trim();
      if (!title) return null;
      let status = '', detail = '';
      for (const p of parts) {
        const kv = weKV(p);
        if (!kv) {
          if (!detail) detail = p;
          continue;
        }
        const k = kv.k.replace(/\s+/g, '');
        if (/^(状态|status)$/.test(k)) status = bpNormFsStatus(kv.v);
        else if (/^(说明|内容|进展|detail|note)$/.test(k)) detail = kv.v.slice(0, 200);
      }
      if (!status && !detail) return null;
      return { kind: 'foreshadow', title, status, detail, raw: line };
    }
    return null;
  }
  function bpFindNodeByTitle(bp, title) {
    const t = String(title || '').trim();
    if (!t) return null;
    const act = bpActiveAct(bp);
    if (act) {
      const hit = (act.nodes || []).find((n) => n.title === t);
      if (hit) return { act, node: hit };
    }
    for (const a of (bp.acts || [])) {
      if (a.status === 'done') continue;
      if (act && a.id === act.id) continue;
      const hit = (a.nodes || []).find((n) => n.title === t);
      if (hit) return { act: a, node: hit };
    }
    return null;
  }
  function bpFindFsByTitle(bp, title) {
    const t = String(title || '').trim();
    if (!t) return null;
    return (bp.foreshadows || []).find((f) => f.title === t) || null;
  }
  function bpApplyAt(raw, layer) {
    const pp = bpAtParse(raw);
    if (!pp) return { applied: false, why: '无法解析 @ 节点 / @ 伏笔' };
    const bp = readBlueprint();
    const mkey = (layer && layer.mkey) ? String(layer.mkey) : '';
    const floor = (layer && layer.floor != null) ? String(layer.floor) : '';

    if (pp.kind === 'node') {
      const hit = bpFindNodeByTitle(bp, pp.title);
      if (!hit) return { applied: false, why: '未找到匹配的蓝图节点「' + pp.title + '」（核销不自动新建）' };
      const nd = hit.node;
      const nextStatus = pp.status || nd.status;
      const nextProg = pp.progress ? pp.progress : nd.progress;
      if (nextStatus === nd.status && nextProg === nd.progress) {
        return { applied: false, why: '状态无变化（忽略重复核销）' };
      }
      if (mkey && !bp.floorLog.some((x) => x.mkey === mkey && x.kind === 'node' && x.targetId === nd.id)) {
        bp.floorLog.push({
          mkey,
          floor,
          kind: 'node',
          targetId: nd.id,
          prev: { status: nd.status, progress: nd.progress, doneFloor: nd.doneFloor, doneMkey: nd.doneMkey },
          at: Date.now(),
        });
        if (bp.floorLog.length > BP_LOG_MAX) bp.floorLog = bp.floorLog.slice(-BP_LOG_MAX);
      }
      nd.status = nextStatus;
      nd.progress = nextProg;
      if (nextStatus === 'done') {
        if (floor) nd.doneFloor = floor;
        if (mkey) nd.doneMkey = mkey;
      }
      writeBlueprint(bp);
      return {
        applied: true,
        kind: 'node',
        brief: '节点「' + nd.title + '」→ ' + (BP_NODE_LABEL[nd.status] || nd.status) + (pp.progress ? ('（' + pp.progress.slice(0, 24) + '）') : ''),
      };
    }

    if (pp.kind === 'foreshadow') {
      const fs = bpFindFsByTitle(bp, pp.title);
      if (!fs) return { applied: false, why: '未找到匹配的伏笔「' + pp.title + '」（核销不自动新建）' };
      const nextStatus = pp.status || fs.status;
      const nextDetail = pp.detail ? pp.detail : fs.detail;
      if (nextStatus === fs.status && nextDetail === fs.detail) {
        return { applied: false, why: '状态无变化（忽略重复核销）' };
      }
      if (mkey && !bp.floorLog.some((x) => x.mkey === mkey && x.kind === 'foreshadow' && x.targetId === fs.id)) {
        bp.floorLog.push({
          mkey,
          floor,
          kind: 'foreshadow',
          targetId: fs.id,
          prev: {
            status: fs.status,
            detail: fs.detail,
            plantFloor: fs.plantFloor,
            plantMkey: fs.plantMkey,
            resolveFloor: fs.resolveFloor,
            resolveMkey: fs.resolveMkey,
          },
          at: Date.now(),
        });
        if (bp.floorLog.length > BP_LOG_MAX) bp.floorLog = bp.floorLog.slice(-BP_LOG_MAX);
      }
      fs.status = nextStatus;
      fs.detail = nextDetail;
      if (nextStatus === 'planted' && !fs.plantFloor) {
        if (floor) fs.plantFloor = floor;
        if (mkey) fs.plantMkey = mkey;
      }
      if (nextStatus === 'resolved') {
        if (floor) fs.resolveFloor = floor;
        if (mkey) fs.resolveMkey = mkey;
      }
      writeBlueprint(bp);
      return {
        applied: true,
        kind: 'foreshadow',
        brief: '伏笔「' + fs.title + '」→ ' + (BP_FS_LABEL[fs.status] || fs.status),
      };
    }
    return { applied: false, why: '不支持的核销类型' };
  }
  function bpRollbackLogEntries(bp, isHit) {
    const log = Array.isArray(bp.floorLog) ? bp.floorLog : [];
    let ch = false;
    for (let i = log.length - 1; i >= 0; i--) {
      const en = log[i];
      if (!en || !isHit(en)) continue;
      if (en.kind === 'node') {
        for (const a of (bp.acts || [])) {
          const nd = (a.nodes || []).find((n) => n.id === en.targetId);
          if (nd && en.prev) {
            if (en.prev.status != null) nd.status = en.prev.status;
            if (en.prev.progress != null) nd.progress = en.prev.progress;
            if (en.prev.doneFloor != null) nd.doneFloor = en.prev.doneFloor;
            if (en.prev.doneMkey != null) nd.doneMkey = en.prev.doneMkey;
            ch = true;
            break;
          }
        }
      } else if (en.kind === 'foreshadow') {
        const fs = (bp.foreshadows || []).find((f) => f.id === en.targetId);
        if (fs && en.prev) {
          if (en.prev.status != null) fs.status = en.prev.status;
          if (en.prev.detail != null) fs.detail = en.prev.detail;
          if (en.prev.plantFloor != null) fs.plantFloor = en.prev.plantFloor;
          if (en.prev.plantMkey != null) fs.plantMkey = en.prev.plantMkey;
          if (en.prev.resolveFloor != null) fs.resolveFloor = en.prev.resolveFloor;
          if (en.prev.resolveMkey != null) fs.resolveMkey = en.prev.resolveMkey;
          ch = true;
        }
      }
      log.splice(i, 1);
      ch = true;
    }
    bp.floorLog = log;
    return ch;
  }
  function bpDropFloorKeys(keys) {
    const kill = {};
    for (const k of (Array.isArray(keys) ? keys : [keys])) if (k) kill[String(k)] = 1;
    if (!Object.keys(kill).length) return 0;
    const bp = readBlueprint();
    if (!bp.floorLog.length) return 0;
    const before = bp.floorLog.length;
    const ch = bpRollbackLogEntries(bp, (en) => !!kill[String(en.mkey || '')]);
    if (ch) writeBlueprint(bp);
    return before - bp.floorLog.length;
  }
  function bpPruneDeadFloors() {
    const bp = readBlueprint();
    if (!bp.floorLog.length) return 0;
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const alive = {};
    for (const m of arr) if (m && !m.is_user) alive[weKey(m)] = 1;
    const before = bp.floorLog.length;
    const ch = bpRollbackLogEntries(bp, (en) => !!en.mkey && !alive[String(en.mkey)]);
    if (ch) writeBlueprint(bp);
    return before - bp.floorLog.length;
  }
  function bpMgrVerifyContextText() {
    const bp = readBlueprint();
    const act = bpActiveAct(bp);
    const nodes = act ? (act.nodes || []).filter((n) => n.status === 'pending' || n.status === 'active') : [];
    const fsList = (bp.foreshadows || []).filter((f) => f.status === 'unplanted' || f.status === 'planted');
    if (!nodes.length && !fsList.length) return '';
    const lines = [];
    if (nodes.length && act) {
      lines.push('待核销节点（当前幕：' + act.title + '）：');
      for (const n of nodes.slice(0, 12)) {
        lines.push('- 节点｜' + n.title + '｜' + (BP_NODE_LABEL[n.status] || n.status) + (n.onstage ? ('｜' + n.onstage) : '') + (n.progress ? ('｜进展:' + n.progress) : ''));
      }
    }
    if (fsList.length) {
      lines.push('待核销伏笔：');
      for (const f of fsList.slice(0, 16)) {
        lines.push('- 伏笔｜' + f.title + '｜' + (BP_FS_LABEL[f.status] || f.status) + (f.detail ? ('｜' + f.detail) : ''));
      }
    }
    return lines.join('\n');
  }

  /* ---- 编剧共创协议纯函数：<blueprint_edit> 与 <next_edit> ---- */
  function bpParseEditLine(raw) {
    const line = String(raw == null ? '' : raw).trim();
    if (!line) return null;
    const m = line.match(/^([+~\-＋～－])\s*(总纲|幕|节点|伏笔|归档)\s*[｜|丨∣¦│‖]\s*(.+)$/);
    if (!m) return null;
    const sym = (m[1] === '+' || m[1] === '＋') ? '+' : ((m[1] === '-' || m[1] === '－') ? '-' : '~');
    const target = m[2];
    const parts = String(m[3] || '').split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => String(x || '').trim()).filter(Boolean);
    if (!parts.length) return null;
    const fields = {};
    const free = [];
    for (const p of parts) {
      const kv = weKV(p);
      if (kv) {
        const k = kv.k.replace(/\s+/g, '');
        fields[k] = kv.v;
      } else {
        free.push(p);
      }
    }
    if (target === '总纲') {
      return { sym: '~', target: 'premise', fields, raw: line };
    }
    if (target === '幕') {
      const title = free[0] || fields['标题'] || fields['名称'] || '';
      if (!title) return null;
      return { sym, target: 'act', title, fields, raw: line };
    }
    if (target === '节点') {
      let actTitle = '', title = '';
      if (sym === '+' && free.length >= 2) { actTitle = free[0]; title = free[1]; }
      else { actTitle = fields['幕'] || ''; title = free[0] || fields['标题'] || fields['名称'] || ''; }
      if (!title) return null;
      return { sym, target: 'node', actTitle, title, fields, raw: line };
    }
    if (target === '伏笔') {
      const title = free[0] || fields['标题'] || fields['名称'] || '';
      if (!title) return null;
      return { sym, target: 'foreshadow', title, fields, raw: line };
    }
    if (target === '归档') {
      const title = free[0] || fields['标题'] || fields['名称'] || '';
      if (!title) return null;
      return { sym, target: 'volume', title, fields, raw: line };
    }
    return null;
  }
  function bpPremiseFieldMap(fields) {
    const out = {};
    if (fields['想法'] != null || fields['idea'] != null) out.idea = String(fields['想法'] != null ? fields['想法'] : fields['idea']).trim().slice(0, 500);
    if (fields['大纲'] != null || fields['outline'] != null) out.outline = String(fields['大纲'] != null ? fields['大纲'] : fields['outline']).trim().slice(0, 800);
    if (fields['基调'] != null || fields['tone'] != null) out.tone = String(fields['基调'] != null ? fields['基调'] : fields['tone']).trim().slice(0, 120);
    if (fields['真相'] != null || fields['secret'] != null) out.secret = String(fields['真相'] != null ? fields['真相'] : fields['secret']).trim().slice(0, 600);
    return out;
  }
  function bpFilterEditOp(op, perm, bp) {
    if (!op) return '无法解析蓝图编辑行';
    if (perm === 'read') return '当前处于「仅讨论」模式，已拦截蓝图提案';
    const b = bp || bpEmpty();
    if (perm === 'create') {
      if (op.target === 'premise') {
        const pm = bpPremiseFieldMap(op.fields || {});
        const cur = b.premise || {};
        const blockedKeys = Object.keys(pm).filter((k) => pm[k] && String(cur[k] || '').trim());
        const allowedKeys = Object.keys(pm).filter((k) => pm[k] && !String(cur[k] || '').trim());
        if (!allowedKeys.length && blockedKeys.length) {
          return '当前处于「创作草案」模式，总纲字段已有内容，禁止覆盖（请切至「编辑修订」）';
        }
        return '';
      }
      if (op.sym !== '+') {
        return '当前处于「创作草案」模式，仅允许新增蓝图条目，已拦截修改/删除';
      }
      if (op.target === 'act' && (b.acts || []).some((a) => a.title === op.title)) {
        return '幕「' + op.title + '」已存在，创作模式禁止同名覆盖';
      }
      if (op.target === 'node') {
        const targetAct = op.actTitle ? (b.acts || []).find((a) => a.title === op.actTitle) : bpActiveAct(b);
        if (targetAct && (targetAct.nodes || []).some((n) => n.title === op.title)) {
          return '节点「' + op.title + '」已存在，创作模式禁止同名覆盖';
        }
      }
      if (op.target === 'foreshadow' && (b.foreshadows || []).some((f) => f.title === op.title)) {
        return '伏笔「' + op.title + '」已存在，创作模式禁止同名覆盖';
      }
      if (op.target === 'volume' && (b.volumes || []).some((v) => v.title === op.title)) {
        return '归档卷「' + op.title + '」已存在，创作模式禁止同名覆盖';
      }
    }
    return '';
  }
  function bpApplyEditOps(bp, ops, perm) {
    const work = bpNorm(JSON.parse(JSON.stringify(bp || bpEmpty())));
    const beforeSig = bpStable(work);
    const statuses = [];
    const diffSummary = [];

    for (const op of (ops || [])) {
      const fWhy = bpFilterEditOp(op, perm, work);
      if (fWhy) {
        statuses.push({ op, ok: false, why: fWhy });
        continue;
      }
      const f = op.fields || {};
      if (op.target === 'premise') {
        const pm = bpPremiseFieldMap(f);
        const appliedLabels = [];
        for (const [k, v] of Object.entries(pm)) {
          if (!v) continue;
          if (perm === 'create' && String(work.premise[k] || '').trim()) continue;
          if (work.premise[k] === v) continue;
          work.premise[k] = v;
          const lbl = k === 'secret' ? '真相 [幕后真相·不注入主AI]' : (k === 'idea' ? '想法' : (k === 'outline' ? '大纲' : '基调'));
          appliedLabels.push(lbl);
        }
        if (!appliedLabels.length) {
          statuses.push({ op, ok: false, why: '总纲无实质改动' });
        } else {
          const msg = '更新总纲（' + appliedLabels.join(' / ') + '）';
          statuses.push({ op, ok: true, label: msg });
          diffSummary.push(msg);
        }
        continue;
      }

      if (op.target === 'act') {
        if (op.sym === '+') {
          if (work.acts.length >= BP_MAX_ACTS) { statuses.push({ op, ok: false, why: '已达幕数上限 ' + BP_MAX_ACTS }); continue; }
          if (work.acts.some((a) => a.title === op.title)) { statuses.push({ op, ok: false, why: '幕「' + op.title + '」已存在' }); continue; }
          const a = bpNormAct({
            id: bpNewId('act'),
            title: op.title,
            goal: f['目标'] || f['goal'] || '',
            status: f['状态'] ? bpNormActStatus(f['状态']) : (work.acts.length === 0 ? 'active' : 'planned'),
            nodes: [],
          });
          work.acts.push(a);
          if (bpNormBool(f['当前'], false) || !work.activeActId) work.activeActId = a.id;
          const msg = '＋ 幕「' + a.title + '」' + (a.goal ? ('｜' + a.goal.slice(0, 32)) : '');
          statuses.push({ op, ok: true, label: msg });
          diffSummary.push(msg);
        } else if (op.sym === '~') {
          const a = work.acts.find((x) => x.title === op.title);
          if (!a) { statuses.push({ op, ok: false, why: '未找到幕「' + op.title + '」' }); continue; }
          if (f['改名']) a.title = String(f['改名']).trim().slice(0, 60) || a.title;
          if (f['目标'] != null || f['goal'] != null) a.goal = String(f['目标'] != null ? f['目标'] : f['goal']).trim().slice(0, 200);
          if (f['状态'] != null || f['status'] != null) a.status = bpNormActStatus(f['状态'] != null ? f['状态'] : f['status']);
          if (bpNormBool(f['当前'], false)) work.activeActId = a.id;
          const msg = '～ 幕「' + a.title + '」';
          statuses.push({ op, ok: true, label: msg });
          diffSummary.push(msg);
        } else if (op.sym === '-') {
          const idx = work.acts.findIndex((x) => x.title === op.title);
          if (idx < 0) { statuses.push({ op, ok: false, why: '未找到幕「' + op.title + '」' }); continue; }
          work.acts.splice(idx, 1);
          const msg = '－ 幕「' + op.title + '」';
          statuses.push({ op, ok: true, label: msg });
          diffSummary.push(msg);
        }
        continue;
      }

      if (op.target === 'node') {
        if (op.sym === '+') {
          let act = op.actTitle ? work.acts.find((a) => a.title === op.actTitle) : bpActiveAct(work);
          if (!act && op.actTitle) {
            if (work.acts.length >= BP_MAX_ACTS) { statuses.push({ op, ok: false, why: '已达幕数上限' }); continue; }
            act = bpNormAct({ id: bpNewId('act'), title: op.actTitle, status: work.acts.length === 0 ? 'active' : 'planned', nodes: [] });
            work.acts.push(act);
            if (!work.activeActId) work.activeActId = act.id;
          }
          if (!act) {
            act = bpNormAct({ id: bpNewId('act'), title: '第一幕', status: 'active', nodes: [] });
            work.acts.push(act);
            work.activeActId = act.id;
          }
          if (act.nodes.length >= BP_MAX_NODES) { statuses.push({ op, ok: false, why: '该幕已达节点上限 ' + BP_MAX_NODES }); continue; }
          if (act.nodes.some((n) => n.title === op.title)) { statuses.push({ op, ok: false, why: '节点「' + op.title + '」已存在' }); continue; }
          const nd = bpNormNode({
            id: bpNewId('nd'),
            title: op.title,
            status: f['状态'] ? bpNormNodeStatus(f['状态']) : 'pending',
            trigger: f['触发'] || f['触发词'] || f['trigger'] || '',
            onstage: f['台前'] || f['内容'] || f['onstage'] || '',
            secret: f['真相'] || f['secret'] || '',
            progress: f['进展'] || f['progress'] || '',
            pin: bpNormBool(f['钉选'], false),
          });
          act.nodes.push(nd);
          const msg = '＋ 节点「' + nd.title + '」（' + act.title + '）' + (nd.secret ? ' [含幕后真相·不注入主AI]' : '');
          statuses.push({ op, ok: true, label: msg, hasSecret: !!nd.secret });
          diffSummary.push(msg);
        } else if (op.sym === '~') {
          let hit = null;
          for (const a of work.acts) {
            if (op.actTitle && a.title !== op.actTitle) continue;
            const nd = a.nodes.find((n) => n.title === op.title);
            if (nd) { hit = { act: a, node: nd }; break; }
          }
          if (!hit) { statuses.push({ op, ok: false, why: '未找到节点「' + op.title + '」' }); continue; }
          const nd = hit.node;
          if (f['改名']) nd.title = String(f['改名']).trim().slice(0, 50) || nd.title;
          if (f['状态'] != null || f['status'] != null) nd.status = bpNormNodeStatus(f['状态'] != null ? f['状态'] : f['status']);
          if (f['触发'] != null || f['触发词'] != null || f['trigger'] != null) nd.trigger = bpSplitList(f['触发'] != null ? f['触发'] : (f['触发词'] != null ? f['触发词'] : f['trigger']), 8);
          if (f['台前'] != null || f['内容'] != null || f['onstage'] != null) nd.onstage = String(f['台前'] != null ? f['台前'] : (f['内容'] != null ? f['内容'] : f['onstage'])).trim().slice(0, 200);
          if (f['真相'] != null || f['secret'] != null) nd.secret = String(f['真相'] != null ? f['真相'] : f['secret']).trim().slice(0, 240);
          if (f['进展'] != null || f['progress'] != null) nd.progress = String(f['进展'] != null ? f['进展'] : f['progress']).trim().slice(0, 160);
          if (f['钉选'] != null) nd.pin = bpNormBool(f['钉选'], nd.pin);
          const hasSec = f['真相'] != null || f['secret'] != null;
          const msg = '～ 节点「' + nd.title + '」' + (hasSec ? ' [含幕后真相·不注入主AI]' : '');
          statuses.push({ op, ok: true, label: msg, hasSecret: hasSec });
          diffSummary.push(msg);
        } else if (op.sym === '-') {
          let removed = false;
          for (const a of work.acts) {
            if (op.actTitle && a.title !== op.actTitle) continue;
            const idx = a.nodes.findIndex((n) => n.title === op.title);
            if (idx >= 0) { a.nodes.splice(idx, 1); removed = true; break; }
          }
          if (!removed) { statuses.push({ op, ok: false, why: '未找到节点「' + op.title + '」' }); continue; }
          const msg = '－ 节点「' + op.title + '」';
          statuses.push({ op, ok: true, label: msg });
          diffSummary.push(msg);
        }
        continue;
      }

      if (op.target === 'foreshadow') {
        if (op.sym === '+') {
          if (work.foreshadows.length >= BP_MAX_FORESHADOWS) { statuses.push({ op, ok: false, why: '已达伏笔上限 ' + BP_MAX_FORESHADOWS }); continue; }
          if (work.foreshadows.some((x) => x.title === op.title)) { statuses.push({ op, ok: false, why: '伏笔「' + op.title + '」已存在' }); continue; }
          const fs = bpNormFs({
            id: bpNewId('fs'),
            title: op.title,
            detail: f['内容'] || f['说明'] || f['detail'] || '',
            secret: f['真相'] || f['secret'] || '',
            trigger: f['触发'] || f['触发词'] || f['trigger'] || '',
            status: f['状态'] ? bpNormFsStatus(f['状态']) : 'unplanted',
            pin: bpNormBool(f['钉选'], false),
          });
          work.foreshadows.push(fs);
          const msg = '＋ 伏笔「' + fs.title + '」' + (fs.secret ? ' [含幕后真相·不注入主AI]' : '');
          statuses.push({ op, ok: true, label: msg, hasSecret: !!fs.secret });
          diffSummary.push(msg);
        } else if (op.sym === '~') {
          const fs = work.foreshadows.find((x) => x.title === op.title);
          if (!fs) { statuses.push({ op, ok: false, why: '未找到伏笔「' + op.title + '」' }); continue; }
          if (f['改名']) fs.title = String(f['改名']).trim().slice(0, 50) || fs.title;
          if (f['内容'] != null || f['说明'] != null || f['detail'] != null) fs.detail = String(f['内容'] != null ? f['内容'] : (f['说明'] != null ? f['说明'] : f['detail'])).trim().slice(0, 200);
          if (f['真相'] != null || f['secret'] != null) fs.secret = String(f['真相'] != null ? f['真相'] : f['secret']).trim().slice(0, 200);
          if (f['触发'] != null || f['触发词'] != null || f['trigger'] != null) fs.trigger = bpSplitList(f['触发'] != null ? f['触发'] : (f['触发词'] != null ? f['触发词'] : f['trigger']), 8);
          if (f['状态'] != null || f['status'] != null) fs.status = bpNormFsStatus(f['状态'] != null ? f['状态'] : f['status']);
          if (f['钉选'] != null) fs.pin = bpNormBool(f['钉选'], fs.pin);
          const hasSec = f['真相'] != null || f['secret'] != null;
          const msg = '～ 伏笔「' + fs.title + '」' + (hasSec ? ' [含幕后真相·不注入主AI]' : '');
          statuses.push({ op, ok: true, label: msg, hasSecret: hasSec });
          diffSummary.push(msg);
        } else if (op.sym === '-') {
          const idx = work.foreshadows.findIndex((x) => x.title === op.title);
          if (idx < 0) { statuses.push({ op, ok: false, why: '未找到伏笔「' + op.title + '」' }); continue; }
          work.foreshadows.splice(idx, 1);
          const msg = '－ 伏笔「' + op.title + '」';
          statuses.push({ op, ok: true, label: msg });
          diffSummary.push(msg);
        }
        continue;
      }

      if (op.target === 'volume') {
        if (op.sym === '+') {
          if (work.volumes.length >= BP_MAX_VOLUMES) { statuses.push({ op, ok: false, why: '已达归档卷上限 ' + BP_MAX_VOLUMES }); continue; }
          if (work.volumes.some((x) => x.title === op.title)) { statuses.push({ op, ok: false, why: '归档卷「' + op.title + '」已存在' }); continue; }
          const rng = String(f['范围'] || '').split(/[-–~～]/);
          const vol = bpNormVol({
            id: bpNewId('vol'),
            title: op.title,
            fromFloor: f['起楼'] || (rng[0] ? rng[0].trim() : ''),
            toFloor: f['止楼'] || (rng[1] ? rng[1].trim() : ''),
            keywords: f['关键词'] || f['触发'] || f['keywords'] || '',
            summary: f['摘要'] || f['内容'] || f['summary'] || '',
            pin: bpNormBool(f['钉选'], false),
            at: Date.now(),
          });
          if (!vol || !vol.summary) { statuses.push({ op, ok: false, why: '归档卷缺少摘要内容' }); continue; }
          work.volumes.push(vol);
          const msg = '＋ 归档卷「' + vol.title + '」';
          statuses.push({ op, ok: true, label: msg });
          diffSummary.push(msg);
        } else if (op.sym === '~') {
          const vol = work.volumes.find((x) => x.title === op.title);
          if (!vol) { statuses.push({ op, ok: false, why: '未找到归档卷「' + op.title + '」' }); continue; }
          if (f['改名']) vol.title = String(f['改名']).trim().slice(0, 60) || vol.title;
          if (f['范围'] != null) {
            const rng = String(f['范围']).split(/[-–~～]/);
            vol.fromFloor = rng[0] ? rng[0].trim().slice(0, 16) : '';
            vol.toFloor = rng[1] ? rng[1].trim().slice(0, 16) : '';
          }
          if (f['关键词'] != null || f['触发'] != null) vol.keywords = bpSplitList(f['关键词'] != null ? f['关键词'] : f['触发'], 10);
          if (f['摘要'] != null || f['内容'] != null) vol.summary = String(f['摘要'] != null ? f['摘要'] : f['内容']).trim().slice(0, 500);
          if (f['钉选'] != null) vol.pin = bpNormBool(f['钉选'], vol.pin);
          const msg = '～ 归档卷「' + vol.title + '」';
          statuses.push({ op, ok: true, label: msg });
          diffSummary.push(msg);
        } else if (op.sym === '-') {
          const idx = work.volumes.findIndex((x) => x.title === op.title);
          if (idx < 0) { statuses.push({ op, ok: false, why: '未找到归档卷「' + op.title + '」' }); continue; }
          work.volumes.splice(idx, 1);
          const msg = '－ 归档卷「' + op.title + '」';
          statuses.push({ op, ok: true, label: msg });
          diffSummary.push(msg);
        }
      }
    }

    const nextBp = bpNorm(work);
    const changed = bpStable(nextBp) !== beforeSig;
    return { nextBp, statuses, changed, diffSummary };
  }
  function bpParseNextBlock(body) {
    const raw = String(body == null ? '' : body).trim();
    if (!raw) return null;
    let mode = 'replace';
    const beats = [];
    for (const lnRaw of raw.split(/\r?\n/)) {
      const ln = String(lnRaw || '').trim();
      if (!ln) continue;
      const modeM = ln.match(/^模式\s*[:：]\s*(追加|替换|append|replace)$/i);
      if (modeM) {
        mode = /^(追加|append)$/i.test(modeM[1]) ? 'append' : 'replace';
        continue;
      }
      const beatM = ln.match(/^[+＋]\s*节拍\s*[｜|丨∣¦│‖]\s*(.+)$/);
      if (beatM) {
        const parts = beatM[1].split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => x.trim()).filter(Boolean);
        let ty = '动作', who = '', text = '';
        const free = [];
        for (const p of parts) {
          const kv = weKV(p);
          if (kv) {
            const k = kv.k.replace(/\s+/g, '');
            if (/^(类型|type)$/.test(k)) ty = kv.v;
            else if (/^(角色|人物|who|actor)$/.test(k)) who = kv.v.slice(0, 24);
            else if (/^(内容|text|节拍)$/.test(k)) text = kv.v;
            else free.push(p);
          } else free.push(p);
        }
        if (!text && free.length) text = free.join(' ');
        if (!text) continue;
        const type = NEXT_BEAT_TYPES.indexOf(ty) >= 0 ? ty : '动作';
        beats.push({ id: newId(), type, who, text: text.slice(0, NEXT_BEAT_TEXT_MAX) });
      } else {
        const numM = ln.match(/^\d+[.、)）]\s*【([^】]+)】\s*(.+)$/);
        if (numM) {
          const tagParts = numM[1].split(/\s*[·・\/]\s*/).map((x) => x.trim()).filter(Boolean);
          let who = '', ty = '动作';
          if (tagParts.length >= 2) { who = tagParts[0].slice(0, 24); ty = tagParts[1]; }
          else if (tagParts.length === 1) {
            if (NEXT_BEAT_TYPES.indexOf(tagParts[0]) >= 0) ty = tagParts[0];
            else who = tagParts[0].slice(0, 24);
          }
          const type = NEXT_BEAT_TYPES.indexOf(ty) >= 0 ? ty : '动作';
          const text = String(numM[2] || '').trim().slice(0, NEXT_BEAT_TEXT_MAX);
          if (text) beats.push({ id: newId(), type, who, text });
        } else {
          const stripped = ln.replace(/^[+＋\-•·*]\s*/, '').replace(/^\d+[.、)）]\s*/, '').trim();
          if (stripped) beats.push({ id: newId(), type: '整段', who: '', text: stripped.slice(0, NEXT_BEAT_TEXT_MAX) });
        }
      }
      if (beats.length >= NEXT_BEAT_MAX) break;
    }
    if (!beats.length) return null;
    return { mode, beats };
  }

  /* ---- 分卷归档与一键直落/助手拆拍 ---- */
  function bpBuildArchiveDraft() {
    const bp = readBlueprint();
    const act = bpActiveAct(bp);
    const st = readStory();
    const sums = Array.isArray(st.summaries) ? st.summaries : [];
    const latestSum = sums.length ? sums[sums.length - 1] : null;
    const kwSet = [];
    if (act) {
      for (const nd of (act.nodes || [])) {
        for (const tr of (nd.trigger || [])) if (kwSet.indexOf(tr) < 0) kwSet.push(tr);
      }
    }
    try {
      const scNames = storySceneNames(readBase(), (st.scene && st.scene.present) || []);
      for (const nm of (scNames || [])) if (nm && kwSet.indexOf(nm) < 0) kwSet.push(nm);
    } catch (e) {}
    return {
      title: act ? act.title : ('第 ' + (bp.volumes.length + 1) + ' 卷'),
      actId: act ? act.id : '',
      fromFloor: latestSum ? String(latestSum.fromFloor || latestSum.from || '') : '',
      toFloor: latestSum ? String(latestSum.toFloor || latestSum.to || '') : '',
      summary: latestSum ? String(latestSum.text || '').trim().slice(0, 500) : '',
      keywords: kwSet.slice(0, 10).join(', '),
      clearSummary: true,
      finishAct: !!act,
    };
  }
  function bpArchiveVolume(opts) {
    opts = opts || {};
    const summary = String(opts.summary == null ? '' : opts.summary).trim().slice(0, 500);
    if (!summary) return { ok: false, why: '归档摘要不能为空' };
    const bp = readBlueprint();
    if (bp.volumes.length >= BP_MAX_VOLUMES) return { ok: false, why: '已达归档卷上限 ' + BP_MAX_VOLUMES };
    const vol = bpNormVol({
      id: bpNewId('vol'),
      title: String(opts.title || '').trim() || ('第 ' + (bp.volumes.length + 1) + ' 卷'),
      actId: String(opts.actId || ''),
      fromFloor: String(opts.fromFloor || ''),
      toFloor: String(opts.toFloor || ''),
      summary,
      keywords: opts.keywords || '',
      pin: !!opts.pin,
      at: Date.now(),
    });
    bp.volumes.push(vol);
    if (opts.finishAct && opts.actId) {
      const act = bp.acts.find((a) => a.id === opts.actId);
      if (act) act.status = 'done';
      const nextAct = bp.acts.find((a) => a.status !== 'done');
      if (nextAct) {
        bp.activeActId = nextAct.id;
        if (nextAct.status === 'planned') nextAct.status = 'active';
      } else {
        bp.activeActId = '';
      }
    }
    writeBlueprint(bp);
    if (opts.clearSummary) {
      const st = readStory();
      st.summaries = [];
      writeStory(st);
    }
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    return { ok: true, volume: vol };
  }
  function bpDropToNext(kind, id) {
    const bp = readBlueprint();
    let text = '';
    if (kind === 'node') {
      for (const a of bp.acts) {
        const nd = a.nodes.find((n) => n.id === id);
        if (nd) { text = nd.onstage || nd.title; break; }
      }
    } else if (kind === 'foreshadow') {
      const fs = bp.foreshadows.find((f) => f.id === id);
      if (fs) text = fs.detail || fs.title;
    }
    text = String(text || '').trim().slice(0, NEXT_BEAT_TEXT_MAX);
    if (!text) return { ok: false, why: '未找到对应节点或伏笔' };
    const st = readStory();
    const beats = Array.isArray(st.next.beats) ? st.next.beats.slice() : [];
    if (beats.length >= NEXT_BEAT_MAX) return { ok: false, why: '下一步剧情已达 ' + NEXT_BEAT_MAX + ' 拍上限' };
    beats.push({ id: newId(), type: '整段', who: '', text });
    st.next = { text: storyNextTextOf(beats), beats, keep: !!st.next.keep, at: Date.now() };
    writeStory(st);
    UI.nextDraft = null;
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    try { toast('success', '已落入下一步剧情，可微调后发送'); } catch (e) {}
    return { ok: true, text, count: beats.length };
  }
  function bpSplitWithAssist(kind, id) {
    const bp = readBlueprint();
    let prompt = '';
    if (kind === 'node') {
      let hit = null;
      for (const a of bp.acts) {
        const nd = a.nodes.find((n) => n.id === id);
        if (nd) { hit = { act: a, nd }; break; }
      }
      if (!hit) { toast('warning', '未找到该节点'); return; }
      const nd = hit.nd;
      prompt = '请把蓝图节点「' + nd.title + '」（所属幕：' + hit.act.title + '）拆成 2–4 条可直接放进「下一步剧情」的节拍草案（输出 <next_edit> 区块，模式:追加）。'
        + '\n台前提示：' + (nd.onstage || '（空）')
        + (nd.secret ? ('\n幕后真相（供你把握分寸，绝不要在节拍里提前剧透）：' + nd.secret) : '')
        + (nd.progress ? ('\n已发生进展：' + nd.progress) : '');
    } else if (kind === 'foreshadow') {
      const fs = bp.foreshadows.find((f) => f.id === id);
      if (!fs) { toast('warning', '未找到该伏笔'); return; }
      prompt = '请结合当前场景，把伏笔「' + fs.title + '」拆成 2–3 条自然埋设或推进的节拍草案（输出 <next_edit> 区块，模式:追加）。'
        + '\n伏笔说明：' + (fs.detail || '（空）')
        + (fs.secret ? ('\n预定回收真相（供你把握分寸，绝不要提前揭晓）：' + fs.secret) : '');
    }
    if (!prompt) return;
    if (typeof openAssistSheet === 'function') {
      openAssistSheet('story', { prefill: prompt, autoSend: false });
    }
  }

  /* ---- 剧情页长篇蓝图工作台 UI（使用 .sjda-bpbox，严禁 .sjda-pfcard） ---- */
  function bpStoryBarHtml(base) {
    void base;
    if (isLegacyChat()) return '';
    const bp = readBlueprint();
    const act = bpActiveAct(bp);
    const totalNodes = act ? act.nodes.length : 0;
    const doneNodes = act ? act.nodes.filter((n) => n.status === 'done').length : 0;
    const openFs = bp.foreshadows.filter((f) => f.status === 'unplanted' || f.status === 'planted').length;
    const open = !!UI.bpOpen;
    const tab = UI.bpTab || 'acts';
    const reveal = UI.bpReveal || {};

    let h = '<div class="sjda-bpbox" data-sjda-bpbox="1">'
      + '<div class="sjda-bptop">'
      + '<div class="sjda-bptop-l">'
      + '<span class="sjda-bptitle">长篇蓝图</span>'
      + (act ? ('<span class="sjda-bpbadge">' + esc(act.title) + '</span>') : '<span class="sjda-bpbadge is-dim">未建幕</span>')
      + '<span class="sjda-bpstat">节点 ' + doneNodes + '/' + totalNodes + '</span>'
      + '<span class="sjda-bpstat">伏笔 ' + openFs + '</span>'
      + '<span class="sjda-bpstat">卷档 ' + bp.volumes.length + '</span>'
      + '</div>'
      + '<div class="sjda-bptop-r">'
      + '<label class="sjda-bpchk" title="控制是否按触发词/钉选向主 AI 软注入蓝图"><input type="checkbox" data-sjda-bpenable="1"' + (bp.enabled ? ' checked' : '') + '><span>注入</span></label>'
      + '<button class="sjda-mini" data-sjda-bptoggle="1">' + (open ? '收起' : '展开') + '</button>'
      + '<button class="sjda-mini" data-sjda-assist="story">编剧共创</button>'
      + '<button class="sjda-mini" data-sjda-bparchive="1">收束本卷</button>'
      + '</div></div>';

    if (!open) return h + '</div>';

    h += '<div class="sjda-bptabs">'
      + [['acts', '分幕与节点'], ['fs', '伏笔台账'], ['vol', '分卷归档'], ['premise', '总纲与想法']].map(([k, lbl]) =>
          '<button class="sjda-bptab' + (tab === k ? ' is-on' : '') + '" data-sjda-bptab="' + k + '">' + esc(lbl) + '</button>'
        ).join('')
      + '</div><div class="sjda-bpbody">';

    if (tab === 'premise') {
      const revP = !!reveal['premise'];
      h += '<div class="sjda-bpfield"><label>简单想法 / 灵感种子</label>'
        + '<textarea class="sjda-textarea" rows="2" data-sjda-bppremise="idea" placeholder="写一两句你想演的故事走向，点下方让编剧帮你起草大纲…">' + esc(bp.premise.idea) + '</textarea>'
        + '<div class="sjda-bpactrow"><button class="sjda-btn sjda-btn-primary sjda-btn-sm" data-sjda-bppremisedraft="1">让编剧起草大纲</button></div></div>'
        + '<div class="sjda-bpfield"><label>全篇总纲骨架</label>'
        + '<textarea class="sjda-textarea" rows="3" data-sjda-bppremise="outline" placeholder="全篇主要脉络（仅作作者与编剧参考，不整段灌给主 AI）">' + esc(bp.premise.outline) + '</textarea></div>'
        + '<div class="sjda-bpfield"><label>基调与禁忌</label>'
        + '<input class="sjda-input" data-sjda-bppremise="tone" placeholder="例如：克制悬疑、慢热群像、严禁突兀反转" value="' + esc(bp.premise.tone) + '"></div>'
        + '<div class="sjda-bpfield"><div class="sjda-bprowhead"><label>全局幕后真相（永不注入主 AI）</label>'
        + '<button class="sjda-mini" data-sjda-bpreveal="premise">' + (revP ? '隐藏真相' : '👁 查看/编辑真相') + '</button></div>'
        + (revP ? ('<textarea class="sjda-textarea" rows="2" data-sjda-bppremise="secret" placeholder="只有作者和副 API 编剧可见">' + esc(bp.premise.secret) + '</textarea>') : '<div class="sjda-bpsec-mask">已隐藏防剧透（物理隔离，永不进入主 AI 注入）</div>')
        + '</div>'
        + '<div class="sjda-bpactrow"><button class="sjda-btn sjda-btn-primary sjda-btn-sm" data-sjda-bppremisesave="1">保存总纲</button></div>';
    } else if (tab === 'acts') {
      const viewId = (UI.bpActView && bp.acts.some((a) => a.id === UI.bpActView)) ? UI.bpActView : (act ? act.id : (bp.acts[0] ? bp.acts[0].id : ''));
      const curAct = bp.acts.find((a) => a.id === viewId) || null;
      h += '<div class="sjda-bpactbar">'
        + '<select class="sjda-select sjda-bpactsel" data-sjda-bpactsel="1">'
        + (bp.acts.length
          ? bp.acts.map((a) => '<option value="' + esc(a.id) + '"' + (curAct && a.id === curAct.id ? ' selected' : '') + '>' + esc(a.title) + '（' + esc(BP_ACT_LABEL[a.status] || a.status) + (bp.activeActId === a.id ? '·当前' : '') + '）</option>').join('')
          : '<option value="">（尚未创建幕）</option>')
        + '</select>'
        + '<button class="sjda-mini" data-sjda-bpactnew="1">＋ 新建幕</button>'
        + (curAct ? ('<button class="sjda-mini" data-sjda-bpactedit="' + esc(curAct.id) + '">编辑幕</button>') : '')
        + (curAct && bp.activeActId !== curAct.id && curAct.status !== 'done' ? ('<button class="sjda-mini" data-sjda-bpactset="' + esc(curAct.id) + '">设为当前</button>') : '')
        + '</div>';
      if (curAct) {
        if (curAct.goal) h += '<div class="sjda-bpgoal">' + esc(curAct.goal) + '</div>';
        if (!curAct.nodes.length) {
          h += '<div class="sjda-bpempty">这一幕还没有里程碑节点。可手动添加，或点下方找编剧起草。</div>';
        } else {
          for (const nd of curAct.nodes) {
            const rk = 'nd:' + nd.id;
            const rev = !!reveal[rk];
            h += '<div class="sjda-bpcard is-' + esc(nd.status) + '" data-sjda-bpnodecard="' + esc(nd.id) + '">'
              + '<div class="sjda-bpcard-h">'
              + '<span class="sjda-bpst">' + esc(BP_NODE_LABEL[nd.status] || nd.status) + '</span>'
              + '<b class="sjda-bpctitle">' + esc(nd.title) + '</b>'
              + (nd.pin ? '<span class="sjda-bpbadge is-pin">钉选</span>' : '')
              + (nd.trigger.length ? ('<span class="sjda-bptags">' + nd.trigger.map((t) => '<span class="sjda-bptag">' + esc(t) + '</span>').join('') + '</span>') : '')
              + '</div>'
              + (nd.onstage ? ('<div class="sjda-bpcbody">' + esc(nd.onstage) + '</div>') : '')
              + (nd.progress ? ('<div class="sjda-bpcprog">进展：' + esc(nd.progress) + (nd.doneFloor ? ('（' + esc(nd.doneFloor) + '楼）') : '') + '</div>') : '')
              + (nd.secret && rev ? ('<div class="sjda-bpcsec">幕后真相：' + esc(nd.secret) + '</div>') : '')
              + '<div class="sjda-bpcops">'
              + '<button class="sjda-mini" data-sjda-bpnodepin="' + esc(curAct.id + ':' + nd.id) + '">' + (nd.pin ? '取消钉选' : '📌 钉选') + '</button>'
              + (nd.secret ? ('<button class="sjda-mini" data-sjda-bpreveal="' + esc(rk) + '">' + (rev ? '隐藏真相' : '👁 真相') + '</button>') : '')
              + '<button class="sjda-mini" data-sjda-bpdrop="node:' + esc(nd.id) + '">直落节拍</button>'
              + '<button class="sjda-mini" data-sjda-bpsplit="node:' + esc(nd.id) + '">助手拆拍</button>'
              + '<button class="sjda-mini" data-sjda-bpnodeedit="' + esc(curAct.id + ':' + nd.id) + '">编辑</button>'
              + '<button class="sjda-mini" data-sjda-bpnodestatus="' + esc(curAct.id + ':' + nd.id) + '">切换状态</button>'
              + '</div></div>';
          }
        }
        h += '<div class="sjda-bpactrow">'
          + '<button class="sjda-mini" data-sjda-bpnodeadd="' + esc(curAct.id) + '">＋ 新建节点</button>'
          + '<button class="sjda-mini" data-sjda-bpactdraft="' + esc(curAct.id) + '">找编剧调整本幕</button>'
          + '</div>';
      } else {
        h += '<div class="sjda-bpempty">还没有分幕。可以点「＋ 新建幕」，或切换到「总纲与想法」让编剧起草。</div>';
      }
    } else if (tab === 'fs') {
      if (!bp.foreshadows.length) {
        h += '<div class="sjda-bpempty">还没有伏笔记录。把想埋的长线线索记在这里，触发关键词时自动软唤醒。</div>';
      } else {
        const order = { planted: 0, unplanted: 1, resolved: 2, dropped: 3 };
        const sorted = bp.foreshadows.slice().sort((a, b) => (order[a.status] || 9) - (order[b.status] || 9));
        for (const fs of sorted) {
          const rk = 'fs:' + fs.id;
          const rev = !!reveal[rk];
          const fl = [fs.plantFloor ? ('埋:' + fs.plantFloor + '楼') : '', fs.resolveFloor ? ('收:' + fs.resolveFloor + '楼') : ''].filter(Boolean).join(' / ');
          h += '<div class="sjda-bpcard is-' + esc(fs.status) + '" data-sjda-bpfscard="' + esc(fs.id) + '">'
            + '<div class="sjda-bpcard-h">'
            + '<span class="sjda-bpst">' + esc(BP_FS_LABEL[fs.status] || fs.status) + '</span>'
            + '<b class="sjda-bpctitle">' + esc(fs.title) + '</b>'
            + (fs.pin ? '<span class="sjda-bpbadge is-pin">钉选</span>' : '')
            + (fl ? ('<span class="sjda-bpstat">' + esc(fl) + '</span>') : '')
            + (fs.trigger.length ? ('<span class="sjda-bptags">' + fs.trigger.map((t) => '<span class="sjda-bptag">' + esc(t) + '</span>').join('') + '</span>') : '')
            + '</div>'
            + (fs.detail ? ('<div class="sjda-bpcbody">' + esc(fs.detail) + '</div>') : '')
            + (fs.secret && rev ? ('<div class="sjda-bpcsec">幕后真相：' + esc(fs.secret) + '</div>') : '')
            + '<div class="sjda-bpcops">'
            + '<button class="sjda-mini" data-sjda-bpfspin="' + esc(fs.id) + '">' + (fs.pin ? '取消钉选' : '📌 钉选') + '</button>'
            + (fs.secret ? ('<button class="sjda-mini" data-sjda-bpreveal="' + esc(rk) + '">' + (rev ? '隐藏真相' : '👁 真相') + '</button>') : '')
            + '<button class="sjda-mini" data-sjda-bpdrop="foreshadow:' + esc(fs.id) + '">直落节拍</button>'
            + '<button class="sjda-mini" data-sjda-bpsplit="foreshadow:' + esc(fs.id) + '">助手拆拍</button>'
            + '<button class="sjda-mini" data-sjda-bpfsedit="' + esc(fs.id) + '">编辑</button>'
            + '<button class="sjda-mini" data-sjda-bpfsstatus="' + esc(fs.id) + '">切换状态</button>'
            + '</div></div>';
        }
      }
      h += '<div class="sjda-bpactrow"><button class="sjda-mini" data-sjda-bpfsadd="1">＋ 新建伏笔</button></div>';
    } else if (tab === 'vol') {
      h += '<div class="sjda-bpactrow" style="margin-top:0"><button class="sjda-btn sjda-btn-primary sjda-btn-sm" data-sjda-bparchive="1">📦 收束当前卷（归档大总结）</button></div>';
      if (!bp.volumes.length) {
        h += '<div class="sjda-bpempty">尚未归档历史卷。收束一卷时把大总结归档为可按关键词唤醒的历史卷，释放新卷 400 字额度。</div>';
      } else {
        for (const vol of bp.volumes) {
          const rng = (vol.fromFloor || vol.toFloor) ? ('第 ' + (vol.fromFloor || '?') + '–' + (vol.toFloor || '?') + ' 楼') : '';
          h += '<div class="sjda-bpcard" data-sjda-bpvolcard="' + esc(vol.id) + '">'
            + '<div class="sjda-bpcard-h">'
            + '<b class="sjda-bpctitle">' + esc(vol.title) + '</b>'
            + (rng ? ('<span class="sjda-bpstat">' + esc(rng) + '</span>') : '')
            + (vol.pin ? '<span class="sjda-bpbadge is-pin">钉选</span>' : '')
            + (vol.keywords.length ? ('<span class="sjda-bptags">' + vol.keywords.map((t) => '<span class="sjda-bptag">' + esc(t) + '</span>').join('') + '</span>') : '')
            + '</div>'
            + '<div class="sjda-bpcbody">' + esc(vol.summary) + '</div>'
            + '<div class="sjda-bpcops">'
            + '<button class="sjda-mini" data-sjda-bpvolpin="' + esc(vol.id) + '">' + (vol.pin ? '取消钉选' : '📌 钉选') + '</button>'
            + '<button class="sjda-mini" data-sjda-bpvoledit="' + esc(vol.id) + '">编辑</button>'
            + '<button class="sjda-mini" data-sjda-bpvoldel="' + esc(vol.id) + '">删除</button>'
            + '</div></div>';
        }
      }
    }
    h += '</div></div>';
    return h;
  }

  /* ---- 编辑浮层（幕 / 节点 / 伏笔 / 分卷归档） ---- */
  function bpOpenActSheet(actId) {
    const bp = readBlueprint();
    const cur = actId ? bp.acts.find((a) => a.id === actId) : null;
    const isNew = !cur;
    openSheet({
      title: isNew ? '新建幕' : '编辑幕',
      body: '<div class="sjda-bpfield"><label>幕标题</label><input class="sjda-input" id="sjda-bpa-title" value="' + esc(cur ? cur.title : '') + '" placeholder="如：第一幕 · 入城"></div>'
        + '<div class="sjda-bpfield"><label>本幕目标 / 氛围（软背景）</label><textarea class="sjda-textarea" rows="2" id="sjda-bpa-goal" placeholder="这一幕大概的气氛与焦点">' + esc(cur ? cur.goal : '') + '</textarea></div>'
        + '<div class="sjda-bpfield"><label>状态</label><select class="sjda-select" id="sjda-bpa-status">'
        + BP_ACT_STATUS.map((s) => '<option value="' + s + '"' + ((cur ? cur.status : (bp.acts.length === 0 ? 'active' : 'planned')) === s ? ' selected' : '') + '>' + esc(BP_ACT_LABEL[s]) + '</option>').join('')
        + '</select></div>'
        + '<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpa-cur"' + ((!cur && !bp.activeActId) || (cur && bp.activeActId === cur.id) ? ' checked' : '') + '><span>设为当前活跃幕</span></label>',
      foot: (isNew ? '' : '<button class="sjda-btn" id="sjda-bpa-del">删除</button>')
        + '<span class="sjda-grow"></span>'
        + '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" id="sjda-bpa-save">保存</button>',
      onOpen: (el) => {
        const sv = el.querySelector('#sjda-bpa-save');
        if (sv) sv.addEventListener('click', () => {
          const title = String((el.querySelector('#sjda-bpa-title') || {}).value || '').trim();
          if (!title) { toast('warning', '请填写幕标题'); return; }
          const b = readBlueprint();
          const goal = String((el.querySelector('#sjda-bpa-goal') || {}).value || '').trim();
          const status = String((el.querySelector('#sjda-bpa-status') || {}).value || 'planned');
          const setCur = !!(el.querySelector('#sjda-bpa-cur') || {}).checked;
          if (isNew) {
            if (b.acts.length >= BP_MAX_ACTS) { toast('warning', '已达幕数上限 ' + BP_MAX_ACTS); return; }
            const a = bpNormAct({ id: bpNewId('act'), title, goal, status, nodes: [] });
            b.acts.push(a);
            if (setCur || !b.activeActId) b.activeActId = a.id;
            UI.bpActView = a.id;
          } else {
            const a = b.acts.find((x) => x.id === actId);
            if (a) { a.title = title.slice(0, 60); a.goal = goal.slice(0, 200); a.status = bpNormActStatus(status); if (setCur) b.activeActId = a.id; }
          }
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
        const dl = el.querySelector('#sjda-bpa-del');
        if (dl) dl.addEventListener('click', () => {
          const b = readBlueprint();
          b.acts = b.acts.filter((x) => x.id !== actId);
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
      },
    });
  }
  function bpOpenNodeSheet(actId, nodeId) {
    const bp = readBlueprint();
    const act = bp.acts.find((a) => a.id === actId) || bpActiveAct(bp);
    if (!act) { toast('warning', '请先创建一幕'); return; }
    const cur = nodeId ? act.nodes.find((n) => n.id === nodeId) : null;
    const isNew = !cur;
    openSheet({
      title: isNew ? ('新建节点 · ' + act.title) : ('编辑节点 · ' + cur.title),
      body: '<div class="sjda-bpfield"><label>节点标题</label><input class="sjda-input" id="sjda-bpn-title" value="' + esc(cur ? cur.title : '') + '"></div>'
        + '<div class="sjda-bpfield"><label>状态</label><select class="sjda-select" id="sjda-bpn-status">'
        + BP_NODE_STATUS.map((s) => '<option value="' + s + '"' + ((cur ? cur.status : 'pending') === s ? ' selected' : '') + '>' + esc(BP_NODE_LABEL[s]) + '</option>').join('')
        + '</select></div>'
        + '<div class="sjda-bpfield"><label>触发词（逗号分隔，命中才按需软注入）</label><input class="sjda-input" id="sjda-bpn-trig" value="' + esc(cur ? cur.trigger.join(', ') : '') + '"></div>'
        + '<div class="sjda-bpfield"><label>台前软提示（可进主 AI）</label><textarea class="sjda-textarea" rows="2" id="sjda-bpn-onstage">' + esc(cur ? cur.onstage : '') + '</textarea></div>'
        + '<div class="sjda-bpfield"><label>幕后真相（物理隔离 · 永不注入主 AI）</label><textarea class="sjda-textarea" rows="2" id="sjda-bpn-secret">' + esc(cur ? cur.secret : '') + '</textarea></div>'
        + '<div class="sjda-bpfield"><label>已发生进展</label><input class="sjda-input" id="sjda-bpn-prog" value="' + esc(cur ? cur.progress : '') + '"></div>'
        + '<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpn-pin"' + (cur && cur.pin ? ' checked' : '') + '><span>手动钉选（本轮优先软注入）</span></label>',
      foot: (isNew ? '' : '<button class="sjda-btn" id="sjda-bpn-del">删除</button>')
        + '<span class="sjda-grow"></span>'
        + '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" id="sjda-bpn-save">保存</button>',
      onOpen: (el) => {
        const sv = el.querySelector('#sjda-bpn-save');
        if (sv) sv.addEventListener('click', () => {
          const title = String((el.querySelector('#sjda-bpn-title') || {}).value || '').trim();
          if (!title) { toast('warning', '请填写节点标题'); return; }
          const b = readBlueprint();
          const a = b.acts.find((x) => x.id === act.id);
          if (!a) return;
          const payload = {
            title,
            status: String((el.querySelector('#sjda-bpn-status') || {}).value || 'pending'),
            trigger: String((el.querySelector('#sjda-bpn-trig') || {}).value || ''),
            onstage: String((el.querySelector('#sjda-bpn-onstage') || {}).value || ''),
            secret: String((el.querySelector('#sjda-bpn-secret') || {}).value || ''),
            progress: String((el.querySelector('#sjda-bpn-prog') || {}).value || ''),
            pin: !!(el.querySelector('#sjda-bpn-pin') || {}).checked,
          };
          if (isNew) {
            if (a.nodes.length >= BP_MAX_NODES) { toast('warning', '该幕已达节点上限 ' + BP_MAX_NODES); return; }
            a.nodes.push(bpNormNode(Object.assign({ id: bpNewId('nd') }, payload)));
          } else {
            const nd = a.nodes.find((n) => n.id === nodeId);
            if (nd) Object.assign(nd, bpNormNode(Object.assign({}, nd, payload)));
          }
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
        const dl = el.querySelector('#sjda-bpn-del');
        if (dl) dl.addEventListener('click', () => {
          const b = readBlueprint();
          const a = b.acts.find((x) => x.id === act.id);
          if (a) a.nodes = a.nodes.filter((n) => n.id !== nodeId);
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
      },
    });
  }
  function bpOpenFsSheet(fsId) {
    const bp = readBlueprint();
    const cur = fsId ? bp.foreshadows.find((f) => f.id === fsId) : null;
    const isNew = !cur;
    openSheet({
      title: isNew ? '新建伏笔' : ('编辑伏笔 · ' + cur.title),
      body: '<div class="sjda-bpfield"><label>伏笔标题</label><input class="sjda-input" id="sjda-bpf-title" value="' + esc(cur ? cur.title : '') + '"></div>'
        + '<div class="sjda-bpfield"><label>状态</label><select class="sjda-select" id="sjda-bpf-status">'
        + BP_FS_STATUS.map((s) => '<option value="' + s + '"' + ((cur ? cur.status : 'unplanted') === s ? ' selected' : '') + '>' + esc(BP_FS_LABEL[s]) + '</option>').join('')
        + '</select></div>'
        + '<div class="sjda-bpfield"><label>触发词（逗号分隔）</label><input class="sjda-input" id="sjda-bpf-trig" value="' + esc(cur ? cur.trigger.join(', ') : '') + '"></div>'
        + '<div class="sjda-bpfield"><label>伏笔说明（台前，可进主 AI）</label><textarea class="sjda-textarea" rows="2" id="sjda-bpf-detail">' + esc(cur ? cur.detail : '') + '</textarea></div>'
        + '<div class="sjda-bpfield"><label>预定回收真相（物理隔离 · 永不注入主 AI）</label><textarea class="sjda-textarea" rows="2" id="sjda-bpf-secret">' + esc(cur ? cur.secret : '') + '</textarea></div>'
        + '<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpf-pin"' + (cur && cur.pin ? ' checked' : '') + '><span>手动钉选（优先软注入）</span></label>',
      foot: (isNew ? '' : '<button class="sjda-btn" id="sjda-bpf-del">删除</button>')
        + '<span class="sjda-grow"></span>'
        + '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" id="sjda-bpf-save">保存</button>',
      onOpen: (el) => {
        const sv = el.querySelector('#sjda-bpf-save');
        if (sv) sv.addEventListener('click', () => {
          const title = String((el.querySelector('#sjda-bpf-title') || {}).value || '').trim();
          if (!title) { toast('warning', '请填写伏笔标题'); return; }
          const b = readBlueprint();
          const payload = {
            title,
            status: String((el.querySelector('#sjda-bpf-status') || {}).value || 'unplanted'),
            trigger: String((el.querySelector('#sjda-bpf-trig') || {}).value || ''),
            detail: String((el.querySelector('#sjda-bpf-detail') || {}).value || ''),
            secret: String((el.querySelector('#sjda-bpf-secret') || {}).value || ''),
            pin: !!(el.querySelector('#sjda-bpf-pin') || {}).checked,
          };
          if (isNew) {
            if (b.foreshadows.length >= BP_MAX_FORESHADOWS) { toast('warning', '已达伏笔上限 ' + BP_MAX_FORESHADOWS); return; }
            b.foreshadows.push(bpNormFs(Object.assign({ id: bpNewId('fs') }, payload)));
          } else {
            const fs = b.foreshadows.find((f) => f.id === fsId);
            if (fs) Object.assign(fs, bpNormFs(Object.assign({}, fs, payload)));
          }
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
        const dl = el.querySelector('#sjda-bpf-del');
        if (dl) dl.addEventListener('click', () => {
          const b = readBlueprint();
          b.foreshadows = b.foreshadows.filter((f) => f.id !== fsId);
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
      },
    });
  }
  function bpOpenArchiveSheet() {
    const d = bpBuildArchiveDraft();
    openSheet({
      title: '收束本卷 · 归档大总结',
      body: '<div class="sjda-sheetnote" style="margin-top:0">将当前大总结固化为按关键词唤醒的历史卷摘要，腾出新卷 400 字额度。</div>'
        + '<div class="sjda-bpfield"><label>卷标题</label><input class="sjda-input" id="sjda-bpv-title" value="' + esc(d.title) + '"></div>'
        + '<div class="sjda-bpfield" style="display:flex;gap:8px">'
        + '<div style="flex:1"><label>起始楼层</label><input class="sjda-input" id="sjda-bpv-from" value="' + esc(d.fromFloor) + '"></div>'
        + '<div style="flex:1"><label>结束楼层</label><input class="sjda-input" id="sjda-bpv-to" value="' + esc(d.toFloor) + '"></div>'
        + '</div>'
        + '<div class="sjda-bpfield"><label>唤醒关键词（逗号分隔）</label><input class="sjda-input" id="sjda-bpv-kw" value="' + esc(d.keywords) + '"></div>'
        + '<div class="sjda-bpfield"><label>卷末归档摘要（≤500 字）</label><textarea class="sjda-textarea" rows="4" id="sjda-bpv-sum">' + esc(d.summary) + '</textarea></div>'
        + '<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpv-clear"' + (d.clearSummary ? ' checked' : '') + '><span>归档后清空当前大总结（开启新卷）</span></label>'
        + (d.actId ? ('<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpv-fin"' + (d.finishAct ? ' checked' : '') + '><span>完结当前幕并切到下一幕</span></label>') : ''),
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" id="sjda-bpv-save">确认归档</button>',
      onOpen: (el) => {
        const sv = el.querySelector('#sjda-bpv-save');
        if (sv) sv.addEventListener('click', () => {
          const r = bpArchiveVolume({
            title: String((el.querySelector('#sjda-bpv-title') || {}).value || '').trim(),
            actId: d.actId,
            fromFloor: String((el.querySelector('#sjda-bpv-from') || {}).value || '').trim(),
            toFloor: String((el.querySelector('#sjda-bpv-to') || {}).value || '').trim(),
            keywords: String((el.querySelector('#sjda-bpv-kw') || {}).value || '').trim(),
            summary: String((el.querySelector('#sjda-bpv-sum') || {}).value || '').trim(),
            clearSummary: !!(el.querySelector('#sjda-bpv-clear') || {}).checked,
            finishAct: !!(el.querySelector('#sjda-bpv-fin') || {}).checked,
          });
          if (!r.ok) { toast('warning', r.why || '归档失败'); return; }
          closeSheet();
          UI.bpOpen = true;
          UI.bpTab = 'vol';
          rerender();
          toast('success', '已归档卷「' + r.volume.title + '」');
        });
      },
    });
  }
  function bpOpenVolSheet(volId) {
    const bp = readBlueprint();
    const cur = bp.volumes.find((v) => v.id === volId);
    if (!cur) return;
    openSheet({
      title: '编辑归档卷 · ' + cur.title,
      body: '<div class="sjda-bpfield"><label>卷标题</label><input class="sjda-input" id="sjda-bpve-title" value="' + esc(cur.title) + '"></div>'
        + '<div class="sjda-bpfield"><label>唤醒关键词</label><input class="sjda-input" id="sjda-bpve-kw" value="' + esc(cur.keywords.join(', ')) + '"></div>'
        + '<div class="sjda-bpfield"><label>摘要</label><textarea class="sjda-textarea" rows="4" id="sjda-bpve-sum">' + esc(cur.summary) + '</textarea></div>'
        + '<label class="sjda-bpchk"><input type="checkbox" id="sjda-bpve-pin"' + (cur.pin ? ' checked' : '') + '><span>手动钉选（常驻唤醒）</span></label>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" id="sjda-bpve-save">保存</button>',
      onOpen: (el) => {
        const sv = el.querySelector('#sjda-bpve-save');
        if (sv) sv.addEventListener('click', () => {
          const b = readBlueprint();
          const v = b.volumes.find((x) => x.id === volId);
          if (!v) return;
          v.title = String((el.querySelector('#sjda-bpve-title') || {}).value || '').trim().slice(0, 60) || v.title;
          v.keywords = bpSplitList((el.querySelector('#sjda-bpve-kw') || {}).value || '', 10);
          v.summary = String((el.querySelector('#sjda-bpve-sum') || {}).value || '').trim().slice(0, 500) || v.summary;
          v.pin = !!(el.querySelector('#sjda-bpve-pin') || {}).checked;
          writeBlueprint(b);
          closeSheet(); inject(); rerender();
        });
      },
    });
  }
  /* ---- 大总结 ---- */
  function storySummaryCardHtml() {
    const st = readStory();
    const arr = st.summaries || [];
    const last = storyLatestSummary(st);
    const unsum = storyUnsummarizedEvents(st, last).length;
    const stale = storySummaryStale(st);
    const meta = [];
    if (last) {
      if (last.fromFloor || last.toFloor) {
        meta.push('覆盖 ' + (last.fromFloor ? ('第 ' + last.fromFloor + ' 楼') : '?')
          + (last.toFloor && String(last.toFloor) !== String(last.fromFloor) ? (' – 第 ' + last.toFloor + ' 楼') : ''));
      }
      meta.push('共 ' + arr.length + ' 版（保留最近 2 版）');
      if (last.at) meta.push(agoText(last.at));
      if (last.model) meta.push(last.model);
    }
    const older = arr.length > 1 ? arr.slice(0, -1) : [];
    return '<div class="sjda-pfcard" data-sjda-sumcard="1">'
      + '<div class="sjda-pfcard-h"><span class="sjda-pfcard-t">大总结</span><span class="sjda-pftag">长程记忆 · 滚动压缩</span>'
      + '<span class="sjda-grow"></span>'
      + (last ? '<button class="sjda-mini" data-sjda-sumedit="1">编辑</button><button class="sjda-mini sjda-mini-danger" data-sjda-sumclear="1">清空</button>' : '')
      + '</div>'
      + (last
        ? '<div class="sjda-pfkv"><span class="sjda-pfkv-v sjda-storysum" data-sjda-sumview="1">' + bodyHtml(last.text) + '</span></div>'
          + '<div class="sjda-formhint" data-sjda-summeta="1">' + esc(meta.join(' · ')) + '</div>'
          + (stale ? '<div class="sjda-pfainote" data-sjda-sumstale="1" style="margin-top:6px">大总结可能包含已删除的楼层 / 事件，可点「重生成」。</div>' : '')
          + (older.length && UI.sumOld ? '<div class="sjda-formhint" data-sjda-sumoldbox="1">上一版：' + esc(older[older.length - 1].text) + '</div>' : '')
        : '<div class="sjda-formhint" data-sjda-sumempty="1">还没有大总结。积累事件后点「生成大总结」：用上一版总结 + 其后的未总结事件压缩成一段（≤' + STORY_SUMMARY_MAX + ' 字）存为新版本；保留上一版可查看。</div>')
      + '<div class="sjda-field" style="margin-top:6px"><label class="sjda-flabel">追加要求<span class="sjda-formnote">可选（只影响这一次生成）</span></label>'
      + '<input class="sjda-input" data-sjda-sumadd="1" placeholder="如 重点保留与钟楼有关的线索；压缩到 200 字内"></div>'
      + '<div class="sjda-itemrelacts">'
      + '<button class="sjda-btn sjda-btn-primary" data-sjda-sumgen="1" title="用最后一版大总结 + 之后未总结的事件生成新版本（保留上一版）">生成大总结</button>'
      + (last ? '<button class="sjda-btn" data-sjda-sumregen="1" title="以更早的版本为底，把最新一版连同新事件重新总结（旧版仍保留可查）">重生成</button>' : '')
      + (older.length ? '<button class="sjda-btn" data-sjda-sumold="1">' + (UI.sumOld ? '收起旧版' : '看上一版') + '</button>' : '')
      + '</div>'
      + '<div class="sjda-formhint" data-sjda-sumunsum="1">未总结事件：' + unsum + ' 条。' + (mgrIsSub() ? '' : '主模式不自动记事件（可手动记）；') + '</div>'
      + '<label class="sjda-mgrpick" style="margin-top:6px"><input type="checkbox" data-sjda-sumauto="1"' + (st.autoSum ? ' checked' : '') + '>'
      + '<span>每 ' + STORY_AUTO_SUM_ROUNDS + ' 轮或未总结满 ' + STORY_AUTO_SUM_EVENTS + ' 条自动生成大总结（默认关；副 API 管理员完成后触发）</span></label>'
      + '</div>';
  }
  function summaryEditSheet() {
    const st = readStory();
    const last = storyLatestSummary(st);
    if (!last) { toast('info', '还没有大总结。'); return; }
    openSheet({
      title: '编辑大总结',
      body: '<div class="sjda-sheetnote" style="margin-top:0">直接修改最新版大总结正文（≤' + STORY_SUMMARY_MAX + ' 字）。要清空请用卡片上的「清空」。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">大总结正文</label>'
        + '<textarea class="sjda-textarea" data-sjda-sumedit-ta="1" rows="8">' + esc(last.text) + '</textarea></div>'
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-sumeditok="1">保存</button>',
    });
  }
  function summaryEditOk() {
    const sh = sheetEl(); if (!sh) return;
    const el = sh.querySelector('[data-sjda-sumedit-ta]');
    const txt = String(el ? el.value : '').replace(/\r\n?/g, '\n').trim().slice(0, STORY_SUMMARY_MAX);
    if (!txt) { relLabelErr('大总结正文不能为空（要清空请用卡片上的「清空」）。'); return; }
    const st = readStory();
    const arr = (st.summaries || []).slice();
    if (!arr.length) { relLabelErr('还没有大总结。'); return; }
    arr[arr.length - 1] = storySumNorm(Object.assign({}, arr[arr.length - 1], { text: txt, at: Date.now(), model: '作者手改' }));
    st.summaries = arr;
    writeStory(st);
    closeSheet();
    inject(); rerender();
    toast('success', '大总结已更新。');
  }
  function summaryClear() {
    const st = readStory();
    if (!(st.summaries || []).length) return;
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('清空大总结？（事件流水会保留，可重新生成）')) return;
    st.summaries = [];
    writeStory(st);
    inject(); rerender();
    toast('info', '大总结已清空（事件保留，可重新生成）。');
  }
  function mgrSummarySystemPrompt() {
    return [
      '你是「世界基底」的剧情纪要整理员。任务：把此前的「大总结」和之后新增的「事件流水」压缩成一段新的「大总结」。',
      '要求：',
      '1. 严格依据给定材料，不编造未出现的情节、人物或设定；只做归纳，不写评论或猜测。',
      '2. 按时间顺序，保留对后续剧情有影响的关键事实：人物去向 / 处境变化、关系变化、承诺或约定、目标与计划、重要物品与线索、未解悬念；略去日常寒暄与重复描述。',
      '3. 写成紧凑的段落（可少量分句），不要分点列表、不要标题、不要 XML / 标签 / 代码块。',
      '4. 总字数控制在 ' + STORY_SUMMARY_MAX + ' 字以内（越紧凑越好）。',
      '5. 只输出大总结正文本身，不要任何解释或前后缀。',
    ].join('\n');
  }
  function mgrSummaryUserPrompt(prev, evs, addendum, st) {
    const secs = [];
    secs.push('【上一版大总结】\n' + ((prev && prev.text) ? prev.text : '（无）'));
    const lines = evs.map((e, i) => {
      const tm = [e.time, e.place].filter(Boolean).join(' · ');
      const fl = e.floor ? ('第' + e.floor + '楼 ') : '';
      return (i + 1) + '. ' + fl + (tm ? ('[' + tm + '] ') : '') + String(e.text || '');
    });
    secs.push('【之后新增的事件（按时间先后）】\n' + (lines.join('\n') || '（无）'));
    const sc = (st && st.scene) || null;
    if (sc && (sc.time || sc.place)) {
      secs.push('【当前场景】\n' + [sc.time ? ('时间：' + sc.time) : '', sc.place ? ('地点：' + sc.place) : ''].filter(Boolean).join(' ｜ '));
    }
    if (addendum) secs.push('【作者追加要求】\n' + addendum);
    secs.push('【任务】\n请输出新的「大总结」正文（≤' + STORY_SUMMARY_MAX + ' 字，只输出正文）。');
    return secs.join('\n\n');
  }
  let sumBusy = false;
  /* 生成 / 重生成大总结：输入 = 底版总结 + 其后的未总结事件（+ 可选追加要求）→ 副 API 模型 → 新版本（保留最近 2 版）。 */
  async function storyGenSummary(opts) {
    opts = opts || {};
    const regen = !!opts.regen;
    const auto = !!opts.auto;
    if (sumBusy) { if (!auto) toast('info', '大总结正在生成，稍等…'); return { ok: false, why: 'busy' }; }
    if (isLegacyChat()) { if (!auto) toast('warning', '旧结构（只读）不参与大总结。'); return { ok: false, why: 'legacy' }; }
    const chkKey = orgChatKey();
    const st0 = readStory();
    const list = st0.summaries || [];
    const prevLatest = list.length ? list[list.length - 1] : null;
    const baseSum = regen ? (list.length >= 2 ? list[list.length - 2] : null) : prevLatest;
    const evs = storyUnsummarizedEvents(st0, baseSum);
    if (!evs.length) {
      if (!auto) toast('info', regen ? '没有可用来重生成的事件。' : '没有新的未总结事件（可点「重生成」）。');
      return { ok: false, why: 'no_events' };
    }
    let addendum = '';
    if (!auto) {
      try {
        const root = panelRoot();
        const el = root && root.querySelector('[data-sjda-sumadd]');
        addendum = el ? String(el.value || '').trim().slice(0, 200) : '';
      } catch (e) {}
    }
    let raw = '';
    sumBusy = true;
    try {
      raw = await orgCallModel(mgrSummarySystemPrompt(), mgrSummaryUserPrompt(baseSum, evs, addendum, st0));
    } catch (e) {
      sumBusy = false;
      const msg = String((e && e.message) || e).slice(0, 140);
      if (auto) log('[大总结] 自动生成失败：' + msg); else toast('warning', '生成大总结失败：' + msg);
      return { ok: false, why: msg };
    }
    sumBusy = false;
    if (chkKey && orgChatKey() !== chkKey) return { ok: false, why: 'chat_changed' };
    let txt = String(raw == null ? '' : raw).replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
    txt = txt.replace(/^```[a-zA-Z]*\s*/, '').replace(/```$/, '').trim();
    if (!txt) { if (auto) log('[大总结] 自动生成返回为空'); else toast('warning', '生成大总结失败：返回为空'); return { ok: false, why: 'empty' }; }
    if (txt.length > STORY_SUMMARY_MAX) txt = txt.slice(0, STORY_SUMMARY_MAX);
    const st = readStory();
    const curIds = (st.events || []).map((e) => e.id);
    const incIds = evs.map((e) => e.id).filter((id) => curIds.indexOf(id) >= 0);
    const baseIds = (baseSum && Array.isArray(baseSum.eventIds)) ? baseSum.eventIds : [];
    const eventIds = Array.from(new Set(baseIds.concat(incIds)));
    const floors = incIds.map((id) => {
      const e = (st.events || []).find((x) => x && x.id === id);
      const n = Number(e && e.floor);
      return (e && e.floor !== '' && Number.isFinite(n) && n > 0) ? n : 0;
    }).filter((n) => n > 0);
    let fromFloor = (baseSum && baseSum.fromFloor) ? String(baseSum.fromFloor) : (floors.length ? String(Math.min.apply(null, floors)) : '');
    let toFloor = '';
    if (floors.length) toFloor = String(Math.max.apply(null, floors.concat((baseSum && baseSum.toFloor && Number.isFinite(Number(baseSum.toFloor))) ? [Number(baseSum.toFloor)] : [])));
    else if (baseSum && baseSum.toFloor) toFloor = String(baseSum.toFloor);
    const sum = storySumNorm({ id: storyNewId('sm'), text: txt, fromFloor, toFloor, eventIds, at: Date.now(), model: orgModelLabel() });
    st.summaries = (st.summaries || []).concat([sum]).slice(-2);
    writeStory(st);
    UI.sumOld = false;
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    if (auto) log('[大总结] 已自动生成（覆盖到第 ' + (toFloor || '?') + ' 楼）');
    else toast('success', '大总结已生成（基于 ' + evs.length + ' 条事件）。');
    return { ok: true, sum };
  }
  /* 自动大总结：默认关；开启后未总结事件满 12 条或每 20 轮（AI 回复数）在管理员完成后触发一次（同一轮不重复触发）。 */
  async function storyMaybeAutoSummary() {
    const st = readStory();
    if (!st.autoSum) return { ok: false, why: 'off' };
    const unsum = storyUnsummarizedEvents(st, storyLatestSummary(st)).length;
    if (!unsum) return { ok: false, why: 'no_events' };
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const aiN = arr.filter((m) => m && !m.is_user).length;
    const byEvents = unsum >= STORY_AUTO_SUM_EVENTS;
    const byRounds = aiN > 0 && aiN % STORY_AUTO_SUM_ROUNDS === 0;
    if (!byEvents && !byRounds) return { ok: false, why: 'not_now' };
    if (Number(st.autoSumAt) === aiN) return { ok: false, why: 'done' };
    st.autoSumAt = aiN;
    writeStory(st);
    return await storyGenSummary({ auto: true });
  }

  /* ---------- v6.0.0 角色状态页浮层：当前动作 / 内心想法（两格）----------
   * 入口：设定页 · 角色分类条目卡片「改」旁「状态」按钮 → 浮层（玩家不再有状态浮层：当前动作并入玩家资料编辑）。
   * 两项全非必填；留空 = 清空。保存写 base 字段（作者手改路径：writeBase → inject → rerender，不产生 AI 补丁）。
   * 「下一步计划」已取消（改为全局「下一步剧情」，在「剧情」页顶部，仅作者）。 */
  function stateSheetPlaceholder(k) {
    if (k === '内心想法') return '此刻心里的念头（AI 会随正文更新）';
    return '此刻正在做的事 / 处境（AI 会随正文更新）';
  }
  function openStateSheet(kind, id) {
    const base = readBase();
    const loc = findItemById(base, id);
    if (!loc || !loc.item || loc.item.rel || loc.cat !== '角色' || isPlayerItem(loc.item)) { toast('warning', '找不到这个角色条目。'); return; }
    const it = loc.item;
    const keys = ROLE_STATE_FIELDS;
    const title = '当前状态 · ' + (String(it.title || '').trim() || '（未命名）');
    const F = it.fields || {};
    const body = keys.map((k) => {
      const v = String(F[k] == null ? '' : F[k]);
      const lim = STATE_FIELD_LIMIT[k] || 30;
      return '<div class="sjda-field"><label class="sjda-flabel">' + esc(k) + '<span class="sjda-formnote">非必填 · 建议 ' + lim + ' 字以内</span></label>'
        + '<textarea class="sjda-textarea sjda-sinput" data-sjda-st="' + esc(k) + '" rows="2" placeholder="' + esc(stateSheetPlaceholder(k)) + '">' + esc(v) + '</textarea></div>';
    }).join('')
      + '<div class="sjda-sheetnote" style="margin-top:0">两项都<b>非必填</b>，留空 = 清空该字段。当前动作 / 内心想法会随正文由 AI 更新，你也可以在这里手动改。</div>'
      + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>';
    openSheet({
      title: title,
      body: body,
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-stateok="' + esc('role|' + String(id || '')) + '">保存</button>',
    });
  }
  function stateSheetOk(kind, id) {
    const sh = sheetEl(); if (!sh) return;
    const base = readBase();
    const loc = findItemById(base, id);
    const it = (loc && loc.item && !loc.item.rel && loc.cat === '角色' && !isPlayerItem(loc.item)) ? loc.item : null;
    const keys = ROLE_STATE_FIELDS;
    if (!it) { relLabelErr('找不到条目（可能已被删除）。'); return; }
    const F = Object.assign({}, it.fields || {});
    let changed = false;
    const els = sh.querySelectorAll('[data-sjda-st]');
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      const k = String(el.getAttribute('data-sjda-st') || '');
      if (keys.indexOf(k) < 0) continue;
      const nv = String(el.value || '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
      const ov = String(F[k] == null ? '' : F[k]).replace(/\s+$/, '');
      if (nv === ov) continue;
      if (nv) F[k] = nv; else delete F[k];
      changed = true;
    }
    if (!changed) { closeSheet(); return; }
    it.fields = F;
    writeBase(base); inject(); closeSheet(); rerender();
    toast('success', '已保存当前状态。');
  }

  function buildPanelHtml() {
    const dark = isDarkTheme();
    if (isLegacyChat()) {
      return `
<div class="sjda-mask">
  <div class="sjda-box" role="dialog" aria-label="世界基底（自动）">
    <div class="sjda-head">
      <div class="sjda-title">世界基底（自动）<span class="sjda-ver">v${VERSION}</span></div>
      <div class="sjda-actions"><button class="sjda-btn sjda-btn-close" data-sjda-close="1">关闭</button></div>
    </div>
    <div class="sjda-body-wrap" data-sjda-body="1">${legacyNoticeHtml()}</div>
  </div>
</div>`;
    }
    const base = readBase();
    const ab = activeBase();                 // 只取一次（内部会刷新命中记录，有副作用）
    const injText = macroResolve(coreText(ab, base, !mgrIsSub()));
    const nChars = injText.length;
    const nInj = countRenderItems(ab);
    const injHint = '本轮真正会发给 AI 的设定正文：' + nInj + ' 条 · ' + nChars + ' 字符'
      + '（只算设定，不含 <world_auto> 外壳与每轮固定的记录规则）' +
      (nChars > SIZE_WARN ? '。偏大：只在特定情境才相关的条目，建议加触发词' : '');
    const nFb = fbOpenItems().length;
    const on = (v) => (UI.tab === v ? ' sjda-tabon' : '');
    /* v5.1.0：手动整理入口（标题栏，显眼可见）——跑完弹「整理结果」可立即撤销；有可撤销批次时才显示「撤销」。
     * v5.2.0：副 API 模式下改为「管理本层」（立即让管理员处理最后一条 AI 回复）+「撤销」（撤掉本层管理补丁）。 */
    const mgrSubNow = mgrIsSub();
    const orgHdrBtns = mgrSubNow
      ? '<button class="sjda-gear sjda-gear-pri" data-sjda-mgrnow="1" title="副 API 管理员立即重新管理最后一条 AI 回复">管理本层</button>'
        + ((readOps().patches && Object.keys(readOps().patches).length) ? '<button class="sjda-gear" data-sjda-mgrundo="1" title="撤销最后一条 AI 回复的管理结果（回到本层之前的设定）">撤销</button>' : '')
      : '<button class="sjda-gear sjda-gear-pri" data-sjda-orgnow="1" title="手动整理一次（副 API）：只改关系与触发词、不改内容；结果可立即撤销">整理</button>'
        + ((readOps().org || []).length ? '<button class="sjda-gear" data-sjda-orgundo="1" title="撤销最近一次整理（按整理前快照恢复触发词与关系）">撤销</button>' : '');
    return `
<div class="sjda-mask">
  <div class="sjda-box" role="dialog" aria-label="世界基底（自动）">
    <div class="sjda-head">
      <div class="sjda-title">世界基底（自动）<span class="sjda-ver">v${VERSION}</span><span class="sjda-count sjda-count-inj${nChars > SIZE_WARN ? ' sjda-count-warn' : ''}" title="${esc(injHint)}">注入 ${nInj} 条 · ${nChars} 字</span></div>
      <div class="sjda-actions">${orgHdrBtns}<button class="sjda-gear" data-sjda-assist="1" title="打开副 API 设定助手（多轮聊需求共创配套设定 / 审单勾选落盘）">助手</button><button class="sjda-gear" data-sjda-settings="1" title="设置（模板备份 / 最近删除）" aria-label="设置">⚙</button><button class="sjda-gear sjda-themebt" data-sjda-theme="1" title="${dark ? '切换为浅色主题' : '切换为深色主题'}" aria-label="切换主题">${dark ? '☀' : '☾'}</button><button class="sjda-btn sjda-btn-close" data-sjda-close="1">关闭</button></div>
    </div>
    <div class="sjda-tabs" role="tablist">
      <button class="sjda-tab${on('player')}" data-sjda-tab="player" role="tab" aria-selected="${UI.tab === 'player'}">玩家</button>
      <button class="sjda-tab${on('cur')}" data-sjda-tab="cur" role="tab" aria-selected="${UI.tab === 'cur'}">设定</button>
      <button class="sjda-tab${on('story')}" data-sjda-tab="story" role="tab" aria-selected="${UI.tab === 'story'}">剧情${storyNextText() ? '<span class="sjda-tabbadge sjda-tabbadge-gray" title="有未消费的下一步剧情">1</span>' : ''}</button>
      <button class="sjda-tab${on('dirs')}" data-sjda-tab="dirs" role="tab" aria-selected="${UI.tab === 'dirs'}">设定方向</button>
      <button class="sjda-tab${on('fb')}" data-sjda-tab="fb" role="tab" aria-selected="${UI.tab === 'fb'}">反馈${nFb ? '<span class="sjda-tabbadge">' + nFb + '</span>' : ''}</button>
      <button class="sjda-tab${on('inj')}" data-sjda-tab="inj" role="tab" aria-selected="${UI.tab === 'inj'}">注入</button>
      <button class="sjda-tab${on('cfg')}" data-sjda-tab="cfg" role="tab" aria-selected="${UI.tab === 'cfg'}">配置</button>
    </div>
    ${UI.tab === 'cur' ? searchBarHtml() : ''}
    <div class="sjda-body-wrap" data-sjda-body="1">${bodyInnerHtml()}</div>
  </div>
</div>`;
  }

  /* ---------- 页 3：当前注入（v1.12）----------
   * 把原来折叠在「设定共建」底下的自检拆出来，做成**不用展开**的一页：
   *   注入原文（全量，就是真正发出去的那段）
   *   → 体量分布（常驻/触发、按分类、关系配额）
   *   → 副 API（状态 / 模型 / 上次调用）
   *   → 命中记录（哪一楼提到、粘性还剩几轮）
   * 为什么不做折叠：核对注入这件事，用户要的是"一眼看全"；
   * 折叠只会让"我到底发了什么"重新变成一个需要点开的问题。 */
  /* ---------- 页 4：反馈（v2.0）----------
   * 只做三件事：跑一次评价、看结果、点一下把问题变成动作。
   * 为什么不做自动 / 角标：这是**阶段性的活** —— 设定补齐后就不再需要它。
   * 常驻提醒会变成噪声，而噪声会让人连真的提醒一起忽略。 */
  function fbCardsHtml(items) {
    if (!items.length) return '';
    return items.map((x) => {
      /* 「挡」= 脚本校验没过，跟 AI 主动提问（「问」）不是一回事，用不同色标分开。
       * ⚠️ v1.7.1 之前这类记录写成 kind='问'（用户截图里就显示成「问」）——
       *    按 title 认回来，否则老数据看起来像"AI 在问我"，而且按钮也不会出现。 */
      const kindShow = (String(x.title || '') === '未生效的记录') ? '挡' : x.kind;
      const cls = ({ 缺: 'ms', 薄: 'th', 冲: 'cf', 断: 'bk', 繁: 'ft', 变: 'ch', 挡: 'bk' })[kindShow] || 'ms';
      const base = readBase();
      const loc = x.itemId ? findItemById(base, x.itemId) : null;
      const dead = !!x.itemId && !loc;
      const isRel = !!(loc && loc.item && loc.item.rel);
      const resolved = !!x.state && x.state !== 'open';
      const acts = [];
      /* 未生效的记录：解析规则补强后，原样再跑一次 —— 不让用户手抄那一大段。
       * 只有存了完整原文的项才给这个按钮（老数据没有 raw，点了也建不出整条）。 */
      if (!resolved && x.raw && String(x.title || '') === '未生效的记录') {
        acts.push('<button class="sjda-mini sjda-mini-ai" data-sjda-fbretry="' + esc(x.id) + '"'
          + ' title="用补好的解析规则把原文再跑一次">重试</button>');
      }
      if (!resolved) {
        if (x.itemId && !dead) {
          acts.push('<button class="sjda-mini sjda-mini-ai" data-sjda-fbgoto="' + esc(x.id) + '">' + (isRel ? '看关系' : '去这条') + ' ›</button>');
        } else {
          acts.push('<button class="sjda-mini sjda-mini-ai" data-sjda-fbnew="' + esc(x.id) + '">新建条目</button>');
        }
        acts.push('<button class="sjda-mini" data-sjda-fbdone="' + esc(x.id) + '">已处理</button>');
        acts.push('<button class="sjda-mini" data-sjda-fbignore="' + esc(x.id) + '">忽略</button>');
      }
      return '<div class="sjda-fbitem">'
        + '<div class="sjda-fbitop">'
        + '<span class="sjda-fbtag sjda-fbtag-' + cls + '">' + esc(kindShow) + '</span>'
        + '<b class="sjda-fbtitle">' + esc(x.title || '（未命名）') + '</b>'
        + (x.cat ? '<span class="sjda-fbcat">' + esc(x.cat) + '</span>' : '')
        + (x.floor ? '<span class="sjda-fbfloor">第 ' + esc(x.floor) + ' 楼</span>' : '')
        + (dead ? '<span class="sjda-fbdead">条目已删</span>' : '')
        + '</div>'
        + (x.problem ? '<div class="sjda-fbline sjda-fbp">' + esc(x.problem) + '</div>' : '')
        + (x.advice ? '<div class="sjda-fbline sjda-fba">建议：' + esc(x.advice) + '</div>' : '')
        + (acts.length ? '<div class="sjda-fbacts">' + acts.join('') + '</div>' : '')
        + '</div>';
    }).join('');
  }

  function fbFindItemById(id) {
    for (const x of readFb().items) if (x && x.id === id) return x;
    return null;
  }

  /* 「去这条 / 看关系」：直接进编辑页，而不是滚到列表里高亮。
   * 理由：点这个按钮的意图是"我要改它"，编辑页就是这一条的详情；
   * 列表滚动只是"让我看它在哪"，还得多点一次。 */
  function fbGoto(id) {
    const x = fbFindItemById(id);
    if (!x) return;
    const base = readBase();
    const loc = x.itemId ? findItemById(base, x.itemId) : null;
    if (!loc) { toast('warning', '这条已经不在了（可能刚被删）。'); return; }
    if (loc.item && loc.item.rel) { toast('info', '这是关系条目，请在两端条目里编辑关系。'); return; }
    const cat = (base.cats || []).find((c) => (c.items || []).some((it) => it && it.id === x.itemId));
    if (cat) UI.catOpen[cat.id] = 1;
    UI.tab = 'cur';
    UI.mode = 'edit';
    UI.itemId = x.itemId;
    UI.catId = cat ? cat.id : UI.catId;
    searchQuery = '';
    rerender({ top: true });
  }

  /* 「去改这条」（v2.1.0 · U3）：注入页「常驻大户」的直达按钮，模式同 fbGoto ——
   * 直接进条目编辑页（点它的意图就是"我要改它"，典型动作是去填触发词、收体量）。 */
  function gotoItem(itemId) {
    const base = readBase();
    const loc = findItemById(base, itemId);
    if (!loc) { toast('warning', '这条已经不在了（可能刚被删）。'); return; }
    if (loc.item && loc.item.rel) { toast('info', '这是关系条目，请在两端条目里编辑关系。'); return; }
    const cat = (base.cats || []).find((c) => (c.items || []).some((it) => it && it.id === itemId));
    if (cat) UI.catOpen[cat.id] = 1;
    UI.tab = 'cur';
    UI.mode = 'edit';
    UI.itemId = itemId;
    UI.catId = cat ? cat.id : UI.catId;
    searchQuery = '';
    rerender({ top: true });
  }

  /* 「新建条目」：进新建表单，标题按 AI 建议预填，并把「建议」挂在表单顶部当提示。
   * 不预填正文 —— AI 只给了"要建什么"，正文该由你或主 API 的记录规则来写。 */
  function fbNewFrom(id) {
    const x = fbFindItemById(id);
    if (!x) return;
    const base = readBase();
    const cat = (base.cats || []).find((c) => String(c.name || '').trim() === String(x.cat || '').trim())
      || (base.cats || []).find((c) => c.name !== REL_CAT_NAME);
    UI.tab = 'cur';
    UI.catId = cat ? cat.id : null;
    UI.itemId = '';
    UI.mode = 'edit';
    /* v6.5.0：占位标题「未生效的记录」不预填 */
    const preTitle = (String(x.title || '') === '未生效的记录') ? '' : (x.title || '');
    UI.prefill = { title: preTitle, advice: x.advice || '' };
    searchQuery = '';
    rerender({ top: true });
  }

  function fbMark(id, st) {
    fbSetState(id, st);
    rerender();
  }

  /* 重试一条被挡下的记录（2026-12-04）。
   * 为什么需要它：模型写歪一行，原文可能有一两百字（人物外貌、关系、背景），
   * 让用户手抄一遍等于把功能退回手工。解析补强之后，点一下就能落盘。
   * ⚠️ 只跑**这一条**：闸门照常（allowAdd 看设定方向），但不受"每轮 3 条"的批量额度影响 ——
   *    这是用户手动补救，不是 AI 批量写入。 */
  /* 重扫最后一条 AI 回复（2026-12-04）。
   *
   * 场景：模型写了三条人物，全被解析挡下，反馈箱里只剩 120 字摘要 ——
   * 用户既不想手抄，也不想重生成整段正文。
   * 做法：把最后一条 AI 消息里的 <world_edit> 重新解析一遍再应用。
   *
   * ⚠️ 重复应用是安全的：同一批里已经生效的 + 会报"已存在"，~ 写的是同一个值，
   *    - 会报"找不到"。所以不会把设定搞坏，最多在提问箱里多几条无害提示。
   * ⚠️ 重扫走的是"用户手动补救"这条路：写入会推进基线（README 已知限制 3），
   *    也就是说**重扫那一刻的状态成为新起点**，之前的楼层不再可回退。
   *    这是刻意的 —— 补救产生的改动必须算作"事实"，不能被下一次删楼抹掉。
   */
  function fbRescanLast() {
    const arr = ctx().chat || [];
    let idx = -1;
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i] && !arr[i].is_user) { idx = i; break; }
    }
    if (idx < 0) { toast('warning', '没有可重扫的 AI 回复。'); return; }
    const body = weExtract(arr[idx].mes);
    if (body == null) { toast('warning', '最后一条 AI 回复里没有 <world_edit> 区块。'); return; }
    const ops = [];
    for (const ln of String(body).split(/\r?\n/)) {
      const op = weParseLine(ln);
      if (op) ops.push(op);
    }
    if (!ops.length) { toast('warning', '区块里没有可识别的行。'); return; }
    const mkey = weKey(arr[idx]);
    const r = weApply(ops, { allowAdd: goalActive(), manual: true, layerKey: mkey, floor: idx + 1, fbMkey: mkey });
    /* 重扫过了 → 当前楼的旧「挡」记录结案（它们描述的就是这一批；其他楼的记录不动）。 */
    const o = readFb();
    for (const it of o.items) {
      if (it && it.state === 'open'
        && (it.kind === '挡' || String(it.title || '') === '未生效的记录')
        && String(it.mkey || '') === mkey) it.state = 'done';
    }
    for (const sk of r.skip) {
      o.items.push(fbNewItem({
        kind: '挡', title: '未生效的记录', raw: String(sk.raw || ''),
        problem: sk.why + ' ｜ 原文：' + String(sk.raw || '').slice(0, 120), at: chatLen(),
        floor: idx + 1, mkey: mkey,
      }));
    }
    writeFb(o);
    try { inject(); } catch (e) {}
    rerender();
    if (r.done.length) {
      toast('success', '重扫完成：写入 ' + r.done.length + ' 条'
        + (r.skip.length ? ('，仍有 ' + r.skip.length + ' 条没过（原因见下方）') : ''));
    } else {
      toast('warning', '重扫了 ' + ops.length + ' 行，一条都没过 —— 看下方原因。');
    }
  }

  function fbRetry(id) {
    const o = readFb();
    const it = o.items.find((x) => x && x.id === id);
    if (!it) return;
    if (!it.raw) { toast('warning', '这一条没存原文，只能点「新建条目」手动落。'); return; }
    /* v6.5.0：@ 行（场景 / 事件）单独走 @ 行入口 */
    if (isAtLine(it.raw)) {
      const baseNow = readBase();
      let applied = false, why = '';
      const pp = (typeof storyAtParse === 'function') ? storyAtParse(it.raw) : null;
      if (pp) {
        const res = storyApplyAt(baseNow, it.raw, { floor: it.floor, mkey: it.mkey });
        applied = !!(res && res.applied); why = (res && res.why) || '';
      } else {
        why = '不认识的 @ 行（只认 @ 场景 / @ 事件）';
      }
      if (applied) {
        it.state = 'done';
        o.items = o.items.filter((x) => x === it || !(x && x.state === 'open' && String(x.raw || '') === String(it.raw || '')));
        writeFb(o);
        try { inject(); } catch (e) {}
        rerender();
        toast('success', '已重试并写入：' + it.raw.slice(0, 40));
      } else {
        it.problem = (why || '仍然没成功') + ' ｜ 原文：' + String(it.raw).slice(0, 120);
        writeFb(o);
        rerender();
        toast('warning', '还是没成功：' + (why || '未知原因'));
      }
      return;
    }
    const op = weParseLine(it.raw);
    if (!op) { toast('warning', '这一行还是解析不出来（不是 + ~ - = & # ? 开头的行）。'); return; }
    const r = weApply([op], { allowAdd: true, manual: true, layerKey: weLastKey(), floor: it.floor, fbMkey: it.mkey });
    if (r.done.length) {
      it.state = 'done';
      /* v6.5.0：同原文的旧 open 提示一并清理，避免重复堆积 */
      o.items = o.items.filter((x) => x === it || !(x && x.state === 'open' && String(x.raw || '') === String(it.raw || '')));
      writeFb(o);
      try { inject(); } catch (e) {}
      rerender();
      toast('success', '已重试并写入：' + (r.done[0].title || '（无标题）'));
    } else {
      it.problem = ((r.skip[0] && r.skip[0].why) || '仍然没成功')
        + ' ｜ 原文：' + String(it.raw).slice(0, 120);
      writeFb(o);
      rerender();
      toast('warning', '还是没成功：' + ((r.skip[0] && r.skip[0].why) || '未知原因'));
    }
  }


  /* ---------- 页 4：反馈 = AI 提问箱（2026-12-02 重构）----------
   * 副 API 下线后，反馈不再是"AI 跑一次评价"，而是 AI 在 <world_edit> 里
   * 用 `?` 行提交它拿不准的判断（这条和正文冲突 / 缺依据 / 该不该删）。
   * 裁决在用户手里：去这条（看或改）→ 已处理；忽略 → 不再出现。
   *
   * 为什么保留这一页：主 API 现在能直接写设定，最危险的不是"没写"，
   * 而是"写错了没人知道"。把不确定项单独摘出来，比让它硬改安全得多。 */
  function fbPageHtml() {
    const fb = readFb();
    const open = fb.items.filter((x) => x && x.state === 'open');
    const done = fb.items.filter((x) => x && x.state === 'done').length;
    const ign = fb.items.filter((x) => x && x.state === 'ignored').length;

    /* 有「挡」类记录时才出现：它的用途单一 —— 把上一条回复里被挡下的操作重跑一次。 */
    /* 旧数据的 kind 是「问」，所以不能只看 kind —— 一并按 title 认。 */
    const isBlocked = (x) => !!x && (x.kind === '挡' || String(x.title || '') === '未生效的记录');
    /* v5.3.4：副 API 模式下主 AI 正文没有 <world_edit>（也不解析），「重扫上一条」永远会失败 → 不显示；
     * 管理员挡下的记录用卡片上的「重试 / 新建条目」处理。 */
    const canRescan = !mgrIsSub() && open.some(isBlocked);
    const head = '<div class="sjda-fbhead">'
      + '<span class="sjda-fbsum">' + (open.length
        ? ('<b>' + open.length + '</b> 条待裁决')
        : 'AI 提问箱') + '</span>'
      + (canRescan
        ? '<button class="sjda-mini sjda-mini-ai" data-sjda-fbrescan="1"'
          + ' title="把上一条 AI 回复里的 <world_edit> 重新解析并应用">重扫上一条</button>'
        : '')
      + '</div>';

    const note = '<div class="sjda-fbnote">'
      + '<b>问</b> = AI 拿不准来问你；<b>挡</b> = AI 写的操作被校验挡下（可「重试」或「新建条目」）。<b>你裁决</b>。'
      + '</div>';

    const list = open.length
      ? '<div class="sjda-fblist">' + fbCardsHtml(open) + '</div>'
      : '<div class="sjda-fbempty">'
        + '<div class="sjda-fbemptyi">◌</div>'
        + '<div class="sjda-fbemptyt">没有待裁决的问题</div>'
        + '<div class="sjda-fbemptyb">AI 拿不准时会在这里提问。<br>'
        + '空着是好事。</div>'
        + '</div>';

    const more = (done || ign)
      ? '<div class="sjda-fbmore" data-sjda-fbmore="1">已处理 ' + done + ' 条 · 已忽略 ' + ign + ' 条 › </div>'
        + (UI.fbMore ? '<div class="sjda-fblist sjda-fblist-old">'
          + fbCardsHtml(fb.items.filter((x) => x && x.state !== 'open')) + '</div>' : '')
      : '';

    /* 说明块只在真有卡片时出现 —— 空态正文已经解释过同一件事。
     * v5.2.0 迁移：「最近 AI 设定变更」明细卡从「注入」页移到本页底部（撤销本楼 / 锁定条目的入口与 AI 提问同页）。 */
    return head + (open.length ? note : '') + list + more + weRecentHtml();
  }


  /* ---------- 页 2：设定方向（2026-12-04 由"剧情方向"改造）----------
   * 方向 = 作者要**预先建好**的设定，是前瞻性的规划，不是这一轮的剧情任务。
   * 不要求 AI 在正文里"演出来"：它只影响记录时补哪些条目。
   *
   * 与旧版的差别（别把零件加回来）：
   *   · 删掉「时效」—— 目标是"建成为止"，不是"推几轮就停"；
   *   · 删掉「阶段」—— 那是剧情节奏的拆法；
   *   · 删掉「长设定」开关 —— 整页就是长设定，再挂一个开关只会自相矛盾。
   * 完成由作者勾「已达成」：脚本没有语义判断力，不猜"够没够"。
   */
  const DIR_CAT = { name: '设定方向', note: '本聊天 · 建完勾「已达成」', add: '新增设定方向' };
  const DIR_PH = '如：城南医院需要 2 名外科医生，要求女性；或：搭出城南医院的人员架构（院长 / 科室主任 / 主治 / 护士长）';
  let plotEdit = null;                 // null = 列表；{ cat, id }（id 为空 = 新建）
  /* 一行：状态徽标 + 文本 + 开/关 + 改 + 删。 */
  function plotRowHtml(cat, x, depth) {
    const alive = goalAlive(x);
    const isDone = x.done === true || goalAutoDone(x);
    const text = (x.kind === 'modify')
      ? ('改「' + (x.target || '未填目标') + '」：' + x.text)
      : (x.kind === 'auto'
        ? ('自动' + (x.target ? ('「' + x.target + '」') : '') + '：' + x.text)
        : x.text);
    let label;
    if (x.done === true) label = '已达成';
    else if (x.on === false) label = '已停用';
    else if (goalAutoDone(x)) label = '已达成';
    else if (x.kind === 'modify') label = '待改';
    else if (x.kind === 'auto') label = '待判断';
    else if (x.need) {
      /* 有分类才数得出来；没分类就只能说"要几条"。v3.1.1：进度 = 该方向新增了几条（原有条目不算）。 */
      const pr = x.cat ? goalProgress(x) : null;
      label = (pr ? pr.added : 0) + '/' + x.need + ' 条';
    } else label = '待建';
    const badgeCls = alive ? ' sjda-hkind-live' : (isDone ? ' sjda-hkind-done' : ' sjda-hkind-thorn');
    const key = cat + ':' + x.id;
    return '<div class="sjda-dirrow' + (alive ? ' sjda-dirlive' : ' sjda-dirdead') + '">'
      + '<div class="sjda-dirmain">'
      + '<div class="sjda-dirhead">'
      + '<span class="sjda-hkind' + badgeCls + '">' + esc(label) + '</span>'
      + (x.cat ? '<span class="sjda-dircat">' + esc(x.cat) + '</span>' : '')
      + '</div>'
      + '<span class="sjda-dirtxt">' + esc(text) + '</span>'
      + '</div>'
      + '<div class="sjda-diracts">'
      + (isDone ? '' : '<button class="sjda-mini" data-sjda-plottoggle="' + esc(key) + '"'
        + ' title="' + (alive ? '停用：不注入（内容留着）' : '启用：重新注入') + '">'
        + (alive ? '关' : '开') + '</button>')
      + '<button class="sjda-mini" data-sjda-plotedit="' + esc(key) + '">改</button>'
      + '<button class="sjda-mini sjda-mini-danger" data-sjda-plotdel="' + esc(key) + '">删</button>'
      + '</div>'
      + '</div>';
  }

  /* ---------- 设定方向页 ----------
   * 2026-12-04：语义从"这几轮往哪走"改成"设定要长成什么样"。
   * 页面结构照旧（列表 + 表单），去掉时效 / 阶段 / 长设定开关
   * —— 它们都是剧情方向的零件，留着只会让新语义读起来自相矛盾。 */
  function dirFormHtml() {
    const d = readGoals();
    const editing = plotEdit.id ? (d.list.find((x) => x.id === plotEdit.id) || null) : null;
    const curOn = editing ? (editing.on !== false) : true;
    const curDone = editing ? (editing.done === true) : false;
    /* v2.2.0 / v3.2.0：建设 / 修改 / 自动判断三类。编辑态类型锁定（要换类型 = 删了重建，成本极低），
     * 免得 build↔modify↔auto 切换时 need/target 字段语义互相踩踏。 */
    const kind = editing
      ? (editing.kind === 'modify' ? 'modify' : (editing.kind === 'auto' ? 'auto' : 'build'))
      : ((plotEdit && plotEdit.kind === 'build') ? 'build'
        : ((plotEdit && plotEdit.kind === 'modify') ? 'modify' : 'auto'));
    const need = editing ? (editing.need || 0) : 0;
    const cat = editing ? (editing.cat || '') : '';
    const sub = editing ? (editing.sub || '') : '';
    const target = editing ? (editing.target || '') : '';
    const delKey = 'dirs:' + (editing ? editing.id : '');

    return '\n'
      + '<div class="sjda-detailhead sjda-detailhead-edit">'
      + '<button class="sjda-mini" data-sjda-plotback="1">‹ 返回</button>'
      + '<span class="sjda-detailname">' + (editing ? '改设定方向' : DIR_CAT.add) + '</span>'
      + '<span class="sjda-grow"></span>'
      + '<button class="sjda-btn sjda-btn-primary" data-sjda-plotsave="1">'
      + (editing ? '保存' : '添加') + '</button>'
      + '</div>'
      + '<div class="sjda-form sjda-formpage">'
      + '<div class="sjda-formtitle">类型<span class="sjda-formnote">自动判断 = AI 自己决定新建还是修改；建设 = 建新条目；修改 = 改写已有条目</span></div>'
      + '<div class="sjda-goalkinds">'
      + '<label class="sjda-goalkind' + (kind === 'auto' ? ' sjda-goalkind-on' : '') + (editing ? ' sjda-goalkind-lock' : '') + '">'
      + '<input type="radio" name="sjda-goalkind" data-sjda-goalkind="auto"'
      + (kind === 'auto' ? ' checked' : '') + (editing ? ' disabled' : '') + '><span>自动判断</span></label>'
      + '<label class="sjda-goalkind' + (kind === 'build' ? ' sjda-goalkind-on' : '') + (editing ? ' sjda-goalkind-lock' : '') + '">'
      + '<input type="radio" name="sjda-goalkind" data-sjda-goalkind="build"'
      + (kind === 'build' ? ' checked' : '') + (editing ? ' disabled' : '') + '><span>建设</span></label>'
      + '<label class="sjda-goalkind' + (kind === 'modify' ? ' sjda-goalkind-on' : '') + (editing ? ' sjda-goalkind-lock' : '') + '">'
      + '<input type="radio" name="sjda-goalkind" data-sjda-goalkind="modify"'
      + (kind === 'modify' ? ' checked' : '') + (editing ? ' disabled' : '') + '><span>修改</span></label>'
      + '</div>'

      + '<div class="sjda-formtitle" style="margin-top:12px">要求<span class="sjda-formnote">写成可核对的一句话</span></div>'
      + '<textarea class="sjda-input sjda-plotta" data-sjda-plottext style="min-height:72px"'
      + ' placeholder="' + esc(DIR_PH) + '">' + (editing ? esc(editing.text) : '') + '</textarea>'
      + '<div class="sjda-formhint">写「要建成 / 改成什么样」（如「城南医院需要 2 名外科医生」）；不写剧情（如「让主角去医院」）。</div>'

      + '<div data-sjda-onlymodify style="display:' + (kind !== 'build' ? '' : 'none') + '">'
      + '<div class="sjda-formtitle" style="margin-top:12px">目标条目<span class="sjda-formnote">修改类必填；自动判断类可留空</span></div>'
      + '<input class="sjda-input" data-sjda-goaltarget maxlength="60" value="' + esc(target) + '"'
      + ' placeholder="如：老陈（<world_auto> 里那条的标题；自动判断类留空由 AI 自己找）">'
      + '</div>'

      + '<div class="sjda-formtitle" style="margin-top:12px">落到分类<span class="sjda-formnote">可留空（由 AI 判断）</span></div>'
      + '<select class="sjda-input" data-sjda-goalcat>'
      + '<option value="">（由 AI 判断）</option>'
      + CAT_DEFS.map((d) => '<option value="' + esc(d.name) + '"' + (d.name === cat ? ' selected' : '') + '>' + esc(d.name) + '</option>').join('')
      + '</select>'
      + '<div data-sjda-goalsubbox>' + (() => {
        const def = catDef(cat);
        if (!def || !def.subs) return '';
        return '<div class="sjda-formtitle" style="margin-top:12px">二级<span class="sjda-formnote">可留空</span></div>'
          + '<select class="sjda-input" data-sjda-goalsub><option value="">（不限）</option>'
          + def.subs.map((sv) => '<option value="' + esc(sv) + '"' + (sv === sub ? ' selected' : '') + '>' + esc(sv) + '</option>').join('')
          + '</select>';
      })() + '</div>'

      + '<div data-sjda-onlybuild style="display:' + (kind === 'build' ? '' : 'none') + '">'
      + '<div class="sjda-formtitle" style="margin-top:12px">要新增几条<span class="sjda-formnote">0 = 不限；原有条目不算进度</span></div>'
      + '<input class="sjda-input" type="number" min="0" max="99" inputmode="numeric"'
      + ' data-sjda-goalneed value="' + (need || '') + '" placeholder="如：2（要新增 2 条；0 或留空 = 不限条数）">'
      + '</div>'

      + '<label class="sjda-secrow" style="margin-top:10px"><input type="checkbox" data-sjda-ploton'
      + (curOn ? ' checked' : '') + '> 启用'
      + '<span>关掉不注入（留着）。</span></label>'
      + (editing
        ? '<label class="sjda-secrow"><input type="checkbox" data-sjda-goaldone'
          + (curDone ? ' checked' : '') + '> 已达成'
          + '<span>勾上不再注入；条数够 / 目标条目已改写会自动标记，也可手动勾。</span></label>'
        : '')
      + (editing
        ? '<button class="sjda-btn sjda-formdel" data-sjda-plotdel="' + esc(delKey) + '">删除这一条</button>'
        : '')
      + '</div>';
  }

  function dirListHtml() {
    const d = readGoals();
    const n = d.list.length;
    const alive = d.list.filter(goalAlive).length;
    const subMode = mgrIsSub();
    const o = readOps();
    const dl = subMode ? (o.dirLast || null) : null;
    const rows = n
      ? '<div class="sjda-dirstate">' + d.list.map((x) => plotRowHtml('dirs', x, 0)).join('') + '</div>'
      : '<div class="sjda-relempty">还没有设定方向。点下面「＋ 新增设定方向」加一条。</div>';
    /* v5.2.0 优化 4：副 API 模式下给活跃方向一个「立即执行」入口（否则要等下一轮 AI 回复后才由管理员执行 → 晚一轮）。 */
    const canRun = subMode && alive > 0;
    const runBtn = canRun
      ? '<button class="sjda-btn sjda-btn-primary" data-sjda-dirrun="1" title="让副 API 管理员现在按跟踪中的方向建 / 改设定（不用等下一轮回复；只执行方向，不处理正文其它新信息、不整理）">立即执行</button>'
      : '';
    const newBtnCls = canRun ? 'sjda-btn' : 'sjda-btn sjda-btn-primary';
    const subHint = subMode
      ? '<div class="sjda-formhint" style="margin-bottom:8px">副 API 托管中：设定方向随每轮管理员执行；点上方「立即执行」可让管理员现在只按方向建 / 改设定（不用等下一轮回复）。结果挂在最近一条 AI 楼层上，随删楼 / 撤销本层回退。</div>'
      : '';
    const lastHtml = dl
      ? '<div class="sjda-formhint" data-sjda-dirlast="1" style="margin-bottom:8px">上次立即执行：' + esc(agoText(dl.at))
        + (dl.floor ? (' · 第 ' + dl.floor + ' 楼后') : '')
        + (dl.err ? (' · <b style="color:var(--sjda-danger)">失败：' + esc(String(dl.err).slice(0, 100)) + '</b>')
          : (' · 生效 ' + (dl.n || 0) + ' 条' + (dl.skipN ? (' · 跳过 ' + dl.skipN + ' 条（反馈页可查）') : '')))
        + (dl.model ? (' · ' + esc(String(dl.model))) : '') + '</div>'
      : '';
    return '<div class="sjda-secthead">'
      + '<span class="sjda-secttitle">' + esc(DIR_CAT.name)
      + (n ? (' · 跟踪 ' + alive + '/' + n + ' 条') : '') + '</span>'
      + '<span class="sjda-grow"></span>'
      + '<button class="sjda-btn" data-sjda-assist="dir" title="与副 API 多轮聊需求，自动配套创建设定与设定方向（先审单再落盘）">💬 聊需求共创</button>'
      + runBtn
      + '<button class="' + newBtnCls + '" data-sjda-plotnew="dirs">＋ '
      + esc(DIR_CAT.add) + '</button>'
      + '</div>'
      + subHint + lastHtml + rows
      + '<details class="sjda-helpbox"' + (n ? '' : ' open') + '>'
      + '<summary>用法说明与示例</summary>'
      + '<div class="sjda-sheetnote" style="margin-top:6px">'
      + '<b>设定方向</b> = 你要 AI 预先建好 / 改好的设定（不是剧情任务）：'
      + '<b>自动判断（默认）</b>只写要求，AI 自己看现有条目决定新建还是修改（做完报 ! 行自动达成）；'
      + '<b>建设</b>写要建成什么样（每轮补 1~3 条，够数停）；<b>修改</b>指定已有条目 + 要改成什么样。'
      + '不要求正文使用；条数够 / 目标条目已改写 / AI 报达成会<b>自动标记「已达成」</b>（也可手动勾）。'
      + '</div>'
      + '<div class="sjda-sheetnote">执行方式：<b>主 API 写入</b>模式 → 随你下一轮发送由主 AI 按 &lt;setting_goal&gt; 补设定；<b>副 API 接管</b>模式 → 默认随每轮管理员执行，也可点上方「<b>立即执行</b>」马上只执行跟踪中的方向（不用等下一轮回复）。</div>'
      + '<div class="sjda-sheetnote">例：自动判断「老陈其实是主角的叔叔」或「世界规则：所有人到午夜忘记名字」；'
      + '建设「城南医院需要 2 名外科医生，女性」；修改「把『老陈』改成：其实是码头帮的暗桩」。</div>'
      + '</details>';
  }

  function dirsPageHtml() {
    return (plotEdit && plotEdit.cat === 'dirs') ? dirFormHtml() : dirListHtml();
  }

  /* 记录规则（2026-12-03：从世界书搬到这里）。
   *
   * 为什么搬：世界书那条在 `position: 0`（角色卡之前），离生成隔着一整段设定与历史，
   * 模型常把它当背景资料读过去 —— 真机表现就是"正文压根不记录"。
   * 现在放在 IN_CHAT d1 的**最后一块**（比 <world_auto> 更贴近生成），
   * 并且每轮动态告诉它「这一轮新增允不允许」，免得它白写一堆会被拒的 +。
   *
   * 写法遵循项目里验证过的四条：祈使句 + 触发器（三种情况）+ 完成态（区块在正文最后）
   * + 一行示例（示例才照抄；只给行格式模型会自造标签）。
   */
  function recordBlock(hasBody) {
    /* 空设定不注入：没有条目时 AI 也没有可改的东西，规则只会白占体量。 */
    if (!hasBody) return '';
    const allowAdd = goalActive();
    const cap = allowAdd ? WE_MAX_NEW : WE_BASE_NEW;
    /* 动态块只负责「轮到这一步了 + 本轮变量 + 历史例外 / 关系短示例 / 地理归位」；
     * 键表、完整示例、关系规范表、历史口径都在常驻世界书「写入协议」里（不重复键表）。
     * 示例全部用中性名（沈砚 / 林知夏 / 青锋剑 / 青龙会 / 三年前的大火 / 北京），
     * 不用分类名当占位（防模型照抄 `= 角色｜角色｜…`）。 */
    const firstLine = allowAdd
      ? '【这轮写完后，最后一步】**本轮有「设定方向」在跟踪（见 <setting_goal>）—— 必须按它更新设定后再写 <world_edit>**：'
        + '缺的用 + 新建（本轮最多 ' + cap + ' 条），要改的用 ~ 改写；'
        + '**即使正文没有出现新名字 / 没有变化，也必须在正文最末写 <world_edit>**。'
        + '若正文另有新名字 / 已有条目的新信息（把「不详」补成正文写明的值、处境变化），照常一并记录（改已有条目用 ~，只写新写明的字段）；角色「当前动作」或「内心想法」变了用 ~ 角色｜名｜当前动作:…（或 内心想法:…）覆盖（只写当下，变了才写）；正文只暗示或没交代的旧背景 / 旧事出现时，即使没有新名字也补一条 + 历史。'
        + '符号照抄常驻协议、别自造。'
      : '【这轮写完后，最后一步】这一轮出现新名字、已有条目有了新信息（把「不详」补成正文写明的值，或处境变了）、或上一轮记的和正文对不上时，'
        + '按常驻的「设定写入协议」在正文最末写 <world_edit> 区块（改已有条目用 ~，只写新写明的字段）；角色「当前动作」或「内心想法」变了用 ~ 角色｜名｜当前动作:…（或 内心想法:…）覆盖（只写当下，变了才写）；'
        + '正文只暗示或没交代的旧背景 / 旧事出现时，即使没有新名字也补一条 + 历史；'
        + '**都没有就不写**，符号照抄常驻协议、别自造。';
    /* v6.5.0：遵守 isCatOff() —— 停用分类不出现在示例 / 关系提示里 */
    const relExs = [];
    if (!isCatOff('角色')) relExs.push('= 沈砚｜林知夏｜甲称:同学｜乙称:同桌');
    if (!isCatOff('角色') && !isCatOff('地理环境')) relExs.push('= 林知夏｜北京｜常住地址');
    if (!isCatOff('器物') && !isCatOff('角色')) relExs.push('= 青锋剑｜林知夏｜归属');
    if (!isCatOff('角色') && !isCatOff('势力组织')) relExs.push('= 林知夏｜青龙会｜甲称:学生');
    if (!isCatOff('势力组织') && !isCatOff('地理环境')) relExs.push('= 青藤中学｜北京｜位置｜甲称:主校区');
    if (!isCatOff('历史') && !isCatOff('角色')) relExs.push('= 三年前的大火｜林知夏｜关联');
    const lines = [
      '<world_edit_rule>',
      firstLine,
      relExs.length ? ('关系不写进字段，用 = 行（甲称:X＝甲是乙的X；可加乙称:Y＝乙是甲的Y）：' + relExs.join('；') + '。') : '',
      (!isCatOff('势力组织') && !isCatOff('地理环境')) ? '位置只挂最具体一处（有下级就别再挂上级）；多校区各一条、甲称写校区名。' : '',
      !isCatOff('地理环境') ? '地理：需要上级才建上级；建好上级就把该挂其下的条目用 ~ 地理环境｜子条目｜上级:新上级 移入。' : '',
      '· 本轮最多 ' + cap + ' 条新增（字段键照常驻协议；正文写明的照抄，不许用「不详」盖掉已有值；+ 只新建，改已有用 ~）；'
        + (allowAdd ? '改（~）、关系（=）与方向达成（!）不占额度' : '（有「设定方向」在跟踪时放宽到 ' + WE_MAX_NEW + ' 条）；改、关系、删、提问不限')
        + '。',
      '</world_edit_rule>',
    ].filter(Boolean);
    return '\n' + lines.join('\n');
  }

  function weLastInfo() {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { /* 没聊天 */ }
    const lastIdx = arr.length - 1;
    const o = readOps();
    const last = o.last;
    if (!last) return { state: 'none' };
    const at = Number(last.mesId);
    if (at !== lastIdx) return { state: 'stale', at: at + 1, cur: lastIdx + 1 };
    const raw = Number(last.raw) || 0;
    if (!raw) return { state: 'empty' };
    return { state: 'ok', n: Number(last.n) || 0, skip: Number(last.skipN) || 0, raw: raw };
  }

  /* 「最近一次设定维护」四分诊卡（v2.1.0 U5：从作弊页挪到**注入页顶部** ——
   * 它是"看状态"的分诊台，不是作弊能力；想确认"这轮记了没"去注入页看，与注入原文同页核对。
   * 三态：没写区块（none）/ 区块在旧楼（stale）/ 区块没可识别行（empty）/ 正常（计数）。 */
  function weDiagCardHtml() {
    /* v5.2.0：副 API 接管模式 —— 维护结果看管理员状态，不提示主 AI 写区块 / 新增额度。 */
    if (mgrIsSub()) {
      const o = readOps();
      const ml = o.mgrLast || null;
      let diag;
      if (!ml && mgrOpeningOnlyNow() && mgrCfg().skipOpeningFloor !== false) {
        diag = '等待开局（第 0 楼未自动整理；选好开场白后可点「管理本层」或发首条消息后一并整理）。';
      } else if (!ml) {
        diag = '还没有管理员管理记录：主 AI 回复落定后会自动调用副 API 管理员；也可点标题栏「管理本层」。';
      } else if (ml.err) {
        diag = '最近一次管理（第 ' + (ml.floor || '?') + ' 楼）失败：' + String(ml.err);
      } else {
        diag = '最近一次管理：第 ' + (ml.floor || '?') + ' 楼 · 生效 ' + (ml.n || 0) + ' 条'
          + (ml.skipN ? '，跳过 ' + ml.skipN + ' 条（原因见「反馈」页）' : '')
          + (ml.undo ? ' · 已撤销本层' : '') + '。';
      }
      return '<div class="sjda-sheetnote" style="margin-top:0">'
        + '<b>最近一次设定维护 · 副 API 管理员</b><br>' + esc(diag)
        + '<br>管理员单批上限：<b>' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增</b>'
        + '（主 AI 只写正文：不注入 &lt;world_edit_rule&gt; / 设定方向 / 玩家维护提示；记录与整理由管理员一次完成，改动明细见「反馈」页）'
        + '</div>';
    }
    const info = weLastInfo();
    let diag;
    if (info.state === 'none') {
      diag = '还没读到过记录区块。若 AI 一直写正文却从不记录，先看下面注入原文里有没有 <world_edit_rule>；'
        + '有的话说明规则没被遵守（换更强的模型，或把这一步写进方向页）。';
    } else if (info.state === 'stale') {
      diag = '最近一次记录在第 ' + info.at + ' 楼；当前最后一条（第 ' + info.cur + ' 楼）里没有区块。';
    } else if (info.state === 'empty') {
      diag = '最后一条 AI 回复里有 <world_edit> 区块，但里面没有可识别的行 —— 格式写歪了。';
    } else {
      diag = '最后一条 AI 回复：读到 ' + info.raw + ' 行，生效 ' + info.n + ' 条'
        + (info.skip ? '，挡下 ' + info.skip + ' 条（原因见「反馈」页）' : '') + '。';
    }
    return '<div class="sjda-sheetnote" style="margin-top:0">'
      + '<b>最近一次设定维护</b><br>' + esc(diag)
      + '<br>新增额度：<b>' + (goalActive()
        ? WE_MAX_NEW + ' 条/轮（有设定方向在跟踪）'
        : WE_BASE_NEW + ' 条/轮 —— 想放宽到 ' + WE_MAX_NEW + ' 条，去「设定方向」页加一条目标')
      + '</b>'
      + '</div>';
  }

  /* 3B：把一条 <world_edit> 原文整理成可读摘要（供 toast 与「最近 AI 设定变更」明细复用）。 */
  function weFormatOpLabel(raw, fallbackTitle, updated) {
    const op = weParseLine(raw);
    if (!op) {
      const t = String(fallbackTitle || raw || '').trim().slice(0, 32);
      return { sym: '·', cat: '', title: t, brief: t || '设定变更', body: '' };
    }
    const p = op.parts || [];
    const symShow = (op.sym === '+' && updated) ? '~' : op.sym;
    if (op.sym === '+' || op.sym === '~' || op.sym === '-') {
      const cat = String(p[0] || '').trim();
      const title = String(p[1] || fallbackTitle || '').trim();
      const rest = (op.parts || []).slice(2).map((x) => String(x == null ? '' : x).trim()).filter(Boolean).join('｜');
      const brief = symShow + ' ' + (cat ? (cat + '「' + (title || '无标题') + '」') : (title || '无标题'));
      return { sym: symShow, cat: cat, title: title, brief: brief, body: rest };
    }
    if (op.sym === '=') {
      const title = (String(p[0] || '').trim() || '?') + ' ↔ ' + (String(p[1] || '').trim() || '?');
      return { sym: '=', cat: '', title: title, brief: (op.del ? '- = 解除关系「' : '= 关系「') + title + '」', body: p.slice(2).join('｜') };
    }
    if (op.sym === '!') {
      const t = String(p[1] || p[0] || fallbackTitle || '').trim();
      return { sym: '!', cat: '', title: t, brief: '! 达成「' + t.slice(0, 18) + '」', body: '' };
    }
    if (op.sym === '?') {
      const obj = String(p[0] || '').trim();
      const q = String(p[1] || '').trim();
      return { sym: '?', cat: '', title: obj || '提问', brief: '? ' + (obj || '提问') + (q ? ('：' + q.slice(0, 18)) : ''), body: q };
    }
    if (op.sym === '#') {
      const t = p.join(' ').trim();
      return { sym: '#', cat: '', title: t, brief: '# 分类 ' + t, body: '' };
    }
    if (op.sym === '$') {
      const k = String(p[0] || '').trim();
      const t = p.slice(1).join('｜');
      return { sym: '$', cat: '', title: t || k, brief: '$ 玩家·' + k + ' ' + t.slice(0, 24), body: t };
    }
    return { sym: op.sym || '·', cat: '', title: String(fallbackTitle || ''), brief: String(raw || '').slice(0, 32), body: '' };
  }

  function weFindLiveItem(base, catName, title) {
    const t = String(title || '').trim();
    if (!t || !base) return null;
    const rc = weResolveCat(catName || '');
    if (rc && !rc.badSub) {
      const loc = weLocateItem(base, rc.cat, t, rc.sub);
      if (loc.ok) return loc.item;
    }
    for (const c of (base.cats || [])) {
      if (!c || c.name === REL_CAT_NAME) continue;
      const hit = (c.items || []).find((it) => it && !it.rel && String(it.title || '').trim() === t);
      if (hit) return hit;
    }
    return null;
  }

  /* 3B：撤销某一楼层的 AI 设定改动（把该楼 patch 置空并标 undone=true → 幂等防重复应用，再重放现存楼层）。 */
  function weUndoFloor(key) {
    const k = String(key || '');
    if (!k) return false;
    if (isLegacyChat()) { toast('warning', '旧结构为只读，请先迁移后再操作。'); return false; }
    const o = readOps();
    const p = o.patches && o.patches[k];
    if (!p || !Array.isArray(p.lines) || !p.lines.length) {
      toast('warning', '这一楼已没有可撤销的 AI 改动。');
      return false;
    }
    const w = hostWin();
    if (w && w.confirm && !w.confirm('撤销这一楼 AI 写进设定的全部改动？（不影响聊天正文）')) return false;
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const before = weRebuild(arr.length, o);
    let cur = null;
    try { cur = normBase(readBase()); } catch (e) { cur = null; }
    if (!before || !cur || weStable(before.base) !== weStable(cur)) {
      toast('warning', '当前设定已与历史基线不一致，为防误删已取消自动撤销（请手动调整条目）。');
      return false;
    }
    o.patches[k] = { fp: p.fp || '', lines: [], undone: true, at: Date.now() };
    /* v5.2.0 优化 4：挂在这一楼的「设定方向立即执行」批次也一起撤销（它们可能依赖本楼补丁建出的内容，留着会回放出残结果） */
    if (o.dirPatches && o.dirPatches[k]) delete o.dirPatches[k];
    if (o.last && o.last.fp && p.fp && o.last.fp === p.fp) o.last.undone = true;
    const st = weRebuild(arr.length, o);
    if (!st) {
      toast('warning', '当前没有基线快照，无法自动撤销。');
      return false;
    }
    weCommit(st);
    writeOps(o);
    try { inject(); } catch (e) {}
    rerender();
    toast('success', '已撤销该楼层的 AI 设定改动。');
    return true;
  }

  /* 3B：在变更明细里一键锁定 / 解锁条目（防 AI 后续再改歪或误删）。 */
  function weToggleLock(itemId) {
    const base = readBase();
    const loc = findItemById(base, itemId);
    if (!loc || !loc.item || loc.item.rel) {
      toast('warning', '找不到这条设定（可能已被删除）。');
      return false;
    }
    const next = !(loc.item.lock === true);
    if (next) loc.item.lock = true; else delete loc.item.lock;
    writeBase(base);
    rerender();
    toast('success', next
      ? ('已锁定「' + (loc.item.title || '无标题') + '」：AI 以后不能改或删')
      : ('已解锁「' + (loc.item.title || '无标题') + '」'));
    return true;
  }

  /* 3B：「最近 AI 设定变更」明细卡（仅展示最近 5 层有生效改动的楼层，绝不挂到聊天每楼层）。
   * v5.2.0：挂在「反馈」页底部（不再放注入页）。 */
  function weRecentHtml() {
    const o = readOps();
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const floors = [];
    for (let i = arr.length - 1; i >= 0 && floors.length < 5; i--) {
      const msg = arr[i];
      if (!msg || msg.is_user) continue;
      const k = weKey(msg);
      const p = o.patches && o.patches[k];
      if (!p || p.undone || !Array.isArray(p.lines) || !p.lines.length) continue;
      floors.push({ floor: i + 1, key: k, at: p.at || 0, lines: p.lines, canUndo: true });
    }
    /* 若用户刚手动锁定/修改过条目（推进了基线清空了 patches），仍保留最近一次变更记录供查看与锁定 */
    if (!floors.length && o.last && !o.last.undone && Array.isArray(o.last.lines) && o.last.lines.length) {
      floors.push({
        floor: (Number(o.last.mesId) >= 0 ? Number(o.last.mesId) + 1 : 0),
        key: '',
        at: o.last.at || 0,
        lines: o.last.lines,
        canUndo: false,
      });
    }
    if (!floors.length) return '';
    const base = readBase();
    const symCls = (s) => (s === '+' ? 'add' : (s === '~' ? 'upd' : (s === '-' ? 'del' : (s === '=' ? 'rel' : 'other'))));
    const blocks = floors.map((fl) => {
      const seenRaw = new Set();
      const rows = [];
      for (const raw of fl.lines) {
        if (!raw || seenRaw.has(raw)) continue;
        seenRaw.add(raw);
        const info = weFormatOpLabel(raw);
        const live = (info.sym === '+' || info.sym === '~') ? weFindLiveItem(base, info.cat, info.title) : null;
        const snip = info.body ? info.body.replace(/\s+/g, ' ').slice(0, 54) + (info.body.length > 54 ? '…' : '') : '';
        const acts = live
          ? ('<div class="sjda-weacts">'
            + '<button class="sjda-mini" data-sjda-gotoitem="' + esc(live.id) + '">查看</button>'
            + '<button class="sjda-mini' + (live.lock ? ' sjda-tgl-on' : '') + '" data-sjda-welock="' + esc(live.id) + '"'
            + ' title="' + (live.lock ? '已锁定：AI 不能改或删。点一下解锁' : '锁定这一条：AI 以后不能改或删') + '">'
            + (live.lock ? '🔒 已锁' : '🔒 锁定') + '</button>'
            + '</div>')
          : '';
        rows.push('<div class="sjda-werow">'
          + '<span class="sjda-wesym sjda-wesym-' + symCls(info.sym) + '">' + esc(info.sym) + '</span>'
          + '<div class="sjda-wemain">'
          + '<div class="sjda-wetitle">' + esc(info.cat ? (info.cat + ' · ' + (info.title || '无标题')) : (info.title || info.brief)) + '</div>'
          + (snip ? '<div class="sjda-wesnip">' + esc(snip) + '</div>' : '')
          + '</div>'
          + acts
          + '</div>');
      }
      const headLeft = (fl.floor ? ('第 ' + fl.floor + ' 楼') : '最近一次')
        + (fl.at ? (' · ' + agoText(fl.at)) : '');
      const undoBtn = fl.canUndo
        ? '<button class="sjda-mini sjda-mini-danger" data-sjda-weundo="' + esc(fl.key) + '" title="撤销这一楼 AI 写进设定的全部改动（不影响聊天正文）">撤销本楼</button>'
        : '<span class="sjda-weflag">已手动更新基线</span>';
      return '<div class="sjda-wefloor">'
        + '<div class="sjda-wefhead"><span>' + esc(headLeft) + '</span>' + undoBtn + '</div>'
        + rows.join('')
        + '</div>';
    }).join('');
    return '<div class="sjda-injblock" data-sjda-werecent="1">'
      + '<div class="sjda-injhead">最近 AI 设定变更<span class="sjda-injmeta">近 ' + floors.length + ' 轮</span></div>'
      + '<div class="sjda-injbody">' + blocks + '</div>'
      + '</div>';
  }

  /* 解析 "cat:id" 这种键。只切第一个冒号 —— id 理论上可能带冒号。 */
  function plotKey(k) {
    const s = String(k == null ? '' : k);
    const i = s.indexOf(':');
    if (i < 0) return null;
    const cat = s.slice(0, i);
    if (cat !== 'dirs') return null;
    return { cat: cat, id: s.slice(i + 1) };
  }

  /* 保存当前表单。方向：文本或轮数变了 → 重新计时（改了方向就该从这一刻重新数）。 */
  function plotSaveForm() {
    const root = panelRoot();
    if (!root || !plotEdit) return;
    const cat = plotEdit.cat;
    const txt = String((root.querySelector('[data-sjda-plottext]') || {}).value || '').trim();
    if (!txt) { toast('warning', '写一句话再保存。'); return; }
    const on = !!(root.querySelector('[data-sjda-ploton]') || {}).checked;

    if (cat === 'dirs') {
      const catName = String((root.querySelector('[data-sjda-goalcat]') || {}).value || '').trim().slice(0, 24);
      const subName = String((root.querySelector('[data-sjda-goalsub]') || {}).value || '').trim().slice(0, 24);
      const need = Math.max(0, Math.min(99,
        parseInt((root.querySelector('[data-sjda-goalneed]') || {}).value, 10) || 0));
      const doneEl = root.querySelector('[data-sjda-goaldone]');
      const done = !!(doneEl && doneEl.checked);
      const d = readGoals();
      /* v2.2.0 / v3.2.0：类型。编辑态类型锁定 → 沿用存储里的 kind；新建默认自动判断，读单选。 */
      let kind = 'auto', target = '';
      if (plotEdit.id) {
        const old = d.list.find((x) => x.id === plotEdit.id);
        kind = old && old.kind === 'modify' ? 'modify' : (old && old.kind === 'auto' ? 'auto' : 'build');
      } else {
        const kEl = root.querySelector('[data-sjda-goalkind]:checked')
          || root.querySelector('[data-sjda-goalkind]');
        const kv = kEl ? kEl.getAttribute('data-sjda-goalkind') : '';
        kind = kv === 'modify' ? 'modify' : (kv === 'build' ? 'build' : 'auto');
      }
      if (kind !== 'build') {
        target = String((root.querySelector('[data-sjda-goaltarget]') || {}).value || '').trim().slice(0, 60);
        if (kind === 'modify' && !target) { toast('warning', '修改类方向要填「目标条目」（改哪一条）。'); return; }
      }
      if (plotEdit.id) {
        const it = d.list.find((x) => x.id === plotEdit.id);
        if (it) {
          const oldKind = it.kind === 'modify' ? 'modify' : (it.kind === 'auto' ? 'auto' : 'build');
          const oldTarget = String(it.target || '');
          const dirChanged = (it.text !== txt || String(it.cat || '') !== catName || String(it.sub || '') !== subName
            || oldKind !== kind || oldTarget !== (kind !== 'build' ? target : ''));
          it.text = txt; it.cat = catName; it.kind = kind;
          if (subName) it.sub = subName; else delete it.sub;
          it.target = (kind !== 'build') ? target : '';
          it.need = (kind === 'build') ? need : 0; it.on = on; it.done = done;
          /* v3.1.1：改了方向内容 / 分类 → 计数基线重取当前分类条数（进度重新从 0 开始）；
           * 只改条数 / 启停 → 保留原基线，已有进度不清零。自动判断 / 修改类不需要基线。 */
          if (kind !== 'build') it.base = 0;
          else if (dirChanged || typeof it.base !== 'number' || it.base < 0) it.base = goalCatCount(catName, subName);
        }
      } else {
        d.list.push({ id: newId(), kind: kind, target: (kind !== 'build') ? target : '', text: txt, cat: catName,
          sub: subName || undefined,
          need: (kind === 'build') ? need : 0,
          base: (kind === 'build') ? goalCatCount(catName, subName) : 0,
          on: on, done: done, from: aiDepth() });
      }
      writeGoals(d);
    }
    plotEdit = null;
    try { inject(); } catch (e) {}
    rerender({ top: true });
    toast('success', '已保存。');
  }

  function plotToggleItem(cat, id) {
    const d = readGoals();
    const it = d.list.find((x) => x.id === id);
    if (!it) return;
    it.on = (it.on === false);
    writeGoals(d);
    try { inject(); } catch (e) {}
    rerender();
  }

  function plotDelItem(cat, id) {
    const w = hostWin();
    const d = readGoals();
    const one = d.list.find((x) => x.id === id);
    if (!one) return;
    if (w.confirm && !w.confirm('删掉这条设定方向？\n「' + one.text + '」\n（建好的条目不会跟着删）')) return;
    d.list = d.list.filter((x) => x.id !== id);
    writeGoals(d);
    plotEdit = null;
    try { inject(); } catch (e) {}
    rerender({ top: true });
  }

  function injPageHtml() {
    const v = injectView();                        // 与真正注入**同源**（v2.6.1）
    const ab = v.base;
    const abBody = injectBody(ab);                 // v6.5.0：正文只生成一次（预览 / 视角同源判断共用）
    const body = macroResolve(injectFullText(v, abBody));
    const nInj = countRenderItems(ab);
    let nConst = 0, nTrig = 0;
    for (const c of (ab.cats || [])) for (const it of (c.items || [])) {
      if (it.rel) continue;                                   // 关系不是独立条目
      if (Array.isArray(it.trigger) && it.trigger.length) nTrig++; else nConst++;
    }
    const sz = sizeReport(ab, readBase());
    const maxCat = sz.cats.length ? sz.cats[0].chars : 0;
    const distRows = sz.cats.map((x) => {
      const pct = maxCat ? Math.max(4, Math.round(x.chars / maxCat * 100)) : 0;
      return '<div class="sjda-distrow">'
        + '<span class="sjda-distname">' + esc(x.name) + '</span>'
        + '<span class="sjda-distbar"><i style="width:' + pct + '%"></i></span>'
        + '<span class="sjda-distnum">' + x.chars + ' 字' + (sz.sumCats ? ' · ' + Math.round(x.chars / sz.sumCats * 100) + '%' : '') + '</span>'
        + '</div>';
    }).join('');

    const relTotal = relItems(readBase()).length;   // 全部关系条数
    const szTip = sz.total > SIZE_WARN
      ? '<div class="sjda-injtip sjda-injtip-warn">总字数 ' + sz.total + '，超过建议上限 ' + SIZE_WARN + ' —— 偏大的多是常驻条目，建议给只在特定情境才相关的加触发词。</div>'
      : '<div class="sjda-injtip">总字数 ' + sz.total + '，在建议上限 ' + SIZE_WARN + ' 以内。</div>';

    /* 常驻大户（2026-12-04）：用户反馈"设定基本都是常驻" —— 光说总字数没用，
     * 要指出**具体是哪几条**在吃体量。只算没有触发词、且正文 ≥30 字的（太短的提醒也没意义）。 */
    const bigConst = [];
    for (const c of (readBase().cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || it.rel || !isItemOn(it)) continue;
        if (isPlayerItem(it) && !isGodMode()) continue;
        if (Array.isArray(it.trigger) && it.trigger.length) continue;
        const n = fieldsText(it, c.name, it.sub, PLAN_FIELD_KEYS).length;
        if (n >= 30) bigConst.push({ id: String(it.id || ''), t: String(it.title || '（无标题）'), n: n });
      }
    }
    bigConst.sort((a, b) => b.n - a.n);
    const topConst = bigConst.slice(0, 3);
    /* v2.1.0（U3）：大户名字做成直达按钮 —— 原提示只说"去条目里填"，用户还得自己翻分类找。 */
    const constTip = topConst.length
      ? '<div class="sjda-injtip">常驻大户：'
        + topConst.map((x) => '<button class="sjda-mini" data-sjda-gotoitem="' + esc(x.id) + '">' + esc(x.t) + '</button>（' + x.n + ' 字）').join('、')
        + ' —— 点名字直达条目，给它填「触发词」，就能把它从每轮注入里省掉。</div>'
      : '';

    /* 命中记录：与注入同一套口径（readHits 存的就是"第几楼提到"）。 */
    const hits = readHits();
    const len = chatLen();
    const hitRows = [];
    for (const c of (ab.cats || [])) for (const it of (c.items || [])) {
      const at = (hits && typeof hits[it.id] === 'number') ? hits[it.id] : null;
      if (at != null && isEntryActive(it, hits, len)) {
        const sticky = (it.sticky != null) ? it.sticky : 1;
        const left = Math.max(0, sticky - (len - 1 - at));
        hitRows.push('<div class="sjda-kv"><span class="sjda-k">' + esc(String(it.title || '（无标题）')) + '</span>'
          + '<span class="sjda-v">第 ' + (at + 1) + ' 楼 · 粘性剩 ' + left + ' 轮'
          + (it.rel ? ' · 关系' : '') + '</span></div>');
      }
    }
    const hitHtml = hitRows.length
      ? hitRows.join('')
      : '<div class="sjda-injtip">本轮没有靠触发词命中的条目（常驻条目不需要命中）。</div>';

    /* v6.1.1：剧情块（当前场景 / 大总结 / 未总结事件）不在条目里、也不进体量分布，单独标出来让作者看得到 */
    const storyInj = storyInjectText(readBase());
    const bpInj = (typeof bpInjectBlock === 'function') ? bpInjectBlock(readBase()) : '';
    const bpInjBlock = '<div class="sjda-injblock" data-sjda-injbp="1"><div class="sjda-injhead">长篇蓝图（软背景）<span class="sjda-injmeta">' + (bpInj ? (bpInj.trim().length + ' 字 · 按需唤醒') : '无') + '</span></div>'
      + '<div class="sjda-injbody">' + (bpInj
        ? '<div class="sjda-injtip">仅注入当前活跃幕命中触发词或手动钉选的节点/伏笔/历史卷摘要，<b>所有幕后真相（secret）物理隔离绝不进入此处</b>。当前拼出来的内容：</div><pre class="sjda-injtext sjda-injstorytext">' + esc(bpInj.trim()) + '</pre>'
        : '<div class="sjda-injtip">无（按需唤醒 · 未命中触发词且无钉选）</div>') + '</div></div>';
    const planInj = planContextText(readBase());
    const planInjBlock = '<div class="sjda-injblock" data-sjda-injplan="1"><div class="sjda-injhead">人物长期规划<span class="sjda-injmeta">' + (planInj ? (planInj.trim().length + ' 字 · 仅在场') : '无') + '</span></div>'
      + '<div class="sjda-injbody">' + (planInj
        ? '<div class="sjda-injtip">只取自「当前场景 · 在场」的人物 / 玩家：<b>不在场不注入，动物不加</b>；软背景（可忽略），不要求本轮推进，并附时间线护栏（不得让角色凭空出现、切场或跳过时间）。当前拼出来的内容：</div><pre class="sjda-injtext sjda-injstorytext">' + esc(planInj.trim()) + '</pre>'
        : '<div class="sjda-injtip">当前在场人物没有填写「长期规划 / 规划进展」，本轮不注入。</div>') + '</div></div>';
    const storyBlock = storyInj
      ? '<div class="sjda-injblock" data-sjda-injstory="1"><div class="sjda-injhead">剧情注入<span class="sjda-injmeta">场景 / 纪事 · ' + storyInj.length + ' 字</span></div>'
        + '<div class="sjda-injbody"><div class="sjda-injtip">当前场景 / 大总结 / 未总结事件会拼进注入原文 <b>&lt;world_auto&gt;</b> 顶部的 <b>【当前场景】</b> / <b>【剧情纪事】</b>（在【玩家】之后、分类条目之前）；<b>不占 20 触发 / 7 跟随配额，也不计入上方「N 条」的条目数</b>，字数计入总字数。当前拼出来的内容：</div>'
        + '<pre class="sjda-injtext sjda-injstorytext">' + esc(storyInj) + '</pre></div></div>'
      : '<div class="sjda-injblock" data-sjda-injstory="1"><div class="sjda-injhead">剧情注入<span class="sjda-injmeta">无</span></div>'
        + '<div class="sjda-injbody"><div class="sjda-injtip">当前没有可注入的当前场景 / 大总结 / 事件流水（在「剧情」页填写，或副 API 管理员自动记录后，会以 <b>【当前场景】</b> / <b>【剧情纪事】</b> 出现在注入原文 <b>&lt;world_auto&gt;</b> 顶部）。</div></div></div>';
    /* v6.3.0：叙事视角块（玩家 / 观察 / 上帝三模式之一，附在注入最末、最靠近用户消息）
     * v6.5.0：与 injectCore 同源 —— 没有任何可注入内容（空设定 / 无下一步剧情 / 无人物长期规划）时不注入视角块 */
    const hasAnyWorld = !!(abBody || nextStoryBlock() || bpInj || planInj);
    const playInj = hasAnyWorld ? playPerspectiveText() : '';
    const playInjBlock = '<div class="sjda-injblock" data-sjda-injplaymode="1"><div class="sjda-injhead">叙事视角<span class="sjda-injmeta">' + esc(PLAY_MODE_LABEL[readPlayMode()]) + ' · ' + playInj.length + ' 字</span></div>'
      + '<div class="sjda-injbody"><div class="sjda-injtip">由玩家页最顶上的「叙事视角」三选一决定（每局独立，默认玩家模式）；附在注入最末，靠近用户输入。与预设里旧的玩家主导权条目二选一，别同时开。</div>'
      + (playInj
        ? '<pre class="sjda-injtext sjda-injstorytext">' + esc(playInj) + '</pre>'
        : '<div class="sjda-formhint">当前没有任何可注入内容（空设定且无下一步剧情 / 人物长期规划），视角块本轮不注入。</div>')
      + '</div></div>';

    return weDiagCardHtml()
      + `
      <div class="sjda-injblock">
        <div class="sjda-injhead">注入原文<span class="sjda-injmeta">${nInj} 条 · ${sz.total} 字</span></div>
        ${body ? '<pre class="sjda-injtext">' + esc(body) + '</pre>' : '<div class="sjda-injbody sjda-injtip">当前没有启用的设定 —— 不会注入任何内容。</div>'}
      </div>

      <div class="sjda-injblock">
        <div class="sjda-injhead">体量分布<span class="sjda-injmeta">常驻 ${nConst} · 触发 ${nTrig}</span></div>
        <div class="sjda-injbody">
          ${distRows || '<div class="sjda-injtip">没有内容可分。</div>'}
          ${szTip}
          ${constTip}
          <div class="sjda-injtip">关系：共 ${relTotal} 条（关系随两端条目带出，不单独占块；历史被注入时连带关联目标）。</div>
        </div>
      </div>

      ${storyBlock}
      ${bpInjBlock}
      ${planInjBlock}
      ${playInjBlock}

      <div class="sjda-injblock">
        <div class="sjda-injhead">命中记录<span class="sjda-injmeta">${hitRows.length} 条</span></div>
        <div class="sjda-injbody">${hitHtml}</div>
      </div>

      <div class="sjda-footnote">这一页就是本轮真正发出去的东西，<b>没有折叠、没有下拉</b> —— 要核对就一次看全。</div>`;
  }

  /* ---------- 页 2 的顶部工具行（v1.9.0）----------
   * 模板 / 导入 / 导出 / 补齐默认分类，原来全塞在「⋯」菜单里（手机上要先点开菜单再点，
   * 两个动作、还容易点错）。它们都是**低频但对整份设定生效**的操作，摊成一行四个正合适。
   * 「补齐默认分类」写成「补齐分类」：390px 下四个按钮平分一行，六个字会被挤成两行。 */
  function curToolbarHtml() {
    return `
      <div class="sjda-toolrow">
        <button class="sjda-tool" data-sjda-tpl="1" title="设定模板：存在 ST 全局，新聊天会自动带上；本聊天的修改不会回写模板">模板</button>
        <button class="sjda-tool" data-sjda-import="1" title="从 JSON 文本 / 文件导入（版本 2；整体替换前会先存一份快照，可换回）">导入</button>
        <button class="sjda-tool" data-sjda-export="1" title="把本聊天的全部设定导出为 JSON 文本">导出</button>
        <button class="sjda-tool" data-sjda-catcfg="1" title="分类提示词与停用（本聊天）：停用的分类不注入提示词、AI 不能写；已有条目仍注入">分类</button>
        <button class="sjda-tool" data-sjda-maint="1" title="整库维护：整理 / 修复 / 简化 / 按分类重建（先预览再应用，可撤销）">维护</button>
        <button class="sjda-tool" data-sjda-restorecats="1" title="校验并恢复 8 个固定分类（不动已有分类与条目）">恢复 8 类</button>
      </div>`;
  }
  /* v6.0.0 分类配置浮层：启用开关 + 提示词（默认显示生效文本，可改写 / 恢复默认） */
  function openCatCfgSheet() {
    const cfg = readCatsCfg().cats;
    const rows = CAT_DEFS.map((def) => {
      const one = cfg[def.name] || {};
      const off = one.off === true;
      const cur = one.prompt || CAT_DEFAULT_PROMPTS[def.name] || '';
      return '<div class="sjda-catcfgrow" data-sjda-catcfgrow="' + esc(def.name) + '">'
        + '<label class="sjda-catcfghead"><input type="checkbox" data-sjda-catoff="' + esc(def.name) + '"' + (off ? ' checked' : '') + '>'
        + '<b>' + esc(def.name) + '</b><span class="sjda-formnote">停用：提示词不注入、AI 不能写这类（已有条目仍照常注入）</span></label>'
        + '<textarea class="sjda-textarea" data-sjda-catprompt="' + esc(def.name) + '" rows="3">' + esc(cur) + '</textarea>'
        + '<div class="sjda-itemrelacts"><span class="sjda-formnote"><span data-sjda-catcnt="' + esc(def.name) + '">' + cur.length + '</span> 字 · 留空 = 使用默认</span><span class="sjda-grow"></span>'
        + '<button type="button" class="sjda-mini" data-sjda-catreset="' + esc(def.name) + '">恢复默认</button></div>'
        + '</div>';
    }).join('');
    openSheet({
      title: '分类提示词与停用（本聊天）',
      body: '<div class="sjda-sheetnote" style="margin-top:0">默认提示词来自写入协议 03 里的分类段（字段键 + 该类写法）。改写保存后仅对本聊天的 AI 写入说明生效；<b>停用</b> = 该类提示词不注入、引擎挡下 AI 对该类的写入（含涉及它的关系），但已有条目仍照常注入、作者仍可手动编辑。设置属于本聊天，可随设定模板导出 / 导入。</div>'
        + rows
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-catcfgok="1">保存</button>',
    });
  }
  function catCfgCountRow(row, cat) {
    const ta = row && row.querySelector('[data-sjda-catprompt]');
    const cnt = row && row.querySelector('[data-sjda-catcnt]');
    if (ta && cnt) cnt.textContent = String(String(ta.value || '').replace(/\r\n?/g, '\n').trim().length);
  }
  function catCfgSave() {
    const sh = sheetEl(); if (!sh) return;
    const cfg = { v: 1, cats: {} };
    let nOff = 0, nPrompt = 0;
    const rows = Array.from(sh.querySelectorAll('[data-sjda-catcfgrow]'));
    for (const row of rows) {
      const cat = String(row.getAttribute('data-sjda-catcfgrow') || '');
      if (CAT_NAMES.indexOf(cat) < 0) continue;
      const offEl = row.querySelector('[data-sjda-catoff]');
      const off = !!(offEl && offEl.checked);
      const ta = row.querySelector('[data-sjda-catprompt]');
      let p = String(ta ? ta.value : '').replace(/\r\n?/g, '\n').trim().slice(0, 2000);
      const def = String(CAT_DEFAULT_PROMPTS[cat] || '').trim();
      if (!p || p === def) p = '';
      const one = {};
      if (off) { one.off = true; nOff++; }
      if (p) { one.prompt = p; nPrompt++; }
      if (one.off || one.prompt) cfg.cats[cat] = one;
    }
    writeCatsCfg(cfg);
    closeSheet();
    applyCatsRuntime();
    inject(); rerender({ top: true });
    toast('success', '分类设置已保存' + (nOff ? '（停用 ' + nOff + ' 类）' : '') + (nPrompt ? '（自定义提示词 ' + nPrompt + ' 类）' : '') + '。');
  }
  /* ---------- v6.0.0 P5 整库维护（整理 / 修复 / 简化 / 按分类重建） ----------
   * 入口：设定页工具栏「维护」→ 浮层选模式 / 范围 / 追加要求 → 调副 API 模型（按分类分批）
   *      → 预览 diff（改 / ＋新增 / 待删 / 关系变化 / 整理报告 / 跳过）→ 确认应用。
   * 应用 = 以新库为新基线（清空楼层补丁与活跃整理批次）+ 维护前快照 sjda_maint_snap（只留 1 份）
   *      + ops.maint 记录；「撤销这次维护」= 恢复快照 → 重新 mark 基线 → 删快照与记录。
   * 如实代价：应用后此前各楼层的逐楼回退失效（只能整次维护回滚）。 */
  const MAINT_MODES = ['整理', '修复', '简化', '重建'];
  const MAINT_MODE_DESC = {
    '整理': '触发词收敛 / 关系补齐与修正 / 重复·冲突·孤儿出报告；不改内容字段、不建不删',
    '修复': '补缺失必填 / 替换占位值 / 错分类迁移 / 补关系；不编造新设定',
    '简化': '压缩过长内容 / 去重复表述；保留全部事实、不删条目',
    '重建': '按所选分类重写内容并补关系；保留同标题 id / 标题；删除需勾选',
  };
  const MAINT_SNAP_KEY = 'sjda_maint_snap';
  const maintSnapSlot = kvSlot(MAINT_SNAP_KEY, () => null,
    (o) => (o && typeof o === 'object' && o.base && typeof o.base === 'object')
      ? { base: o.base, at: Number(o.at) || 0, n: Number(o.n) || 0 } : null,
    (v) => !v || !v.base);
  let maintBusy = false;
  let maintPreview = null;     // 当前预览（临时视图态，不落盘；开面板 / 应用 / 取消即清）
  let maintForm = { mode: '整理', cats: [], add: '' };
  let maintFormErr = '';
  function readMaintSnap() { return maintSnapSlot.read(); }
  function writeMaintSnap(v) { maintSnapSlot.write(v); }
  function maintItemCount(base) {
    let n = 0;
    for (const c of (base && base.cats ? base.cats : [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) if (it && !it.rel && !isPlayerItem(it)) n++;
    }
    return n;
  }
  function maintCharCount(base) {
    try { return renderText(base, renderCtx(base)).length; } catch (e) { return 0; }
  }
  function maintFindTitle(base, id) {
    const loc = findItemById(base, id);
    return (loc && loc.item) ? String(loc.item.title || '') : String(id || '');
  }
  function maintCatText(base, catName) {
    const c = (base.cats || []).find((x) => x.name === catName);
    const def = catDef(catName);
    const lines = [];
    for (const it of ((c && c.items) || [])) {
      if (!it || it.rel) continue;
      const tags = [];
      if (isPlayerItem(it)) tags.push('玩家');
      if (it.sub && def && def.subs) tags.push('类别:' + it.sub);
      const tr = Array.isArray(it.trigger) ? it.trigger : [];
      tags.push(tr.length ? ('触发:' + tr.join('、')) : '常驻');
      if (it.on === false) tags.push('停用');
      if (it.follow === true) tags.push('跟随');
      if (it.lock === true) tags.push('锁定');
      if (it.orgLock === true) tags.push('禁整');
      if (it.parent) tags.push('上级:' + maintFindTitle(base, it.parent) + '（id=' + it.parent + '）');
      lines.push('- ' + String(it.title || '（未命名）') + '｜' + tags.join('｜'));
      for (const fd of fieldsOf(catName, it.sub)) {
        if (fd.t === 'rel') continue;
        const v = (it.fields || {})[fd.k];
        if (v == null || String(v) === '') continue;
        lines.push('  ' + fd.k + '：' + String(v).replace(/\r?\n/g, '\n    '));
      }
    }
    return lines.join('\n');
  }
  function maintModeBlock(mode, op) {
    if (!op) return '';
    const sym = op.sym;
    const parts = op.parts || [];
    const ctrl = ['触发', '触发词', '粘性', '停用', '跟随', '跟随关系', '标题', '名称', '上级', '锁定'];
    if (sym === '~') {
      if (mode === '整理') {
        for (let i = 2; i < parts.length; i++) {
          const kv = weKV(parts[i]);
          if (!kv) continue;
          const k = String(kv.k || '').trim();
          if (k === '锁定') return '整理不能修改「锁定」状态';
          if (ctrl.indexOf(k) < 0) return '整理只改控制项（触发 / 粘性 / 停用 / 跟随 / 标题 / 上级），不改内容字段「' + k + '」';
        }
      } else if (mode === '简化') {
        for (let i = 2; i < parts.length; i++) {
          const kv = weKV(parts[i]);
          if (!kv) continue;
          const k = String(kv.k || '').trim();
          if (ctrl.indexOf(k) >= 0) return '简化只压缩内容字段，不改控制项「' + k + '」';
        }
      }
      return '';
    }
    if (sym === '=') {
      if (mode === '简化') return '简化不改关系（只压缩内容字段）';
      return '';
    }
    if (sym === '+') {
      if (mode === '整理' || mode === '简化') return mode + '不改条目结构（不新建条目）';
      return '';
    }
    if (sym === '-') {
      if (mode === '整理' || mode === '简化') return mode + '不删除条目';
      return '';
    }
    return '维护只接受 + ~ - = - = 行';
  }
  function maintSystemPrompt(mode) {
    const rules = {
      '整理': [
        '  - 允许：`~` 只改控制项（触发 / 粘性 / 停用 / 跟随 / 标题 / 上级）；`=` 补齐明确缺失的关系；`- =` 删掉写反 / 重复 / 明显错误的关系（同批可再 `=` 重写）。',
        '  - 禁止：修改任何内容字段（外貌 / 介绍 / 规则内容 / 历史内容 …）；新建 / 删除 / 合并条目。发现重复、冲突、疑似错分类、孤儿条目时不要动它们（系统会单独出报告）。',
        '  - 触发词只留彼此不重叠的最短叫法；不同称呼（全名 / 姓氏 / 名字 / 昵称）互不包含才各留一个。',
      ],
      '修复': [
        '  - 允许：`~` 修内容字段与必填缺失（以库内已有信息为准，不编造；确实无从得知才写「不详」；用明确信息替换「不详 / 未知 / 不明 / 暂无」等占位值）；`=` 补明确缺失的关系；`- =` 纠正明显写错的关系。',
        '  - 错分类迁移：只有确认条目放错了分类，才用 `- 旧分类｜标题` + `+ 新分类｜标题｜（保留全部字段）` 成对迁移；其它情况不要新建 / 删除条目。',
        '  - 不新增原文里没有依据的设定；不改玩家名称 / 性别。',
      ],
      '简化': [
        '  - 允许：`~` 压缩过长内容字段、去掉重复表述（保留全部事实、专有名词、数字与称谓，不要删减信息）。',
        '  - 禁止：新建 / 删除 / 合并条目；改关系、触发词、控制项；不要改标题。',
        '  - 字段本来就简洁的条目不要动；只写被压缩的字段。',
      ],
      '重建': [
        '  - 允许：`~` 重写本分类现有条目的内容字段并补齐缺失字段（按设定库现有信息与追加要求，不发明无关设定）；`=` / `- =` 修正关系；`+` 新增确实缺失的条目（会单独列出）；`-` 删除明显冗余 / 矛盾的条目（默认不删，需作者在预览勾选）。',
        '  - 已有条目一律用 `~` 按原标题引用（保留 id 与标题，不要改标题、不要用 `+` 重建同名条目）；`+` 只用于新增标题不存在的条目。',
        '  - 只处理本批分类，不跨分类合并 / 重建。',
      ],
    };
    return [
      '你是「世界基底」设定库的维护员。本次任务：对指定范围做一次「' + mode + '」维护。只输出设定改动，不写剧情、不改无关内容。',
      '',
      '【维护模式 · ' + mode + '】',
      ...(rules[mode] || []),
      '',
      '【通用规则】',
      '1. 只依据给定的设定库内容与「追加要求」；不编造未出现的设定、不预测剧情。',
      '2. 标了「锁定」「禁整」的条目不能改 / 删，涉及它们的关系也不能动；玩家条目的触发词不动、名称 / 性别不能改、玩家条目不能删；已停用分类不要写。',
      '3. 只输出以下行（写在 <world_edit>…</world_edit> 区块里；不要输出 @ / $ / ! / ? / # 行，也不要输出区块外文字）：',
      '   + 分类｜标题｜字段:值…（新建条目；仅 重建 / 修复 可用）',
      '   ~ 分类｜标题｜字段:新值…（改已有条目，只写要改的字段；字段留空 = 清空该非必填字段）',
      '   - 分类｜标题（删除条目；仅 重建 / 修复，且默认不删，需作者勾选）',
      '   = 甲｜乙｜甲称:称谓｜乙称:称谓（新增关系；八种见下）',
      '   - = 甲｜乙｜关系类型（解除关系）',
      '   控制项写在 + 或 ~ 行的字段位置：触发:词1,词2（留空 = 清空变常驻）；粘性:轮数(0-9)；停用:是/否；跟随:是/否；标题:新名；地理专用 上级:地名',
      '4. 单批最多 ' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增；宁缺勿滥，拿不准就不写。没有要改的就输出 <world_edit></world_edit>。',
      '',
      '【固定关系八种（方向错了会被挡下）】',
      '  角色关系：= 甲｜乙｜甲称:称谓｜乙称:称谓（甲、乙都是 角色·人物；两个都要写）',
      '  常住地址：= 人物｜地理环境｜常住地址',
      '  归属：= 器物｜人物｜归属',
      '  隶属：= 人物｜势力组织｜甲称:身份/职位（甲称必填）',
      '  位置：= 势力组织｜地理环境｜位置｜甲称:校区/方位（甲称可空）',
      '  势力关系：= 势力组织｜势力组织｜甲称:称谓｜乙称:称谓（两个都要写）',
      '  主人：= 角色·动物｜人物｜主人',
      '  关联：= 历史｜人物/势力组织/地理环境｜关联',
      '  解除：- = 甲｜乙｜关系类型',
      '',
      '【分类与字段】（固定 8 类，不能增删改名）',
      mgrSchemaText(),
    ].join('\n');
  }
  function maintUserPrompt(mode, base, catName, addendum, batchNo, batchTotal) {
    const cat = orgCatalog(base);
    const secs = [];
    secs.push('【维护任务】模式：' + mode + ' · 本批分类：' + catName + '（第 ' + batchNo + ' / ' + batchTotal + ' 批）');
    secs.push('【设定库目录（全部条目与现有关系，只读参考）】\n' + cat.text);
    secs.push('【本批条目全文（分类：' + catName + '）】\n' + (maintCatText(base, catName) || '（本分类没有条目）'));
    secs.push('【追加要求】\n' + (addendum || '（无）'));
    secs.push('【输出】\n只输出一个 <world_edit>…</world_edit> 区块；按「' + mode + '」维护本批分类；没有要改的就输出空的 <world_edit></world_edit>。');
    return secs.join('\n\n');
  }
  /* 维护前本地报告（整理模式）：重名 / 触发词包含 / 悬空关系 / 无任何关系的条目 */
  function maintReportTidy(base) {
    const lines = [];
    const items = [];
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) if (it && !it.rel) items.push({ cat: c.name, title: String(it.title || '').trim(), it });
    }
    const byTitle = {};
    for (const x of items) { if (!x.title) continue; const k = x.cat + '\u0000' + x.title; (byTitle[k] = byTitle[k] || []).push(x); }
    for (const k of Object.keys(byTitle)) {
      const arr = byTitle[k];
      if (arr.length > 1) lines.push('重名：「' + arr[0].cat + '」里「' + arr[0].title + '」出现 ' + arr.length + ' 次');
    }
    const trItems = items.filter((x) => Array.isArray(x.it.trigger) && x.it.trigger.length);
    const pairs = [];
    for (let i = 0; i < trItems.length; i++) {
      for (let j = 0; j < trItems.length; j++) {
        for (const w1 of trItems[i].it.trigger) for (const w2 of trItems[j].it.trigger) {
          if (i === j) {
            if (String(w1) !== String(w2) && orgWordContains(String(w1), String(w2))) {
              pairs.push('触发词冗余：「' + trItems[i].title + '」的「' + w1 + '」包含「' + w2 + '」（短词会先触发，长词多余）');
            }
          } else if (i < j && String(w1) === String(w2)) {
            pairs.push('触发词重词：「' + trItems[i].title + '」与「' + trItems[j].title + '」共享触发词「' + w1 + '」');
          }
        }
      }
    }
    for (const p of Array.from(new Set(pairs)).slice(0, 8)) lines.push(p);
    const rc = relCatOf(base);
    const relIds = new Set();
    for (const e of ((rc && rc.items) || [])) {
      if (!e || !e.rel) continue;
      const a = findItemById(base, e.rel.a), b = findItemById(base, e.rel.b);
      if (!a || !b) {
        lines.push('悬空关系：' + String(REL_DEFS[e.rel.kind] ? REL_DEFS[e.rel.kind].label : e.rel.kind || '?')
          + '（端点已不存在：' + [a ? null : maintFindTitle(base, e.rel.a), b ? null : maintFindTitle(base, e.rel.b)].filter(Boolean).join('、') + '）');
        continue;
      }
      relIds.add(String(e.rel.a)); relIds.add(String(e.rel.b));
    }
    const orphans = items.filter((x) => !relIds.has(String(x.it.id))).map((x) => x.cat + '｜' + x.title);
    if (orphans.length) lines.push('无任何关系的条目（' + orphans.length + ' 条）：' + orphans.slice(0, 6).join('、') + (orphans.length > 6 ? ' 等' : ''));
    return lines;
  }
  function maintItemIndex(base) {
    const map = {};
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel || !it.id) continue;
        map[String(it.id)] = { cat: c.name, item: it };
      }
    }
    return map;
  }
  function maintDiff(before, after) {
    const mb = maintItemIndex(before), ma = maintItemIndex(after);
    const changed = [], added = [], removed = [];
    const ctrlVal = (it, base, key) => {
      if (key === '触发') { const tr = Array.isArray(it.trigger) ? it.trigger : []; return tr.length ? tr.join('、') : '（常驻）'; }
      if (key === '粘性') return (it.sticky == null) ? '默认' : String(it.sticky);
      if (key === '启用') return it.on === false ? '停用' : '启用';
      if (key === '跟随') return it.follow === true ? '是' : '否';
      if (key === '专属') return it.orgLock === true ? '禁整' : '否';
      if (key === '锁定') return it.lock === true ? '是' : '否';
      if (key === '二级') return String(it.sub || '');
      if (key === '上级') return it.parent ? maintFindTitle(base, it.parent) : '（顶级）';
      return '';
    };
    for (const id of Object.keys(mb)) {
      if (!ma[id]) { removed.push({ cat: mb[id].cat, title: String(mb[id].item.title || '') }); continue; }
      const bi = mb[id].item, ai = ma[id].item;
      const fields = [];
      const fb = bi.fields || {}, fa = ai.fields || {};
      const keys = Array.from(new Set(Object.keys(fb).concat(Object.keys(fa))));
      for (const k of keys) {
        const v0 = String(fb[k] == null ? '' : fb[k]);
        const v1 = String(fa[k] == null ? '' : fa[k]);
        if (v0 !== v1) fields.push({ k: k, old: v0, new: v1 });
      }
      const ctrls = [];
      for (const key of ['触发', '粘性', '启用', '跟随', '专属', '锁定', '二级', '上级']) {
        if (key === '二级' && !(bi.sub || ai.sub)) continue;
        if ((key === '粘性') && bi.sticky == null && ai.sticky == null) continue;
        const v0 = ctrlVal(bi, before, key), v1 = ctrlVal(ai, after, key);
        if (v0 !== v1) ctrls.push({ k: key, old: v0, new: v1 });
      }
      const t0 = String(bi.title || ''), t1 = String(ai.title || '');
      if (t0 !== t1) ctrls.unshift({ k: '标题', old: t0, new: t1 });
      if (fields.length || ctrls.length) changed.push({ cat: mb[id].cat, title: t1 || t0, fields: fields, ctrls: ctrls });
    }
    const fieldSummary = (it) => {
      const out = [];
      for (const k of Object.keys(it.fields || {})) {
        const v = String(it.fields[k] == null ? '' : it.fields[k]);
        if (v) out.push(k + '：' + v);
      }
      return out.join('；');
    };
    for (const id of Object.keys(ma)) {
      if (mb[id]) continue;
      const it = ma[id].item;
      added.push({ cat: ma[id].cat, sub: String(it.sub || ''), title: String(it.title || ''), fields: fieldSummary(it) });
    }
    const relMap = (base) => {
      const m = new Map();
      const rc = relCatOf(base);
      for (const e of ((rc && rc.items) || [])) {
        if (!e || !e.rel) continue;
        const r = e.rel;
        const key = [r.kind, r.a, r.b, r.ab || '', r.ba || ''].join('|');
        const def = REL_DEFS[r.kind];
        m.set(key, {
          label: (def && def.label) || String(r.kind || ''),
          a: maintFindTitle(base, r.a), b: maintFindTitle(base, r.b),
          ab: String(r.ab || ''), ba: String(r.ba || ''),
        });
      }
      return m;
    };
    const rb = relMap(before), ra = relMap(after);
    const relsAdded = [], relsRemoved = [];
    for (const [k, v] of ra) if (!rb.has(k)) relsAdded.push(v);
    for (const [k, v] of rb) if (!ra.has(k)) relsRemoved.push(v);
    return { changed, added, removed, relsAdded, relsRemoved };
  }
  let maintAbortCtrl = null;
  function maintCancelPreview() {
    if (maintAbortCtrl) {
      try { maintAbortCtrl.abort(); } catch (e) {}
    }
    maintBusy = false;
    maintPreview = null;
    toast('info', '已取消整库维护预览。');
    try { openMaintSheet(); } catch (e) {}
  }
  function maintAbortErr() {
    const err = new Error('维护预览已取消');
    err.name = 'AbortError';
    return err;
  }
  async function maintBuildPreview(form, opts) {
    opts = opts || {};
    const signal = opts.signal || null;
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    const mode = form.mode;
    const base0 = normBase(readBase());
    const chatKey0 = (typeof orgChatKey === 'function') ? orgChatKey() : '';
    const catsWant = (Array.isArray(form.cats) && form.cats.length) ? form.cats : CAT_NAMES.slice();
    const targetCats = CAT_NAMES.filter((n) => catsWant.indexOf(n) >= 0).filter((n) => {
      const c = (base0.cats || []).find((x) => x.name === n);
      return c && (c.items || []).some((it) => it && !it.rel);
    });
    if (!targetCats.length) throw new Error('所选范围内没有可维护的条目。');
    const work = normBase(JSON.parse(JSON.stringify(base0)));
    const batches = [];
    const skips = [];
    const pendingDels = [];
    const sys = maintSystemPrompt(mode);
    const modelLbl = orgModelLabel();
    for (let bi = 0; bi < targetCats.length; bi++) {
      if (signal && signal.aborted) throw maintAbortErr();
      if (chatKey0 && typeof orgChatKey === 'function' && orgChatKey() !== chatKey0) throw new Error('聊天已切换，已中止维护预览。');
      const cat = targetCats[bi];
      if (onProgress) onProgress(bi + 1, targetCats.length, cat);
      const usr = maintUserPrompt(mode, work, cat, form.add || '', bi + 1, targetCats.length);
      let rawTxt = '';
      try {
        rawTxt = await orgCallModel(sys, usr, signal ? { signal } : undefined);
      } catch (e) {
        if ((signal && signal.aborted) || (e && e.name === 'AbortError')) throw maintAbortErr();
        skips.push({ raw: '', why: '分类「' + cat + '」调用失败：' + String((e && e.message) || e).slice(0, 120) });
        batches.push({ cat: cat, layerKey: 'maint|' + mode + '|' + cat + '|' + bi, ops: [] });
        continue;
      }
      if (signal && signal.aborted) throw maintAbortErr();
      if (chatKey0 && typeof orgChatKey === 'function' && orgChatKey() !== chatKey0) throw new Error('聊天已切换，已中止维护预览。');
      const body = mgrExtractBody(rawTxt);
      const layerKey = 'maint|' + mode + '|' + cat + '|' + bi;
      if (body == null) {
        skips.push({ raw: '', why: '分类「' + cat + '」：模型返回里没有 <world_edit> 区块（' + String(rawTxt || '').slice(0, 60).replace(/\s+/g, ' ') + '）' });
        batches.push({ cat: cat, layerKey: layerKey, ops: [] });
        continue;
      }
      const lines = [];
      const ops = [];
      const delOpsThisBatch = [];
      for (const ln of String(body || '').split(/\r?\n/)) {
        const s = String(ln || '').trim();
        if (!s) continue;
        const op = weParseLine(s);
        if (!op) {
          if (isAtLine(s)) skips.push({ raw: s, why: '维护只接受 + ~ - = - = 行（@ 行不适用）' });
          continue;
        }
        if (['+', '~', '-', '='].indexOf(op.sym) < 0) { skips.push({ raw: s, why: '维护只接受 + ~ - = - = 行' }); continue; }
        const modeWhy = maintModeBlock(mode, op);
        if (modeWhy) { skips.push({ raw: s, why: modeWhy }); continue; }
        const lockWhy = mgrOrgLockBlock(work, op);
        if (lockWhy) { skips.push({ raw: s, why: lockWhy }); continue; }
        if (op.sym === '-') {
          /* 删除不直接应用：先干跑校验（存在 / 锁定 / 禁整 / 玩家保护 / 分类停用），通过才进「待删（默认不删）」 */
          let probeR = null;
          try {
            const probe = normBase(JSON.parse(JSON.stringify(work)));
            probeR = weApply([op], { allowAdd: false, manual: true, base: probe, dry: true, noFx: true, silent: true, layerKey: 'maint-del-probe', maxOps: MGR_MAX_OPS, maxNew: 0 });
          } catch (e) { probeR = null; }
          if (!probeR || !probeR.done.length) {
            const why = (probeR && probeR.skip && probeR.skip[0] && probeR.skip[0].why) || '无法删除该条目';
            skips.push({ raw: s, why: why });
          } else {
            pendingDels.push({ raw: s, cat: cat });
            delOpsThisBatch.push(op);
          }
          continue;
        }
        lines.push(s);
        ops.push(op);
      }
      let doneLines = [];
      if (ops.length) {
        const r = weApply(ops, {
          allowAdd: (mode === '重建' || mode === '修复'), manual: true, base: work, dry: true, noFx: true, silent: true,
          layerKey: layerKey, maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS,
        });
        doneLines = r.done.map((x) => x.raw).filter(Boolean);
        for (const s of r.skip) skips.push({ raw: s.raw, why: s.why });
        /* 修复模式：检测到成对 `- 旧分类｜标题` + `+ 新分类｜标题` 迁移时，自动生成关系迁移预览行（仅合法关系） */
        if (mode === '修复' && delOpsThisBatch.length) {
          const rc = relCatOf(work);
          const migRels = [];
          for (const dop of delOpsThisBatch) {
            const oldCat = String((dop.parts || [])[0] || '').trim();
            const migTitle = String((dop.parts || [])[1] || '').trim();
            if (!oldCat || !migTitle) continue;
            const addedMatch = ops.find((aop) => aop.sym === '+' && String((aop.parts || [])[1] || '').trim() === migTitle && String((aop.parts || [])[0] || '').trim() !== oldCat);
            if (!addedMatch) continue;
            const oldLoc = weLocateItem(work, oldCat, migTitle);
            const newLoc = weLocateItem(work, String((addedMatch.parts || [])[0] || '').trim(), migTitle);
            if (!oldLoc || !oldLoc.ok || !newLoc || !newLoc.ok || !rc) continue;
            for (const e of (rc.items || [])) {
              if (!e || !e.rel) continue;
              const isA = String(e.rel.a) === String(oldLoc.item.id);
              const isB = String(e.rel.b) === String(oldLoc.item.id);
              if (!isA && !isB) continue;
              const na = isA ? newLoc.item.id : e.rel.a;
              const nb = isB ? newLoc.item.id : e.rel.b;
              const resRel = relUpsert(work, e.rel.kind, na, nb, e.rel.ab, e.rel.ba, { dry: true, noFx: true });
              if (resRel && resRel.ok) {
                const ta = maintFindTitle(work, na), tb = maintFindTitle(work, nb);
                const def = REL_DEFS[e.rel.kind];
                const relLine = '= ' + ta + '｜' + tb + (e.rel.ab ? ('｜甲称:' + e.rel.ab) : '') + (e.rel.ba ? ('｜乙称:' + e.rel.ba) : '') + (def && def.labelMode === 'none' ? ('｜' + def.label) : '');
                migRels.push(relLine);
              }
            }
          }
          if (migRels.length) doneLines = doneLines.concat(migRels);
        }
      }
      batches.push({ cat: cat, layerKey: layerKey, ops: doneLines });
    }
    const diff = maintDiff(base0, work);
    const report = (mode === '整理') ? maintReportTidy(base0) : [];
    const remainReport = (mode === '整理') ? maintReportTidy(work) : [];
    const canApply = (diff.changed.length + diff.added.length + diff.relsAdded.length + diff.relsRemoved.length + pendingDels.length) > 0;
    return {
      mode: mode, cats: form.cats || [], add: form.add || '', model: modelLbl,
      catsDone: targetCats, batches: batches, pendingDels: pendingDels, skips: skips,
      diff: diff, report: report, remainReport: remainReport, canApply: canApply, beforeSnap: base0, beforeRaw: String(meta()[KEY] || ''),
    };
  }
  function openMaintSheet(errMsg) {
    maintFormErr = errMsg || '';
    const o = readOps();
    const mt = o.maint || null;
    const hasSnap = !!readMaintSnap();
    const f = maintForm || { mode: '整理', cats: [], add: '' };
    const modeRows = MAINT_MODES.map((m) => '<label class="sjda-mgrpick"><input type="radio" name="sjda-maintmode" data-sjda-maintmode="1" value="' + esc(m) + '"' + (f.mode === m ? ' checked' : '') + '><span><b>' + esc(m) + '</b>：' + esc(MAINT_MODE_DESC[m] || '') + '</span></label>').join('');
    const catRows = CAT_NAMES.map((n) => '<label class="sjda-maintcat"><input type="checkbox" data-sjda-maintcat="1" value="' + esc(n) + '"' + ((f.cats || []).indexOf(n) >= 0 ? ' checked' : '') + '><span>' + esc(n) + '</span></label>').join('');
    const recHtml = mt
      ? '<div class="sjda-formhint" data-sjda-maintrec="1" style="margin-top:8px">上次维护：<b>' + esc(String(mt.mode || '')) + '</b> · 范围：' + esc((mt.cats && mt.cats.length) ? mt.cats.join('、') : '全库')
        + ' · 生效 ' + (mt.n || 0) + ' 条' + (mt.skipN ? (' · 跳过 ' + mt.skipN + ' 条') : '')
        + ((mt.fromTo && mt.fromTo.items) ? (' · 条目 ' + mt.fromTo.items[0] + ' → ' + mt.fromTo.items[1]) : '')
        + (mt.at ? (' · ' + agoText(mt.at)) : '') + (mt.model ? (' · ' + esc(String(mt.model))) : '')
        + (hasSnap ? ' <button class="sjda-mini sjda-mini-danger" data-sjda-maintundo="1">撤销这次维护</button>' : '') + '</div>'
      : '';
    openSheet({
      title: '整库维护',
      body: '<div class="sjda-sheetnote" style="margin-top:0">按所选模式让副 API 模型对设定库做一次整体维护（复用「配置」页的模型 / 破限片段）。先出预览、确认后才写入；锁定 / 禁整 / 玩家条目 / 已停用分类照常受保护。</div>'
        + '<div class="sjda-pfainote" style="margin-top:8px"><b>应用后 = 新起点：</b>此前各楼层的逐楼回退（删楼 / 编辑 / swipe 自动回退）会失效，只能靠「撤销这次维护」整体回滚。应用前会存一份维护前快照（<b>只保留 1 份</b>，再次维护会覆盖）。</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">模式</label>' + modeRows + '</div>'
        + '<div class="sjda-field"><label class="sjda-flabel">范围<span class="sjda-formnote">整理 / 修复 / 简化：不选 = 全库；重建：必选分类（可多选，按分类逐个重建，不要一次全选）</span></label>'
        + '<div class="sjda-maintcats">' + catRows + '</div></div>'
        + '<div class="sjda-field"><label class="sjda-flabel">追加要求<span class="sjda-formnote">可选，如「保留所有专有名词」「统一压缩到 120 字内」</span></label>'
        + '<textarea class="sjda-textarea" data-sjda-maintadd="1" rows="3" placeholder="例如：保留所有专有名词；外貌压缩到 80 字内">' + esc(f.add || '') + '</textarea></div>'
        + recHtml
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"' + (maintFormErr ? ' style="display:block"' : '') + '>' + esc(maintFormErr) + '</div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-maintprev="1">开始预览</button>',
    });
  }
  async function maintPreviewRun() {
    if (maintBusy) { toast('info', '维护正在生成预览，稍等…'); return; }
    if ((typeof orgBusy !== 'undefined' && orgBusy) || (typeof mgrBusy !== 'undefined' && mgrBusy)) {
      toast('info', '副 API 任务正在运行中，请稍候再试。');
      return;
    }
    if (isLegacyChat()) { toast('warning', '旧结构（只读）不参与整库维护。'); return; }
    const sh = sheetEl(); if (!sh) return;
    const modeEl = sh.querySelector('[data-sjda-maintmode]:checked');
    const mode = modeEl ? String(modeEl.value || '') : '';
    if (MAINT_MODES.indexOf(mode) < 0) { relLabelErr('请选择维护模式。'); return; }
    const cats = Array.from(sh.querySelectorAll('[data-sjda-maintcat]')).filter((e) => e.checked)
      .map((e) => String(e.value || '')).filter((x) => CAT_NAMES.indexOf(x) >= 0);
    const addEl = sh.querySelector('[data-sjda-maintadd]');
    const add = String(addEl ? addEl.value : '').replace(/\r\n?/g, '\n').trim().slice(0, 400);
    if (mode === '重建' && !cats.length) { relLabelErr('「重建」必须选择至少一个分类（不做全库一次性重建）。'); return; }
    if (mode === '重建' && cats.length >= CAT_NAMES.length) { relLabelErr('「重建」请按分类进行（不要一次选全部 8 类），可分次重建。'); return; }
    maintForm = { mode: mode, cats: cats, add: add };
    maintBusy = true;
    maintAbortCtrl = (typeof AbortController === 'function') ? new AbortController() : null;
    openSheet({
      title: '整库维护 · 生成预览…',
      body: '<div class="sjda-formhint" data-sjda-maintloading="1">正在按分类调用副 API 模型（' + esc(mode) + '，' + (cats.length ? esc(cats.join('、')) : '全库') + '）…</div>',
      foot: '<button class="sjda-btn" data-sjda-maintcancel="1">取消生成</button>',
    });
    try {
      const pv = await maintBuildPreview({ mode: mode, cats: cats, add: add }, {
        signal: maintAbortCtrl ? maintAbortCtrl.signal : null,
        onProgress(cur, total, cat) {
          const sNow = sheetEl();
          const ld = sNow && sNow.querySelector ? sNow.querySelector('[data-sjda-maintloading]') : null;
          if (ld) ld.textContent = '正在按分类调用副 API 模型（' + mode + '，' + (cats.length ? cats.join('、') : '全库') + '）… 正在处理第 ' + cur + ' / ' + total + ' 批：' + cat;
        },
      });
      maintBusy = false;
      maintAbortCtrl = null;
      if (!sheetEl()) { maintPreview = null; return; }
      maintPreview = pv;
      openMaintPreviewSheet();
    } catch (e) {
      const aborted = (e && e.name === 'AbortError');
      maintBusy = false;
      maintAbortCtrl = null;
      if (aborted) return;
      const msg = String((e && e.message) || e).slice(0, 180);
      try { if (sheetEl()) openMaintSheet(msg); } catch (e2) {}
      toast('warning', '生成维护预览失败：' + msg);
    }
  }
  function openMaintPreviewSheet() {
    const pv = maintPreview; if (!pv) return;
    const d = pv.diff || { changed: [], added: [], removed: [], relsAdded: [], relsRemoved: [] };
    const clip = (s, n) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? (t.slice(0, n) + '…') : t; };
    const val = (s) => { const t = clip(s, 50); return t ? esc(t) : '<span class="sjda-pfempty">（空）</span>'; };
    const diffLine = (k, oldV, newV) => {
      const oS = String(oldV == null ? '' : oldV), nS = String(newV == null ? '' : newV);
      if (oS.length > 50 || nS.length > 50) {
        return '<details class="sjda-fold" style="margin:2px 0"><summary><span class="sjda-k">' + esc(k) + '</span> <span class="sjda-maintold">' + val(oS) + '</span> → <span class="sjda-maintnew">' + val(nS) + '</span></summary>'
          + '<div class="sjda-maintline" style="white-space:pre-wrap"><b>旧：</b>' + (oS ? esc(oS) : '（空）') + '\n<b>新：</b>' + (nS ? esc(nS) : '（空）') + '</div></details>';
      }
      return '<div class="sjda-maintline"><span class="sjda-k">' + esc(k) + '</span> <span class="sjda-maintold">' + val(oS) + '</span> → <span class="sjda-maintnew">' + val(nS) + '</span></div>';
    };
    const sec = (key, title, inner) => '<div class="sjda-maintgrp" data-sjda-maintgrp="' + key + '"><div class="sjda-subhead"><span>' + esc(title) + '</span></div>' + inner + '</div>';
    let html = '<div class="sjda-sheetnote" style="margin-top:0">模式：<b>' + esc(pv.mode) + '</b> · 范围：' + esc((pv.cats && pv.cats.length) ? pv.cats.join('、') : '全库')
      + (pv.catsDone && pv.catsDone.length ? ('（实际处理分类：' + esc(pv.catsDone.join('、')) + '）') : '')
      + ' · 模型：' + esc(pv.model || '') + '</div>';
    if (!pv.canApply) html += '<div class="sjda-formhint" data-sjda-maintnochg="1" style="margin-top:6px">预览里没有可应用的改动（模型没有提出有效修改）。</div>';
    if (d.changed.length) {
      const rows = d.changed.map((c) => '<div class="sjda-maintitem" data-sjda-maintchg="1"><div class="sjda-maintname">' + esc(c.cat) + '｜' + esc(c.title) + '</div>'
        + c.ctrls.map((x) => diffLine(x.k, x.old, x.new)).join('')
        + c.fields.map((f) => diffLine(f.k, f.old, f.new)).join('')
        + '</div>').join('');
      html += sec('chg', '改（' + d.changed.length + '）', rows);
    }
    if (d.added.length) {
      const rows = d.added.map((x) => '<div class="sjda-maintline" data-sjda-maintaddrow="1">＋ ' + esc(x.cat) + (x.sub ? ('·' + esc(x.sub)) : '') + '｜' + esc(x.title) + (x.fields ? ('｜' + esc(clip(x.fields, 100))) : '') + '</div>').join('');
      html += sec('add', '＋新增（' + d.added.length + '）', rows);
    }
    if (pv.pendingDels.length) {
      html += sec('del', '待删（' + pv.pendingDels.length + '）',
        '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-maintdel="1"><span><b>同时删除这些条目</b>（默认不删；勾选才会删，删后可用「撤销这次维护」回滚）</span></label>'
        + pv.pendingDels.map((x) => '<div class="sjda-maintline" data-sjda-maintdelrow="1">－ ' + esc(String(x.raw || '').replace(/^-\s*/, '')) + '</div>').join(''));
    }
    {
      const relLine = (r, sign) => '<div class="sjda-maintline" data-sjda-maintrel="1">' + (sign === '+' ? '＋' : '－') + ' ' + esc(r.label) + '：' + esc(r.a) + ' ↔ ' + esc(r.b)
        + (r.ab ? ('（甲称:' + esc(r.ab) + '）') : '') + (r.ba ? ('（乙称:' + esc(r.ba) + '）') : '') + '</div>';
      const rows = d.relsAdded.map((r) => relLine(r, '+')).join('') + d.relsRemoved.map((r) => relLine(r, '-')).join('');
      if (rows) html += sec('rel', '关系变化（' + (d.relsAdded.length + d.relsRemoved.length) + '）', rows);
    }
    if (pv.report && pv.report.length) {
      html += sec('report', '整理报告（' + pv.report.length + '）', pv.report.map((x) => '<div class="sjda-maintline">· ' + esc(x) + '</div>').join(''));
    }
    if (pv.remainReport && pv.remainReport.length) {
      html += sec('remain', '应用后仍需关注（' + pv.remainReport.length + '）', pv.remainReport.map((x) => '<div class="sjda-maintline">· ' + esc(x) + '</div>').join(''));
    }
    if (pv.skips && pv.skips.length) {
      html += sec('skip', '跳过（' + pv.skips.length + '）', pv.skips.map((x) => '<div class="sjda-maintline" data-sjda-maintskip="1">' + (x.raw ? (esc(clip(x.raw, 80)) + ' — ') : '') + esc(String(x.why || '').slice(0, 160)) + '</div>').join(''));
    }
    html += '<div class="sjda-pfainote" style="margin-top:10px">确认应用后：以当前设定为新基线（清空楼层补丁与活跃整理批次），<b>此前各楼层的逐楼回退失效</b>；会先存一份维护前快照（只保留 1 份），可点「撤销这次维护」整次回滚。</div>';
    openSheet({
      title: '整库维护 · 预览（' + pv.mode + '）',
      body: html,
      foot: '<button class="sjda-btn" data-sjda-maintback="1">返回</button><button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-maintapply="1"' + (pv.canApply ? '' : ' disabled') + '>确认应用</button>',
    });
  }
  function openMaintResultSheet(mt) {
    if (!mt) return;
    const hasSnap = !!readMaintSnap();
    openSheet({
      title: '整库维护 · 已应用',
      body: '<div class="sjda-sheetnote" style="margin-top:0">模式：<b>' + esc(String(mt.mode || '')) + '</b> · 范围：' + esc((mt.cats && mt.cats.length) ? mt.cats.join('、') : '全库') + '</div>'
        + '<div class="sjda-pfkv" data-sjda-maintresult="1"><span class="sjda-pfkv-v">生效 ' + (mt.n || 0) + ' 条' + (mt.skipN ? (' · 跳过 ' + mt.skipN + ' 条') : '')
        + ((mt.fromTo && mt.fromTo.items) ? (' · 条目 ' + mt.fromTo.items[0] + ' → ' + mt.fromTo.items[1]) : '')
        + ((mt.fromTo && mt.fromTo.chars) ? (' · 设定字数 ' + mt.fromTo.chars[0] + ' → ' + mt.fromTo.chars[1]) : '') + '</span></div>'
        + '<div class="sjda-pfainote" style="margin-top:8px">已以当前设定为新基线：此前各楼层的逐楼回退失效；维护前快照已保存（<b>只留 1 份</b>，下次维护会覆盖）。</div>',
      foot: (hasSnap ? '<button class="sjda-btn" data-sjda-maintundo="1">撤销这次维护</button>' : '')
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetclose="1">关闭</button>',
    });
  }
  function maintApply(opts) {
    opts = opts || {};
    const pv = maintPreview; if (!pv || !pv.canApply) return;
    const sh = sheetEl();
    let delOn = false;
    if (typeof opts.del === 'boolean') delOn = opts.del;
    else if (sh) { const el = sh.querySelector('[data-sjda-maintdel]'); delOn = !!(el && el.checked); }
    const beforeBase = normBase(JSON.parse(JSON.stringify(pv.beforeSnap)));
    const stale = (typeof pv.beforeRaw === 'string')
      ? (String(meta()[KEY] || '') !== pv.beforeRaw)
      : (weStable(normBase(JSON.parse(JSON.stringify(readBase())))) !== weStable(beforeBase));
    if (stale) {
      maintPreview = null;
      toast('warning', '预览期间设定已发生变化，已取消应用以防覆盖（请重新生成预览）。');
      closeSheet();
      return;
    }
    const finalBase = normBase(JSON.parse(JSON.stringify(pv.beforeSnap)));
    let nDone = 0, skipped = pv.skips.length;
    for (const b of (pv.batches || [])) {
      const ops = (b.ops || []).map((raw) => weParseLine(raw)).filter(Boolean);
      if (!ops.length) continue;
      const r = weApply(ops, {
        allowAdd: (pv.mode === '重建' || pv.mode === '修复'), manual: true, base: finalBase, dry: true, noFx: true, silent: true,
        layerKey: b.layerKey, maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS,
      });
      nDone += r.done.length; skipped += r.skip.length;
    }
    const delOps = (pv.pendingDels || []).map((x) => weParseLine(x.raw)).filter(Boolean);
    if (delOps.length) {
      if (delOn) {
        const r = weApply(delOps, { allowAdd: false, manual: true, base: finalBase, dry: true, noFx: true, silent: true, layerKey: 'maint-del', maxOps: MGR_MAX_OPS, maxNew: 0 });
        nDone += r.done.length; skipped += r.skip.length;
      } else skipped += delOps.length;
    }
    if (weStable(finalBase) === weStable(beforeBase)) {
      maintPreview = null;
      toast('info', '没有实际改动，未应用（不建新基线、不存快照）。');
      closeSheet();
      return;
    }
    writeMaintSnap({ base: beforeBase, at: Date.now(), n: chatLen() });
    writeBase(finalBase);      // 触发 weMarkBasis：新基线（清楼层补丁、封存活跃整理批次）
    const after = normBase(readBase());
    const o = readOps();
    o.maint = {
      mode: pv.mode, cats: pv.cats, at: Date.now(), n: nDone, skipN: skipped, model: pv.model || '',
      fromTo: { items: [maintItemCount(beforeBase), maintItemCount(after)], chars: [maintCharCount(beforeBase), maintCharCount(after)] },
    };
    writeOps(o);
    maintPreview = null;
    inject(); rerender();
    openMaintResultSheet(o.maint);
    toast('success', '整库维护已应用：生效 ' + nDone + ' 条' + (skipped ? ('，跳过 ' + skipped + ' 条') : '') + '。');
  }
  function maintUndo() {
    const snap = readMaintSnap();
    if (!snap) { toast('info', '没有可撤销的维护。'); return; }
    const restored = normBase(JSON.parse(JSON.stringify(snap.base)));
    writeMaintSnap(null);
    writeBase(restored);       // 触发 weMarkBasis：恢复到维护前设定并作为新基线
    const o = readOps();
    delete o.maint;
    writeOps(o);
    maintPreview = null;
    inject(); rerender();
    toast('success', '已撤销这次维护（恢复到维护前的设定）。');
    try { if (sheetEl() || panelRoot()) openMaintSheet(); } catch (e) {}
  }

  /* v4.0.0：不再有旧关系按钮（关系改为条目内编辑）—— 保留空实现，避免旧调用点报错。 */
  function syncHeadCounts() {}

  function curHeadHtml(base) {
    const cats = (base.cats || []).filter((c) => c.name !== REL_CAT_NAME);
    const n = cats.reduce((acc, c) => acc + ((c.items || []).filter((x) => x && !x.rel).length), 0);
    const nOff = cats.reduce((acc, c) => acc + countDisabled({ cats: [c] }), 0);
    const nRel = relItems(base).length;
    const allOpen = cats.length > 0 && cats.every((c) => !!UI.catOpen[c.id]);
    return `<div class="sjda-secthead">
      <span class="sjda-secttitle">固定 8 类 · ${n} 条设定 · ${nRel} 条关系${nOff ? ' · ' + nOff + ' 条停用（不注入）' : ''}</span>
      <span class="sjda-grow"></span>
      ${cats.length ? `<button class="sjda-mini" data-sjda-toggleall="1" title="${allOpen ? '把所有分类收起' : '把所有分类展开（条目全文一次看完）'}">${allOpen ? '全部收起' : '全部展开'}</button>` : ''}
    </div>`;
  }

  const PANEL_CSS = `
/* ---------- 挂载与定位（v1.7.5 / v1.12）----------
 * 铺满整屏（盖住酒馆顶栏），高度跟随 #sheld 底边写进 --sjda-h（零焦点高度突变，防移动端闪退）。 */
#${PANEL_ID}{position:fixed;top:0;left:0;right:0;height:var(--sjda-h,100%);z-index:2147483000;pointer-events:none;}
/* ---------- 面板内置双主题令牌（不依赖宿主 CSS 变量）---------- */
#${PANEL_ID}{
  --sjda-mask:rgba(15,23,42,.48);
  --sjda-bg:#ffffff;
  --sjda-canvas:#f5f7f9;
  --sjda-subtle:#f8fafb;
  --sjda-hover:#eff3f6;
  --sjda-border:#e3e7ec;
  --sjda-border-soft:#eef1f4;
  --sjda-border-strong:#cfd6df;
  --sjda-text:#181c20;
  --sjda-text-2:#3f4854;
  --sjda-muted:#667080;
  --sjda-faint:#8d96a3;
  --sjda-accent:#0f6e56;
  --sjda-accent-hover:#0b5845;
  --sjda-accent-bg:#e6f5f0;
  --sjda-accent-soft:#f2fbf8;
  --sjda-accent-bd:#b5e2d3;
  --sjda-info:#1a5fb4;
  --sjda-info-bg:#eef6ff;
  --sjda-info-bd:#c8dff8;
  --sjda-warn:#8a5a00;
  --sjda-warn-bg:#fdf4df;
  --sjda-warn-bd:#efd7a0;
  --sjda-danger:#b42318;
  --sjda-danger-bg:#fdf2f2;
  --sjda-danger-bd:#ecc9c6;
  --sjda-close-bg:#1f2328;
  --sjda-close-hover:#343a42;
  --sjda-close-fg:#ffffff;
  --sjda-mark-bg:#fff1a8;
  --sjda-shadow:0 16px 48px rgba(15,23,42,.26);
}
#${PANEL_ID}.sjda-dark{
  --sjda-mask:rgba(0,0,0,.66);
  --sjda-bg:#1b1f25;
  --sjda-canvas:#14171c;
  --sjda-subtle:#22272f;
  --sjda-hover:#2a303a;
  --sjda-border:#313844;
  --sjda-border-soft:#282e38;
  --sjda-border-strong:#434c5c;
  --sjda-text:#e6eaf0;
  --sjda-text-2:#c4ccd6;
  --sjda-muted:#949fae;
  --sjda-faint:#758090;
  --sjda-accent:#34c49f;
  --sjda-accent-hover:#26ab89;
  --sjda-accent-bg:rgba(52,196,159,.15);
  --sjda-accent-soft:rgba(52,196,159,.08);
  --sjda-accent-bd:rgba(52,196,159,.36);
  --sjda-info:#6eb1ff;
  --sjda-info-bg:rgba(72,149,239,.15);
  --sjda-info-bd:rgba(72,149,239,.35);
  --sjda-warn:#f0b85b;
  --sjda-warn-bg:rgba(240,184,91,.13);
  --sjda-warn-bd:rgba(240,184,91,.34);
  --sjda-danger:#f2847d;
  --sjda-danger-bg:rgba(242,132,125,.13);
  --sjda-danger-bd:rgba(242,132,125,.35);
  --sjda-close-bg:#323946;
  --sjda-close-hover:#424b5c;
  --sjda-close-fg:#f0f4f8;
  --sjda-mark-bg:rgba(240,184,91,.32);
  --sjda-shadow:0 18px 56px rgba(0,0,0,.55);
}
#${PANEL_ID} .sjda-mask{position:absolute;inset:0;background:var(--sjda-mask);z-index:0;display:flex;align-items:center;justify-content:center;padding:24px;pointer-events:auto;backdrop-filter:blur(2px);}
#${PANEL_ID} .sjda-box{background:var(--sjda-bg);color:var(--sjda-text);border:1px solid var(--sjda-border);border-radius:14px;box-shadow:var(--sjda-shadow);width:min(740px,100%);max-height:86vh;display:flex;flex-direction:column;font-family:-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;overflow:hidden;min-width:0;}
#${PANEL_ID} .sjda-head{position:relative;display:flex;align-items:flex-start;justify-content:space-between;gap:8px 10px;padding:12px 18px;border-bottom:1px solid var(--sjda-border);background:var(--sjda-bg);flex-wrap:wrap;min-width:0;}
#${PANEL_ID} .sjda-title{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:15.5px;font-weight:600;flex:1 1 auto;min-width:0;letter-spacing:.01em;line-height:1.5;}
#${PANEL_ID} .sjda-count{font-size:12px;font-weight:500;color:var(--sjda-muted);margin-left:0;background:var(--sjda-subtle);border:1px solid var(--sjda-border-soft);border-radius:999px;padding:2px 10px;white-space:nowrap;line-height:1.5;}
#${PANEL_ID} .sjda-ver{font-size:11.5px;font-weight:500;color:var(--sjda-accent);background:var(--sjda-accent-bg);border:1px solid var(--sjda-accent-bd);border-radius:999px;padding:2px 8px;margin-left:0;line-height:1.4;}
#${PANEL_ID} .sjda-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap;min-width:0;flex:0 1 auto;margin-left:auto;}
#${PANEL_ID} .sjda-head .sjda-btn-close{min-height:34px;padding:0 15px;line-height:32px;font-size:13.5px;font-weight:600;border-radius:9px;}
#${PANEL_ID} .sjda-themebt:hover{color:var(--sjda-text);}
/* ---------- 横向导航 ---------- */
#${PANEL_ID} .sjda-tabs{flex:0 0 auto;display:flex;gap:2px;padding:0 12px;border-bottom:1px solid var(--sjda-border);background:var(--sjda-bg);
  overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;scrollbar-width:none;overscroll-behavior-x:contain;}
#${PANEL_ID} .sjda-tabs::-webkit-scrollbar{display:none;height:0;}
#${PANEL_ID} .sjda-tab{flex:0 0 auto;position:relative;padding:10px 14px;border:0;background:none;font-family:inherit;font-size:13.5px;color:var(--sjda-muted);cursor:pointer;white-space:nowrap;transition:color .14s ease;}
#${PANEL_ID} .sjda-tab:hover{color:var(--sjda-text);}
#${PANEL_ID} .sjda-tabon{color:var(--sjda-accent);font-weight:600;}
#${PANEL_ID} .sjda-tabon::after{content:"";position:absolute;left:14%;right:14%;bottom:0;height:2.5px;background:var(--sjda-accent);border-radius:3px 3px 0 0;}
#${PANEL_ID} .sjda-tabbadge{display:inline-block;min-width:16px;height:16px;line-height:16px;padding:0 5px;margin-left:5px;font-size:10.5px;font-weight:600;color:#fff;background:#d98a1c;border-radius:999px;vertical-align:1px;}
#${PANEL_ID} .sjda-tabbadge-gray{background:var(--sjda-faint);}
#${PANEL_ID} .sjda-gear{margin-left:0;border:1px solid var(--sjda-border-strong);background:var(--sjda-bg);color:var(--sjda-text-2);border-radius:999px;padding:0 12px;font-size:13px;font-weight:500;line-height:32px;min-height:34px;font-family:inherit;cursor:pointer;transition:background .14s ease,color .14s ease,border-color .14s ease;white-space:nowrap;}
#${PANEL_ID} .sjda-gear:hover{background:var(--sjda-hover);color:var(--sjda-text);}
#${PANEL_ID} .sjda-gear-pri{color:var(--sjda-accent);border-color:var(--sjda-accent-bd);background:var(--sjda-accent-soft);font-weight:600;}
#${PANEL_ID} .sjda-gear-pri:hover{background:var(--sjda-accent-bg);color:var(--sjda-accent);}
#${PANEL_ID} .sjda-gear.sjda-themebt{margin-left:0;padding:0 11px;font-size:15px;line-height:32px;min-width:38px;text-align:center;}
/* ---------- 人物关系浮层 ---------- */
#${PANEL_ID} .sjda-relrow{border:1px solid var(--sjda-border);border-radius:10px;padding:10px 12px;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-relrow+.sjda-relrow{margin-top:8px;}
#${PANEL_ID} .sjda-relempty{font-size:12.5px;color:var(--sjda-muted);line-height:1.85;padding:16px 10px;text-align:center;border:1px dashed var(--sjda-border-strong);border-radius:10px;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-hkind{display:inline-block;font-size:11px;font-weight:600;line-height:19px;padding:0 7px;border-radius:999px;background:var(--sjda-subtle);color:var(--sjda-muted);border:1px solid var(--sjda-border);flex:0 0 auto;}
#${PANEL_ID} .sjda-hkind-live{background:var(--sjda-accent-bg);color:var(--sjda-accent);border-color:var(--sjda-accent-bd);}
#${PANEL_ID} .sjda-hkind-done{background:var(--sjda-subtle);color:var(--sjda-muted);border-color:var(--sjda-border);}
#${PANEL_ID} .sjda-hkind-thorn{background:var(--sjda-danger-bg);color:var(--sjda-danger);border-color:var(--sjda-danger-bd);}
#${PANEL_ID} .sjda-secrow{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:8px;font-size:12.5px;color:var(--sjda-text-2);line-height:1.6;cursor:pointer;}
#${PANEL_ID} .sjda-secrow input{flex:0 0 auto;margin:0;width:15px;height:15px;accent-color:var(--sjda-accent);}
#${PANEL_ID} .sjda-secrow span{font-size:11.5px;color:var(--sjda-muted);}
/* 维护模式单选（v5.2.0 优化）：选项做成整块可点卡片，单选圆点在左、说明文字在右（不再把文字挤到下一行） */
#${PANEL_ID} .sjda-mgrpick{display:flex;align-items:flex-start;gap:9px;flex-wrap:nowrap;margin-top:9px;padding:9px 11px;border:1px solid var(--sjda-border);border-radius:10px;background:var(--sjda-subtle);cursor:pointer;}
#${PANEL_ID} .sjda-mgrpick input{flex:0 0 auto;width:18px;height:18px;margin:2px 0 0;accent-color:var(--sjda-accent);}
#${PANEL_ID} .sjda-mgrpick span{flex:1 1 auto;min-width:0;font-size:12.5px;line-height:1.7;color:var(--sjda-text-2);}
#${PANEL_ID} .sjda-plotta{resize:vertical;line-height:1.65;font-family:inherit;min-height:60px;}
/* ---------- 设定方向列表与三段胶囊 ---------- */
#${PANEL_ID} .sjda-dirstate{margin-top:4px;display:flex;flex-direction:column;gap:8px;}
#${PANEL_ID} .sjda-dirrow{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;border:1px solid var(--sjda-border);border-radius:10px;padding:10px 12px;background:var(--sjda-bg);transition:border-color .14s ease;}
#${PANEL_ID} .sjda-dirlive{border-left:3px solid var(--sjda-accent);}
#${PANEL_ID} .sjda-dirdead{opacity:.58;border-style:dashed;}
#${PANEL_ID} .sjda-dirmain{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:5px;}
#${PANEL_ID} .sjda-dirhead{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-dircat{font-size:10.5px;color:var(--sjda-muted);background:var(--sjda-subtle);border:1px solid var(--sjda-border-soft);border-radius:999px;padding:0 7px;line-height:18px;}
#${PANEL_ID} .sjda-dirtxt{font-size:13px;line-height:1.6;color:var(--sjda-text);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word;}
#${PANEL_ID} .sjda-diracts{display:flex;align-items:center;gap:5px;flex:0 0 auto;padding-top:1px;}
#${PANEL_ID} .sjda-goalkinds{display:flex;gap:6px;padding:4px;border-radius:10px;background:var(--sjda-subtle);border:1px solid var(--sjda-border);margin:4px 0 4px;}
#${PANEL_ID} .sjda-goalkind{flex:1 1 0;min-width:0;display:flex;align-items:center;justify-content:center;gap:5px;padding:7px 8px;border-radius:7px;font-size:12.5px;font-weight:500;color:var(--sjda-muted);cursor:pointer;white-space:nowrap;border:1px solid transparent;transition:background .14s ease,color .14s ease,border-color .14s ease;}
#${PANEL_ID} .sjda-goalkind input{margin:0;accent-color:var(--sjda-accent);width:14px;height:14px;flex:0 0 auto;}
#${PANEL_ID} .sjda-goalkind:hover{color:var(--sjda-text);background:var(--sjda-hover);}
#${PANEL_ID} .sjda-goalkind-on{background:var(--sjda-bg);color:var(--sjda-accent);font-weight:600;border-color:var(--sjda-accent-bd);box-shadow:0 1px 2px rgba(0,0,0,.05);}
#${PANEL_ID} .sjda-goalkind-lock{opacity:.75;cursor:default;}
#${PANEL_ID} .sjda-helpbox{margin-top:12px;border:1px solid var(--sjda-border);border-radius:10px;padding:8px 12px;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-helpbox summary{cursor:pointer;font-size:12px;font-weight:600;color:var(--sjda-muted);user-select:none;}
#${PANEL_ID} .sjda-helpbox summary:hover{color:var(--sjda-text);}
#${PANEL_ID} .sjda-tplbkacts{display:flex;align-items:center;gap:8px;margin:10px 0 4px;}
#${PANEL_ID} .sjda-tplbkcount{font-size:12px;color:var(--sjda-faint);margin-left:auto;}
#${PANEL_ID} .sjda-tplbkrow{display:flex;align-items:flex-start;gap:8px;padding:7px 8px;border:1px solid var(--sjda-border);border-radius:8px;margin-top:6px;cursor:pointer;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-tplbkrow input{margin-top:2px;flex:0 0 auto;accent-color:var(--sjda-accent);}
#${PANEL_ID} .sjda-tplbkmain{display:flex;flex-direction:column;min-width:0;}
#${PANEL_ID} .sjda-tplbkmain b{font-size:13px;font-weight:600;color:var(--sjda-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#${PANEL_ID} .sjda-tplbksub{font-size:11px;color:var(--sjda-faint);margin-top:1px;}
#${PANEL_ID} .sjda-mindseg{display:flex;gap:6px;margin-top:2px;}
#${PANEL_ID} .sjda-mindsegbtn{flex:1 1 0;min-width:0;border:1px solid var(--sjda-border-strong);background:var(--sjda-subtle);color:var(--sjda-text-2);border-radius:8px;padding:7px 4px;font-size:12.5px;font-family:inherit;cursor:pointer;white-space:nowrap;transition:background .14s ease,border-color .14s ease;}
#${PANEL_ID} .sjda-mindsegon{background:var(--sjda-accent-bg);border-color:var(--sjda-accent-bd);color:var(--sjda-accent);font-weight:600;}
/* ---------- 顶部工具行 ---------- */
#${PANEL_ID} .sjda-toolrow{display:flex;gap:6px;margin-bottom:12px;}
#${PANEL_ID} .sjda-tool{flex:1 1 0;min-width:0;border:1px solid var(--sjda-border);background:var(--sjda-bg);color:var(--sjda-text-2);border-radius:9px;padding:7px 4px;font-size:12px;font-weight:500;font-family:inherit;cursor:pointer;text-align:center;white-space:nowrap;transition:background .14s ease,border-color .14s ease,color .14s ease;}
#${PANEL_ID} .sjda-tool:hover{background:var(--sjda-hover);border-color:var(--sjda-border-strong);color:var(--sjda-text);}
#${PANEL_ID} .sjda-secthead{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;}
#${PANEL_ID} .sjda-secttitle{font-size:13px;font-weight:600;color:var(--sjda-text);}
#${PANEL_ID} .sjda-btn{border:1px solid var(--sjda-border-strong);background:var(--sjda-bg);color:var(--sjda-text);border-radius:8px;padding:5px 12px;font-size:13px;font-weight:500;font-family:inherit;cursor:pointer;white-space:nowrap;flex:0 0 auto;transition:background .14s ease,border-color .14s ease,opacity .14s ease;}
#${PANEL_ID} .sjda-btn:hover{background:var(--sjda-hover);}
#${PANEL_ID} .sjda-btn-primary{background:var(--sjda-accent);color:#fff;border-color:var(--sjda-accent);}
#${PANEL_ID}.sjda-dark .sjda-btn-primary{background:#168065;border-color:#168065;color:#fff;}
#${PANEL_ID} .sjda-btn-primary:hover{background:var(--sjda-accent-hover);}
#${PANEL_ID}.sjda-dark .sjda-btn-primary:hover{background:#1b9677;}
#${PANEL_ID} .sjda-btn-close{background:var(--sjda-close-bg);color:var(--sjda-close-fg);border-color:var(--sjda-close-bg);}
#${PANEL_ID} .sjda-btn-close:hover{background:var(--sjda-close-hover);}
#${PANEL_ID} .sjda-body-wrap{overflow:auto;padding:14px 18px 20px;flex:1 1 auto;-webkit-overflow-scrolling:touch;background:var(--sjda-canvas);}
#${PANEL_ID} .sjda-empty{font-size:13px;color:var(--sjda-muted);padding:24px 12px;text-align:center;line-height:1.9;}
#${PANEL_ID} .sjda-cards{display:flex;flex-direction:column;gap:7px;}
/* ---------- 总览的分类行（7 分类一屏看完）---------- */
#${PANEL_ID} .sjda-catrow .sjda-cardhead{background:var(--sjda-bg);padding:9px 12px;flex-wrap:nowrap;gap:8px;}
#${PANEL_ID} .sjda-catrow .sjda-cardinfo{display:flex;flex-direction:row;align-items:center;gap:7px;overflow:hidden;flex-wrap:nowrap;}
#${PANEL_ID} .sjda-catrow .sjda-cardname{flex:0 1 auto;min-width:0;max-width:100%;}
#${PANEL_ID} .sjda-catprev{display:block;font-style:normal;font-size:11.5px;color:var(--sjda-faint);flex:1 1 30px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#${PANEL_ID} .sjda-catcaret{color:var(--sjda-faint);font-size:11px;width:12px;flex:0 0 auto;text-align:center;}
#${PANEL_ID} .sjda-catrow-open .sjda-cardhead{background:var(--sjda-accent-soft);border-bottom:1px solid var(--sjda-border-soft);}
#${PANEL_ID} .sjda-additem{min-width:30px;padding:2px 8px;font-size:14px;line-height:1.25;color:var(--sjda-accent);border-color:var(--sjda-accent-bd);background:var(--sjda-accent-soft);font-weight:600;}
#${PANEL_ID} .sjda-additem:hover{background:var(--sjda-accent-bg);}
#${PANEL_ID} .sjda-catrow .sjda-items{margin:0;gap:7px;}
#${PANEL_ID} .sjda-catrow .sjda-item{padding:9px 11px;}
#${PANEL_ID} .sjda-card{border:1px solid var(--sjda-border);border-radius:11px;overflow:hidden;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-cardhead{display:flex;align-items:center;gap:8px;padding:9px 12px;background:var(--sjda-subtle);flex-wrap:wrap;min-width:0;}
#${PANEL_ID} .sjda-cardinfo{display:flex;align-items:center;gap:8px;cursor:pointer;flex:1 1 auto;min-width:0;padding:1px 0;}
#${PANEL_ID} .sjda-cardinfo:hover .sjda-cardname{color:var(--sjda-accent);}
#${PANEL_ID} .sjda-cardname{font-size:14px;font-weight:600;color:var(--sjda-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:color .14s ease;}
#${PANEL_ID} .sjda-badge{font-size:11px;font-weight:500;color:var(--sjda-muted);background:var(--sjda-subtle);border:1px solid var(--sjda-border-soft);border-radius:999px;padding:1px 7px;flex:0 0 auto;}
#${PANEL_ID} .sjda-mini{border:1px solid var(--sjda-border-strong);background:var(--sjda-bg);color:var(--sjda-text-2);border-radius:7px;padding:3px 9px;font-size:12px;font-family:inherit;cursor:pointer;white-space:nowrap;flex:0 0 auto;transition:background .14s ease,border-color .14s ease;}
#${PANEL_ID} .sjda-mini:hover{background:var(--sjda-hover);}
#${PANEL_ID} .sjda-mini:disabled{opacity:.35;cursor:not-allowed;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-mini:disabled:hover{background:var(--sjda-bg);}
#${PANEL_ID} .sjda-mini-danger{color:var(--sjda-danger);border-color:var(--sjda-danger-bd);}
#${PANEL_ID} .sjda-mini-danger:hover{background:var(--sjda-danger-bg);}
#${PANEL_ID} .sjda-cardbody{padding:10px 12px;border-top:1px solid var(--sjda-border-soft);background:var(--sjda-subtle);}
#${PANEL_ID} .sjda-detailhead{display:flex;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-detailname{font-size:15px;font-weight:600;color:var(--sjda-text);word-break:break-word;}
#${PANEL_ID} .sjda-items{display:flex;flex-direction:column;gap:8px;margin-bottom:16px;}
/* ---------- 条目卡（左侧状态色条 + 收起 2 行）---------- */
#${PANEL_ID} .sjda-grow{flex:1 1 auto;min-width:0;}
#${PANEL_ID} .sjda-kind{font-size:10.5px;color:var(--sjda-accent);background:var(--sjda-accent-bg);border:1px solid var(--sjda-accent-bd);border-radius:999px;padding:0 6px;line-height:18px;flex:0 0 auto;}
#${PANEL_ID} .sjda-lockbadge{font-size:11px;line-height:1;opacity:.85;flex:0 0 auto;}
#${PANEL_ID} .sjda-more{flex:0 0 auto;min-width:38px;height:28px;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-itemmeta{font-size:11px;color:var(--sjda-faint);margin-top:5px;word-break:break-word;}
#${PANEL_ID} .sjda-item:not(.sjda-item-open) .sjda-itembody{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
#${PANEL_ID} .sjda-itemacts{display:none;align-items:center;gap:6px;flex-wrap:wrap;margin-top:9px;padding-top:8px;border-top:1px dashed var(--sjda-border-soft);}
#${PANEL_ID} .sjda-item-open .sjda-itemacts{display:flex;}
#${PANEL_ID}.sjda-view-item .sjda-search,
#${PANEL_ID}.sjda-view-read .sjda-search,
#${PANEL_ID}.sjda-view-edit .sjda-search{display:none;}
/* 编辑页 */
#${PANEL_ID} .sjda-formpage{border:1px solid var(--sjda-border);background:var(--sjda-bg);padding:14px;border-radius:11px;}
/* ---------- v5.3.2 玩家资料页（默认查看态；卡片高度随内容） / 编辑模式 ---------- */
#${PANEL_ID} .sjda-profile{border:none;background:transparent;padding:0;}
#${PANEL_ID} .sjda-pfhead{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:12px 14px;border:1px solid var(--sjda-border);border-radius:12px;background:var(--sjda-subtle);margin-bottom:10px;}
#${PANEL_ID} .sjda-pfavatar{width:44px;height:44px;flex:0 0 auto;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:700;color:var(--sjda-accent);background:var(--sjda-accent-bg);border:1px solid var(--sjda-accent-bd);}
#${PANEL_ID} .sjda-pfwho{min-width:0;flex:1 1 140px;}
#${PANEL_ID} .sjda-pfname{font-size:18px;font-weight:700;line-height:1.3;color:var(--sjda-text);word-break:break-word;}
#${PANEL_ID} .sjda-pftags{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px;}
#${PANEL_ID} .sjda-pftag2{font-size:12px;line-height:1.5;padding:1px 8px;border-radius:999px;border:1px solid var(--sjda-border);background:var(--sjda-bg);color:var(--sjda-text-2);}
#${PANEL_ID} .sjda-pfacts{display:flex;gap:6px;flex:0 0 auto;}
#${PANEL_ID} .sjda-pfcard{border:1px solid var(--sjda-border);border-radius:12px;background:var(--sjda-bg);padding:12px 14px;margin-bottom:10px;}
#${PANEL_ID} .sjda-playmode-row{display:flex;gap:6px;flex-wrap:wrap;margin:4px 0 6px;}
#${PANEL_ID} .sjda-playmode-btn{border:1px solid var(--sjda-border);border-radius:999px;background:var(--sjda-bg);color:var(--sjda-text-2);font-size:12px;line-height:1.6;padding:3px 12px;cursor:pointer;}
#${PANEL_ID} .sjda-playmode-on{color:var(--sjda-accent);border-color:var(--sjda-accent-bd);background:var(--sjda-accent-soft);font-weight:600;}
#${PANEL_ID} .sjda-pfcard-h{display:flex;align-items:center;gap:6px;margin-bottom:6px;}
#${PANEL_ID} .sjda-pfcard-t{font-size:12.5px;font-weight:700;letter-spacing:.02em;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-pfgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px 14px;align-items:start;}
#${PANEL_ID} .sjda-pfpara-w{margin:0 0 8px;}
#${PANEL_ID} .sjda-pfgrid .sjda-pfpara-w{margin-bottom:0;}
#${PANEL_ID} .sjda-pfsec-t{font-size:12px;font-weight:600;color:var(--sjda-text-2);margin-bottom:3px;}
#${PANEL_ID} .sjda-pfpara{font-size:14px;line-height:1.7;color:var(--sjda-text);white-space:pre-wrap;word-break:break-word;}
#${PANEL_ID} .sjda-pfkv{display:flex;gap:8px;align-items:baseline;margin:0 0 6px;font-size:13.5px;line-height:1.65;}
#${PANEL_ID} .sjda-pfkv-k{flex:0 0 auto;min-width:64px;font-size:12.5px;font-weight:600;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-pfkv-v{min-width:0;color:var(--sjda-text);word-break:break-word;white-space:pre-wrap;}
#${PANEL_ID} .sjda-pfempty{color:var(--sjda-faint);font-size:12.5px;font-style:normal;}
#${PANEL_ID} .sjda-pfstate{border-color:var(--sjda-accent-bd);background:var(--sjda-accent-soft);}
#${PANEL_ID} .sjda-pftag{display:inline-block;margin-left:5px;font-size:11px;font-style:normal;line-height:1.5;padding:0 6px;border-radius:999px;background:var(--sjda-accent-bg);border:1px solid var(--sjda-accent-bd);color:var(--sjda-accent);vertical-align:1px;}
#${PANEL_ID} .sjda-pfainote{border:1px solid var(--sjda-warn-bd);background:var(--sjda-warn-bg);color:var(--sjda-warn);border-radius:8px;padding:7px 10px;margin-bottom:10px;}
#${PANEL_ID} .sjda-storyev{display:flex;align-items:flex-start;gap:8px;padding:7px 0;border-bottom:1px dashed var(--sjda-border);}
#${PANEL_ID} .sjda-storyev:last-child{border-bottom:0;}
#${PANEL_ID} .sjda-storyevmain{flex:1 1 auto;min-width:0;font-size:13.5px;line-height:1.65;color:var(--sjda-text);word-break:break-word;}
#${PANEL_ID} .sjda-storyevtx{white-space:pre-wrap;}
#${PANEL_ID} .sjda-storyevdone{opacity:.8;}
#${PANEL_ID} .sjda-storysum{display:block;}
#${PANEL_ID} .sjda-scenelist{max-height:200px;overflow:auto;border:1px solid var(--sjda-border);border-radius:8px;padding:6px 10px;margin-bottom:8px;}
#${PANEL_ID} .sjda-maintcats{display:flex;flex-wrap:wrap;gap:6px 12px;margin:4px 0 8px;}
#${PANEL_ID} .sjda-maintcat{display:inline-flex;align-items:center;gap:4px;font-size:13px;}
#${PANEL_ID} .sjda-maintgrp{margin-top:10px;}
#${PANEL_ID} .sjda-maintitem{border:1px solid var(--sjda-border);border-radius:8px;padding:7px 9px;margin-bottom:6px;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-maintname{font-size:13px;font-weight:600;color:var(--sjda-text);margin-bottom:3px;}
#${PANEL_ID} .sjda-maintline{font-size:12.5px;line-height:1.7;color:var(--sjda-text-2);word-break:break-word;}
#${PANEL_ID} .sjda-maintold{color:var(--sjda-muted);text-decoration:line-through;opacity:.8;}
#${PANEL_ID} .sjda-maintnew{color:var(--sjda-text);font-weight:600;}
#${PANEL_ID} .sjda-profile>.sjda-field{border:1px solid var(--sjda-border);border-radius:12px;background:var(--sjda-bg);padding:12px 14px;margin-bottom:10px;}
@media (max-width:520px){#${PANEL_ID} .sjda-pfacts{width:100%;justify-content:flex-end;}}
#${PANEL_ID} .sjda-formnote{font-weight:400;font-size:11px;color:var(--sjda-faint);margin-left:6px;}
#${PANEL_ID} .sjda-adv{margin-top:10px;border-top:1px dashed var(--sjda-border);padding-top:9px;}
#${PANEL_ID} .sjda-adv summary{font-size:12px;font-weight:500;color:var(--sjda-muted);cursor:pointer;}
#${PANEL_ID} .sjda-fold{margin-top:12px;border:1px solid var(--sjda-border);border-radius:9px;padding:8px 10px;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-fold summary{font-size:12px;font-weight:600;color:var(--sjda-muted);cursor:pointer;user-select:none;}
#${PANEL_ID} .sjda-formdel{width:100%;margin-top:14px;color:var(--sjda-danger);border-color:var(--sjda-danger-bd);background:var(--sjda-danger-bg);}
#${PANEL_ID} .sjda-item{border:1px solid var(--sjda-border);border-radius:10px;padding:10px 12px;background:var(--sjda-bg);transition:border-color .14s ease;}
#${PANEL_ID} .sjda-item-live{border-left:3px solid var(--sjda-accent);}
#${PANEL_ID} .sjda-item-idle{border-left:3px solid var(--sjda-border-strong);}
#${PANEL_ID} .sjda-itemhead{display:flex;align-items:center;gap:6px;margin-bottom:5px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-itemtitle{font-size:13.5px;font-weight:600;color:var(--sjda-text);word-break:break-word;flex:1 1 auto;min-width:0;}
#${PANEL_ID} .sjda-itemhead .sjda-mini{flex:0 0 auto;}
#${PANEL_ID} .sjda-tgl-on{color:var(--sjda-accent);border-color:var(--sjda-accent-bd);background:var(--sjda-accent-soft);}
#${PANEL_ID} .sjda-item-off{background:var(--sjda-subtle);border-style:dashed;}
#${PANEL_ID} .sjda-item-off .sjda-itemtitle{color:var(--sjda-faint);font-weight:500;}
#${PANEL_ID} .sjda-item-off .sjda-itembody{color:var(--sjda-faint);}
#${PANEL_ID} .sjda-offbadge{font-size:10.5px;color:var(--sjda-muted);background:var(--sjda-subtle);border:1px solid var(--sjda-border);border-radius:999px;padding:0 7px;line-height:18px;flex:0 0 auto;}
#${PANEL_ID} .sjda-mini-ai{color:var(--sjda-info);border-color:var(--sjda-info-bd);background:var(--sjda-info-bg);}
/* ---------- 搜索 ---------- */
#${PANEL_ID} .sjda-search{display:flex;align-items:center;gap:8px;padding:10px 18px;border-bottom:1px solid var(--sjda-border-soft);background:var(--sjda-bg);}
#${PANEL_ID} .sjda-searchinput{flex:1 1 auto;min-width:0;box-sizing:border-box;border:1px solid var(--sjda-border-strong);border-radius:9px;padding:7px 11px;font-size:13px;font-family:inherit;background:var(--sjda-subtle);color:var(--sjda-text);transition:border-color .14s ease,background .14s ease;}
#${PANEL_ID} .sjda-searchinput:focus{outline:none;border-color:var(--sjda-accent);background:var(--sjda-bg);}
#${PANEL_ID} .sjda-searchsum{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--sjda-muted);margin-bottom:10px;}
#${PANEL_ID} .sjda-searchsum b{color:var(--sjda-accent);font-size:13px;}
#${PANEL_ID} .sjda-srows{display:flex;flex-direction:column;gap:7px;}
#${PANEL_ID} .sjda-srow{border:1px solid var(--sjda-border);border-radius:10px;padding:9px 11px;cursor:pointer;background:var(--sjda-bg);transition:border-color .14s ease,background .14s ease;}
#${PANEL_ID} .sjda-srow:hover{border-color:var(--sjda-accent-bd);background:var(--sjda-accent-soft);}
#${PANEL_ID} .sjda-srowhead{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-scat{font-size:11px;color:var(--sjda-muted);background:var(--sjda-subtle);border-radius:999px;padding:1px 7px;flex:0 0 auto;}
#${PANEL_ID} .sjda-stitle{font-size:13px;font-weight:600;color:var(--sjda-text);word-break:break-word;flex:1 1 auto;min-width:0;}
#${PANEL_ID} .sjda-swhy{font-size:11px;color:var(--sjda-warn);background:var(--sjda-warn-bg);border-radius:999px;padding:1px 7px;flex:0 0 auto;}
#${PANEL_ID} .sjda-sbody{font-size:12px;color:var(--sjda-text-2);line-height:1.7;margin-top:4px;white-space:pre-wrap;word-break:break-word;}
#${PANEL_ID} .sjda-mark{background:var(--sjda-mark-bg);color:inherit;border-radius:3px;padding:0 2px;}
#${PANEL_ID} .sjda-frow{display:flex;gap:8px;margin-top:6px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-frow .sjda-f-trigger{flex:1 1 58%;min-width:0;}
#${PANEL_ID} .sjda-frow .sjda-f-sticky{flex:0 1 32%;min-width:0;}
#${PANEL_ID} .sjda-itembody{font-size:13px;color:var(--sjda-text-2);line-height:1.75;white-space:pre-wrap;word-break:break-word;}
#${PANEL_ID} .sjda-itembody .xref{background:var(--sjda-accent-bg);color:var(--sjda-accent);border:1px solid var(--sjda-accent-bd);border-radius:5px;padding:0 4px;font-weight:600;}
#${PANEL_ID} .sjda-itembody .xref-bad{background:var(--sjda-danger-bg);color:var(--sjda-danger);border-color:var(--sjda-danger-bd);}
#${PANEL_ID} .sjda-formhint{margin-top:6px;font-size:12px;line-height:1.65;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-formhint b{color:var(--sjda-text-2);}
#${PANEL_ID} .sjda-form{border:1px solid var(--sjda-border);border-radius:11px;padding:14px;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-formtitle{font-size:12.5px;font-weight:600;color:var(--sjda-text-2);margin-bottom:6px;}
#${PANEL_ID} .sjda-input,#${PANEL_ID} .sjda-textarea{width:100%;box-sizing:border-box;border:1px solid var(--sjda-border-strong);border-radius:8px;padding:8px 10px;font-size:16px;font-family:inherit;margin-bottom:8px;background:var(--sjda-subtle);color:var(--sjda-text);transition:border-color .14s ease,background .14s ease;}
#${PANEL_ID} .sjda-textarea{min-height:132px;line-height:1.65;resize:vertical;}
#${PANEL_ID} .sjda-input:focus,#${PANEL_ID} .sjda-textarea:focus{outline:none;border-color:var(--sjda-accent);background:var(--sjda-bg);}
/* ---------- 注入体量 / 命中状态 ---------- */
#${PANEL_ID} .sjda-count-inj{background:var(--sjda-info-bg);border:1px solid var(--sjda-info-bd);color:var(--sjda-info);margin-left:0;}
#${PANEL_ID} .sjda-count-warn{background:var(--sjda-warn-bg);border-color:var(--sjda-warn-bd);color:var(--sjda-warn);}
#${PANEL_ID} .sjda-len{font-size:11px;color:var(--sjda-faint);flex:0 0 auto;margin-right:2px;}
#${PANEL_ID} .sjda-hit{font-size:10.5px;line-height:18px;border-radius:999px;padding:0 7px;flex:0 0 auto;border:1px solid transparent;}
#${PANEL_ID} .sjda-hit-on{color:var(--sjda-accent);background:var(--sjda-accent-bg);border-color:var(--sjda-accent-bd);}
#${PANEL_ID} .sjda-hit-off{color:var(--sjda-muted);background:var(--sjda-subtle);border-color:var(--sjda-border);}
#${PANEL_ID} .sjda-hit-no{color:var(--sjda-faint);background:var(--sjda-subtle);border-color:var(--sjda-border-soft);}
/* ---------- 最近删除（回收站）---------- */
#${PANEL_ID} .sjda-trash{margin-top:14px;border:1px dashed var(--sjda-border-strong);border-radius:10px;padding:8px 12px;font-size:12px;background:var(--sjda-subtle);}
#${PANEL_ID} .sjda-trash summary{cursor:pointer;color:var(--sjda-muted);font-size:12px;}
#${PANEL_ID} .sjda-trashlist{display:flex;flex-direction:column;gap:6px;margin-top:8px;}
#${PANEL_ID} .sjda-trashrow{display:flex;align-items:flex-start;gap:8px;padding:9px 10px;border:1px solid var(--sjda-border-soft);border-radius:9px;background:var(--sjda-bg);flex-wrap:wrap;}
#${PANEL_ID} .sjda-trashrow+.sjda-trashrow{margin-top:7px;}
#${PANEL_ID} .sjda-logrow{padding:7px 0;border-top:1px solid var(--sjda-border-soft);font-size:12px;line-height:1.6;color:var(--sjda-text-2);overflow-wrap:anywhere;}
#${PANEL_ID} .sjda-logrow:first-child{border-top:none;}
#${PANEL_ID} .sjda-logsub{margin-top:2px;white-space:pre-wrap;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-logbad{color:var(--sjda-danger);}
#${PANEL_ID} .sjda-trashrow-all{background:var(--sjda-warn-bg);border-color:var(--sjda-warn-bd);border-left:3px solid var(--sjda-warn);}
#${PANEL_ID} .sjda-trashmeta{display:block;font-size:11px;color:var(--sjda-faint);margin-top:2px;font-weight:400;}
/* ---------- 浮层（导入 / 导出 / 模板 / 设置）---------- */
#${PANEL_ID} .sjda-sheet{position:absolute;inset:0;background:var(--sjda-mask);z-index:2;display:flex;align-items:center;justify-content:center;padding:20px;pointer-events:auto;}
#${PANEL_ID} .sjda-sheetbox{background:var(--sjda-bg);color:var(--sjda-text);border:1px solid var(--sjda-border);border-radius:14px;box-shadow:var(--sjda-shadow);width:min(640px,100%);max-height:82vh;display:flex;flex-direction:column;overflow:hidden;min-width:0;}
#${PANEL_ID} .sjda-sheettitle{font-size:15px;font-weight:600;padding:13px 16px;border-bottom:1px solid var(--sjda-border);flex:0 0 auto;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-sheetbody{padding:14px 16px;overflow:auto;flex:1 1 auto;font-size:13px;line-height:1.75;color:var(--sjda-text-2);-webkit-overflow-scrolling:touch;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-sheetbody b{color:var(--sjda-accent);}
#${PANEL_ID} .sjda-sheetarea{width:100%;box-sizing:border-box;min-height:190px;max-height:40vh;border:1px solid var(--sjda-border-strong);border-radius:9px;padding:9px 11px;margin-top:9px;font-family:ui-monospace,Consolas,monospace;font-size:13px;line-height:1.6;background:var(--sjda-subtle);color:var(--sjda-text);resize:vertical;display:block;}
#${PANEL_ID} .sjda-sheetarea:focus{outline:none;border-color:var(--sjda-accent);background:var(--sjda-bg);}
#${PANEL_ID} .sjda-sheetarea[readonly]{background:var(--sjda-subtle);color:var(--sjda-muted);}
#${PANEL_ID} .sjda-sheetnote{margin-top:8px;font-size:12px;line-height:1.7;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-tplbtns{margin-top:10px;display:flex;gap:7px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-tplrow{margin-top:9px;border:1px solid var(--sjda-border);border-radius:10px;padding:9px 11px;background:var(--sjda-subtle);}
#${PANEL_ID} .sjda-tplhead{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-tplname{font-weight:600;font-size:13px;color:var(--sjda-text);}
#${PANEL_ID} .sjda-tplmeta{font-size:11px;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-tplops{margin-top:7px;display:flex;gap:6px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-pnotice{margin:0 0 10px;border:1px solid var(--sjda-warn-bd);border-radius:10px;padding:9px 11px;background:var(--sjda-warn-bg);}
#${PANEL_ID} .sjda-pnoticetext{font-size:12px;line-height:1.7;color:var(--sjda-warn);word-break:break-word;}
#${PANEL_ID} .sjda-pnoticeops{margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-tplgroup{margin:14px 0 4px;padding-top:12px;border-top:1px solid var(--sjda-border);font-size:12.5px;font-weight:600;color:var(--sjda-text);display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-tplgroup span{font-weight:400;font-size:11px;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-itplbar{display:flex;align-items:center;gap:6px;margin:9px 0 2px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-itplcount{font-size:11.5px;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-itplcat{margin:11px 0 2px;font-size:12px;font-weight:600;color:var(--sjda-text-2);}
#${PANEL_ID} .sjda-itplcatn{margin-left:6px;font-weight:400;font-size:11px;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-itplrow{display:flex;align-items:center;gap:8px;padding:5px 2px;font-size:13px;line-height:1.5;cursor:pointer;}
#${PANEL_ID} .sjda-itplrow input{flex:0 0 auto;width:16px;height:16px;margin:0;accent-color:var(--sjda-accent);}
#${PANEL_ID} .sjda-itpltitle{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--sjda-text);}
#${PANEL_ID} .sjda-itplsnip{flex:1 1 35%;min-width:0;font-size:11px;color:var(--sjda-faint);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#${PANEL_ID} .sjda-btn[disabled]{opacity:.55;cursor:not-allowed;}
#${PANEL_ID} .sjda-modepick{margin-top:9px;display:flex;flex-direction:column;gap:6px;}
#${PANEL_ID} .sjda-modepick>div{border:1px solid var(--sjda-border);border-radius:9px;padding:8px 11px;background:var(--sjda-subtle);}
#${PANEL_ID} .sjda-modepick>div>b{display:block;font-size:13px;margin-bottom:1px;color:var(--sjda-text);}
#${PANEL_ID} .sjda-modepick span{font-size:12px;line-height:1.6;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-modepick span b{color:var(--sjda-text-2);font-weight:600;}
#${PANEL_ID} .sjda-pickrow{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px;}
#${PANEL_ID} .sjda-pickhint{font-size:12px;line-height:1.6;color:var(--sjda-muted);flex:1 1 150px;min-width:0;}
#${PANEL_ID} .sjda-sheet.sjda-drop .sjda-sheetbox{outline:2px dashed var(--sjda-accent);outline-offset:-6px;}
#${PANEL_ID} .sjda-sheet.sjda-drop::after{content:"松手即读入这个 .json";position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:14px;color:var(--sjda-accent);background:var(--sjda-accent-bg);pointer-events:none;}
#${PANEL_ID} .sjda-sheeterr{display:none;margin-top:9px;font-size:12px;line-height:1.7;color:var(--sjda-danger);background:var(--sjda-danger-bg);border:1px solid var(--sjda-danger-bd);border-radius:8px;padding:8px 10px;word-break:break-word;}
#${PANEL_ID} .sjda-sheetok{color:var(--sjda-accent);}
#${PANEL_ID} .sjda-sheetbad{color:var(--sjda-danger);}
#${PANEL_ID} .sjda-stat{display:flex;gap:16px;flex-wrap:wrap;background:var(--sjda-subtle);border:1px solid var(--sjda-border);border-radius:9px;padding:9px 12px;font-size:12px;color:var(--sjda-text-2);}
#${PANEL_ID} .sjda-stat b{font-size:13px;}
#${PANEL_ID} .sjda-sheetfoot{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;padding:12px 16px;border-top:1px solid var(--sjda-border);flex:0 0 auto;background:var(--sjda-bg);}
/* ---------- 当前注入页 ---------- */
#${PANEL_ID} .sjda-injblock{border:1px solid var(--sjda-border);border-radius:11px;background:var(--sjda-bg);overflow:hidden;margin-bottom:10px;}
#${PANEL_ID} .sjda-injhead{display:flex;align-items:center;gap:8px;padding:9px 12px;background:var(--sjda-subtle);border-bottom:1px solid var(--sjda-border-soft);font-size:12.5px;font-weight:600;color:var(--sjda-text);flex-wrap:wrap;}
#${PANEL_ID} .sjda-injmeta{margin-left:auto;font-size:11px;font-weight:500;color:var(--sjda-muted);background:var(--sjda-bg);border:1px solid var(--sjda-border-soft);border-radius:999px;padding:1px 8px;}
#${PANEL_ID} .sjda-injtext{margin:0;background:var(--sjda-bg);border:0;border-radius:0;padding:11px 12px;font-family:ui-monospace,Consolas,monospace;font-size:11.5px;line-height:1.75;white-space:pre-wrap;word-break:break-word;color:var(--sjda-text-2);max-height:none;overflow:visible;}
#${PANEL_ID} .sjda-injbody{padding:10px 12px;font-size:12px;line-height:1.8;color:var(--sjda-text-2);}
#${PANEL_ID} .sjda-kv{display:flex;gap:8px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-kv+.sjda-kv{margin-top:3px;}
#${PANEL_ID} .sjda-kv .sjda-k{color:var(--sjda-faint);flex:0 0 72px;min-width:0;}
#${PANEL_ID} .sjda-kv .sjda-v{flex:1 1 160px;min-width:0;word-break:break-word;}
#${PANEL_ID} .sjda-distrow{display:flex;align-items:center;gap:8px;flex-wrap:nowrap;}
#${PANEL_ID} .sjda-distrow+.sjda-distrow{margin-top:5px;}
#${PANEL_ID} .sjda-distname{flex:0 0 72px;min-width:0;font-size:12px;color:var(--sjda-text-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
#${PANEL_ID} .sjda-distbar{flex:1 1 60px;min-width:40px;height:6px;border-radius:999px;background:var(--sjda-border-soft);overflow:hidden;}
#${PANEL_ID} .sjda-distbar i{display:block;height:100%;background:var(--sjda-accent);opacity:.72;border-radius:999px;}
#${PANEL_ID} .sjda-distnum{flex:0 0 auto;font-size:11px;color:var(--sjda-faint);white-space:nowrap;}
#${PANEL_ID} .sjda-injtip{margin-top:8px;padding:8px 10px;border-radius:9px;background:var(--sjda-subtle);border:1px solid var(--sjda-border-soft);font-size:11.5px;line-height:1.7;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-injtip-warn{background:var(--sjda-warn-bg);border-color:var(--sjda-warn-bd);color:var(--sjda-warn);}
#${PANEL_ID} .sjda-wefloor{border:1px solid var(--sjda-border-soft);border-radius:9px;padding:8px 10px;background:var(--sjda-subtle);}
#${PANEL_ID} .sjda-wefloor+.sjda-wefloor{margin-top:8px;}
#${PANEL_ID} .sjda-wefhead{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;font-size:11.5px;font-weight:600;color:var(--sjda-muted);}
#${PANEL_ID} .sjda-weflag{font-size:10.5px;font-weight:400;color:var(--sjda-faint);}
#${PANEL_ID} .sjda-werow{display:flex;align-items:flex-start;gap:7px;padding:6px 0;border-top:1px dashed var(--sjda-border-soft);}
#${PANEL_ID} .sjda-werow:first-of-type{border-top:0;padding-top:2px;}
#${PANEL_ID} .sjda-wesym{flex:0 0 auto;min-width:20px;height:20px;line-height:18px;text-align:center;border-radius:6px;font-size:11.5px;font-weight:700;border:1px solid var(--sjda-border);background:var(--sjda-bg);color:var(--sjda-muted);}
#${PANEL_ID} .sjda-wesym-add{color:var(--sjda-accent);background:var(--sjda-accent-bg);border-color:var(--sjda-accent-bd);}
#${PANEL_ID} .sjda-wesym-upd{color:var(--sjda-info);background:var(--sjda-info-bg);border-color:var(--sjda-info-bd);}
#${PANEL_ID} .sjda-wesym-del{color:var(--sjda-danger);background:var(--sjda-danger-bg);border-color:var(--sjda-danger-bd);}
#${PANEL_ID} .sjda-wesym-rel{color:var(--sjda-warn);background:var(--sjda-warn-bg);border-color:var(--sjda-warn-bd);}
#${PANEL_ID} .sjda-wemain{flex:1 1 auto;min-width:0;}
#${PANEL_ID} .sjda-wetitle{font-size:12.5px;font-weight:600;color:var(--sjda-text);word-break:break-word;line-height:1.45;}
#${PANEL_ID} .sjda-wesnip{font-size:11.5px;color:var(--sjda-muted);margin-top:2px;line-height:1.5;word-break:break-word;}
#${PANEL_ID} .sjda-weacts{display:flex;align-items:center;gap:5px;flex:0 0 auto;flex-wrap:wrap;}
#${PANEL_ID} .sjda-footnote{margin-top:14px;font-size:11px;color:var(--sjda-faint);line-height:1.8;border-top:1px dashed var(--sjda-border);padding-top:10px;}
/* ---------- 设置入口 / 最近删除 / 类型库 ---------- */
#${PANEL_ID} .sjda-setrow{display:flex;align-items:center;gap:8px;padding:11px 0;border-top:1px solid var(--sjda-border-soft);font-size:13px;color:var(--sjda-text);cursor:pointer;}
#${PANEL_ID} .sjda-setrow:hover{color:var(--sjda-accent);}
#${PANEL_ID} .sjda-setmain{flex:1 1 auto;min-width:0;}
#${PANEL_ID} .sjda-setsub{font-size:11.5px;color:var(--sjda-faint);}
#${PANEL_ID} .sjda-setarr{color:var(--sjda-faint);font-size:15px;flex:0 0 auto;}
/* ---------- 人物关系：选人 / 选类型 ---------- */
#${PANEL_ID} .sjda-pickhint{font-size:11.5px;color:var(--sjda-muted);margin:0 0 6px 2px;}
#${PANEL_ID} .sjda-itemrelacts{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px;}
/* ---------- 反馈页 ---------- */
#${PANEL_ID} .sjda-fbprefill{margin-bottom:10px;padding:8px 10px;border-radius:9px;background:var(--sjda-accent-soft);border:1px solid var(--sjda-accent-bd);font-size:12px;line-height:1.7;color:var(--sjda-accent);}
#${PANEL_ID} .sjda-fbprefill b{display:block;font-size:11px;color:var(--sjda-muted);margin-bottom:1px;}
#${PANEL_ID} .sjda-fbhead{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:9px;}
#${PANEL_ID} .sjda-fbsum{font-size:13px;color:var(--sjda-text);}
#${PANEL_ID} .sjda-fbsum b{color:var(--sjda-danger);font-size:15px;}
#${PANEL_ID} .sjda-fbnote{padding:9px 11px;border-radius:10px;background:var(--sjda-bg);border:1px solid var(--sjda-border);font-size:11.5px;line-height:1.75;color:var(--sjda-muted);margin-bottom:10px;}
#${PANEL_ID} .sjda-fbnote b{color:var(--sjda-text-2);}
#${PANEL_ID} .sjda-fbitem{border:1px solid var(--sjda-border);border-radius:11px;background:var(--sjda-bg);padding:11px 12px;margin-bottom:8px;}
#${PANEL_ID} .sjda-fbitop{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;}
#${PANEL_ID} .sjda-fbtitle{font-size:13.5px;color:var(--sjda-text);}
#${PANEL_ID} .sjda-fbtag{font-size:10.5px;font-weight:600;border-radius:999px;padding:1px 7px;flex:0 0 auto;}
#${PANEL_ID} .sjda-fbtag-ms{color:var(--sjda-info);background:var(--sjda-info-bg);border:1px solid var(--sjda-info-bd);}
#${PANEL_ID} .sjda-fbtag-th{color:var(--sjda-warn);background:var(--sjda-warn-bg);border:1px solid var(--sjda-warn-bd);}
#${PANEL_ID} .sjda-fbtag-cf{color:var(--sjda-danger);background:var(--sjda-danger-bg);border:1px solid var(--sjda-danger-bd);}
#${PANEL_ID} .sjda-fbtag-bk{color:var(--sjda-muted);background:var(--sjda-subtle);border:1px solid var(--sjda-border);}
#${PANEL_ID} .sjda-fbtag-ft{color:var(--sjda-warn);background:var(--sjda-warn-bg);border:1px solid var(--sjda-warn-bd);}
#${PANEL_ID} .sjda-fbtag-ch{color:var(--sjda-accent);background:var(--sjda-accent-bg);border:1px solid var(--sjda-accent-bd);}
#${PANEL_ID} .sjda-fbcat{font-size:10.5px;color:var(--sjda-faint);background:var(--sjda-subtle);border:1px solid var(--sjda-border-soft);border-radius:999px;padding:0 6px;}
#${PANEL_ID} .sjda-fbfloor{font-size:10.5px;color:var(--sjda-faint);}
#${PANEL_ID} .sjda-fbdead{font-size:10.5px;color:var(--sjda-warn);background:var(--sjda-warn-bg);border:1px solid var(--sjda-warn-bd);border-radius:999px;padding:0 6px;}
#${PANEL_ID} .sjda-fbline{font-size:12.5px;line-height:1.7;color:var(--sjda-text-2);}
#${PANEL_ID} .sjda-fbp{margin-bottom:3px;}
#${PANEL_ID} .sjda-fba{color:var(--sjda-accent);}
#${PANEL_ID} .sjda-fbacts{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;}
#${PANEL_ID} .sjda-fbmore{margin-top:10px;padding:9px 0 3px;border-top:1px dashed var(--sjda-border);font-size:11.5px;color:var(--sjda-faint);text-align:center;cursor:pointer;}
#${PANEL_ID} .sjda-fblist-old{margin-top:8px;opacity:.75;}
#${PANEL_ID} .sjda-fbempty{text-align:center;padding:30px 14px;color:var(--sjda-muted);background:var(--sjda-bg);border:1px dashed var(--sjda-border);border-radius:12px;}
#${PANEL_ID} .sjda-fbemptyi{font-size:26px;color:var(--sjda-border-strong);margin-bottom:6px;}
#${PANEL_ID} .sjda-fbemptyt{font-size:13.5px;font-weight:600;color:var(--sjda-text);margin-bottom:8px;}
#${PANEL_ID} .sjda-fbemptyb{font-size:12px;line-height:1.85;text-align:left;max-width:330px;margin:0 auto;}
/* ---------- 手机端（窄屏）适配（严守零布局突变铁律）---------- */
@media (max-width:640px){
  #${PANEL_ID}{--sjda-top:calc(6px + env(safe-area-inset-top,0px));}
  #${PANEL_ID} .sjda-mask{padding:0;align-items:flex-end;padding-top:var(--sjda-top);}
  #${PANEL_ID} .sjda-box{width:100%;max-width:100%;height:100%;max-height:100%;border-radius:14px 14px 0 0;border-left:0;border-right:0;border-bottom:0;}
  #${PANEL_ID} .sjda-sheet{padding:0;align-items:flex-start;justify-content:center;padding-top:var(--sjda-top);}
  #${PANEL_ID} .sjda-sheetbox{width:100%;max-width:100%;border-radius:0 0 14px 14px;max-height:100%;}
  #${PANEL_ID} .sjda-sheetarea{min-height:150px;max-height:30vh;font-size:16px;}
  #${PANEL_ID} .sjda-sheetfoot{justify-content:stretch;}
  #${PANEL_ID} .sjda-sheetfoot .sjda-btn{flex:1 1 auto;text-align:center;padding:8px 12px;}
  #${PANEL_ID} .sjda-head{padding:11px 14px;gap:8px;}
  #${PANEL_ID} .sjda-title{font-size:15px;width:100%;line-height:1.5;}
  #${PANEL_ID} .sjda-count{margin-left:0;font-size:11.5px;white-space:normal;}
  #${PANEL_ID} .sjda-count-inj{margin-left:0;}
  #${PANEL_ID} .sjda-actions{width:100%;gap:7px;justify-content:flex-start;}
  #${PANEL_ID} .sjda-head .sjda-gear{line-height:34px;min-height:36px;padding:0 13px;font-size:13.5px;}
  #${PANEL_ID} .sjda-head .sjda-themebt{min-width:42px;padding:0 12px;font-size:15px;}
  #${PANEL_ID} .sjda-head .sjda-btn-close{margin-left:auto;min-height:36px;line-height:34px;padding:0 15px;font-size:13.5px;}
  #${PANEL_ID} .sjda-btn{padding:7px 12px;font-size:13px;}
  #${PANEL_ID} .sjda-tabs{padding:0 8px;}
  #${PANEL_ID} .sjda-body-wrap{padding:12px 14px 20px;}
  #${PANEL_ID} .sjda-cardhead{padding:9px 11px;gap:8px;}
  #${PANEL_ID} .sjda-cardname{font-size:14px;}
  #${PANEL_ID} .sjda-cardhead .sjda-mini{padding:5px 10px;font-size:12px;}
  #${PANEL_ID} .sjda-items .sjda-mini{padding:5px 12px;font-size:12px;}
  #${PANEL_ID} .sjda-itemhead{gap:6px;}
  #${PANEL_ID} .sjda-itemacts .sjda-mini{padding:5px 10px;font-size:12px;}
  #${PANEL_ID} .sjda-dirrow{flex-direction:column;gap:8px;}
  #${PANEL_ID} .sjda-dirrow .sjda-diracts{width:100%;justify-content:flex-end;}
  #${PANEL_ID} .sjda-storyev .sjda-diracts{width:auto;flex:0 0 auto;justify-content:flex-end;}
  #${PANEL_ID} .sjda-search{padding:9px 14px;}
  #${PANEL_ID} .sjda-searchinput{font-size:16px;}
  #${PANEL_ID} .sjda-len{display:none;}
  #${PANEL_ID} .sjda-input,#${PANEL_ID} .sjda-textarea{font-size:16px;}
}

/* ---------- v4.0.0：字段模板表单 / 地理树 / 二级分组 / 只读壳 ---------- */
#${PANEL_ID} .sjda-field{display:block;margin:10px 0 0;}
#${PANEL_ID} .sjda-flabel{display:block;font-weight:600;font-size:13px;color:var(--sjda-text-2);margin:0 0 4px;line-height:1.4;overflow-wrap:anywhere;}
#${PANEL_ID} .sjda-freq{color:var(--sjda-danger);margin-left:3px;font-weight:700;}
#${PANEL_ID} .sjda-field .sjda-finput{width:100%;box-sizing:border-box;}
#${PANEL_ID} .sjda-flabel .sjda-formnote,#${PANEL_ID} .sjda-field .sjda-formnote{display:block;font-weight:400;font-size:11px;color:var(--sjda-muted);margin-top:2px;}
#${PANEL_ID} .sjda-field-miss .sjda-flabel{color:var(--sjda-danger);}
#${PANEL_ID} .sjda-field-miss .sjda-finput{border-color:var(--sjda-danger);}
#${PANEL_ID} .sjda-subhead{display:flex;align-items:center;gap:6px;margin:10px 0 4px;font-weight:700;font-size:12px;color:var(--sjda-muted);letter-spacing:.02em;}
#${PANEL_ID} .sjda-subn{display:inline-block;min-width:16px;text-align:center;font-size:11px;font-weight:600;padding:0 5px;border-radius:9px;background:var(--sjda-hover);color:var(--sjda-text-2);}
#${PANEL_ID} .sjda-itemfields,#${PANEL_ID} .sjda-geofields{margin:2px 0 4px;padding:4px 8px;border-left:2px solid var(--sjda-border);background:var(--sjda-subtle);border-radius:4px;}
#${PANEL_ID} .sjda-fv{font-size:13px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--sjda-text);}
#${PANEL_ID} .sjda-fk{color:var(--sjda-muted);font-weight:600;}
#${PANEL_ID} .sjda-itemsum{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;}
#${PANEL_ID} .sjda-geotree{display:flex;flex-direction:column;gap:2px;}
#${PANEL_ID} .sjda-georow{border-bottom:1px solid var(--sjda-border-soft);padding-top:2px;padding-bottom:2px;min-width:0;}
#${PANEL_ID} .sjda-geohead{display:flex;align-items:center;flex-wrap:wrap;gap:4px;min-width:0;}
#${PANEL_ID} .sjda-geotitle{font-weight:600;font-size:13px;color:var(--sjda-text);overflow-wrap:anywhere;}
#${PANEL_ID} .sjda-geofields{padding-left:6px;margin-top:2px;}
#${PANEL_ID} .sjda-relrow{display:flex;align-items:center;gap:6px;padding:3px 0;font-size:13px;overflow-wrap:anywhere;border-bottom:1px dashed var(--sjda-border-soft);}
#${PANEL_ID} .sjda-itemrelacts{margin-top:4px;}
#${PANEL_ID} .sjda-legacy{padding:18px 14px;}
#${PANEL_ID} .sjda-legacytitle{font-weight:700;font-size:15px;margin-bottom:6px;color:var(--sjda-text);}
#${PANEL_ID} .sjda-legacytext{font-size:13px;line-height:1.7;color:var(--sjda-text-2);margin-bottom:12px;overflow-wrap:anywhere;}
#${PANEL_ID} .sjda-legacyacts{display:flex;gap:8px;flex-wrap:wrap;}

/* ---------- v6.5.0：补齐缺失样式（分类配置 / 回收站主列 / 徽标 / 剧情线索 / 旧模板）---------- */
#${PANEL_ID} .sjda-catcfgrow{border:1px solid var(--sjda-border);border-radius:10px;padding:9px 10px;margin-top:8px;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-catcfghead{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13px;color:var(--sjda-text);cursor:pointer;line-height:1.6;}
#${PANEL_ID} .sjda-catcfghead input{flex:0 0 auto;width:15px;height:15px;margin:0;accent-color:var(--sjda-accent);}
#${PANEL_ID} .sjda-trashmain{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto;}
#${PANEL_ID} .sjda-forcebadge{color:var(--sjda-warn);background:var(--sjda-warn-bg);border-color:var(--sjda-warn-bd);font-weight:600;}
#${PANEL_ID} .sjda-tplold{opacity:.78;background:var(--sjda-subtle);}
/* ---------- v6.7.0 下一步剧情 · 有序节拍 ---------- */
#${PANEL_ID} .sjda-nblist{display:flex;flex-direction:column;gap:8px;margin-top:8px;}
#${PANEL_ID} .sjda-nextbeat{border:1px solid var(--sjda-border);border-radius:10px;padding:8px 9px;background:var(--sjda-bg);}
#${PANEL_ID} .sjda-nbhead{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;}
#${PANEL_ID} .sjda-nbnum{flex:0 0 auto;min-width:22px;height:22px;line-height:22px;text-align:center;border-radius:999px;font-size:11.5px;font-weight:700;color:var(--sjda-accent);background:var(--sjda-accent-bg);border:1px solid var(--sjda-accent-bd);}
#${PANEL_ID} .sjda-nbtype{flex:0 0 auto;width:auto;min-width:96px;margin-bottom:0;padding:5px 8px;font-size:13px;}
#${PANEL_ID} .sjda-nbhead .sjda-mini{padding:4px 8px;}
#${PANEL_ID} .sjda-nbhead .sjda-mini[disabled]{opacity:.38;}
#${PANEL_ID} .sjda-textarea.sjda-nbtext{min-height:56px;margin-bottom:0;font-size:14px;line-height:1.6;}
#${PANEL_ID} .sjda-nbempty{border:1px dashed var(--sjda-border-strong);border-radius:10px;padding:10px;font-size:12.5px;color:var(--sjda-muted);text-align:center;margin-top:8px;}
/* ---------- v6.8.0 副 API 摘要条与下一步剧情增强 ---------- */
#${PANEL_ID} .sjda-mgrbar{border:1px solid var(--sjda-border);border-radius:10px;padding:8px 10px;margin-bottom:10px;background:var(--sjda-subtle);}
#${PANEL_ID} .sjda-mgrbar-h{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:12.5px;color:var(--sjda-text-2);}
#${PANEL_ID} .sjda-mgrbar-t{font-weight:600;color:var(--sjda-text);overflow-wrap:anywhere;}
#${PANEL_ID} .sjda-mgrdetail{margin-top:6px;padding-top:6px;border-top:1px dashed var(--sjda-border);font-size:12px;line-height:1.55;color:var(--sjda-text-2);overflow-wrap:anywhere;}
#${PANEL_ID} .sjda-nbactor{flex:0 0 auto;width:auto;min-width:108px;max-width:168px;margin-bottom:0;padding:5px 8px;font-size:12.5px;}
#${PANEL_ID} .sjda-nbstatus{margin-left:auto;font-size:11.5px;font-weight:600;padding:1px 7px;border-radius:999px;background:var(--sjda-accent-bg);color:var(--sjda-accent);border:1px solid var(--sjda-accent-bd);}
#${PANEL_ID} .sjda-nbstatus.is-dirty{background:var(--sjda-warn-bg);color:var(--sjda-warn);border-color:var(--sjda-warn-bd);}
#${PANEL_ID} .sjda-nbprev{margin:8px 0 0;padding:8px 10px;border:1px solid var(--sjda-border);border-radius:8px;background:var(--sjda-subtle);font-size:12px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--sjda-text-2);max-height:220px;overflow-y:auto;}
/* ---------- v6.9.0 副 API 设定共创助手 ---------- */
#${PANEL_ID} .sjda-assistbox{width:min(680px,96vw);max-height:88vh;display:flex;flex-direction:column;}
#${PANEL_ID} .sjda-assistbox .sjda-sheetbody{display:flex;flex-direction:column;overflow:hidden;flex:1 1 auto;min-height:0;padding:10px 12px;}
#${PANEL_ID} .sjda-assistwrap{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;gap:6px;}
#${PANEL_ID} .sjda-assisttop{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-assistperms{display:flex;align-items:center;gap:5px;flex-wrap:wrap;}
#${PANEL_ID} .sjda-assistpill{border:1px solid var(--sjda-border-strong);background:var(--sjda-subtle);color:var(--sjda-text-2);border-radius:999px;padding:3px 10px;font-size:12px;cursor:pointer;line-height:1.4;}
#${PANEL_ID} .sjda-assistpill.is-on{background:var(--sjda-accent-bg);border-color:var(--sjda-accent-bd);color:var(--sjda-accent);font-weight:600;}
#${PANEL_ID} .sjda-assistmeta{font-size:11.5px;color:var(--sjda-muted);line-height:1.45;}
#${PANEL_ID} .sjda-assistmsgs{flex:1 1 auto;min-height:140px;max-height:48vh;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:6px 2px;border-top:1px solid var(--sjda-border);border-bottom:1px solid var(--sjda-border);}
#${PANEL_ID} .sjda-assistempty{font-size:12.5px;color:var(--sjda-muted);text-align:center;padding:16px 10px;line-height:1.6;}
#${PANEL_ID} .sjda-assistmsg{display:flex;flex-direction:column;gap:6px;}
#${PANEL_ID} .sjda-assistmsg.is-user{align-items:flex-end;}
#${PANEL_ID} .sjda-assistmsg.is-assistant{align-items:flex-start;}
#${PANEL_ID} .sjda-assistbubble{max-width:92%;padding:7px 10px;border-radius:10px;font-size:12.5px;line-height:1.55;overflow-wrap:anywhere;border:1px solid var(--sjda-border);background:var(--sjda-subtle);color:var(--sjda-text);}
#${PANEL_ID} .sjda-assistmsg.is-user .sjda-assistbubble{background:var(--sjda-accent-bg);border-color:var(--sjda-accent-bd);color:var(--sjda-text);}
#${PANEL_ID} .sjda-assistbubble.is-busy{color:var(--sjda-muted);font-style:italic;}
#${PANEL_ID} .sjda-assistcard{width:100%;box-sizing:border-box;border:1px solid var(--sjda-border-strong);border-radius:10px;padding:8px 10px;background:var(--sjda-surface);font-size:12px;line-height:1.5;}
#${PANEL_ID} .sjda-assistcard.is-applied{border-color:var(--sjda-accent-bd);background:var(--sjda-accent-bg);}
#${PANEL_ID} .sjda-assistcard-h{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;font-size:12.5px;}
#${PANEL_ID} .sjda-assiststale{font-size:11.5px;color:var(--sjda-warn);background:var(--sjda-warn-bg);border:1px solid var(--sjda-warn-bd);border-radius:6px;padding:4px 7px;margin:4px 0;}
#${PANEL_ID} .sjda-assistsec{margin-top:5px;}
#${PANEL_ID} .sjda-assistsect{font-weight:600;color:var(--sjda-text-2);margin-bottom:2px;font-size:11.5px;}
#${PANEL_ID} .sjda-assistrow{display:flex;align-items:flex-start;gap:6px;padding:2px 0;cursor:pointer;overflow-wrap:anywhere;}
#${PANEL_ID} .sjda-assistrow.is-skip{opacity:0.68;}
#${PANEL_ID} .sjda-assistrow input{margin-top:2px;flex:0 0 auto;}
#${PANEL_ID} .sjda-assistwhy{font-style:normal;color:var(--sjda-muted);font-size:11.5px;}
#${PANEL_ID} .sjda-assistdet{margin-top:5px;font-size:11.5px;color:var(--sjda-text-2);}
#${PANEL_ID} .sjda-assistdet.is-warn summary{color:var(--sjda-warn);}
#${PANEL_ID} .sjda-assistdiff{padding:3px 6px;margin-top:3px;border-left:2px solid var(--sjda-border-strong);overflow-wrap:anywhere;}
#${PANEL_ID} .sjda-assistcard-f{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:7px;}
#${PANEL_ID} .sjda-assistfoot{display:flex;flex-direction:column;gap:5px;padding-top:2px;}
#${PANEL_ID} .sjda-assistquicks{display:flex;align-items:center;gap:5px;flex-wrap:wrap;justify-content:flex-start;}
#${PANEL_ID} .sjda-assistcomposer{display:flex;align-items:flex-end;gap:6px;}
#${PANEL_ID} .sjda-assistin{flex:1 1 auto;min-height:46px;max-height:110px;resize:vertical;margin:0;font-size:12.5px;}
@media (max-width:600px){#${PANEL_ID} .sjda-assistbox{width:98vw;max-height:92vh;}#${PANEL_ID} .sjda-assistmsgs{max-height:44vh;}#${PANEL_ID} .sjda-assistcomposer{flex-direction:column;align-items:stretch;}}

/* ---- v7.0.0 长篇剧情蓝图与编剧共创样式 ---- */
#${PANEL_ID} .sjda-bpbox {
  margin: 8px 0 10px;
  border: 1px solid var(--sjda-line);
  border-radius: 10px;
  background: var(--sjda-card);
  overflow: hidden;
}
#${PANEL_ID} .sjda-bptop {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
}
#${PANEL_ID} .sjda-bptop-l,
#${PANEL_ID} .sjda-bptop-r {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
#${PANEL_ID} .sjda-bptitle {
  font-weight: 700;
  font-size: 13px;
  color: var(--sjda-fg);
}
#${PANEL_ID} .sjda-bpbadge {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--sjda-accent-bg, rgba(99, 102, 241, 0.14));
  color: var(--sjda-fg);
}
#${PANEL_ID} .sjda-bpbadge.is-dim {
  opacity: 0.65;
}
#${PANEL_ID} .sjda-bpbadge.is-pin {
  border: 1px solid var(--sjda-accent, #6366f1);
}
#${PANEL_ID} .sjda-bpstat {
  font-size: 11px;
  color: var(--sjda-muted);
}
#${PANEL_ID} .sjda-bpchk {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--sjda-muted);
  cursor: pointer;
}
#${PANEL_ID} .sjda-bptabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 0 10px 8px;
  border-bottom: 1px solid var(--sjda-line);
}
#${PANEL_ID} .sjda-bptab {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--sjda-line);
  background: transparent;
  color: var(--sjda-muted);
  font-size: 12px;
  cursor: pointer;
}
#${PANEL_ID} .sjda-bptab.is-on {
  background: var(--sjda-accent, #6366f1);
  border-color: var(--sjda-accent, #6366f1);
  color: #fff;
}
#${PANEL_ID} .sjda-bpbody {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${PANEL_ID} .sjda-bpactbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
#${PANEL_ID} .sjda-bpactsel {
  min-width: 140px;
  max-width: 260px;
}
#${PANEL_ID} .sjda-bpgoal,
#${PANEL_ID} .sjda-bpempty {
  font-size: 12px;
  color: var(--sjda-muted);
  padding: 6px 8px;
  border-radius: 8px;
  background: rgba(127, 127, 127, 0.08);
}
#${PANEL_ID} .sjda-bpcard {
  border: 1px solid var(--sjda-line);
  border-radius: 8px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
#${PANEL_ID} .sjda-bpcard.is-done,
#${PANEL_ID} .sjda-bpcard.is-resolved,
#${PANEL_ID} .sjda-bpcard.is-skipped,
#${PANEL_ID} .sjda-bpcard.is-dropped {
  opacity: 0.72;
}
#${PANEL_ID} .sjda-bpcard-h {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
#${PANEL_ID} .sjda-bpst {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(127, 127, 127, 0.14);
}
#${PANEL_ID} .sjda-bpctitle {
  font-size: 13px;
}
#${PANEL_ID} .sjda-bptags {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}
#${PANEL_ID} .sjda-bptag {
  font-size: 11px;
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid var(--sjda-line);
  color: var(--sjda-muted);
}
#${PANEL_ID} .sjda-bpcbody,
#${PANEL_ID} .sjda-bpcprog {
  font-size: 12px;
  color: var(--sjda-fg);
}
#${PANEL_ID} .sjda-bpcprog {
  color: var(--sjda-muted);
}
#${PANEL_ID} .sjda-bpcsec {
  font-size: 12px;
  padding: 4px 7px;
  border-radius: 6px;
  border: 1px dashed var(--sjda-warn, #d97706);
  background: rgba(217, 119, 6, 0.08);
}
#${PANEL_ID} .sjda-bpsec-mask {
  font-size: 12px;
  color: var(--sjda-muted);
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px dashed var(--sjda-line);
}
#${PANEL_ID} .sjda-bpcops,
#${PANEL_ID} .sjda-bpactrow {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 2px;
}
#${PANEL_ID} .sjda-bpfield {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
#${PANEL_ID} .sjda-bpfield label {
  font-size: 12px;
  color: var(--sjda-muted);
}
#${PANEL_ID} .sjda-bprowhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
#${PANEL_ID} .sjda-assistmodes {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
`;

  /* v2.1.0（U4）：Esc 关闭面板。**只在面板打开期间挂监听，closePanel 里摘除** —— 不留幽灵监听。
   * 焦点在输入控件里时不抢：那些元素自己的 Esc 行为（如清空输入）优先。 */
  function escCloseHandler(e) {
    const k = String(e.key || (e.keyCode === 27 ? 'Escape' : ''));
    if (k !== 'Escape') return;
    const doc = hostDoc();
    if (!doc || !doc.getElementById(PANEL_ID)) return;
    const a = doc.activeElement;
    if (a && typeof a.closest === 'function'
      && a.closest('input,textarea,select,[contenteditable="true"]')) return;
    try { e.stopPropagation(); } catch (e2) {}
    closePanel();
  }

  let panelCleanupFns = [];
  function closePanel() {
    while (panelCleanupFns.length) {
      const fn = panelCleanupFns.pop();
      try { fn(); } catch (e) {}
    }
    const win = hostWin();
    try { if (win) win.removeEventListener('keydown', escCloseHandler, true); } catch (e) {}
    const doc = hostDoc();
    const el = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (el && el.remove) el.remove();
    removePickInput();  // 别把临时 file input 留在宿主页面上
    searchQuery = '';   // 搜索词同理：临时意图，关面板就丢（重开不该还停在上次的搜索结果里）
    flushPersist();   // 关面板 = 一次自然的"我改完了"节点 → 把待写的一次性结清
  }

  /* ---------- 8. 面板动作 ---------- */
  function rerender(opts) {
    const doc = hostDoc();
    const root = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (!root) return;
    /* 滚动位置（v1.9.1）：holder.innerHTML = ... 会把 .sjda-body-wrap 换成**新节点**，
     * 新节点的 scrollTop 是 0 —— 真机表现就是「点条目旁的 ⋯ / 点分类展开 / 点收起，
     * 整页直接弹回顶部」。所以重建前记下、重建后写回。
     *
     * 默认**保持**：绝大多数 rerender 都是就近更新（展开、收起、开关、排序、采纳…），
     * 用户视线不该被挪走。只有"换了一屏"的动作才该回到顶部，那些显式传 { top: true }
     *（切 tab、进编辑页、返回总览、清搜索）。 */
    const toTop = !!(opts && opts.top);
    const oldWrap = root.querySelector('.sjda-body-wrap');
    const keep = (!toTop && oldWrap && typeof oldWrap.scrollTop === 'number') ? oldWrap.scrollTop : 0;
    const holder = root.querySelector('.sjda-holder');
    if (holder) holder.innerHTML = buildPanelHtml();
    // 视图可能变了（总览 ↔ 详情）→ 同步视图类（决定哪些外壳收起）
    syncViewClass();
    // 整块重建后 root 的类还在 → 必须按当前 searchQuery 重新同步（否则清除搜索后选择栏仍被藏）
    if (root.classList) root.classList.toggle('sjda-searching', !!searchQuery);
    if (keep > 0) {
      const newWrap = root.querySelector('.sjda-body-wrap');
      if (newWrap) {
        newWrap.scrollTop = keep;
        /* 再补一帧（加固，不是必需）：
         * 桌面 Edge 实测「换节点后同步写回」当场生效（scrollTop 写多少读多少），
         * 所以正常路径一次赋值就够。但真机 WebView 的布局时机未必一致 ——
         * 若当帧还没量到最终内容高度，赋值会被当成"超出上限"夹成 0。
         * 第二帧时布局已定，能落到正确位置；多这一行的成本几乎为零。
         * 目标位置超出新内容高度时浏览器自己 clamp（列表变短就是这样），不用管。 */
        const w = hostWin();
        if (w && typeof w.requestAnimationFrame === 'function') {
          w.requestAnimationFrame(() => {
            try { if (newWrap.isConnected !== false) newWrap.scrollTop = keep; } catch (e) {}
          });
        }
      }
    }
  }

  /* 只刷 body（搜索输入专用，v1.6.3）。
   * 搜索框、头部、选择栏的 DOM 节点**保持不动** —— 所以打字不会失焦、光标不跳、
   * 手机键盘不会被"整块重绘"顶回去。这是本项目在移动端踩过多次的同一类坑
   * （勾选时只刷 selBar、不整块 rerender，理由相同）。 */
  function rerenderBody() {
    const doc = hostDoc();
    const root = (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
    if (!root) return;
    const wrap = root.querySelector('[data-sjda-body]');
    if (!wrap) { rerender(); return; }     // 结构兜底：万一没有 body 容器就整块刷
    wrap.innerHTML = bodyInnerHtml();
    syncViewClass();
  }

  // 手动补齐缺失的固定分类（与 seedIfEmpty 同一套逻辑，但给用户显式触发 + 反馈）
  function restoreCats() {
    const base = readBase();
    const missing = missingDefaultCats(base);
    if (!missing.length) { toast('info', '固定 8 类一个不缺，无需补齐。'); return; }
    for (const name of missing) base.cats.push({ id: newId('cat|' + name), name, items: [] });
    writeBase(base); inject(); rerender();
    toast('success', '已补齐 ' + missing.length + ' 个固定分类：' + missing.join('、'));
  }
  function toggleItem(id) {
    const base = readBase();
    let hit = null;
    for (const c of (base.cats || [])) {
      const it = (c.items || []).find((x) => x.id === id);
      if (it) { hit = it; break; }
    }
    if (!hit) return;
    if (isItemOn(hit)) hit.on = false; else delete hit.on;   // 启用时删掉字段（保持数据干净）
    writeBase(base); inject(); rerender();
    toast('success', isItemOn(hit) ? '已启用：这一条会注入给 AI。' : '已停用：这一条不再注入（内容还在，随时开回来）。');
  }

  /* 保存/编辑条目字段时检测 `<%`（Prompt Template 开启时可能被当模板执行）：只提示，不静默改原文。 */
  function hasEjsRisk(it) {
    if (!it) return false;
    if (String(it.title || '').includes('<%')) return true;
    const f = it.fields || {};
    for (const k of Object.keys(f)) if (String(f[k] == null ? '' : f[k]).includes('<%')) return true;
    return false;
  }

  /* 读 v2 表单：{ title, sub, fields, parent, trigger, sticky, follow, lock } */
  function readFormV2(root, c, def, editing) {
    const val = (sel) => { const el = root.querySelector(sel); return el ? String(el.value || '') : ''; };
    const title = String(val('[data-sjda-f-title]') || '').trim();
    let sub = '';
    if (def.subs) {
      const sel = root.querySelector('[data-sjda-f-sub]');
      sub = sel ? String(sel.value || '') : (editing && editing.sub ? String(editing.sub) : (def.defaultSub || def.subs[0]));
    }
    const fields = {};
    for (const f of fieldsOf(c.name, sub)) {
      if (f.t === 'rel') continue;
      const el = root.querySelector('[data-sjda-f="' + f.k + '"]');
      if (!el) continue;
      const v = String(el.value == null ? '' : el.value);
      if (v.trim() !== '') fields[f.k] = v;
    }
    let parent = '';
    if (def.tree) {
      const ps = root.querySelector('[data-sjda-f-parent]');
      parent = ps ? String(ps.value || '') : (editing ? String(editing.parent || '') : '');
    }
    return {
      title: title, sub: sub, fields: fields, parent: parent,
      trigger: val('[data-sjda-f-trigger]'), sticky: val('[data-sjda-f-sticky]'),
      follow: !!(root.querySelector('[data-sjda-f-follow]') || {}).checked,
      lock: !!(root.querySelector('[data-sjda-f-lock]') || {}).checked,
      orgLock: !!(root.querySelector('[data-sjda-f-orglock]') || {}).checked,
    };
  }

  /* 保存条目（v2）：表单必填拦截 + 结构校验 + `<%` 提示；新建地理子条目默认触发词 = 标题。 */
  function saveItemV2(opts) {
    const root = panelRoot();
    if (!root) return false;
    const base = readBase();
    const c = findCat(base, UI.catId);
    if (!c) { toast('warning', '找不到所属分类。'); return false; }
    const def = catDef(c.name);
    if (!def) { toast('warning', '分类固定为 8 类：这个分类不认识了。'); return false; }
    const editing = UI.itemId ? (c.items || []).find((x) => x.id === UI.itemId) : null;
    const vals = readFormV2(root, c, def, editing);
    if (!vals.title) { toast('warning', '标题不能为空 —— 每个条目都要有名字（注入必带标题）。'); return false; }
    let sub = '';
    if (def.subs) {
      if (def.subs.indexOf(vals.sub) < 0) { toast('warning', '二级只能是：' + def.subs.join(' / ')); return false; }
      sub = vals.sub;
    }
    const miss = weCheckRequired(c.name, sub, vals.fields);
    if (miss.length) {
      for (const k of miss) {
        const el = root.querySelector('.sjda-field[data-sjda-field="' + k + '"]');
        if (el && el.classList) el.classList.add('sjda-field-miss');
      }
      toast('warning', '缺必填字段：' + miss.join('、') + '（拿不准写「不详」）');
      return false;
    }
    let parent = '';
    if (def.tree) {
      parent = String(vals.parent || '');
      if (parent) {
        const hit = (c.items || []).find((x) => x && !x.rel && x.id === parent);
        if (!hit) { toast('warning', '上级不存在（可能刚被删了）。'); return false; }
        if (editing && (parent === editing.id || geoDescendants(c, editing.id).some((x) => x.id === parent))) {
          toast('warning', '不能把条目挂到自己或自己的下级下面。'); return false;
        }
      }
      const dup = (c.items || []).find((x) => x && !x.rel && x.id !== (editing && editing.id)
        && String(x.title || '').trim() === vals.title && String(x.parent || '') === parent);
      if (dup) { toast('warning', '同一上级下已有同名「' + vals.title + '」（重名请改标题，或用桌面编辑器/导入维护）'); return false; }
    } else {
      const dup = (c.items || []).find((x) => x && !x.rel && x.id !== (editing && editing.id)
        && String(x.title || '').trim() === vals.title && String(x.sub || '') === sub);
      if (dup) { toast('warning', '「' + c.name + (def.subs ? '·' + sub : '') + '」里已有同名「' + vals.title + '」'); return false; }
    }
    const trig = normTriggerList(vals.trigger);
    let stickyNum = null;
    { const n = Math.floor(Number(vals.sticky)); if (vals.sticky !== '' && Number.isFinite(n) && n >= 0) stickyNum = Math.min(n, 9); }
    let target = editing;
    const oldParent = editing ? String(editing.parent || '') : '';
    const oldTitle = editing ? String(editing.title || '') : '';
    if (editing) {
      editing.title = vals.title;
      if (def.subs) editing.sub = sub;
      editing.fields = vals.fields;
      if (def.tree) { if (parent) editing.parent = parent; else delete editing.parent; }
      if (trig.length) editing.trigger = trig; else delete editing.trigger;
      if (oldTitle && oldTitle !== vals.title) followTriggerRename(editing, oldTitle, vals.title);
      if (stickyNum != null) editing.sticky = stickyNum; else delete editing.sticky;
      if (vals.follow) editing.follow = true; else delete editing.follow;
      if (vals.lock) editing.lock = true; else delete editing.lock;
      if (vals.orgLock) editing.orgLock = true; else delete editing.orgLock;
    } else {
      if ((c.items || []).filter((x) => x && !x.rel).length >= MAX_ITEMS) { toast('warning', '该分类已达上限 ' + MAX_ITEMS + ' 条。'); return false; }
      const ni = { id: newId(), title: vals.title, fields: vals.fields };
      if (def.subs) ni.sub = sub;
      if (def.tree && parent) ni.parent = parent;
      if (trig.length) ni.trigger = trig;
      else if (def.tree && parent) ni.trigger = [vals.title];     // G2：新建地理子条目默认触发词 = 标题
      if (stickyNum != null) ni.sticky = stickyNum;
      if (vals.follow) ni.follow = true;
      if (vals.lock) ni.lock = true;
      if (vals.orgLock) ni.orgLock = true;
      c.items = c.items || [];
      c.items.push(ni);
      target = ni;
    }
    /* v4.0.14：地理条目改了上级（或新建子条目）→ 地理树变了，把同一个势力挂在「祖先 + 后代」上的
     * 位置关系合并成最具体的一处（进回收站，可恢复）。 */
    if (c.name === '地理环境' && (!editing || oldParent !== parent)) {
      try { placeNormalize(base, {}); } catch (e) {}
    }
    if (hasEjsRisk(target)) {
      toast('warning', '这一条含「<%」：装 Prompt Template 插件时可能被当成模板执行。原文没有改，请自行确认。');
    }
    const keep = !!(opts && opts.keepEdit);
    const savedId = target && target.id ? String(target.id) : '';
    UI.itemId = keep ? (savedId || null) : null;
    UI.prefill = null; UI.parentDraft = ''; UI.subDraft = ''; UI.formDraft = null;
    writeBase(base); inject(); rerender({ top: !keep });
    toast('success', editing ? '已保存修改。' : '已添加设定。');
    return savedId || true;
  }

  /* 删除条目（v2）：地理子树级联进回收站（同组可整体恢复），连带清理关系。 */
  function deleteItemCascade(base, catName, item, opts) {
    opts = opts || {};
    const c = (base.cats || []).find((x) => x.name === catName);
    if (!c) return { ok: false, removed: [], rels: 0, group: '' };
    const kill = [item];
    if (catName === '地理环境') for (const d of geoDescendants(c, item.id)) kill.push(d);
    const dry = !!opts.dry;
    const gid = 'g' + Date.now().toString(36) + '_p';
    const dead = new Set(kill.map((x) => String(x.id)));
    /* v6.5.0：单条且无连带关系的删除不加 group；级联删除（子树 / 连带关系）聚合为同组 */
    let willDropRel = 0;
    try {
      const rc = relCatOf(base);
      if (rc) for (const e of (rc.items || [])) if (e && e.rel && (dead.has(String(e.rel.a || '')) || dead.has(String(e.rel.b || '')))) willDropRel++;
    } catch (e) { willDropRel = 0; }
    const useGroup = (kill.length > 1 || willDropRel > 0);
    for (const k of kill) {
      const idx = (c.items || []).findIndex((x) => x && x.id === k.id);
      if (idx < 0) continue;
      if (!dry) {
        const rec = { at: Date.now(), kind: 'item', catId: c.id, catName: c.name, idx: idx, item: JSON.parse(JSON.stringify(k)) };
        if (useGroup) { rec.group = gid; rec.gsize = kill.length + willDropRel; }
        pushTrash(rec);
      }
      c.items.splice(idx, 1);
    }
    const nRel = dropRelsFor(base, dead, { dry: dry, group: useGroup ? gid : '' });
    return { ok: true, removed: kill.map((x) => x.id), rels: nRel, group: (dry || !useGroup) ? '' : gid };
  }

  /* ============================================================
   * v5.1.0 自动整理（副 API）：只动「关系边」与「触发词」，不改任何内容
   * ------------------------------------------------------------
   * 用户 2026-12-27 拍板：
   *   · 整理模型：默认跟随主 API（generateRaw，零配置）；也可在设置里指定 ST「连接配置」里的
   *     profile（ConnectionManagerRequestService.sendRequest），用便宜/快的小模型专门整理。
   *   · 范围：所有固定关系（R1–R8）可增删改；所有条目（玩家除外——玩家本身常驻、没有触发词字段）
   *     的触发词可增删改。玩家条目作为关系端点**允许**整理（用户明确「关系可以整理」）。
   *   · 每个条目一个「禁止整理」开关（orgLock，和 lock 一样是条目字段，互相独立）：勾了之后，
   *     自动整理不能改它的触发词，也不能加/改/删以它为端点的任何关系。
   *   · 自动应用 + 可撤销；每条改动都带理由（why）。
   *   · 每 N 轮（默认 10，可调 5/10/15/20）在 AI 回复落定后异步跑一次；默认开关关闭，不擅自动 API。
   *   · 不破坏删楼回退：整理批次记在 sjda_ops.org（不推进 basis、不清 patches），
   *     重放顺序 = 基线 → 楼层补丁 → 整理批次；手动改设定/导入等推进基线时批次封存进 orgLog（只读）。
   * ============================================================ */
  const ORG_CFG_KEY = 'sjda_orgcfg';
  const ORG_MAX_BATCH = 20;        // org 里最多保留多少批（可撤销；超出时最老的封存进基线）
  const ORG_MAX_LOG = 12;          // orgLog 只读记录上限
  const ORG_MAX_TRIG = 12;         // 单批触发词操作上限
  const ORG_MAX_REL = 12;          // 单批关系操作上限
  const ORG_WORD_MIN = 2;
  const ORG_WORD_MAX = 20;
  const ORG_EVERY_OPTS = [5, 10, 15, 20];
  const ORG_STOP = new Set(['的', '了', '和', '与', '及', '或', '在', '是', '有', '我', '你', '他', '她', '它', '我们', '你们', '他们', '她们', '它们', '这个', '那个', '这些', '那些', '一个', '一些', '什么', '怎么', '为什么', '没有', '不是', '可以', '已经', '但是', '因为', '所以', '然后', '如果', '就是', '还是', '只是', '自己', '这里', '那里', '现在', '可能', '时候', '东西', '事情', '地方', '起来', '出来', '一下', '一起']);
  let orgBusy = false;
  let orgSchedTimer = null;

  function orgCfg() {
    const def = { on: false, every: 10, profile: '', model: '', preset: '', picks: [], maxTokens: 8192, timeoutSec: 60 };
    try {
      const gs = globalStore();
      if (!gs) return def;
      const raw = gs.get(ORG_CFG_KEY);
      if (!raw) return def;
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const every = Math.floor(Number(o && o.every));
      const mtRaw = Math.floor(Number(o && o.maxTokens));
      const toRaw = Math.floor(Number(o && o.timeoutSec));
      return {
        on: !!(o && o.on === true),
        every: ORG_EVERY_OPTS.indexOf(every) >= 0 ? every : 10,
        profile: String((o && o.profile) || ''),
        /* v5.1.0：模型名覆盖（可空）。非空时：选了连接配置 → 覆盖该 profile 的模型（同配置换模型）；
         * 未选 profile → 主 API 同配置只换 model（不换 API 源/密钥/端点）。 */
        model: String((o && o.model) || '').trim().slice(0, 120),
        /* v5.1.0 增补：破限 / 预设片段。preset = 聊天补全预设名（空 = 不带片段）；
         * picks = 手动勾选的 prompt 条目 identifier（只取非标记、有内容的条目）。 */
        preset: String((o && o.preset) || '').trim().slice(0, 120),
        picks: Array.isArray(o && o.picks) ? o.picks.map((x) => String(x == null ? '' : x).trim().slice(0, 80)).filter(Boolean).slice(0, 120) : [],
        maxTokens: (Number.isFinite(mtRaw) && mtRaw >= 512) ? Math.min(32768, mtRaw) : 8192,
        timeoutSec: (Number.isFinite(toRaw) && toRaw >= 15) ? Math.min(300, toRaw) : 60,
      };
    } catch (e) { return def; }
  }
  function orgCfgSave(patch) {
    const cur = orgCfg();
    const mtPatch = (patch && Object.prototype.hasOwnProperty.call(patch, 'maxTokens')) ? Math.floor(Number(patch.maxTokens)) : cur.maxTokens;
    const toPatch = (patch && Object.prototype.hasOwnProperty.call(patch, 'timeoutSec')) ? Math.floor(Number(patch.timeoutSec)) : cur.timeoutSec;
    const next = {
      on: (patch && Object.prototype.hasOwnProperty.call(patch, 'on')) ? !!patch.on : cur.on,
      every: (patch && Object.prototype.hasOwnProperty.call(patch, 'every')) ? (ORG_EVERY_OPTS.indexOf(Math.floor(Number(patch.every))) >= 0 ? Math.floor(Number(patch.every)) : cur.every) : cur.every,
      profile: (patch && Object.prototype.hasOwnProperty.call(patch, 'profile')) ? String(patch.profile || '') : cur.profile,
      model: (patch && Object.prototype.hasOwnProperty.call(patch, 'model')) ? String(patch.model || '').trim().slice(0, 120) : cur.model,
      preset: (patch && Object.prototype.hasOwnProperty.call(patch, 'preset')) ? String(patch.preset || '').trim().slice(0, 120) : cur.preset,
      picks: (patch && Object.prototype.hasOwnProperty.call(patch, 'picks'))
        ? (Array.isArray(patch.picks) ? patch.picks.map((x) => String(x == null ? '' : x).trim().slice(0, 80)).filter(Boolean).slice(0, 120) : [])
        : cur.picks,
      maxTokens: (Number.isFinite(mtPatch) && mtPatch >= 512) ? Math.min(32768, mtPatch) : cur.maxTokens,
      timeoutSec: (Number.isFinite(toPatch) && toPatch >= 15) ? Math.min(300, toPatch) : cur.timeoutSec,
    };
    try { const gs = globalStore(); if (gs) gs.set(ORG_CFG_KEY, JSON.stringify(next)); } catch (e) {}
    return next;
  }
  /* ST「连接配置（Connection Manager）」里已保存的 profile 列表（没有就空数组）。 */
  function orgProfiles() {
    try {
      const c = ctx();
      const es = c && c.extensionSettings;
      const cm = es && es.connectionManager;
      const arr = (cm && Array.isArray(cm.profiles)) ? cm.profiles : [];
      return arr.filter((p) => p && p.id).map((p) => ({
        id: String(p.id), name: String(p.name || p.id), model: String(p.model || ''),
      }));
    } catch (e) { return []; }
  }
  /* ---------- v5.1.0 增补：破限 / 预设片段（从 ST 聊天补全预设里手动挑要带的条目） ----------
   * 背景：整理请求默认只发【整理规则】+【条目目录】两条消息（不套主预设）。某些模型/供应方会因安全策略
   * 拒答整理任务，需要带破限；但整份主预设又会把文风、格式、角色卡式指令全带进来。
   * 做法：读 ST「聊天补全」预设（ctx().getPresetManager('openai')），把它里面**非标记、有内容**的片段
   * 逐条列出来（默认勾选预设里启用的那些），用户手动取消文风/格式，只留破限 —— 勾选结果存进 orgCfg.picks，
   * 发整理请求时把这些片段按预设顺序插在【整理规则】与【条目目录】之间（role 照条目：system/user/assistant）。
   * 不走 ST 的 presetName 机制：不触发 CHAT_COMPLETION_PROMPT_READY 等事件，也不会带聊天历史/世界书。 */
  function orgPresetManager() {
    try {
      const c = ctx();
      const pm = (typeof c.getPresetManager === 'function') ? c.getPresetManager('openai') : null;
      return pm || null;
    } catch (e) { return null; }
  }
  function orgChatPresetNames() {
    const pm = orgPresetManager();
    if (!pm) return [];
    try {
      const list = typeof pm.getPresetList === 'function' ? pm.getPresetList() : null;
      const names = list && list.preset_names;
      if (Array.isArray(names)) return names.map(String);
      if (names && typeof names === 'object') return Object.keys(names).sort((a, b) => Number(names[a]) - Number(names[b]));
    } catch (e) {}
    try { return (typeof pm.getAllPresets === 'function' ? (pm.getAllPresets() || []) : []).map(String); } catch (e) { return []; }
  }
  function orgChatPresetCurrent() {
    const pm = orgPresetManager();
    try { return pm && typeof pm.getSelectedPresetName === 'function' ? String(pm.getSelectedPresetName() || '') : ''; } catch (e) { return ''; }
  }
  function orgChatPresetGet(name) {
    const pm = orgPresetManager();
    if (!pm || !name) return null;
    try {
      if (typeof pm.getCompletionPresetByName === 'function') {
        const p = pm.getCompletionPresetByName(name);
        if (p && typeof p === 'object') return p;
      }
    } catch (e) {}
    try {
      const list = typeof pm.getPresetList === 'function' ? pm.getPresetList() : null;
      const names = list && list.preset_names;
      let idx = -1;
      if (Array.isArray(names)) idx = names.indexOf(name);
      else if (names && typeof names === 'object') idx = Number(names[name]);
      if (Number.isInteger(idx) && idx >= 0 && list.presets && list.presets[idx]) return list.presets[idx];
    } catch (e) {}
    return null;
  }
  function orgChatPresetEntries(preset) {
    const prompts = Array.isArray(preset && preset.prompts) ? preset.prompts : [];
    const lists = Array.isArray(preset && preset.prompt_order) ? preset.prompt_order : [];
    let order = null;
    for (const l of lists) if (l && String(l.character_id) === '100001' && Array.isArray(l.order)) { order = l.order; break; }
    if (!order) for (const l of lists) if (l && Array.isArray(l.order)) { order = l.order; break; }
    const enabledMap = {};
    const seq = [];
    for (const o of (order || [])) {
      if (!o || !o.identifier) continue;
      const id = String(o.identifier);
      if (!(id in enabledMap)) seq.push(id);
      enabledMap[id] = o.enabled !== false;
    }
    const byId = {};
    for (const p of prompts) if (p && p.identifier != null) byId[String(p.identifier)] = p;
    const out = [];
    const seen = {};
    const push = (id) => {
      if (seen[id]) return;
      seen[id] = 1;
      const p = byId[id];
      if (!p || p.marker === true) return;
      const content = String(p.content == null ? '' : p.content);
      if (!content.trim()) return;
      const role = (p.role === 'user' || p.role === 'assistant') ? p.role : 'system';
      out.push({ identifier: id, name: String(p.name || id), role, content, enabled: enabledMap[id] !== false });
    };
    for (const id of seq) push(id);
    for (const p of prompts) if (p && p.identifier != null) push(String(p.identifier));
    return out;
  }
  /* 所选片段的最终消息列表（按预设顺序；内容过 substituteParams 做 {{user}}/<user> 等宏替换）。
   * 未配置 preset / 没勾选 / 找不到预设 → []（整理请求退回只有 system+user 两条）。 */
  function orgPresetFragments() {
    const cfg = orgCfg();
    if (!cfg.preset || !cfg.picks.length) return [];
    const ps = orgChatPresetGet(cfg.preset);
    if (!ps) return [];
    const pickSet = {};
    for (const id of cfg.picks) pickSet[id] = 1;
    const c = ctx();
    const out = [];
    for (const e of orgChatPresetEntries(ps)) {
      if (!pickSet[e.identifier]) continue;
      let txt = e.content;
      try { if (typeof c.substituteParams === 'function') txt = String(c.substituteParams(txt)); } catch (err) {}
      if (!String(txt).trim()) continue;
      out.push({ role: e.role, content: String(txt), name: e.name });
    }
    return out;
  }
  function orgPresetLabelSuffix() {
    const cfg = orgCfg();
    if (!cfg.preset) return '';
    const ps = orgChatPresetGet(cfg.preset);
    if (!ps) return ' · 预设「' + cfg.preset + '」找不到（未带片段）';
    const n = orgPresetFragments().length;
    return n ? (' · 预设片段 ' + n + ' 段（' + cfg.preset + '）') : '';
  }
  function orgLockOf(it) { return !!(it && it.orgLock === true); }
  /* 新基线已包含整理结果时调用：把还在参与重放的批次移入 orgLog（只读记录），不再二次套用。 */
  function orgSealOps(o) {
    if (!o) return;
    const pend = Array.isArray(o.org) ? o.org.slice() : [];
    if (!pend.length) return;
    o.orgLog = (Array.isArray(o.orgLog) ? o.orgLog : []).concat(pend).slice(-ORG_MAX_LOG);
    o.org = [];
  }
  function orgClip(s, n) {
    const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return t.length > n ? (t.slice(0, n) + '…') : t;
  }

  /* 只读目录：条目（编号 i1…）+ 现有关系边（编号 r1…）+ 编号↔真实 id 映射。
   * 编号是临时的——模型只输出编号，引擎自己映射回 id，避免抄错长 id。 */
  function orgCatalog(base) {
    const items = [];
    const itemByNo = {}, noByItem = {};
    const rels = [];
    const relByNo = {}, noByRel = {};
    const itemLines = [], relLines = [];
    for (const c of ((base && base.cats) || [])) {
      if (c.name === REL_CAT_NAME) continue;
      const def = catDef(c.name);
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        const no = 'i' + (items.length + 1);
        const sub = (def && def.subs) ? String(it.sub || def.defaultSub || '') : '';
        const pl = isPlayerItem(it);
        const tr = Array.isArray(it.trigger) ? it.trigger.slice() : [];
        const fl = [];
        for (const fd of fieldsOf(c.name, it.sub)) {
          if (fd.t === 'rel' || PLAN_FIELD_KEYS.indexOf(fd.k) >= 0) continue;   // v6.6.0：长期规划 / 规划进展 只在【人物长期规划】节列出，不在条目目录重复
          const v = (it.fields || {})[fd.k];
          if (v == null || String(v) === '') continue;
          fl.push(fd.k + ':' + orgClip(String(v), 48));
        }
        let path = '';
        if (def && def.tree) {
          const anc = geoAncestors(base, it).map((x) => String(x.title || '').trim()).filter(Boolean);
          if (anc.length) path = '（上级：' + anc.join('/') + '）';
        }
        const tags = [];
        if (pl) tags.push(isGodMode()
          ? '主角条目（上帝模式：用户不扮演它，按普通角色对待；可改 性别/年龄/性格/种族/外貌/衣装/爱好/习惯/性癖/补充/当前动作/内心想法；触发词不动；关系可整理；金钱/物品/负债用 $ 行）'
          : '玩家（常驻，可改 年龄/性格/种族/外貌/衣装/爱好/习惯/性癖/补充/当前动作；没有内心想法；触发词不动；关系可整理；金钱/物品/负债用 $ 行）');
        if (isCatOff(c.name)) tags.push('分类已停用（提示词关闭，AI 不要写这类）');
        if (orgLockOf(it)) tags.push('禁整（管理员不改/不删，也不动关系与触发词）');
        if (it.lock === true) tags.push('锁定');
        if (it.on === false) tags.push('停用');
        const ent = { no, id: String(it.id), cat: c.name, sub, title: String(it.title || ''), player: pl, orgLock: orgLockOf(it), on: it.on !== false, trigger: tr };
        items.push(ent);
        itemByNo[no] = ent;
        noByItem[String(it.id)] = no;
        itemLines.push('[' + no + '] ' + c.name + (sub ? '·' + sub : '') + '｜' + (ent.title || '（无标题）') + path
          + '｜触发：' + (tr.length ? tr.join('、') : '（常驻）')
          + '｜字段：' + (fl.length ? fl.join('；') : '—')
          + (tags.length ? '｜' + tags.join('｜') : ''));
      }
    }
    const rc = relCatOf(base);
    for (const e of ((rc && rc.items) || [])) {
      if (!e || !e.rel) continue;
      const k = String(e.rel.kind || '');
      const def = REL_DEFS[k];
      const aId = String(e.rel.a || ''), bId = String(e.rel.b || '');
      const la = findItemById(base, aId), lb = findItemById(base, bId);
      if (!def || !la || !lb) continue;
      const no = 'r' + (rels.length + 1);
      const ent = { no, id: String(e.id), kind: k, a: aId, b: bId, aTitle: String(la.item.title || ''), bTitle: String(lb.item.title || '') };
      rels.push(ent);
      relByNo[no] = ent;
      noByRel[String(e.id)] = no;
      let lab = '';
      if (e.rel.ab || e.rel.ba) lab = '｜' + (e.rel.ab ? ('ab(甲称)=' + e.rel.ab) : '') + (e.rel.ab && e.rel.ba ? '；' : '') + (e.rel.ba ? ('ba(乙称)=' + e.rel.ba) : '');
      relLines.push(no + '｜' + def.label + '（kind=' + k + '）｜a=' + ent.aTitle + '（' + (noByItem[aId] || '?') + '） b=' + ent.bTitle + '（' + (noByItem[bId] || '?') + '）' + lab);
    }
    return {
      items, itemByNo, noByItem, rels, relByNo, noByRel,
      text: '【条目目录】\n' + (itemLines.join('\n') || '（空）') + '\n\n【现有关系】\n' + (relLines.join('\n') || '（无）'),
    };
  }

  function orgSystemPrompt() {
    return [
      '你是「世界基底」设定库的索引整理员：只整理「关系边」与「触发词」，绝不改内容。',
      '你只会看到一份只读目录（条目编号 iN、现有关系编号 rN）。只输出一个 JSON 对象，不要输出解释或其它文字：',
      '{"triggers":[...],"relations":[...]}',
      'triggers 每条：{"item":"i2","op":"add|remove|set","words":["词"],"why":"理由"}',
      'relations 每条：{"op":"add","kind":"about","a":"i2","b":"i5","ab":"","ba":"","why":"理由"} 或 {"op":"remove","rid":"r4","why":"理由"} 或 {"op":"update","rid":"r7","ab":"新称谓","ba":"新称谓","why":"理由"}',
      '规则：',
      '1. 只做两件事：① 条目触发词（add 追加 / remove 删词 / set 整组替换）；② 关系边增删改（add 新增，remove 按 rid 删，update 按 rid 改称谓）。不能改标题/字段/分类/上级/启停/锁定——那些不输出，写了也无效。',
      '2. 用编号指代：条目 iN、关系 rN。条目标了「禁整」→ 它的触发词与以它为端点的关系都不能动；标了「玩家」→ 触发词不能动（玩家条目本身常驻），但它作为端点的关系可以整理。',
      '3. relations.kind 只能是（a=甲，b=乙，方向错了引擎会拒绝；update 只改称谓，要换端点或类型就 remove+add）：',
      '   role 角色关系（a、b 都为 角色·人物；ab=甲称、ba=乙称，都要写）',
      '   addr 常住地址（a=人物，b=地理环境；无称谓）',
      '   own 归属（a=器物，b=人物；无称谓）',
      '   affil 隶属（a=人物，b=势力组织；ab=人物在该势力的身份/职位，必填）',
      '   place 位置（a=势力组织，b=地理环境；ab=方位/称呼，可空）',
      '   orgrel 势力关系（a、b 都为 势力组织；ab、ba 都要写）',
      '   master 主人（a=角色·动物，b=人物；无称谓）',
      '   about 关联（a=历史，b=人物/势力组织/地理环境；无称谓）',
      '4. 触发词是正文里真会出现的叫法/别名：每个 2–20 字，不能是虚词/代词（的、他、这个…），不能与其他条目的标题完全相同。**只留彼此不重叠的最短叫法**：正文里出现短词就会触发，包含短词的长词永远多余——已有「麦格」就不要再加「麦格教授」（包含已有词的长词一律不加）；已有「麦格教授」而「麦格」更常用，可用 remove 删长词或 set 换成「麦格」。不同称呼（全名/姓氏/名字/昵称，如「麦格」「米勒娃」）互不包含，才各留一个。给「（常驻）」条目 add/set 非空触发词会把它变成「提到才注入」；把触发词 set 成 []（或删光）会把它变成常驻（每轮都注入）——除非确实该这样，否则别动。',
      '5. 每条操作都要有 why（≤60 字，写依据：目录里的哪些事实支撑这条改动）。',
      '6. 宁缺勿滥：单批最多 12 条触发词操作、12 条关系操作；拿不准的不要写。不存在的编号会被丢弃。',
    ].join('\n');
  }
  function orgUserPrompt(cat) {
    return cat.text + '\n\n请输出 JSON：{"triggers":[...],"relations":[...]}（只输出 JSON）。';
  }

  function orgStripThink(s) {
    let t = String(s == null ? '' : s);
    t = t.replace(/<(think(?:ing)?|thought)>[\s\S]*?<\/\1>/gi, '');
    t = t.replace(/<(think(?:ing)?|thought)>[\s\S]*$/gi, '');
    return t.trim();
  }
  function orgExtractBalancedJson(str) {
    const s = String(str || '');
    for (let start = s.indexOf('{'); start >= 0; start = s.indexOf('{', start + 1)) {
      let depth = 0, inStr = false, escNext = false;
      for (let i = start; i < s.length; i++) {
        const ch = s[i];
        if (inStr) {
          if (escNext) escNext = false;
          else if (ch === '\\') escNext = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') { inStr = true; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            try {
              const o = JSON.parse(s.slice(start, i + 1));
              if (o && typeof o === 'object' && !Array.isArray(o)) return o;
            } catch (e) { break; }
          }
        }
      }
    }
    return null;
  }
  /* 从模型文本里抠出第一个合法 JSON 对象（容忍 ```json 围栏 / 前后废话 / 思考块与未闭合思考块）。 */
  function orgParseJson(text) {
    let s = orgStripThink(text).trim();
    if (!s) return null;
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence && fence[1]) {
      const fObj = orgExtractBalancedJson(fence[1]);
      if (fObj) return fObj;
    }
    return orgExtractBalancedJson(s);
  }

  function orgCleanWord(w) {
    let t = String(w == null ? '' : w).trim();
    t = t.replace(/^["'“”‘’「」『』\s]+|["'“”‘’「」『』\s]+$/g, '');
    if (t.length < ORG_WORD_MIN || t.length > ORG_WORD_MAX) return '';
    if (ORG_STOP.has(t)) return '';
    return t;
  }
  /* v5.1.0 修：触发词包含关系判定 —— 正文里出现短词就会命中（indexOf 子串匹配），
   * 包含短词的长词永远轮不到它触发（「麦格教授」⊃「麦格」）。触发词只保留彼此不重叠的最短词。 */
  function orgWordContains(longer, shorter) {
    const a = String(longer || ''), b = String(shorter || '');
    return !!a && !!b && a.length > b.length && a.indexOf(b) >= 0;
  }
  function orgTitlesExcept(base, selfId) {
    const s = new Set();
    for (const c of ((base && base.cats) || [])) {
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        if (String(it.id) === String(selfId)) continue;
        const t = String(it.title || '').trim();
        if (t) s.add(t);
      }
    }
    return s;
  }
  /* 关系分类全部条目的快照（id → JSON 字符串），用于按操作前后 diff。 */
  function orgRelSnap(base) {
    const rc = relCatOf(base);
    const m = {};
    if (rc && Array.isArray(rc.items)) for (const e of rc.items) if (e && e.rel) m[String(e.id)] = JSON.stringify(e);
    return m;
  }
  function orgCollectRelDiff(beforeMap, base, why, out) {
    const rc = relCatOf(base);
    const ids = new Set(Object.keys(beforeMap));
    if (rc && Array.isArray(rc.items)) for (const e of rc.items) if (e && e.rel) ids.add(String(e.id));
    for (const id of ids) {
      const b = beforeMap[id] ? JSON.parse(beforeMap[id]) : null;
      const cur = (rc && Array.isArray(rc.items)) ? rc.items.find((x) => x && String(x.id) === id) : null;
      const a = cur ? JSON.parse(JSON.stringify(cur)) : null;
      if (weStable(b) === weStable(a)) continue;
      out.push({ id, before: b, after: a, why });
    }
  }

  /* 校验 + 在 workBase 副本上应用，产出可重放/可撤销的批次：
   *   batch = { id, at, triggers:[{itemId,title,from,to,why}], rels:[{id,before,after,why}], dropped:[…] } */
  function orgBuildBatch(base, raw, cat) {
    const batch = { id: 'og' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: Date.now(), triggers: [], rels: [], dropped: [], summary: '' };
    const dropped = (why) => { if (batch.dropped.length < 24) batch.dropped.push(String(why).slice(0, 120)); };
    const whyOf = (o) => String((o && o.why) || '').trim().slice(0, 80);
    const findEnt = (no) => cat.itemByNo[String(no == null ? '' : no).trim()] || null;

    /* ---- 触发词增删改 ---- */
    const rawT = Array.isArray(raw && raw.triggers) ? raw.triggers : [];
    if (rawT.length > ORG_MAX_TRIG) dropped('触发词操作 ' + rawT.length + ' 条超出上限 ' + ORG_MAX_TRIG + '，多余的已忽略');
    for (const op of rawT.slice(0, ORG_MAX_TRIG)) {
      if (!op || typeof op !== 'object') continue;
      const ent = findEnt(op.item);
      if (!ent) { dropped('触发词：找不到条目编号「' + String(op.item == null ? '' : op.item).slice(0, 12) + '」'); continue; }
      const why = whyOf(op);
      if (!why) { dropped('触发词：' + ent.title + ' 的操作没写理由，已忽略'); continue; }
      if (ent.player) { dropped('触发词：' + ent.title + ' 是玩家条目（本身常驻），不改触发词'); continue; }
      if (ent.orgLock) { dropped('触发词：' + ent.title + ' 标了「禁止整理」'); continue; }
      const loc = findItemById(base, ent.id);
      if (!loc || !loc.item || isPlayerItem(loc.item)) { dropped('触发词：条目已不存在（' + ent.title + '）'); continue; }
      if (loc.item.lock === true) { dropped('触发词：' + ent.title + ' 已锁定'); continue; }
      const it = loc.item;
      const cur = Array.isArray(it.trigger) ? it.trigger.slice() : [];
      const kind = String((op && op.op) || 'add').trim().toLowerCase();
      let next = cur.slice();
      if (kind === 'add' || kind === 'set') {
        const words = Array.isArray(op.words) ? op.words : (op.words != null ? [op.words] : []);
        const titles = orgTitlesExcept(base, ent.id);
        const clean = [];
        for (const w of words) {
          const cw = orgCleanWord(w);
          if (!cw) { dropped('触发词「' + String(w == null ? '' : w).slice(0, 16) + '」不合规（2–20 字、非虚词）'); continue; }
          if (titles.has(cw)) { dropped('触发词「' + cw + '」是别的条目标题，跳过'); continue; }
          if (clean.indexOf(cw) < 0) clean.push(cw);
        }
        if (kind === 'add' && clean.length === 0) { dropped('触发词：' + ent.title + ' 没有可加的新词'); continue; }
        if (kind === 'set') {
          /* set：整组替换前先把组内互相包含的词收敛为最短（保留原顺序） */
          const kept = [];
          for (const cw of clean) {
            let skip = false;
            for (let i = 0; i < kept.length; i++) {
              const k = kept[i];
              if (k === cw) { skip = true; break; }
              if (orgWordContains(k, cw)) {
                dropped('触发词：set 里的「' + k + '」包含更短的「' + cw + '」，只留短词');
                kept.splice(i, 1); i--; continue;
              }
              if (orgWordContains(cw, k)) {
                dropped('触发词：set 里的「' + cw + '」与「' + k + '」重复（包含关系），只留短词');
                skip = true; break;
              }
            }
            if (!skip) kept.push(cw);
          }
          next = kept;
        } else {
          /* add：逐个与现有触发词（及本次已收词）比较包含关系：
           *   · 新词更长且包含已有短词 → 冗余，丢弃（有短词就会触发）；
           *   · 新词更短（被已有长词包含）→ 用短词替换掉长词（保持最短）。 */
          const workList = cur.slice();
          for (const cw of clean) {
            if (workList.indexOf(cw) >= 0) continue;
            let skip = false;
            for (let i = 0; i < workList.length; i++) {
              const k = workList[i];
              if (orgWordContains(cw, k)) {
                dropped('触发词「' + cw + '」与已有触发词「' + k + '」重复（包含关系，有「' + k + '」就会触发），已跳过');
                skip = true; break;
              }
              if (orgWordContains(k, cw)) {
                dropped('触发词：「' + k + '」被更短的「' + cw + '」覆盖，已换成短词');
                workList.splice(i, 1); i--; continue;
              }
            }
            if (!skip) workList.push(cw);
          }
          next = normTriggerList(workList);
          if (weStable(next) === weStable(cur)) continue;
        }
      } else if (kind === 'remove') {
        const words = (Array.isArray(op.words) ? op.words : (op.words != null ? [op.words] : [])).map((x) => String(x == null ? '' : x).trim()).filter(Boolean);
        const hit = words.filter((w) => cur.indexOf(w) >= 0);
        if (!hit.length) { dropped('触发词：' + ent.title + ' 的现有触发词里没有要删的词'); continue; }
        next = cur.filter((w) => hit.indexOf(w) < 0);
      } else { dropped('触发词：不认识的 op「' + kind.slice(0, 10) + '」'); continue; }
      if (weStable(next) === weStable(cur)) continue;
      if (next.length) it.trigger = next.slice(); else delete it.trigger;
      batch.triggers.push({ itemId: ent.id, title: ent.title, from: cur, to: next.slice(), why });
    }

    /* ---- 关系增删改 ---- */
    const rawR = Array.isArray(raw && raw.relations) ? raw.relations : [];
    if (rawR.length > ORG_MAX_REL) dropped('关系操作 ' + rawR.length + ' 条超出上限 ' + ORG_MAX_REL + '，多余的已忽略');
    for (const op of rawR.slice(0, ORG_MAX_REL)) {
      if (!op || typeof op !== 'object') continue;
      const why = whyOf(op);
      if (!why) { dropped('关系：有操作没写理由，已忽略'); continue; }
      const kind = String((op && op.op) || '').trim().toLowerCase();
      const before = orgRelSnap(base);
      const n0 = batch.rels.length;
      const rc = relCatOf(base);
      if (kind === 'add') {
        const ea = findEnt(op.a), eb = findEnt(op.b);
        if (!ea || !eb) { dropped('关系：端点编号不存在（a=' + String(op.a == null ? '' : op.a).slice(0, 10) + ' b=' + String(op.b == null ? '' : op.b).slice(0, 10) + '）'); continue; }
        if (ea.orgLock || eb.orgLock) { dropped('关系：端点标了「禁止整理」（' + (ea.orgLock ? ea.title : eb.title) + '）'); continue; }
        const la0 = findItemById(base, ea.id), lb0 = findItemById(base, eb.id);
        if ((la0 && la0.item && la0.item.lock === true) || (lb0 && lb0.item && lb0.item.lock === true)) {
          dropped('关系：端点已锁定（' + ((la0 && la0.item && la0.item.lock) ? ea.title : eb.title) + '）');
          continue;
        }
        const k = String(op.kind || '').trim();
        if (!REL_DEFS[k]) { dropped('关系：未知类型「' + k.slice(0, 12) + '」'); continue; }
        const r = relUpsert(base, k, ea.id, eb.id, op.ab, op.ba, { noFx: true });
        if (!r || r.ok === false) { dropped('关系：' + String((r && r.why) || '建立失败').slice(0, 90) + '（' + ea.title + ' → ' + eb.title + '）'); continue; }
        orgCollectRelDiff(before, base, why, batch.rels);
        if (batch.rels.length === n0) dropped('关系：' + ea.title + ' 与 ' + eb.title + ' 的这条关系已存在，没变化');
      } else if (kind === 'remove') {
        const ridRaw = String(op.rid == null ? '' : op.rid).trim();
        const ent = cat.relByNo[ridRaw] || null;
        const realId = ent ? ent.id : ridRaw;
        const e = rc ? (rc.items || []).find((x) => x && x.rel && String(x.id) === realId) : null;
        if (!e) { dropped('关系：找不到关系编号「' + ridRaw.slice(0, 14) + '」'); continue; }
        const la = findItemById(base, String(e.rel.a || '')), lb = findItemById(base, String(e.rel.b || ''));
        if ((la && orgLockOf(la.item)) || (lb && orgLockOf(lb.item))) {
          dropped('关系：这条边的端点标了「禁止整理」（' + (la && orgLockOf(la.item) ? la.item.title : (lb && lb.item ? lb.item.title : '')) + '）');
          continue;
        }
        if ((la && la.item && la.item.lock === true) || (lb && lb.item && lb.item.lock === true)) {
          dropped('关系：这条边的端点已锁定（' + ((la && la.item && la.item.lock) ? la.item.title : (lb && lb.item ? lb.item.title : '')) + '）');
          continue;
        }
        rc.items = (rc.items || []).filter((x) => x !== e);
        orgCollectRelDiff(before, base, why, batch.rels);
        if (batch.rels.length === n0) dropped('关系：删除未生效');
      } else if (kind === 'update') {
        const ridRaw = String(op.rid == null ? '' : op.rid).trim();
        const ent = cat.relByNo[ridRaw] || null;
        const realId = ent ? ent.id : ridRaw;
        const e = rc ? (rc.items || []).find((x) => x && x.rel && String(x.id) === realId) : null;
        if (!e) { dropped('关系：找不到关系编号「' + ridRaw.slice(0, 14) + '」'); continue; }
        const la = findItemById(base, String(e.rel.a || '')), lb = findItemById(base, String(e.rel.b || ''));
        if ((la && orgLockOf(la.item)) || (lb && orgLockOf(lb.item))) { dropped('关系：这条边的端点标了「禁止整理」'); continue; }
        if ((la && la.item && la.item.lock === true) || (lb && lb.item && lb.item.lock === true)) { dropped('关系：这条边的端点已锁定'); continue; }
        const def = REL_DEFS[String(e.rel.kind || '')];
        if (!def) { dropped('关系：这条边的类型不认识'); continue; }
        if (def.labelMode === 'none') { dropped('关系：' + def.label + ' 没有称谓可改'); continue; }
        let x = (op.ab != null) ? String(op.ab).trim() : String(e.rel.ab || '');
        let y = (op.ba != null) ? String(op.ba).trim() : String(e.rel.ba || '');
        if (def.labelMode === 'a' || def.labelMode === 'a?') y = '';
        if (def.labelMode === 'a' && !x) { dropped('关系：' + def.label + ' 的身份/职位（ab）必填'); continue; }
        if (def.labelMode === 'ab/ba' && !x && !y) { dropped('关系：'+ def.label + ' 的称谓不能全空'); continue; }
        if (['role', 'orgrel'].indexOf(String(e.rel.kind)) >= 0 && (!x || !y)) { dropped('关系：' + def.label + ' 的 ab、ba 两个称谓都要有'); continue; }
        if (x) e.rel.ab = x; else delete e.rel.ab;
        if (y) e.rel.ba = y; else delete e.rel.ba;
        e.title = relTitle(titleOf(base, String(e.rel.a || '')), titleOf(base, String(e.rel.b || '')), e.rel.ab || '', e.rel.ba || '');
        orgCollectRelDiff(before, base, why, batch.rels);
        if (batch.rels.length === n0) dropped('关系：称谓没有变化');
      } else {
        dropped('关系：不认识的 op「' + kind.slice(0, 10) + '」');
      }
    }
    const parts = [];
    if (batch.triggers.length) parts.push('触发词 ' + batch.triggers.length + ' 处');
    if (batch.rels.length) parts.push('关系 ' + batch.rels.length + ' 处');
    batch.summary = parts.join('、') || '无改动';
    return batch;
  }

  /* 把一批整理改动应用到 base（落地 / 重放 / 撤销共用）。
   * after=null 表示删边；triggers 的 to 为空数组表示删光触发词（该条变常驻）。 */
  function orgApplyBatch(base, batch) {
    if (!base || !batch) return;
    for (const t of (Array.isArray(batch.triggers) ? batch.triggers : [])) {
      if (!t) continue;
      const loc = findItemById(base, t.itemId);
      if (!loc || !loc.item || isPlayerItem(loc.item)) continue;
      if (Array.isArray(t.to) && t.to.length) loc.item.trigger = t.to.slice();
      else delete loc.item.trigger;
    }
    for (const c of (Array.isArray(batch.rels) ? batch.rels : [])) {
      if (!c) continue;
      let rc = relCatOf(base);
      if (c.after && c.after.rel) rc = ensureRelCat(base);
      if (!rc) continue;
      rc.items = rc.items || [];
      const idx = rc.items.findIndex((x) => x && String(x.id) === String(c.id));
      if (!c.after || !c.after.rel) {
        if (idx >= 0) rc.items.splice(idx, 1);
      } else {
        const copy = JSON.parse(JSON.stringify(c.after));
        if (idx >= 0) rc.items[idx] = copy; else rc.items.push(copy);
      }
    }
  }

  function orgBatchSummary(batch) {
    if (!batch) return '无改动';
    const parts = [];
    if (batch.triggers && batch.triggers.length) parts.push('触发词 ' + batch.triggers.length + ' 处');
    if (batch.rels && batch.rels.length) parts.push('关系 ' + batch.rels.length + ' 处');
    return parts.join('、') || '无改动';
  }
  /* 最近一次整理（活跃 org 与封存 orgLog 里取较新的一批）+ 是否还能撤销。 */
  function orgLastBatchInfo(o) {
    const org = (o && Array.isArray(o.org)) ? o.org : [];
    const logArr = (o && Array.isArray(o.orgLog)) ? o.orgLog : [];
    const a = org.length ? org[org.length - 1] : null;
    const b = logArr.length ? logArr[logArr.length - 1] : null;
    if (a && b) return (Number(a.at) || 0) >= (Number(b.at) || 0) ? { b: a, undoable: true } : { b: b, undoable: false };
    if (a) return { b: a, undoable: true };
    if (b) return { b: b, undoable: false };
    return null;
  }
  /* 撤销最近一批（只对还在 org 里的批次有效；之后的改动若碰过同一字段则跳过不覆盖）。 */
  function orgUndoLast() {
    const o = readOps();
    const org = Array.isArray(o.org) ? o.org.slice() : [];
    if (!org.length) {
      const hasLog = Array.isArray(o.orgLog) && o.orgLog.length;
      toast('warning', hasLog ? '最近一次整理之后你手动改过设定（或导入/套模板），那批整理已封存，不能再撤销。' : '还没有可撤销的整理。');
      return { ok: false, why: 'none' };
    }
    const b = org[org.length - 1];
    const base = normBase(readBase());
    let undone = 0, skipped = 0;
    const skip = [];
    const trs = (Array.isArray(b.triggers) ? b.triggers : []).slice().reverse();
    for (const t of trs) {
      const loc = findItemById(base, t.itemId);
      if (!loc || !loc.item || isPlayerItem(loc.item)) { skipped++; continue; }
      const cur = Array.isArray(loc.item.trigger) ? loc.item.trigger : [];
      if (weStable(cur) !== weStable(Array.isArray(t.to) ? t.to : [])) { skipped++; skip.push('触发词：' + t.title); continue; }
      if (Array.isArray(t.from) && t.from.length) loc.item.trigger = t.from.slice(); else delete loc.item.trigger;
      undone++;
    }
    const rcs = (Array.isArray(b.rels) ? b.rels : []).slice().reverse();
    for (const c of rcs) {
      const rc = relCatOf(base);
      const cur = rc ? (rc.items || []).find((x) => x && String(x.id) === String(c.id)) : null;
      if (weStable(cur ? JSON.parse(JSON.stringify(cur)) : null) !== weStable(c.after ? c.after : null)) {
        skipped++; skip.push('关系：' + String((c.after || c.before) && (c.after || c.before).title || c.id)); continue;
      }
      if (!c.before || !c.before.rel) {
        if (rc && cur) rc.items = rc.items.filter((x) => x !== cur);
      } else {
        const copy = JSON.parse(JSON.stringify(c.before));
        const rcx = ensureRelCat(base);
        rcx.items = rcx.items || [];
        const idx = rcx.items.findIndex((x) => x && String(x.id) === String(c.id));
        if (idx >= 0) rcx.items[idx] = copy; else rcx.items.push(copy);
      }
      undone++;
    }
    o.org = org.slice(0, -1);
    o.orgState = { n: chatLen(), at: Date.now(), err: '' };
    writeOps(o);
    WE_ORG_WRITING = true;
    try { writeBase(base); } finally { WE_ORG_WRITING = false; }
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    try {
      /* 从设置抽屉点撤销 → 重开设置刷新；从「整理结果」浮层或标题栏点撤销 → 关掉浮层回到面板 */
      const sh = sheetEl();
      if (sh && sh.querySelector && sh.querySelector('[data-sjda-orgon]')) openSettingsSheet();
      else if (sh) closeSheet();
    } catch (e) {}
    const msg = '已撤销最近一次整理：恢复 ' + undone + ' 处'
      + (skipped ? ('，' + skipped + ' 处因之后被改过而跳过（' + skip.slice(0, 2).join('、') + '）') : '');
    toast(skipped ? 'warning' : 'success', msg);
    log('[自动整理] ' + msg);
    return { ok: true, undone, skipped };
  }

  function orgChatKey() {
    try {
      const c = ctx();
      return String(c.chatId || (typeof c.getCurrentChatId === 'function' ? c.getCurrentChatId() : '') || '');
    } catch (e) { return ''; }
  }
  function orgExtractText(res) {
    if (res == null) return '';
    if (typeof res === 'string') return res;
    if (Array.isArray(res)) return res.map(orgExtractText).filter(Boolean).join('\n');
    if (typeof res === 'object') {
      if (Array.isArray(res.choices) && res.choices[0]) {
        const ch0 = res.choices[0];
        if (ch0.message && typeof ch0.message.content === 'string') return ch0.message.content;
        if (typeof ch0.text === 'string') return ch0.text;
      }
      if (typeof res.content === 'string') return res.content;
      if (typeof res.text === 'string') return res.text;
      if (typeof res.message === 'string') return res.message;
      if (res.content && typeof res.content === 'object') return orgExtractText(res.content);
    }
    return '';
  }
  function orgModelLabel() {
    const cfg = orgCfg();
    const mdl = String(cfg.model || '').trim();
    const suf = orgPresetLabelSuffix();
    if (cfg.profile) {
      const p = orgProfiles().find((x) => x.id === cfg.profile);
      const base = p ? (p.name + (p.model ? '（' + p.model + '）' : '')) : ('连接配置 ' + cfg.profile);
      return base + (mdl ? (' → 模型 ' + mdl) : '') + suf;
    }
    return (mdl ? ('主 API 同配置 · ' + mdl) : '主 API（当前模型）') + suf;
  }
  function orgIsTransientErr(e) {
    if (!e || e.name === 'AbortError') return false;
    const st = Number(e.status || e.statusCode || (e.response && e.response.status) || 0);
    if (st === 429 || (st >= 500 && st < 600)) return true;
    if (st >= 400 && st < 500) return false;
    const m = String((e && e.message) || e || '');
    if (/\b(400|401|403|404|422)\b/.test(m)) return false;
    return /\b(429|500|502|503|504)\b|timeout|timed out|network|fetch failed|ECONNRESET|rate.?limit/i.test(m);
  }
  async function orgWithTimeout(fn, timeoutMs, extSignal) {
    if (extSignal && extSignal.aborted) {
      const ae = new Error('请求已取消'); ae.name = 'AbortError'; throw ae;
    }
    let timer = null;
    let onExtAbort = null;
    const ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    if (ctrl && extSignal && typeof extSignal.addEventListener === 'function') {
      onExtAbort = () => { try { ctrl.abort(); } catch (e) {} };
      extSignal.addEventListener('abort', onExtAbort, { once: true });
    }
    const ms = Math.max(1000, Number(timeoutMs) || 60000);
    try {
      const racePromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          if (ctrl) { try { ctrl.abort(); } catch (e) {} }
          const te = new Error('副 API 请求超时（' + Math.round(ms / 1000) + ' 秒）');
          te.name = 'TimeoutError';
          reject(te);
        }, ms);
        if (extSignal && typeof extSignal.addEventListener === 'function') {
          extSignal.addEventListener('abort', () => {
            const ae = new Error('请求已取消'); ae.name = 'AbortError'; reject(ae);
          }, { once: true });
        }
      });
      return await Promise.race([Promise.resolve().then(() => fn(ctrl ? ctrl.signal : undefined)), racePromise]);
    } finally {
      if (timer) clearTimeout(timer);
      if (ctrl && extSignal && onExtAbort && typeof extSignal.removeEventListener === 'function') {
        try { extSignal.removeEventListener('abort', onExtAbort); } catch (e) {}
      }
    }
  }
  /* 用当前主 API 连接配置组装请求体（只换 model / messages）：沿用 chat_completion_source、代理、
   * 自定义端点、secret_id 等；**不套整份主预设、不带角色卡/聊天历史/世界书**，也不触发
   * CHAT_COMPLETION_PROMPT_READY 等事件（Prompt Template / 记忆表格等扩展插不上手）。
   * 唯一会附带的预设内容是用户自己在「破限 / 预设片段」里手动勾选的条目（orgPresetFragments）。 */
  function orgMainPayload(messages, model, maxTok) {
    const c = ctx();
    const st = c.chatCompletionSettings || {};
    const src = String(st.chat_completion_source || '');
    const p = {
      type: 'quiet', stream: false, messages,
      model: String(model),
      chat_completion_source: src,
      max_tokens: Number(maxTok) || 8192, temperature: 0.2,
      use_sysprompt: true,
    };
    if (st.custom_prompt_post_processing) p.custom_prompt_post_processing = st.custom_prompt_post_processing;
    const keys = ['secret_id', 'reverse_proxy', 'proxy_password', 'custom_url', 'custom_api_format',
      'custom_include_body', 'custom_exclude_body', 'custom_include_headers',
      'vertexai_region', 'vertexai_auth_mode', 'vertexai_express_project_id',
      'zai_endpoint', 'siliconflow_endpoint', 'opencode_endpoint', 'opencode_api_format',
      'moonshot_endpoint', 'minimax_endpoint', 'pollinations_endpoint',
      'azure_base_url', 'azure_deployment_name', 'azure_api_version'];
    for (const k of keys) {
      if (st[k] != null && st[k] !== '') p[k] = st[k];
    }
    return p;
  }
  /* 调整理模型：
   *   ① 选了连接配置（profile）：ConnectionManagerRequestService.sendRequest（includePreset/includeInstruct=false）；
   *   ② 没选 profile：走当前主 API 同配置 —— ChatCompletionService.processRequest；
   *   ③ 兜底：ChatCompletionService 不可用/非 chat 主 API → generateRaw（指定 customModel 时直接报错，不悄悄烧主模型）。 */
  async function orgCallModel(sys, user, opts) {
    opts = opts || {};
    const c = ctx();
    const cfg = orgCfg();
    const extras = orgPresetFragments();
    const turnMsgs = (Array.isArray(opts.messages) && opts.messages.length)
      ? opts.messages.map((m) => ({
          role: (m && m.role === 'assistant') ? 'assistant' : 'user',
          content: String((m && m.content) || ''),
        })).filter((m) => m.content.trim())
      : [];
    const msgs = [{ role: 'system', content: sys }]
      .concat(extras.map((e) => ({ role: (e.role === 'user' || e.role === 'assistant') ? e.role : 'system', content: e.content })))
      .concat(turnMsgs.length ? turnMsgs : [{ role: 'user', content: user }]);
    const useProfile = (opts.profile != null && String(opts.profile).trim() !== '') ? String(opts.profile).trim() : String(cfg.profile || '').trim();
    const customModel = (opts.model != null && String(opts.model).trim() !== '') ? String(opts.model).trim() : String(cfg.model || '').trim();
    const maxTok = Number.isFinite(Number(opts.maxTokens)) ? Math.max(256, Math.floor(Number(opts.maxTokens))) : (Number(cfg.maxTokens) || 8192);
    const timeoutMs = (Number(opts.timeoutSec) || Number(cfg.timeoutSec) || 60) * 1000;
    const extSignal = opts.signal || null;

    const callOnce = async (sig) => {
      if (useProfile) {
        const svc = c.ConnectionManagerRequestService;
        if (!svc || typeof svc.sendRequest !== 'function') throw new Error('当前酒馆没有连接配置服务（Connection Manager）');
        const override = customModel ? { model: customModel } : undefined;
        let res;
        try {
          res = await svc.sendRequest(useProfile, msgs, maxTok,
            { stream: false, includePreset: false, includeInstruct: false, ...(sig ? { signal: sig } : {}) }, override);
        } catch (e) {
          if (e && e.name === 'AbortError') throw e;
          const err = new Error('连接配置「' + String(useProfile) + '」调用失败：' + String((e && e.message) || e).slice(0, 120));
          err.status = e && (e.status || e.statusCode);
          throw err;
        }
        const txt = orgExtractText(res);
        if (!txt || !txt.trim()) throw new Error('连接配置「' + String(useProfile) + '」没有返回内容');
        return txt;
      }
      const ccs = c.ChatCompletionService;
      const isChatApi = (!c.mainApi || c.mainApi === 'openai');
      if (ccs && typeof ccs.processRequest === 'function' && isChatApi) {
        let modelNow = '';
        try { modelNow = (typeof c.getChatCompletionModel === 'function') ? String(c.getChatCompletionModel(c.chatCompletionSettings || null) || '') : ''; } catch (e) { modelNow = ''; }
        const model = customModel || modelNow;
        if (model) {
          try {
            const payload = orgMainPayload(msgs, model, maxTok);
            if (sig) payload.signal = sig;
            const res = await ccs.processRequest(payload, {}, true);
            const txt = orgExtractText(res);
            if (txt && txt.trim()) return txt;
            throw new Error('没有返回内容');
          } catch (e) {
            if (e && e.name === 'AbortError') throw e;
            if (customModel) {
              const err = new Error('模型「' + model + '」调用失败：' + String((e && e.message) || e).slice(0, 140));
              err.status = e && (e.status || e.statusCode);
              throw err;
            }
            warn('整理：主 API 同配置调用失败（' + String((e && e.message) || e).slice(0, 80) + '），回退 generateRaw');
          }
        } else if (customModel) {
          throw new Error('拿不到主 API 当前模型名，无法定位要替换的模型');
        }
      }
      if (typeof c.generateRaw === 'function') {
        if (customModel) {
          throw new Error('当前通道仅支持 generateRaw，无法覆盖指定模型「' + customModel + '」（请改用聊天补全 API 或配置连接配置 profile）');
        }
        /* generateRaw 只有 systemPrompt + prompt 两个槽：勾选的预设片段按顺序并在 systemPrompt 末尾 */
        const rawSys = extras.length ? [sys].concat(extras.map((e) => e.content)).join('\n\n') : sys;
        const rawPrompt = turnMsgs.length
          ? turnMsgs.map((m) => (m.role === 'assistant' ? '【助手】\n' : '【用户】\n') + m.content).join('\n\n')
          : user;
        const r = await c.generateRaw({ systemPrompt: rawSys, prompt: rawPrompt, responseLength: maxTok });
        return String(r == null ? '' : r);
      }
      throw new Error('当前酒馆没有可用的对话接口（ChatCompletionService / generateRaw 均不可用）');
    };

    try {
      return await orgWithTimeout(callOnce, timeoutMs, extSignal);
    } catch (e1) {
      if (extSignal && extSignal.aborted) throw e1;
      if (!orgIsTransientErr(e1)) throw e1;
      await new Promise((r) => setTimeout(r, 800));
      if (extSignal && extSignal.aborted) {
        const ae = new Error('请求已取消'); ae.name = 'AbortError'; throw ae;
      }
      return await orgWithTimeout(callOnce, timeoutMs, extSignal);
    }
  }

  /* 跑一次整理。mode='manual' 忽略开关/轮数；自动模式由 orgAfterMessage 调度。 */
  async function orgRun(mode) {
    const manual = (mode === 'manual');
    if (mgrIsSub()) { if (manual) toast('info', '当前是「副 API 接管」模式：请用「管理本层」或配置页里的入口。'); return { ok: false, why: 'sub_mode' }; }
    if (orgBusy || (typeof mgrBusy !== 'undefined' && mgrBusy) || (typeof maintBusy !== 'undefined' && maintBusy)) {
      if (manual) toast('info', '副 API 任务正在运行，稍等…');
      return { ok: false, why: 'busy' };
    }
    if (isLegacyChat()) { if (manual) toast('warning', '旧结构（只读）不参与自动整理。'); return { ok: false, why: 'legacy' }; }
    orgBusy = true;
    const chatKey0 = orgChatKey();
    try {
      const curBase = normBase(readBase());
      const cat = orgCatalog(curBase);
      if (!cat.items.length) { if (manual) toast('info', '还没有任何条目，没什么可整理的。'); return { ok: false, why: 'empty' }; }
      const rawTxt = await orgCallModel(orgSystemPrompt(), orgUserPrompt(cat));
      if (chatKey0 && orgChatKey() !== chatKey0) { log('[自动整理] 聊天已切换，丢弃本次结果'); return { ok: false, why: 'chat_changed' }; }
      const latestBase = normBase(readBase());
      if (weStable(latestBase) !== weStable(curBase)) {
        const msgStale = '整理期间设定已发生变化，已放弃应用以防覆盖（可重新整理）。';
        log('[自动整理] ' + msgStale);
        if (manual) toast('warning', msgStale);
        return { ok: false, why: 'stale_base' };
      }
      const parsed = orgParseJson(rawTxt);
      if (!parsed) throw new Error('整理模型输出不是可解析的 JSON');
      const work = normBase(JSON.parse(JSON.stringify(curBase)));
      const batch = orgBuildBatch(work, parsed, cat);
      batch.at = Date.now();
      batch.mode = manual ? 'manual' : 'auto';
      batch.model = orgModelLabel();
      if (!batch.triggers.length && !batch.rels.length) {
        const o = readOps();
        o.orgState = { n: chatLen(), at: Date.now(), err: batch.dropped.length ? ('没有可用改动（跳过 ' + batch.dropped.length + ' 条）') : '' };
        writeOps(o);
        const whyTxt = batch.dropped.length ? ('（跳过 ' + batch.dropped.length + ' 条：' + batch.dropped.slice(0, 3).join('；') + '）') : '';
        log('[自动整理] 本次没有应用改动' + whyTxt);
        if (manual) {
          toast('info', '整理完成：没有需要改动的地方。' + whyTxt);
          try { openOrgResultSheet(batch); } catch (e) {}
        }
        return { ok: true, batch, applied: false };
      }
      /* 回退基线对齐：当前 base 必须 = 重放（basis + 补丁 + 旧 org）；不一致就以当前 base 为新基线 */
      const o = readOps();
      let st = null;
      try { st = weRebuild(chatLen(), o); } catch (e) { st = null; }
      if (!o.basis || !st || weStable(st.base) !== weStable(curBase)) {
        o.basis = { base: JSON.parse(JSON.stringify(curBase)), at: Date.now(), n: chatLen() };
        o.patches = {};
        o.dirPatches = {};
        log('[自动整理] 基线与当前设定不一致 → 以当前设定为新基线');
      }
      let orgNext = (Array.isArray(o.org) ? o.org : []).concat([batch]);
      if (orgNext.length > ORG_MAX_BATCH) {
        orgNext = orgNext.slice(-ORG_MAX_BATCH);
        o.basis = { base: JSON.parse(JSON.stringify(curBase)), at: Date.now(), n: chatLen() };
        o.patches = {};
        o.dirPatches = {};
      }
      o.org = orgNext;
      o.orgState = { n: chatLen(), at: Date.now(), err: '' };
      writeOps(o);
      WE_ORG_WRITING = true;
      try { writeBase(work); } finally { WE_ORG_WRITING = false; }
      try { inject(); } catch (e) {}
      try { rerender(); } catch (e) {}
      if (manual) { try { openOrgResultSheet(batch); } catch (e) {} }
      const sm = orgBatchSummary(batch);
      toast('success', (manual ? '整理完成：' : '自动整理：') + sm + (batch.dropped.length ? ('，跳过 ' + batch.dropped.length + ' 条' ) : '') + (manual ? '（结果里可立即撤销）' : '（设置里可撤销）'));
      log('[自动整理] 完成：' + sm + (batch.dropped.length ? ('；跳过：' + batch.dropped.slice(0, 4).join('；')) : ''));
      return { ok: true, batch, applied: true };
    } catch (e) {
      const m = String((e && e.message) || e).slice(0, 160);
      try {
        const o = readOps();
        const prevN = (o.orgState && Number.isFinite(Number(o.orgState.n))) ? Number(o.orgState.n) : 0;
        o.orgState = { n: prevN, at: Date.now(), err: m };
        writeOps(o);
      } catch (e2) {}
      warn('[自动整理] 失败：' + m);
      if (manual) toast('warning', '自动整理失败：' + m);
      return { ok: false, why: m };
    } finally {
      orgBusy = false;
    }
  }

  /* 每条 AI 回复落定后检查：开着自动整理、且距上次整理已过 N 轮（2N 条消息）→ 延迟一点异步跑。 */
  function orgAfterMessage() {
    try {
      if (mgrIsSub()) return;
      if (!orgCfg().on) return;
      if (isLegacyChat()) return;
      if (orgBusy || orgSchedTimer) return;
      const o = readOps();
      const lastN = (o.orgState && Number(o.orgState.n)) || 0;
      const every = orgCfg().every || 10;
      if (chatLen() - lastN < every * 2) return;
      const key0 = orgChatKey();
      orgSchedTimer = setTimeout(() => {
        orgSchedTimer = null;
        try { if ((!key0 || orgChatKey() === key0) && orgCfg().on) orgRun('auto'); } catch (e) {}
      }, 1500);
    } catch (e) {}
  }

  /* 一批整理的逐条变化 + 理由（设置「最近一次整理」与手动「整理结果」浮层共用）。 */
  function orgBatchRowsHtml(batch, maxRows) {
    const b = batch || {};
    const baseNow = normBase(readBase());
    const rows = [];
    for (const t of (b.triggers || [])) {
      const f = (t.from && t.from.length) ? t.from.join('、') : '常驻';
      const to = (t.to && t.to.length) ? t.to.join('、') : '常驻';
      rows.push('<div class="sjda-formhint" style="margin-top:4px">触发词 · <b>' + esc(t.title) + '</b>：' + esc(f) + ' → ' + esc(to)
        + (t.why ? '<br>理由：' + esc(t.why) : '') + '</div>');
    }
    for (const c of (b.rels || [])) {
      const rec = c.after || c.before || {};
      const what = !c.before ? '新增' : (!c.after ? '删除' : '修改');
      let detail = '';
      if (c.after && c.after.rel) {
        const d = REL_DEFS[String(c.after.rel.kind || '')];
        detail = (d ? d.label : '') + '：' + String(titleOf(baseNow, String(c.after.rel.a || '')) || '') + ' — ' + String(titleOf(baseNow, String(c.after.rel.b || '')) || '');
        if (c.after.rel.ab || c.after.rel.ba) detail += '（' + (c.after.rel.ab ? '甲称:' + c.after.rel.ab : '') + (c.after.rel.ab && c.after.rel.ba ? '；' : '') + (c.after.rel.ba ? '乙称:' + c.after.rel.ba : '') + '）';
      } else if (c.before && c.before.rel) {
        const d = REL_DEFS[String(c.before.rel.kind || '')];
        const ta = String(titleOf(baseNow, String(c.before.rel.a || '')) || c.before.rel.a || '');
        const tb = String(titleOf(baseNow, String(c.before.rel.b || '')) || c.before.rel.b || '');
        detail = (d ? d.label : '') + '：' + ta + ' — ' + tb + '（已删）';
      }
      rows.push('<div class="sjda-formhint" style="margin-top:4px">关系 · <b>' + esc(String(rec.title || c.id)) + '</b>：' + what + (detail ? (' · ' + esc(detail)) : '')
        + (c.why ? '<br>理由：' + esc(c.why) : '') + '</div>');
    }
    const lim = Number(maxRows) > 0 ? Number(maxRows) : 0;
    let html = lim ? rows.slice(0, lim).join('') : rows.join('');
    if (lim && rows.length > lim) html += '<div class="sjda-formhint">… 还有 ' + (rows.length - lim) + ' 条</div>';
    if (b.dropped && b.dropped.length) {
      const dl = lim ? 3 : 8;
      html += '<div class="sjda-formhint" style="margin-top:4px">被跳过：' + esc(b.dropped.slice(0, dl).join('；')) + (b.dropped.length > dl ? '…' : '') + '</div>';
    }
    return html;
  }

  /* 手动整理后的「整理结果」浮层：逐条变化 + 理由 + 「撤销这次整理」（出问题立即回退）。 */
  function openOrgResultSheet(batch) {
    const b = batch || {};
    const hasChanges = !!((b.triggers && b.triggers.length) || (b.rels && b.rels.length));
    const sum = orgBatchSummary(b);
    const rows = orgBatchRowsHtml(b, 0);
    openSheet({
      title: '整理结果',
      body: '<div class="sjda-sheetnote" style="margin-top:0">整理模型：' + esc(String(b.model || orgModelLabel())) + ' · ' + esc(agoText(b.at || Date.now())) + ' · <b>' + esc(sum) + '</b></div>'
        + '<div class="sjda-formhint">只改了关系与触发词；不改标题/字段/分类/上级/启停/锁定。玩家触发词不动；标了「禁止整理」的条目与相关关系不动。</div>'
        + (hasChanges ? rows : ('<div class="sjda-formhint">没有需要改动的地方。</div>' + rows))
        + (hasChanges ? '<div class="sjda-formhint" style="margin-top:8px">不满意就点下面「撤销这次整理」——按整理前的快照原样恢复这次的全部改动。</div>' : ''),
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>'
        + (hasChanges && b.id ? '<button class="sjda-btn sjda-btn-primary" data-sjda-orgundo="1">撤销这次整理</button>' : ''),
    });
  }

  /* ---------- v5.1.0 增补：破限 / 预设片段 UI（设置抽屉内） ---------- */
  function orgPresetOptionsHtml(cur) {
    const names = orgChatPresetNames();
    const curName = orgChatPresetCurrent();
    let opts = '<option value="">不使用预设片段</option>';
    const seen = {};
    for (const n of names) {
      seen[n] = 1;
      opts += '<option value="' + esc(n) + '"' + (cur === n ? ' selected' : '') + '>' + esc(n + (n === curName ? '（当前预设）' : '')) + '</option>';
    }
    if (cur && !seen[cur]) opts += '<option value="' + esc(cur) + '" selected>' + esc(cur + '（找不到）') + '</option>';
    return opts;
  }
  function orgPresetCountLine(n, total, subMode) {
    return '已勾选 <b>' + n + '</b> / 共 ' + total + ' 段。通常只留破限（Jailbreak / 越狱），把文风、格式、角色、世界书等取消勾选；片段按下面顺序插在'
      + (subMode ? '【管理员规则】与【上下文】' : '【整理规则】与【条目目录】') + '之间。';
  }
  function orgPickBoxEl() {
    const sh = sheetEl();
    if (sh && sh.querySelector) { const b = sh.querySelector('[data-sjda-orgpickbox]'); if (b) return b; }
    const r = panelRoot();
    return (r && r.querySelector) ? r.querySelector('[data-sjda-orgpickbox]') : null;
  }
  function orgPresetPicksHtml(presetName, picks) {
    const name = String(presetName || '');
    const subMode = mgrIsSub();
    if (!name) {
      return '<div class="sjda-formhint" data-sjda-orgpickcount="1" style="margin-top:6px">未选预设片段：'
        + (subMode ? '管理员请求只发【管理员规则】+【上下文】。' : '整理请求只发【整理规则】+【条目目录】。') + '</div>';
    }
    const ps = orgChatPresetGet(name);
    if (!ps) {
      return '<div class="sjda-formhint" data-sjda-orgpickcount="1" style="margin-top:6px">找不到预设「' + esc(name) + '」（可能已改名或删除）：换一个，或选「不使用预设片段」。</div>';
    }
    const entries = orgChatPresetEntries(ps);
    if (!entries.length) {
      return '<div class="sjda-formhint" data-sjda-orgpickcount="1" style="margin-top:6px">这个预设里没有可挑的文字片段（只有标记或空内容）。</div>';
    }
    const pickSet = {};
    for (const id of (Array.isArray(picks) ? picks : [])) pickSet[String(id)] = 1;
    const picked = entries.filter((e) => pickSet[e.identifier]).length;
    let html = '<div class="sjda-formhint" data-sjda-orgpickcount="1" style="margin-top:6px">' + orgPresetCountLine(picked, entries.length, subMode) + '</div>'
      + '<div class="sjda-itemrelacts" style="margin-top:4px"><button class="sjda-mini" data-sjda-orgpickreset="1">按预设启用状态重选</button></div>';
    for (const e of entries) {
      const on = !!pickSet[e.identifier];
      html += '<label class="sjda-secrow" style="align-items:flex-start;flex-wrap:nowrap;gap:7px;margin-top:6px;cursor:pointer">'
        + '<input type="checkbox" data-sjda-orgpick="' + esc(e.identifier) + '"' + (on ? ' checked' : '') + ' style="flex:0 0 auto;margin-top:3px">'
        + '<span style="flex:1 1 auto;min-width:0;display:block;font-size:12px;color:var(--sjda-text-2)">'
        + '<b style="color:var(--sjda-text);font-size:12.5px">' + esc(e.name) + '</b>'
        + ' <span class="sjda-kind">' + esc(e.role) + '</span>'
        + (e.enabled ? '' : ' <span class="sjda-kind">预设里未启用</span>')
        + '<div class="sjda-formhint" style="margin-top:2px;white-space:pre-wrap;word-break:break-word;color:var(--sjda-muted)">' + esc(orgClip(e.content, 100)) + '</div>'
        + '</span></label>';
    }
    return html;
  }

  /* 设置抽屉里的「自动整理」区（HTML 片段，插入 openSettingsSheet）。 */
  function orgSheetHtml() {
    const cfg = orgCfg();
    const o = readOps();
    const profs = orgProfiles();
    const subMode = mgrIsSub();
    const everyOpts = ORG_EVERY_OPTS.map((n) => '<option value="' + n + '"' + (cfg.every === n ? ' selected' : '') + '>' + n + ' 轮</option>').join('');
    const profOpts = '<option value="">跟随主 API（当前连接）</option>'
      + profs.map((p) => '<option value="' + esc(p.id) + '"' + (cfg.profile === p.id ? ' selected' : '') + '>' + esc(p.name + (p.model ? '（' + p.model + '）' : '')) + '</option>').join('');
    const lb = orgLastBatchInfo(o);
    let lastHtml = '';
    if (!subMode) {
      if (lb) {
        const b = lb.b;
        lastHtml = '<div class="sjda-formhint" style="margin-top:8px"><b>最近一次整理</b> · ' + esc(agoText(b.at)) + (b.model ? (' · ' + esc(String(b.model))) : '') + (lb.undoable ? '' : ' · 已封存不可撤销') + '</div>'
          + (orgBatchRowsHtml(b, 8) || '<div class="sjda-formhint" style="margin-top:4px">（没有具体改动）</div>');
      } else if (o.orgState && o.orgState.err) {
        lastHtml = '<div class="sjda-formhint" style="margin-top:8px">上次整理：' + esc(String(o.orgState.err).slice(0, 120)) + '</div>';
      } else {
        lastHtml = '<div class="sjda-formhint" style="margin-top:8px">还没有整理记录。</div>';
      }
    }
    const orgTop = subMode ? '' :
      '<label class="sjda-setrow" style="cursor:pointer;margin-top:6px"><span class="sjda-setmain">自动整理（可选，默认关）<span class="sjda-setsub"> · 开启后每 N 轮自动跑一次；推荐先点面板标题栏「整理」手动来一次</span></span>'
      + '<input type="checkbox" data-sjda-orgon="1"' + (cfg.on ? ' checked' : '') + ' style="flex:0 0 auto"></label>'
      + '<div class="sjda-frow" style="align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">'
      + '<span class="sjda-formhint">每隔</span><select class="sjda-input" data-sjda-orgevery="1" style="width:auto;flex:0 0 auto">' + everyOpts + '</select>'
      + '<span class="sjda-formhint">整理模型</span><select class="sjda-input" data-sjda-orgmodel="1" style="flex:1 1 140px;min-width:120px">' + profOpts + '</select>'
      + '</div>';
    const orgModelRow = subMode
      ? '<div class="sjda-frow" style="align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">'
        + '<span class="sjda-formhint">管理员模型</span><select class="sjda-input" data-sjda-orgmodel="1" style="flex:1 1 140px;min-width:120px">' + profOpts + '</select>'
        + '</div>'
      : '';
    const orgBtns = subMode ? '' :
      '<div class="sjda-itemrelacts" style="margin-top:6px"><button class="sjda-btn" data-sjda-orgnow="1">立即整理</button>'
      + '<button class="sjda-btn" data-sjda-orgundo="1"' + (lb && lb.undoable ? '' : ' disabled') + '>撤销最近一次</button></div>'
      + '<div class="sjda-formhint" style="margin-top:4px">手动入口：面板标题栏的「整理」按钮——跑完直接显示「整理结果」，不满意可立即「撤销这次整理」。整理只会：增删改关系边 + 触发词（每条都带理由）。不改标题/字段/分类/上级/启停/锁定。玩家条目的触发词不动（它本身常驻），涉及玩家的<b>关系</b>可以整理。标了「禁止整理」的条目两种都不动。该设置是全局的，不随设定导出。</div>';
    return orgTop + orgModelRow
      + '<div class="sjda-frow" style="align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">'
      + '<span class="sjda-formhint">模型名</span><input class="sjda-input" data-sjda-orgmodelname="1" style="flex:1 1 160px;min-width:140px" placeholder="可空；如 gemini-2.5-flash / gpt-4o-mini" value="' + esc(cfg.model || '') + '">'
      + '</div>'
      + '<div class="sjda-frow" style="align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">'
      + '<span class="sjda-formhint">最大输出 tokens</span><input class="sjda-input" type="number" min="512" max="32768" step="256" data-sjda-orgmaxtok="1" style="flex:0 0 110px;width:110px" value="' + esc(String(cfg.maxTokens)) + '">'
      + '<span class="sjda-formhint">超时（秒）</span><input class="sjda-input" type="number" min="15" max="300" step="5" data-sjda-orgtimeout="1" style="flex:0 0 90px;width:90px" value="' + esc(String(cfg.timeoutSec)) + '">'
      + '</div>'
      + '<div class="sjda-formhint">填了「模型名」就用它替换所选连接的模型（<b>同 API 配置只换模型</b>：选「跟随主 API」时沿用主 API 的源/密钥/端点，只把模型名换成轻量模型；选了连接配置则覆盖该配置的模型）。不填 = 用所选连接自己的模型。' + (subMode ? '管理员请求' : '整理请求') + '默认只发 system + user 两条消息：<b>不带整份主预设 / 角色卡 / 聊天历史</b>；需要破限就在下面「破限 / 预设片段」里勾选。</div>'
      + '<div class="sjda-field" style="margin-top:8px" data-sjda-orgpresetbox="1">'
      + '<label class="sjda-flabel">破限 / 预设片段<span class="sjda-formnote">从 ST 聊天补全预设里挑片段拼进' + (subMode ? '管理员请求' : '整理请求') + '；不选 = 不带</span></label>'
      + '<select class="sjda-input" data-sjda-orgpreset="1">' + orgPresetOptionsHtml(cfg.preset) + '</select>'
      + '<div data-sjda-orgpickbox="1">' + orgPresetPicksHtml(cfg.preset, cfg.picks) + '</div>'
      + '</div>'
      + orgBtns
      + lastHtml;
  }

  /* ============================================================
   * v5.2.0 设定维护模式：主 API 写入（现状）/ 副 API 接管
   * ------------------------------------------------------------
   * 用户 2026-12-27 22:25 拍板：1A 每轮 AI 回复后自动；2A 全部权限（新建/修改/删除/关系/触发词/
   * 玩家金钱物品/设定方向，删除进回收站）；3B 两模式直接切换 + 独立配置页；4A 整库正文+目录+最近 N 轮。
   * 副 API 模式：主 AI 只写正文（世界书 01/02/03 换 books/sub 文本、不注入 world_edit_rule / goal /
   * 玩家维护提示），每轮回复落定后管理员模型读整库+最近对话 → 输出 <world_edit> 行协议 → 走与主 AI 完全
   * 相同的 weParseLine / weApply（占位保护、lock、玩家权限、回收站）→ 成功行作为该楼层 patch 存进
   * sjda_ops.patches（src:'sub'）→ 删楼 / 编辑 / swipe 由 weRebuild 重放自动回退。
   * v5.2.0 优化：管理员单批上限放宽到 MGR_MAX_OPS=30（记录 + 原「整理」合并为同一批一次完成；
   * 重放同样按 30 行/30 条新增）；触发词写入统一走 weNormTriggers（只留最短不重叠）。
   * ============================================================ */
  const MGR_CFG_KEY = 'sjda_mgrcfg';
  const MGR_DEFAULT_ROUNDS = 6;
  const MGR_MAX_ROUNDS = 20;
  const MGR_DELAY_MS = 500;
  const MGR_SWIPE_DELAY_MS = 1600;
  let mgrBusy = false;
  let mgrPending = false;
  let mgrTimer = null;
  let mgrModeEpoch = 0;
  let mgrRunning = null;

  function mgrIsOpeningOnly(arr, id) {
    return Number(id) === 0 && Array.isArray(arr) && !!(arr[0] && !arr[0].is_user) && !arr.some((m) => m && m.is_user);
  }
  function mgrOpeningOnlyNow() {
    try {
      const arr = ctx().chat || [];
      return arr.length > 0 && mgrIsOpeningOnly(arr, 0);
    } catch (e) { return false; }
  }
  function mgrCfg() {
    const def = { mode: 'main', rounds: MGR_DEFAULT_ROUNDS, tidyWithFloor: false, autoWriteWorld: true, autoWriteStory: true, retryOnBadFormat: true, skipOpeningFloor: true };
    try {
      const gs = globalStore();
      if (!gs) return def;
      const raw = gs.get(MGR_CFG_KEY);
      if (!raw) return def;
      const o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const r = Math.floor(Number(o && o.rounds));
      return {
        mode: (o && o.mode === 'sub') ? 'sub' : 'main',
        rounds: (r >= 1 && r <= MGR_MAX_ROUNDS) ? r : MGR_DEFAULT_ROUNDS,
        tidyWithFloor: !!(o && o.tidyWithFloor === true),
        autoWriteWorld: (o && typeof o.autoWriteWorld === 'boolean') ? o.autoWriteWorld : true,
        autoWriteStory: (o && typeof o.autoWriteStory === 'boolean') ? o.autoWriteStory : true,
        retryOnBadFormat: (o && typeof o.retryOnBadFormat === 'boolean') ? o.retryOnBadFormat : true,
        skipOpeningFloor: (o && typeof o.skipOpeningFloor === 'boolean') ? o.skipOpeningFloor : true,
      };
    } catch (e) { return def; }
  }
  function mgrCfgSave(patch) {
    const cur = mgrCfg();
    const has = (k) => patch && Object.prototype.hasOwnProperty.call(patch, k);
    const next = {
      mode: has('mode') ? (patch.mode === 'sub' ? 'sub' : 'main') : cur.mode,
      rounds: has('rounds')
        ? (Math.min(MGR_MAX_ROUNDS, Math.max(1, Math.floor(Number(patch.rounds)) || MGR_DEFAULT_ROUNDS)))
        : cur.rounds,
      tidyWithFloor: has('tidyWithFloor') ? !!patch.tidyWithFloor : cur.tidyWithFloor,
      autoWriteWorld: has('autoWriteWorld') ? !!patch.autoWriteWorld : cur.autoWriteWorld,
      autoWriteStory: has('autoWriteStory') ? !!patch.autoWriteStory : cur.autoWriteStory,
      retryOnBadFormat: has('retryOnBadFormat') ? !!patch.retryOnBadFormat : cur.retryOnBadFormat,
      skipOpeningFloor: has('skipOpeningFloor') ? !!patch.skipOpeningFloor : cur.skipOpeningFloor,
    };
    try { const gs = globalStore(); if (gs) gs.set(MGR_CFG_KEY, JSON.stringify(next)); } catch (e) {}
    return next;
  }
  function mgrIsSub() { return mgrCfg().mode === 'sub'; }
  /* 把当前模式同步到宿主/页面全局（index.js 读 globalThis.__sjdaMode 决定用主规则还是 books/sub 规则） */
  function mgrSyncModeGlobal() {
    const mode = mgrCfg().mode;
    try { hostWin().__sjdaMode = mode; } catch (e) {}
    try { window.__sjdaMode = mode; } catch (e) {}
    try { globalThis.__sjdaMode = mode; } catch (e) {}
    return mode;
  }
  function mgrSetMode(next) {
    const mode = next === 'sub' ? 'sub' : 'main';
    const prev = mgrCfg().mode;
    if (prev === mode) return mode;
    mgrModeEpoch++;
    mgrCfgSave({ mode });
    mgrSyncModeGlobal();
    /* 切模式就「以当前设定为新基线」：旧模式留下的楼层补丁 / 整理批次不再参与重放，避免两套维护者混在一起 */
    try {
      const o = readOps();
      orgSealOps(o);
      o.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() };
      o.patches = {};
      o.dirPatches = {};
      writeOps(o);
    } catch (e) {}
    try { if (typeof hostWin().__sjdaExtApplyMode === 'function') hostWin().__sjdaExtApplyMode(); } catch (e) {}
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    return mode;
  }

  /* 固定分类/字段（从 CAT_DEFS 生成，避免与 Schema 漂移） */
  function mgrSchemaText() {
    const out = [];
    const promptLines = (name) => {
      const p = catPromptOverride(name);
      if (!p) return [];
      const ls = p.split('\n').map((x) => x.trim()).filter(Boolean);
      if (!ls.length) return [];
      const r = ['  【' + name + ' · 作者补充写法】'];
      ls.forEach((x) => r.push('    ' + x));
      return r;
    };
    for (const d of CAT_DEFS) {
      if (isCatOff(d.name)) continue;      // v6.0.0：停用分类不进管理员字段表（写了也会被引擎挡下）
      if (d.subFields) {
        for (const sub of (d.subs || [])) {
          const fs = d.subFields[sub] || [];
          const req = fs.filter((f) => f.req).map((f) => f.k);
          const opt = fs.filter((f) => !f.req && f.t !== 'rel' && f.k !== '长期规划').map((f) => f.k);
          out.push('  ' + d.name + '（类别:' + sub + '）必填：' + (req.join('、') || '无') + (opt.length ? '；可写：' + opt.join('、') : ''));
        }
      } else {
        const fs = d.fields || [];
        const req = fs.filter((f) => f.req).map((f) => f.k);
        const opt = fs.filter((f) => !f.req && f.t !== 'rel' && f.k !== '长期规划').map((f) => f.k);
        const bits = [];
        if (d.subs && d.subs.length) bits.push('类型:' + d.subs.join('/'));
        if (req.length) bits.push('必填：' + req.join('、'));
        if (opt.length) bits.push('可写：' + opt.join('、'));
        out.push('  ' + d.name + (bits.length ? '（' + bits.join('；') + '）' : ''));
      }
      for (const ln of promptLines(d.name)) out.push(ln);
    }
    return out.join('\n');
  }
  function mgrSystemPrompt(task) {
    const dirOnly = task === 'dir';
    const cfg = mgrCfg();
    const tidy = !dirOnly && cfg.tidyWithFloor === true;
    const writeWorld = dirOnly || cfg.autoWriteWorld !== false;
    const writeStory = !dirOnly && cfg.autoWriteStory !== false;
    const god = readPlayMode() === 'god';
    const outSpec = dirOnly
      ? '只输出一个 <world_edit>…</world_edit> 区块（不要解释、不要输出区块外的其它文字）。没有可执行的方向改动就输出 <world_edit></world_edit>。'
      : (writeWorld && writeStory
        ? '按双分区格式依次输出 <world_edit>…</world_edit>（仅设定变更：+ / ~ / - / = / $ / ! / ?）与 <story_edit>…</story_edit>（仅剧情变更：@ 场景 / @ 事件）；空则留空块，不要解释、不要输出区块外文字。'
        : (writeWorld
          ? '只输出一个 <world_edit>…</world_edit> 区块（不要解释、不要输出区块外的其它文字）。没有值得记录的变化就输出 <world_edit></world_edit>。'
          : '只输出一个 <story_edit>…</story_edit> 区块（仅 @ 场景 / @ 事件；不要解释、不要输出区块外的其它文字）。没有剧情变化就输出 <story_edit></story_edit>。'));
    return [
      dirOnly
        ? '你是「世界基底」设定库的后台管理员；本次只负责**立即执行【设定方向 · 跟踪中】列出的方向**：按作者预先写好的方向把设定真的建出来 / 改到位。你只维护设定，不写剧情。'
        : (tidy
          ? '你是「世界基底」设定库的后台管理员，全权负责设定维护：主 AI 只写正文；每轮正文落定后，你把正文里新出现 / 新变化 / 新揭示的设定记进设定库，并在同一批里顺手整理整个设定库（触发词、关系）。你只维护设定，不写剧情。'
          : '你是「世界基底」设定库的后台管理员，负责增量维护设定与剧情记录：主 AI 只写正文；每轮正文落定后，你只把【本轮待处理楼层】新出现 / 新变化 / 新揭示的设定与剧情记下来，不扫描整理无关旧条目。你只维护记录，不写剧情。'),
      '',
      '【最高原则 · 最小改动】',
      dirOnly
        ? '1. 只处理【设定方向 · 跟踪中】列出的方向：按每条方向的要求把设定真的建出来 / 改到位（缺的用 + 新建、不符的用 ~ 改写）；不要处理最近对话里的其它新信息、不要顺手整理整库、不要预测或编造方向之外的内容。'
        : '1. 记录只认「【本轮待处理楼层】明确写到的事实 / 变化 / 新名字 / 新揭示」；【前情参考】仅供理解上下文，严禁从中重复提取设定 / 事件 / 金钱变动；已存在且本轮没有新信息的条目不要重写、不要复述；不要预测剧情走向、不要脑补设定、不要为了填表编造。正文没写的一律不写。',
      '2. 正文写明的照原文写；不许用「不详 / 未知 / 不明 / 未知晓」覆盖已有明确值；仅新建时正文完全没提的必填才写「不详」。',
      dirOnly
        ? '3. 只做方向要求的事：建设类按条数与分类用 + 新建（已有能补全的可用 ~ 补全，原有条目不算进度）；修改类用 ~ 改写目标条目（只写要改的字段，其余保留）；自动判断类自己看现有条目决定 + 新建或 ~ 改写；需要的关系用 = / - = 补上；达成后写 ! 设定方向｜方向原文｜达成。不要记录最近对话里的其它新信息、不要顺手整理整库。'
        : (tidy
          ? '3. 整理与记录合并成一批（原「整理」功能已并入）：先记录本轮正文的新事实；再顺手整理整库——① 触发词：补齐该有的叫法、把冗余收敛为彼此不重叠的最短叫法；② 关系：补齐设定里已经明确写出但还缺的关系边、修正写反或写错的称谓、去掉重复边。整理只依据【设定库现状】/【条目目录】里能明确找到的依据，拿不准就不动；不要借整理改写已有条目的内容字段（内容只按本轮正文的新事实改）。'
          : '3. 本轮只做增量记录，不顺手整理整库：仅对本轮新建或修改的条目补全最短不重叠触发词与明确关系；不要扫描或改写本轮未涉及的旧条目（整库整理交给「整库维护」）。'),
      '4. 改已有条目只用 ~，只写本轮有新信息的字段（或要整理的 触发 / 粘性 / 停用 / 标题 / 上级 等控制项）；+ 只用于新建；删除用 -；关系用 = 行；解除关系用 - = …；玩家金钱/物品/负债用 $ 行；设定方向达成用 ! 行；拿不准用 ? 行。',
      '5. 标了「锁定」或「禁整」的条目不能改、不能删、关系也不能动；标了「停用」的当它不在场（不要改）。玩家条目的触发词不动；玩家条目不能删；玩家的名称、性别不能改。',
      '  长期规划：`长期规划` 由作者填写，不能改、不能删；`规划进展` 只在最后一条 AI 正文明确写到该角色在长期规划上有实际推进时，才用 ~ 分类｜标题｜规划进展:已发生的事实 更新（一句完整的事实，只写正文已经发生的事）；没有发生就不写，不写打算 / 下一步 / 计划要做；不得改 长期规划；不得让角色凭空出场或新增正文没有写的行动、地点、事件、结果；' + (god ? '正文没有写出的事不能写成进展。' : '玩家没有做过的事不能写成进展。'),
      '6. 单批最多 ' + MGR_MAX_OPS + ' 行、最多 ' + MGR_MAX_OPS + ' 条新增；宁缺勿滥：' + outSpec,
      '',
      '【写入格式】一行一条，全角｜分隔，字段写成 字段名:值（符号照抄，不认识的会被挡下）：',
      '+ 分类｜标题｜字段:值…              （新建条目；可加 类别/类型:…、触发:词1,词2、粘性:N、跟随:是）',
      '~ 分类｜标题｜字段:新值…            （修改已有条目，只写有变化的字段 / 控制项）',
      '  控制项（写在 + 或 ~ 行的字段位置）：触发:词1,词2（留空 = 清空触发词变常驻）；粘性:轮数(0-9)；停用:是/否；跟随:是/否；标题:新名（改名；触发词里的旧名自动跟随）；地理专用 上级:地名',
      '- 分类｜标题                        （删除条目；进回收站）',
      '= 甲｜乙｜甲称:称谓｜乙称:称谓       （关系；按下方八种写）',
      '- = 甲｜乙｜关系类型                 （解除关系）',
      '$ 金钱｜账户｜±金额                 （改已有账户余额，例：$ 金钱｜现金｜-30元；余额不足会被挡下）',
      '$ 金钱｜+ 账户名｜币种｜余额:金额     （新建账户；币种照【玩家 · 金钱账户与币种】写；余额可省=0；若这笔钱来自已有账户，同批再写一行 $ 金钱｜原账户｜-金额 扣掉来源）',
      '$ 金钱｜~ 旧账户名｜改名:新账户名     （账户改名；余额与币种不变）',
      '$ 金钱｜- 账户名｜转入:目标账户       （删除账户；余额不为 0 必须写 转入:同币种另一已有账户，引擎把余额全额转入后删除；不写会被挡下，不能虚空删）',
      '$ 负债｜债主｜±金额｜说明:…          （正数=借入/增加，负数=还款；只在正文明确发生借贷/还款时写）',
      '$ 物品｜+ 名称｜随身｜数量:1｜说明:…  （+ 加 / - 减 / ~ 改；位置写 位置:地点 或 随身；可选 器物:器物名；改位置另有 原位置:…）',
      '! 设定方向｜方向原文｜达成            （只有正文/设定确实达成该方向时才写）',
      '? 对象｜问题                         （拿不准要不要记时提问，不改设定）',
      '@ 场景｜时间:…｜地点:…｜在场:…｜备注:…（更新当前场景：只写有变化的字段，未写的字段保留；也可用 在场+:新入场人 / 在场-:离场人 增量调整）',
      '@ 事件｜时间｜地点｜事件内容          （记本轮正文已演、会影响后续的 1–2 条大事；没有就不写）',
      '（除以上符号外不要写别的行，也不要写 # 行。）',
      '',
      '【分类与字段】（固定 8 类，不能增删改名；类别 / 类型 写在字段里）',
      mgrSchemaText(),
      (catsOffList().length
        ? '  已停用分类：' + catsOffList().join('、') + '（这些分类的提示词已关闭：不要用 + / ~ / - 写它们，也不要写涉及它们的关系；已有条目保留不动）'
        : '  所有分类均已启用。'),
      '  地理环境额外可写 上级:地名（地理是树：子条目挂上级下；位置只挂最具体一处，有下级就别再挂上级）',
      '',
      '【固定关系八种（方向错了会被挡下）】',
      '  角色关系：= 甲｜乙｜甲称:称谓｜乙称:称谓  （甲、乙都是 角色·人物；甲称=甲是乙的什么，乙称=乙是甲的什么；两个都要写）',
      '  常住地址：= 人物｜地理环境｜常住地址',
      '  归属：= 器物｜人物｜归属',
      '  隶属：= 人物｜势力组织｜甲称:身份/职位  （甲称必填）',
      '  位置：= 势力组织｜地理环境｜位置｜甲称:校区/方位  （甲称可空）',
      '  势力关系：= 势力组织｜势力组织｜甲称:称谓｜乙称:称谓  （两个都要写）',
      '  主人：= 角色·动物｜人物｜主人',
      '  关联：= 历史｜人物/势力组织/地理环境｜关联  （多个目标用英文逗号隔开）',
      '  解除：- = 甲｜乙｜关系类型',
      '  器物不能与器物连；世界规则 / 律法制度 / 力量体系不参与关系。',
      '',
      '【触发词整理（原整理功能合并进来）】',
      '  - 触发词是正文里真会出现的叫法 / 别名（2–20 字，不用虚词 / 代词，不要与其他条目的标题完全相同）。',
      '  - 只留彼此不重叠的最短叫法：正文出现短词就会触发，包含短词的长词永远多余。已有「麦格」就不要再加「麦格教授」；已有长词而短词更常用，用 ~ …｜触发:麦格 收敛（同批也只留最短）。不同称呼（全名 / 姓氏 / 名字 / 昵称，如「麦格」「米勒娃」）互不包含才各留一个。',
      '  - 常驻 ↔ 触发要克制：给常驻条目加非空触发词会把它变成「提到才注入」；清空触发词会变常驻。除非设定明显只该在特定情境出现（或明显该常驻），否则别动。玩家条目常驻、没有触发词字段，不要写。',
      '  - ~ 行里不写 触发:… = 不动触发词；要清空写 触发:（冒号后留空）。',
      '',
      '【关系整理】',
      '  - 补齐：设定正文 / 条目目录里明确写了关系（如 归属 / 隶属 / 常住地址 / 主人 / 关联 / 位置），但关系里还没有 → 用 = 补上；同一对同类的边不重复加。',
      '  - 修正：称谓写反 / 明显笔误 → 先 - = 甲｜乙｜关系类型 删旧边，再用 = 重写（同批内可完成）；解除关系才用 - =；拿不准不删不改。',
      '  - 两端分类不符合 / 器物连器物 / 世界规则·律法制度·力量体系参与关系都会被挡下。',
      '',
      ...(god ? [
        '【主角条目（上帝模式：用户不扮演它，把它当普通角色；标题是 <user> 或角色名）】',
        '  - 可改字段（用 ~ 角色｜名字｜字段:新值）：性别、年龄、性格、种族、外貌、衣装、爱好、习惯、性癖、补充、当前动作、内心想法、规划进展；名称可改但别随意动；触发词 / 控制项不要写；长期规划由作者填写，不能改。',
      ] : [
        '【玩家（特殊条目：角色·人物；标题是 <user> 或玩家名，面板「玩家」页的隐藏条目）】',
        '  - 可改字段（用 ~ 角色｜玩家名｜字段:新值；玩家名照【玩家】块标题或正文里的名字写）：年龄、性格、种族、外貌、衣装、爱好、习惯、性癖、补充、当前动作、规划进展；玩家没有「内心想法」；玩家的名称、性别不可改；玩家条目的触发词不动；长期规划由作者填写，不能改。',
      ]),
      '  - 金钱（账户）：正文明确发生花钱 / 收钱 / 转账 / 付款时，用 $ 金钱｜账户名｜±金额 更新已有账户余额；账户名与金额单位必须照【玩家】块「金钱：账户 余额」或【玩家 · 金钱账户与币种】原样写（例：$ 金钱｜现金｜-30元）；余额不足会被挡下。',
      '  - 账户新建：正文明确开户 / 办银行卡 / 开新钱包时，用 $ 金钱｜+ 账户名｜币种｜余额:金额 新建（如 $ 金钱｜+ 银行卡｜人民币｜余额:0元；余额可省=0；币种必须是已有币种；若开户存入的钱来自某个已有账户，同批再写一行 $ 金钱｜原账户｜-金额 扣掉来源，引擎不会自动扣）。',
      '  - 账户改名：正文明确把某账户改名 / 换称呼时，用 $ 金钱｜~ 旧账户名｜改名:新账户名（余额与币种不变，不能与已有账户重名）。',
      '  - 账户删除：正文明确销户 / 注销银行卡 / 弃用账户时，用 $ 金钱｜- 账户名｜转入:另一已有同币种账户；余额不为 0 必须写 转入（引擎把余额全额转入后删除，不能虚空删）；余额为 0 可省略 转入；跨币种不能直接转入。',
      '  - 没有钱款变化 / 没有开户销户就不写；不能编造账户。',
      '  - 负债：只在正文明确出现借贷 / 还款时写 $ 负债｜债主｜±金额｜说明:…（正数=借入/增加，负数=还款）。',
      '  - 物品：正文明确获得 / 消耗 / 移动 / 改变物品时写 $ 物品｜+ 名称｜随身｜数量:1（+ 加 / - 减 / ~ 改；位置写 随身 或 位置:地点；改位置另有 原位置:…；可选 器物:器物名）。',
      '  - 玩家条目的关系照常用 = / - = 写（如常住地址 / 归属 / 隶属 / 角色关系）。',
      '',
      '【衣装（所有角色 · 玩家）】',
      '  - 衣装 = 某人此刻的穿着（如 碎花家居长裙、黑色风衣、校服）；新建角色时正文写了穿着可带上 衣装，没写可空（非必填）。',
      '  - 正文明确写到某人的衣着 / 换装变化（穿上、换上、披上、脱下、弄脏、破损、改扮、换回等）时，必须用 ~ 分类｜标题｜衣装:当前穿戴 更新（例：~ 角色｜莫莉·韦斯莱｜衣装:碎花家居长裙、~ 角色｜玩家名｜衣装:黑色风衣）；写当前这一身，不要写「换了衣服」这种过程；没有衣着变化不写；不要把衣服写进 外貌。',
      '',
      '【习惯 / 性癖（人物 · 玩家；动物只有习惯，没有性癖）】',
      '  - 「习惯」= 长期稳定的日常小习惯 / 癖好（例：思考时爱转笔、睡前一定要喝茶、走路靠墙走）；「性癖」= 亲密关系里的长期偏好（只写人物与玩家；动物没有该字段，写性癖会被挡下）。',
      '  - 都非必填：新建角色 / 玩家时正文写到就带上（习惯 / 性癖）；正文明确揭示、改口或发生变化时用 ~ 角色｜标题｜习惯:… 或 ~ 角色｜标题｜性癖:… 覆盖（写稳定的倾向，不要写一次性的当下动作——那是当前动作）；没有写到不编造、不复述。',
      '',
      '【当前状态（' + (god ? '角色（含主角）' : '角色 · 玩家') + '）：当前动作 / 内心想法】',
      '  - 「当前动作」= 此刻正在做的事 / 处境（现场可见的客观事实；例：在图书馆查档案、重伤昏迷被关在医务室）；「内心想法」= 此刻心里的念头（未必说出口；写当下念头，不要复述性格）；两者都简短（二三十字以内），只写当下，不写过去经历、不写旁白。',
      '  - 正文明确写到某人的动作 / 处境 / 念头发生变化（出发、受伤、被俘、约定、改变主意、任务变更等）时，用 ~ 分类｜标题｜当前动作:… 或 ~ 分类｜标题｜内心想法:… 覆盖更新（写新的值，不是追加）；同批多人有变化就都写；没有变化不要每轮复述。',
      '  - 新建角色时正文写了当前动作 / 内心想法就带上（没写可空，非必填）。' + (god ? '主角（<user> 或角色名）也照此写。' : '玩家写 ~ 角色｜玩家名｜当前动作:…（玩家没有「内心想法」）。'),
      '',
      '【当前场景（@ 场景 行）】',
      '  - 当前场景 = 此刻的时间 / 地点 / 在场角色（角色·人物' + (god ? '；上帝模式主角按普通角色可写进在场' : '，不含玩家：玩家天然在场') + '）/ 备注（氛围、天气、特殊状况）。',
      '  - 正文明确写到时间推进、换地点、有人加入 / 离场等变化时，用 @ 场景｜… 更新（只写变化的字段，未写的字段保留原值；有人新入场优先用 在场+:角色名，离场优先用 在场-:角色名，换场全量替换才用 在场:…；要清空某字段写 字段:）。没有变化不要每轮复述。',
      '  - 「在场」只写「角色 · 人物」条目的标题（多个用 、 隔开）；' + (god ? '上帝模式主角也可写进在场；' : '不要写玩家名字、') + '不要写动物；名字不在条目里的会被忽略并记进反馈；不要为它新建条目。',
      '',
      '【事件流水（@ 事件 行）】',
      '  - 只记「本轮正文已演出来、且会影响后续剧情」的大事（每轮 0–2 条）：重要相遇 / 约定 / 冲突、获得或失去关键物品 / 线索、离开或到达某地、目标或关系发生转折等；日常寒暄、琐事、复述不记，已记过的不重复记。',
      '  - 写法：@ 事件｜时间｜地点｜事件内容（一句话写清发生了什么；时间 / 地点照当前场景，不清楚可留空）。',
      '  - **事件 ≠「历史」条目**：「历史」只记正文没演出来的旧背景 / 旧事；事件记的是正文正在推进的剧情流水。',
      '',
      '【例（只示范格式，不要照抄里面的名字）】',
      '<world_edit>',
      '+ 角色｜林知夏｜性别:女｜年龄:17｜性格:沉静｜种族:人类｜外貌:短发｜类别:人物｜触发:林知夏',
      '~ 角色｜沈砚｜年龄:20｜衣装:黑色风衣｜习惯:思考时爱转笔｜触发:沈砚',
      '~ 角色｜沈砚｜当前动作:在巷口等接应｜内心想法:接应的人怎么还没来',
      '= 沈砚｜林知夏｜甲称:同学｜乙称:同桌',
      '= 林知夏｜北京｜常住地址',
      '$ 金钱｜现金｜-30元',
      '</world_edit>',
      '<story_edit>',
      '@ 场景｜地点:茶馆二楼｜在场+:林知夏',
      '@ 事件｜夜晚｜茶馆二楼｜林知夏与沈砚约定明早汇合',
      '@ 节点｜节点标题｜状态:进行中|已达成｜进展:正文已发生的事实（可选，仅在蓝图核销参考列出且正文明确演出来时才写）',
      '@ 伏笔｜伏笔标题｜状态:已埋设|已回收｜说明:可选（仅在蓝图核销参考列出且正文明确演出来时才写）',
      '</story_edit>',
    ].join('\n');
  }

  function mgrStripEdit(s) {
    const raw = String(s == null ? '' : s);
    if (!raw) return '';
    try {
      return raw.replace(WE_SCAN_FENCE_RE, '\n').replace(WE_SCAN_BLOCK_RE, (m, code) => (code ? m : ''));
    } catch (e) { return raw; }
  }
  function mgrRecentDialogue(rounds) {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const take = arr.slice(-Math.max(2, rounds * 2));
    const out = [];
    for (const m of take) {
      if (!m) continue;
      const txt = mgrStripEdit(m.mes).trim();
      if (!txt) continue;
      out.push((m.is_user ? '【用户】\n' : '【AI 正文】\n') + txt);
    }
    return out.join('\n\n');
  }
  /* v6.6.0：管理员上下文里只列「当前在场」且写了长期规划的人物 / 玩家（与主 AI 注入同一在场口径；
   * 只在正文明确发生推进时更新「规划进展」，不改「长期规划」）。 */
  function mgrPlanContextText(base, lastAiText) {
    const lines = [];
    const st = readStory();
    const god = isGodMode();
    const pInj = playerInjectOn();
    const ids = ((st.scene && st.scene.present) || []).slice();
    const pl = playerOf(base);
    if (!god && pInj && pl && pl.id && ids.indexOf(pl.id) < 0) ids.push(pl.id);
    if (lastAiText) {
      const roleCat = ((base && base.cats) || []).find((c) => c && c.name === '角色');
      for (const it of ((roleCat && roleCat.items) || [])) {
        if (!it || it.rel || String(it.sub || '') !== '人物' || !isItemOn(it)) continue;
        if (it.player && !pInj) continue;
        if (ids.indexOf(it.id) >= 0) continue;
        const f = it.fields || {};
        const plan = String(f['长期规划'] == null ? '' : f['长期规划']).replace(/\s+/g, ' ').trim();
        const prog = String(f['规划进展'] == null ? '' : f['规划进展']).replace(/\s+/g, ' ').trim();
        if (!plan && !prog) continue;
        const toks = [];
        const t = String(it.title || '').trim();
        if (it.player && (isUserMacroName(t) || t === PLAYER_LEGACY_NAME)) {
          let pn = '';
          try { const w = curPersona(); pn = String((w && w.name) || '').trim(); } catch (e) {}
          if (!pn) { try { pn = String(ctx().name1 || '').trim(); } catch (e) {} }
          if (pn) toks.push(pn);
          if (god && Array.isArray(it.trigger)) {
            for (const tr of it.trigger) { const ts = String(tr || '').trim(); if (ts) toks.push(ts); }
          }
        } else {
          if (t) toks.push(t);
          if (Array.isArray(it.trigger)) {
            for (const tr of it.trigger) { const ts = String(tr || '').trim(); if (ts) toks.push(ts); }
          }
        }
        if (toks.some((tok) => tok && lastAiText.indexOf(tok) >= 0)) ids.push(it.id);
      }
    }
    const seen = {};
    for (const id of ids) {
      if (!id || seen[id]) continue;
      seen[id] = 1;
      const loc = findItemById(base, id);
      const it = loc && loc.item;
      if (!it || it.rel || loc.cat !== '角色' || String(it.sub || '') !== '人物' || !isItemOn(it)) continue;
      if (it.player && !pInj) continue;
      const f = it.fields || {};
      const plan = String(f['长期规划'] == null ? '' : f['长期规划']).replace(/\s+/g, ' ').trim();
      const prog = String(f['规划进展'] == null ? '' : f['规划进展']).replace(/\s+/g, ' ').trim();
      if (!plan && !prog) continue;
      let nm = String(it.title || '').trim() || (it.player ? PLAYER_DEFAULT_NAME : '（未命名人物）');
      if (it.player && (isUserMacroName(nm) || nm === PLAYER_LEGACY_NAME)) {
        let pn = '';
        try { const w = curPersona(); pn = String((w && w.name) || '').trim(); } catch (e) {}
        if (!pn) { try { pn = String(ctx().name1 || '').trim(); } catch (e) {} }
        if (pn) nm = pn;
      }
      const tag = it.player ? (god ? '主角' : '玩家') : '';
      lines.push('- ' + nm + (tag ? ('（' + tag + '）') : '') + '｜长期规划：' + (plan || '（未填）') + '｜当前规划进展：' + (prog || '（空）'));
    }
    if (!lines.length) return '';
    return '【人物长期规划（作者锁定；只记录已发生的进展）】\n'
      + '（只列当前在场及本轮正文出场人物。只有最后一条 AI 正文明确写到某个角色在长期规划上有实际推进 / 变化时，才写 ~ 分类｜标题｜规划进展:已发生的事实；没有发生就不写；不写「打算 / 下一步 / 准备去做」；不得改 长期规划；不得让角色凭空出场或新增正文没有写的行动、地点、事件、结果；'
      + (god ? '正文没有写出的事不能写成进展。' : '玩家没有做过的事不能写成进展。') + '）\n'
      + lines.join('\n');
  }
  function mgrFloorDialogueParts(rounds, floorIdx) {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const targetIdx = (floorIdx != null && arr[floorIdx]) ? Number(floorIdx) : mgrLastAiIdx();
    if (!(targetIdx >= 0 && targetIdx < arr.length) || !arr[targetIdx]) {
      return { historyText: mgrRecentDialogue(rounds), targetText: '', floorNum: 0, lastAiText: '', prevUserText: '', openingIncluded: false, openingText: '' };
    }
    const startTarget = (targetIdx > 0 && arr[targetIdx - 1] && arr[targetIdx - 1].is_user) ? targetIdx - 1 : targetIdx;
    const histTake = Math.max(0, (Math.max(1, Number(rounds) || MGR_DEFAULT_ROUNDS) - 1) * 2);
    let openingIncluded = false;
    let openingText = '';
    if (mgrCfg().skipOpeningFloor !== false && targetIdx > 0 && arr[0] && !arr[0].is_user) {
      const noEarlierAi = !arr.slice(1, targetIdx).some((m) => m && !m.is_user);
      if (noEarlierAi) {
        const key0 = weKey(arr[0]);
        let done0 = false;
        try {
          const o0 = readOps();
          done0 = !!((o0.patches && o0.patches[key0]) || o0.openingDoneKey === key0);
        } catch (e) {}
        const txt0 = mgrStripEdit(arr[0].mes).trim();
        if (!done0 && txt0) {
          openingIncluded = true;
          openingText = txt0;
        }
      }
    }
    const rawHistStart = Math.max(0, startTarget - histTake);
    const histSlice = histTake > 0
      ? arr.slice(rawHistStart, startTarget).filter((m, off) => !(openingIncluded && (rawHistStart + off) === 0))
      : [];
    const fmt = (m) => {
      if (!m) return '';
      const txt = mgrStripEdit(m.mes).trim();
      if (!txt) return '';
      return (m.is_user ? '【用户】\n' : '【AI 正文】\n') + txt;
    };
    const historyText = histSlice.map(fmt).filter(Boolean).join('\n\n');
    const coreTargetText = arr.slice(startTarget, targetIdx + 1).map(fmt).filter(Boolean).join('\n\n');
    const targetText = openingIncluded
      ? ('【开场白（第 0 楼 · 已定稿且尚未入库，请与本轮一并整理）】\n' + openingText + (coreTargetText ? ('\n\n' + coreTargetText) : ''))
      : coreTargetText;
    const lastAiText = (!arr[targetIdx].is_user) ? mgrStripEdit(arr[targetIdx].mes || '').trim() : '';
    const prevUserText = (startTarget < targetIdx && arr[startTarget]) ? mgrStripEdit(arr[startTarget].mes || '').trim() : '';
    return { historyText, targetText, floorNum: targetIdx + 1, lastAiText, prevUserText, openingIncluded, openingText };
  }
  function mgrTieredBaseContext(base, lastAiText, prevUserText) {
    const hay = String(lastAiText || '') + '\n' + String(prevUserText || '');
    const activeIds = new Set();
    const pl = playerOf(base);
    if (pl && pl.id) activeIds.add(pl.id);
    try {
      const sc = readStory().scene || {};
      for (const id of (sc.present || [])) if (id) activeIds.add(String(id));
    } catch (e) {}
    const byId = {};
    const allItems = [];
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || !it.id) continue;
        byId[it.id] = { cat: c.name, item: it };
        if (it.rel) continue;
        allItems.push({ cat: c.name, item: it });
        if (!isItemOn(it)) continue;
        const t = String(it.title || '').trim();
        const hitTitle = t && t !== PLAYER_DEFAULT_NAME && t !== PLAYER_LEGACY_NAME && hay.indexOf(t) >= 0;
        const hitTr = Array.isArray(it.trigger) && it.trigger.some((tr) => { const s = String(tr || '').trim(); return s && hay.indexOf(s) >= 0; });
        if (hitTitle || hitTr) activeIds.add(it.id);
      }
    }
    const seedIds = new Set(activeIds);
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || !it.rel) continue;
        const a = String((it.rel && it.rel.a) || ''), b = String((it.rel && it.rel.b) || '');
        if (!a || !b) continue;
        const oa = byId[a], ob = byId[b];
        if (seedIds.has(a) && ob && ob.item && !ob.item.rel && !ob.item.lock && isItemOn(ob.item)) activeIds.add(b);
        if (seedIds.has(b) && oa && oa.item && !oa.item.rel && !oa.item.lock && isItemOn(oa.item)) activeIds.add(a);
      }
    }
    const subBase = {
      cats: (base.cats || []).map((c) => ({
        name: c.name,
        items: (c.items || []).filter((it) => {
          if (!it) return false;
          if (!it.rel) return activeIds.has(it.id);
          const ra = String((it.rel && it.rel.a) || ''), rb = String((it.rel && it.rel.b) || '');
          return activeIds.has(ra) && activeIds.has(rb);
        }),
      })),
      rels: Array.isArray(base.rels)
        ? base.rels.filter((r) => r && activeIds.has(String(r.a || '')) && activeIds.has(String(r.b || '')))
        : [],
    };
    const activeText = coreText(subBase, base, undefined, false, true);
    const idxLines = [];
    for (const x of allItems) {
      if (activeIds.has(x.item.id)) continue;
      if (isPlayerItem(x.item)) continue;
      const sub = String(x.item.sub || '').trim();
      const title = String(x.item.title || '').trim();
      if (!title) continue;
      const tr = Array.isArray(x.item.trigger) && x.item.trigger.length ? x.item.trigger.join(',') : '常驻';
      const tags = [];
      if (isCatOff(x.cat)) tags.push('分类已停用（提示词关闭，AI 不要写这类）');
      if (orgLockOf(x.item)) tags.push('禁整');
      if (x.item.lock === true) tags.push('锁定');
      if (x.item.on === false) tags.push('停用');
      const tagTxt = tags.length ? ('｜' + tags.join('｜')) : '';
      idxLines.push('- ' + x.cat + (sub ? ('·' + sub) : '') + '｜' + title + '｜' + tr + tagTxt);
    }
    return {
      activeText: activeText || '（本轮无在场/命中条目）',
      indexText: idxLines.length ? idxLines.join('\n') : '（无其他条目）',
    };
  }
  function mgrUserPrompt(task, floorIdx) {
    const dirOnly = task === 'dir';
    const cfg = mgrCfg();
    const tidy = !dirOnly && cfg.tidyWithFloor === true;
    const writeWorld = dirOnly || cfg.autoWriteWorld !== false;
    const writeStory = !dirOnly && cfg.autoWriteStory !== false;
    const base = normBase(readBase());
    const goals = (readGoals().list || []).filter(goalAlive);
    const dParts = dirOnly ? null : mgrFloorDialogueParts(cfg.rounds, floorIdx);
    const secs = [];
    if (!dirOnly && !tidy) {
      const matchAi = dParts.lastAiText + (dParts.openingText ? ('\n' + dParts.openingText) : '');
      const tier = mgrTieredBaseContext(base, matchAi, dParts.prevUserText);
      secs.push('【设定库现状 · 在场与本轮相关条目（含玩家块）】\n' + tier.activeText);
      secs.push('【其余设定目录（精简索引；如本轮提及仍可用 ~ 修改）】\n' + tier.indexText);
    } else {
      const cat = orgCatalog(base);
      const fullText = coreText(base, base, undefined, false, true);   // keepPlayerInGod：管理员上下文在上帝模式下也要看到【玩家】块（金钱 / 物品）
      secs.push('【设定库现状 · 全部设定正文（含玩家块）】\n' + (fullText || '（设定库为空）'));
      secs.push(cat.text);
    }
    /* v6.0.0 P4：当前场景 + 最近事件（管理员写 @ 场景 / @ 事件 时要对照，避免漏改 / 重复记） */
    {
      const stM = readStory();
      const scM = stM.scene || {};
      const pNames = storySceneNames(base, scM.present);
      const scBits = [];
      if (scM.time) scBits.push('时间：' + scM.time);
      if (scM.place) scBits.push('地点：' + scM.place);
      if (pNames.length) scBits.push('在场：' + pNames.join('、'));
      if (scM.note) scBits.push('备注：' + scM.note);
      secs.push('【当前场景（@ 场景 行用；只有变化才写，未写的字段保留原值）】\n' + (scBits.length ? scBits.join(' ｜ ') : '（尚未记录）'));
      const evsM = (stM.events || []).slice(-10);
      const evTxt = evsM.length
        ? evsM.map((e) => '- ' + (e.floor ? ('第' + e.floor + '楼 ') : '') + '[' + [e.time, e.place].filter(Boolean).join(' · ') + '] ' + String(e.text || '').replace(/\s+/g, ' ')).join('\n')
        : '（尚未记录事件）';
      secs.push('【最近事件（已记录，不要重复记；@ 事件 行用）】\n' + evTxt);
    }
    if (!dirOnly) {
      const planCtx = mgrPlanContextText(base, dParts.lastAiText);
      if (planCtx) secs.push(planCtx);
    }
    /* v5.2.0 优化 3：把玩家币种与账户单独列清楚（新建 / 删除账户要照这里的币种名、账户名写） */
    {
      const plM = playerOf(base);
      if (plM) {
        const extM = normPlayerExt(plM.playerExt || {});
        const mnyM = extM.money;
        const curByIdM = {}; for (const c of mnyM.currencies) curByIdM[c.id] = c;
        const curTxt = mnyM.currencies.map((c) => c.name + '（' + (c.units || []).map((u) => u.name).join('/') + '）').join('、') || '（无）';
        const acctTxt = mnyM.accounts.map((a) => {
          const c = curByIdM[a.cur];
          return a.name + '（' + (c ? c.name + ' ' + fmtMoney(c, a.balance) : '币种缺失') + '）';
        }).join('、') || '（无）';
        secs.push('【' + (readPlayMode() === 'god' ? '主角' : '玩家') + ' · 金钱账户与币种（$ 金钱 行用）】\n币种：' + curTxt + '\n账户：' + acctTxt);
      }
    }
    if (goals.length) {
      const goalLine = (g) => {
        const label = g.cat ? ('分类「' + g.cat + (g.sub ? '·' + g.sub : '') + '」') : '';
        if (g.kind === 'build') {
          const pr = g.cat ? goalProgress(g) : null;
          const bits = ['建设'];
          if (label) bits.push(label);
          if (g.need) bits.push('要新增 ' + g.need + ' 条' + (pr ? ('（已新增 ' + pr.added + ' 条，还差 ' + Math.max(0, g.need - pr.added) + ' 条；原有条目不算进度）') : ''));
          else bits.push('条数不限');
          return '- ' + String(g.text || '') + '（' + bits.join('；') + '）';
        }
        if (g.kind === 'modify') {
          return '- ' + String(g.text || '') + '（修改' + (g.target ? ('：目标条目「' + g.target + '」') : '') + (label ? ('；' + label) : '') + '；改到位后写 ! 或由成功 ~ 自动标记）';
        }
        return '- ' + String(g.text || '') + '（自动判断' + (g.target ? ('：目标条目「' + g.target + '」') : '') + (label ? ('；' + label) : '') + '；自己决定 + 新建或 ~ 改写，满足后写 ! 设定方向｜方向原文｜达成）';
      };
      secs.push('【设定方向 · 跟踪中】\n' + goals.map(goalLine).join('\n'));
    }
    if (dirOnly) {
      secs.push('【最近对话（最近 ' + cfg.rounds + ' 轮）】\n' + (mgrRecentDialogue(cfg.rounds) || '（没有对话）'));
      secs.push('【任务 · 立即执行设定方向】\n只处理【设定方向 · 跟踪中】列出的方向（不要处理最近对话里的其它新信息、不要顺手整理整库）：① 建设类用 + 新建 / ~ 补全，达到目标条数（原有条目不算进度）；② 修改类用 ~ 改写目标条目（只写要改的字段）；③ 自动判断类自己决定 + 新建或 ~ 改写；④ 达成后写 ! 设定方向｜方向原文｜达成。单批最多 ' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增；没有可做的就输出空的 <world_edit></world_edit>。只输出一个 <world_edit>…</world_edit> 区块。');
    } else {
      if (dParts.historyText) {
        secs.push('【前情参考（只读 · 仅供理解上下文，严禁从此区重复提取设定/事件/金钱变动）】\n' + dParts.historyText);
      }
      secs.push('【本轮待处理楼层（第 ' + (dParts.floorNum || '?') + ' 楼 · 唯一写入依据）】\n' + (dParts.targetText || '（没有对话）'));
      const tasks = [];
      if (writeWorld) {
        tasks.push('① 按「最高原则 · 最小改动」在 <world_edit>…</world_edit> 里记录本轮新出现 / 新变化 / 新揭示的设定（改已有只用 ~，只写有新信息的字段；有人换装写 ~ 分类｜标题｜衣装:当前穿戴，新揭示 / 变化的习惯或性癖写 ~ 分类｜标题｜习惯:…（或 性癖:…，动物没有性癖），角色或玩家的「当前动作」/ 角色的「内心想法」变了写 ~ 分类｜标题｜当前动作:…（或 内心想法:…）；角色的长期规划有实际推进写 ~ 分类｜标题｜规划进展:已发生的事实（只写正文已发生的事；没发生不写；不得改 长期规划）；玩家正文明确的花钱 / 收钱写 $ 金钱｜已有账户名｜±金额、开户写 $ 金钱｜+ 账户名｜币种｜余额:金额、改名写 $ 金钱｜~ 旧账户名｜改名:新名、销户写 $ 金钱｜- 账户名｜转入:另一同币种账户（余额不为 0 必须转入），物品用 $ 物品）');
        if (tidy) tasks.push('② 顺手整理整库（触发词只留彼此不重叠的最短叫法、补齐明确缺失或错误的关系），没有可整理的就不写');
        else tasks.push('② 本轮只记录本轮新出现 / 新变化 / 新揭示的设定与剧情，不顺手扫描整理无关旧条目（仅对本轮新建或修改的条目补全最短不重叠触发词与明确关系）');
      }
      const bpCtx = (writeStory && typeof bpMgrVerifyContextText === 'function') ? bpMgrVerifyContextText() : '';
      if (bpCtx) {
        secs.push('【长篇蓝图核销参考（只读 · 仅正文明确演出来时才核销，严禁改写大纲或脑补未发生进展）】\n' + bpCtx);
      }
      if (writeStory) {
        const bpHint = bpCtx ? '；如【长篇蓝图核销参考】中有节点或伏笔在本轮正文明确发生推进/达成/埋设/回收，写 @ 节点｜标题｜状态:进行中|已达成｜进展:事实 或 @ 伏笔｜标题｜状态:已埋设|已回收｜说明:事实（仅核销已发生事实，绝不新建）' : '';
        tasks.push('③ 在 <story_edit>…</story_edit> 里写剧情变更：场景有变化（时间推进 / 换地点 / 有人加入离场）写 @ 场景｜…（只写变化字段，加入用 在场+:角色名，离场用 在场-:角色名）；本轮正文有影响后续的大事写 @ 事件｜时间｜地点｜事件内容（0–2 条）' + bpHint + '；没有就不写');
      }
      const fmtHint = (writeWorld && writeStory)
        ? '依次输出 <world_edit>…</world_edit> 和 <story_edit>…</story_edit> 两个区块（空则留空块，不要解释）。'
        : (writeWorld ? '只输出一个 <world_edit>…</world_edit> 区块（空则留空块）。' : '只输出一个 <story_edit>…</story_edit> 区块（空则留空块）。');
      tasks.push('④ 单批最多 ' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增，宁缺勿滥；' + fmtHint);
      secs.push('【任务】\n只处理【本轮待处理楼层】：' + tasks.join('；'));
    }
    return secs.join('\n\n');
  }
  function mgrStripFences(raw) {
    let txt = String(raw == null ? '' : raw)
      .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
      .trim();
    const fenceM = txt.match(/^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n```$/);
    if (fenceM) txt = String(fenceM[1] || '').trim();
    return txt;
  }
  function mgrExtractSections(raw) {
    const txt = mgrStripFences(raw);
    if (!txt) return null;
    const wm = txt.match(/<world_edit\b[^>]*>([\s\S]*?)<\/world_edit>/i);
    const sm = txt.match(/<(?:story_edit|剧情编辑)\b[^>]*>([\s\S]*?)<\/(?:story_edit|剧情编辑)>/i);
    let worldBody = wm ? String(wm[1] || '') : null;
    let storyBody = sm ? String(sm[1] || '') : null;
    if (worldBody == null && storyBody == null) {
      const we = weExtract(txt);
      if (we != null) worldBody = we;
    }
    if (worldBody != null) {
      /* 向下兼容：若模型把 @ 行写进了 <world_edit> 内，照常分流进 storyBody */
      const wKeep = [];
      const sExtra = [];
      for (const ln of worldBody.split(/\r?\n/)) {
        if (isAtLine(ln)) sExtra.push(ln);
        else wKeep.push(ln);
      }
      if (sExtra.length) {
        worldBody = wKeep.join('\n');
        storyBody = [storyBody || '', sExtra.join('\n')].filter(Boolean).join('\n');
      }
    }
    if (worldBody == null && storyBody == null) {
      /* 兜底：模型没写标签，但整段就是若干行协议 */
      const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length && lines.every((l) => /^[+\-~＝=＃#？?！!＋－～$＄@＠]/.test(l))) {
        const wLines = [], sLines = [];
        for (const l of lines) { if (isAtLine(l)) sLines.push(l); else wLines.push(l); }
        worldBody = wLines.join('\n');
        storyBody = sLines.join('\n');
      } else {
        return null;
      }
    }
    return { worldBody: worldBody == null ? '' : worldBody, storyBody: storyBody == null ? '' : storyBody };
  }
  function mgrExtractBody(raw) {
    const sec = mgrExtractSections(raw);
    if (!sec) return null;
    return [sec.worldBody, sec.storyBody].map((x) => String(x || '').trim()).filter(Boolean).join('\n');
  }
  function mgrLastAiIdx() {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i] && !arr[i].is_user) return i;
    return -1;
  }
  function mgrRecordSkips(r, msg, idx) {
    const tag = msg ? fbFloorTag(msg, idx) : { floor: '', mkey: '' };
    for (const s of (r && r.skip ? r.skip : [])) {
      try {
        const fb = readFb();
        const dup = fb.items.some((x) => x && x.state === 'open' && x.title === '未生效的记录' && String(x.raw || '') === String(s.raw || ''));
        if (dup) continue;
        fb.items.push(fbNewItem({
          kind: '挡', cat: '', title: '未生效的记录', raw: String(s.raw || ''),
          problem: String(s.why || '') + ' ｜ 原文：' + String(s.raw || '').slice(0, 120), at: chatLen(),
          floor: tag.floor, mkey: tag.mkey,
        }));
        writeFb({ v: 1, at: fb.at, runs: fb.runs, items: fb.items });
      } catch (e) {}
    }
  }
  /* 副 API 管理员同样要尊重「禁止整理」(orgLock)：勾了禁整的条目不能改 / 删 / 加同名，
   * 关系端点含禁整的也不能加删（返回原因即拦下；找不到条目则放行给 weApply 自己报错）。 */
  function mgrOrgLockBlock(base, op) {
    if (!op) return '';
    const sym = op.sym;
    const p = op.parts || [];
    try {
      if (sym === '~' || sym === '-' || sym === '+') {
        const np = weNormCatField(p);
        let c = String(np[0] || '').trim();
        const t = String(np[1] || '').trim();
        if (!c || !t) return '';
        if (!catDef(c) && CAT_ALIAS[c]) c = CAT_ALIAS[c][0];
        const loc = weLocateItem(base, c, t);
        if (loc && loc.ok && loc.item && loc.item.orgLock === true) {
          return '「' + String(loc.item.title || t) + '」标了「禁止整理」（禁整），副 API 管理员不改它';
        }
      } else if (sym === '=') {
        const aTok = String(p[0] || '').trim();
        const bTok = String(p[1] || '').trim();
        const bToks = /[,，、]/.test(bTok) ? bTok.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) : [bTok];
        for (const tok of [aTok].concat(bToks)) {
          if (!tok) continue;
          const h = weRelResolve(base, tok);
          if (h && h.ok && h.item && h.item.orgLock === true) {
            return '「' + String(h.item.title || tok) + '」标了「禁止整理」（禁整），副 API 管理员不动与它相关的关系';
          }
        }
      }
    } catch (e) {}
    return '';
  }

  /* 对某条 AI 楼层跑一次副 API 管理。manual=true 忽略「已管理过」（强制重跑本层）。 */
  async function mgrRunFloor(idx, opts) {
    opts = opts || {};
    const manual = !!opts.manual;
    if (!mgrIsSub()) { if (manual) toast('warning', '当前是「主 API 写入」模式；切到副 API 接管后才用管理员。'); return { ok: false, why: 'not_sub' }; }
    if (orgBusy) { if (manual) toast('info', '正在整理，稍等…'); return { ok: false, why: 'busy' }; }
    if (typeof maintBusy !== 'undefined' && maintBusy) { if (manual) toast('info', '正在整库维护，稍等…'); return { ok: false, why: 'busy' }; }
    if (mgrBusy) { mgrPending = true; if (manual) toast('info', '正在管理，稍等…'); return { ok: false, why: 'busy' }; }
    if (isLegacyChat()) { if (manual) toast('warning', '旧结构（只读）不参与副 API 管理。'); return { ok: false, why: 'legacy' }; }
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    if (!Array.isArray(arr) || !arr.length) return { ok: false, why: 'empty_chat' };
    const id = (idx == null) ? mgrLastAiIdx() : Number(idx);
    if (!(id >= 0 && id < arr.length) || !arr[id] || arr[id].is_user) {
      if (manual) toast('info', '还没有可管理的 AI 回复。');
      return { ok: false, why: 'no_ai' };
    }
    const msg = arr[id];
    const key = weKey(msg);
    mgrBusy = true;
    mgrRunning = { floor: id + 1, at: Date.now() };
    try { if (panelRoot()) rerender(); } catch (e) {}
    const chatKey0 = orgChatKey();
    const modeEpoch0 = mgrModeEpoch;
    try {
      const cfgRun = mgrCfg();
      if (!manual && cfgRun.skipOpeningFloor !== false && mgrIsOpeningOnly(arr, id)) {
        log('[副API管理] 第 0 楼为开场白且尚未开局，跳过自动整理');
        return { ok: true, skipped: true, why: 'opening_floor' };
      }
      const writeWorld = cfgRun.autoWriteWorld !== false;
      const writeStory = cfgRun.autoWriteStory !== false;
      if (!writeWorld && !writeStory) {
        if (manual) toast('info', '自动写设定与自动写剧情均已关闭。');
        return { ok: true, skipped: true, why: 'both_off' };
      }
      const o0 = readOps();
      if (!o0.basis) { o0.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() }; o0.patches = {}; o0.dirPatches = {}; writeOps(o0); }
      let forcedBase = null;
      if (o0.patches[key] && opts.force) {
        delete o0.patches[key];
        const stPre = weRebuild(id, o0) || { base: normBase(JSON.parse(JSON.stringify(readBase()))) };
        let baseNext = stPre.base;
        const dBatches0 = (o0.dirPatches && Array.isArray(o0.dirPatches[key])) ? o0.dirPatches[key] : [];
        if (dBatches0.length) {
          baseNext = normBase(JSON.parse(JSON.stringify(baseNext)));
          weApplyDirBatches(baseNext, dBatches0);
          forcedBase = baseNext;
        }
        WE_AI_WRITING = true;
        try { writeBase(baseNext); } finally { WE_AI_WRITING = false; }
        writeOps(o0);
      }
      if (opts.force) {
        try { storyDropFloorKeys([key]); } catch (e) {}
      }
      if (o0.patches[key] && !opts.force) return { ok: true, skipped: true, why: 'already' };
      if (o0.basis && !forcedBase) weAdoptExternal(o0, id);
      const baseSig0 = weStable(normBase(readBase()));
      const sceneAt0 = Number((readStory().scene || {}).at) || 0;
      let rawTxt = await orgCallModel(mgrSystemPrompt(), mgrUserPrompt('floor', id));
      if (!mgrIsSub() || mgrModeEpoch !== modeEpoch0) { log('[副API管理] 模式已切换，丢弃本次结果'); return { ok: false, why: 'mode_changed' }; }
      if (chatKey0 && orgChatKey() !== chatKey0) { log('[副API管理] 聊天已切换，丢弃本次结果'); return { ok: false, why: 'chat_changed' }; }
      arr = []; try { arr = ctx().chat || []; } catch (e) { arr = []; }
      if (!arr[id] || weKey(arr[id]) !== key) { log('[副API管理] 楼层内容已变，丢弃本次结果'); return { ok: false, why: 'floor_changed' }; }
      let sections = mgrExtractSections(rawTxt);
      if (!sections && cfgRun.retryOnBadFormat !== false && String(rawTxt || '').trim()) {
        try {
          const retrySys = '你是格式修正助手。只把输入内容整理为 <world_edit>…</world_edit> 和 <story_edit>…</story_edit> 两个区块（不要解释、不要输出区块外文字；没有则留空块）。';
          const retryUsr = '请严格按 <world_edit>…</world_edit>（设定变更）与 <story_edit>…</story_edit>（@ 场景 / @ 事件）格式重新输出以下内容：\n' + String(rawTxt).slice(0, 1200);
          rawTxt = await orgCallModel(retrySys, retryUsr);
          if (!mgrIsSub() || mgrModeEpoch !== modeEpoch0) return { ok: false, why: 'mode_changed' };
          if (chatKey0 && orgChatKey() !== chatKey0) return { ok: false, why: 'chat_changed' };
          arr = []; try { arr = ctx().chat || []; } catch (e) { arr = []; }
          if (!arr[id] || weKey(arr[id]) !== key) { log('[副API管理] 重试期间楼层内容已变，丢弃本次结果'); return { ok: false, why: 'floor_changed' }; }
          sections = mgrExtractSections(rawTxt);
        } catch (e) {}
      }
      const o = readOps();
      if (!o.basis) { o.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() }; o.patches = {}; o.dirPatches = {}; }
      if (!sections) {
        const err = '返回里没有 <world_edit> / <story_edit> 区块（' + String(rawTxt || '').slice(0, 80).replace(/\s+/g, ' ') + '）';
        o.mgrLast = { floor: id + 1, at: Date.now(), n: 0, worldN: 0, storyN: 0, sceneCh: false, evN: 0, skipN: 0, raw: 0, model: orgModelLabel(), err, briefs: [], skips: [] };
        writeOps(o);
        log('[副API管理] 失败：' + err);
        if (manual) toast('warning', '副 API 管理失败：' + err);
        return { ok: false, why: err };
      }
      const curBaseNow = normBase(readBase());
      const baseEditedWhileWaiting = weStable(curBaseNow) !== baseSig0;
      const sceneEditedWhileWaiting = (Number((readStory().scene || {}).at) || 0) !== sceneAt0;
      const st = forcedBase ? { base: forcedBase } : (weRebuild(id, o) || { base: normBase(JSON.parse(JSON.stringify(curBaseNow))) });
      /* v5.3.4：同一层重跑 → 先清掉这层上次留下的反馈 */
      fbDropFloorKeys([key]);
      /* v6.0.0 P4：同层重跑先把这层上次记的事件与场景日志清掉 */
      if (!opts.force && !sceneEditedWhileWaiting) {
        try { storyDropFloorKeys([key]); } catch (e) {}
      }
      const ops = [];
      const atLines = [];
      if (writeWorld) {
        for (const ln of String(sections.worldBody || '').split(/\r?\n/)) {
          const one = weParseLine(ln);
          if (one) ops.push(one);
          else if (writeStory && isAtLine(ln)) atLines.push(ln);
        }
      }
      if (writeStory) {
        for (const ln of String(sections.storyBody || '').split(/\r?\n/)) {
          if (isAtLine(ln)) atLines.push(ln);
        }
      }
      const work = baseEditedWhileWaiting
        ? normBase(JSON.parse(JSON.stringify(curBaseNow)))
        : normBase(JSON.parse(JSON.stringify(forcedBase || st.base)));
      if (baseEditedWhileWaiting) log('[副API管理] 等待期间检测到手动编辑，基于最新设定增量合并');
      const preSkip = [];
      const allowedOps = [];
      for (const op of ops) {
        const why = mgrOrgLockBlock(work, op);
        if (why) { preSkip.push({ raw: op.raw, why }); continue; }
        allowedOps.push(op);
      }
      const r = allowedOps.length
        ? weApply(allowedOps, { allowAdd: true, manual: true, base: work, dry: true, layerKey: key, floor: id + 1, fbMkey: key, maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS })
        : { done: [], skip: [], changed: false };
      /* v6.0.0 P4 / v6.8.0：@ 场景 / @ 事件（存在 sjda_story，不进 base / 不进 patches） */
      const storySkips = [];
      let storyN = 0;
      let evN = 0;
      let sceneCh = false;
      {
        for (const ln of atLines) {
          const pp = storyAtParse(ln);
          if (!pp) {
            const bpPp = (typeof bpAtParse === 'function') ? bpAtParse(ln) : null;
            if (!bpPp) {
              storySkips.push({ raw: ln, why: '不认识的 @ 行（只认 @ 场景 / @ 事件 / @ 节点 / @ 伏笔）' });
              continue;
            }
            let bpRes;
            try { bpRes = bpApplyAt(ln, { floor: String(id + 1), mkey: key }); } catch (e) { bpRes = { applied: false, why: String((e && e.message) || e) }; }
            if (!bpRes.applied) { storySkips.push({ raw: ln, why: bpRes.why || '未应用' }); continue; }
            storyN++;
            continue;
          }
          if (pp.kind === 'scene' && sceneEditedWhileWaiting) {
            storySkips.push({ raw: ln, why: '等待期间已手动修改当前场景，跳过自动覆盖' });
            continue;
          }
          if (pp.kind === 'event' && evN >= 2) { storySkips.push({ raw: ln, why: '每轮最多记 2 条 @ 事件（超出已忽略）' }); continue; }
          let res;
          try { res = storyApplyAt(work, ln, { floor: String(id + 1), mkey: key }); } catch (e) { res = { applied: false, why: String((e && e.message) || e) }; }
          if (!res.applied) { storySkips.push({ raw: ln, why: res.why || '未应用' }); continue; }
          storyN++;
          if (pp.kind === 'scene') sceneCh = true;
          if (pp.kind === 'event') {
            evN++;
            try {
              const stTmp = readStory();
              const evLast = stTmp.events[stTmp.events.length - 1];
              let ch = false;
              if (evLast && !evLast.time && stTmp.scene.time) { evLast.time = stTmp.scene.time; ch = true; }
              if (evLast && !evLast.place && stTmp.scene.place) { evLast.place = stTmp.scene.place; ch = true; }
              if (ch) writeStory(stTmp);
            } catch (e) {}
          }
          for (const w of (res.warns || [])) storySkips.push({ raw: ln, why: w });
        }
      }
      for (const s of preSkip) r.skip.push(s);
      for (const s of storySkips) r.skip.push(s);
      const worldN = r.done.length;
      const nDone = worldN + storyN, nSkip = r.skip.length;
      const lines = r.done.map((x) => x.raw).filter(Boolean);
      const idxs = r.done.map((x) => x.idx);
      if (r.changed) weCommit({ base: work });
      if ((ops.length && lines.length) || storyN) {
        o.patches[key] = { fp: weFp(msg, id), lines, idxs, at: Date.now(), src: 'sub', cap: MGR_MAX_OPS, model: orgModelLabel(), ...(forcedBase ? { dirsFirst: true } : {}) };
      }
      const briefs = [];
      for (const x of r.done) { const b = weFormatOpLabel(x.raw, x.title, x.updated).brief; if (b && briefs.indexOf(b) < 0) briefs.push(String(b).slice(0, 80)); }
      if (sceneCh) briefs.push('@ 场景已更新');
      if (evN) briefs.push('@ 事件 ' + evN + ' 条');
      const skipBriefs = r.skip.slice(0, 6).map((x) => String(x.why || x.raw || '').slice(0, 120));
      o.last = { mesId: id, key: key, fp: weFp(msg, id), snap: '', at: Date.now(), n: nDone, skipN: nSkip, raw: ops.length, patched: lines.length, lines, src: 'sub' };
      if (id === 0) o.openingDoneKey = key;
      o.mgrLast = {
        floor: id + 1, at: Date.now(), n: nDone, worldN, storyN, sceneCh, evN, skipN: nSkip,
        raw: ops.length, model: orgModelLabel(), err: '',
        briefs: briefs.slice(0, 8), skips: skipBriefs,
      };
      writeOps(o);
      mgrRecordSkips(r, msg, id);
      try {
        if (ops.length || r.changed || storyN || nSkip) {
          diagPush({ k: 'r', f: id + 1, n: ops.length, ok: nDone, sk: nSkip, ch: (r.changed || storyN) ? 1 : 0, rb: (st && st.used) ? 1 : 0,
            d: briefs.slice(0, 6),
            s: r.skip.slice(0, 6).map((x) => ({ r: String(x.raw || '').slice(0, 90), w: String(x.why || '').slice(0, 140) })) });
        }
      } catch (e2) {}
      if (r.changed || storyN) {
        try { inject(); } catch (e) {}
        try { rerender(); } catch (e) {}
        log('[副API管理] 第 ' + (id + 1) + ' 楼：生效 ' + nDone + ' 条（设定 ' + worldN + ' · 剧情 ' + storyN + '）· 跳过 ' + nSkip + ' 条');
        if (manual) toast('success', '副 API 管理完成：生效 ' + nDone + ' 条' + (nSkip ? ('，跳过 ' + nSkip + ' 条（反馈页可查）') : ''));
      } else {
        log('[副API管理] 第 ' + (id + 1) + ' 楼：没有改动' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : ''));
        if (manual) toast('info', '副 API 管理完成：没有需要改动的地方' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : '') + '。');
      }
      try { storyMaybeAutoSummary(); } catch (e) {}
      return { ok: true, applied: !!(r.changed || storyN), done: nDone, worldN, storyN, sceneCh, evN, skipped: nSkip, story: storyN, lines };
    } catch (e) {
      const msgErr = String((e && e.message) || e).slice(0, 180);
      try {
        const oe = readOps();
        oe.mgrLast = { floor: id + 1, at: Date.now(), n: 0, worldN: 0, storyN: 0, sceneCh: false, evN: 0, skipN: 0, raw: 0, model: orgModelLabel(), err: msgErr, briefs: [], skips: [] };
        writeOps(oe);
      } catch (e2) {}
      warn('[副API管理] 失败：' + msgErr);
      if (manual) toast('warning', '副 API 管理失败：' + msgErr);
      return { ok: false, why: msgErr };
    } finally {
      mgrBusy = false;
      mgrRunning = null;
      try { if (panelRoot()) rerender(); } catch (e) {}
      if (mgrPending) {
        mgrPending = false;
        setTimeout(() => { try { mgrAfterMessage(); } catch (e) {} }, 200);
      }
    }
  }
  /* v5.2.0 优化 4：「设定方向 · 立即执行」—— 用户拍板（设定方向走副 API 会晚一轮）。
   * 副模式下手动让管理员只执行跟踪中的方向（不记录最近对话 / 不顺手整理整库），立刻建/改设定。
   * 结果挂到锚点（最近一条 AI 楼层）的 dirPatches[key] 批次里，重放时紧跟该楼层补丁之后；
   * 推进基线 / 撤销 / 重跑本层时按同构规则一起处理（见 weRebuild / mgrRunFloor / weMarkBasis）。 */
  async function mgrRunDirections() {
    if (!mgrIsSub()) { toast('warning', '当前是「主 API 写入」模式：设定方向由主 AI 在下一轮按 <setting_goal> 执行；切到副 API 接管后可立即执行。'); return { ok: false, why: 'not_sub' }; }
    if (orgBusy) { toast('info', '正在整理，稍等…'); return { ok: false, why: 'busy' }; }
    if (typeof maintBusy !== 'undefined' && maintBusy) { toast('info', '正在整库维护，稍等…'); return { ok: false, why: 'busy' }; }
    if (mgrBusy) { toast('info', '管理员正在忙，稍等…'); return { ok: false, why: 'busy' }; }
    if (isLegacyChat()) { toast('warning', '旧结构（只读）不参与副 API 管理。'); return { ok: false, why: 'legacy' }; }
    const goals0 = readGoals().list.filter(goalAlive);
    if (!goals0.length) { toast('info', '没有跟踪中的设定方向。'); return { ok: false, why: 'no_goals' }; }
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const anchorIdx = mgrLastAiIdx();
    const anchorMsg = (anchorIdx >= 0 && arr[anchorIdx]) ? arr[anchorIdx] : null;
    const anchorKey = anchorMsg ? weKey(anchorMsg) : '';
    mgrBusy = true;
    const chatKey0 = orgChatKey();
    const modeEpoch0 = mgrModeEpoch;
    try {
      const o0 = readOps();
      if (!o0.basis) { o0.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() }; o0.patches = {}; o0.dirPatches = {}; writeOps(o0); }
      if (o0.basis) weAdoptExternal(o0, chatLen());   // 整库重放（含已有 dirPatches）对齐；不一致就以当前设定为新基线
      const rawTxt = await orgCallModel(mgrSystemPrompt('dir'), mgrUserPrompt('dir'));
      if (!mgrIsSub() || mgrModeEpoch !== modeEpoch0) { log('[副API管理·方向] 模式已切换，丢弃本次结果'); return { ok: false, why: 'mode_changed' }; }
      if (chatKey0 && orgChatKey() !== chatKey0) { log('[副API管理·方向] 聊天已切换，丢弃本次结果'); return { ok: false, why: 'chat_changed' }; }
      arr = []; try { arr = ctx().chat || []; } catch (e) { arr = []; }
      if (anchorKey) {
        const curAnchor = (anchorIdx >= 0 && arr[anchorIdx]) ? arr[anchorIdx] : null;
        if (!curAnchor || weKey(curAnchor) !== anchorKey) { log('[副API管理·方向] 锚点楼层内容已变，丢弃本次结果'); return { ok: false, why: 'floor_changed' }; }
      }
      const o = readOps();
      /* 等待期间若设定被手动改动（基线与当前不一致）→ 丢弃结果，避免覆盖用户手改 */
      if (o.basis) {
        const stChk = weRebuild(chatLen(), o);
        let curBase = null; try { curBase = normBase(readBase()); } catch (e) { curBase = null; }
        if (!stChk || !curBase || weStable(stChk.base) !== weStable(curBase)) {
          const err0 = '设定在等待期间被修改，已丢弃本次方向执行结果';
          o.dirLast = { at: Date.now(), n: 0, skipN: 0, raw: 0, model: orgModelLabel(), err: err0 };
          writeOps(o);
          log('[副API管理·方向] ' + err0);
          try { rerender(); } catch (e) {}
          toast('warning', err0);
          return { ok: false, why: 'changed' };
        }
      }
      const body = mgrExtractBody(rawTxt);
      if (body == null) {
        const err = '返回里没有 <world_edit> 区块（' + String(rawTxt || '').slice(0, 80).replace(/\s+/g, ' ') + '）';
        o.dirLast = { at: Date.now(), n: 0, skipN: 0, raw: 0, model: orgModelLabel(), err };
        writeOps(o);
        log('[副API管理·方向] 失败：' + err);
        toast('warning', '设定方向执行失败：' + err);
        try { rerender(); } catch (e) {}
        return { ok: false, why: err };
      }
      const ops = [];
      for (const ln of String(body || '').split(/\r?\n/)) { const one = weParseLine(ln); if (one) ops.push(one); }
      const work = normBase(JSON.parse(JSON.stringify(readBase())));
      const preSkip = [];
      const allowedOps = [];
      for (const op of ops) {
        const why = mgrOrgLockBlock(work, op);
        if (why) { preSkip.push({ raw: op.raw, why }); continue; }
        allowedOps.push(op);
      }
      const seq = anchorKey ? (((o.dirPatches && Array.isArray(o.dirPatches[anchorKey])) ? o.dirPatches[anchorKey].length : 0) + 1) : 0;
      const layerKey = anchorKey ? ('dir|' + anchorKey + '|' + seq) : 'dir';
      const r = allowedOps.length
        ? weApply(allowedOps, { allowAdd: true, manual: true, base: work, dry: true, layerKey: layerKey, floor: anchorIdx >= 0 ? anchorIdx + 1 : '', fbMkey: anchorKey, maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS })
        : { done: [], skip: [], changed: false };
      for (const s of preSkip) r.skip.push(s);
      const nDone = r.done.length, nSkip = r.skip.length;
      const lines = r.done.map((x) => x.raw).filter(Boolean);
      const idxs = r.done.map((x) => x.idx);
      const modelLbl = orgModelLabel();
      if (r.changed) {
        weCommit({ base: work });
        if (anchorKey && lines.length) {
          const batch = { lines, idxs, layerKey, at: Date.now(), src: 'sub', cap: MGR_MAX_OPS, model: modelLbl };
          o.dirPatches = o.dirPatches || {};
          o.dirPatches[anchorKey] = (Array.isArray(o.dirPatches[anchorKey]) ? o.dirPatches[anchorKey] : []).concat([batch]);
        } else if (!anchorKey) {
          /* 没有任何 AI 楼层可挂载：直接把结果定为新基线（从下一楼起按它重放） */
          o.basis = { base: normBase(JSON.parse(JSON.stringify(work))), at: Date.now(), n: chatLen() };
          o.patches = {};
          o.dirPatches = {};
        }
      }
      o.dirLast = { at: Date.now(), floor: anchorIdx >= 0 ? anchorIdx + 1 : 0, n: nDone, skipN: nSkip, raw: ops.length, model: modelLbl, err: '' };
      writeOps(o);
      mgrRecordSkips(r, anchorMsg, anchorIdx);
      try {
        if (ops.length || r.changed || nSkip) {
          const briefs = [];
          for (const x of r.done) { const b = weFormatOpLabel(x.raw, x.title, x.updated).brief; if (b && briefs.indexOf(b) < 0) briefs.push(b); }
          diagPush({ k: 'r', f: anchorIdx >= 0 ? anchorIdx + 1 : 0, n: ops.length, ok: nDone, sk: nSkip, ch: r.changed ? 1 : 0, rb: 0,
            d: briefs.slice(0, 6).map((x) => String(x).slice(0, 80)),
            s: r.skip.slice(0, 6).map((x) => ({ r: String(x.raw || '').slice(0, 90), w: String(x.why || '').slice(0, 140) })) });
        }
      } catch (e2) {}
      try { inject(); } catch (e) {}
      try { rerender(); } catch (e) {}
      if (r.changed) {
        log('[副API管理·方向] 立即执行：生效 ' + nDone + ' 条 · 跳过 ' + nSkip + ' 条');
        toast('success', '设定方向执行完成：生效 ' + nDone + ' 条' + (nSkip ? ('，跳过 ' + nSkip + ' 条（反馈页可查）') : ''));
      } else {
        log('[副API管理·方向] 立即执行：没有可执行的改动' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : ''));
        toast('info', '设定方向执行完成：没有可执行的改动' + (nSkip ? ('（跳过 ' + nSkip + ' 条）') : '') + '。');
      }
      return { ok: true, applied: !!r.changed, done: nDone, skipped: nSkip, lines };
    } catch (e) {
      const msgErr = String((e && e.message) || e).slice(0, 180);
      try {
        const oe = readOps();
        oe.dirLast = { at: Date.now(), n: 0, skipN: 0, raw: 0, model: orgModelLabel(), err: msgErr };
        writeOps(oe);
        try { rerender(); } catch (e2) {}
      } catch (e2) {}
      warn('[副API管理·方向] 失败：' + msgErr);
      toast('warning', '设定方向执行失败：' + msgErr);
      return { ok: false, why: msgErr };
    } finally {
      mgrBusy = false;
      if (mgrPending) {
        mgrPending = false;
        setTimeout(() => { try { mgrAfterMessage(); } catch (e) {} }, 200);
      }
    }
  }
  function mgrAfterMessage(opts) {
    if (!mgrIsSub()) return;
    if (mgrTimer) { clearTimeout(mgrTimer); mgrTimer = null; }
    const waitMs = (opts && Number.isFinite(Number(opts.delayMs)) && Number(opts.delayMs) >= 0) ? Number(opts.delayMs) : MGR_DELAY_MS;
    const chatKey0 = orgChatKey();
    mgrTimer = setTimeout(() => {
      mgrTimer = null;
      try {
        if (!mgrIsSub()) return;
        if (chatKey0 && orgChatKey() !== chatKey0) return;
        mgrRunFloor(null, { manual: false });
      } catch (e) {}
    }, waitMs);
  }
  function mgrUndoFloor(idx) {
    const id = (idx == null) ? mgrLastAiIdx() : Number(idx);
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    if (!(id >= 0 && id < arr.length) || !arr[id]) return { ok: false, why: 'no_ai' };
    const o = readOps();
    const key = weKey(arr[id]);
    const hasStory = (() => {
      try {
        const stU = readStory();
        return (stU.events || []).some((e) => e && String(e.mkey || '') === key)
          || (stU.sceneLog || []).some((x) => x && String(x.mkey || '') === key);
      } catch (e) { return false; }
    })();
    if (!o.patches[key] && !hasStory && !(id === 0 && o.openingDoneKey === key)) return { ok: false, why: 'no_patch' };
    const w = hostWin();
    if (w && typeof w.confirm === 'function' && !w.confirm('撤销第 ' + (id + 1) + ' 楼的副 API 管理结果？（回到本层之前的设定）')) return { ok: false, why: 'cancelled' };
    if (o.patches[key]) delete o.patches[key];
    if (o.dirPatches && o.dirPatches[key]) delete o.dirPatches[key];
    if (id === 0 && o.openingDoneKey === key) delete o.openingDoneKey;
    const st = weRebuild(chatLen(), o);
    if (st) { WE_AI_WRITING = true; try { writeBase(st.base); } finally { WE_AI_WRITING = false; } }
    try { fbDropFloorKeys([key]); } catch (e) {}
    try { storyDropFloorKeys([key]); } catch (e) {}
    if (o.mgrLast && Number(o.mgrLast.floor) === id + 1) o.mgrLast = Object.assign({}, o.mgrLast, { n: 0, worldN: 0, storyN: 0, sceneCh: false, evN: 0, skipN: 0, undo: true, at: Date.now() });
    writeOps(o);
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    return { ok: true };
  }

  /* 独立「配置」页（用户 22:25 拍板：不与设置抽屉混在一起）：
   *   设定维护模式（主 API 写入 / 副 API 接管）+ 副 API 模型 / 破限 / 旧版自动整理 / 最近记录。 */
  function cfgPageHtml() {
    const cfg = mgrCfg();
    const sub = cfg.mode === 'sub';
    const o = readOps();
    const ml = o.mgrLast || null;
    let statusHtml = '';
    if (sub) {
      statusHtml = ml
        ? '<div class="sjda-formhint" data-sjda-mgrlast="1" style="margin-top:6px">最近一次管理：' + (ml.floor ? ('第 ' + ml.floor + ' 楼 · ') : '') + esc(agoText(ml.at))
          + (ml.err ? (' · <b style="color:var(--sjda-danger)">失败：' + esc(String(ml.err).slice(0, 100)) + '</b>') : (' · 生效 ' + (ml.n || 0) + ' 条' + (ml.skipN ? (' · 跳过 ' + ml.skipN + ' 条（反馈页可查）') : '') + (ml.undo ? ' · 已撤销本层' : '')))
          + (ml.model ? (' · ' + esc(String(ml.model))) : '') + '</div>'
        : '<div class="sjda-formhint" data-sjda-mgrlast="1" style="margin-top:6px">还没有管理记录。</div>';
    }
    return '<div class="sjda-cfgpage" data-sjda-cfgpage="1">'
      + '<div class="sjda-sheetnote" style="margin-top:0">设定维护方式（全局设置，不随设定导出）。'
      + '<b>主 API 写入</b> = 沿用现状：主 AI 在正文末尾输出 &lt;world_edit&gt;。'
      + '<b>副 API 接管</b> = 主 AI 只写正文，每轮回复落定后由副 API 管理员按双分区协议（&lt;world_edit&gt; + &lt;story_edit&gt;）自动记录设定变更与剧情场景 / 事件（单批最多 ' + MGR_MAX_OPS + ' 行，默认只做增量记录，整库整理交给「整库维护」，也可在下方开启每轮顺手整理）；人物的「长期规划」由你填写，管理员只在正文明确发生推进时更新「规划进展」（只记已发生，不改长期规划）。</div>'
      + '<div class="sjda-field" data-sjda-mgrbox="1" style="margin-top:8px"><label class="sjda-flabel">设定维护模式</label>'
      + '<label class="sjda-mgrpick"><input type="radio" name="sjda-mgrmode" data-sjda-mgrmode="1" value="main"' + (!sub ? ' checked' : '') + '><span><b>主 API 写入（现状）</b>：主 AI 在正文末尾写 &lt;world_edit&gt;；规则 01/02/03 为写入协议版。</span></label>'
      + '<label class="sjda-mgrpick"><input type="radio" name="sjda-mgrmode" data-sjda-mgrmode="1" value="sub"' + (sub ? ' checked' : '') + '><span><b>副 API 接管（每轮自动）</b>：主 AI 只写正文（不注入 &lt;world_edit_rule&gt; / 设定方向 / 玩家维护提示）；每轮 AI 回复落定后管理员自动增量记录设定与剧情；删楼 / 编辑 / swipe 自动回退本层改动与场景。</span></label>'
      + (sub
        ? (() => {
            return '<div class="sjda-frow" style="align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px">'
              + '<span class="sjda-formhint">最近对话轮数</span><input class="sjda-input" type="number" min="1" max="' + MGR_MAX_ROUNDS + '" data-sjda-mgrrounds="1" value="' + cfg.rounds + '" style="width:84px;flex:0 0 auto">'
              + '<span class="sjda-formhint">（前情参考与本轮待处理楼层硬隔离）</span></div>'
              + '<div class="sjda-mgrchecks" style="margin-top:8px;display:flex;flex-direction:column;gap:4px">'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrworld="1"' + (cfg.autoWriteWorld !== false ? ' checked' : '') + '><span>自动写设定（&lt;world_edit&gt;）</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrstory="1"' + (cfg.autoWriteStory !== false ? ' checked' : '') + '><span>自动写剧情场景 / 事件（&lt;story_edit&gt;）</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrtidy="1"' + (cfg.tidyWithFloor ? ' checked' : '') + '><span>每轮顺手整理整库（默认关；关时仅增量记录，整库整理交给「整库维护」）</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrretry="1"' + (cfg.retryOnBadFormat !== false ? ' checked' : '') + '><span>格式失守时自动纠偏重试 1 次</span></label>'
              + '<label class="sjda-mgrpick"><input type="checkbox" data-sjda-mgrskip0="1"' + (cfg.skipOpeningFloor !== false ? ' checked' : '') + '><span>跳过开场白（第 0 楼）自动整理（默认开；选好开场白发出首条消息后自动并入首轮一并整理，也可点「管理本层」提前整理）</span></label>'
              + '</div>'
              + statusHtml
              + '<div class="sjda-itemrelacts" style="margin-top:6px"><button class="sjda-btn" data-sjda-mgrnow="1">立即管理本层</button><button class="sjda-btn" data-sjda-mgrundo="1">撤销本层管理</button></div>'
              + '<div class="sjda-formhint" style="margin-top:4px">切换模式会把当前设定定为新基线（之前的楼层补丁 / 整理批次不再回退）。删楼回退按楼层生效（含场景日志）；删除条目进「最近删除」回收站。单批最多 ' + MGR_MAX_OPS + ' 行 / ' + MGR_MAX_OPS + ' 条新增。</div>';
          })()
        : '')
      + '</div>'
      + '<div class="sjda-secthead" style="margin-top:12px"><span class="sjda-secttitle">' + (sub ? '副 API 管理员 · 模型 / 破限' : '整理模型 / 破限（旧版整理）') + '</span></div>'
      + orgSheetHtml()
      + '</div>';
  }

  /* ============================================================
   * v6.9.0：副 API 设定共创助手（受控审单流 · 独立模块）
   * ------------------------------------------------------------
   * - 主/副模式均可用（按需手动对话，不依赖每轮自动接管开关）。
   * - 对话记录存在 sjda_assist_chat（按聊天隔离，上限 32 条，不注入、不随导出）。
   * - 撤销快照存在 sjda_assist_snap（{ proposalId, base, goals, at, summary }，与 sjda_maint_snap 隔离）。
   * - 三档权限均为 JS 代码级硬拦截：
   *     read   仅讨论：拦截全部提案写入
   *     create 设定创作（默认）：仅允许 + 新增条目 / = 新增关系 / + 方向
   *     edit   设定编辑：放开 ~ 修改 / - = 删关系 / ! 方向达成；
   *            硬拦截 - 删条目 / $ / @ / 锁定 / 禁整 / 玩家身份控制项 / 已停用分类新增
   * - 所有提案禁止自动落盘：必须先经内存 dry-run 预演渲染「待审核变更单」→ 逐项勾选 → 「确认应用」。
   * ============================================================ */
  const ASSIST_CHAT_KEY = 'sjda_assist_chat';
  const ASSIST_SNAP_KEY = 'sjda_assist_snap';
  const ASSIST_MAX_MSGS = 32;
  const ASSIST_MAX_OPS = 40;
  const ASSIST_PERMS = ['read', 'create', 'edit'];
  const ASSIST_MODES = ['world', 'story'];
  const ASSIST_PERM_META = {
    read:   { label: '仅讨论',   hint: '只问答与构思，硬拦截全部写入提案' },
    create: { label: '设定创作', hint: '仅允许新增条目 / 关系 / 设定方向，不改旧设定' },
    edit:   { label: '设定编辑', hint: '可新建、修改、删关系、标达成（硬拦删条目/禁整/锁定/剧情/账目）' },
  };
  const ASSIST_STORY_PERM_META = {
    read:   { label: '仅讨论',   hint: '只做剧情头脑风暴与结构诊断，硬拦截全部提案' },
    create: { label: '创作草案', hint: '可起草新幕/节点/伏笔/归档、下一步节拍及配套新设定（不改旧条目）' },
    edit:   { label: '编辑修订', hint: '可修订/删改蓝图、更新下一步节拍、审单确认后改人物长期规划' },
  };

  function assistNormPerm(p) {
    return ASSIST_PERMS.indexOf(p) >= 0 ? p : 'create';
  }
  function assistNormMode(m) {
    return m === 'story' ? 'story' : 'world';
  }
  function assistNormChat(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const perm = assistNormPerm(src.perm);
    const mode = assistNormMode(src.mode);
    const rawMsgs = Array.isArray(src.msgs) ? src.msgs : [];
    const msgs = [];
    for (const m of rawMsgs.slice(-ASSIST_MAX_MSGS)) {
      if (!m || typeof m !== 'object') continue;
      const role = m.role === 'assistant' ? 'assistant' : 'user';
      const content = String(m.content == null ? '' : m.content).slice(0, 12000);
      if (!content.trim() && !(m.proposal && typeof m.proposal === 'object')) continue;
      const out = {
        id: String(m.id || ('am_' + Date.now().toString(36) + '_' + msgs.length)),
        role,
        content,
        at: Number(m.at) || Date.now(),
      };
      if (m.proposal && typeof m.proposal === 'object') out.proposal = m.proposal;
      msgs.push(out);
    }
    return { v: 1, perm, mode, msgs };
  }
  const assistChatSlot = kvSlot(
    ASSIST_CHAT_KEY,
    () => ({ v: 1, perm: 'create', mode: 'world', msgs: [] }),
    (o) => assistNormChat(o),
    (o) => !o || ((o.perm == null || o.perm === 'create') && (o.mode == null || o.mode === 'world') && (!Array.isArray(o.msgs) || o.msgs.length === 0))
  );
  const assistSnapSlot = kvSlot(
    ASSIST_SNAP_KEY,
    () => null,
    (o) => (o && typeof o === 'object' && o.base && o.goals) ? o : null,
    (o) => !o
  );

  let assistBusy = false;
  let assistAbortCtrl = null;
  let assistDraftInput = '';
  let assistChecks = {};        // { [proposalId]: { w: {}, d: {}, b: {}, n: {} } }
  let assistEntryCtx = '';      // 'dir' | 'story' | ''
  let assistLastErr = '';

  function assistResetRuntime() {
    if (assistAbortCtrl) {
      try { assistAbortCtrl.abort(); } catch (e) {}
      assistAbortCtrl = null;
    }
    assistBusy = false;
    assistDraftInput = '';
    assistChecks = {};
    assistEntryCtx = '';
    assistLastErr = '';
  }

  function assistReadChat() { return assistNormChat(assistChatSlot.read()); }
  function assistWriteChat(d) { assistChatSlot.write(assistNormChat(d)); }
  function assistReadSnap() { return assistSnapSlot.read(); }
  function assistWriteSnap(s) {
    if (!s) {
      try { delete meta()[ASSIST_SNAP_KEY]; schedulePersist(); } catch (e) {}
      return;
    }
    assistSnapSlot.write(s);
  }
  function assistNewId(prefix) {
    return (prefix || 'ap') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }
  function assistSetPerm(perm) {
    const nextPerm = assistNormPerm(perm);
    const ch = assistReadChat();
    ch.perm = nextPerm;
    assistWriteChat(ch);
    try { paintAssistSheet(); } catch (e) {}
    return nextPerm;
  }
  function assistSetMode(mode) {
    const nextMode = assistNormMode(mode);
    const ch = assistReadChat();
    ch.mode = nextMode;
    assistWriteChat(ch);
    try { paintAssistSheet(); } catch (e) {}
    return nextMode;
  }
  function assistClear() {
    if (assistBusy) assistStop();
    assistChecks = {};
    assistLastErr = '';
    const ch = assistReadChat();
    assistWriteChat({ v: 1, perm: ch.perm, mode: ch.mode, msgs: [] });
    try { paintAssistSheet(); } catch (e) {}
    return { ok: true };
  }
  function assistStop() {
    if (assistAbortCtrl) {
      try { assistAbortCtrl.abort(); } catch (e) {}
      assistAbortCtrl = null;
    }
    assistBusy = false;
    try { paintAssistSheet(); } catch (e) {}
    return { ok: true };
  }

  /* ---- 动态上下文与系统提示词 ---- */
  function assistHitItemsText(base, hay) {
    const hits = [];
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || !it.id || it.rel) continue;
        if (isPlayerItem(it)) { hits.push({ cat: c.name, item: it }); continue; }
        const t = String(it.title || '').trim();
        const hitT = t && t !== PLAYER_DEFAULT_NAME && t !== PLAYER_LEGACY_NAME && hay.indexOf(t) >= 0;
        const hitTr = Array.isArray(it.trigger) && it.trigger.some((tr) => {
          const s = String(tr || '').trim();
          return s && hay.indexOf(s) >= 0;
        });
        if (hitT || hitTr) hits.push({ cat: c.name, item: it });
        if (hits.length >= 15) break;
      }
      if (hits.length >= 15) break;
    }
    if (!hits.length) return '（最近对话未命中具体条目）';
    const ids = new Set(hits.map((x) => x.item.id));
    const subBase = {
      cats: (base.cats || []).map((c) => ({
        name: c.name,
        items: (c.items || []).filter((it) => {
          if (!it) return false;
          if (!it.rel) return ids.has(it.id);
          const ra = String((it.rel && it.rel.a) || ''), rb = String((it.rel && it.rel.b) || '');
          return ids.has(ra) && ids.has(rb);
        }),
      })),
    };
    return coreText(subBase, base, undefined, false, true) || '（无）';
  }
  function assistCatalogText(base) {
    const lines = [];
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (!it || it.rel || isPlayerItem(it)) continue;
        const title = String(it.title || '').trim();
        if (!title) continue;
        const sub = String(it.sub || '').trim();
        const tr = Array.isArray(it.trigger) && it.trigger.length ? it.trigger.join(',') : '常驻';
        const tags = [];
        if (isCatOff(c.name)) tags.push('分类已停用');
        if (orgLockOf(it)) tags.push('禁整');
        if (it.lock === true) tags.push('锁定');
        if (it.on === false) tags.push('停用');
        lines.push('- ' + c.name + (sub ? ('·' + sub) : '') + '｜' + title + '｜' + tr + (tags.length ? ('｜' + tags.join('｜')) : ''));
      }
    }
    return lines.length ? lines.join('\n') : '（设定库为空）';
  }
  function assistRelsText(base) {
    const byId = {};
    for (const c of (base.cats || [])) {
      for (const it of (c.items || [])) {
        if (it && it.id && !it.rel) byId[it.id] = it.title || '';
      }
    }
    const out = [];
    const list = (typeof relItems === 'function') ? relItems(base) : [];
    for (const e of list) {
      const r = e && (e.rel || (e.item && e.item.rel));
      if (!r) continue;
      const a = byId[r.a] || '', b = byId[r.b] || '';
      if (!a || !b) continue;
      const def = (typeof REL_DEFS !== 'undefined' && REL_DEFS) ? REL_DEFS[r.kind] : null;
      const lbl = (def && def.label) || String(r.kind || '');
      const roleTxt = [r.ab ? (a + ':' + r.ab) : '', r.ba ? (b + ':' + r.ba) : ''].filter(Boolean).join(' / ');
      out.push('- ' + a + ' ↔ ' + b + (lbl ? (' [' + lbl + ']') : '') + (roleTxt ? ('（' + roleTxt + '）') : ''));
      if (out.length >= 40) break;
    }
    return out.length ? out.join('\n') : '（暂无关系）';
  }
  function assistCatsInfoText() {
    const off = [];
    const custom = [];
    for (const d of CAT_DEFS) {
      if (isCatOff(d.name)) off.push(d.name);
      const ov = catPromptOverride(d.name);
      if (ov && String(ov).trim()) custom.push('- ' + d.name + '：' + String(ov).trim().slice(0, 120));
    }
    const parts = [];
    if (off.length) parts.push('已停用分类（不要向这些分类新增条目）：' + off.join('、'));
    if (custom.length) parts.push('分类自定义提示词：\n' + custom.join('\n'));
    return parts.join('\n');
  }
  function assistGoalsText(goals) {
    const alive = ((goals && goals.list) || []).filter(goalAlive);
    if (!alive.length) return '（当前没有跟踪中的设定方向）';
    return alive.map((g) => {
      const k = g.kind === 'modify' ? '修改' : (g.kind === 'auto' ? '自动' : '建设');
      return '- [' + k + ']'
        + (g.cat ? (' ' + g.cat + (g.sub ? ('·' + g.sub) : '')) : '')
        + (g.target ? (' → ' + g.target) : '')
        + (g.need ? (' ×' + g.need) : '')
        + '｜' + g.text;
    }).join('\n');
  }
  function assistSystemPrompt(perm, base, goals, history) {
    const recentHay = (Array.isArray(history) ? history.slice(-4) : []).map((m) => String(m.content || '')).join('\n');
    const permRule = perm === 'read'
      ? '【当前权限：仅讨论（read）】只做设定构思、分析与问答。禁止输出任何 <world_edit> 或 <dir_edit> 区块。'
      : (perm === 'create'
        ? '【当前权限：设定创作（create）】需要给出可落盘提案时，输出 <world_edit>（仅限 `+` 新增条目 与 `=` 新增关系）和/或 <dir_edit>（仅限 `+ 方向｜...`）。严禁输出 `~`、`-`、`- =`、`$`、`@`。尽量一次配套齐全：关联地理/势力/人物/器物/历史 + 相互 `=` 关系 + 精简触发词。'
        : '【当前权限：设定编辑（edit）】需要给出可落盘提案时，可输出 <world_edit>（`+` / `~` / `=` / `- =`）和/或 <dir_edit>（`+ 方向｜...` / `! 方向｜关键字`）。严禁输出 `-` 删条目、`$`、`@`，不得修改已锁定/禁整条目，不得修改玩家的名称/性别/触发词。');
    const catsInfo = assistCatsInfoText();
    return [
      '你是「世界基底（自动）」的设定共创助手。你只帮助作者讨论设定、成套构思世界观与整理「待审核变更单」；所有变更都会由作者人工勾选审单后再落盘。',
      permRule,
      '【输出协议】',
      '- 先用简短自然的中文解释你的思路或提案摘要；',
      '- 只有当用户明确要求创建/修改/整理成变更单时，才在回复末尾输出 <world_edit>…</world_edit> 和/或 <dir_edit>…</dir_edit>；纯讨论不要硬吐区块；',
      '- <world_edit> 每行一条（与插件协议一致），最多 ' + ASSIST_MAX_OPS + ' 行；',
      '- <dir_edit> 每行一条：',
      '  + 方向｜类型:自动|建设|修改｜分类:分类名｜二级:可选｜目标:可选｜数量:可选数字｜内容:目标说明（可简写：+ 方向｜目标说明）',
      '  ! 方向｜关键字（标记匹配到的活跃方向为已达成，仅 edit 模式可用）',
      '【模板字段键表】\n' + mgrSchemaText(),
      catsInfo ? ('【分类配置】\n' + catsInfo) : '',
      '【设定库目录索引】\n' + assistCatalogText(base),
      '【最近对话命中的条目正文】\n' + assistHitItemsText(base, recentHay),
      '【现有关系】\n' + assistRelsText(base),
      '【当前跟踪中的设定方向】\n' + assistGoalsText(goals),
    ].filter(Boolean).join('\n\n');
  }
  function assistBlueprintFullText(bp) {
    const b = (typeof bpNorm === 'function') ? bpNorm(bp) : (bp || {});
    const p = b.premise || {};
    const lines = [];
    if (p.idea || p.outline || p.tone || p.secret) {
      lines.push('总纲：');
      if (p.idea) lines.push('- 想法：' + p.idea);
      if (p.outline) lines.push('- 大纲：' + p.outline);
      if (p.tone) lines.push('- 基调：' + p.tone);
      if (p.secret) lines.push('- 全局幕后真相（仅编剧与作者可见，绝不剧透给主 AI）：' + p.secret);
    }
    if (Array.isArray(b.acts) && b.acts.length) {
      lines.push('分幕与里程碑节点：');
      for (const a of b.acts) {
        const curMark = (b.activeActId === a.id) ? '·当前' : '';
        lines.push('- [幕] ' + a.title + '（' + (typeof BP_ACT_LABEL !== 'undefined' ? (BP_ACT_LABEL[a.status] || a.status) : a.status) + curMark + '）' + (a.goal ? ('｜目标:' + a.goal) : ''));
        for (const n of (a.nodes || [])) {
          lines.push('  · [节点] ' + n.title + '（' + (typeof BP_NODE_LABEL !== 'undefined' ? (BP_NODE_LABEL[n.status] || n.status) : n.status) + (n.pin ? '·钉选' : '') + '）'
            + (n.trigger && n.trigger.length ? ('｜触发:' + n.trigger.join(',')) : '')
            + (n.onstage ? ('｜台前:' + n.onstage) : '')
            + (n.secret ? ('｜真相:' + n.secret) : '')
            + (n.progress ? ('｜进展:' + n.progress) : ''));
        }
      }
    }
    if (Array.isArray(b.foreshadows) && b.foreshadows.length) {
      lines.push('伏笔台账：');
      for (const f of b.foreshadows) {
        lines.push('- [伏笔] ' + f.title + '（' + (typeof BP_FS_LABEL !== 'undefined' ? (BP_FS_LABEL[f.status] || f.status) : f.status) + (f.pin ? '·钉选' : '') + '）'
          + (f.trigger && f.trigger.length ? ('｜触发:' + f.trigger.join(',')) : '')
          + (f.detail ? ('｜说明:' + f.detail) : '')
          + (f.secret ? ('｜真相:' + f.secret) : ''));
      }
    }
    if (Array.isArray(b.volumes) && b.volumes.length) {
      lines.push('历史归档卷：');
      for (const v of b.volumes) {
        lines.push('- [归档] ' + v.title + (v.keywords && v.keywords.length ? ('｜关键词:' + v.keywords.join(',')) : '') + '｜' + v.summary);
      }
    }
    return lines.length ? lines.join('\n') : '（长篇蓝图为空）';
  }
  function assistCharPlansText(base) {
    const out = [];
    for (const c of (base.cats || [])) {
      if (c.name !== '角色') continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel || it.on === false) continue;
        const f = it.fields || {};
        const lp = String(f['长期规划'] || '').trim();
        const pp = String(f['规划进展'] || '').trim();
        if (lp || pp) {
          out.push('- ' + it.title + (lp ? ('｜长期规划:' + lp) : '') + (pp ? ('｜规划进展:' + pp) : ''));
        }
      }
    }
    return out.length ? out.join('\n') : '（暂无人物长期规划）';
  }
  function assistRecentChatText(limit) {
    let arr = [];
    try { arr = ctx().chat || []; } catch (e) { arr = []; }
    const slice = arr.slice(-(limit || 6));
    const lines = [];
    for (const m of slice) {
      if (!m) continue;
      const who = m.is_user ? '玩家' : (m.name || '正文');
      let body = String(m.mes || '').trim();
      try { if (typeof mgrStripEdit === 'function') body = mgrStripEdit(body); } catch (e) {}
      if (body) lines.push('[' + who + '] ' + body.slice(0, 360));
    }
    return lines.length ? lines.join('\n') : '（暂无聊天正文）';
  }
  function assistStoryContextText(base, story) {
    const st = story || readStory();
    const sc = st && st.scene ? st.scene : {};
    const names = (typeof storySceneNames === 'function') ? storySceneNames(base, sc.present || []) : [];
    const lines = [];
    const scLine = [sc.time ? ('时间:' + sc.time) : '', sc.place ? ('地点:' + sc.place) : '', names.length ? ('在场:' + names.join('、')) : '', sc.note ? ('备注:' + sc.note) : ''].filter(Boolean).join('｜');
    lines.push('当前场景：' + (scLine || '（未记录）'));
    const sums = Array.isArray(st.summaries) ? st.summaries : [];
    const latest = sums.length ? sums[sums.length - 1] : null;
    if (latest && latest.text) lines.push('最新大总结：' + String(latest.text).trim());
    const evs = Array.isArray(st.events) ? st.events.slice(-8) : [];
    if (evs.length) {
      lines.push('最近事件：\n' + evs.map((e) => '- ' + [e.time, e.place, e.text].filter(Boolean).join('｜')).join('\n'));
    }
    const nx = (st.next && st.next.text) ? String(st.next.text).trim() : '';
    lines.push('当前下一步剧情：' + (nx || '（空）'));
    return lines.join('\n');
  }
  function assistStorySystemPrompt(perm, base, goals, bp, story, history) {
    const recentHay = (Array.isArray(history) ? history.slice(-4) : []).map((m) => String(m.content || '')).join('\n');
    const mode = (typeof readPlayMode === 'function') ? readPlayMode() : 'player';
    const modeGuide = mode === 'observer'
      ? '【叙事视角：观察模式】可让角色按性格与处境主动互动流露线索，但仍不得快进时间或替玩家做重大抉择。'
      : (mode === 'god'
        ? '【叙事视角：上帝模式】可从群像与多线视角编排铺陈，仍须保证时间线自然连续。'
        : '【叙事视角：玩家模式（首要基准）】严守玩家主导权：设计留给玩家探索的钩子与选择空间，绝不强行代演玩家决定、绝不跳时间或瞬移不在场角色。');
    const permRule = perm === 'read'
      ? '【当前权限：仅讨论（read）】只做剧情讨论、结构诊断与建议。禁止输出任何 <blueprint_edit>、<next_edit>、<world_edit> 或 <dir_edit> 区块。'
      : (perm === 'create'
        ? '【当前权限：创作草案（create）】需要给出可落盘草案时，输出 <blueprint_edit>（仅限 `+` 新增幕/节点/伏笔/归档，以及总纲中当前为空的字段）、<next_edit>（下一步剧情节拍草案），并可配套 <world_edit>（仅限 `+` / `=`）和/或 <dir_edit>（仅限 `+ 方向`）。严禁修改或删除已有蓝图/设定。'
        : '【当前权限：编辑修订（edit）】需要给出可落盘草案时，可输出 <blueprint_edit>（`+` / `~` / `-` 全部支持）、<next_edit>、<world_edit>（`+` / `~` / `=` / `- =`，可含人物 `长期规划` 经作者审单确认后写入）和/或 <dir_edit>（`+` / `!`）。');
    return [
      '你是「世界基底（自动）」的副 API 编剧共创助手。你协助作者把简单想法打磨为长篇剧情蓝图、伏笔台账、历史卷归档与下一步剧情节拍；所有提案必须经作者人工勾选审单后才落盘。',
      modeGuide,
      permRule,
      '【输出协议】',
      '- 先用简短自然的中文解释你的编剧思路、节奏设计与修改理由；',
      '- 只有需要给出可落盘提案时才在末尾输出对应区块（可按需组合）：',
      '  <blueprint_edit>',
      '  ~ 总纲｜想法:…｜大纲:…｜基调:…｜真相:…',
      '  + 幕｜幕标题｜目标:…｜状态:进行中|筹备｜当前:是',
      '  + 节点｜幕标题｜节点标题｜触发:词1,词2｜台前:软提示｜真相:幕后真相｜状态:待触发｜钉选:否',
      '  + 伏笔｜伏笔标题｜内容:台前说明｜真相:预定回收真相｜触发:词1,词2｜状态:未埋设',
      '  + 归档｜卷标题｜范围:1-20｜关键词:词1,词2｜摘要:卷摘要',
      '  （edit 模式下可用 ~ 修改、- 删除对应条目）',
      '  </blueprint_edit>',
      '  <next_edit>',
      '  模式:替换（或 追加）',
      '  + 节拍｜类型:动作|神态|台词|内心想法|环境|整段｜角色:可选｜内容:本拍具体内容',
      '  </next_edit>',
      '- 可选配套输出 <world_edit>…</world_edit>（新建人物/器物/关系，edit 模式可在审单中修订人物 `长期规划`）与 <dir_edit>…</dir_edit>。',
      '【长篇蓝图全量（含幕后真相）】\n' + assistBlueprintFullText(bp),
      '【剧情现场】\n' + assistStoryContextText(base, story),
      '【最近聊天正文摘录】\n' + assistRecentChatText(6),
      '【人物长期规划】\n' + assistCharPlansText(base),
      '【设定库目录索引】\n' + assistCatalogText(base),
      '【最近对话命中的条目正文】\n' + assistHitItemsText(base, recentHay),
      '【现有关系】\n' + assistRelsText(base),
      '【当前跟踪中的设定方向】\n' + assistGoalsText(goals),
    ].filter(Boolean).join('\n\n');
  }
  function assistStateSig(base, bp, story) {
    const b = weStable(normBase(base));
    const p = (typeof bpStable === 'function') ? bpStable(bp) : '';
    const nx = JSON.stringify((story && story.next) || {});
    return b + '||' + p + '||' + nx;
  }

  /* ---- 解析与代码级硬权限过滤 ---- */
  function assistStripThink(raw) {
    return String(raw == null ? '' : raw)
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/```(?:xml|markdown|md|text)?\s*/gi, '')
      .replace(/```/g, '')
      .trim();
  }
  function assistParseDirLine(ln) {
    const line = String(ln == null ? '' : ln).trim();
    if (!line) return null;
    const m = line.match(/^([+!＋！])\s*方向\s*[｜|丨∣¦│‖]\s*(.+)$/);
    if (!m) return null;
    const sym = (m[1] === '!' || m[1] === '！') ? '!' : '+';
    const rest = String(m[2] || '').trim();
    if (!rest) return null;
    if (sym === '!') {
      return { sym: '!', raw: line, text: rest };
    }
    const parts = rest.split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => String(x || '').trim()).filter(Boolean);
    let kind = 'auto', cat = '', sub = '', target = '', need = 0, text = '';
    const free = [];
    for (const p of parts) {
      const kv = weKV(p);
      if (kv) {
        const k = kv.k.replace(/\s+/g, '');
        if (k === '类型' || k === '类别' || k === 'kind') {
          const v = kv.v;
          if (/建|新增|build/i.test(v)) kind = 'build';
          else if (/改|修改|modify/i.test(v)) kind = 'modify';
          else kind = 'auto';
        } else if (k === '分类' || k === 'cat') cat = kv.v.slice(0, 24);
        else if (k === '二级' || k === 'sub') sub = kv.v.slice(0, 24);
        else if (k === '目标' || k === 'target') target = kv.v.slice(0, 24);
        else if (k === '数量' || k === 'need') need = Math.max(0, Math.min(99, parseInt(kv.v, 10) || 0));
        else if (k === '内容' || k === '说明' || k === 'text') text = kv.v.slice(0, GOAL_TEXT_MAX);
        else free.push(p);
      } else {
        free.push(p);
      }
    }
    if (!text && free.length) text = free.join(' ').slice(0, GOAL_TEXT_MAX);
    if (!text) return null;
    if (cat && !catDef(cat) && CAT_ALIAS[cat]) cat = CAT_ALIAS[cat][0];
    return { sym: '+', raw: line, kind, cat, sub, target, need: kind === 'build' ? need : 0, text };
  }
  function assistFilterWorldOp(op, perm, base) {
    if (!op) return '无法解析该操作行';
    if (perm === 'read') return '当前处于「仅讨论」模式，已拦截写入提案';
    const sym = op.sym;
    if (sym === '$' || sym === '@' || sym === '!' || sym === '?' || sym === '#') {
      return '当前助手仅操作设定条目与设定方向，不改剧情/玩家账目';
    }
    if (sym === '-') return '当前助手不直接删除条目，请在设定页或整库维护操作';
    if (perm === 'create') {
      if (sym !== '+' && !(sym === '=' && !op.del)) {
        return '当前处于「设定创作」模式，仅允许新增条目与关系，已拦截修改/删除';
      }
    }
    if (sym === '+') {
      const np = weNormCatField(op.parts || []);
      let c = String(np[0] || '').trim();
      const t = String(np[1] || '').trim();
      if (c && !catDef(c) && CAT_ALIAS[c]) c = CAT_ALIAS[c][0];
      if (c && isCatOff(c)) return '分类「' + c + '」已停用，助手不向已停用分类新增条目';
      const lockWhy = mgrOrgLockBlock(base, op);
      if (lockWhy) return lockWhy;
      if (c && t) {
        let hit = null;
        const loc = weLocateItem(base, c, t);
        if (loc && loc.ok && loc.item) hit = loc.item;
        else if (c === '地理环境' && typeof weFindGeoByPath === 'function') {
          const segs = t.split(/\s*[>＞\/／]\s*/).map((x) => x.trim()).filter(Boolean);
          if (segs.length) {
            const g = weFindGeoByPath(base, segs);
            if (g && g.item) hit = g.item;
          }
        }
        if (hit) {
          if (perm === 'create') {
            return '当前处于「设定创作」模式，条目「' + String(hit.title || t) + '」已存在，禁止用 + 覆盖修改';
          }
          if (hit.lock === true) {
            return '「' + String(hit.title || t) + '」已锁定，助手不改它';
          }
          if (isPlayerItem(hit)) {
            for (const seg of (np.slice(2) || [])) {
              const kv = weKV(seg);
              if (!kv) continue;
              const kk = kv.k.replace(/\s+/g, '');
              if (/^(名称|标题|性别|触发|触发词)$/.test(kk)) {
                return '助手不修改玩家的「' + kk + '」控制项';
              }
            }
          }
        }
      }
      return '';
    }
    if (sym === '~' || sym === '=') {
      const lockWhy = mgrOrgLockBlock(base, op);
      if (lockWhy) return lockWhy;
      if (sym === '~') {
        const np = weNormCatField(op.parts || []);
        let c = String(np[0] || '').trim();
        const t = String(np[1] || '').trim();
        if (c && !catDef(c) && CAT_ALIAS[c]) c = CAT_ALIAS[c][0];
        if (c && t) {
          const loc = weLocateItem(base, c, t);
          if (loc && loc.ok && loc.item) {
            if (loc.item.lock === true) return '「' + String(loc.item.title || t) + '」已锁定，助手不改它';
            if (isPlayerItem(loc.item)) {
              for (const seg of (np.slice(2) || [])) {
                const kv = weKV(seg);
                if (!kv) continue;
                const kk = kv.k.replace(/\s+/g, '');
                if (/^(名称|标题|性别|触发|触发词)$/.test(kk)) {
                  return '助手不修改玩家的「' + kk + '」控制项';
                }
              }
            }
          }
        }
      } else if (sym === '=') {
        const p = op.parts || [];
        const aTok = String(p[0] || '').trim();
        const bTok = String(p[1] || '').trim();
        const bToks = /[,，、]/.test(bTok) ? bTok.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) : [bTok];
        for (const tok of [aTok].concat(bToks)) {
          if (!tok) continue;
          const h = weRelResolve(base, tok);
          if (h && h.ok && h.item && h.item.lock === true) {
            return '「' + String(h.item.title || tok) + '」已锁定，助手不动与它相关的关系';
          }
        }
      }
      return '';
    }
    return '不支持的操作符号：' + sym;
  }
  function assistFilterDirOp(op, perm) {
    if (!op) return '无法解析方向行';
    if (perm === 'read') return '当前处于「仅讨论」模式，已拦截设定方向提案';
    if (op.sym === '!' && perm !== 'edit') return '当前处于「设定创作」模式，仅允许新增设定方向（标记达成需切至「设定编辑」）';
    if (op.sym === '+' && op.cat && isCatOff(op.cat)) return '分类「' + op.cat + '」已停用，已拦截新增方向';
    return '';
  }
  function assistParseReply(raw, perm, base, mode, bp) {
    const useMode = assistNormMode(mode);
    const cleaned = assistStripThink(raw);
    const weMatches = [];
    const deMatches = [];
    const bpMatches = [];
    const nxMatches = [];
    let text = cleaned.replace(/<world_edit>([\s\S]*?)<\/world_edit>/gi, (_, b) => {
      weMatches.push(String(b || ''));
      return '';
    });
    text = text.replace(/<dir_edit>([\s\S]*?)<\/dir_edit>/gi, (_, b) => {
      deMatches.push(String(b || ''));
      return '';
    });
    if (useMode === 'story') {
      text = text.replace(/<blueprint_edit>([\s\S]*?)<\/blueprint_edit>/gi, (_, b) => {
        bpMatches.push(String(b || ''));
        return '';
      });
      text = text.replace(/<next_edit>([\s\S]*?)<\/next_edit>/gi, (_, b) => {
        nxMatches.push(String(b || ''));
        return '';
      });
    }
    text = text.replace(/\n{3,}/g, '\n\n').trim();
    const worldLines = [];
    const blocked = [];
    const dirOps = [];
    const bpOps = [];
    let nextPatch = null;
    for (const block of weMatches) {
      for (const ln of block.split(/\r?\n/)) {
        const s = String(ln || '').trim();
        if (!s) continue;
        if (worldLines.length >= ASSIST_MAX_OPS) {
          blocked.push({ raw: s, why: '超出单次上限 ' + ASSIST_MAX_OPS + ' 行' });
          continue;
        }
        if (typeof isAtLine === 'function' && isAtLine(s)) {
          blocked.push({ raw: s, why: '当前助手仅操作设定条目与设定方向，不改剧情/玩家账目' });
          continue;
        }
        const op = weParseLine(s);
        if (!op) continue;
        const why = assistFilterWorldOp(op, perm, base);
        if (why) blocked.push({ raw: s, why });
        else worldLines.push(s);
      }
    }
    for (const block of deMatches) {
      for (const ln of block.split(/\r?\n/)) {
        const s = String(ln || '').trim();
        if (!s) continue;
        if (dirOps.length >= ASSIST_MAX_OPS) {
          blocked.push({ raw: s, why: '方向提案超出单次上限' });
          continue;
        }
        const op = assistParseDirLine(s);
        if (!op) continue;
        const why = assistFilterDirOp(op, perm);
        if (why) blocked.push({ raw: s, why });
        else dirOps.push(op);
      }
    }
    if (useMode === 'story') {
      const bpCur = bp || ((typeof readBlueprint === 'function') ? readBlueprint() : null);
      for (const block of bpMatches) {
        for (const ln of block.split(/\r?\n/)) {
          const s = String(ln || '').trim();
          if (!s) continue;
          if (bpOps.length >= ASSIST_MAX_OPS) {
            blocked.push({ raw: s, why: '蓝图提案超出单次上限' });
            continue;
          }
          const op = (typeof bpParseEditLine === 'function') ? bpParseEditLine(s) : null;
          if (!op) continue;
          const why = (typeof bpFilterEditOp === 'function') ? bpFilterEditOp(op, perm, bpCur) : '';
          if (why) blocked.push({ raw: s, why });
          else bpOps.push(op);
        }
      }
      for (const block of nxMatches) {
        const np = (typeof bpParseNextBlock === 'function') ? bpParseNextBlock(block) : null;
        if (!np) continue;
        if (perm === 'read') {
          blocked.push({ raw: '<next_edit>（' + np.beats.length + ' 拍）', why: '当前处于「仅讨论」模式，已拦截下一步剧情节拍提案' });
        } else {
          if (!nextPatch) nextPatch = { mode: np.mode, beats: np.beats.slice(0, NEXT_BEAT_MAX) };
          else nextPatch.beats = nextPatch.beats.concat(np.beats).slice(0, NEXT_BEAT_MAX);
        }
      }
    }
    const hasProposal = worldLines.length > 0 || dirOps.length > 0 || bpOps.length > 0 || !!nextPatch || blocked.length > 0;
    const storyNow = (typeof readStory === 'function') ? readStory() : null;
    const bpNow = bp || ((typeof readBlueprint === 'function') ? readBlueprint() : null);
    const proposal = hasProposal ? {
      id: assistNewId('ap'),
      perm,
      mode: useMode,
      baseSig: useMode === 'story' ? assistStateSig(base, bpNow, storyNow) : weStable(normBase(base)),
      worldLines,
      dirOps,
      bpOps,
      nextPatch,
      blocked,
      applied: false,
      undone: false,
      appliedAt: 0,
      appliedSummary: '',
    } : null;
    return { text: text || (proposal ? '已为你整理好以下待审核变更单，请核对勾选后应用：' : ''), proposal };
  }

  /* ---- 沙盒预演、勾选应用与一键撤销 ---- */
  function assistGetChecks(proposal) {
    if (!proposal) return { w: {}, d: {}, b: {}, n: {} };
    if (!assistChecks[proposal.id]) {
      const w = {}, d = {}, b = {}, n = {};
      (proposal.worldLines || []).forEach((_, i) => { w[i] = true; });
      (proposal.dirOps || []).forEach((_, i) => { d[i] = true; });
      (proposal.bpOps || []).forEach((_, i) => { b[i] = true; });
      ((proposal.nextPatch && proposal.nextPatch.beats) || []).forEach((_, i) => { n[i] = true; });
      assistChecks[proposal.id] = { w, d, b, n };
    } else {
      if (!assistChecks[proposal.id].b) {
        assistChecks[proposal.id].b = {};
        (proposal.bpOps || []).forEach((_, i) => { assistChecks[proposal.id].b[i] = true; });
      }
      if (!assistChecks[proposal.id].n) {
        assistChecks[proposal.id].n = {};
        ((proposal.nextPatch && proposal.nextPatch.beats) || []).forEach((_, i) => { assistChecks[proposal.id].n[i] = true; });
      }
    }
    return assistChecks[proposal.id];
  }
  function assistCatCount(base, catName, subName) {
    const nm = String(catName || '').trim();
    if (!nm || !base) return 0;
    const c = (base.cats || []).find((x) => String(x.name || '').trim() === nm);
    if (!c) return 0;
    let items = (c.items || []).filter((it) => it && !it.rel && !isPlayerItem(it));
    const sn = String(subName || '').trim();
    if (sn && nm !== '地理环境') items = items.filter((it) => String(it.sub || '') === sn);
    return items.length;
  }
  function assistApplyDirOpsToList(goals, dirOps, base) {
    const next = normGoals(JSON.parse(JSON.stringify(goals || { v: 4, list: [] })));
    const statuses = [];
    let changed = false;
    for (const op of (dirOps || [])) {
      if (op.sym === '+') {
        const item = {
          id: newId(),
          kind: op.kind || 'auto',
          text: op.text,
          cat: op.cat || '',
          sub: op.sub || '',
          need: op.kind === 'build' ? (op.need || 0) : 0,
          target: op.kind !== 'build' ? (op.target || '') : '',
          on: true,
          done: false,
          from: 0,
          base: op.kind === 'build' ? assistCatCount(base, op.cat || '', op.sub || '') : 0,
        };
        const beforeLen = next.list.length;
        next.list.push(item);
        const normed = normGoals(next);
        if (normed.list.length === beforeLen) {
          statuses.push({ op, ok: false, why: '已有相同设定方向，跳过重复' });
        } else {
          next.list = normed.list;
          changed = true;
          statuses.push({ op, ok: true, label: '新增方向：' + op.text });
        }
      } else if (op.sym === '!') {
        const kw = String(op.text || '').trim();
        const hit = next.list.find((g) => goalAlive(g) && (String(g.text || '').indexOf(kw) >= 0 || (g.target && g.target.indexOf(kw) >= 0)));
        if (!hit) {
          statuses.push({ op, ok: false, why: '未找到匹配的活跃设定方向' });
        } else {
          hit.done = true;
          changed = true;
          statuses.push({ op, ok: true, label: '标记达成：' + hit.text });
        }
      }
    }
    return { nextGoals: next, statuses, changed };
  }
  function assistPreviewProposal(proposal, checks, base, goals, bp, story) {
    const baseNow = normBase(base);
    const work = normBase(JSON.parse(JSON.stringify(baseNow)));
    const perm = assistNormPerm(proposal && proposal.perm);
    const isStory = !!(proposal && proposal.mode === 'story');
    const bpNow = bp || ((typeof readBlueprint === 'function') ? readBlueprint() : null);
    const storyNow = story || ((typeof readStory === 'function') ? readStory() : null);
    const chk = checks || assistGetChecks(proposal);
    const curSig = isStory ? assistStateSig(baseNow, bpNow, storyNow) : weStable(baseNow);
    const stale = !!(proposal && proposal.baseSig && curSig !== proposal.baseSig && weStable(baseNow) !== proposal.baseSig);
    const worldItems = [];
    const selectedOps = [];
    (proposal.worldLines || []).forEach((raw, idx) => {
      const checked = chk.w[idx] !== false;
      const op = weParseLine(raw);
      const filterWhy = assistFilterWorldOp(op, perm, work);
      const item = { idx, raw, checked, ok: true, skipWhy: '', label: raw };
      if (!checked) {
        item.ok = false;
        item.skipWhy = '未勾选';
      } else if (filterWhy) {
        item.ok = false;
        item.skipWhy = filterWhy;
      } else if (op) {
        const rOne = weApply([op], {
          allowAdd: true, manual: true, base: work, dry: true, noFx: true, silent: true,
          maxOps: ASSIST_MAX_OPS, maxNew: ASSIST_MAX_OPS,
          allowAuthorPlan: isStory,
        });
        if (rOne.done && rOne.done.length) {
          const d0 = rOne.done[0];
          const fmt = weFormatOpLabel(raw, d0.title, d0.updated);
          item.label = fmt.brief || raw;
          item.body = fmt.body || '';
          selectedOps.push(op);
        } else {
          item.ok = false;
          item.skipWhy = (rOne.skip && rOne.skip[0] && rOne.skip[0].why) || '无改动或前置条目未勾选';
        }
      }
      worldItems.push(item);
    });
    const diff = maintDiff(baseNow, work);
    const selDirOps = [];
    const dirItems = [];
    (proposal.dirOps || []).forEach((op, idx) => {
      const checked = chk.d[idx] !== false;
      const fWhy = assistFilterDirOp(op, perm);
      if (!checked) {
        dirItems.push({ idx, op, checked: false, ok: false, skipWhy: '未勾选' });
      } else if (fWhy) {
        dirItems.push({ idx, op, checked: true, ok: false, skipWhy: fWhy });
      } else {
        selDirOps.push(op);
        dirItems.push({ idx, op, checked: true, ok: true, skipWhy: '' });
      }
    });
    const dirRes = assistApplyDirOpsToList(goals, selDirOps, work);
    let dPtr = 0;
    for (const di of dirItems) {
      if (di.checked && di.ok) {
        const st = dirRes.statuses[dPtr++];
        if (st && !st.ok) { di.ok = false; di.skipWhy = st.why; }
      }
    }

    const bpItems = [];
    const selBpOps = [];
    (proposal.bpOps || []).forEach((op, idx) => {
      const checked = (!chk.b || chk.b[idx] !== false);
      const fWhy = (typeof bpFilterEditOp === 'function') ? bpFilterEditOp(op, perm, bpNow) : '';
      if (!checked) {
        bpItems.push({ idx, op, checked: false, ok: false, skipWhy: '未勾选', label: op.raw || '' });
      } else if (fWhy) {
        bpItems.push({ idx, op, checked: true, ok: false, skipWhy: fWhy, label: op.raw || '' });
      } else {
        selBpOps.push(op);
        bpItems.push({ idx, op, checked: true, ok: true, skipWhy: '', label: op.raw || '' });
      }
    });
    const bpRes = (selBpOps.length && typeof bpApplyEditOps === 'function')
      ? bpApplyEditOps(bpNow, selBpOps, perm)
      : { nextBp: bpNow, statuses: [], changed: false, diffSummary: [] };
    let bPtr = 0;
    for (const bi of bpItems) {
      if (bi.checked && bi.ok) {
        const st = bpRes.statuses[bPtr++];
        if (st) {
          if (st.label) bi.label = st.label;
          if (!st.ok) { bi.ok = false; bi.skipWhy = st.why || '无改动'; }
        }
      }
    }

    const nextItems = [];
    const selBeats = [];
    const np = proposal.nextPatch || null;
    if (np && Array.isArray(np.beats)) {
      np.beats.forEach((beat, idx) => {
        const checked = (!chk.n || chk.n[idx] !== false);
        const ok = checked && perm !== 'read';
        nextItems.push({
          idx,
          beat,
          checked,
          ok,
          skipWhy: !checked ? '未勾选' : (perm === 'read' ? '仅讨论模式拦截' : ''),
          label: '[' + (beat.who ? (beat.who + ' · ') : '') + beat.type + '] ' + beat.text,
        });
        if (ok) selBeats.push({ id: beat.id || newId(), type: beat.type, who: beat.who || '', text: beat.text });
      });
    }
    const nextChanged = selBeats.length > 0;
    const worldChanged = weStable(baseNow) !== weStable(work);
    const bpChanged = !!bpRes.changed;
    return {
      stale,
      work,
      nextGoals: dirRes.nextGoals,
      nextBp: bpRes.nextBp,
      nextBeatPatch: nextChanged ? { mode: (np && np.mode === 'append') ? 'append' : 'replace', beats: selBeats } : null,
      diff,
      bpDiff: bpRes.diffSummary || [],
      worldItems,
      dirItems,
      bpItems,
      nextItems,
      worldChanged,
      dirChanged: dirRes.changed,
      bpChanged,
      nextChanged,
      canApply: (worldChanged || dirRes.changed || bpChanged || nextChanged) && !proposal.applied,
    };
  }
  function assistFindProposal(proposalId) {
    const ch = assistReadChat();
    for (const m of ch.msgs) {
      if (m.proposal && m.proposal.id === proposalId) return { chat: ch, msg: m, proposal: m.proposal };
    }
    return null;
  }
  function assistApplyProposal(proposalId, opts) {
    opts = opts || {};
    const found = assistFindProposal(proposalId);
    if (!found) return { ok: false, why: 'not_found' };
    const { chat, proposal } = found;
    if (proposal.applied) return { ok: false, why: 'already_applied' };
    const baseNow = normBase(readBase());
    const goalsNow = readGoals();
    const bpNow = (typeof readBlueprint === 'function') ? readBlueprint() : null;
    const storyNow = (typeof readStory === 'function') ? readStory() : null;
    if (opts.expectedRaw) {
      const matchLegacy = weStable(baseNow) === opts.expectedRaw;
      const matchFull = assistStateSig(baseNow, bpNow, storyNow) === opts.expectedRaw;
      if (!matchLegacy && !matchFull) {
        toast('warning', '数据刚发生变化，请重新确认变更单后再应用。');
        try { paintAssistSheet(); } catch (e) {}
        return { ok: false, why: 'stale' };
      }
    }
    const checks = opts.checks || assistGetChecks(proposal);
    const prev = assistPreviewProposal(proposal, checks, baseNow, goalsNow, bpNow, storyNow);
    if (!prev.worldChanged && !prev.dirChanged && !prev.bpChanged && !prev.nextChanged) {
      toast('info', '当前勾选的条目没有可应用的变更。');
      return { ok: false, why: 'no_changes' };
    }
    const worldDoneN = prev.worldItems.filter((x) => x.checked && x.ok).length;
    const dirDoneN = prev.dirItems.filter((x) => x.checked && x.ok).length;
    const bpDoneN = prev.bpItems.filter((x) => x.checked && x.ok).length;
    const nxDoneN = prev.nextItems.filter((x) => x.checked && x.ok).length;
    const summary = [
      bpDoneN ? ('蓝图 ' + bpDoneN + ' 项') : '',
      nxDoneN ? ('节拍 ' + nxDoneN + ' 拍') : '',
      worldDoneN ? ('设定 ' + worldDoneN + ' 项') : '',
      dirDoneN ? ('方向 ' + dirDoneN + ' 项') : '',
    ].filter(Boolean).join(' · ') || '无变更';
    assistWriteSnap({
      proposalId: proposal.id,
      base: JSON.parse(JSON.stringify(baseNow)),
      goals: JSON.parse(JSON.stringify(goalsNow)),
      blueprint: bpNow ? JSON.parse(JSON.stringify(bpNow)) : null,
      storyNext: (storyNow && storyNow.next) ? JSON.parse(JSON.stringify(storyNow.next)) : null,
      at: Date.now(),
      summary,
    });
    if (prev.worldChanged) {
      writeBase(prev.work);
    }
    if (prev.dirChanged) {
      writeGoals(prev.nextGoals);
    }
    if (prev.bpChanged && typeof writeBlueprint === 'function' && prev.nextBp) {
      writeBlueprint(prev.nextBp);
    }
    if (prev.nextChanged && prev.nextBeatPatch && typeof writeStory === 'function' && storyNow) {
      const st = readStory();
      const baseBeats = (prev.nextBeatPatch.mode === 'append' && Array.isArray(st.next.beats)) ? st.next.beats.slice() : [];
      const merged = baseBeats.concat(prev.nextBeatPatch.beats).slice(0, NEXT_BEAT_MAX);
      st.next = { text: storyNextTextOf(merged), beats: merged, keep: !!st.next.keep, at: Date.now() };
      writeStory(st);
      UI.nextDraft = null;
    }
    proposal.applied = true;
    proposal.undone = false;
    proposal.appliedAt = Date.now();
    proposal.appliedSummary = summary;
    assistWriteChat(chat);
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    try { paintAssistSheet(); } catch (e) {}
    toast('success', '已应用助手变更单：' + summary);
    return { ok: true, summary, worldChanged: prev.worldChanged, dirChanged: prev.dirChanged, bpChanged: prev.bpChanged, nextChanged: prev.nextChanged };
  }
  function assistUndoLast(proposalId) {
    const snap = assistReadSnap();
    if (!snap) { toast('info', '没有可撤销的助手应用记录。'); return { ok: false, why: 'no_snap' }; }
    if (proposalId && snap.proposalId !== proposalId) {
      toast('warning', '只能撤销最近一次助手应用。');
      return { ok: false, why: 'mismatch' };
    }
    writeBase(normBase(snap.base));
    writeGoals(normGoals(snap.goals));
    if (snap.blueprint && typeof writeBlueprint === 'function') {
      writeBlueprint(bpNorm(snap.blueprint));
    }
    if (snap.storyNext && typeof writeStory === 'function') {
      const st = readStory();
      st.next = snap.storyNext;
      writeStory(st);
      UI.nextDraft = null;
    }
    const found = assistFindProposal(snap.proposalId);
    if (found) {
      found.proposal.applied = false;
      found.proposal.undone = true;
      found.proposal.appliedAt = 0;
      assistWriteChat(found.chat);
    }
    assistWriteSnap(null);
    try { inject(); } catch (e) {}
    try { rerender(); } catch (e) {}
    try { paintAssistSheet(); } catch (e) {}
    toast('success', '已撤销助手应用：' + (snap.summary || '数据已原子还原'));
    return { ok: true };
  }

  /* ---- 发送对话 ---- */
  async function assistSend(text, opts) {
    opts = opts || {};
    const msgText = String(text == null ? '' : text).trim();
    if (!msgText) return { ok: false, why: 'empty' };
    if (assistBusy) { toast('info', '助手正在回复，请稍等…'); return { ok: false, why: 'busy' }; }
    if (isLegacyChat()) { toast('warning', '旧结构（只读）不支持设定助手。'); return { ok: false, why: 'legacy' }; }
    const chatKey0 = orgChatKey();
    const ch = assistReadChat();
    const perm = opts.perm ? assistNormPerm(opts.perm) : ch.perm;
    const mode = opts.mode ? assistNormMode(opts.mode) : ch.mode;
    ch.perm = perm;
    ch.mode = mode;
    const baseNow = normBase(readBase());
    const goalsNow = readGoals();
    const bpNow = (typeof readBlueprint === 'function') ? readBlueprint() : null;
    const storyNow = (typeof readStory === 'function') ? readStory() : null;
    const turnMsgs = ch.msgs.slice(-20).map((m) => ({
      role: m.role,
      content: m.content,
    })).concat([{ role: 'user', content: msgText }]);
    const sys = mode === 'story'
      ? assistStorySystemPrompt(perm, baseNow, goalsNow, bpNow, storyNow, turnMsgs)
      : assistSystemPrompt(perm, baseNow, goalsNow, turnMsgs);

    assistBusy = true;
    assistLastErr = '';
    const ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
    assistAbortCtrl = ctrl;
    ch.msgs.push({ id: assistNewId('am'), role: 'user', content: msgText, at: Date.now() });
    assistWriteChat(ch);
    assistDraftInput = '';
    try { paintAssistSheet(); } catch (e) {}

    try {
      const rawTxt = await orgCallModel(sys, msgText, {
        messages: turnMsgs,
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (chatKey0 && orgChatKey() !== chatKey0) return { ok: false, why: 'chat_changed' };
      if (ctrl && ctrl.signal.aborted) return { ok: false, why: 'aborted' };
      const parsed = assistParseReply(rawTxt, perm, normBase(readBase()), mode, (typeof readBlueprint === 'function') ? readBlueprint() : null);
      const ch2 = assistReadChat();
      ch2.msgs.push({
        id: assistNewId('am'),
        role: 'assistant',
        content: parsed.text,
        at: Date.now(),
        ...(parsed.proposal ? { proposal: parsed.proposal } : {}),
      });
      assistWriteChat(ch2);
      if (parsed.proposal) assistGetChecks(parsed.proposal);
      return { ok: true, proposal: parsed.proposal, text: parsed.text };
    } catch (e) {
      if (e && e.name === 'AbortError') {
        assistLastErr = '已停止生成';
        return { ok: false, why: 'aborted' };
      }
      const errMsg = String((e && e.message) || e).slice(0, 180);
      assistLastErr = errMsg;
      toast('warning', '助手调用失败：' + errMsg);
      return { ok: false, why: errMsg };
    } finally {
      if (assistAbortCtrl === ctrl) assistAbortCtrl = null;
      assistBusy = false;
      try { paintAssistSheet(); } catch (e) {}
    }
  }

  /* ---- 抽屉 UI ---- */
  function assistProposalCardHtml(proposal, snap) {
    const baseNow = normBase(readBase());
    const goalsNow = readGoals();
    const bpNow = (typeof readBlueprint === 'function') ? readBlueprint() : null;
    const storyNow = (typeof readStory === 'function') ? readStory() : null;
    const checks = assistGetChecks(proposal);
    const prev = assistPreviewProposal(proposal, checks, baseNow, goalsNow, bpNow, storyNow);
    const canUndo = !!(snap && snap.proposalId === proposal.id);
    const pid = esc(proposal.id);
    const isStory = proposal.mode === 'story';
    const permMetaMap = isStory ? ASSIST_STORY_PERM_META : ASSIST_PERM_META;
    const modeTag = isStory ? '编剧共创 · ' : '';
    const headState = proposal.applied
      ? ('已应用（' + esc(proposal.appliedSummary || '') + '）')
      : (proposal.undone ? '已撤销（可重新勾选应用）' : ('待审核变更单 · ' + modeTag + esc((permMetaMap[proposal.perm] || {}).label || proposal.perm)));
    const hasAnyRow = !!((proposal.worldLines && proposal.worldLines.length)
      || (proposal.dirOps && proposal.dirOps.length)
      || (proposal.bpOps && proposal.bpOps.length)
      || (proposal.nextPatch && proposal.nextPatch.beats && proposal.nextPatch.beats.length));
    let h = '<div class="sjda-assistcard' + (proposal.applied ? ' is-applied' : '') + '" data-sjda-assistcard="' + pid + '">';
    h += '<div class="sjda-assistcard-h"><b>' + headState + '</b>';
    if (!proposal.applied && hasAnyRow) {
      h += '<span class="sjda-grow"></span>'
        + '<button class="sjda-mini" data-sjda-assistall="' + pid + '" data-v="1">全选</button>'
        + '<button class="sjda-mini" data-sjda-assistall="' + pid + '" data-v="0">全不选</button>';
    }
    h += '</div>';
    if (prev.stale && !proposal.applied) {
      h += '<div class="sjda-assiststale">数据已变化，以下预览已按最新状态重算。</div>';
    }
    if (prev.bpItems && prev.bpItems.length) {
      h += '<div class="sjda-assistsec"><div class="sjda-assistsect">长篇蓝图（' + prev.bpItems.length + '）</div>';
      for (const bi of prev.bpItems) {
        h += '<label class="sjda-assistrow' + (bi.ok ? '' : ' is-skip') + '">'
          + '<input type="checkbox" data-sjda-assistchk="b:' + pid + ':' + bi.idx + '"' + (bi.checked ? ' checked' : '') + (proposal.applied ? ' disabled' : '') + '>'
          + '<span class="sjda-assistrow-t">' + esc(bi.label || bi.op.raw) + (bi.skipWhy ? (' <em class="sjda-assistwhy">（' + esc(bi.skipWhy) + '）</em>') : '') + '</span>'
          + '</label>';
      }
      h += '</div>';
    }
    if (prev.nextItems && prev.nextItems.length) {
      const mLbl = (proposal.nextPatch && proposal.nextPatch.mode === 'append') ? '追加' : '替换';
      h += '<div class="sjda-assistsec"><div class="sjda-assistsect">下一步剧情节拍 · ' + mLbl + '（' + prev.nextItems.length + '）</div>';
      for (const ni of prev.nextItems) {
        h += '<label class="sjda-assistrow' + (ni.ok ? '' : ' is-skip') + '">'
          + '<input type="checkbox" data-sjda-assistchk="n:' + pid + ':' + ni.idx + '"' + (ni.checked ? ' checked' : '') + (proposal.applied ? ' disabled' : '') + '>'
          + '<span class="sjda-assistrow-t">' + esc(ni.label) + (ni.skipWhy ? (' <em class="sjda-assistwhy">（' + esc(ni.skipWhy) + '）</em>') : '') + '</span>'
          + '</label>';
      }
      h += '</div>';
    }
    if (prev.worldItems.length) {
      h += '<div class="sjda-assistsec"><div class="sjda-assistsect">设定条目 / 关系（' + prev.worldItems.length + '）</div>';
      for (const it of prev.worldItems) {
        const bodyBit = (!it.skipWhy && it.body) ? (' <em class="sjda-assistwhy">· ' + esc(String(it.body).slice(0, 72)) + '</em>') : '';
        h += '<label class="sjda-assistrow' + (it.ok ? '' : ' is-skip') + '">'
          + '<input type="checkbox" data-sjda-assistchk="w:' + pid + ':' + it.idx + '"' + (it.checked ? ' checked' : '') + (proposal.applied ? ' disabled' : '') + '>'
          + '<span class="sjda-assistrow-t">' + esc(it.label || it.raw) + bodyBit + (it.skipWhy ? (' <em class="sjda-assistwhy">（' + esc(it.skipWhy) + '）</em>') : '') + '</span>'
          + '</label>';
      }
      h += '</div>';
    }
    if (prev.dirItems.length) {
      h += '<div class="sjda-assistsec"><div class="sjda-assistsect">设定方向（' + prev.dirItems.length + '）</div>';
      for (const di of prev.dirItems) {
        const lbl = (di.op.sym === '!' ? '标记达成：' : '新增方向：') + di.op.text + (di.op.cat ? ('（' + di.op.cat + (di.op.sub ? ('·' + di.op.sub) : '') + '）') : '');
        h += '<label class="sjda-assistrow' + (di.ok ? '' : ' is-skip') + '">'
          + '<input type="checkbox" data-sjda-assistchk="d:' + pid + ':' + di.idx + '"' + (di.checked ? ' checked' : '') + (proposal.applied ? ' disabled' : '') + '>'
          + '<span class="sjda-assistrow-t">' + esc(lbl) + (di.skipWhy ? (' <em class="sjda-assistwhy">（' + esc(di.skipWhy) + '）</em>') : '') + '</span>'
          + '</label>';
      }
      h += '</div>';
    }
    const df = prev.diff || {};
    const dAdded = Array.isArray(df.added) ? df.added : [];
    const dChanged = Array.isArray(df.changed) ? df.changed : [];
    const dRelAdd = Array.isArray(df.relsAdded) ? df.relsAdded : [];
    const dRelRem = Array.isArray(df.relsRemoved) ? df.relsRemoved : [];
    const dTotal = dAdded.length + dChanged.length + dRelAdd.length + dRelRem.length;
    if (!proposal.applied && dTotal > 0) {
      h += '<details class="sjda-assistdet"><summary>变更明细预览（' + dTotal + ' 项）</summary>';
      for (const ad of dAdded) {
        h += '<div class="sjda-assistdiff"><b>＋ ' + esc(ad.cat + (ad.sub ? ('·' + ad.sub) : '') + ' · ' + ad.title) + '</b>'
          + (ad.fields ? ('<div>' + esc(String(ad.fields).slice(0, 140)) + '</div>') : '') + '</div>';
      }
      for (const ch of dChanged) {
        h += '<div class="sjda-assistdiff"><b>～ ' + esc(ch.cat + ' · ' + ch.title) + '</b>';
        for (const f of (ch.fields || []).concat(ch.ctrls || [])) {
          h += '<div>' + esc(f.k) + '：' + esc(String(f.old || '空').slice(0, 60)) + ' → <b>' + esc(String(f.new || '空').slice(0, 60)) + '</b></div>';
        }
        h += '</div>';
      }
      for (const ra of dRelAdd) {
        const roles = [ra.ab ? (ra.a + ':' + ra.ab) : '', ra.ba ? (ra.b + ':' + ra.ba) : ''].filter(Boolean).join(' / ');
        h += '<div class="sjda-assistdiff"><b>＋ 关系 · ' + esc(ra.a + ' ↔ ' + ra.b + (ra.label ? (' [' + ra.label + ']') : '')) + '</b>'
          + (roles ? ('<div>' + esc(roles) + '</div>') : '') + '</div>';
      }
      for (const rr of dRelRem) {
        const roles = [rr.ab ? (rr.a + ':' + rr.ab) : '', rr.ba ? (rr.b + ':' + rr.ba) : ''].filter(Boolean).join(' / ');
        h += '<div class="sjda-assistdiff"><b>－ 关系 · ' + esc(rr.a + ' ↔ ' + rr.b + (rr.label ? (' [' + rr.label + ']') : '')) + '</b>'
          + (roles ? ('<div>' + esc(roles) + '</div>') : '') + '</div>';
      }
      h += '</details>';
    }
    if (proposal.blocked && proposal.blocked.length) {
      h += '<details class="sjda-assistdet is-warn"><summary>已按权限拦截 ' + proposal.blocked.length + ' 条</summary>';
      for (const b of proposal.blocked) {
        h += '<div class="sjda-assistdiff">' + esc(b.raw) + ' — <span class="sjda-assistwhy">' + esc(b.why) + '</span></div>';
      }
      h += '</details>';
    }
    const applySig = isStory ? assistStateSig(baseNow, bpNow, storyNow) : weStable(baseNow);
    h += '<div class="sjda-assistcard-f">';
    if (!proposal.applied) {
      h += '<button class="sjda-btn sjda-btn-primary" data-sjda-assistapply="' + pid + '" data-sig="' + esc(applySig) + '"' + (prev.canApply ? '' : ' disabled') + '>确认应用</button>';
    }
    if (canUndo) {
      h += '<button class="sjda-btn" data-sjda-assistundo="' + pid + '">撤销本次应用</button>';
    }
    h += '</div></div>';
    return h;
  }
  function assistBodyHtml() {
    const ch = assistReadChat();
    const snap = assistReadSnap();
    const isStory = ch.mode === 'story';
    const permMetaMap = isStory ? ASSIST_STORY_PERM_META : ASSIST_PERM_META;
    const permMeta = permMetaMap[ch.perm] || permMetaMap.create;
    const modelLbl = orgModelLabel() || '当前主模型';
    let h = '<div class="sjda-assisttop">'
      + '<div class="sjda-assistmodes">'
      + '<button class="sjda-assistpill' + (!isStory ? ' is-on' : '') + '" data-sjda-assistmode="world">设定共创</button>'
      + '<button class="sjda-assistpill' + (isStory ? ' is-on' : '') + '" data-sjda-assistmode="story">编剧共创</button>'
      + '</div>'
      + '<span class="sjda-grow"></span>'
      + '<button class="sjda-mini" data-sjda-assistclear="1">清空</button>'
      + '</div>'
      + '<div class="sjda-assisttop" style="padding-top:0">'
      + '<div class="sjda-assistperms">'
      + ASSIST_PERMS.map((p) => {
          const m = permMetaMap[p];
          return '<button class="sjda-assistpill' + (ch.perm === p ? ' is-on' : '') + '" data-sjda-assistperm="' + p + '">' + esc(m.label) + '</button>';
        }).join('')
      + '</div></div>'
      + '<div class="sjda-assistmeta">' + esc(permMeta.hint) + ' · 模型：' + esc(modelLbl) + '</div>'
      + '<div class="sjda-assistmsgs" data-sjda-assistmsgs="1">';
    if (!ch.msgs.length) {
      if (isStory) {
        const sq1 = '我有以下故事想法，请帮我起草总纲、第一幕节点和 2 条伏笔（<blueprint_edit>）：';
        const sq2 = '结合当前场景和最近剧情，帮我设计 3 条下一步剧情节拍草案（<next_edit>，模式:替换）';
        h += '<div class="sjda-assistempty">编剧共创模式会读取你的<b>完整长篇蓝图（含幕后真相）</b>、当前场景、最近正文与人物长期规划；所有变更先审单勾选再落盘。'
          + '<div class="sjda-assistquicks">'
          + '<button class="sjda-mini" data-sjda-assistquick="' + esc(sq1) + '">示例：起草蓝图</button>'
          + '<button class="sjda-mini" data-sjda-assistquick="' + esc(sq2) + '">示例：拆下一步节拍</button>'
          + '</div></div>';
      } else {
        const q1 = '帮我设计一个门派或组织，配套首领、驻地、代表器物和相互关系';
        const q2 = '根据我目前的设定库，推荐 2 个可以补充的冲突点和设定方向';
        h += '<div class="sjda-assistempty">和副 API 多轮聊需求，满意后再整理成「待审核变更单」勾选落盘（不会自动改库）。'
          + '<div class="sjda-assistquicks">'
          + '<button class="sjda-mini" data-sjda-assistquick="' + esc(q1) + '">示例：成套设计组织</button>'
          + '<button class="sjda-mini" data-sjda-assistquick="' + esc(q2) + '">示例：推荐补充方向</button>'
          + '</div></div>';
      }
    } else {
      for (const m of ch.msgs) {
        h += '<div class="sjda-assistmsg is-' + m.role + '">'
          + (m.content ? ('<div class="sjda-assistbubble">' + esc(m.content).replace(/\n/g, '<br>') + '</div>') : '')
          + (m.proposal ? assistProposalCardHtml(m.proposal, snap) : '')
          + '</div>';
      }
    }
    if (assistBusy) {
      h += '<div class="sjda-assistmsg is-assistant"><div class="sjda-assistbubble is-busy">正在思考与生成提案…</div></div>';
    }
    if (assistLastErr) {
      h += '<div class="sjda-assiststale">' + esc(assistLastErr) + '</div>';
    }
    const quicksHtml = isStory
      ? '<button class="sjda-mini" data-sjda-assistquick="请把刚才讨论的剧情方案整理成可审核的蓝图变更单（<blueprint_edit>）。">整理蓝图变更单</button>'
        + '<button class="sjda-mini" data-sjda-assistquick="玩家最近的行动有些跑偏，请结合当前场景与最近正文顺势调整后续大纲或节点（<blueprint_edit>）。">玩家跑偏顺势改纲</button>'
        + '<button class="sjda-mini" data-sjda-assistquick="请把刚才敲定的桥段拆成 2–4 条下一步剧情节拍草案（<next_edit>，模式:追加）。">拆成下一步节拍</button>'
        + '<button class="sjda-mini" data-sjda-assistquick="请为本段剧情配套补充相关新设定或修订人物长期规划（<world_edit>）。">配套建设定与规划</button>'
      : '<button class="sjda-mini" data-sjda-assistquick="请把刚才讨论的方案整理成可审核的变更单（<world_edit>）。">📋 整理成变更单</button>'
        + '<button class="sjda-mini" data-sjda-assistquick="请把刚才讨论的方案转为设定方向（<dir_edit>）。">🧭 转为设定方向</button>';
    const ph = isStory ? '说说你的故事想法、想怎么调整大纲或拆节拍…（Ctrl+Enter 发送）' : '说说想创什么设定或想怎么改…（Ctrl+Enter 发送）';
    h += '</div>'
      + '<div class="sjda-assistfoot">'
      + '<div class="sjda-assistquicks">' + quicksHtml + '</div>'
      + '<div class="sjda-assistcomposer">'
      + '<textarea class="sjda-textarea sjda-assistin" data-sjda-assistin="1" rows="2" placeholder="' + ph + '">' + esc(assistDraftInput) + '</textarea>'
      + (assistBusy
        ? '<button class="sjda-btn" data-sjda-assiststop="1">停止</button>'
        : '<button class="sjda-btn sjda-btn-primary" data-sjda-assistsend="1">发送</button>')
      + '</div></div>';
    return h;
  }
  function paintAssistSheet() {
    const sh = sheetEl();
    if (!sh) return;
    const body = sh.querySelector('[data-sjda-assistwrap="1"]');
    if (!body) return;
    const msgsBefore = sh.querySelector('[data-sjda-assistmsgs="1"]');
    const inpBefore = sh.querySelector('[data-sjda-assistin="1"]');
    if (inpBefore) assistDraftInput = inpBefore.value;
    body.innerHTML = assistBodyHtml();
    const msgsAfter = sh.querySelector('[data-sjda-assistmsgs="1"]');
    if (msgsAfter) { try { msgsAfter.scrollTop = msgsAfter.scrollHeight; } catch (e) {} }
    void msgsBefore;
  }
  function openAssistSheet(entry, opts) {
    opts = opts || {};
    assistEntryCtx = entry || '';
    const ch = assistReadChat();
    let dirty = false;
    if (entry === 'story' || entry === 'blueprint') {
      if (ch.mode !== 'story') { ch.mode = 'story'; dirty = true; }
      if (ch.perm === 'read') { ch.perm = 'create'; dirty = true; }
    } else if (entry === 'dir') {
      if (ch.mode !== 'world') { ch.mode = 'world'; dirty = true; }
      if (ch.perm === 'read') { ch.perm = 'create'; dirty = true; }
    }
    if (dirty) assistWriteChat(ch);
    if (opts.prefill != null) assistDraftInput = String(opts.prefill);
    const sh = openSheet({
      title: assistReadChat().mode === 'story' ? '副 API 编剧共创助手' : '副 API 设定助手',
      body: '<div class="sjda-assistwrap" data-sjda-assistwrap="1">' + assistBodyHtml() + '</div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>',
      onOpen: (el) => {
        const box = el.querySelector('.sjda-sheetbox');
        if (box) box.classList.add('sjda-assistbox');
        const msgs = el.querySelector('[data-sjda-assistmsgs="1"]');
        if (msgs) { try { msgs.scrollTop = msgs.scrollHeight; } catch (e) {} }
      },
    });
    if (opts.autoSend && opts.prefill && String(opts.prefill).trim()) {
      setTimeout(() => { try { assistSend(opts.prefill); } catch (e) {} }, 0);
    }
    return sh;
  }
  /* ---------- 面板关系操作（v4.0.0：固定关系；prompt 选对象 + 自由称谓）---------- */
  /* ---------- v4.0.2 关系双向称谓对话框（角色关系 / 势力关系） ----------
   * 两个方向各填一个称谓（都必填）；第二栏旁「同词」把第一栏一键抄过去。
   * 上下文记在 rlDlg：{ kind, a, b, isA, edit, oab, oba }。 */
  let rlDlg = null;
  function openRelLabelSheet(ctx) {
    if (!ctx) return;
    relAddDlg = null;
    rlDlg = ctx;
    const isEdit = !!ctx.edit;
    const body = ''
      + '<div class="sjda-sheetnote" style="margin-top:0">' + esc(ctx.hint || '') + '</div>'
      + '<div class="sjda-field">'
      + '<label class="sjda-flabel">对方是此人的什么<span class="sjda-freq">*</span><span class="sjda-formnote">如 同学 / 盟友</span></label>'
      + '<input class="sjda-input sjda-finput" data-sjda-rl-my placeholder="" value="' + esc(ctx.myLabel || '') + '">'
      + '</div>'
      + '<div class="sjda-field">'
      + '<label class="sjda-flabel">此人是对方的什么<span class="sjda-freq">*</span><span class="sjda-formnote">如 同桌 / 盟友；相同就点「同词」</span></label>'
      + '<div class="sjda-frow"><input class="sjda-input sjda-finput" data-sjda-rl-back placeholder="" value="' + esc(ctx.backLabel || '') + '">'
      + '<button class="sjda-btn" data-sjda-rlsame="1">同词</button></div>'
      + '</div>'
      + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>';
    openSheet({
      title: (isEdit ? '改' : '添加') + (ctx.kind === 'role' ? '角色关系' : '势力关系'),
      body: body,
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-rlok="1">' + (isEdit ? '保存' : '添加') + '</button>',
    });
  }
  function relLabelSame() {
    const sh = sheetEl();
    if (!sh) return;
    const a = sh.querySelector('[data-sjda-rl-my]'), b = sh.querySelector('[data-sjda-rl-back]');
    if (!a || !b) return;
    const v = String(a.value || '').trim();
    if (!v) { toast('warning', '先填上面那栏（对方是此人的什么）。'); return; }
    b.value = v;
  }
  function relLabelErr(msg) {
    const sh = sheetEl();
    const e = sh ? sh.querySelector('[data-sjda-rlerr]') : null;
    if (!e) return;
    e.textContent = msg || '';
    e.style.display = msg ? 'block' : 'none';
  }
  function relLabelOk() {
    const sh = sheetEl();
    if (!sh || !rlDlg) return;
    const ia = sh.querySelector('[data-sjda-rl-my]'), ib = sh.querySelector('[data-sjda-rl-back]');
    const my = String((ia && ia.value) || '').trim();
    const back = String((ib && ib.value) || '').trim();
    if (!my) { relLabelErr('第一栏必填：对方是此人的什么（如 同学 / 盟友）'); return; }
    if (!back) { relLabelErr('第二栏也要填：此人是对方的什么（相同就点「同词」）'); return; }
    const d = rlDlg;
    const base = readBase();
    let r = null;
    if (d.edit) {
      const rc = relCatOf(base);
      const e = rc && (rc.items || []).find((x) => x && x.rel && x.rel.kind === d.kind
        && ((x.rel.a === d.a && x.rel.b === d.b) || (x.rel.a === d.b && x.rel.b === d.a))
        && String(x.rel.ab || '') === d.oab && String(x.rel.ba || '') === d.oba);
      if (!e) { relLabelErr('没找到这条关系（可能已被删除）。'); return; }
      const nAb = d.isA ? back : my, nBa = d.isA ? my : back;
      e.rel.ab = nAb; e.rel.ba = nBa;
      e.title = relTitle(titleOf(base, e.rel.a), titleOf(base, e.rel.b), nAb, nBa);
      r = { ok: true };
    } else {
      /* a=对方 b=此人：甲称(ab)=a 是 b 的 X=第一栏；乙称(ba)=b 是 a 的 Y=第二栏 */
      r = relUpsert(base, d.kind, d.a, d.b, my, back);
    }
    if (!r || !r.ok) { relLabelErr((r && r.why) || '关系没保存成功'); return; }
    rlDlg = null;
    closeSheet();
    writeBase(base); inject(); rerender();
    toast('success', r.existed ? '这条关系已经有了。' : (d.edit ? '已更新关系称谓。' : '关系已保存。'));
  }
  /* ---------- v4.0.3 加关系「选条目」对话框（不再打名字；只能从对应分类里选） ----------
   * 每个关系字段一枚规格：目标分类 / 二级 / 谁当 a（关系里的「甲」）/ 要填几栏称谓。
   * first:'target' = a 端是选中的条目；first:'self' = a 端是当前条目。 */
  const REL_PICK_SPEC = {
    affil:     { kind: 'affil',  cat: '势力组织', sub: '',     first: 'self',   labels: 1, title: '添加所属势力', lab: '身份 / 职位', labHint: '必填，如 学生 / 成员' },
    place:     { kind: 'place',  cat: '地理环境', sub: '',     first: 'self',   labels: 1, labOptional: true, title: '添加位置', editTitle: '更改位置', lab: '地点标签', labHint: '可留空，如 主校区 / 分校区 / 总部' },
    member:    { kind: 'affil',  cat: '角色',     sub: '人物', first: 'target', labels: 1, title: '添加主要成员', lab: '身份 / 职位', labHint: '必填，如 学生 / 成员' },
    own:       { kind: 'own',    cat: '器物',     sub: '',     first: 'target', labels: 0, title: '添加器物',     editTitle: '更换器物' },
    owner:     { kind: 'own',    cat: '角色',     sub: '人物', first: 'self',   labels: 0, title: '选择归属角色', editTitle: '更换归属角色' },
    master:    { kind: 'master', cat: '角色',     sub: '人物', first: 'self',   labels: 0, title: '选择主人',     editTitle: '更换主人' },
    pet:       { kind: 'master', cat: '角色',     sub: '动物', first: 'target', labels: 0, title: '添加宠物',     editTitle: '更换宠物' },
    aboutRole: { kind: 'about',  cat: '角色',     sub: '人物', first: 'self',   labels: 0, title: '关联人物',     editTitle: '更改关联人物' },
    aboutOrg:  { kind: 'about',  cat: '势力组织', sub: '',     first: 'self',   labels: 0, title: '关联势力',     editTitle: '更改关联势力' },
    aboutGeo:  { kind: 'about',  cat: '地理环境', sub: '',     first: 'self',   labels: 0, title: '关联地理环境', editTitle: '更改关联地理环境' },
    role:      { kind: 'role',   cat: '角色',     sub: '人物', first: 'target', labels: 2, title: '添加角色关系' },
    addr:      { kind: 'addr',   cat: '地理环境', sub: '',     first: 'self',   labels: 0, title: '选择常住地址', editTitle: '更换常住地址' },
    orgrel:    { kind: 'orgrel', cat: '势力组织', sub: '',     first: 'target', labels: 2, title: '添加势力关系' },
  };
  let relAddDlg = null;

  function relGeoPath(base, it) {
    return geoAncestors(base, it).map((x) => String(x.title || '').trim()).filter(Boolean)
      .concat([String(it.title || '').trim()]).join(' > ');
  }
  /* 关系里给玩家条目加标注（候选 / 关系行显示用；注入文本里不加，免 AI 把「（玩家）」当名字一部分）。 */
  function playerTagged(base, id, txt) {
    const loc = findItemById(base, id);
    return String(txt == null ? '' : txt) + ((loc && isPlayerItem(loc.item)) ? '（玩家）' : '');
  }
  function relPickCands(base, spec, selfId) {
    const c = (base.cats || []).find((x) => x.name === spec.cat);
    const def = catDef(spec.cat);
    const dsub = (def && def.defaultSub) || '';
    return ((c && c.items) || []).filter((x) => x && !x.rel && x.id !== selfId
      && (!spec.sub || String(x.sub || dsub) === spec.sub));
  }
  function openRelAddSheet(key, base, selfItem, cands, extra) {
    const spec = REL_PICK_SPEC[key];
    const oldT = (extra && extra.oldTargetId) || '';
    const oldLb = (extra && extra.oldLabel) || '';
    rlDlg = null;
    relAddDlg = { key: key, spec: spec, selfId: selfItem.id, oldTargetId: oldT, oldLabel: oldLb };
    const selfName = titleOf(base, selfItem.id) || '';
    const opts = '<option value="">（从下面选一个）</option>' + cands.map((it) => {
      const txt = spec.cat === '地理环境' ? relGeoPath(base, it) : (String(it.title || '') + (isPlayerItem(it) ? '（玩家）' : ''));
      return '<option value="' + esc(it.id) + '"' + (it.id === oldT ? ' selected' : '') + '>' + esc(txt) + '</option>';
    }).join('');
    let labHtml = '';
    if (spec.labels === 1) {
      labHtml = '<div class="sjda-field">'
        + '<label class="sjda-flabel">' + esc(spec.lab) + (spec.labOptional ? '' : '<span class="sjda-freq">*</span>') + '<span class="sjda-formnote">' + esc(spec.labHint || '') + '</span></label>'
        + '<input class="sjda-input sjda-finput" data-sjda-rl-one placeholder="" value="' + esc(oldLb) + '">'
        + '</div>';
    } else if (spec.labels === 2) {
      labHtml = '<div class="sjda-field">'
        + '<label class="sjda-flabel">对方是此人的什么<span class="sjda-freq">*</span><span class="sjda-formnote">如 同学 / 盟友</span></label>'
        + '<input class="sjda-input sjda-finput" data-sjda-rl-my placeholder="">'
        + '</div>'
        + '<div class="sjda-field">'
        + '<label class="sjda-flabel">此人是对方的什么<span class="sjda-freq">*</span><span class="sjda-formnote">如 同桌 / 盟友；相同就点「同词」</span></label>'
        + '<div class="sjda-frow"><input class="sjda-input sjda-finput" data-sjda-rl-back placeholder="">'
        + '<button class="sjda-btn" data-sjda-rlsame="1">同词</button></div>'
        + '</div>';
    }
    const subTxt = spec.cat + (spec.sub ? ' · ' + spec.sub : '');
    openSheet({
      title: oldT ? (spec.editTitle || ('改' + spec.title)) : spec.title,
      body: '<div class="sjda-sheetnote" style="margin-top:0">' + (oldT ? '改「' : '给「') + esc(selfName) + '」' + (oldT ? '的这条关系' : '添加关系') + '：只列出「' + esc(subTxt) + '」里已有的条目（要去别处先建）。</div>'
        + '<div class="sjda-field">'
        + '<label class="sjda-flabel">选择条目<span class="sjda-freq">*</span></label>'
        + '<select class="sjda-input sjda-finput" data-sjda-rl-target>' + opts + '</select>'
        + '</div>'
        + labHtml
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-rladdok="1">' + (oldT ? '保存' : '添加') + '</button>',
    });
  }
  function relAddOk() {
    const sh = sheetEl();
    if (!sh || !relAddDlg) return;
    const d = relAddDlg, spec = d.spec;
    const sel = sh.querySelector('[data-sjda-rl-target]');
    const targetId = sel ? String(sel.value || '') : '';
    if (!targetId) { relLabelErr('先从列表里选一个条目。'); return; }
    const base = readBase();
    const locT = findItemById(base, targetId);
    if (!locT) { relLabelErr('选中的条目不存在了（可能刚被删）。'); return; }
    const one = sh.querySelector('[data-sjda-rl-one]');
    const myEl = sh.querySelector('[data-sjda-rl-my]');
    const bkEl = sh.querySelector('[data-sjda-rl-back]');
    const oneV = String((one && one.value) || '').trim();
    const my = String((myEl && myEl.value) || '').trim();
    const back = String((bkEl && bkEl.value) || '').trim();
    if (spec.labels === 1 && !spec.labOptional && !oneV) { relLabelErr('「' + spec.lab + '」必填，如 学生 / 成员'); return; }
    if (spec.labels === 2) {
      if (!my) { relLabelErr('第一栏必填：对方是此人的什么（如 同学 / 盟友）'); return; }
      if (!back) { relLabelErr('第二栏也要填：此人是对方的什么（相同就点「同词」）'); return; }
    }
    const oldT = d.oldTargetId || '';
    const sameTarget = !!oldT && targetId === oldT;
    if (sameTarget && spec.kind !== 'place') { relLabelErr('选的还是原来那一个；要删请点「删」。'); return; }
    const selfId = d.selfId;
    const aId = spec.first === 'target' ? targetId : selfId;
    const bId = spec.first === 'target' ? selfId : targetId;
    const ab = spec.labels === 1 ? oneV : (spec.labels === 2 ? my : '');
    const ba = spec.labels === 2 ? back : '';
    /* 先校验新端点合法（免得删了旧的却建不上新的）。 */
    const locA = findItemById(base, aId), locB = findItemById(base, bId);
    if (!locA || !locB || !relEndsOk(spec.kind, locA, locB)) {
      relLabelErr('这两个条目之间不允许「' + ((REL_DEFS[spec.kind] && REL_DEFS[spec.kind].label) || spec.kind) + '」关系。');
      return;
    }
    if (oldT && !sameTarget) {
      const oldA = spec.first === 'target' ? oldT : selfId;
      const oldB = spec.first === 'target' ? selfId : oldT;
      const rd = relDelete(base, spec.kind, oldA, oldB, '', '', { noFx: true });
      if (!rd || !rd.ok) { relLabelErr('原来的关系找不到了（可能已被删）。'); return; }
    }
    const r = relUpsert(base, spec.kind, aId, bId, ab, ba);
    if (!r || !r.ok) { relLabelErr((r && r.why) || '关系没保存成功'); return; }
    relAddDlg = null;
    closeSheet();
    writeBase(base); inject(); rerender();
    if (spec.kind === 'place') {
      const mg = (r.names || []).map((x) => x.from + ' → ' + x.to);
      if (mg.length) { toast('success', '位置已保存，并按地理层级合并：' + mg.join('；')); return; }
      if (r.absorbed) {
        const t = ((r.names || [])[0] || {}).to || '';
        toast('success', t ? '已有更具体的地点（' + t + '），这条位置已并入。' : '已有更具体的地点，这条位置已并入。');
        return;
      }
    }
    toast('success', oldT ? '已更改关系。' : (r.existed ? '这条关系已经有了。' : '关系已保存。'));
  }
  function panelRelAdd(key, itemId) {
    /* v4.0.1（方案 A）：新建页直接点「＋ 添加xx」→ 先按「添加」同一套校验落盘（拿 id），再选关系。 */
    if (!itemId) {
      const nid0 = saveItemV2({ keepEdit: true });
      if (!nid0 || typeof nid0 !== 'string') return;
      itemId = nid0;
    }
    const spec = REL_PICK_SPEC[key];
    if (!spec) { toast('warning', '不认的关系类型。'); return; }
    const base = readBase();
    const loc = findItemById(base, itemId);
    if (!loc) { toast('warning', '找不到这一条设定（可能已被删除）。'); return; }
    const cands = relPickCands(base, spec, loc.item.id);
    if (!cands.length) {
      toast('warning', '还没有可选的「' + spec.cat + (spec.sub ? ' · ' + spec.sub : '') + '」条目 —— 先去建一个，再回来加关系。');
      return;
    }
    openRelAddSheet(key, base, loc.item, cands);
  }
  function panelRelDel(attrVal) {
    const parts = String(attrVal || '').split('|');
    const kind = parts[0] || '';
    const a = parts[1] || '', b = parts[2] || '';
    const ab = decodeURIComponent(parts[3] || '');
    const ba = decodeURIComponent(parts[4] || '');
    const base = readBase();
    const r = relDelete(base, kind, a, b, ab, ba);
    if (!r.ok) { toast('warning', r.why || '没找到这条关系'); return; }
    writeBase(base); inject(); rerender();
    toast('success', '已删除关系（可在「最近删除」里恢复）。');
  }
  function panelRelEdit(attrVal) {
    const parts = String(attrVal || '').split('|');
    const kind = parts[0] || '';
    if (kind === 'role' || kind === 'orgrel') {
      /* v4.0.2：改名走同一个双向称谓对话框（预填当前两栏）。attr = kind|a|b|enc(ab)|enc(ba)。 */
      const a = parts[1] || '', b = parts[2] || '';
      const oab = decodeURIComponent(parts[3] || '');
      const oba = decodeURIComponent(parts[4] || '');
      const base = readBase();
      const selfId0 = parts[5] || UI.itemId || a;
      const isA0 = selfId0 === a;
      const otherId0 = isA0 ? b : a;
      const selfName0 = titleOf(base, selfId0) || '';
      const otherName0 = titleOf(base, otherId0) || '';
      openRelLabelSheet({
        kind: kind, a: a, b: b, isA: isA0, edit: true, oab: oab, oba: oba,
        myLabel: isA0 ? oba : oab, backLabel: isA0 ? oab : oba,
        hint: '改「' + selfName0 + '」与「' + otherName0 + '」的关系：两个方向各填一个称谓（可以不同）。',
      });
      return;
    }
    if (REL_PICK_SPEC[kind] && kind !== 'affil') {
      /* v4.0.4：own / owner / master / pet / about* 的「改」= 换对象（选条目框预选当前）。 */
      const selfId = parts[1] || '', otherId = parts[2] || '';
      const base = readBase();
      const locS = findItemById(base, selfId), locT = findItemById(base, otherId);
      if (!locS || !locT) { toast('warning', '这条关系已失效（条目可能被删了）。'); return; }
      const spec = REL_PICK_SPEC[kind];
      const cands = relPickCands(base, spec, selfId);
      if (!cands.length) { toast('warning', '还没有可选的「' + spec.cat + (spec.sub ? ' · ' + spec.sub : '') + '」条目。'); return; }
      const extra = { oldTargetId: otherId };
      if (kind === 'place') {
        const row0 = (relIndex(base).placeBy[selfId] || []).find((x) => x.id === otherId);
        extra.oldLabel = row0 ? (row0.label || '') : '';
      }
      openRelAddSheet(kind, base, locS.item, cands, extra);
      return;
    }
    const selfId = parts[1] || '', otherId = parts[2] || '';
    if (kind !== 'affil') { toast('info', '这一种关系请删掉后重加（称谓是双向的）。'); return; }
    const base = readBase();
    const cur = relIndex(base).affilBy[selfId] || [];
    const row = cur.find((x) => x.id === otherId);
    openPromptSheet({
      title: '身份 / 职位',
      label: '身份 / 职位',
      value: row ? (row.label || '') : '',
      placeholder: '如 学生 / 成员',
      okText: '保存',
      onOk: (v) => {
        const label = String(v || '').trim();
        if (!label) return '身份/职位必填，如 学生';
        return () => {
          const b2 = readBase();
          const r = relUpsert(b2, 'affil', selfId, otherId, label, '');
          if (!r.ok) { toast('warning', r.why || '没保存成功'); return; }
          writeBase(b2); inject(); rerender();
          toast('success', '已更新身份 / 职位。');
        };
      },
    });
  }


  /* 设定方向（2026-12-04 由「剧情方向」改造）。
   * 语义换了，键也换：旧 sjda_plot_dirs 存的是"这几轮往哪走"，
   * 搬进新语义会读成"要做的事"，全是错的 —— 所以**不复用、不迁移**。
   *
   * 一条 = 一句话 + 可选分类 + 可选条数：
   *   text  想建成什么（「城南医院需要外科医生，要求女性」）
   *   cat   落到哪个分类（空 = 由 AI 判断）
   *   need  要几条（0 = 不限）
   *   done  作者手动勾「已达成」—— 脚本没有语义判断力，不猜
   */
  /* v2.33.1：**稳定 id**（同一文本永远同一 id）—— 设定方向条目录入时缺 id 用它兜底。 */
  function prefIdOf(text) {
    let h = 5381;
    const s = String(text);
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) & 0x7fffffff;
    return 'p' + h.toString(36);
  }
  const GOAL_KEY = 'sjda_setgoals';
  const GOAL_TEXT_MAX = 120;           // 一条方向的文本上限（一句话的规划，不写成设定）

  /* 第几条 AI 回复（从 0 起）。纯函数，只读 chat。 */
  function aiDepth() {
    const arr = ctx().chat;
    if (!Array.isArray(arr)) return 0;
    let n = 0;
    for (const m of arr) if (m && !m.is_user) n++;
    return n;
  }

  /* 一条目标是否还在跟踪：没关掉、没手动勾达成、也没被自动判定达成。
   * ⚠️ 用 done 而不是删掉 —— 建完的目标留着能查"当初要的是什么"。 */
  function goalAlive(g) {
    if (!g) return false;
    if (g.on === false) return false;
    if (g.done === true) return false;
    if (goalAutoDone(g)) return false;
    return true;
  }

  function normGoals(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const list = [];
    for (const x of (Array.isArray(src.list) ? src.list : [])) {
      if (!x || typeof x !== 'object') continue;
      const text = String(x.text == null ? '' : x.text).trim().slice(0, GOAL_TEXT_MAX);
      if (!text) continue;
      /* v2.2.0 / v3.2.0：方向分三类 —— build 建条目 / modify 改条目 / auto 自动判断（AI 自己决定新建还是修改）。
       * 老数据没有 kind → build，一字不改。modify 用 target（条目标题）锁定要改哪条；
       * auto 的 target 可选（填了优先改它，留空由 AI 找）。同一目标只留一个修改方向（后加的丢弃）。 */
      const kindRaw = String(x.kind || '');
      const kind = (kindRaw === 'modify') ? 'modify' : (kindRaw === 'auto' ? 'auto' : 'build');
      const cat = String(x.cat == null ? '' : x.cat).trim().slice(0, 24);
      const sub = String(x.sub == null ? '' : x.sub).trim().slice(0, 24);
      const target = (kind !== 'build')
        ? String(x.target == null ? '' : x.target).trim().slice(0, 24) : '';
      const dupKey = (kind === 'modify') ? ('M|' + cat + '|' + (target || text))
        : (kind === 'auto') ? ('A|' + cat + '|' + (sub ? sub + '|' : '') + text) : ('B|' + cat + '|' + sub + '|' + text);
      if (list.some((y) => y._dup === dupKey)) continue;
      const item = {
        /* id 只在"改 / 删 / 启停 / 勾完成"时需要。老数据没有 → 用文本派生的稳定 id
         *（不能用 newId()：每次读都换一个，按钮点了就对不上目标）。 */
        id: String(x.id == null ? '' : x.id).trim() || prefIdOf(dupKey),
        kind: kind,
        text: text,
        cat: cat,
        /* modify / auto 不受「要几条」约束（改写或自动判断不是纯新建），归一化时清零。 */
        need: (kind !== 'build') ? 0 : Math.max(0, Math.min(99, parseInt(x.need, 10) || 0)),
        on: x.on !== false,
        done: x.done === true,
        from: Math.max(0, parseInt(x.from, 10) || 0),
        /* 建设类计数基线（v3.1.1）：need 是「这个方向要新增几条」——原有条目不算进度。
         * -1 = 老数据（首次读取时用当前分类条数补作基线，见 readGoals）。 */
        base: (kind !== 'build') ? 0
          : ((x.base == null || x.base === '') ? -1 : Math.max(0, parseInt(x.base, 10) || 0)),
        _dup: dupKey,
      };
      /* 稀疏存储：target 只服务修改 / 自动判断类（老文件格式不变，build 条目不长这个字段）。 */
      if (kind !== 'build' && target) item.target = target;
      /* v4.0.0：二级（角色·人物 / 势力组织·宗门帮派…）；稀疏存储，空不写。 */
      if (sub) item.sub = sub;
      list.push(item);
    }
    /* _dup 只活在归一化内部（去重键），落盘前剥掉 —— 老数据归一化后再写回不会多个字段。 */
    for (const y of list) delete y._dup;
    return { v: 4, list: list };
  }
  function readGoals() {
    let out;
    try {
      const raw = meta()[GOAL_KEY];
      if (typeof raw !== 'string' || !raw) return normGoals(null);
      const parsed = JSON.parse(raw);
      /* v3.1.1 迁移：老数据的建设类方向没有 base（计数基线）→ 用当前分类条数补上。
       * 只把 base 写回原始结构（不重排 / 不补 kind 字段），老文件其余原样不动。
       * 这样「原分类已有 1 条 + 选择新增 1 条」不会再被当成已够而什么都不建。 */
      let dirty = false;
      if (parsed && Array.isArray(parsed.list)) {
        for (const src of parsed.list) {
          if (!src || typeof src !== 'object') continue;
          if (src.kind === 'modify' || src.kind === 'auto') continue;
          if (src.base == null || src.base === '') {
            const t = String(src.text == null ? '' : src.text).trim();
            if (!t) continue;
            src.base = goalCatCount(String(src.cat == null ? '' : src.cat).trim().slice(0, 24), String(src.sub == null ? '' : src.sub).trim().slice(0, 24));
            dirty = true;
          }
        }
      }
      out = normGoals(parsed);
      if (dirty) {
        try {
          meta()[GOAL_KEY] = JSON.stringify(parsed);
          schedulePersist();
        } catch (e) { /* 迁移写回失败不影响本次读取 */ }
      }
    } catch (e) { warn('解析设定方向失败（按空处理，不覆盖原文）', e); return normGoals(null); }
    return out;
  }
  function writeGoals(d) {
    try { meta()[GOAL_KEY] = JSON.stringify(normGoals(d)); schedulePersist(); }
    catch (e) { warn('写设定方向失败', e); }
  }

  /* 某分类下的非关系条目数（建设方向的进度基线用）。 */
  function goalCatCount(catName, subName) {
    const nm = String(catName || '').trim();
    if (!nm) return 0;
    const c = ((readBase().cats) || []).find((x) => String(x.name || '').trim() === nm);
    if (!c) return 0;
    let items = (c.items || []).filter((it) => it && !it.rel && !isPlayerItem(it));
    const sn = String(subName || '').trim();
    /* 地理环境按整类（含各级子条目）计；其余按 (分类, 二级)。 */
    if (sn && nm !== '地理环境') items = items.filter((it) => String(it.sub || '') === sn);
    return items.length;
  }
  /* 目标在某分类下的新增进度（v3.1.1：need 是「这个方向要新增几条」——
   * 原有条目不算进度，避免「原分类已有 1 条 + 选择生成 1 条」被误判已够而什么都不建）。 */
  function goalProgress(g) {
    if (!g.cat) return null;
    const c = ((readBase().cats) || []).find((x) => String(x.name || '').trim() === String(g.cat).trim());
    if (!c) return { n: 0, base: 0, added: 0, exists: false };
    let items = (c.items || []).filter((it) => it && !it.rel);
    const sn = String(g.sub || '').trim();
    if (sn && String(g.cat).trim() !== '地理环境') items = items.filter((it) => String(it.sub || '') === sn);
    const n = items.length;
    const b = Number(g.base);
    const base = Math.max(0, Math.min(n, Number.isFinite(b) && b >= 0 ? b : 0));
    return { n: n, base: base, added: Math.max(0, n - base), exists: true };
  }
  /* 建设类方向是否已自动达成：该分类里「新建出来的条数」够了。
   * 用「衍生」而不是写死 done：删条目 / 回滚让条数掉回去时，方向会自动恢复跟踪。 */
  function goalAutoDone(g) {
    if (!g || g.kind !== 'build') return false;
    if (!g.cat || !g.need) return false;
    const pr = goalProgress(g);
    return !!(pr && pr.added >= g.need);
  }
  /* 修改类方向的当前条目（帮 AI 定位分类 / 现有正文；目标不在设定里时返回 null）。 */
  function goalTargetInfo(g) {
    const t = String(g && g.target != null ? g.target : '').trim();
    if (!t) return null;
    for (const c of (readBase().cats || [])) {
      if (g.cat && String(c.name || '').trim() !== String(g.cat).trim()) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        if (g.sub && String(it.sub || '') !== String(g.sub)) continue;
        if (String(it.title || '').trim() === t) return { cat: String(c.name || ''), item: it };
      }
    }
    return null;
  }

  /* v3.2.1：设定方向需要的「相关现有条目全文」。
   * 为什么要单独注入：<world_auto> 只注入命中触发词的条目 —— 目标条目未必在其中，
   * AI 看不到全文时写 `~ 分类｜标题｜正文:新正文` 只能凭残影整段覆盖（把原设定写丢）。
   * 取哪些：修改类 / 自动判断（填了目标）→ 目标条目全文；建设类 / 自动判断 → 目标分类下全部条目全文；
   * 自动判断没填分类 / 目标找不到 → 全部条目。去重 + 总量上限（超了截断并写明还有几条没列）。 */
  function goalContextText() {
    const goals = readGoals().list.filter(goalAlive);
    if (!goals.length) return '';
    const base = readBase();
    const picked = [];
    const seen = new Set();
    const addItem = (catName, it) => {
      if (!it || it.rel || !isItemOn(it)) return;
      const key = String(catName) + '|' + String(it.id || it.title || '');
      if (seen.has(key)) return;
      seen.add(key);
      picked.push({ cat: String(catName || ''), item: it });
    };
    const addCat = (catName) => {
      for (const c of (base.cats || [])) {
        if (catName && String(c.name || '').trim() !== String(catName).trim()) continue;
        for (const it of (c.items || [])) addItem(c.name, it);
      }
    };
    for (const g of goals) {
      if (g.kind === 'modify' || (g.kind === 'auto' && g.target)) {
        const info = goalTargetInfo(g);
        if (info) addItem(info.cat, info.item);
        else addCat(g.cat);                 // 目标没找到：把该分类（或全部）给它看
      } else if (g.cat) {
        addCat(g.cat);
      } else if (g.kind === 'auto' || g.kind === 'build') {
        addCat('');
      }
    }
    if (!picked.length) return '';
    const CAP = 6000;
    const out = ['【相关现有条目（改 ~ 只改写出来的字段；保留仍成立的内容，别拿残缺印象把整条写丢）】'];
    let used = 0, cut = 0;
    for (const x of picked) {
      const title = String(x.item.title || '');
      const fl = itemFieldLines(x.cat, x.item);
      const block = '· 分类「' + x.cat + (x.item.sub ? '·' + x.item.sub : '') + '」｜标题「' + title + '」\n'
        + (fl.length ? fl.map((f) => '  ' + f.k + '：' + String(f.v).replace(/\n/g, '\n      ')).join('\n') : '  （还没填字段）');
      if (used + block.length > CAP && out.length > 1) { cut++; continue; }
      out.push(block);
      used += block.length;
    }
    if (cut) out.push('（还有 ' + cut + ' 条未列出 —— 本次先只处理已列出的）');
    return out.join('\n');
  }

  /* 生效中的目标（每行写清要做什么）。
   * ⚠️ 刻意**不写"还剩几轮""本轮走一小段"** —— 那是剧情的写法。
   * 设定方向是前瞻性的：它要求的是"把这些东西建出来"，
   * 不要求正文这一轮用它、更不要求剧情围着它转。 */
  function goalCatLabel(g) {
    const c = String((g && g.cat) || '').trim();
    const sb = String((g && g.sub) || '').trim();
    return c ? (c + (sb ? '·' + sb : '')) : '';
  }
  function goalLines() {
    const lines = [];
    for (const g of readGoals().list) {
      if (!goalAlive(g)) continue;
      /* ⚠️ 不要写成 `[分类]`：模型会把这个前缀照抄进 `+` 行（真机上已经这么干了），
       * 于是分类和标题粘成一个字段，整条被挡。用「分类「X」：」这种不像操作行的写法。 */
      if (g.kind === 'auto') {
        /* 自动判断类（v3.2.0）：作者只写要求，AI 自己看 <world_auto> 决定新建还是修改；
         * 做完写 ! 行报达成，脚本自动标记（完成判定归 AI 报告 + 脚本落 done）。 */
        const info = (g.target ? goalTargetInfo(g) : null);
        const gLabel0 = goalCatLabel(g);
        let line = '· 自动判断' + (gLabel0 ? ('「' + gLabel0 + '」') : '') + '：' + g.text;
        if (g.target) {
          line += '（目标条目「' + g.target + '」'
            + (info ? ('在分类「' + info.cat + '」——全文见下方相关现有条目') : '在设定里还没找到') + '）';
        } else {
          line += '（现有条目全文见下方相关现有条目）';
        }
        line += ' —— 先看相关现有条目：有能直接满足它的就用 ~ 改写它，没有就用 + 新建'
          + '（自己判断该新建还是修改）；~ 只改写出来的字段（先看全文，其余字段保留）；'
          + '满足后在 <world_edit> 里写一行 `! 设定方向｜' + g.text.replace(/[｜|]/g, ' ') + '｜达成`（脚本自动标记已达成）。';
        lines.push(line);
        continue;
      }
      if (g.kind === 'modify') {
        /* 修改类：锁定一个已有条目 + 改成什么样。AI 用 ~ 行执行（不占新增额度）；
         * 成功改写目标条目后由脚本自动标记达成（v3.1.1）。 */
        const info = goalTargetInfo(g);
        const catNow = goalCatLabel(g) || (info ? info.cat : '');
        const cur = info
          ? ('（分类「' + info.cat + '」；该条目全文见下方相关现有条目）')
          : '（设定里还没找到叫「' + (g.target || '?') + '」的条目 —— 找不到就先用 + 新建它，再改）';
        lines.push('· 改' + (catNow ? ('「' + catNow + '」') : '') + '「' + (g.target || '未填目标')
          + '」：' + g.text + '。' + cur
          + ' —— 用 ~ 改写这一条目（~ ' + (catNow || '分类') + '｜' + (g.target || '标题')
          + '｜字段:新值），只改写出来的字段（先读全文，其余字段保留不要写丢）；不占新增额度；改到位后自动标记已达成。');
        continue;
      }
      const gLabel = goalCatLabel(g);
      let line = '· ' + (gLabel ? ('分类「' + gLabel + '」：') : '') + g.text;
      if (g.need) {
        const pr = goalProgress(g);
        line += '（要新增 ' + g.need + ' 条' + (pr
          ? ('；已新增 ' + pr.added + ' 条' + (pr.added >= g.need ? '' : ('，还差 ' + (g.need - pr.added) + ' 条'))
            + '；该分类原有条目不算进度')
          : '') + '）';
      }
      lines.push(line);
    }
    return lines;
  }

  /* 本轮是否有设定方向在跟踪 —— 主 API 新增额度的闸门。
   * 有目标 = 作者明确要建新条目，额度放宽到 WE_MAX_NEW（5 条）；没有 = WE_BASE_NEW（3 条，不是 0，见 v1.6.1）。 */
  function goalActive() {
    return readGoals().list.some(goalAlive);
  }

  /* 设定方向块。独立槽位（key sjda_goal）。
   *
   * 与剧情层的分工：
   *   <plot>          作者口味 —— 影响"怎么写"
   *   <setting_goal>  作者要的设定 —— 影响"建什么"
   * 两者都不要求 AI 在正文里"演出来"。区别是前者影响每一句的写法，
   * 后者只影响记录时补哪些条目。
   *
   * ⚠️ 文案要害：必须让模型分清"建设定"与"写剧情"。
   *   写成"本轮要推进这个目标"→ 它会在正文里硬塞情节（v1.4 的方向就是这么用的）；
   *   写成"这是设定，正文不必用"→ 它可能根本不建。
   * 所以主句是**建**（真的建出来），副句才是**不必演**（别为它硬加戏）。 */
  function goalBlock() {
    const lines = goalLines();
    if (!lines.length) return '';
    const ctxText = goalContextText();
    return ['<setting_goal>',
      '（作者要**预先建好 / 改好**的设定（标「改」的是要改好的条目；标「自动判断」的是要 AI 自己决定新建还是修改）。'
      + '正文照常自然推进 —— 不必为了它们让谁特意出场、也不必特意提起；'
      + '但设定要**真的建出来 / 改到位**：这是**每轮必做**，写完正文前先逐条核对下面的方向与 <world_auto> 里的现有条目，'
      + '缺的用 + 新建、不符的用 ~ 改写；**即使正文没有出现新名字 / 没有变化，也不能跳过。**）',
      '做法：每轮顺手补 1~3 条，直到够数（一轮至少交付一条进度）。先看 <world_auto> 与下面的「相关现有条目全文」里有没有 —— '
      + '已有的用 ~ 补全或修正，没有的用 + 新建；标明条数的按「要新增」的条数补（原有条目不算进度）；'
      + '没标条数 / 没分类的按目标含义建到满足为止。标「改」的方向：用 ~ 改写对应条目（不受新增额度限制），改到位为止。'
      + '标「自动判断」的方向：自己看相关现有条目 —— 已有能直接满足它的就 ~ 改写它，没有就 + 新建；满足后**必须**写 ! 行报达成。'
      + '⚠️ `~` 只改写出来的字段（其余字段保留）；改写前先读下方相关现有条目，别把整条压成一句。',
      '完成：条数够 / 目标条目已被改写的方向由脚本**自动标记「已达成」**并停止出现；'
      + '「自动判断」类做完请写 `! 设定方向｜方向原文｜达成`（脚本据此自动标记，不用作者手动勾）；'
      + '若你认为其它方向已满足但没被自动识别，也写这一行。',
      '目标：',
      lines.join('\n'),
      ctxText,
      '</setting_goal>'].filter(Boolean).join('\n');
  }

  /* 挑条目存**基础模板**时，把「两端都在选中集合里」的关系一起带上（v2.4）。
   * 只选了一端就不带：另一半不在模板里，带过去就是"对方已删除"。 */
  function relsForPicked(base, ids) {
    if (!ids || !ids.size) return null;
    const rc = (base.cats || []).find((c) => String(c.name || '') === REL_CAT_NAME);
    if (!rc) return null;
    const items = (rc.items || []).filter((it) => it && it.rel
      && ids.has(String(it.rel.a || '')) && ids.has(String(it.rel.b || '')));
    if (!items.length) return null;
    return { id: newId(), name: REL_CAT_NAME, items: items.map((x) => JSON.parse(JSON.stringify(x))) };
  }

  function delItem(catId, itemId) {
    const base = readBase();
    const c = findCat(base, catId);
    if (!c) return;
    const item = (c.items || []).find((x) => x && x.id === itemId);
    if (!item) return;
    const r = deleteItemCascade(base, c.name, item, {});
    if (UI.itemId === itemId) { UI.itemId = null; }
    writeBase(base); inject(); rerender();
    toast('success', '已删除' + (r.removed.length > 1 ? '整棵子树共 ' + r.removed.length + ' 条' : '条目')
      + '（可在「最近删除」里恢复）' + (r.rels ? ' 连带删除 ' + r.rels + ' 条关联关系。' : ''));
  }

  /* --- 排序：同层相邻交换 --- */
  function moveInArray(arr, from, to) {
    if (from < 0 || to < 0 || from >= arr.length || to >= arr.length) return false;
    const [x] = arr.splice(from, 1);
    arr.splice(to, 0, x);
    return true;
  }

  function moveItem(catId, itemId, dir) {
    const base = readBase();
    const c = findCat(base, catId);
    if (!c) return;
    const arr = c.items || [];
    const it = arr.find((x) => x && x.id === itemId);
    if (!it || isPlayerItem(it)) return;
    const def = catDef(c.name);
    /* v6.5.0：同 sub 组内移动，并跳过玩家条目（玩家条目固定不动） */
    const groupKey = (x) => (def && def.subs ? String(x.sub || '') : '');
    const peers = arr.filter((x) => x && !x.rel && !isPlayerItem(x) && groupKey(x) === groupKey(it));
    const pi = peers.indexOf(it);
    const pj = pi + dir;
    if (pi < 0 || pj < 0 || pj >= peers.length) return;
    const other = peers[pj];
    const i = arr.indexOf(it), j = arr.indexOf(other);
    if (i < 0 || j < 0) return;
    arr[i] = other; arr[j] = it;
    writeBase(base); inject(); rerender();
  }

  /* --- 导出 / 导入（v2 便携格式）---
   * 导出：{ 版本:2, 分类:[{名称, 条目:[{标题, 二级?, 上级?, 字段{…}, 触发词?, 粘性?, 跟随?, 停用?, 锁定?}]}], 关系:[…] }
   * 导入：只收 版本 2（v1 → 报错并指路桌面编辑器）；全有或全无（任一错误拒收并列出全部错误）。 */
  /* 玩家 → 便携 `玩家` 对象（v5.0.0）：身份字段 + 金钱（币种/账户/负债，金额用可读表达式）+ 物品；关系仍在 关系 数组里按名称引用 */
  function playerToPortable(base, pl) {
    const ext = normPlayerExt(pl.playerExt);
    const o = { 名称: String(pl.title || '').trim() || PLAYER_DEFAULT_NAME };
    const F = pl.fields || {};
    for (const fd of PLAYER_FIELDS) {
      const k = fd.k;
      const v = String(F[k] == null ? '' : F[k]);
      if (v.trim()) o[k] = v;
    }
    const m = ext.money;
    const curById = {}; for (const c of m.currencies) curById[c.id] = c;
    const baseCur = curById[m.base] || m.currencies[0] || null;
    if (m.currencies.length) {
      const mo = { 币种: m.currencies.map((c) => {
        const co = { 名称: c.name, 单位: c.units.map((u) => ({ 名称: u.name, 进位: u.step })) };
        if (c.symbol) co.符号 = c.symbol;
        if (!baseCur || c.id !== baseCur.id) co.汇率 = c.rate;
        return co;
      }) };
      if (baseCur) mo.基准币种 = baseCur.name;
      if (m.accounts.length) mo.账户 = m.accounts.map((a) => { const c = curById[a.cur]; return { 名称: a.name, 币种: c ? c.name : '', 余额: c ? fmtMoney(c, a.balance) : String(a.balance) }; });
      if (m.debts.length) mo.负债 = m.debts.map((d) => {
        const c = curById[d.cur]; const one = { 债主: d.creditor, 金额: c ? fmtMoney(c, d.amount) : String(d.amount) };
        if (c) one.币种 = c.name;
        if (d.ref) { const loc = findItemById(base, d.ref); if (loc && loc.item) one.债主条目 = String(loc.item.title || ''); }
        if (d.note) one.说明 = d.note;
        return one;
      });
      o.金钱 = mo;
    }
    if (ext.items.length) o.物品 = ext.items.map((x) => {
      const io = { 名称: x.name, 数量: x.qty };
      if (x.loc) io.位置 = x.loc;
      if (x.note) io.说明 = x.note;
      if (x.relic) { const loc = findItemById(base, x.relic); if (loc && loc.item) io.器物 = String(loc.item.title || ''); }
      return io;
    });
    return o;
  }
  /* 便携 `玩家` 对象 → 玩家条目（塞进 base 角色分类；先于关系解析；出错记入 errors） */
  function playerFromPortable(base, obj, errors) {
    const W = '玩家';
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { errors.push('[' + W + '] 必须是对象'); return null; }
    let name = String(obj.名称 != null ? obj.名称 : '').trim();
    if (!name) { errors.push('[' + W + '] 缺必填「名称」'); return null; }
    if (name === PLAYER_LEGACY_NAME) name = PLAYER_DEFAULT_NAME;   // 旧默认「玩家」→ <user> 宏
    const fields = {};
    for (const fd of PLAYER_FIELDS) {
      const k = fd.k;
      if (obj[k] != null && String(obj[k]) !== '') fields[k] = String(obj[k]);
    }
    /* v6.5.0：兼容旧便携键「当前状态」→ 归一到「当前动作」 */
    if (obj.当前状态 != null && String(obj.当前状态) !== '' && !fields['当前动作']) fields['当前动作'] = String(obj.当前状态);
    const ext = emptyPlayerExt();
    const moneyIn = (obj.金钱 && typeof obj.金钱 === 'object') ? obj.金钱 : null;
    const curByName = {};
    if (moneyIn && Array.isArray(moneyIn.币种)) {
      moneyIn.币种.forEach((c, ci) => {
        if (!c || typeof c !== 'object') return;
        const nm = String(c.名称 == null ? '' : c.名称).trim();
        if (!nm) { errors.push('[' + W + '·金钱] 币种缺「名称」'); return; }
        const units = [];
        (Array.isArray(c.单位) ? c.单位 : []).forEach((u) => {
          const un = String(u && u.名称 != null ? u.名称 : (u == null ? '' : u)).trim();
          if (!un) return;
          const st = units.length === 0 ? 1 : Math.max(2, Math.floor(Number(u && u.进位) || 10));
          units.push({ name: un, step: st });
        });
        if (!units.length) units.push({ name: '元', step: 1 });
        const rateN = Number(c.汇率);
        const cur = { id: 'c' + (ci + 1), name: nm, symbol: String(c.符号 == null ? '' : c.符号).trim(), units, rate: (Number.isFinite(rateN) && rateN > 0) ? rateN : 1 };
        curByName[nm] = cur;
        ext.money.currencies.push(cur);
      });
      const baseName = String(moneyIn.基准币种 == null ? '' : moneyIn.基准币种).trim();
      ext.money.base = (curByName[baseName] && curByName[baseName].id) || (ext.money.currencies[0] ? ext.money.currencies[0].id : '');
      if (curByName[baseName]) curByName[baseName].rate = 1;
      const curOfName = (nm2, where) => { const c = curByName[String(nm2 == null ? '' : nm2).trim()]; if (!c) errors.push('[' + where + '] 币种「' + (nm2 || '(空)') + '」未定义'); return c || null; };
      (Array.isArray(moneyIn.账户) ? moneyIn.账户 : []).forEach((a, ai) => {
        if (!a || typeof a !== 'object') return;
        const an = String(a.名称 == null ? '' : a.名称).trim();
        if (!an) { errors.push('[' + W + '·金钱] 账户缺「名称」'); return; }
        const c = curOfName(a.币种, W + '·金钱 › ' + an);
        if (!c) return;
        const bal = parseMoneyExpr(c, a.余额 == null ? '0' : a.余额);
        if (bal == null || bal < 0) { errors.push('[' + W + '·金钱 › ' + an + '] 余额「' + a.余额 + '」解析失败'); return; }
        ext.money.accounts.push({ id: 'a' + (ai + 1), name: an, cur: c.id, balance: bal });
      });
      (Array.isArray(moneyIn.负债) ? moneyIn.负债 : []).forEach((d, di) => {
        if (!d || typeof d !== 'object') return;
        const cred = String(d.债主 == null ? '' : d.债主).trim();
        if (!cred) { errors.push('[' + W + '·金钱] 负债缺「债主」'); return; }
        const amtStr = d.金额 == null ? '' : String(d.金额);
        const c = (d.币种 != null && String(d.币种).trim()) ? curOfName(d.币种, W + '·金钱 › 负债 ' + cred) : currencyForExpr(ext.money, amtStr);
        if (!c) { errors.push('[' + W + '·金钱 › 负债 ' + cred + '] 看不出币种（金额要带单位或写「币种」）'); return; }
        const amt = parseMoneyExpr(c, amtStr);
        if (amt == null || amt <= 0) { errors.push('[' + W + '·金钱 › 负债 ' + cred + '] 金额「' + amtStr + '」解析失败'); return; }
        const one = { id: 'd' + (di + 1), creditor: cred, cur: c.id, amount: amt };
        const refName = String(d.债主条目 == null ? '' : d.债主条目).trim();
        if (refName) {
          for (const c2 of (base.cats || [])) {
            if (c2.name !== '角色' && c2.name !== '势力组织') continue;
            const hit = (c2.items || []).find((x) => x && !x.rel && String(x.title || '').trim() === refName);
            if (hit) { one.ref = hit.id; break; }
          }
          if (!one.ref) errors.push('[' + W + '·金钱 › 负债 ' + cred + '] 找不到债主条目「' + refName + '」');
        }
        if (d.说明 != null && String(d.说明).trim()) one.note = String(d.说明).trim();
        ext.money.debts.push(one);
      });
    }
    (Array.isArray(obj.物品) ? obj.物品 : []).forEach((x, ii) => {
      if (!x || typeof x !== 'object') return;
      const nm = String(x.名称 == null ? '' : x.名称).trim();
      if (!nm) { errors.push('[' + W + '·物品] 有物品缺「名称」'); return; }
      const qty = Math.floor(Number(x.数量 == null ? 1 : x.数量));
      if (!Number.isFinite(qty) || qty < 1) { errors.push('[' + W + '·物品 › ' + nm + '] 数量要是正整数'); return; }
      const one = { id: 'pi' + (ii + 1), name: nm, qty, loc: String(x.位置 == null ? '' : x.位置).trim() };
      if (x.说明 != null && String(x.说明).trim()) one.note = String(x.说明).trim();
      const relicName = String(x.器物 == null ? '' : x.器物).trim();
      if (relicName) {
        const rcat = (base.cats || []).find((c) => c.name === '器物');
        const hit = rcat && (rcat.items || []).find((y) => y && !y.rel && String(y.title || '').trim() === relicName);
        if (hit) one.relic = hit.id; else errors.push('[' + W + '·物品 › ' + nm + '] 找不到器物「' + relicName + '」');
      }
      ext.items.push(one);
    });
    const c = playerCatOf(base);
    if (!c) { errors.push('[' + W + '] 缺少角色分类'); return null; }
    c.items = c.items || [];
    const pi = { id: PLAYER_ID, title: name, sub: '人物', player: true, fields, playerExt: ext };
    c.items.push(pi);
    return pi;
  }
  function portableOfBase(base) {
    const cats = (base.cats || []).filter((c) => c.name !== REL_CAT_NAME).map((c) => {
      const def = catDef(c.name);
      return {
        名称: c.name,
        条目: (c.items || []).filter((it) => it && !isPlayerItem(it)).map((it) => {
          const o = { 标题: it.title };
          if (def && def.subs) o.二级 = String(it.sub || def.defaultSub || '');
          if (def && def.tree) {
            const anc = geoAncestors(base, it);
            if (it.parent && anc.length) o.上级 = anc.map((x) => String(x.title || '').trim()).join('/');
            /* v6.5.0：导出完整地理路径（含自身），导入按路径消歧 */
            const gp = geoPathTitles(base, it).join('/');
            if (gp) o.路径 = gp;
          }
          const f = {};
          for (const fd of fieldsOf(c.name, it.sub)) {
            if (fd.t === 'rel') continue;
            const v = (it.fields || {})[fd.k];
            if (v != null && String(v) !== '') f[fd.k] = String(v);
          }
          if (Object.keys(f).length) o.字段 = f;
          if (it.on === false) o.停用 = true;
          if (Array.isArray(it.trigger) && it.trigger.length) o.触发词 = it.trigger.slice();
          if (it.sticky != null && it.sticky !== '') o.粘性 = it.sticky;
          if (it.follow === true) o.跟随 = true;
          if (it.lock === true) o.锁定 = true;
          if (it.orgLock === true) o.禁整 = true;      // v5.1.0：禁止自动整理
          return o;
        }),
      };
    });
    const R = relIndex(base);
    const nm = (id) => titleOf(base, id) || '';
    /* v6.5.0：地理端点导出完整路径（同名地理可消歧） */
    const nmRel = (id) => {
      const loc = findItemById(base, id);
      if (loc && loc.cat === '地理环境' && loc.item) return geoPathTitles(base, loc.item).join('/');
      return nm(id);
    };
    const rels = [];
    for (const r of (R.role || [])) {
      const o = { 类型: '角色关系', 甲: nm(r.a), 乙: nm(r.b) };
      if (r.ab) o.甲称 = r.ab;
      if (r.ba) o.乙称 = r.ba;
      rels.push(o);
    }
    for (const aId of Object.keys(R.addrBy || {})) {
      const e = R.addrBy[aId];
      if (e) rels.push({ 类型: '常住地址', 角色: nm(aId), 地点: nmRel(e.id) });
    }
    for (const aId of Object.keys(R.ownerOf || {})) {
      const e = R.ownerOf[aId];
      if (e) rels.push({ 类型: '归属', 角色: nm(e.id), 器物: nm(aId) });
    }
    for (const aId of Object.keys(R.affilBy || {})) {
      for (const e of (R.affilBy[aId] || [])) rels.push({ 类型: '隶属', 角色: nm(aId), 势力: nm(e.id), 称谓: e.label || '' });
    }
    for (const r of (R.orgrel || [])) {
      const o = { 类型: '势力关系', 甲: nm(r.a), 乙: nm(r.b) };
      if (r.ab) o.甲称 = r.ab;
      if (r.ba) o.乙称 = r.ba;
      rels.push(o);
    }
    for (const aId of Object.keys(R.placeBy || {})) {
      for (const e of (R.placeBy[aId] || [])) {
        const o = { 类型: '位置', 势力: nm(aId), 地点: nmRel(e.id) };
        if (e.label) o.称谓 = e.label;
        rels.push(o);
      }
    }
    for (const aId of Object.keys(R.masterOf || {})) {
      const e = R.masterOf[aId];
      if (e) rels.push({ 类型: '主人', 角色: nm(e.id), 动物: nm(aId) });
    }
    for (const aId of Object.keys(R.aboutOf || {})) {
      for (const e of (R.aboutOf[aId] || [])) rels.push({ 类型: '关联', 历史: nm(aId), 对象: nmRel(e.id) });
    }
    const out = { 版本: 2, 分类: cats, 关系: rels };
    const pl = playerOf(base);
    if (pl) out.玩家 = playerToPortable(base, pl);
    return out;
  }
  function exportText() {
    return JSON.stringify(portableOfBase(readBase()), null, 2);
  }
  /* 旧结构（v1）原文导出（版本 1）—— 给桌面编辑器迁移用；绝不改写旧数据。 */
  function exportTextLegacy(raw) {
    const o = raw || readRawLegacy() || { v: 1, cats: [] };
    const cats = Array.isArray(o.cats) ? o.cats : [];
    const find = (id) => {
      for (const cc of cats) for (const x of (cc.items || [])) if (x && x.id === id) return { cat: cc.name, title: x.title };
      return null;
    };
    const portable = {
      版本: 1,
      分类: cats.map((c) => ({
        名称: c.name,
        条目: (c.items || []).map((it) => {
          const out = { 标题: it.title, 内容: it.body };
          if (it.on === false) out.停用 = true;
          if (Array.isArray(it.trigger) && it.trigger.length) out.触发词 = it.trigger.slice();
          if (it.sticky != null && it.sticky !== '') out.粘性 = it.sticky;
          if (it.follow === true) out.跟随 = true;
          if (it.rel && (String(it.rel.ab || '') || String(it.rel.ba || ''))) {
            const A = find(it.rel.a), B = find(it.rel.b);
            if (A && B) out.关系 = { 甲: A.title, 甲分类: A.cat, 乙: B.title, 乙分类: B.cat, 甲称: String(it.rel.ab || ''), 乙称: String(it.rel.ba || '') };
          }
          return out;
        }),
      })),
    };
    return JSON.stringify(portable, null, 2);
  }

  /* 带人话报错的解析（只收版本 2）。返回 {ok:true, base, report} 或 {ok:false, error}。 */
  const FMT_VER = 2;
  function parseImportEx(text) {
    const s = String(text == null ? '' : text).trim();
    if (!s) return { ok: false, error: '内容为空。先把导出的 JSON 粘贴进来。' };
    let raw;
    try { raw = JSON.parse(s); }
    catch (e) {
      const m = String(e && e.message || e);
      return { ok: false, error: '不是合法的 JSON：' + m + '\n（常见原因：粘贴时被截断、或混进了说明文字。请完整复制导出的全部内容）' };
    }
    if (Array.isArray(raw)) return { ok: false, error: '这是旧格式（纯数组，版本 1）：不能直接导入。\n旧数据请用桌面编辑器迁移成版本 2 后再导入。' };
    if (!raw || typeof raw !== 'object') {
      return { ok: false, error: '顶层既不是对象也不是数组（拿到的是 ' + (raw === null ? 'null' : typeof raw) + '）。' };
    }
    if (Array.isArray(raw.基础模板) || Array.isArray(raw.条目模板)) {
      return { ok: false, error: '这是一份**模板备份**（里面有「基础模板 / 条目模板」），不是单份设定。\n请到「设置 → 模板备份」里导入它。' };
    }
    const rawVer = (raw.版本 != null) ? raw.版本 : ((raw.v != null) ? raw.v : null);
    if (rawVer == null) {
      return { ok: false, error: '缺少版本号：导入只收「版本: 2」的设定文件。\n旧版（版本 1）请先在插件里导出旧数据，用桌面编辑器迁移成版本 2 后再导入。' };
    }
    if (Number(rawVer) !== FMT_VER) {
      return { ok: false, error: '这个文件是版本 ' + rawVer + '，不能直接导入（本版本只收版本 2）。\n请用桌面编辑器把旧数据迁移成版本 2 后再导入。' };
    }
    let port = raw;
    if (Array.isArray(raw.cats) && !Array.isArray(raw.分类)) {
      try { port = portableOfBase(normBase(raw)); } catch (e) { return { ok: false, error: '内部结构解析失败：' + e.message }; }
    }
    if (!Array.isArray(port.分类)) {
      return { ok: false, error: '结构不对：缺少「分类」数组。\n期望形如 {"版本":2,"分类":[{"名称":"…","条目":[{"标题":"…","字段":{…}}]}],"关系":[…]}' };
    }
    const errors = [];
    const base = emptyBase();
    const seenCat = {};
    const geoPending = [];
    const geoItems = [];
    for (const c of port.分类) {
      const cname = String(c && c.名称 != null ? c.名称 : '').trim();
      if (!catDef(cname)) { errors.push('分类「' + (cname || '(空)') + '」不在固定 8 类里（' + CAT_NAMES.join(' / ') + '）'); continue; }
      if (seenCat[cname]) { errors.push('分类「' + cname + '」出现多次'); continue; }
      seenCat[cname] = 1;
      const def = catDef(cname);
      const target = base.cats.find((x) => x.name === cname);
      const items = Array.isArray(c && c.条目) ? c.条目 : [];
      for (const it of items) {
        const title = String(it && it.标题 != null ? it.标题 : '').trim();
        const where = cname + ' › ' + (title || '(无标题)');
        if (!title) { errors.push('[' + cname + '] 有条目缺「标题」'); continue; }
        let sub = def.subs ? (def.defaultSub || def.subs[0]) : '';
        if (def.subs && it.二级 != null && String(it.二级).trim() !== '') {
          const cand = SUB_ALIAS[String(it.二级).trim()] || String(it.二级).trim();
          if (def.subs.indexOf(cand) < 0) { errors.push('[' + where + '] 二级「' + it.二级 + '」不合法（只能是：' + def.subs.join(' / ') + '）'); continue; }
          sub = cand;
        }
        const fieldsIn = (it.字段 && typeof it.字段 === 'object') ? it.字段 : {};
        const fields = {};
        let badField = false;
        for (const k of Object.keys(fieldsIn)) {
          const fk = normFieldKey(cname, sub, k);
          if (!fk) { errors.push('[' + where + '] 字段「' + k + '」不在模板里（' + weFieldListHint(cname, sub, { includeAuthorOnly: true }) + '）'); badField = true; continue; }
          const fd = fieldsOf(cname, sub).find((f) => f.k === fk);
          if (fd && fd.t === 'rel') { errors.push('[' + where + '] 「' + fk + '」是关系型字段，请写在「关系」数组里'); badField = true; continue; }
          const v = fieldsIn[k];
          if (v != null && String(v) !== '') fields[fk] = String(v);
        }
        if (badField) continue;
        const miss = weCheckRequired(cname, sub, fields);
        if (miss.length) { errors.push('[' + where + '] 缺必填字段：' + miss.join('、')); continue; }
        const item = { id: newId(), title: title, fields: fields };
        if (def.subs) item.sub = sub;
        if (it.触发词 != null) { const tr = normTriggerList(it.触发词); if (tr.length) item.trigger = tr; }
        if (it.粘性 != null && it.粘性 !== '') { const st = Math.floor(Number(it.粘性)); if (Number.isFinite(st) && st >= 0) item.sticky = Math.min(st, 9); }
        if (it.跟随 === true) item.follow = true;
        if (it.锁定 === true) item.lock = true;
        if (it.禁整 === true) item.orgLock = true;     // v5.1.0：禁止自动整理
        if (it.停用 === true) item.on = false;
        if (def.tree) {
          geoItems.push(item);
          if (it.上级 != null && String(it.上级).trim() !== '') {
            const pp = String(it.上级).trim();
            if (weGeoPathSegs(pp).some((x) => !x)) { errors.push('[' + where + '] 上级路径有空段：' + pp); continue; }
            geoPending.push({ item: item, parentPath: pp, where: where });
          }
        }
        target.items.push(item);
      }
    }
    /* 上级解析：多轮扫描（条目顺序任意）→ 剩下的报错 */
    let guard = 0, pending = geoPending.slice();
    while (pending.length && guard++ <= geoItems.length + 1) {
      const next = [];
      for (const gp of pending) {
        const h = weFindGeoByPath(base, weGeoPathSegs(gp.parentPath));
        if (h.ok) gp.item.parent = h.item.id;
        else next.push(gp);
      }
      if (next.length === pending.length) break;
      pending = next;
    }
    for (const gp of pending) errors.push('[' + gp.where + '] 上级「' + gp.parentPath + '」不存在（或同级重名，请写全路径）');
    /* 环检测 */
    {
      const gcat = base.cats.find((x) => x.name === '地理环境');
      const byId = {};
      for (const it of (gcat ? gcat.items : [])) byId[it.id] = it;
      for (const it of geoItems) {
        let cur = it, n = 0, bad = false;
        while (cur && cur.parent && n++ <= geoItems.length) {
          if (cur.parent === it.id) { bad = true; break; }
          cur = byId[cur.parent];
        }
        if (bad || n > geoItems.length) errors.push('[地理环境 › ' + it.title + '] 上级成环');
      }
    }
    /* v5.0.0：玩家（可选，顶层 `玩家` 对象）——先建玩家条目，关系数组里按玩家名可绑定；重名检测一并覆盖 */
    if (port.玩家 != null) playerFromPortable(base, port.玩家, errors);
    /* 重名检测（按判重键） */
    for (const c of base.cats) {
      if (c.name === REL_CAT_NAME) continue;
      const def = catDef(c.name);
      const see = {};
      for (const it of (c.items || [])) {
        const key = def.tree
          ? String(it.parent || '') + '\u0001' + String(it.title || '').trim()
          : (def.subs ? String(it.sub || '') : '') + '\u0001' + String(it.title || '').trim();
        if (see[key]) errors.push('[' + c.name + ' › ' + it.title + '] 同名条目重复（同一级 / 同一二级下标题只能有一个；地理不同上级下可同名）');
        see[key] = 1;
      }
    }
    /* 关系：按名字解析两端；组合 / 数目 / 必填称谓全部走 relUpsert 校验 */
    const rels = Array.isArray(port.关系) ? port.关系 : [];
    const findOne = (name, where, wantCat) => {
      let n0 = String(name == null ? '' : name).trim();
      if (!n0) { errors.push('[' + where + '] 缺条目名'); return null; }
      /* v6.5.0：支持「类型｜路径/标题」写法，并可按期望分类（wantCat）过滤查找 */
      let onlyCat = wantCat ? String(wantCat).trim() : '';
      const bar = n0.match(/^([^｜|]{1,12})\s*[｜|]\s*(.+)$/);
      if (bar) {
        const rc = weResolveCat(bar[1].trim());
        if (rc && rc.cat) { onlyCat = rc.cat; n0 = String(bar[2] || '').trim(); }
      }
      /* v5.0.0 修：玩家名可能是 `<user>` 宏（带 `>`，别当地理路径）—— 宏名不走地理路径分支，按标题 / 玩家别名找 */
      if (/[\/／>＞›]/.test(n0) && !isUserMacroName(n0) && (!onlyCat || onlyCat === '地理环境')) {
        const h = weFindGeoByPath(base, weGeoPathSegs(n0));
        if (h.ok) return { cat: '地理环境', item: h.item };
        errors.push('[' + where + '] 找不到地理路径「' + n0 + '」');
        return null;
      }
      const hits = [];
      for (const c of base.cats) {
        if (c.name === REL_CAT_NAME) continue;
        if (onlyCat && c.name !== onlyCat) continue;
        for (const it of (c.items || [])) if (!it.rel && titleHitsItem(it, n0)) hits.push({ cat: c.name, item: it });
      }
      if (hits.length === 1) return hits[0];
      if (!hits.length) errors.push('[' + where + '] 找不到「' + n0 + '」' + (onlyCat ? ('（限定分类：' + onlyCat + '）') : ''));
      else errors.push('[' + where + '] 「' + n0 + '」重名（' + hits.map((x) => x.cat + (x.item.sub ? '·' + x.item.sub : '')).join('、') + '），无法按名字绑定');
      return null;
    };
    for (let ri = 0; ri < rels.length; ri++) {
      const r = rels[ri];
      const where = '关系#' + (ri + 1);
      if (!r || typeof r !== 'object') { errors.push('[' + where + '] 不是对象'); continue; }
      const tw = String(r.类型 || r.type || '').trim();
      const kindMap = { '角色关系': 'role', '常住地址': 'addr', '归属': 'own', '属于': 'own', '隶属': 'affil', '位置': 'place', '所在地': 'place', '势力关系': 'orgrel', '主人': 'master', '关联': 'about', '有关': 'about' };
      const kind = kindMap[tw];
      if (!kind) { errors.push('[' + where + '] 不认的关系类型「' + (tw || '(空)') + '」（可用：角色关系 / 常住地址 / 归属 / 隶属 / 位置 / 势力关系 / 主人 / 关联）'); continue; }
      let aName = '', bName = '', ab = '', ba = '';
      if (kind === 'role' || kind === 'orgrel') { aName = r.甲; bName = r.乙; ab = String(r.甲称 || '').trim(); ba = String(r.乙称 || '').trim(); }
      else if (kind === 'addr') { aName = r.角色; bName = (r.地点 != null ? r.地点 : r.目标); }
      else if (kind === 'own') { aName = r.器物; bName = r.角色; }
      else if (kind === 'affil') { aName = r.角色; bName = r.势力; ab = String(r.称谓 != null ? r.称谓 : (r.甲称 || '')).trim(); }
      else if (kind === 'place') { aName = r.势力; bName = r.地点; ab = String(r.称谓 != null ? r.称谓 : (r.甲称 || '')).trim(); }
      else if (kind === 'master') { aName = r.动物; bName = r.角色; }
      else if (kind === 'about') { aName = r.历史; }
      const wantA = (kind === 'addr' || kind === 'affil' || kind === 'role' || kind === 'master') ? '角色'
        : (kind === 'own') ? '器物' : (kind === 'place' || kind === 'orgrel') ? '势力组织' : (kind === 'about') ? '历史' : '';
      const wantB = (kind === 'addr' || kind === 'place') ? '地理环境'
        : (kind === 'own' || kind === 'master') ? '角色' : (kind === 'affil' || kind === 'orgrel') ? '势力组织' : (kind === 'role') ? '角色' : '';
      const A = findOne(aName, where, wantA);
      if (!A) continue;
      let targets = [];
      if (kind === 'about') {
        targets = Array.isArray(r.对象) ? r.对象 : (r.对象 != null ? [r.对象] : (r.目标 != null ? [r.目标] : []));
        if (!targets.length) { errors.push('[' + where + '] 关联缺「对象」'); continue; }
      } else targets = [bName];
      for (const t of targets) {
        const B = findOne(t, where, wantB);
        if (!B) continue;
        if (A.item.id === B.item.id) { errors.push('[' + where + '] 关系两端不能是同一条'); continue; }
        const up = relUpsert(base, kind, A.item.id, B.item.id, ab, ba);
        if (!up.ok) errors.push('[' + where + '] ' + up.why);
      }
    }
    if (errors.length) {
      const head = '导入校验未通过（' + errors.length + ' 处）：\n';
      return { ok: false, error: head + errors.slice(0, 30).map((x, i) => (i + 1) + '. ' + x).join('\n') + (errors.length > 30 ? '\n…还有 ' + (errors.length - 30) + ' 处' : '') };
    }
    /* v6.5.0：可选附带项（分类配置 / 叙事视角）—— 只解析不落盘，由 doImportCommit 应用 */
    const extra = {};
    if (port.分类配置 && typeof port.分类配置 === 'object' && !Array.isArray(port.分类配置)) {
      const cm = normCatsMapE(port.分类配置);
      if (Object.keys(cm).length) extra.catsCfg = { v: 1, cats: cm };
    }
    if (typeof port.叙事视角 === 'string' && PLAY_MODES.indexOf(port.叙事视角) >= 0) extra.playMode = port.叙事视角;
    if (port.blueprint && typeof port.blueprint === 'object' && typeof bpNorm === 'function') extra.blueprint = bpNorm(port.blueprint);
    /* v4.0.14：导入 / 合并后按地理树归一位置关系（只留最具体的一处；不写回收站）。 */
    try { placeNormalize(base, { noFx: true }); } catch (e) {}
    return { ok: true, base: normBase(base), report: { addedItems: countItems(base), addedCats: [], skipped: [], conflicts: [], errors: [] }, extra: extra };
  }

  // UTF-8 字节数（用于导出体积显示）
  function byteLen(s) {
    const str = String(s == null ? '' : s);
    try { if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length; } catch (e) {}
    let n = 0;
    for (const ch of str) {
      const c = ch.codePointAt(0);
      n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    }
    return n;
  }
  function stamp() {
    const d = new Date();
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes());
  }

  /* 尽力把文本存成文件。
   * ⚠️ 微信/QQ 内置浏览器、部分 Android WebView 没实现下载回调 → 会静默失败。
   *    所以这只是"尽力而为"，复制到剪贴板始终保留作为兜底。 */
  function saveTextFile(filename, text) {
    try {
      const doc = hostDoc();
      const w = hostWin();
      const B = w.Blob || (typeof Blob !== 'undefined' ? Blob : null);
      const U = w.URL || (typeof URL !== 'undefined' ? URL : null);
      if (!doc || !doc.createElement || !doc.body || !B || !U || typeof U.createObjectURL !== 'function') return false;
      const url = U.createObjectURL(new B([text], { type: 'application/json;charset=utf-8' }));
      const a = doc.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      doc.body.appendChild(a);
      a.click();
      setTimeout(() => { try { U.revokeObjectURL(url); } catch (e) {} if (a.remove) a.remove(); }, 2000);
      return true;
    } catch (e) { warn('保存文件失败', e); return false; }
  }

  // 复制到剪贴板（跨 document：优先宿主页面的能力）
  function copyText(text) {
    try {
      const w = hostWin();
      if (w.navigator && w.navigator.clipboard && typeof w.navigator.clipboard.writeText === 'function') {
        const p = w.navigator.clipboard.writeText(text);
        if (p && typeof p.catch === 'function') p.catch(() => {});
        return true;
      }
      const D = hostDoc();
      if (D && D.createElement && D.body) {           // 兜底：临时 textarea + execCommand
        const ta = D.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed'; ta.style.left = '-9999px';
        D.body.appendChild(ta); ta.select();
        const ok = D.execCommand ? D.execCommand('copy') : false;
        ta.remove();
        return !!ok;
      }
    } catch (e) { warn('复制失败', e); }
    return false;
  }

  /* ---------- 8.7 浮层：导入 / 导出共用 ----------
   * 挂在面板根节点下、与 .sjda-holder 平级 → rerender() 不会把它冲掉。
   * 点背景只关浮层（不关整个面板）；面板关闭时随根节点一起消失。 */
  function panelRoot() {
    const doc = hostDoc();
    return (doc && doc.getElementById) ? doc.getElementById(PANEL_ID) : null;
  }
  function sheetEl() {
    const root = panelRoot();
    return (root && root.querySelector) ? root.querySelector('.sjda-sheet') : null;
  }
  function closeSheet() {
    const s = sheetEl();
    if (s && s.remove) s.remove();
    removePickInput();   // 浮层关了就顺手把临时 file input 收掉
  }
  /* v1.9.0：「⋯」菜单整块删除。
   * 里面的六项各有归处 —— 模板/导入/导出/补齐分类 → 「当前设定」页的工具行；
   * 新建分类 → 「当前设定」页的头部按钮；副 API → 标题栏胶囊；立即保存 → 自动保存已足够
   *（关面板时还会 flush 一次）。剩下两个按钮的"菜单"只是一层多余的点按。 */

  /* 最近一次打开的「可导出浮层」的默认文件名（由 doExport / 模板备份 / 旧模板导出设置；sheetsave 按钮读取）。 */
  let sheetSaveName = '';
  function openSheet(opts) {
    const doc = hostDoc();
    const root = panelRoot();
    if (!root || !doc) return null;
    closeSheet();
    const s = doc.createElement('div');
    s.className = 'sjda-sheet';
    s.innerHTML = '<div class="sjda-sheetbox" role="dialog" aria-label="' + esc(opts.title || '') + '">'
      + '<div class="sjda-sheettitle">' + esc(opts.title || '') + '</div>'
      + '<div class="sjda-sheetbody">' + (opts.body || '') + '</div>'
      + '<div class="sjda-sheetfoot">' + (opts.foot || '') + '</div>'
      + '</div>';
    root.appendChild(s);
    if (typeof opts.onOpen === 'function') { try { opts.onOpen(s); } catch (e) { warn('浮层初始化失败', e); } }
    return s;
  }

  /* v6.5.0：面板内浮层输入对话框（替代 window.prompt —— 手机 WebView / 部分 ST 容器里 prompt 不可用或被拦）。
   * opts: { title, label, value, placeholder, note, hint, okText, onOk(v) }
   * onOk 返回 string = 校验错误（浮层不关，错误显示在浮层内）；返回函数 = 关闭浮层后执行；返回其它 = 直接关闭。 */
  let promptSheetCb = null;
  function openPromptSheet(opts) {
    opts = opts || {};
    promptSheetCb = (typeof opts.onOk === 'function') ? opts.onOk : null;
    openSheet({
      title: opts.title || '输入',
      body: (opts.note ? '<div class="sjda-sheetnote" style="margin-top:0">' + opts.note + '</div>' : '')
        + '<div class="sjda-field"><label class="sjda-flabel">' + esc(opts.label || '') + '<span class="sjda-freq">*</span></label>'
        + '<input class="sjda-input" data-sjda-ps-input="1" value="' + esc(opts.value == null ? '' : String(opts.value)) + '" placeholder="' + esc(opts.placeholder || '') + '"></div>'
        + (opts.hint ? '<div class="sjda-formhint">' + opts.hint + '</div>' : '')
        + '<div class="sjda-sheeterr" data-sjda-rlerr="1"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button><button class="sjda-btn sjda-btn-primary" data-sjda-psok="1">' + esc(opts.okText || '确定') + '</button>',
    });
    const sh = sheetEl();
    const inp = sh && sh.querySelector('[data-sjda-ps-input]');
    if (inp && inp.focus) { try { inp.focus(); } catch (e) {} }
  }
  function promptSheetOk() {
    const sh = sheetEl(); if (!sh) return;
    const inp = sh.querySelector('[data-sjda-ps-input]');
    const v = inp ? String(inp.value == null ? '' : inp.value) : '';
    const cb = promptSheetCb;
    if (!cb) { closeSheet(); return; }
    const r = cb(v);
    if (typeof r === 'string') { relLabelErr(r); return; }
    promptSheetCb = null;
    closeSheet();
    if (typeof r === 'function') { try { r(); } catch (e) { warn('输入确认后执行失败', e); } }
  }

  /* ---------- 8.7 人物关系配置器（v1.12）----------
   * 形态：浮层里列关系 → 「＋ 新建」→ 选 A / B（可搜索、可按分类筛）→ 选「关系类型」
   * （可搜索；类型库全局可扩）→ 保存成普通条目（带 rel:{a,b,ab,ba}，落在保留分类「人物关系」里）。
   * 这个浮层只做三件事：把"选人 + 选称谓"变成几下点击、集中看一眼、处理失效端点。 */
  function openSettingsSheet() {
    const nTrash = readTrash().length;
    const nLog = readDiag().list.length;
    const bk = tplLoadLib(), bi = itplLoadLib();
    const nTpl = (((bk.lib && bk.lib.list) || []).length) + (((bi.lib && bi.lib.list) || []).length);
    openSheet({
      title: '设置',
      body: '<div class="sjda-sheetnote" style="margin-top:0">下面这些不属于「这一份设定」，所以放在这里。</div>'
        + '<div class="sjda-setrow" data-sjda-tplbkp="1">'
        + '<span class="sjda-setmain">模板备份<span class="sjda-setsub"> · ' + nTpl + ' 套</span></span>'
        + '<span class="sjda-setarr">›</span></div>'
        + '<div class="sjda-sheetnote" style="margin-top:4px">把基础模板 + 条目模板整体导出成一个文件；换设备 / 重装后导回来就行。</div>'
        + '<div class="sjda-setrow" data-sjda-trash="1">'
        + '<span class="sjda-setmain">最近删除<span class="sjda-setsub"> · ' + nTrash + ' 条</span></span>'
        + '<span class="sjda-setarr">›</span></div>'
        + '<div class="sjda-sheetnote" style="margin-top:4px">整体替换、删条目（含地理子树）、删关系都会留一份，可以恢复。</div>'
        + '<div class="sjda-setrow" data-sjda-diaglog="1">'
        + '<span class="sjda-setmain">诊断日志<span class="sjda-setsub"> · ' + nLog + ' 条</span></span>'
        + '<span class="sjda-setarr">›</span></div>'
        + '<div class="sjda-sheetnote" style="margin-top:4px">最近几十轮的 AI 写入结果（哪行生效、哪行被挡及原因）、注入字数与警告。出问题时进来复制给我，不用截图。</div>'
        + '<label class="sjda-setrow" style="cursor:pointer"><span class="sjda-setmain">注入玩家状态<span class="sjda-setsub"> · 把【玩家】块放在注入最前（常驻）</span></span>'
        + '<input type="checkbox" data-sjda-pswitch="1"' + (playerInjectOn() ? ' checked' : '') + ' style="flex:0 0 auto"></label>'
        + '<div class="sjda-sheetnote" style="margin-top:4px">关闭后不注入【玩家】块（玩家页照常可用）；该开关是全局设置，不随设定导出。</div>'
        + '<div class="sjda-sheetnote" style="margin-top:6px">副 API（整理模型 / 破限片段）与「设定维护模式（主 API / 副 API）」已移到面板顶部「配置」页。</div>',
      foot: '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetclose="1">关闭</button>',
    });
  }

  /* ---------- 最近删除（v4.0.0：v2 记录 + 按组恢复）---------- */
  function trashSheetBodyHtml() {
    const list = readTrash();
    if (!list.length) {
      return '<div class="sjda-relempty">'
        + '还没有任何删除记录。<br>'
        + '删除的条目（含地理子树 / 连带关系）会先暂存在这里（最近 ' + MAX_TRASH + ' 组），随时可以恢复。<br>'
        + '「导入并替换」「套用模板」这种<b>整体覆盖</b>也会在动手前存一份完整快照（最近 ' + MAX_TRASH_ALL + ' 份）。<br>'
        + '这里的内容<b>不会</b>注入给 AI，也<b>不参与导出</b>。'
        + '</div>';
    }
    const rows = list.map((r, i) => {
      let what = '', label = '恢复', tip = '放回原来的位置（不影响你之后的其他改动）', kind = '';
      if (r.kind === 'all') {
        const b = r.base || {};
        const nc = Array.isArray(b.cats) ? b.cats.length : 0;
        const kb = Math.max(1, Math.round(byteLen(JSON.stringify(b)) / 1024));
        const old = !!(r.legacy || b.v !== 2);
        what = '<b>' + esc(String(r.reason || '整体覆盖前')) + '</b>' + (old ? ' <span class="sjda-trashmeta">旧结构原始快照</span>' : '')
          + '<span class="sjda-trashmeta">' + (old ? 'v1 原始数据' : '完整设定 ' + nc + ' 个分类') + ' · 约 ' + kb + ' KB</span>';
        label = old ? '仅备份' : '换回';
        if (!old) kind = ' sjda-trashrow-all';
        tip = '把当前设定整体换成这一份（换之前这一份会自动留一份，可以再换回来）';
      } else if (r.kind === 'cat') {
        what = '<b>分类：' + esc(String((r.cat && r.cat.name) || r.catName || '（未知分类）')) + '</b>'
          + '<span class="sjda-trashmeta">旧结构分类记录</span>';
        label = '不可恢复'; tip = '旧结构（v1）的分类记录，不恢复到新结构';
      } else if (r.group) {
        const n = list.filter((x) => x && x.group === r.group).length;
        const it = r.item || {};
        what = '<b>' + esc(String(it.title || '（无标题）')) + '</b>'
          + '<span class="sjda-trashmeta">' + esc(String(r.catName || '')) + ' · 同组共 ' + n + ' 条（一次恢复整组）</span>';
        label = '恢复整组';
        tip = '把这一组一起放回原处（地理子树 / 连带关系）';
        kind = ' sjda-trashrow-all';
      } else {
        const it = r.item || {};
        what = '<b>' + esc(String(it.title || '（无标题）')) + '</b>'
          + '<span class="sjda-trashmeta">' + esc(String(r.catName || '')) + '</span>';
      }
      const canRestore = !isV1TrashRec(r);
      return '<div class="sjda-trashrow' + kind + '">'
        + '<div class="sjda-trashmain">' + what
        + '<span class="sjda-trashmeta">' + agoText(r.at) + '</span></div>'
        + '<button class="sjda-mini" data-sjda-restoretrash="' + i + '"' + (canRestore ? ' title="' + esc(tip) + '"' : ' disabled title="' + esc(tip) + '"') + '>' + label + '</button>'
        + '</div>';
    }).join('');
    return '<div class="sjda-trashlist">' + rows + '</div>';
  }
  function openTrashSheet() {
    openSheet({
      title: '最近删除',
      body: trashSheetBodyHtml(),
      foot: '<button class="sjda-btn" data-sjda-cleartrash="1" style="color:var(--sjda-danger)">清空记录</button>'
        + '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>',
    });
  }
  function paintTrashSheet() {
    const root = panelRoot();
    const box = root && root.querySelector ? root.querySelector('.sjda-sheet .sjda-sheetbody') : null;
    if (box) box.innerHTML = trashSheetBodyHtml();
  }

  /* ---------- 诊断日志浮层（v4.0.7）---------- */
  function diagTime(t) {
    const d = new Date(t || Date.now());
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }
  function diagEntryLines(e) {
    if (!e) return [];
    if (e.k === 'i') return ['[' + diagTime(e.t) + '] [注入] ' + Number(e.n || 0) + ' 条 · ' + Number(e.c || 0) + ' 字' + (e.g ? ' · 有设定方向' : '')];
    if (e.k === 'w') return ['[' + diagTime(e.t) + '] [警告] ' + String(e.m || '')];
    const head = '[' + diagTime(e.t) + '] [写入] 第' + Number(e.f || 0) + '楼 · 读' + Number(e.n || 0) + '行 · 生效' + Number(e.ok || 0) + ' · 跳过' + Number(e.sk || 0)
      + (e.rb === 2 ? ' · 没写区块（已退回上一层）' : (e.rb ? ' · 已重放到本层之前' : ''));
    const out = [head];
    for (const x of (e.d || [])) out.push('  ✓ ' + String(x));
    for (const x of (e.s || [])) out.push('  ✗ ' + String(x.r || '') + ' ← ' + String(x.w || ''));
    return out;
  }
  function diagPlainText() {
    const d = readDiag();
    const lines = [];
    lines.push('世界基底（自动）· 诊断日志');
    lines.push('版本 ' + VERSION + ' ｜ 结构 ' + (isLegacyChat() ? 'v1（旧结构只读）' : 'v2') + ' ｜ 条目 ' + countItems(readBase()) + ' ｜ 记录 ' + d.list.length + ' 条');
    lines.push('导出时间 ' + new Date().toLocaleString());
    lines.push('────────────────────');
    for (const e of d.list) for (const ln of diagEntryLines(e)) lines.push(ln);
    if (!d.list.length) lines.push('（还没有日志）');
    return lines.join('\n');
  }
  function diagSheetBodyHtml() {
    const d = readDiag();
    const head = '<div class="sjda-sheetnote" style="margin-top:0">'
      + '版本 v' + VERSION + ' · ' + (isLegacyChat() ? '旧结构只读' : 'v2') + ' · 条目 ' + countItems(readBase()) + ' 条 · 日志 ' + d.list.length + ' 条（只存在本聊天，不注入、不随设定导出）</div>';
    if (!d.list.length) {
      return head + '<div class="sjda-relempty">还没有日志。<br>AI 在正文末尾写了 &lt;world_edit&gt; 并被执行后，这里会记下每轮生效 / 被挡的行与原因、注入字数、脚本警告。</div>';
    }
    const rows = d.list.slice().reverse().map((e) => {
      const ls = diagEntryLines(e);
      const cls = e.k === 'w' ? ' sjda-logbad' : '';
      return '<div class="sjda-logrow' + cls + '">' + esc(ls[0])
        + (ls.length > 1 ? '<div class="sjda-logsub">' + esc(ls.slice(1).join('\n')) + '</div>' : '') + '</div>';
    }).join('');
    return head + '<div class="sjda-loglist">' + rows + '</div>';
  }
  function openDiagLogSheet() {
    openSheet({
      title: '诊断日志',
      body: diagSheetBodyHtml(),
      foot: '<button class="sjda-btn" data-sjda-logcopy="1">复制日志</button>'
        + '<button class="sjda-btn" data-sjda-logexport="1">保存为文件</button>'
        + '<button class="sjda-btn" data-sjda-logclear="1" style="color:var(--sjda-danger)">清空</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetclose="1">关闭</button>',
    });
  }
  function paintDiagSheet() {
    const root = panelRoot();
    const box = root && root.querySelector ? root.querySelector('.sjda-sheet .sjda-sheetbody') : null;
    if (box) box.innerHTML = diagSheetBodyHtml();
  }
  function diagCopy() {
    const ok = copyText(diagPlainText());
    toast(ok ? 'success' : 'warning', ok ? '诊断日志已复制，可直接粘给我。' : '复制失败：请点日志区手动全选复制（或「保存为文件」）。');
  }
  function diagExport() {
    const ok = saveTextFile('世界基底-诊断日志-' + stamp() + '.txt', diagPlainText());
    toast(ok ? 'success' : 'warning', ok ? '已触发下载。' : '当前环境不支持下载文件，请用「复制日志」。');
  }

  function sheetErr(msg) {
    const s = sheetEl();
    const box = (s && s.querySelector) ? s.querySelector('.sjda-sheeterr') : null;
    if (!box) return;
    if (msg) { box.textContent = msg; box.style.display = 'block'; }
    else { box.textContent = ''; box.style.display = 'none'; }
  }

  /* v6.5.0：导出可选附带项（分类配置 / 叙事视角 / 长篇蓝图） */
  const exportInc = { cats: false, play: false, bp: false };
  function buildExportText(base) {
    const port = portableOfBase(base);
    if (exportInc.cats) {
      try { const cc = readCatsCfg(); if (Object.keys(cc.cats || {}).length) port.分类配置 = cc; } catch (e) {}
    }
    if (exportInc.play) { try { port.叙事视角 = readPlayMode(); } catch (e) {} }
    if (exportInc.bp && typeof readBlueprint === 'function') {
      try { const b = readBlueprint(); if (typeof bpIsEmpty !== 'function' || !bpIsEmpty(b)) port.blueprint = b; } catch (e) {}
    }
    return JSON.stringify(port, null, 2);
  }
  function doExport() {
    const info = readBaseInfo();
    let text = '', n = 0, cats = 0, legacy = false;
    if (info.legacy) {
      legacy = true;
      text = exportTextLegacy(info.raw || readRawLegacy());
      try {
        const o = JSON.parse(text);
        cats = (o.分类 || []).length;
        n = (o.分类 || []).reduce((a, c) => a + ((c.条目 || []).length), 0);
      } catch (e) {}
    } else {
      const base = readBase();
      n = countItems(base);
      /* v6.5.0：只有玩家条目也允许导出（仅玩家导出） */
      if (!n && !playerOf(base)) { toast('warning', '还没有任何设定，无需导出。'); return exportText(); }
      text = buildExportText(base);
      cats = (base.cats || []).filter((c) => c.name !== REL_CAT_NAME).length;
    }
    const bytes = byteLen(text);
    sheetSaveName = legacy ? ('世界基底-自动-旧结构-v1-' + stamp() + '.json') : ('世界基底-自动-设定-v2-' + stamp() + '.json');
    const copied = copyText(text);          // 仍先自动复制一次（老习惯，最省事）
    const incRow = legacy ? '' :
      '<div class="sjda-sheetnote" style="margin-top:4px">可选附带（勾选后重新生成导出内容）：</div>'
      + '<div class="sjda-itemrelacts" style="margin-top:2px;flex-wrap:wrap">'
      + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-expinc="cats"' + (exportInc.cats ? ' checked' : '') + '> 分类配置</label>'
      + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-expinc="play"' + (exportInc.play ? ' checked' : '') + '> 叙事视角</label>'
      + '<label class="sjda-secrow" style="margin:0"><input type="checkbox" data-sjda-expinc="bp"' + (exportInc.bp ? ' checked' : '') + '> 附带长篇蓝图</label>'
      + '</div>';
    openSheet({
      title: legacy ? '导出旧结构（版本 1）' : '导出设定（版本 2）',
      body: (legacy ? '<div class="sjda-sheetnote">当前是旧结构（只读）。请导出后用<b>桌面编辑器</b>迁移成版本 2，再导入新结构。</div>' : '')
        + '<div class="sjda-stat"><span>分类 <b>' + cats + '</b></span><span>条目 <b>' + n + '</b></span><span>体积 <b>' + bytes + '</b> 字节</span></div>'
        + incRow
        + '<div class="sjda-sheetnote ' + (copied ? 'sjda-sheetok">✓ 已复制到剪贴板，可直接去目标聊天粘贴' : 'sjda-sheetbad">✗ 复制到剪贴板失败 —— 请点下面的文本框全选后手动复制') + '</div>'
        + '<textarea class="sjda-sheetarea" data-sjda-exporttext="1" readonly>' + esc(text) + '</textarea>',
      foot: '<button class="sjda-btn" data-sjda-sheetcopy="1">再复制一次</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetsave="1" title="部分设备的浏览器不允许下载；失败就用复制">保存为文件</button>'
        + '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">关闭</button>',
    });
    return text;
  }

  function removePickInput() {
    if (!pickInputEl) return;
    try { if (pickInputEl.remove) pickInputEl.remove(); } catch (e) {}
    pickInputEl = null;
  }

  function pickImportFile(sel) {
    /* ⚠️ 动作表传进来的是**属性值**，不是选择器：
     *   data-sjda-pickfile="1"      → 默认导入框
     *   data-sjda-pickfile="tplbkp" → 模板备份那个导入框
     * 必须拼成 [data-sjda-importtext="…"]，直接拿去 querySelector 会当**标签名**找（找不到 → 静默无反应）。
     * v2.10.1：这就是「选完文件但什么都没发生」的原因。仍兼容直接传选择器（以 [ 开头）。 */
    const target = (!sel || sel === '1') ? '[data-sjda-importtext]'
      : (String(sel).charAt(0) === '[') ? String(sel)
      : '[data-sjda-importtext="' + String(sel) + '"]';
    const doc = hostDoc();
    if (!doc || !doc.createElement || !doc.body) { sheetErr('当前环境不支持「选择文件」，请改用粘贴。'); return; }
    removePickInput();
    try {
      const inp = doc.createElement('input');
      inp.type = 'file';
      inp.accept = '.json,application/json,text/plain';
      inp.style.position = 'fixed';
      inp.style.left = '-9999px';
      inp.style.width = '1px';
      inp.style.height = '1px';
      inp.setAttribute('aria-hidden', 'true');
      inp.addEventListener('change', () => {
        const f = inp.files && inp.files[0];
        removePickInput();          // 先把 input 收掉，再读文件
        if (f) readIntoImportBox(f, target);
      });
      doc.body.appendChild(inp);
      pickInputEl = inp;
      inp.click();
    } catch (e) {
      warn('打开文件选择失败', e);
      removePickInput();
      sheetErr('打不开文件选择器，请改用粘贴。');
    }
  }

  // 把一个 File 读成文本，填进导入框（不提交）。sel 可指定别的框（模板备份用 tplbkp）
  function readIntoImportBox(file, sel) {
    if (!file) return;
    const s = sheetEl();
    const ta = (s && s.querySelector) ? s.querySelector(sel || '[data-sjda-importtext]') : null;
    /* v2.10.1：找不到目标框**一定要出声** —— 以前静默 return，用户看到的就是「选完文件没反应」。 */
    if (!ta) {
      warn('readIntoImportBox 找不到导入框', sel);
      sheetErr('找不到导入框（面板可能已切走）。关掉浮层重开一次，再选文件；或改用粘贴。');
      return;
    }
    const done = (text) => {
      ta.value = String(text == null ? '' : text);
      sheetErr('');
      log('已读入文件：' + (file.name || '(无名)') + '｜' + byteLen(ta.value) + ' 字节');
      toast('info', '已读入「' + (file.name || '文件') + '」（' + byteLen(ta.value) + ' 字节）。核对后点「导入并替换」。');
    };
    const fail = (e) => {
      const m = (e && e.message) ? e.message : e;
      sheetErr('读取文件失败：' + m + '\n（也可以改用粘贴）');
    };
    try {
      if (typeof file.text === 'function') {
        const p = file.text();
        if (p && typeof p.then === 'function') { p.then(done).catch(fail); return; }
      }
    } catch (e) { /* 退回 FileReader */ }
    try {
      const w = hostWin();
      const FR = w.FileReader || (typeof FileReader !== 'undefined' ? FileReader : null);
      if (!FR) { sheetErr('当前环境不支持读取文件，请改用粘贴。'); return; }
      const fr = new FR();
      fr.onload = () => done(fr.result);
      fr.onerror = () => fail(fr.error || '读取出错');
      fr.readAsText(file);
    } catch (e) { fail(e); }
  }

  // 把 .json 直接拖进导入浮层也能读（桌面端本来就有拖拽，手机端保持一致的直觉）
  function attachDropToSheet(s) {
    if (!s || !s.addEventListener) return;
    const hasFiles = (e) => {
      const dt = e && e.dataTransfer;
      if (!dt || !dt.types) return false;
      try { return Array.prototype.indexOf.call(dt.types, 'Files') >= 0 || String(dt.types).indexOf('Files') >= 0; }
      catch (err) { return false; }
    };
    s.addEventListener('dragenter', (e) => { if (hasFiles(e)) s.classList.add('sjda-drop'); });
    s.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {}
      s.classList.add('sjda-drop');
    });
    s.addEventListener('dragleave', () => s.classList.remove('sjda-drop'));
    s.addEventListener('drop', (e) => {
      const dt = e && e.dataTransfer;
      if (!dt) return;
      e.preventDefault();
      s.classList.remove('sjda-drop');
      const f = dt.files && dt.files[0];
      if (f) readIntoImportBox(f);
    });
  }

  function doImport() {
    openSheet({
      title: '导入设定（版本 2）',
      body: '<div>点「选择文件」选一个 <b>.json</b>，或把 JSON 粘到下面 / 拖进来；核对后再选一种导入方式：</div>'
        + '<div class="sjda-modepick">'
        +   '<div><b>合并导入</b><span>并进当前设定：同分类 / 二级 / 地理路径 / 标题且字段完全一样的跳过；同名但字段不同的，两条都留并提醒你核对。</span></div>'
        +   '<div><b>导入并替换</b><span>整体换掉当前聊天的全部设定（原来的会没有，建议先「导出」留一份）。旧结构聊天只能用这个方式迁移。</span></div>'
        + '</div>'
        + '<div class="sjda-pickrow">'
        +   '<button class="sjda-btn" data-sjda-pickfile="1">选择 .json 文件…</button>'
        +   '<span class="sjda-pickhint">也可以把文件直接拖进来。只收「版本: 2」的文件；旧版请用桌面编辑器迁移。</span>'
        + '</div>'
        + '<textarea class="sjda-sheetarea" data-sjda-importtext="1" placeholder="{&quot;版本&quot;:2,&quot;分类&quot;:[…],&quot;关系&quot;:[…]}"></textarea>'
        + '<div class="sjda-sheeterr"></div>',
      foot: '<button class="sjda-btn" data-sjda-sheetclose="1">取消</button>'
        + '<button class="sjda-btn" data-sjda-sheetmerge="1">合并导入</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetok="1">导入并替换</button>',
      onOpen: (s) => {
        attachDropToSheet(s);
        const ta = s.querySelector('[data-sjda-importtext]');
        if (ta && ta.focus) setTimeout(() => { try { ta.focus(); } catch (e) {} }, 60);
      },
    });
  }

  /* v1.9.0：名词库 / 「转为引用」/ 正文纯文字扫描 一并删除（[[ ]] 机制整体下线）。 */

  /* v1.9.0：名词库 / 「转为引用」/ 正文纯文字扫描 一并删除（[[ ]] 机制整体下线）。 */

  /* v6.5.0：应用导入文件里的可选附带项（分类配置 / 叙事视角） */
  function applyImportExtra(extra, merge) {
    if (!extra || typeof extra !== 'object') return;
    if (extra.catsCfg) {
      try { writeCatsCfg(extra.catsCfg); applyCatsRuntime(); } catch (e) {}
    }
    if (extra.playMode) { try { writePlayMode(extra.playMode); } catch (e) {} }
    if (extra.blueprint && typeof writeBlueprint === 'function') { try { writeBlueprint(extra.blueprint); } catch (e) {} }
  }

  /* 提交导入（v2）。merge=true → 合并（同键且字段全同才跳过；同名不同字段两条都留）；
   * merge=false → 整体替换（原来的全没，先存快照）。旧结构聊天只能用替换方式迁移。 */
  function doImportCommit(merge) {
    const s = sheetEl();
    const ta = (s && s.querySelector) ? s.querySelector('[data-sjda-importtext]') : null;
    if (!ta) return;
    sheetErr('');
    const r = parseImportEx(ta.value);
    if (!r.ok) { sheetErr(r.error); return; }        // 不清空输入，方便改
    const w = hostWin();
    const n = countItems(r.base);
    const legacy = isLegacyChat();

    if (merge && legacy) {
      sheetErr('当前聊天是旧结构（只读）：不能合并导入。\n请用「导入并替换」—— 旧数据会先存进回收站快照，再换成这份新结构。');
      return;
    }

    if (!merge) {
      const curB = readBase();
      const willSnap = legacy ? true : countItems(curB) > 0;
      if (w.confirm && !w.confirm('将替换为 ' + n + ' 条设定（版本 2）。\n'
        + (willSnap ? '当前的设定会先存一份到「最近删除」，之后可以换回来。\n' : '')
        + '继续？')) return;
      UI.catId = null; UI.itemId = null; UI.mode = 'read';
      const snapped = pushSnapshot(legacy ? '迁移导入替换前的旧结构' : '导入替换前的设定');   // ← 必须在 writeBase 之前
      writeBase(r.base, { replaceLegacy: true });
      /* 导入即新基线：旧楼层回退历史不延续（basis 重置、补丁清空）。 */
      try { weMarkBasis(); } catch (e) {}
      try { applyImportExtra(r.extra, false); } catch (e) {}
      tplUsedWrite(null);
      inject(); closeSheet(); rerender();
      toast('success', '已导入 ' + n + ' 条设定（版本 2）。'
        + (snapped ? '原来的设定已存进「最近删除」，可以换回来。' : ''));
      return;
    }

    // ---- 合并 ----
    const mg = mergeBase(readBase(), r.base);
    const rep = mg.report;
    if (!rep.addedItems && !rep.addedRels) {
      toast('info', '没有新内容 —— 文件里的条目当前都已经有了（' + rep.skipped.length + ' 条重复被跳过）。');
      log('合并导入：无新增', JSON.stringify(rep));
      return;                                        // 浮层不关，让用户看清提示
    }
    const preview = '合并预览：\n'
      + '· 新增 ' + rep.addedItems + ' 条设定' + (rep.addedRels ? '、' + rep.addedRels + ' 条关系' : '')
      + '\n· 跳过 ' + rep.skipped.filter((x) => x.kind !== 'rel').length + ' 条重复（字段完全一样）'
      + (rep.conflicts.length ? '\n· ' + rep.conflicts.length + ' 条同名但字段不同 → 两条都会保留，稍后请自己核对' : '')
      + '\n\n现有设定的 id / 顺序 / 内容不会被动。继续？';
    if (w.confirm && !w.confirm(preview)) return;

    UI.catId = null; UI.itemId = null; UI.mode = 'read';
    writeBase(mg.base);
    try { applyImportExtra(r.extra, true); } catch (e) {}
    inject(); closeSheet(); rerender();
    toast('success', '已合并：新增 ' + rep.addedItems + ' 条设定' + (rep.addedRels ? '、' + rep.addedRels + ' 条关系' : '') + ' / 跳过 ' + rep.skipped.length + ' 条重复。');
    if (rep.conflicts.length) {
      toast('warning', '同名但字段不同、两条都保留了：' + rep.conflicts.slice(0, 3)
        .map((x) => '「' + (x.title || '(无标题)') + '」')
        .join('、') + (rep.conflicts.length > 3 ? ' 等 ' + rep.conflicts.length + ' 条' : '') + ' —— 请自己核对哪条要删。');
    }
    log('合并导入完成', JSON.stringify(rep));
  }

  function openPanel() {
    const doc = hostDoc();
    if (!doc || !doc.body) { warn('拿不到宿主 document，无法打开面板。'); return; }
    closePanel();
    /* v2.1.0（U4）：Esc 关闭 —— 面板存活期内挂，closePanel 摘除。 */
    try { const w = hostWin(); if (w) w.addEventListener('keydown', escCloseHandler, true); } catch (e) {}
    /* 每次打开都回到「设定共建」页（v1.9.0）：它是最常用的入口，
     * 而且副 API 是唯一通道 —— 开面板就该看见那个按钮。
     * 分类/条目的浏览位置也不保留：那是临时视图态，关面板即丢（与 v1.7 的约定一致）。 */
    /* 关系条目的标题/触发词是自动生成的，跟着两端条目的当前名字走。
     * 放在**打开面板**这一刻做一次（改名是低频事件；放渲染路径里会变成每轮都可能写盘）。 */
    if (!isLegacyChat()) { try { syncRels(readBase()); } catch (e) { warn('同步关系失败', e); } }
    /* 旧版自动建的 <mind_now> 隐藏正则：留在设置里是"幽灵配置"，顺手清掉。幂等。 */
    try { cleanupMindNowRegex(); } catch (e) { /* 清不掉也无妨 */ }
    UI.catId = null; UI.itemId = null; UI.mode = 'read'; UI.expanded = {}; UI.prefill = null; UI.subDraft = ''; UI.parentDraft = ''; UI.formDraft = null;
    UI.playerEdit = false; playerDraft = null;   // v5.3.2：每次打开面板回到玩家资料页（编辑态草稿不跨开合保留）
    UI.nextDraft = null;                         // v6.7.0：下一步剧情节拍草稿不跨开合保留
    UI.sumOld = false; UI.sumDone = false;       // v6.0.0 P4：剧情页展开态不跨开合保留
    maintPreview = null; maintFormErr = '';      // v6.0.0 P5：维护预览不跨开合保留
    /* v5.0.0：默认停在玩家页；本聊天还没有玩家 → 首次自动建（名称取 <user> 名；之后不再自动同步） */
    if (!isLegacyChat() && UI.tab === 'player') ensurePlayerForPanel();

    const D = doc;
    const root = D.createElement('div');
    root.id = PANEL_ID;
    if (isDarkTheme() && root.classList) root.classList.add('sjda-dark');
    const style = D.createElement('style');
    style.textContent = PANEL_CSS;
    root.appendChild(style);
    const holder = D.createElement('div');
    holder.className = 'sjda-holder';
    holder.innerHTML = buildPanelHtml();
    root.appendChild(holder);
    /* ---------- 挂载点（v1.7.5 的关键）----------
     * 窄屏挂进酒馆自己的 `#sheld`：软键盘弹出时，**酒馆是靠收窄 #sheld 让界面整体上移的**
     * （这正是用户看到的"很自然地整体上移、中间没有缝隙"）。我们的面板只要成为它的子节点、
     * 用 position:absolute 铺满它，就会跟着一起动 —— 不用测量、不用猜键盘高度、
     * 也不用在聚焦瞬间改高度（那正是上一版闪退的原因）。
     * 桌面没有软键盘，且 #sheld 有侧栏宽度限制，所以仍挂 body（fixed 铺满窗口）。
     * 找不到 #sheld（别的 ST 版本 / 主题）时退回 body，行为等价于旧版但不会崩。 */
    const W = hostWin();
    D.body.appendChild(root);

    /* ---------- v1.12：全屏覆盖，但高度跟着酒馆 ----------
     * 盖住顶栏的做法是"挂到 body + fixed"（和社区脚本一样）；
     * 但 fixed 层本身收不到键盘变化 —— 所以**面板底边**改为读 `#sheld` 的底边：
     * 酒馆的 JS 在键盘弹出时会收窄 #sheld，我们只是把它的 bottom 抄过来。
     * 这样既不像旧版那样自己算键盘高度，也不会像纯 fixed 那样被键盘盖住下半。
     * 兜底：取不到 #sheld（别的 ST 版本 / 主题）就用窗口高度。 */
    const sheld = D.querySelector ? D.querySelector('#sheld') : null;
    const syncPanelH = () => {
      try {
        const vh = (W && W.innerHeight) || 0;
        let h = vh;
        if (sheld && typeof sheld.getBoundingClientRect === 'function') {
          const b = sheld.getBoundingClientRect().bottom;
          if (b > 0 && (!vh || b <= vh + 1)) h = b;
        }
        root.style.setProperty('--sjda-h', Math.max(200, Math.round(h)) + 'px');
      } catch (e) { /* 读不到就沿用 CSS 的 100% */ }
    };
    syncPanelH();
    const syncTimers = [];
    const laterSync = () => {
      syncPanelH();
      syncTimers.push(setTimeout(syncPanelH, 80), setTimeout(syncPanelH, 320));
    };
    panelCleanupFns.push(() => { while (syncTimers.length) clearTimeout(syncTimers.pop()); });
    try {
      if (W && W.addEventListener) {
        W.addEventListener('resize', laterSync);
        W.addEventListener('orientationchange', laterSync);
        panelCleanupFns.push(() => {
          W.removeEventListener('resize', laterSync);
          W.removeEventListener('orientationchange', laterSync);
        });
      }
      const vv = W && W.visualViewport;
      if (vv && vv.addEventListener) {
        vv.addEventListener('resize', laterSync);
        vv.addEventListener('scroll', laterSync);
        panelCleanupFns.push(() => {
          vv.removeEventListener('resize', laterSync);
          vv.removeEventListener('scroll', laterSync);
        });
      }
      if (W && W.ResizeObserver && sheld) {
        const ro = new W.ResizeObserver(laterSync);
        ro.observe(sheld);
        panelCleanupFns.push(() => ro.disconnect());
      }
    } catch (e) { /* 观察器不可用不算错：resize 仍会兜底 */ }
    laterSync();

    /* 聚焦输入框 → 只做一次"滚进可视区"的兜底，**不改任何高度、不切任何类**。
     * 容器（#sheld）已经被酒馆收窄了，面板的分支高度由 CSS 的 max-height:100% 自动跟。 */
    root.addEventListener('focusin', (e) => {
      const el = e.target;
      if (!isTextFieldEl(el)) return;
      // 键盘弹出动画期间布局还在变，等它稳下来再滚一次（只滚面板内部）
      setTimeout(() => scrollFieldIntoView(el), 300);
    });

    /* 搜索输入（v1.6.3）：**只重绘 body**，搜索框节点本身不动 ——
     * 所以打字不失焦、光标不跳、手机键盘不收回（整块重绘会同时触发这三件事）。
     * 用 data 属性判定（铁律 4）；顺带同步「清除」按钮的显隐（它也在 body 外，不会被重绘）。 */
    root.addEventListener('input', (e) => {
      const t = e.target;
      if (!t || !t.getAttribute) return;
      /* v5.3.2 玩家编辑草稿：输入即记进 playerDraft（AI 更新触发重绘时据此保留未保存的输入；草稿不落盘） */
      const pfk = t.getAttribute('data-sjda-pf');
      if (pfk != null && playerDraft && playerDraft.cur) {
        if (pfk === '名称') playerDraft.cur.title = String(t.value || '');
        else if (pfk === '触发词') playerDraft.cur.trigger = String(t.value || '');
        else if (pfk === '粘性') playerDraft.cur.sticky = String(t.value || '');
        else if (Object.prototype.hasOwnProperty.call(playerDraft.cur.f, pfk)) playerDraft.cur.f[pfk] = String(t.value || '');
        return;
      }
      /* v6.7.0 剧情页：下一步剧情节拍文本草稿（AI 重绘不丢字；保存才落盘） */
      if (t.getAttribute('data-sjda-beat-text') != null) { syncNextDraftFromDom(); refreshNextDraftUi(); return; }
      /* v6.9.0 助手抽屉草稿 */
      if (t.getAttribute('data-sjda-assistin') != null) { assistDraftInput = String(t.value || ''); return; }
      /* v6.0.0 分类浮层：提示词字数实时更新 */
      if (t.getAttribute('data-sjda-catprompt') != null) {
        const row = t.closest ? t.closest('[data-sjda-catcfgrow]') : null;
        catCfgCountRow(row, t.getAttribute('data-sjda-catprompt'));
        return;
      }
      /* 搜索框：随打随记（重绘不丢字；这里只影响筛选，不写盘） */
      if (t.getAttribute('data-sjda-search') == null) return;
      const v = String(t.value || '');
      if (v === searchQuery) return;
      searchQuery = v;
      const clr = root.querySelector('[data-sjda-searchclear]');
      if (clr) { if (searchQuery) clr.removeAttribute('hidden'); else clr.setAttribute('hidden', 'hidden'); }
      /* 选择栏在 body 之外、不会被重绘，所以用**类**控制显隐（不删节点）：
       * 删了它，refreshSelBar 会找不到容器；而搜索时本来也不该显示"勾选"这条栏。 */
      if (root.classList) root.classList.toggle('sjda-searching', !!searchQuery);
      rerenderBody();
    });

    /* 勾选/取消「目标分类」→ 立刻进草稿（v1.9.0）。
     * 不存的话，切一次页回来勾选就全丢了 —— 而这是"我这次想让它写哪几类"的意图。 */
    root.addEventListener('change', (e) => {
      const t = e.target;
      if (!t || !t.getAttribute) return;
      /* v6.7.0 剧情页：下一步剧情节拍类型（只记进草稿，不重绘免失焦；行顺序仍由 ↑ ↓ 决定） */
      if (t.getAttribute('data-sjda-beat-type') != null) {
        syncNextDraftFromDom();
        const row = t.closest ? t.closest('[data-sjda-beat-row]') : null;
        const ta = row && row.querySelector ? row.querySelector('[data-sjda-beat-text]') : null;
        if (ta) ta.placeholder = nextBeatPlaceholder(t.value);
        refreshNextDraftUi();
        return;
      }
      if (t.getAttribute('data-sjda-beat-actor') != null) { syncNextDraftFromDom(); refreshNextDraftUi(); return; }
      if (t.getAttribute('data-sjda-nextkeep') != null) {
        syncNextDraftFromDom();
        UI.nextKeepDraft = !!t.checked;
        rerender();
        return;
      }
      /* v5.1.0 自动整理：间隔 / 整理模型（全局设置，改完存盘即可，不重绘浮层免丢焦点） */
      if (t.getAttribute('data-sjda-orgevery') != null) {
        const n = Math.floor(Number(t.value));
        if (ORG_EVERY_OPTS.indexOf(n) >= 0) orgCfgSave({ every: n });
        return;
      }
      if (t.getAttribute('data-sjda-orgmodel') != null) {
        orgCfgSave({ profile: String(t.value || '') });
        return;
      }
      if (t.getAttribute('data-sjda-orgmodelname') != null) {
        orgCfgSave({ model: String(t.value || '') });
        return;
      }
      if (t.getAttribute('data-sjda-orgmaxtok') != null) {
        orgCfgSave({ maxTokens: Number(t.value) });
        return;
      }
      if (t.getAttribute('data-sjda-orgtimeout') != null) {
        orgCfgSave({ timeoutSec: Number(t.value) });
        return;
      }
      /* v6.5.0：导出可选附带项（分类配置 / 叙事视角）→ 切换后重开导出浮层刷新文本 */
      if (t.getAttribute('data-sjda-expinc') != null) {
        const k = String(t.getAttribute('data-sjda-expinc') || '');
        if (Object.prototype.hasOwnProperty.call(exportInc, k)) exportInc[k] = !!t.checked;
        try { doExport(); } catch (e) {}
        return;
      }
      /* v5.2.0：设定维护模式（主 API / 副 API）+ 最近对话轮数 */
      if (t.getAttribute('data-sjda-mgrmode') != null) {
        if (!t.checked) return;
        const v = (String(t.value || '') === 'sub') ? 'sub' : 'main';
        if (mgrCfg().mode === v) return;
        mgrSetMode(v);
        toast('info', v === 'sub'
          ? '已切换为「副 API 接管」：主 AI 只写正文，每轮回复落定后由副 API 管理员维护设定。'
          : '已切换为「主 API 写入」（现状）：主 AI 在正文末尾写 <world_edit>。');
        try { rerender(); } catch (e) {}
        return;
      }
      if (t.getAttribute('data-sjda-mgrrounds') != null) {
        mgrCfgSave({ rounds: Number(t.value) });
        return;
      }
      if (t.getAttribute('data-sjda-mgrtidy') != null) { mgrCfgSave({ tidyWithFloor: !!t.checked }); return; }
      if (t.getAttribute('data-sjda-mgrworld') != null) { mgrCfgSave({ autoWriteWorld: !!t.checked }); return; }
      if (t.getAttribute('data-sjda-mgrstory') != null) { mgrCfgSave({ autoWriteStory: !!t.checked }); return; }
      if (t.getAttribute('data-sjda-mgrretry') != null) { mgrCfgSave({ retryOnBadFormat: !!t.checked }); return; }
      if (t.getAttribute('data-sjda-mgrskip0') != null) { mgrCfgSave({ skipOpeningFloor: !!t.checked }); try { rerender(); } catch (e) {} return; }
      if (t.getAttribute('data-sjda-bpenable') != null && typeof readBlueprint === 'function') {
        const bp = readBlueprint();
        bp.enabled = !!t.checked;
        writeBlueprint(bp);
        try { inject(); } catch (e) {}
        try { rerender(); } catch (e) {}
        return;
      }
      if (t.getAttribute('data-sjda-bpactsel') != null) {
        UI.bpActView = String(t.value || '');
        try { rerender(); } catch (e) {}
        return;
      }
      const achk = t.getAttribute('data-sjda-assistchk');
      if (achk) {
        const parts = String(achk).split(':');
        if (parts.length === 3) {
          const kind = (parts[0] === 'd' || parts[0] === 'b' || parts[0] === 'n') ? parts[0] : 'w';
          const pid = parts[1];
          const idx = Number(parts[2]);
          const found = assistFindProposal(pid);
          if (found) {
            const cobj = assistGetChecks(found.proposal);
            if (!cobj[kind]) cobj[kind] = {};
            cobj[kind][idx] = !!t.checked;
            try { paintAssistSheet(); } catch (e) {}
          }
        }
        return;
      }
      /* v6.0.0 P4 / v6.8.0：自动大总结开关（按聊天存 sjda_story.autoSum；默认关；开启后每 20 轮或未总结满 12 条触发） */
      if (t.getAttribute('data-sjda-sumauto') != null) {
        const stS = readStory();
        stS.autoSum = !!t.checked;
        writeStory(stS);
        toast('info', stS.autoSum
          ? ('已开启：每 ' + STORY_AUTO_SUM_ROUNDS + ' 轮或未总结满 ' + STORY_AUTO_SUM_EVENTS + ' 条自动生成大总结（副 API 管理员完成后触发）。')
          : '已关闭自动大总结。');
        return;
      }
      /* v5.1.0 增补：破限 / 预设片段 —— 换预设（默认勾选该预设启用的片段）或单个片段勾选 */
      if (t.getAttribute('data-sjda-orgpreset') != null) {
        const name = String(t.value || '');
        let picks = [];
        if (name) {
          const ps = orgChatPresetGet(name);
          picks = ps ? orgChatPresetEntries(ps).filter((e) => e.enabled).map((e) => e.identifier) : [];
        }
        orgCfgSave({ preset: name, picks });
        const box = orgPickBoxEl();
        if (box) box.innerHTML = orgPresetPicksHtml(name, picks);
        return;
      }
      if (t.getAttribute('data-sjda-orgpick') != null) {
        const id = String(t.getAttribute('data-sjda-orgpick') || '');
        if (!id) return;
        const c0 = orgCfg();
        const set = {};
        for (const x of c0.picks) set[x] = 1;
        if (t.checked) set[id] = 1; else delete set[id];
        const picks = Object.keys(set);
        orgCfgSave({ picks });
        const box = orgPickBoxEl();
        const cnt = box && box.querySelector('[data-sjda-orgpickcount]');
        if (cnt) {
          const ps = orgChatPresetGet(c0.preset);
          const ents = ps ? orgChatPresetEntries(ps) : [];
          const n = ents.filter((e) => set[e.identifier]).length;
          cnt.innerHTML = orgPresetCountLine(n, ents.length, mgrIsSub());
        }
        return;
      }
      /* 设定方向：落到分类改了 → 只重绘「二级」下拉容器（不动已输入的文本） */
      if (t.getAttribute('data-sjda-goalcat') != null) {
        const def = catDef(String(t.value || ''));
        const form = t.closest ? t.closest('.sjda-form') : null;
        const box = form && form.querySelector('[data-sjda-goalsubbox]');
        if (box) {
          if (def && def.subs) {
            box.innerHTML = '<div class="sjda-formtitle" style="margin-top:12px">二级<span class="sjda-formnote">可留空</span></div>'
              + '<select class="sjda-input" data-sjda-goalsub><option value="">（不限）</option>'
              + def.subs.map((sv) => '<option value="' + sv + '">' + sv + '</option>').join('') + '</select>';
          } else box.innerHTML = '';
        }
        return;
      }
      /* 二级下拉（角色 / 势力组织）：切换后只暂存草稿并按新模板重绘，点「保存」才落盘（不丢字段） */
      if (t.getAttribute('data-sjda-f-sub') != null) {
        const v = String(t.value || '');
        const curRoot = panelRoot();
        const prevFields = (UI.formDraft && UI.formDraft.catId === UI.catId && String(UI.formDraft.itemId || '') === String(UI.itemId || '') && UI.formDraft.fields) ? Object.assign({}, UI.formDraft.fields) : {};
        if (curRoot && curRoot.querySelectorAll) {
          Array.from(curRoot.querySelectorAll('[data-sjda-f]')).forEach((el) => {
            const k = el.getAttribute('data-sjda-f');
            if (k) prevFields[k] = String(el.value == null ? '' : el.value);
          });
        }
        const qv = (sel) => { const el = curRoot && curRoot.querySelector ? curRoot.querySelector(sel) : null; return el ? String(el.value == null ? '' : el.value) : null; };
        const qc = (sel) => { const el = curRoot && curRoot.querySelector ? curRoot.querySelector(sel) : null; return el ? !!el.checked : null; };
        const titleV = qv('[data-sjda-f-title]');
        const parentV = qv('[data-sjda-f-parent]');
        const trigV = qv('[data-sjda-f-trigger]');
        const stickyV = qv('[data-sjda-f-sticky]');
        const base = readBase();
        const c = findCat(base, UI.catId);
        const editing = (UI.itemId && c) ? (c.items || []).find((x) => x && x.id === UI.itemId) : null;
        if (editing && editing.fields) {
          for (const ek of Object.keys(editing.fields)) {
            if (!Object.prototype.hasOwnProperty.call(prevFields, ek)) prevFields[ek] = String(editing.fields[ek] == null ? '' : editing.fields[ek]);
          }
        }
        UI.subDraft = v;
        UI.formDraft = {
          catId: UI.catId, itemId: UI.itemId || '',
          title: titleV != null ? titleV : (editing ? String(editing.title || '') : ''),
          parent: parentV != null ? parentV : (editing ? String(editing.parent || '') : ''),
          trigger: trigV != null ? trigV : (editing && Array.isArray(editing.trigger) ? editing.trigger.join('，') : ''),
          sticky: stickyV != null ? stickyV : (editing && editing.sticky != null ? String(editing.sticky) : ''),
          follow: qc('[data-sjda-f-follow]') != null ? qc('[data-sjda-f-follow]') : !!(editing && editing.follow === true),
          lock: qc('[data-sjda-f-lock]') != null ? qc('[data-sjda-f-lock]') : !!(editing && editing.lock === true),
          orgLock: qc('[data-sjda-f-orglock]') != null ? qc('[data-sjda-f-orglock]') : !!(editing && editing.orgLock === true),
          fields: prevFields,
        };
        rerender();
        return;
      }
      /* v2.29：方向的时效下拉 —— 选「自定义…」才露出数字框。
       * 只切显隐、不重绘：重绘会把用户刚输入的文本清掉。 */
      if (t.getAttribute('data-sjda-dirrounds') != null) {
        const form = t.closest ? t.closest('.sjda-form') : null;
        const box = form && form.querySelector('[data-sjda-dirrounds-custom]');
        if (box) box.style.display = (t.value === 'custom') ? 'flex' : 'none';
        return;
      }
      /* v2.2.0：方向类型切换（建设 / 修改）—— 只切两类字段的显隐，不重绘
       *（重绘会清掉刚输入的要求文本）。「要几条」只服务建设类；「目标条目」只服务修改类。 */
      if (t.getAttribute('data-sjda-goalkind') != null) {
        const form = t.closest ? t.closest('.sjda-form') : null;
        if (!form) return;
        const kk = t.getAttribute('data-sjda-goalkind');
        const isM = kk === 'modify';
        const isA = kk === 'auto';
        const om = form.querySelector('[data-sjda-onlymodify]');
        const ob = form.querySelector('[data-sjda-onlybuild]');
        if (om) om.style.display = (isM || isA) ? '' : 'none';   // 修改必填目标；自动判断可选目标
        if (ob) ob.style.display = isM || isA ? 'none' : '';
        if (form.querySelectorAll) {
          Array.from(form.querySelectorAll('.sjda-goalkind')).forEach((lb) => {
            const inp = lb.querySelector('[data-sjda-goalkind]');
            if (lb.classList) lb.classList.toggle('sjda-goalkind-on', !!(inp && inp.getAttribute('data-sjda-goalkind') === kk));
          });
        }
        return;
      }
      /* v2.2：条目模板的勾选列表 —— 只更新计数，不重绘（重绘会丢滚动位置与刚勾的状态）。
       * 走 change 而不是 click：点 label 文字也会切换勾选，那时 target 是 span 不是 input。 */
      if (t.getAttribute('data-sjda-itplpick') != null) { itplSyncCount(); return; }
      /* v2.10：模板备份的勾选 —— 只重算导出文本与计数，不重绘（重绘会丢滚动位置与勾选状态）。 */
      if (t.getAttribute('data-sjda-tplbkcheck') != null) {
        const key = t.getAttribute('data-sjda-tplbkcheck');
        if (!tplBkPicked) {
          /* 第一次改动：把「默认全选」落成显式集合，再按这次点击增删。 */
          tplBkPicked = new Set();
          const root2 = panelRoot();
          if (root2 && root2.querySelectorAll) {
            Array.from(root2.querySelectorAll('[data-sjda-tplbkcheck]')).forEach((el) => {
              if (el.checked) tplBkPicked.add(el.getAttribute('data-sjda-tplbkcheck'));
            });
          }
        }
        if (t.checked) tplBkPicked.add(key); else tplBkPicked.delete(key);
        refreshTplBkExport();
        return;
      }
    });

    root.addEventListener('click', (e) => {
      const rawT = e.target;
      const t = (rawT && rawT.nodeType === 3) ? rawT.parentElement : rawT;
      if (!t || !t.closest) return;
      // 事件委托判定：必须区分「按钮自身」与「遮罩本体」。
      // 遮罩是按钮的祖先，裸 closest 会把所有点击都误判成「关闭」（乐享/silly tavern 踩坑 #2）。
      const hitBtn = (n) => { const el = t.closest('[' + n + ']'); return !!(el && !el.classList.contains('sjda-mask')); };
      const hitMask = () => !!(t.classList && t.classList.contains('sjda-mask'));
      const val = (n) => { const el = t.closest('[' + n + ']'); return el ? el.getAttribute(n) : null; };

      /* ---------- 单行转发动作表（v1.6.4 整理）----------
       * 判据很窄：**只需要"按钮自己的 data 值"（或完全无参）**的才进表。
       * 需要 prompt / confirm / 读表单字段 / 多步状态的分支仍留在下面的 if 链 ——
       * 表驱动只吃样板（每条 `if (hitBtn(..)) { f(val(..)); return; }` 三行），不吃逻辑，
       * 所以这张表不会长成一张难读的大表。新增一个"点一下就调用某函数"的按钮，只需加一行。
       * ⚠️ 分成两张表是因为**顺序有意义**：浮层动作必须早于「点遮罩关面板」的判定，
       *    否则点浮层里的按钮会连带把整个面板关掉。 */
      const SHEET_ACTIONS = {
        'data-sjda-sheetclose': () => closeSheet(),
        'data-sjda-psok':       () => promptSheetOk(),
        'data-sjda-assist':     (v) => openAssistSheet(v === 'dir' ? 'dir' : ((v === 'story' || v === 'blueprint') ? 'story' : '')),
        'data-sjda-assistmode': (v) => assistSetMode(v),
        'data-sjda-assistperm': (v) => assistSetPerm(v),
        'data-sjda-assistclear': () => assistClear(),
        'data-sjda-assiststop': () => assistStop(),
        'data-sjda-assistapply': (v) => {
          const btn = t.closest('[data-sjda-assistapply]');
          const sig = btn ? String(btn.getAttribute('data-sig') || '') : '';
          assistApplyProposal(v, sig ? { expectedRaw: sig } : {});
        },
        'data-sjda-assistundo': (v) => assistUndoLast(v),
        'data-sjda-assistquick': (v) => { if (v) assistSend(v); },
        'data-sjda-assistsend': () => {
          const sh = sheetEl();
          const inp = sh && sh.querySelector('[data-sjda-assistin]');
          const txt = inp ? inp.value : assistDraftInput;
          if (txt && String(txt).trim()) assistSend(txt);
        },
        'data-sjda-assistall': (v) => {
          const btn = t.closest('[data-sjda-assistall]');
          const on = !(btn && btn.getAttribute('data-v') === '0');
          const found = assistFindProposal(v);
          if (!found) return;
          const cobj = assistGetChecks(found.proposal);
          (found.proposal.worldLines || []).forEach((_, i) => { cobj.w[i] = on; });
          (found.proposal.dirOps || []).forEach((_, i) => { cobj.d[i] = on; });
          (found.proposal.bpOps || []).forEach((_, i) => { if (!cobj.b) cobj.b = {}; cobj.b[i] = on; });
          ((found.proposal.nextPatch && found.proposal.nextPatch.beats) || []).forEach((_, i) => { if (!cobj.n) cobj.n = {}; cobj.n[i] = on; });
          try { paintAssistSheet(); } catch (e) {}
        },
        'data-sjda-bptoggle': () => { UI.bpOpen = !UI.bpOpen; try { rerender(); } catch (e) {} },
        'data-sjda-bptab': (v) => { UI.bpTab = String(v || 'acts'); try { rerender(); } catch (e) {} },
        'data-sjda-bpreveal': (v) => {
          if (!UI.bpReveal) UI.bpReveal = {};
          UI.bpReveal[v] = !UI.bpReveal[v];
          try { rerender(); } catch (e) {}
        },
        'data-sjda-bppremisesave': () => {
          const r = panelRoot();
          if (!r || typeof readBlueprint !== 'function') return;
          const b = readBlueprint();
          const getV = (k) => { const el = r.querySelector('[data-sjda-bppremise="' + k + '"]'); return el ? String(el.value || '').trim() : null; };
          const idea = getV('idea'); if (idea != null) b.premise.idea = idea.slice(0, 500);
          const outline = getV('outline'); if (outline != null) b.premise.outline = outline.slice(0, 800);
          const tone = getV('tone'); if (tone != null) b.premise.tone = tone.slice(0, 120);
          const secret = getV('secret'); if (secret != null) b.premise.secret = secret.slice(0, 600);
          writeBlueprint(b);
          toast('success', '已保存总纲');
          try { inject(); rerender(); } catch (e) {}
        },
        'data-sjda-bppremisedraft': () => {
          const r = panelRoot();
          const el = r && r.querySelector('[data-sjda-bppremise="idea"]');
          const idea = el ? String(el.value || '').trim() : ((typeof readBlueprint === 'function' ? readBlueprint().premise.idea : '') || '');
          if (el && idea && typeof readBlueprint === 'function') {
            const b = readBlueprint();
            b.premise.idea = idea.slice(0, 500);
            writeBlueprint(b);
          }
          const prompt = idea
            ? ('我有以下故事想法，请帮我起草长篇总纲（含全局幕后真相）、第一幕与 3–5 个里程碑节点，以及 2–3 条伏笔（输出 <blueprint_edit> 变更单）：\n' + idea)
            : '请结合我当前的设定库，帮我起草一版长篇总纲、第一幕节点和 2–3 条伏笔（输出 <blueprint_edit> 变更单）。';
          openAssistSheet('story', { prefill: prompt, autoSend: false });
        },
        'data-sjda-bpactnew': () => { if (typeof bpOpenActSheet === 'function') bpOpenActSheet(''); },
        'data-sjda-bpactedit': (v) => { if (typeof bpOpenActSheet === 'function') bpOpenActSheet(v); },
        'data-sjda-bpactset': (v) => {
          if (typeof readBlueprint !== 'function') return;
          const b = readBlueprint();
          const a = b.acts.find((x) => x.id === v);
          if (!a) return;
          b.activeActId = a.id;
          if (a.status === 'planned') a.status = 'active';
          writeBlueprint(b);
          try { inject(); rerender(); } catch (e) {}
        },
        'data-sjda-bpactdraft': (v) => {
          if (typeof readBlueprint !== 'function') return;
          const b = readBlueprint();
          const a = b.acts.find((x) => x.id === v);
          const prompt = a
            ? ('请帮我审视并调整当前幕「' + a.title + '」的里程碑节点与节奏（输出 <blueprint_edit>）。')
            : '请帮我设计本幕的里程碑节点（输出 <blueprint_edit>）。';
          openAssistSheet('story', { prefill: prompt, autoSend: false });
        },
        'data-sjda-bpnodeadd': (v) => { if (typeof bpOpenNodeSheet === 'function') bpOpenNodeSheet(v, ''); },
        'data-sjda-bpnodeedit': (v) => {
          const [aid, nid] = String(v || '').split(':');
          if (typeof bpOpenNodeSheet === 'function') bpOpenNodeSheet(aid, nid);
        },
        'data-sjda-bpnodepin': (v) => {
          const [aid, nid] = String(v || '').split(':');
          const b = readBlueprint();
          const a = b.acts.find((x) => x.id === aid);
          const nd = a && a.nodes.find((n) => n.id === nid);
          if (!nd) return;
          nd.pin = !nd.pin;
          writeBlueprint(b);
          try { inject(); rerender(); } catch (e) {}
        },
        'data-sjda-bpnodestatus': (v) => {
          const [aid, nid] = String(v || '').split(':');
          const b = readBlueprint();
          const a = b.acts.find((x) => x.id === aid);
          const nd = a && a.nodes.find((n) => n.id === nid);
          if (!nd) return;
          const cyc = ['pending', 'active', 'done', 'skipped'];
          nd.status = cyc[(cyc.indexOf(nd.status) + 1) % cyc.length];
          writeBlueprint(b);
          try { inject(); rerender(); } catch (e) {}
        },
        'data-sjda-bpfsadd': () => { if (typeof bpOpenFsSheet === 'function') bpOpenFsSheet(''); },
        'data-sjda-bpfsedit': (v) => { if (typeof bpOpenFsSheet === 'function') bpOpenFsSheet(v); },
        'data-sjda-bpfspin': (v) => {
          const b = readBlueprint();
          const fs = b.foreshadows.find((f) => f.id === v);
          if (!fs) return;
          fs.pin = !fs.pin;
          writeBlueprint(b);
          try { inject(); rerender(); } catch (e) {}
        },
        'data-sjda-bpfsstatus': (v) => {
          const b = readBlueprint();
          const fs = b.foreshadows.find((f) => f.id === v);
          if (!fs) return;
          const cyc = ['unplanted', 'planted', 'resolved', 'dropped'];
          fs.status = cyc[(cyc.indexOf(fs.status) + 1) % cyc.length];
          writeBlueprint(b);
          try { inject(); rerender(); } catch (e) {}
        },
        'data-sjda-bpdrop': (v) => {
          const [kind, id] = String(v || '').split(':');
          if (typeof bpDropToNext === 'function') {
            const r = bpDropToNext(kind, id);
            if (!r.ok && r.why) toast('warning', r.why);
          }
        },
        'data-sjda-bpsplit': (v) => {
          const [kind, id] = String(v || '').split(':');
          if (typeof bpSplitWithAssist === 'function') bpSplitWithAssist(kind, id);
        },
        'data-sjda-bparchive': () => { if (typeof bpOpenArchiveSheet === 'function') bpOpenArchiveSheet(); },
        'data-sjda-bpvolpin': (v) => {
          const b = readBlueprint();
          const vol = b.volumes.find((x) => x.id === v);
          if (!vol) return;
          vol.pin = !vol.pin;
          writeBlueprint(b);
          try { inject(); rerender(); } catch (e) {}
        },
        'data-sjda-bpvoledit': (v) => { if (typeof bpOpenVolSheet === 'function') bpOpenVolSheet(v); },
        'data-sjda-bpvoldel': (v) => {
          const b = readBlueprint();
          b.volumes = b.volumes.filter((x) => x.id !== v);
          writeBlueprint(b);
          try { inject(); rerender(); } catch (e) {}
        },
        'data-sjda-tploldexp':  (v) => tplOldExport(tplLoadLib().lib, v),
        'data-sjda-itploldexp': (v) => tplOldExport(itplLoadLib().lib, v),
        'data-sjda-trash':      () => { closeSheet(); openTrashSheet(); },
        'data-sjda-sheetok':    () => doImportCommit(false),
        'data-sjda-sheetmerge': () => doImportCommit(true),
        'data-sjda-diaglog':    () => openDiagLogSheet(),
        'data-sjda-logcopy':    () => diagCopy(),
        'data-sjda-logexport':  () => diagExport(),
        'data-sjda-logclear':   () => {
          if (hostWin().confirm && !hostWin().confirm('清空本聊天的诊断日志？（不影响设定）')) return;
          clearDiag(); paintDiagSheet(); toast('info', '已清空诊断日志。');
        },
        'data-sjda-rlsame':     () => relLabelSame(),
        'data-sjda-rlok':       () => relLabelOk(),
        'data-sjda-rladdok':    () => relAddOk(),
        /* ---- v5.0.0 玩家页浮层 ---- */
        'data-sjda-stateok':    (v) => { const s = String(v || ''); const i = s.indexOf('|'); stateSheetOk(s.slice(0, i), s.slice(i + 1)); },
        'data-sjda-pcurok':     (v) => playerCurOk(v),
        'data-sjda-pcpreset':   (v) => playerCurPreset(v),
        'data-sjda-pacctok':    (v) => playerAcctOk(v),
        'data-sjda-pdbtok':     (v) => playerDebtOk(v),
        'data-sjda-pitemok':    (v) => playerItemOk(v),
        'data-sjda-pswitch':    () => {
          const gs = globalStore();
          const next = !playerInjectOn();
          if (gs) gs.set(PLAYER_INJECT_KEY, next ? '1' : '0');
          inject();
          try { rerender(); } catch (e) {}
          try { if (sheetEl()) openSettingsSheet(); } catch (e) {}
          toast('info', next ? '已开启：注入【玩家】块。' : '已关闭：不注入【玩家】块（玩家页照常可用）。');
        },
        /* ---- v5.1.0 自动整理（每 N 轮副 API 调关系/触发词） ---- */
        'data-sjda-orgon':      () => {
          const next = !orgCfg().on;
          const cur = orgCfgSave({ on: next });
          try { if (sheetEl()) openSettingsSheet(); else rerender(); } catch (e) {}
          toast('info', next ? ('已开启自动整理：每 ' + cur.every + ' 轮一次（消息落定后异步跑）。') : '已关闭自动整理。');
        },
        'data-sjda-orgnow':     () => { toast('info', '开始整理…'); try { orgRun('manual'); } catch (e) {} },
        'data-sjda-mgrnow':     () => {
          if (!mgrIsSub()) return;
          toast('info', '开始管理本层…');
          try { mgrRunFloor(null, { manual: true, force: true }); } catch (e) {}
        },
        'data-sjda-dirrun':     () => {
          toast('info', '开始执行设定方向…');
          try { mgrRunDirections(); } catch (e) {}
        },
        'data-sjda-mgrundo':    () => {
          try {
            const r = mgrUndoFloor();
            toast(r && r.ok ? 'success' : 'warning', r && r.ok ? '已撤销本层管理。' : '本层没有可撤销的管理记录。');
            try { rerender(); } catch (e) {}
          } catch (e) {}
        },
        'data-sjda-orgundo':    () => { try { orgUndoLast(); } catch (e) {} },
        'data-sjda-orgpickreset': () => {
          const cfg = orgCfg();
          if (!cfg.preset) return;
          const ps = orgChatPresetGet(cfg.preset);
          const picks = ps ? orgChatPresetEntries(ps).filter((e) => e.enabled).map((e) => e.identifier) : [];
          orgCfgSave({ picks });
          try { if (sheetEl()) openSettingsSheet(); else rerender(); } catch (e) {}
        },
        'data-sjda-pickfile':   (v) => pickImportFile(v),
        'data-sjda-tpl':        () => doTemplates(),
        'data-sjda-tplsave':    () => tplStoreCurrent(),
        'data-sjda-tpluse':     (v) => tplUse(v),
        'data-sjda-tplreplace': (v) => tplReplaceFromChat(v),
        'data-sjda-tplnew':     () => itplPickSheet('tpl'),
        'data-sjda-tplbind':    (v) => tplBindTap(v),
        'data-sjda-tplunbind':  (v) => tplUnbindTap(v),
        'data-sjda-tpldef':     (v) => tplToggleDefault(v),
        'data-sjda-tplren':     (v) => tplRename(v),
        'data-sjda-tpldel':     (v) => tplDelete(v),
        'data-sjda-tplskip':    () => tplToggleSkip(),
        /* 条目模板（v2.2） */
        'data-sjda-itplnew':    () => itplPickSheet(),
        'data-sjda-itplsave':   () => itplSaveFromSheet(),
        'data-sjda-itpluse':    (v) => itplUseSheet(v),
        'data-sjda-itplapply':  (v) => itplApply(v),
        'data-sjda-itplren':    (v) => itplRename(v),
        'data-sjda-itpldel':    (v) => itplDelete(v),
        'data-sjda-itplall':    () => itplCheckAll(true),
        'data-sjda-itplnone':   () => itplCheckAll(false),
        /* 模板备份（v2.8；v2.10 加导出范围与三模式导入） */
        'data-sjda-tplbkp':     () => openTplBackupSheet(),
        'data-sjda-tplbkmode':  (v) => { tplBkMode = (v === 'in') ? 'in' : 'out'; tplBkMsg = ''; paintTplBackupSheet(); },
        'data-sjda-tplbkall':   () => { tplBkPicked = null; paintTplBackupSheet(); },
        'data-sjda-tplbknone':  () => {
          tplBkPicked = new Set();
          const r0 = panelRoot();
          if (r0 && r0.querySelectorAll) {
            Array.from(r0.querySelectorAll('[data-sjda-tplbkcheck]')).forEach((el) => { el.checked = false; });
          }
          refreshTplBkExport();
        },
        /* 导入方式三选一：**不重绘**（用户可能已经粘了 JSON）——只换按钮选中态与那句说明。 */
        'data-sjda-tplbkmode2': (v) => {
          tplBkImportMode = (v === 'overwrite' || v === 'replace') ? v : 'skip';
          const r = panelRoot();
          if (r && r.querySelectorAll) {
            Array.from(r.querySelectorAll('[data-sjda-tplbkmode2]')).forEach((el) => {
              if (el.classList) el.classList.toggle('sjda-mindsegon', el.getAttribute('data-sjda-tplbkmode2') === tplBkImportMode);
            });
            const map = {
              skip: '同名的跳过，只加备份里多出来的 —— 最安全。',
              overwrite: '备份里有的，同名那份<b>整份换掉</b>；备份里没有的照旧留着。适合「更新某几套」。',
              replace: '先清空两个库再导入 —— <b>以备份为准</b>。模板删了不可恢复，建议先导出留底。',
            };
            const tip = r.querySelector('.sjda-sheet .sjda-tplbktip');
            if (tip) tip.innerHTML = map[tplBkImportMode] || '';
          }
        },
        'data-sjda-tplbkrun':   () => tplBackupDo(),
      };
      const PANEL_ACTIONS = {
        /* 点分类 = 展开 / 收起（v1.9.0）。原来是"进入该分类的另一个页面"，
         * 现在条目直接铺在下面，所以同一个手势变成了折叠开关。 */
        'data-sjda-opencat':    (v) => { if (UI.catOpen[v]) delete UI.catOpen[v]; else UI.catOpen[v] = 1; rerender(); },
        /* 分类旁边的「＋」：直接在这个分类里新建（进编辑页，分类已选好） */
        'data-sjda-additem':    (v) => { UI.catId = v; UI.itemId = ''; UI.mode = 'edit'; UI.parentDraft = ''; UI.subDraft = ''; UI.formDraft = null; rerender({ top: true }); },
        /* 全部展开 / 全部收起：分类多、想通读一遍时比一个个点快得多 */
        'data-sjda-toggleall':  () => {
          const cats = (readBase().cats || []).filter((c) => c.name !== REL_CAT_NAME);
          const allOpen = cats.length > 0 && cats.every((c) => !!UI.catOpen[c.id]);
          if (allOpen) UI.catOpen = {};
          else { for (const c of cats) UI.catOpen[c.id] = 1; }
          rerender();
        },
        /* 条目卡现在渲染在总览里，所属分类由卡上的 data-sjda-incat 带过来（UI.catId 是编辑页状态） */
        'data-sjda-itemup':     (v) => moveItem(catOfEl(v) || UI.catId, v, -1),
        'data-sjda-itemdown':   (v) => moveItem(catOfEl(v) || UI.catId, v, 1),
        'data-sjda-addchild':   (v) => { UI.catId = catOfEl(v) || UI.catId; UI.itemId = ''; UI.mode = 'edit'; UI.parentDraft = v; UI.subDraft = ''; UI.formDraft = null; rerender({ top: true }); },
        'data-sjda-reladdk':    (v) => { const k = String(v || '').split('|'); panelRelAdd(k[0], k.slice(1).join('|')); },
        'data-sjda-reldelr':    (v) => panelRelDel(v),
        'data-sjda-reledge':    (v) => panelRelEdit(v),
        /* v2.1 提示条上的那一个动作：走的是现成的「套用模板」（有确认 + 套前快照） */
        'data-sjda-papply':     (v) => tplUse(v),
        'data-sjda-fbgoto':     (v) => fbGoto(v),
        'data-sjda-gotoitem':   (v) => gotoItem(v),
        'data-sjda-weundo':     (v) => weUndoFloor(v),
        'data-sjda-welock':     (v) => weToggleLock(v),
        'data-sjda-fbnew':      (v) => fbNewFrom(v),
        'data-sjda-fbretry':    (v) => fbRetry(v),
        'data-sjda-fbrescan':   () => fbRescanLast(),
        'data-sjda-fbdone':     (v) => fbMark(v, 'done'),
        'data-sjda-fbignore':   (v) => fbMark(v, 'ignored'),
        'data-sjda-fbmore':     () => { UI.fbMore = !UI.fbMore; rerender(); },
        'data-sjda-theme':      () => toggleTheme(),
        'data-sjda-settings':   () => openSettingsSheet(),
        'data-sjda-restorecats': () => restoreCats(),
        'data-sjda-export':     () => doExport(),
        'data-sjda-import':     () => doImport(),
        'data-sjda-save':       () => saveNow(),
        'data-sjda-toggle':     (v) => { if (UI.catOpen[v]) delete UI.catOpen[v]; else UI.catOpen[v] = 1; rerender(); },
        // ⚠️ 不自动聚焦：手机上自动聚焦＝立刻弹键盘＝面板立刻压成上半屏，
        //    正是"点一下改就只剩一半"的来源。让用户自己点输入框。
        'data-sjda-itemexpand': (v) => { if (UI.expanded[v]) delete UI.expanded[v]; else UI.expanded[v] = 1; rerender(); },
        'data-sjda-tab':        (v) => {
          const nx = (TAB_IDS.indexOf(v) >= 0) ? v : 'cur';
          if (nx === UI.tab) return;
          UI.tab = nx;
          UI.itemId = null;
          UI.prefill = null;
          searchQuery = '';             // 搜索是「当前设定」页的临时状态，切走就清
          plotEdit = null;              // 切页时退出方向的编辑态，避免下次进来停在半截表单
          UI.subDraft = ''; UI.parentDraft = ''; UI.formDraft = null;
          if (nx === 'player') ensurePlayerForPanel();   // v5.0.0：首次进玩家页自动建
          rerender({ top: true });      // 换页 = 换内容 → 回到顶部（而不是沿用上页的滚动位置）
          /* 导航栏横向滚动：当前项要自动滚进可视区，否则点完末尾的页它可能还在屏幕外。 */
          try {
            const root = panelRoot();
            const cur = root && root.querySelector('.sjda-tab.sjda-tabon');
            if (cur && cur.scrollIntoView) cur.scrollIntoView({ inline: 'center', block: 'nearest' });
          } catch (e) { /* 滚动失败不影响切页 */ }
        },
        'data-sjda-plotnew':    () => { plotEdit = { cat: 'dirs', id: '' }; rerender({ top: true }); },
        'data-sjda-plotedit':   (v) => { const k = plotKey(v); if (!k) return; plotEdit = k; rerender({ top: true }); },
        'data-sjda-plottoggle': (v) => { const k = plotKey(v); if (k) plotToggleItem(k.cat, k.id); },
        'data-sjda-plotback':   () => { plotEdit = null; rerender({ top: true }); },
        'data-sjda-plotsave':   () => plotSaveForm(),
        'data-sjda-plotdel':    (v) => { const k = plotKey(v); if (k) plotDelItem(k.cat, k.id); },
        'data-sjda-itemtoggle': (v) => toggleItem(v),
        'data-sjda-forceitem':  (v) => toggleForce(v),   // v5.3.3：本轮强制注入（再点取消）
        'data-sjda-canceledit': () => { UI.itemId = null; UI.prefill = null; UI.parentDraft = ''; UI.subDraft = ''; UI.formDraft = null; rerender({ top: true }); },
        'data-sjda-searchclear': () => { searchQuery = ''; rerender({ top: true }); },
        'data-sjda-restoretrash': (v) => {
          const r = restoreTrash(parseInt(v, 10));
          paintTrashSheet();          // v1.12：记录在浮层里，恢复后要重绘浮层（面板同步 rerender）
          toast(r.ok ? 'success' : 'warning', r.msg);
        },
        /* ---- v5.0.0 玩家页 ---- */
        'data-sjda-psave':      () => playerSaveIdentity(),
        'data-sjda-pedit':      () => playerEditStart(),
        'data-sjda-pcancel':    () => playerEditCancel(),
        'data-sjda-playmode':   (v) => setPlayMode(v),
        'data-sjda-itemstate':  (v) => openStateSheet('role', v),
        'data-sjda-nextsave':   () => storySaveNext(),
        'data-sjda-nextclear':  () => storyClearNext(),
        'data-sjda-nextrestore':() => storyRestoreNext(),
        'data-sjda-nextsplit':  () => openNextSplitSheet(),
        'data-sjda-nextsplitok':() => nextSplitOk(),
        'data-sjda-nextprev':   () => storyNextPrevToggle(),
        'data-sjda-mgrdetail':  () => storyMgrDetailToggle(),
        /* v6.7.0 / v6.8.0 下一步剧情：有序节拍（添加 / 插入 / 删除 / 上移 / 下移） */
        'data-sjda-beatadd':    () => nextBeatAdd(),
        'data-sjda-beatinsert': (v) => nextBeatInsert(parseInt(v, 10)),
        'data-sjda-beatdel':    (v) => nextBeatDel(parseInt(v, 10)),
        'data-sjda-beatup':     (v) => nextBeatMove(parseInt(v, 10), -1),
        'data-sjda-beatdown':   (v) => nextBeatMove(parseInt(v, 10), 1),
        /* ---- v6.0.0 P4 剧情页：场景 / 事件 / 大总结 ---- */
        'data-sjda-sceneedit':  () => openSceneSheet(),
        'data-sjda-sceneok':    () => sceneSheetOk(),
        'data-sjda-evnew':      () => openEventSheet(''),
        'data-sjda-evedit':     (v) => openEventSheet(v),
        'data-sjda-evdel':      (v) => eventDel(v),
        'data-sjda-evok':       (v) => eventSheetOk(v),
        'data-sjda-sumgen':     () => storyGenSummary({}),
        'data-sjda-sumregen':   () => storyGenSummary({ regen: true }),
        'data-sjda-sumedit':    () => summaryEditSheet(),
        'data-sjda-sumeditok':  () => summaryEditOk(),
        'data-sjda-sumclear':   () => summaryClear(),
        'data-sjda-sumold':     () => { UI.sumOld = !UI.sumOld; rerender(); },
        'data-sjda-sumdone':    () => { UI.sumDone = !UI.sumDone; rerender(); },
        'data-sjda-catcfg':     () => openCatCfgSheet(),
        'data-sjda-catcfgok':   () => catCfgSave(),
        /* ---- v6.0.0 P5 整库维护 ---- */
        'data-sjda-maint':      () => openMaintSheet(),
        'data-sjda-maintprev':  () => maintPreviewRun(),
        'data-sjda-maintcancel': () => maintCancelPreview(),
        'data-sjda-maintback':  () => openMaintSheet(),
        'data-sjda-maintapply': () => maintApply(),
        'data-sjda-maintundo':  () => maintUndo(),
        'data-sjda-catreset':   (v) => {
          const sh = sheetEl(); if (!sh) return;
          const rows = Array.from(sh.querySelectorAll('[data-sjda-catcfgrow]'));
          const row = rows.find((r) => String(r.getAttribute('data-sjda-catcfgrow') || '') === String(v || ''));
          if (!row) return;
          const ta = row.querySelector('[data-sjda-catprompt]');
          if (ta) ta.value = String(CAT_DEFAULT_PROMPTS[v] || '');
          catCfgCountRow(row, v);
        },
        'data-sjda-pcutnew':    () => openPlayerCurSheet(''),
        'data-sjda-pcutedit':   (v) => openPlayerCurSheet(v),
        'data-sjda-pcutdel':    (v) => playerCurDel(v),
        'data-sjda-pcurbase':   (v) => playerCurSetBase(v),
        'data-sjda-pacctnew':   () => openPlayerAcctSheet(''),
        'data-sjda-pacctedit':  (v) => openPlayerAcctSheet(v),
        'data-sjda-pacctdel':   (v) => playerAcctDel(v),
        'data-sjda-pdbtnew':    () => openPlayerDebtSheet(''),
        'data-sjda-pdbtedit':   (v) => openPlayerDebtSheet(v),
        'data-sjda-pdbtdel':    (v) => playerDebtDel(v),
        'data-sjda-pitemnew':   () => openPlayerItemSheet(''),
        'data-sjda-pitemedit':  (v) => openPlayerItemSheet(v),
        'data-sjda-pitemdel':   (v) => playerItemDel(v),
      };
      // 命中即执行并返回 true；没命中返回 false（让后面的 if 链继续）
      const runActions = (table) => {
        for (const attr of Object.keys(table)) {
          if (!hitBtn(attr)) continue;
          table[attr](val(attr));
          return true;
        }
        return false;
      };

      // 浮层优先：点浮层背景 = 只关浮层（不能落到下面的「关整个面板」分支）
      if (t.classList && t.classList.contains('sjda-sheet')) { closeSheet(); return; }
      if (runActions(SHEET_ACTIONS)) return;
      if (hitBtn('data-sjda-sheetcopy')) {
        const ta = sheetEl() ? sheetEl().querySelector('[data-sjda-exporttext]') : null;
        const ok = copyText(ta ? ta.value : '');
        if (ta) { try { ta.select(); } catch (e) {} }
        toast(ok ? 'success' : 'warning', ok ? '已复制到剪贴板。' : '复制失败，请手动全选文本框内容。');
        return;
      }
      if (hitBtn('data-sjda-sheetsave')) {
        const ta = sheetEl() ? sheetEl().querySelector('[data-sjda-exporttext]') : null;
        const fname = sheetSaveName || ('世界基底-自动-' + stamp() + '.json');
        const ok = saveTextFile(fname, ta ? ta.value : exportText());
        toast(ok ? 'success' : 'warning', ok
          ? ('已触发下载：' + fname + '（若没出现保存提示，说明当前环境拦截了下载 —— 请改用「复制」）')
          : '当前环境不支持下载文件，请改用「复制」再粘贴到别处保存。');
        return;
      }

      if (hitMask() || hitBtn('data-sjda-close')) { closePanel(); return; }

      if (runActions(PANEL_ACTIONS)) return;

      if (hitBtn('data-sjda-edititem')) {
        const id = val('data-sjda-edititem');
        UI.catId = catOfEl(id) || UI.catId;   // 条目卡带着所属分类
        UI.itemId = id; rerender({ top: true });
        return;
      }
      if (hitBtn('data-sjda-delitem')) {
        const id = val('data-sjda-delitem');
        const ok = !hostWin().confirm || hostWin().confirm('删除该条目？');
        if (ok) delItem(catOfEl(id) || UI.catId, id);
        return;
      }
      /* 「最近删除」的两条动作（v1.6.0）：恢复 / 清空记录。
       * 恢复成功/失败用不同 toast 级别 —— 失败（记录损坏、条目已存在）必须让人看见，
       * 不能和"已恢复"混在一起。 */
      if (hitBtn('data-sjda-cleartrash')) {
        const ok = !hostWin().confirm || hostWin().confirm('清空「最近删除」的全部记录？（只丢掉恢复的机会，现有设定不受影响）');
        if (ok) { clearTrash(); paintTrashSheet(); rerender(); toast('info', '已清空删除记录。'); }
        return;
      }
      /* 点搜索结果 → 进入该分类详情 + 直接进编辑态（v1.6.3）。
       * 用 `catId|itemId` 两个 id 一起带（id 是 base36，不含 `|`），避免"先找分类再找条目"的歧义。 */
      if (hitBtn('data-sjda-sopen')) {
        const v = String(val('data-sjda-sopen') || '');
        const k = v.indexOf('|');
        if (k <= 0) return;
        searchQuery = '';
        UI.catId = v.slice(0, k);
        UI.itemId = v.slice(k + 1) || null;   // 有 item 部 → 直接打开编辑页
        rerender({ top: true });
        /* v6.5.0：不再强制 autofocus（移动端会立刻弹键盘把面板压成半屏） */
        return;
      }
      if (hitBtn('data-sjda-saveitem')) {
        saveItemV2();
        return;
      }
      /* 副 API（v1.8.0）已于 2026-12-02 整体下线：主 API 直接在 <world_edit> 里改设定，
       * 不再有"另一个模型跑评价/改写"这条通道。相关选择器一并删除。 */
    });

    /* v6.5.0 无障碍：非 <button> 的 role="button" tabindex="0"（分类头等）支持 Enter / Space 触发点击 */
    root.addEventListener('keydown', (e) => {
      const key = String((e && e.key) || '');
      const rawT = e.target;
      const t = (rawT && rawT.nodeType === 3) ? rawT.parentElement : rawT;
      if (t && t.getAttribute && t.getAttribute('data-sjda-assistin') != null && key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        const txt = String(t.value || '');
        if (txt.trim()) assistSend(txt);
        return;
      }
      if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return;
      if (!t || !t.closest) return;
      const el = t.closest('[role="button"][tabindex="0"]');
      if (!el) return;
      if (typeof e.preventDefault === 'function') e.preventDefault();
      try { if (typeof el.click === 'function') el.click(); } catch (e2) {}
    });
  }

  /* ============================================================
   * 9. 主 API 写入：<world_edit>（2026-12-02）
   * ------------------------------------------------------------
   * 授权变更：从「AI 绝不改设定」改为「AI 只能在 <world_edit> 里改」。
   * 边界由世界书写，代码只做机械校验：
   *   · 每轮最多 WE_MAX_OPS 行、最多 WE_MAX_NEW（有方向）/ WE_BASE_NEW（无方向）条新增；
   *   · 带 lock 的条目不可改 / 不可删；
   *   · 删除一律进回收站，可原位恢复；
   *   · 分类必须已存在（否则跳过并说明）—— 自动建分类迟早造出一堆同义分类。
   *
   * 为什么用行协议而不是 JSON：
   *   正文里必然出现引号、括号、换行；JSON 转义错一处整块报废。
   *   行协议坏一行只丢一条，其余照常落盘，而且正则好锚定。
   *
   * 为什么快照只留**最后一条**：
   *   回滚的唯一真实场景是「重新生成 / 编辑上一条」——再往前的消息已经定型，
   *   把历史快照都塞进 chatMetadata 只会让聊天文件无限膨胀。
   * ============================================================ */
  const WE_MAX_OPS = 12;              // 每块最多行数（v4.0.1：8 → 12，配 5 条新增 + 若干修改）
  const MGR_MAX_OPS = 30;             // v5.2.0 副 API 管理员单批上限（12 → 30：专职维护设定，同时完成记录 + 整理）
  const WE_MAX_NEW = 5;               // 有「设定方向」跟踪时的每轮新增额度（v4.0.1：3 → 5）
  const WE_BASE_NEW = 3;              // 无方向时的每轮新增额度（v4.0.1：1 → 3；1 条太少）
  const OPS_KEY = 'sjda_ops';

  /* v1.9.0：从「只留最后一条快照」改成「基线 + 每层补丁」。
   *
   * 旧设计（v1.8.0）只有 o.last 一个槽：回滚的前提是"被重写的就是最后一条"。
   * 实测两个场景直接失守：
   *   ① 重新生成后 AI 没写 <world_edit> → consumeWorldEdit 在读区块那步就 return，
   *      回滚分支根本走不到，上一轮的改动留在设定里；
   *   ② 删除楼层（甚至删掉几轮）没有任何事件监听 → 设定停在删除前的状态。
   *
   * 新设计把状态拆成两半：
   *   basis   —— 一份**全量**状态（用户手动编辑 / 套模板 / 导入这类"事实性"写入时登记）；
   *   patches —— 每层 AI 消息一份**成功行原文**（几行文本，不是全量快照）。
   * 当前状态 = basis 按序重放现存楼层的 patches。删楼 / 滑动 / 编辑都不需要"撤销"，
   * 因为重放只看得见还活着的楼层 —— 这正是记忆增强表格插件在用的模型。
   *
   * patch 的键是**内容指纹**而不是楼层下标：删掉中间一层会让后面每个下标前移，
   * 用下标作键会在删除后全部错位，重放出一份错的设定。
   */
  const opsSlot = kvSlot(OPS_KEY,
    () => ({ v: 2, last: null, basis: null, patches: {}, dirPatches: {} }),
    (o) => (o && typeof o === 'object') ? o : null,
    (v) => !v || (!v.last && !v.basis && !Object.keys(v.patches || {}).length && !Object.keys(v.dirPatches || {}).length
      && !v.mgrLast && !(Array.isArray(v.org) && v.org.length) && !v.orgState && !v.dirLast && !v.maint));
  WE_BASIS_READY = true;
  function readOps() {
    const o = opsSlot.read();
    const patches = (o && o.patches && typeof o.patches === 'object' && !Array.isArray(o.patches))
      ? o.patches : {};
    /* v5.2.0 优化 4：「设定方向 · 立即执行」结果 —— 按锚点 AI 楼层 key 存的批次数组，
     * 重放时紧跟该楼层补丁之后应用；推进基线 / 清 patches 时必须一起清空（否则会重放二次套用）。 */
    const dirPatches = (o && o.dirPatches && typeof o.dirPatches === 'object' && !Array.isArray(o.dirPatches))
      ? o.dirPatches : {};
    return {
      v: 2,
      last: (o && o.last && typeof o.last === 'object') ? o.last : null,
      basis: (o && o.basis && typeof o.basis === 'object' && o.basis.base) ? o.basis : null,
      patches: patches,
      /* v5.1.0 自动整理：org = 还在生效的批次（重放时追加应用、可撤销）；orgLog = 已封存只读记录
       * （手动改设定/导入等推进基线时移入，不再参与重放）；orgState = 轮数计数与上次错误 */
      org: (o && Array.isArray(o.org)) ? o.org : [],
      orgLog: (o && Array.isArray(o.orgLog)) ? o.orgLog : [],
      orgState: (o && o.orgState && typeof o.orgState === 'object') ? o.orgState : null,
      /* v5.2.0：副 API 管理员最近一次状态（配置页显示；readOps 必须带出来，否则 writeOps 时会被丢） */
      mgrLast: (o && o.mgrLast && typeof o.mgrLast === 'object') ? o.mgrLast : null,
      /* v6.9.0：第 0 楼开场白已完成标记（避免首轮正式回复重复并入） */
      openingDoneKey: (o && typeof o.openingDoneKey === 'string') ? o.openingDoneKey : '',
      dirPatches: dirPatches,
      dirLast: (o && o.dirLast && typeof o.dirLast === 'object') ? o.dirLast : null,
      /* v6.0.0 P5：最近一次整库维护记录（必须带出，否则 writeOps 时会被丢） */
      maint: (o && o.maint && typeof o.maint === 'object') ? o.maint : null,
    };
  }
  function writeOps(o) { opsSlot.write(o); }

  /* 隐藏正则的运行时状态（2026-12-02）。
   *
   * 为什么要在启动时查一次：这条正则配错**不会有任何报错**，只会表现为
   *   · 两个 only 都没勾 → ST 在「生成后写入」那步就把区块从 mes 里删了（script.js 6478），
   *     脚本从此读不到 —— 症状是"AI 明明说了要记，设定就是不变"；
   *   · 只勾一个 → 要么聊天里露出整块，要么历史里残留（模型会照着模仿）。
   * 两者都极难从现象反推，所以把状态摆进启动日志。 */
  const HIDE_RX_LIST = [
    { id: 'sjda-world-edit-hide',  name: '【世界基底（自动）】隐藏 <world_edit>',  label: '设定' },
  ];
  function hideRegexState() {
    try {
      if (globalThis.__sjdaExtBuiltinHide) return 'OK（插件内置隐藏，无需全局正则）';
      const es = ctx().extensionSettings;
      const arr = es && Array.isArray(es.regex) ? es.regex : null;
      if (!arr) return '查不到（当前 ST 没暴露 extensionSettings.regex）';
      const one = (it) => {
        const r = arr.find((x) => x && (x.id === it.id || String(x.scriptName || '') === it.name));
        if (!r) return '未导入';
        if (r.disabled) return '已停用';
        if (!r.markdownOnly || !r.promptOnly) return '未勾全';
        if (!r.runOnEdit) return 'runOnEdit 未开';
        return 'OK';
      };
      const rows = HIDE_RX_LIST.map((it) => ({ it: it, st: one(it) }));
      if (rows.every((x) => x.st === 'OK')) return 'OK';
      return rows.map((x) => x.it.label + ' ' + x.st).join(' ｜ ');
    } catch (e) { return '查不到（' + ((e && e.message) || e) + '）'; }
  }

  /* 提取区块。别名兜底：模型会把语义化标签**翻译**成中文（这个坑踩过多次），
   * 只认字面 <world_edit> 的话会整轮读不到 —— 而"读不到"和"没写"长得一样。 */
  function weExtract(text) {
    let s = String(text == null ? '' : text);
    if (!s) return null;
    /* v6.5.0：忽略行内反引号片段（正文里写 `<world_edit>` 不该被当成区块） */
    s = s.replace(/`[^`\n]*`/g, ' ');
    const OPEN = '[<＜]\\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\\s*[>＞]';
    const CLOSE = '[<＜]\\s*[\\/／]\\s*(?:world_edit|world-edit|世界编辑|世界基底编辑|设定编辑|基底编辑)\\s*[>＞]';
    const re = new RegExp(OPEN + '([\\s\\S]*?)' + CLOSE, 'gi');
    const blocks = [];
    let m;
    while ((m = re.exec(s))) blocks.push(String(m[1] || ''));
    if (blocks.length) return blocks.join('\n');     // v6.5.0：多块合并
    /* v6.5.0：无闭合块时的未闭合尾兜底（只有开标签没有闭标签 → 取开标签之后到文末） */
    const om = new RegExp(OPEN, 'i').exec(s);
    if (om) return s.slice(om.index + om[0].length);
    return null;
  }

  /* 一行拆成 { sym, parts }。全角符号一起收 —— 手机上中文输入法打出来就是全角。 */
  /* 首字段归一（2026-12-04）。
   * 真机上模型会写 `+ [人物] 林知夏｜17 岁…` —— 分类用方括号包着、标题紧跟其后。
   * 处理三种写法：
   *   `[人物] 林知夏｜正文`   → ['人物', '林知夏', '正文']
   *   `[人物]｜林知夏｜正文`  → ['人物', '林知夏', '正文']
   *   `【人物】林知夏｜正文`  → ['人物', '林知夏', '正文']
   */
  function weNormCatField(parts) {
    const arr = parts.slice();
    if (!arr.length) return arr;
    const head = String(arr[0] || '').trim();
    if (!head) return arr;
    const m = head.match(/^[\[【（(]\s*([^\]】）)]+?)\s*[\]】）)]\s*([\s\S]*)$/);
    if (!m) return arr;
    const cat = String(m[1] || '').trim();
    const rest = String(m[2] || '').trim();
    if (!cat) return arr;
    const out = [cat];
    if (rest) out.push(rest);
    for (let i = 1; i < arr.length; i++) out.push(arr[i]);
    return out;
  }

  /* 没有竖线时的回退切分：从「标题 + 描述」里切出标题（2026-12-04）。
   * 判据：标题短、不含句读。按「第一个冒号」→「第一个空格或句读」切；切不出来就原样返回。 */
  function weSplitTitleBody(s) {
    const t = String(s == null ? '' : s).trim();
    if (!t) return ['', ''];
    /* v6.5.0：先处理「标题 字段:值」—— 空格后紧跟 字段: 时按空格切（避免把「林知夏 性别:女」切成标题「林知夏 性别」） */
    const km = t.match(/^(.{1,20}?)\s+([\u4e00-\u9fa5A-Za-z0-9_]{1,12}\s*[:：][\s\S]*)$/);
    if (km) {
      const a = String(km[1] || '').trim();
      const b = String(km[2] || '').trim();
      if (a && b) return [a, b];
    }
    const i = t.search(/[：:]/);
    if (i > 0 && i <= 12 && !/[，。；、\s]/.test(t.slice(0, i))) {
      const a = t.slice(0, i).trim();
      const b = t.slice(i + 1).trim();
      if (a && b) return [a, b];
    }
    const m = t.match(/^(.{1,12}?)(?:\s+|[，。；、])([\s\S]+)$/);
    if (m) {
      const a = String(m[1] || '').trim();
      const b = String(m[2] || '').trim();
      if (a && b) return [a, b];
    }
    return [t, ''];
  }

  /* 解析一行操作（v2）。
   * 新增：`- = 甲｜乙｜…` 识别为关系删除（sym 仍为 '='，带 del:true）。 */
  function weParseLine(raw) {
    const line = String(raw == null ? '' : raw).trim();
    if (!line) return null;
    const m = line.match(/^([+\-~＝=＃#？?！!＋－～$＄])\s*(.*)$/);
    if (!m) return null;
    const sym = m[1].replace(/[＋]/g, '+').replace(/[－]/g, '-').replace(/[～]/g, '~')
      .replace(/[＝]/g, '=').replace(/[＃]/g, '#').replace(/[？]/g, '?').replace(/[！]/g, '!').replace(/[＄]/g, '$');
    /* 竖线家族全认：`｜`(全角) `|` `丨`(竖笔画) `∣` `¦` `│` `‖`。空格分隔不认。 */
    let parts = String(m[2] || '').split(/\s*[｜|丨∣¦│‖]\s*/).map((x) => String(x || '').trim());
    parts = parts.filter((x) => x !== '');       // v6.5.0：空段全部过滤（含尾随分隔符）
    /* 关系删除：`- = 甲｜乙｜类型` → 归成 `= 甲｜乙｜类型` + del:true */
    if (sym === '-' && parts.length && /^[=＝]\s*/.test(parts[0])) {
      parts[0] = parts[0].replace(/^[=＝]\s*/, '').trim();
      if (!parts[0]) parts.shift();
      return { sym: '=', del: true, parts: parts, raw: line };
    }
    /* 只有"首字段是分类"的三种符号需要归一；# 的首字段是子符号，动它会拆坏。 */
    if (sym === '+' || sym === '~' || sym === '-') parts = weNormCatField(parts);

    /* 回退：模型省掉分隔符时，整块会挤在第二个字段里。只在两段时动手。 */
    if (sym === '+' && parts.length === 2) {
      const sp = weSplitTitleBody(parts[1]);
      if (sp[0] && sp[1]) parts = [parts[0], sp[0], sp[1]];
    }
    /* 修改行同理：`~ 人物｜林知夏 性别:女` 要在字段名之前断开（v6.5.0：正则由字段表动态生成）。 */
    if (sym === '~' && parts.length === 2) {
      const k = parts[1].search(WE_KV_SPLIT_RE);
      if (k > 0) {
        const a = parts[1].slice(0, k).trim();
        const b = parts[1].slice(k).trim();
        if (a && b) parts = [parts[0], a, b];
      }
    }
    return { sym: sym, parts: parts, raw: line };
  }

  /* `字段:xxx` —— 中英文冒号都收。没有冒号/冒号在开头 → null。 */
  function weKV(s) {
    const t = String(s == null ? '' : s).trim();
    const i = t.search(/[:：]/);
    if (i <= 0) return null;
    return { k: t.slice(0, i).trim(), v: t.slice(i + 1).trim() };
  }

  /* 控制键（不是模板字段）：触发/粘性/跟随/锁定/停用/二级/上级/标题/关系/正文 */
  const WE_CTRL_KEYS = /^(触发|触发词|粘性|跟随|跟随关系|锁定|停用|类型|类别|二级|上级|标题|名称|关系|正文)$/;
  /* 全部模板字段键 + 别名（用于字段扫描器判定"这一段是不是新字段"） */
  const WE_ALL_FIELD_KEYS = (() => {
    const s = new Set(['关系', '正文']);
    for (const d of CAT_DEFS) {
      for (const f of (d.fields || [])) s.add(f.k);
      for (const sub of Object.keys(d.subFields || {})) for (const f of d.subFields[sub]) s.add(f.k);
    }
    for (const k of Object.keys(FIELD_ALIAS)) s.add(k);
    for (const k of Object.values(FIELD_ALIAS)) s.add(k);
    for (const f of PLAYER_FIELDS) s.add(f.k);     // v5.0.0：玩家独有字段（衣装）也要能被字段扫描器认成新段
    return s;
  })();
  /* v6.5.0：`~ 标题 字段:值` 兜底切分用 —— 由字段表 + 控制键动态生成（长键优先，避免前缀误切） */
  const WE_KV_SPLIT_RE = (() => {
    const keys = new Set(WE_ALL_FIELD_KEYS);
    for (const k of ['触发', '触发词', '粘性', '跟随', '跟随关系', '锁定', '停用', '类型', '类别', '二级', '上级', '标题', '名称']) keys.add(k);
    const alt = Array.from(keys).filter(Boolean).sort((a, b) => b.length - a.length)
      .map((x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    return new RegExp('(?:' + alt + ')\\s*[:：]');
  })();

  /* 字段扫描器（v2）：先按 `｜` 切成段，从第 3 段起只认「已知字段键 / 控制键 + 冒号」为新段；
   * 其它段一律用 `｜` 拼回上一字段的值（字段值里带 `｜` 不会被切坏）。不按 `；` 拆字段。
   * v6.5.0：未知的中文「键:值」段也切成独立段（交给调用方报「字段不在模板里」，不再静默拼进上一字段值）。 */
  function weScanKV(parts, startIdx) {
    const segs = [];
    for (let i = startIdx; i < parts.length; i++) {
      const raw = String(parts[i] == null ? '' : parts[i]).trim();
      const kv = weKV(raw);
      let isNew = false;
      if (kv) {
        const k0 = kv.k.replace(/\s+/g, '');
        if (WE_CTRL_KEYS.test(k0) || WE_ALL_FIELD_KEYS.has(k0)) isNew = true;
        else if (/^[\u4e00-\u9fa5][\u4e00-\u9fa5A-Za-z0-9_]{0,11}$/.test(k0)) isNew = true;
      }
      if (isNew) segs.push({ k: kv.k.replace(/\s+/g, ''), v: kv.v });
      else if (segs.length) segs[segs.length - 1].v = segs[segs.length - 1].v + '｜' + raw;
      else segs.push({ k: '', v: raw });
    }
    return segs;
  }

  /* 分类归一：`[分类]` 括号、`分类/二级`、`分类·二级`、同义词表；对不上 → null。 */
  function weResolveCat(raw) {
    let s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    s = s.replace(/^[\[【（(]+/g, '').replace(/[\]】）)]+$/g, '').trim();
    let catTok = s, subTok = '';
    const m = s.match(/^(.+?)\s*[\/／·•]\s*(.+)$/);
    if (m) { catTok = m[1].trim(); subTok = m[2].trim(); }
    let cat = '';
    if (catDef(catTok)) cat = catTok;
    else if (CAT_ALIAS[catTok]) { cat = CAT_ALIAS[catTok][0]; if (!subTok) subTok = CAT_ALIAS[catTok][1] || ''; }
    if (!cat) return null;
    const def = catDef(cat);
    if (def.subs) {
      if (subTok) {
        const cand = SUB_ALIAS[subTok] || subTok;
        if (def.subs.indexOf(cand) < 0) return { cat, sub: def.defaultSub || def.subs[0], badSub: subTok };
        return { cat, sub: cand };
      }
      return { cat, sub: def.defaultSub || def.subs[0] };
    }
    return { cat, sub: '' };
  }

  function weFieldListHint(cat, sub, opts) {
    const fs = fieldsOf(cat, sub);
    const includeAuthorOnly = !!(opts && opts.includeAuthorOnly);
    const plain = fs.filter((f) => f.t !== 'rel' && (includeAuthorOnly || f.k !== '长期规划'));
    const req = plain.filter((f) => f.req).map((f) => f.k);
    const opt = plain.filter((f) => !f.req).map((f) => f.k);
    const rels = fs.filter((f) => f.t === 'rel').map((f) => f.k);
    let s = '';
    if (req.length) s += '必填：' + req.join('、');
    if (opt.length) s += (s ? '；' : '') + '可选：' + opt.join('、');
    if (rels.length) s += (s ? '；' : '') + '关系型（走 = 行）：' + rels.join('、');
    return s || '无字段';
  }
  function weRelSampleHint(cat, sub, fd) {
    if (!fd) return '请改用 = 行：= 甲｜乙｜关系类型';
    switch (fd.rel) {
      case 'affil': return '请用 = 行：= 角色名｜势力名｜甲称:学生';
      case 'own': case 'owner': return '请用 = 行：= 器物名｜角色名｜归属';
      case 'pet': case 'master': return '请用 = 行：= 动物名｜角色名｜主人';
      case 'member': return '请用 = 行：= 角色名｜势力名｜甲称:学生';
      case 'place': return '请用 = 行：= 势力名｜地名｜位置（可加 甲称:主校区）';
      case 'aboutRole': case 'aboutOrg': case 'aboutGeo': return '请用 = 行：= 历史名｜目标名｜关联';
      default: return '请改用 = 行：= 甲｜乙｜关系类型';
    }
  }
  function weCheckRequired(cat, sub, fields) {
    const miss = [];
    for (const k of requiredOf(cat, sub)) {
      const v = fields && fields[k];
      if (v == null || String(v).trim() === '') miss.push(k);
    }
    return miss;
  }
  /* v5.0.0 修：占位值（不详 / 未知 / 不明 / 未知晓）—— 只能填进空字段或原本就是占位的字段。
   * AI 写入时若用占位值覆盖已有的明确值（如把「年龄:34」写成「年龄:不详」）一律挡下，
   * 防模型在 + 合并 / ~ 更新时把正文已写明或以前记下的值洗掉。 */
  function weIsPlaceholderVal(v) {
    const t = String(v == null ? '' : v).trim().replace(/[。.！!？?\s]+$/g, '');
    return t === '不详' || t === '未知' || t === '不明' || t === '未知晓';
  }
  function wePlaceholderOverwriteWhy(k, oldV, newV) {
    return '「' + k + '」已有明确值「' + String(oldV).trim() + '」，不能用「' + String(newV).trim() + '」覆盖（正文没写就保留原值，不要改）';
  }

  /* 地理路径切段（`/ ／ > ＞ ›`）；单段返回 [title]。 */
  function weGeoPathSegs(s) {
    const raw = String(s == null ? '' : s).trim();
    if (!raw) return [];
    return raw.split(/\s*[\/／>＞›]\s*/).map((x) => String(x || '').trim());
  }
  /* 按路径从根往下找地理条目（精确匹配、每层唯一）。 */
  function weFindGeoByPath(base, segs) {
    const c = (base.cats || []).find((x) => x.name === '地理环境');
    const items = (c && c.items) || [];
    let cur = null;
    for (let i = 0; i < segs.length; i++) {
      if (!segs[i]) return { ok: false, at: i };
      const cand = items.filter((x) => x && !x.rel && String(x.title || '').trim() === segs[i]
        && (i === 0 ? !x.parent : (cur && x.parent === cur.id)));
      if (!cand.length) return { ok: false, at: i };
      if (cand.length > 1) return { ok: false, at: i, dup: true };
      cur = cand[0];
    }
    return { ok: true, item: cur };
  }
  /* 按名字 / 路径找地理条目（`上级:` 的值）：唯一命中才返回。 */
  function weFindGeoRef(base, token) {
    const segs = weGeoPathSegs(token);
    if (!segs.length || segs.some((x) => !x)) return { ok: false };
    if (segs.length > 1) return weFindGeoByPath(base, segs);
    const c = (base.cats || []).find((x) => x.name === '地理环境');
    const cand = ((c && c.items) || []).filter((x) => x && !x.rel && String(x.title || '').trim() === segs[0]);
    if (cand.length === 1) return { ok: true, item: cand[0] };
    return { ok: false, dup: cand.length > 1 };
  }

  /* 分类 token 是否显式写了二级（`角色·动物` / `角色/动物` / 别名 `动物` / `宠物`）；只写 `角色` 不算 ——
   * 新建时仍用默认子，但 `~` / `-` 定位不按默认子过滤（否则不写类别就改不到动物等非默认子条目）。 */
  function weCatExplicitSub(raw) {
    const s0 = String(raw == null ? '' : raw).trim().replace(/^[\[【（(]+/g, '').replace(/[\]】）)]+$/g, '').trim();
    if (/[\/／·•]/.test(s0)) return true;
    return !!(CAT_ALIAS[s0] && CAT_ALIAS[s0][1]);
  }
  /* 条目定位（v2）：地理按路径 / 唯一标题；其余按标题（`二级:标题` / `分类:标题` 消歧）。 */
  function weLocateItem(base, cat, token, subHint) {
    const c = (base.cats || []).find((x) => x.name === cat);
    if (!c) return { ok: false, why: '分类「' + cat + '」不存在' };
    const raw = String(token == null ? '' : token).trim();
    if (!raw) return { ok: false, why: '要写条目名' };
    const items = (c.items || []).filter((x) => x && !x.rel);
    const def = catDef(cat);
    if (def && def.tree) {
      const segs = weGeoPathSegs(raw);
      if (segs.some((x) => !x)) return { ok: false, why: '地理路径有空段：' + raw };
      if (segs.length > 1) {
        const h = weFindGeoByPath(base, segs);
        if (!h.ok) return { ok: false, why: '找不到地理路径「' + segs.join('/') + '」（第 ' + ((h.at || 0) + 1) + ' 段「' + String(segs[h.at || 0] || '') + '」对不上' + (h.dup ? '：仍有多条同名，请写全路径' : '') + '）' };
        return { ok: true, item: h.item };
      }
      const hit = items.filter((x) => String(x.title || '').trim() === raw);
      if (!hit.length) return { ok: false, why: '「地理环境」里找不到「' + raw + '」' };
      if (hit.length > 1) return { ok: false, why: '有多个同名地理条目「' + raw + '」，请写路径（如 中国/' + raw + '）' };
      return { ok: true, item: hit[0] };
    }
    let subFilter = subHint || '';
    let title = raw;
    const mm = raw.match(/^([^:：]{1,10})[:：]\s*(.+)$/);
    if (mm) {
      const p1 = mm[1].trim();
      let cand = '';
      if (def && def.subs && def.subs.indexOf(p1) >= 0) cand = p1;
      else if (def && def.subs && SUB_ALIAS[p1] && def.subs.indexOf(SUB_ALIAS[p1]) >= 0) cand = SUB_ALIAS[p1];
      if (cand) { subFilter = cand; title = mm[2].trim(); }
    }
    const hit = items.filter((x) => titleHitsItem(x, title)
      && (!subFilter || !def || !def.subs || String(x.sub || def.defaultSub || '') === subFilter));
    if (!hit.length) return { ok: false, why: '「' + cat + (subFilter ? '·' + subFilter : '') + '」里找不到「' + title + '」' };
    if (hit.length > 1) {
      const desc = hit.map((x) => (x.sub || '') || '?').join('、');
      return { ok: false, why: '「' + cat + '」里有多个同名「' + title + '」（' + desc + '），请写 二级:标题（如 人物:' + title + '）' };
    }
    return { ok: true, item: hit[0] };
  }

  /* 关系端点解析（`=` 行）：全分类按标题找；支持 `二级:标题` / `分类:标题` / 地理路径；不唯一 → 报歧义。 */
  function weRelResolve(base, token) {
    const raw = String(token == null ? '' : token).trim();
    if (!raw) return { ok: false, why: '缺条目名' };
    /* v5.0.0 修：`<user>` 含 `>`，不能当地理路径（宏名 / 「玩家」别名走标题 / 玩家别名解析） */
    if (/[\/／>＞›]/.test(raw) && !isUserMacroName(raw)) {
      const h = weFindGeoByPath(base, weGeoPathSegs(raw));
      if (h.ok) return { ok: true, item: h.item, cat: '地理环境' };
      return { ok: false, why: '找不到地理路径「' + raw + '」' };
    }
    let catFilter = '', subFilter = '', title = raw;
    const mm = raw.match(/^([^:：]{1,10})[:：]\s*(.+)$/);
    if (mm) {
      const p1 = mm[1].trim();
      if (catDef(p1)) catFilter = p1;
      else if (CAT_ALIAS[p1]) { catFilter = CAT_ALIAS[p1][0]; subFilter = CAT_ALIAS[p1][1] || ''; }
      else {
        const ss = SUB_ALIAS[p1] || p1;
        if (CAT_DEFS.some((d) => (d.subs || []).indexOf(ss) >= 0)) subFilter = ss;
      }
      if (catFilter || subFilter) title = mm[2].trim();
    }
    const hits = [];
    for (const c of (base.cats || [])) {
      if (c.name === REL_CAT_NAME) continue;
      if (catFilter && c.name !== catFilter) continue;
      for (const it of (c.items || [])) {
        if (!it || it.rel) continue;
        if (!titleHitsItem(it, title)) continue;
        if (subFilter && String(it.sub || '') !== subFilter) continue;
        hits.push({ cat: c.name, item: it });
      }
    }
    if (!hits.length) return { ok: false, why: '找不到「' + raw + '」这条设定（关系两端必须是已有条目）' };
    if (hits.length > 1) {
      const desc = hits.slice(0, 4).map((x) => (x.cat + (x.item.sub ? '·' + x.item.sub : ''))).join('、');
      return { ok: false, why: '「' + raw + '」有多条同名（' + desc + '），请写 二级:标题 或 地理路径' };
    }
    return { ok: true, item: hits[0].item, cat: hits[0].cat };
  }

  /* 新增（v2）：`+ 分类｜标题｜字段:值…｜控制键:值…`
   * 先合并同名（写出的字段覆盖、其余保留）→ 合并后整条校验必填；新条目直接校验必填。 */
  /* v5.2.0：触发词只留彼此不重叠的最短叫法（与旧整理引擎同一口径，覆盖所有行协议写入）。
   * 正文按 indexOf 子串匹配：包含短词的长词永远轮不到它触发（「麦格教授」⊃「麦格」）。
   * 保留原顺序里存活的词；同批短长并存只留短词。 */
  function weNormTriggers(arr) {
    const raw = [];
    for (const x of (Array.isArray(arr) ? arr : [])) {
      const w = String(x == null ? '' : x).trim();
      if (w && raw.indexOf(w) < 0) raw.push(w);
    }
    return raw.filter((w) => !raw.some((k) => k.length < w.length && w.indexOf(k) >= 0));
  }

  function weAddV2(base, parts, ctx) {
    ctx = ctx || {};
    const rc = weResolveCat(parts[0]);
    if (!rc) return { ok: false, why: '分类固定为 8 类（' + CAT_NAMES.join(' / ') + '），不认「' + String(parts[0] || '') + '」' };
    if (rc.badSub) return { ok: false, why: '「' + rc.cat + '」的二级只能是：' + subsOf(rc.cat).join(' / ') + '（你写的是「' + rc.badSub + '」）' };
    const cat = rc.cat;
    const def = catDef(cat);
    const rawTitle = String(parts[1] == null ? '' : parts[1]).trim();
    if (!rawTitle) return { ok: false, why: '新增必须带标题：+ 分类｜标题｜字段:值…' };
    let title = rawTitle, parentPath = null;
    if (def.tree) {
      const ps = weGeoPathSegs(rawTitle);
      if (ps.some((x) => !x)) return { ok: false, why: '地理路径有空段：' + rawTitle };
      if (ps.length > 1) { title = ps[ps.length - 1]; parentPath = ps.slice(0, -1); }
    }
    const segs = weScanKV(parts, 2);
    let sub = rc.sub || (def.subs ? (def.defaultSub || def.subs[0]) : '');
    for (const s of segs) {
      if (!s.k || !/^(类型|类别|二级)$/.test(s.k)) continue;
      if (!def.subs) return { ok: false, why: '「' + cat + '」没有二级（不能写「' + s.k + '」）' };
      const cand = SUB_ALIAS[s.v.trim()] || s.v.trim();
      if (def.subs.indexOf(cand) < 0) return { ok: false, why: '「' + cat + '」的二级只能是：' + def.subs.join(' / ') + '（你写的是「' + s.v + '」）' };
      sub = cand;
    }
    const fields = {};
    let trigger = null, sticky = null, follow = null, lock = null, off = null, parentTok = null, hasTriggerCtrl = false;
    for (const s of segs) {
      if (!s.k) {
        if (s.v) {
          const kv0 = weKV(s.v);
          if (kv0 && /^[\u4e00-\u9fa5A-Za-z0-9_]{1,12}$/.test(kv0.k)) {
            return { ok: false, why: '字段「' + kv0.k + '」不在「' + cat + (def.subs ? '·' + sub : '') + '」的模板里；可用字段：' + weFieldListHint(cat, sub) };
          }
          return { ok: false, why: '字段要写成「字段名:值」（如 介绍:…）。本类可用字段：' + weFieldListHint(cat, sub) };
        }
        continue;
      }
      const k = s.k, v = s.v;
      if (k === '触发' || k === '触发词') { hasTriggerCtrl = true; trigger = weNormTriggers(v.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean)); continue; }
      if (k === '粘性') { const n = parseInt(v, 10); if (Number.isFinite(n) && n >= 0) sticky = Math.min(n, 9); continue; }
      if (k === '跟随' || k === '跟随关系') { follow = /^(是|true|1|y|yes)$/i.test(v); continue; }
      if (k === '锁定') { lock = /^(是|true|1|y|yes)$/i.test(v); continue; }
      if (k === '停用') { off = /^(是|true|1|y|yes)$/i.test(v); continue; }
      if (k === '类型' || k === '类别' || k === '二级') continue;
      if (k === '上级') { if (!def.tree) return { ok: false, why: '只有地理环境能写「上级」' }; parentTok = v.trim(); continue; }
      if (k === '标题' || k === '名称') continue;
      if (k === '关系') return { ok: false, why: '关系不写在 + 行：请改用 = 行，例如 = 林知夏｜青龙会｜甲称:学生' };
      if (k === '正文') return { ok: false, why: '此分类没有自由正文；可用字段：' + weFieldListHint(cat, sub) };
      const fk = normFieldKey(cat, sub, k);
      if (!fk) return { ok: false, why: '字段「' + k + '」不在「' + cat + (def.subs ? '·' + sub : '') + '」的模板里；可用字段：' + weFieldListHint(cat, sub) };
      if (fk === '长期规划' && !(ctx && ctx.allowAuthorPlan)) return { ok: false, why: '「长期规划」由作者填写，AI 不能改或在新建时写入' };
      const fd = fieldsOf(cat, sub).find((f) => f.k === fk);
      if (fd && fd.t === 'rel') return { ok: false, why: '「' + fk + '」是关系型字段，不写在 + 行：' + weRelSampleHint(cat, sub, fd) };
      fields[fk] = String(v == null ? '' : v);
    }
    /* 地理上级：`上级:` 优先；否则路径里找最深的已存在前缀；缺层不进反馈、不挡。 */
    let parentId = '';
    let wantParent = '';
    if (def.tree) {
      if (parentTok) {
        const h = weFindGeoRef(base, parentTok);
        if (h.ok) parentId = h.item.id; else wantParent = parentTok;
      } else if (parentPath && parentPath.length) {
        /* 缺层容错：从最靠近标题的祖先往前找（江苏/南京/鼓楼区 而 江苏 还没建 → 挂到 南京）。 */
        for (let i = 0; i < parentPath.length; i++) {
          const h = weFindGeoByPath(base, parentPath.slice(i));
          if (h.ok) { parentId = h.item.id; break; }
        }
      }
    }
    const c = (base.cats || []).find((x) => x.name === cat);
    if (!c) return { ok: false, why: '分类「' + cat + '」不存在' };
    const items = c.items || (c.items = []);
    let hit = null;
    if (def.tree) {
      hit = items.find((x) => x && !x.rel && String(x.title || '').trim() === title && String(x.parent || '') === String(parentId || '')) || null;
    } else {
      hit = items.find((x) => x && !x.rel && titleHitsItem(x, title)
        && String(x.sub || def.defaultSub || '') === String(def.subs ? sub : '')) || null;
      if (!hit) {
        const other = items.find((x) => x && !x.rel && titleHitsItem(x, title));
        if (other && def.subs) {
          return { ok: false, why: '同名条目「' + title + '」在另一二级（' + String(other.sub || '') + '）；要改二级请用 ~ 改类别，或换个标题' };
        }
      }
    }
    if (hit) {
      if (isPlayerItem(hit)) return { ok: false, why: '「' + title + '」是玩家条目：改 ' + PLAYER_AI_FIELDS.join('/') + ' 用 ~ 角色｜玩家名｜字段:值；金钱物品用 $ 行（不要用 +）' };
      if (hit.lock === true) return { ok: false, why: '「' + title + '」已锁定，AI 不可修改' };
      /* v5.0.0 修：+ 撞同名走字段合并时，不许用「不详」等占位值盖掉已有明确值 */
      const overwriteBad = [];
      for (const k of Object.keys(fields)) {
        const ov = String((hit.fields && hit.fields[k]) == null ? '' : hit.fields[k]);
        if (weIsPlaceholderVal(fields[k]) && ov.trim() && !weIsPlaceholderVal(ov)) overwriteBad.push(k);
      }
      if (overwriteBad.length) {
        return { ok: false, why: '合并被挡：' + overwriteBad.map((k) => wePlaceholderOverwriteWhy(k, hit.fields[k], fields[k])).join('；') + '（改已有条目请用 ~ 只写变化的字段；+ 只用于新建条目）' };
      }
      const draft = JSON.parse(JSON.stringify(hit));
      draft.fields = Object.assign({}, draft.fields || {}, fields);
      if (def.subs) draft.sub = sub;
      if (def.tree) { if (parentId) draft.parent = parentId; else if (parentTok === '') delete draft.parent; }
      if (trigger !== null) { if (trigger.length) draft.trigger = trigger; else delete draft.trigger; }
      if (sticky != null) draft.sticky = sticky;
      if (follow === true) draft.follow = true; else if (follow === false) delete draft.follow;
      if (lock === true) draft.lock = true;
      if (off === true) draft.on = false; else if (off === false) delete draft.on;
      const miss = weCheckRequired(cat, draft.sub || sub, draft.fields);
      if (miss.length) return { ok: false, why: '合并后仍缺必填字段：' + miss.join('、') + '（正文没提的必填才写「不详」）' };
      for (const k of Object.keys(hit)) delete hit[k];
      Object.assign(hit, draft);
      return { ok: true, title: title, cat: cat, id: hit.id, updated: true, wantParent: wantParent };
    }
    const miss = weCheckRequired(cat, sub, fields);
    if (miss.length) return { ok: false, why: '缺必填字段：' + miss.join('、') + '（正文没提的必填才写「不详」）' };
    if (items.filter((x) => x && !x.rel && !x.player).length >= MAX_ITEMS) return { ok: false, why: '「' + cat + '」条目已达上限 ' + MAX_ITEMS + ' 条' };
    if (ctx.canAdd === false) {
      return { ok: false, quota: true, why: '超过本轮新增上限 ' + (ctx.maxNew || WE_BASE_NEW) + ' 条' + (ctx.allowAdd ? '' : '（加一条「设定方向」可放宽到 ' + WE_MAX_NEW + ' 条）') };
    }
    const seed = ['item', ctx.layerKey || 'x', String(ctx.opIdx == null ? 0 : ctx.opIdx), cat, sub || '', title].join('|');
    const it = { id: newId(seed), title: title };
    if (def.subs) it.sub = sub;
    if (def.tree && parentId) it.parent = parentId;
    it.fields = fields;
    if (trigger !== null) { if (trigger.length) it.trigger = trigger; }
    else if (def.tree && parentId) it.trigger = [title];     // 地理子条目默认触发词 = 地名（G2）
    if (sticky != null) it.sticky = sticky;
    if (follow === true) it.follow = true;
    if (lock === true) it.lock = true;
    if (off === true) it.on = false;
    items.push(it);
    return { ok: true, title: title, cat: cat, id: it.id, newItem: true, wantParent: wantParent };
  }

  /* 修改（v2）：只改写出来的字段 / 控制键，其余保留；先在副本上改，全部校验通过才落回。 */
  function weUpdV2(base, parts, ctx) {
    const rc = weResolveCat(parts[0]);
    if (!rc) return { ok: false, why: '分类固定为 8 类（' + CAT_NAMES.join(' / ') + '），不认「' + String(parts[0] || '') + '」' };
    if (rc.badSub) return { ok: false, why: '「' + rc.cat + '」的二级只能是：' + subsOf(rc.cat).join(' / ') + '（你写的是「' + rc.badSub + '」）' };
    const cat = rc.cat;
    const def = catDef(cat);
    const loc = weLocateItem(base, cat, parts[1], weCatExplicitSub(parts[0]) ? rc.sub : '');
    if (!loc.ok) return loc;
    const it = loc.item;
    if (isPlayerItem(it)) return weUpdV2Player(base, it, parts, ctx);
    if (it.lock === true) return { ok: false, why: '「' + it.title + '」已锁定，AI 不可修改' };
    const oldTitleW = String(it.title || '').trim();
    const segs = weScanKV(parts, 2);
    const oldSub = def.subs ? String(it.sub || def.defaultSub || '') : '';
    let sub = oldSub, subChanged = false;
    for (const s of segs) {
      if (!s.k || !/^(类型|类别|二级)$/.test(s.k)) continue;
      if (!def.subs) return { ok: false, why: '「' + cat + '」没有二级（不能写「' + s.k + '」）' };
      const cand = SUB_ALIAS[s.v.trim()] || s.v.trim();
      if (def.subs.indexOf(cand) < 0) return { ok: false, why: '「' + cat + '」的二级只能是：' + def.subs.join(' / ') };
      if (cand !== oldSub) { sub = cand; subChanged = true; }
    }
    const draft = JSON.parse(JSON.stringify(it));
    draft.fields = draft.fields || {};
    if (def.subs) draft.sub = sub;
    if (subChanged) {
      /* 切换二级 → 按新模板归一（非新模板字段丢弃） */
      const nf = {};
      for (const k of Object.keys(draft.fields)) {
        const nk = normFieldKey(cat, sub, k);
        if (nk) nf[nk] = draft.fields[k];
      }
      draft.fields = nf;
    }
    let touched = subChanged ? 1 : 0;
    const pending = [];
    for (const s of segs) {
      if (!s.k) {
        if (s.v) {
          const kv0 = weKV(s.v);
          if (kv0 && /^[\u4e00-\u9fa5A-Za-z0-9_]{1,12}$/.test(kv0.k)) {
            return { ok: false, why: '字段「' + kv0.k + '」不在「' + cat + (def.subs ? '·' + sub : '') + '」的模板里；可用字段：' + weFieldListHint(cat, sub) };
          }
          return { ok: false, why: '字段要写成「字段名:值」（如 上级:北京 / 性格:沉静）' };
        }
        continue;
      }
      const k = s.k, v = s.v;
      if (/^(类型|类别|二级)$/.test(k)) continue;
      if (k === '标题' || k === '名称') {
        const nt = v.trim();
        if (!nt) return { ok: false, why: '标题不能为空' };
        draft.title = nt; touched++; continue;
      }
      if (k === '上级') {
        if (!def.tree) return { ok: false, why: '只有地理环境能写「上级」' };
        pending.push(v.trim()); continue;
      }
      if (k === '触发' || k === '触发词') { const arr = weNormTriggers(v.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean)); if (arr.length) draft.trigger = arr; else delete draft.trigger; touched++; continue; }
      if (k === '粘性') { const n = parseInt(v, 10); if (Number.isFinite(n) && n >= 0) draft.sticky = Math.min(n, 9); else delete draft.sticky; touched++; continue; }
      if (k === '跟随' || k === '跟随关系') { if (/^(是|true|1|y|yes)$/i.test(v)) draft.follow = true; else delete draft.follow; touched++; continue; }
      if (k === '锁定') { if (/^(是|true|1|y|yes)$/i.test(v)) draft.lock = true; else delete draft.lock; touched++; continue; }
      if (k === '停用') { if (/^(是|true|1|y|yes)$/i.test(v)) draft.on = false; else delete draft.on; touched++; continue; }
      if (k === '关系') return { ok: false, why: '关系不写在 ~ 行：建用 = 行，删用 - = 行' };
      if (k === '正文') return { ok: false, why: '此分类没有自由正文；可用字段：' + weFieldListHint(cat, sub) };
      const fk = normFieldKey(cat, sub, k);
      if (!fk) return { ok: false, why: '字段「' + k + '」不在「' + cat + (def.subs ? '·' + sub : '') + '」的模板里；可用字段：' + weFieldListHint(cat, sub) };
      if (fk === '长期规划' && !(ctx && ctx.allowAuthorPlan)) return { ok: false, why: '「长期规划」由作者填写，AI 不能改' };
      const fd = fieldsOf(cat, sub).find((f) => f.k === fk);
      if (fd && fd.t === 'rel') return { ok: false, why: '「' + fk + '」是关系型字段，不能手填：' + weRelSampleHint(cat, sub, fd) };
      if (v === '') {
        if (fd && fd.req) return { ok: false, why: '必填字段「' + fk + '」不能清空' };
        delete draft.fields[fk]; touched++;
      } else {
        const nv = String(v);
        const ov = String((draft.fields && draft.fields[fk]) == null ? '' : draft.fields[fk]);
        if (weIsPlaceholderVal(nv) && ov.trim() && !weIsPlaceholderVal(ov)) return { ok: false, why: wePlaceholderOverwriteWhy(fk, ov, nv) };
        draft.fields[fk] = nv; touched++;
      }
    }
    if (pending.length) {
      for (const tok of pending) {
        if (!tok) { delete draft.parent; touched++; continue; }
        const h = weFindGeoRef(base, tok);
        if (!h.ok) return { ok: false, why: h.dup ? '「' + tok + '」有多条同名地理条目，请写路径' : '找不到上级「' + tok + '」（先建上级，或用路径/唯一标题）' };
        if (h.item.id === it.id) return { ok: false, why: '不能把条目挂到自己下面' };
        /* 成环检查：目标不能是当前条目的后代 */
        let cur = h.item, guard = 0, cyc = false;
        while (cur && guard++ < 64) {
          if (cur.id === it.id) { cyc = true; break; }
          cur = cur.parent ? (categoryOf(base, '地理环境').items || []).find((x) => x && x.id === cur.parent) : null;
        }
        if (cyc) return { ok: false, why: '不能移到自己的下级「' + tok + '」下面（会成环）' };
        draft.parent = h.item.id; touched++;
      }
    }
    if (!touched) return { ok: false, why: '没有可识别的字段（写成 字段:新值 / 上级:… / 触发:…）' };
    const titleChanged = draft.title !== it.title;
    const subMoved = !!def.subs && String(draft.sub || '') !== String(oldSub || '');
    const parentMoved = !!def.tree && String(draft.parent || '') !== String(it.parent || '');
    if (titleChanged || subMoved || parentMoved) {
      const c = (base.cats || []).find((x) => x.name === cat);
      const dup = (c.items || []).some((x) => x && x.id !== it.id && !x.rel
        && String(x.title || '').trim() === String(draft.title || '').trim()
        && (def.tree ? String(x.parent || '') === String(draft.parent || '') : String(x.sub || '') === String(draft.sub || '')));
      if (dup) {
        return { ok: false, why: (!titleChanged && (subMoved || parentMoved))
          ? ('目标' + (def.tree ? '上级' : '类别') + '下已有同名「' + draft.title + '」')
          : ('同层已有同名「' + draft.title + '」') };
      }
    }
    const miss = weCheckRequired(cat, def.subs ? sub : '', draft.fields);
    if (miss.length) return { ok: false, why: '缺必填字段：' + miss.join('、') };
    for (const k of Object.keys(it)) delete it[k];
    Object.assign(it, draft);
    if (subChanged && cat === '角色') {
      /* v6.5.0：人物 ↔ 动物 切换 → 清理不再合法的关系边（进回收站） */
      try { dropInvalidRelsForSub(base, it, { dry: !!(ctx && ctx.dry) }); } catch (e) {}
    }
    if (oldTitleW && oldTitleW !== String(it.title || '').trim()) followTriggerRename(it, oldTitleW, it.title);
    return { ok: true, title: draft.title, cat: cat, updated: true, oldTitle: oldTitleW };
  }

  /* 条目二级切换（人物 ↔ 动物）后，清理与该条目相连且不再满足端点类型的关系边（进回收站，可恢复）。 */
  function dropInvalidRelsForSub(base, item, opts) {
    if (!item || !item.id) return 0;
    const rc = relCatOf(base);
    if (!rc || !(rc.items || []).length) return 0;
    const dry = !!(opts && opts.dry);
    const keep = [];
    let n = 0, idx = 0;
    for (const e of rc.items) {
      if (!e || !e.rel) { keep.push(e); continue; }
      const touches = String(e.rel.a || '') === item.id || String(e.rel.b || '') === item.id;
      if (touches) {
        const la = findItemById(base, e.rel.a);
        const lb = findItemById(base, e.rel.b);
        const okEnds = la && lb && relEndsOk(e.rel.kind, { cat: la.cat, item: la.item }, { cat: lb.cat, item: lb.item });
        if (!okEnds) {
          if (!dry) pushTrash({ at: Date.now(), kind: 'item', catId: rc.id, catName: rc.name, idx: idx, item: JSON.parse(JSON.stringify(e)) });
          idx++; n++; continue;
        }
      }
      keep.push(e);
    }
    if (!n) return 0;
    rc.items = keep;
    if (!keep.length) base.cats = base.cats.filter((c) => c !== rc);
    return n;
  }

  function categoryOf(base, name) {
    return (base.cats || []).find((x) => x.name === name) || { items: [] };
  }

  /* 删除（v2）：地理连带整棵子树；全部先查锁定；同批进回收站（group 组恢复）。 */
  function weDelV2(base, parts, deadIds, ctx) {
    ctx = ctx || {};
    const rc = weResolveCat(parts[0]);
    if (!rc || rc.badSub) return { ok: false, why: '分类固定为 8 类（' + CAT_NAMES.join(' / ') + '），不认「' + String(parts[0] || '') + '」' };
    const cat = rc.cat;
    const loc = weLocateItem(base, cat, parts[1], weCatExplicitSub(parts[0]) ? rc.sub : '');
    if (!loc.ok) return loc;
    const it = loc.item;
    if (isPlayerItem(it)) return { ok: false, why: '玩家条目不能删除（可在玩家页修改）' };
    const c = (base.cats || []).find((x) => x.name === cat);
    const kill = [it];
    if (cat === '地理环境') {
      const queue = [it];
      while (queue.length) {
        const cur = queue.shift();
        for (const x of (c.items || [])) if (x && x.parent === cur.id && kill.indexOf(x) < 0) { kill.push(x); queue.push(x); }
      }
    }
    for (const k of kill) if (k.lock === true) return { ok: false, why: '「' + k.title + '」已锁定，AI 不可删除' };
    const dry = !!ctx.dry;
    const gid = 'g' + Date.now().toString(36) + '_' + String(ctx.opIdx == null ? 0 : ctx.opIdx) + '_' + (ctx.layerKey || 'x').replace(/[^a-z0-9]/gi, '').slice(0, 8);
    for (const k of kill) {
      const idx = (c.items || []).findIndex((x) => x && x.id === k.id);
      if (idx < 0) continue;
      if (!dry) {
        pushTrash({ at: Date.now(), kind: 'item', catId: c.id, catName: c.name, idx: idx,
          item: JSON.parse(JSON.stringify(k)), group: gid, gsize: kill.length });
      }
      c.items.splice(idx, 1);
      deadIds.add(String(k.id));
    }
    return { ok: true, title: it.title, cat: cat, removed: kill.length, group: dry ? '' : gid };
  }

  /* 玩家条目（v6.3.0）：非上帝模式 → AI 只能改 PLAYER_AI_FIELDS（性格已加入），名称 / 性别 / 内心想法 / 控制项挡下；
   * 上帝模式（用户不扮演该角色）→ 按普通「角色·人物」演绎：可改名称与任一常规字段（含性别 / 内心想法），控制项与关系仍走专门写法。 */
  function weUpdV2Player(base, it, parts, ctx) {
    const god = isGodMode() || !!(ctx && ctx.replay);
    const segs = weScanKV(parts, 2);
    const oldTitleP = String(it.title || '').trim();
    const draft = JSON.parse(JSON.stringify(it));
    draft.fields = draft.fields || {};
    let touched = 0;
    for (const s of segs) {
      if (!s.k) {
        if (s.v) return { ok: false, why: '字段要写成「字段名:值」（' + (god ? ('可改：' + weFieldListHint('角色', '人物')) : ('玩家可改：' + PLAYER_AI_FIELDS.join('、'))) + '）' };
        continue;
      }
      const v = s.v;
      let k = s.k;
      /* 旧键「当前状态」归一为「当前动作」；下一步计划已取消（v6.0.0） */
      if (k === '当前状态' || k === '状态' || k === '当前状况' || k === '近况') k = '当前动作';
      const fkNorm = normFieldKey('角色', '人物', k);
      if (fkNorm) k = fkNorm;
      if (k === '长期规划' && !(ctx && ctx.allowAuthorPlan)) return { ok: false, why: '「长期规划」由作者填写，AI 不能改' };
      if (k === '标题' || k === '名称') {
        if (!god) return { ok: false, why: '玩家名称由玩家自己维护，AI 不能改' };
        const nt = String(v || '').trim();
        if (!nt) return { ok: false, why: '名称不能为空' };
        const c0 = (base && base.cats ? base.cats : []).find((x) => x.name === '角色');
        const dup0 = c0 && (c0.items || []).find((x) => x && !x.rel && x.id !== it.id && String(x.title || '').trim() === nt);
        if (dup0) return { ok: false, why: '已有同名角色「' + nt + '」—— 主角名不能与角色重名（关系按名字认人）' };
        draft.title = nt; touched++; continue;
      }
      if (k === '性别' && !god) return { ok: false, why: '玩家「性别」由玩家维护，AI 不能改' };
      if (k === '内心想法' && !god) return { ok: false, why: '玩家没有「内心想法」字段；AI 可改：' + PLAYER_AI_FIELDS.join('、') };
      if (/^(类型|类别|二级|上级|触发|触发词|粘性|跟随|跟随关系|锁定|停用)$/.test(k)) {
        if (!(god && /^(触发|触发词|粘性|跟随|跟随关系)$/.test(k))) return { ok: false, why: '玩家条目不支持「' + k + '」' };
        if (k === '触发' || k === '触发词') { const arr = weNormTriggers(v.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean)); if (arr.length) draft.trigger = arr; else delete draft.trigger; touched++; continue; }
        if (k === '粘性') { const n = parseInt(v, 10); if (Number.isFinite(n) && n >= 0) draft.sticky = Math.min(n, 9); else delete draft.sticky; touched++; continue; }
        if (k === '跟随' || k === '跟随关系') { if (/^(是|true|1|y|yes)$/i.test(v)) draft.follow = true; else delete draft.follow; touched++; continue; }
      }
      if (k === '关系') return { ok: false, why: '关系不写在 ~ 行：建用 = 行，删用 - = 行' };
      if (k === '正文') return { ok: false, why: '玩家条目没有自由正文；AI 可改：' + (god ? weFieldListHint('角色', '人物') : PLAYER_AI_FIELDS.join('、')) };
      if (god) {
        const fd = fieldsOf('角色', '人物').find((f) => f.k === k);
        if (!fd) return { ok: false, why: '角色没有字段「' + k + '」；可用字段：' + weFieldListHint('角色', '人物') };
        if (fd.t === 'rel') return { ok: false, why: '「' + k + '」是关系型字段，不能手填：' + weRelSampleHint('角色', '人物', fd) };
      } else if (PLAYER_AI_FIELDS.indexOf(k) < 0) {
        return { ok: false, why: '玩家不能改「' + k + '」；玩家可改：' + PLAYER_AI_FIELDS.join('、') + '（名称 / 性别 不可改）' };
      }
      if (v === '') { delete draft.fields[k]; touched++; }
      else {
        const nv = String(v);
        const ov = String((draft.fields && draft.fields[k]) == null ? '' : draft.fields[k]);
        if (weIsPlaceholderVal(nv) && ov.trim() && !weIsPlaceholderVal(ov)) return { ok: false, why: wePlaceholderOverwriteWhy(k, ov, nv) };
        draft.fields[k] = nv; touched++;
      }
    }
    if (!touched) return { ok: false, why: '没有可识别的字段（' + (god ? ('可改：' + weFieldListHint('角色', '人物')) : ('玩家可改：' + PLAYER_AI_FIELDS.join('、'))) + '）' };
    for (const k of Object.keys(it)) delete it[k];
    Object.assign(it, draft);
    if (oldTitleP && oldTitleP !== String(it.title || '').trim()) followTriggerRename(it, oldTitleP, it.title);
    return { ok: true, title: draft.title, cat: '角色', updated: true };
  }
  function nextListId(list, prefix) {
    const has = {};
    for (const x of (list || [])) if (x && x.id) has[x.id] = 1;
    let n = (list || []).length + 1, id = prefix + n;
    while (has[id]) { n++; id = prefix + n; }
    return id;
  }
  /* `$` 行：玩家动态项（金钱 / 负债 / 物品）—— 见 _docs/优化方案-玩家页.md §4.2。 */
  function wePlayerOp(base, parts, ctx) {
    const pl = playerOf(base);
    if (!pl) return { ok: false, why: '还没有玩家（先在面板「玩家」页创建）' };
    const kind = String(parts[0] || '').trim();
    const ext = normPlayerExt(pl.playerExt);
    const mny = ext.money;
    const curById = {}; for (const c of mny.currencies) curById[c.id] = c;
    const save = () => { pl.playerExt = ext; };
    if (kind === '金钱') {
      const first = String(parts[1] || '').trim();
      const mo = first.match(/^([+\-~＋－～])\s*(.+)$/);
      const acctOp = mo ? mo[1].replace('＋', '+').replace('－', '-').replace('～', '~') : '';
      const acctName = mo ? mo[2].trim() : first;
      const other = parts.slice(2).map((x) => String(x == null ? '' : x).trim()).filter(Boolean);
      const acctHint = '金钱行写法：$ 金钱｜账户名｜±金额（例：$ 金钱｜现金｜-30元）；新建 $ 金钱｜+ 账户名｜币种｜余额:金额（余额可省=0）；改名 $ 金钱｜~ 账户名｜改名:新名；删除 $ 金钱｜- 账户名｜转入:另一同币种账户';
      if (!acctName) return { ok: false, why: acctHint };
      /* ---- 新建账户（v5.2.0 优化 3）：如剧情里开户 / 办银行卡 / 新钱包 ---- */
      if (acctOp === '+') {
        if (!mny.currencies.length) return { ok: false, why: '还没有币种：先在面板「玩家」页 · 金钱 → ＋ 币种 添加币种，再新建账户' };
        let curTok = '', balTok = '';
        for (const seg of other) {
          const kv = weKV(seg);
          if (kv) {
            if (/^(币种|货币)$/.test(kv.k)) { curTok = kv.v; continue; }
            if (/^(余额|金额|初始|初始余额)$/.test(kv.k)) { balTok = kv.v; continue; }
            return { ok: false, why: '新建账户不认识「' + seg + '」；写成 $ 金钱｜+ 账户名｜币种｜余额:金额（余额可省 = 0）' };
          }
          if (/\d/.test(seg)) { if (!balTok) balTok = seg; else return { ok: false, why: '新建账户金额重复：' + seg }; }
          else { if (!curTok) curTok = seg; else return { ok: false, why: '新建账户币种重复：' + seg }; }
        }
        let cur = null;
        if (curTok) {
          cur = curByToken(mny, curTok);
          if (!cur) return { ok: false, why: '没有币种「' + curTok + '」（现有：' + mny.currencies.map((c) => c.name + '：' + c.units.map((u) => u.name).join('/')).join('、') + '）' };
        } else if (balTok) {
          cur = currencyForExpr(mny, balTok);
        }
        if (!cur) {
          if (mny.currencies.length === 1) cur = mny.currencies[0];
          else return { ok: false, why: '新建账户要写币种（现有：' + mny.currencies.map((c) => c.name).join('、') + '；例：$ 金钱｜+ 银行卡｜人民币｜余额:0元）' };
        }
        let bal = 0;
        if (balTok) {
          const ps = parseSignedMoney(cur, balTok);
          if (!ps) return { ok: false, why: '初始余额写不对：「' + balTok + '」（币种「' + cur.name + '」可用单位：' + cur.units.map((u) => u.name).join('/') + '；也可只写数字按主单位）' };
          if (ps.sign < 0) return { ok: false, why: '初始余额不能为负（欠钱请记「负债」）' };
          bal = ps.minor;
        }
        if (mny.accounts.some((a) => a.name === acctName)) return { ok: false, why: '已有同名账户「' + acctName + '」；要改名请用 $ 金钱｜~ ' + acctName + '｜改名:新名' };
        mny.accounts.push({ id: nextListId(mny.accounts, 'a'), name: acctName, cur: cur.id, balance: bal });
        save();
        return { ok: true, title: '金钱 + 账户 ' + acctName + '（' + cur.name + ' ' + fmtMoney(cur, bal) + '）', player: true };
      }
      /* ---- 账户改名 ---- */
      if (acctOp === '~') {
        const acct = mny.accounts.find((a) => a.name === acctName);
        if (!acct) return { ok: false, why: '没有账户「' + acctName + '」（现有：' + (mny.accounts.map((a) => a.name).join('、') || '无') + '）' };
        let newName = '';
        for (const seg of other) {
          const kv = weKV(seg);
          if (kv && /^(改名|改名为|新名|名称|标题)$/.test(kv.k)) { newName = kv.v.trim(); continue; }
          return { ok: false, why: '账户只能改名：$ 金钱｜~ 旧账户名｜改名:新账户名（不认「' + seg + '」）' };
        }
        if (!newName) return { ok: false, why: '账户改名要写新名：$ 金钱｜~ ' + acctName + '｜改名:新账户名' };
        if (newName === acct.name) return { ok: true, title: '金钱 ~ 账户 ' + acct.name + '（未改名）', player: true };
        if (mny.accounts.some((a) => a !== acct && a.name === newName)) return { ok: false, why: '已有同名账户「' + newName + '」，不能改成这个名' };
        const oldName = acct.name;
        acct.name = newName;
        save();
        return { ok: true, title: '金钱 ~ 账户 ' + oldName + ' → ' + newName, player: true };
      }
      /* ---- 删除账户：余额必须有去处（转入同币种另一已有账户），不能虚空删 ---- */
      if (acctOp === '-') {
        const acct = mny.accounts.find((a) => a.name === acctName);
        if (!acct) return { ok: false, why: '没有账户「' + acctName + '」（现有：' + (mny.accounts.map((a) => a.name).join('、') || '无') + '）' };
        let toTok = '';
        for (const seg of other) {
          const kv = weKV(seg);
          if (kv && /^(转入|转到|转入账户|收款账户|目标|去向)$/.test(kv.k)) { toTok = kv.v.trim(); continue; }
          return { ok: false, why: '删除账户不认识「' + seg + '」；写成 $ 金钱｜- 账户名｜转入:另一已有同币种账户' };
        }
        const cur = curById[acct.cur];
        if (!cur) return { ok: false, why: '账户「' + acctName + '」的币种不存在' };
        if (toTok) {
          if (toTok === acct.name) return { ok: false, why: '「转入」不能是同一个账户' };
          const to = mny.accounts.find((a) => a.name === toTok);
          if (!to) return { ok: false, why: '找不到转入账户「' + toTok + '」（现有：' + mny.accounts.map((a) => a.name).join('、') + '）' };
          if (to.cur !== acct.cur) {
            const tc = curById[to.cur];
            return { ok: false, why: '「转入」账户币种不同（' + cur.name + ' → ' + (tc ? tc.name : '?') + '），不能直接转入；请转到同币种账户' };
          }
          const moved = acct.balance;
          to.balance += moved;
          mny.accounts = mny.accounts.filter((a) => a !== acct);
          save();
          return { ok: true, title: '金钱 - 账户 ' + acct.name + (moved > 0 ? ('（余额 ' + fmtMoney(cur, moved) + ' 转入「' + to.name + '」）') : ''), player: true };
        }
        if (acct.balance > 0) {
          return { ok: false, why: '账户「' + acct.name + '」还有 ' + fmtMoney(cur, acct.balance) + '，不能直接删除（钱不能虚空消失）；写 转入:另一同币种账户 把余额转过去，或先把余额转走' };
        }
        mny.accounts = mny.accounts.filter((a) => a !== acct);
        save();
        return { ok: true, title: '金钱 - 账户 ' + acct.name + '（余额 0）', player: true };
      }
      /* ---- 普通 ±金额：改已有账户余额 ---- */
      const expr = String(parts[2] || '').trim();
      const acct = mny.accounts.find((a) => a.name === acctName);
      if (!acct) {
        const have = mny.accounts.map((a) => a.name).join('、') || '无';
        return { ok: false, why: '没有账户「' + acctName + '」（现有：' + have + '）；新建写 $ 金钱｜+ ' + acctName + '｜币种｜余额:金额' + (mny.currencies.length ? '' : '（先在面板「玩家」页 · 金钱 → ＋ 币种 加币种）') };
      }
      if (!expr) return { ok: false, why: acctHint };
      const cur = curById[acct.cur];
      if (!cur) return { ok: false, why: '账户「' + acctName + '」的币种不存在' };
      const ps = parseSignedMoney(cur, expr);
      if (!ps) return { ok: false, why: '金额写不对：「' + expr + '」（如 -30元 / +2金加隆 3银西可 / +500）' };
      const nb = acct.balance + ps.sign * ps.minor;
      if (nb < 0) return { ok: false, why: '余额不足：' + acctName + ' 只有 ' + fmtMoney(cur, acct.balance) + '，不能支付 ' + fmtMoney(cur, ps.minor) };
      acct.balance = nb;
      save();
      return { ok: true, title: '金钱 ' + acctName + ' ' + expr, player: true };
    }
    if (kind === '负债') {
      const cred = String(parts[1] || '').trim();
      const expr = String(parts[2] || '').trim();
      let note = '';
      for (let i = 3; i < parts.length; i++) {
        const seg = String(parts[i] || '').trim();
        if (!seg) continue;
        const kv = weKV(seg);
        if (kv && /^(说明|备注|原因)$/.test(kv.k)) { note = kv.v; continue; }
        return { ok: false, why: '负债行不认识「' + seg + '」；写成 $ 负债｜债主｜±金额｜说明:…' };
      }
      if (!cred || !expr) return { ok: false, why: '负债行写成：$ 负债｜债主｜±金额（可加 ｜说明:…）' };
      const cur = currencyForExpr(mny, expr);
      if (!cur) return { ok: false, why: '看不出用哪种币种：请在金额里带单位（现有：' + (mny.currencies.map((c) => c.name).join('、') || '无') + '）' + (mny.currencies.length ? '' : '—— 先在面板「玩家」页 · 金钱 → ＋ 币种 里添加币种') };
      const ps = parseSignedMoney(cur, expr);
      if (!ps) return { ok: false, why: '金额写不对：「' + expr + '」' };
      /* v5.0.0：挂了自己条目（ref）的负债，债主名以条目当前标题为准 —— AI 写新名也能对上；
       * 新债主能唯一对上条目时自动挂 ref（改条目名时负债里的债主名跟着变）。 */
      const refHit = findCreditorRef(base, cred);
      const debtMatches = (x) => x.cur === cur.id && (x.creditor === cred || creditorName(base, x) === cred);
      if (ps.sign > 0) {
        const d = mny.debts.find(debtMatches);
        if (d) { d.amount += ps.minor; if (note) d.note = note; if (!d.ref && refHit) d.ref = refHit.id; }
        else {
          const one = { id: nextListId(mny.debts, 'd'), creditor: cred, cur: cur.id, amount: ps.minor };
          if (note) one.note = note;
          if (refHit) one.ref = refHit.id;
          mny.debts.push(one);
        }
      } else {
        const mine = mny.debts.filter(debtMatches);
        if (!mine.length) return { ok: false, why: '没有欠「' + cred + '」的「' + cur.name + '」负债' };
        const total = mine.reduce((n, x) => n + x.amount, 0);
        if (ps.minor > total) return { ok: false, why: '还款超过欠款：' + cred + ' 共欠 ' + fmtMoney(cur, total) };
        let left = ps.minor;
        for (const x of mine) { if (left <= 0) break; const cut = Math.min(x.amount, left); x.amount -= cut; left -= cut; }
        mny.debts = mny.debts.filter((x) => x.amount > 0);
      }
      save();
      return { ok: true, title: '负债 ' + cred + ' ' + expr, player: true };
    }
    if (kind === '物品') {
      const m = String(parts[1] || '').trim().match(/^([+\-~＋－～])\s*(.+)$/);
      if (!m) return { ok: false, why: '物品行写成：$ 物品｜+ 名称｜随身｜数量:1（- 扣减 / ~ 修改）' };
      const op = m[1].replace('＋', '+').replace('－', '-').replace('～', '~');
      const name = m[2].trim();
      if (!name) return { ok: false, why: '物品名称不能为空' };
      const kv = {};
      let locTok = null;
      const ITEM_KEYS = ['数量', '位置', '说明', '器物', '原位置', '随身'];
      for (let i = 2; i < parts.length; i++) {
        const seg = String(parts[i] || '').trim();
        if (!seg) continue;
        if (seg === '随身') { locTok = ''; continue; }
        const p = weKV(seg);
        if (!p) return { ok: false, why: '物品行不认识「' + seg + '」；可用：随身 / 位置:… / 数量:… / 说明:… / 器物:… / 原位置:…' };
        if (ITEM_KEYS.indexOf(p.k) < 0) return { ok: false, why: '物品行不认识「' + p.k + '」；可用：数量 / 位置 / 说明 / 器物 / 原位置' };
        kv[p.k] = p.v;
      }
      const has = (k) => Object.prototype.hasOwnProperty.call(kv, k);
      const locGiven = (locTok !== null) || has('位置') || has('随身');
      let locVal = '';
      if (has('位置')) { const s = String(kv['位置'] || '').trim(); locVal = (s === '随身') ? '' : s; }
      let relicId = null;
      if (has('器物')) {
        const t = String(kv['器物'] || '').trim();
        if (t) {
          const c = ((base.cats || []).find((x) => x.name === '器物') || { items: [] });
          const hit = (c.items || []).find((x) => x && !x.rel && String(x.title || '').trim() === t);
          if (!hit) return { ok: false, why: '找不到器物「' + t + '」（设定页 · 器物里没有这一条）' };
          relicId = hit.id;
        } else relicId = '';
      }
      const items = ext.items;
      if (op === '+' || op === '-') {
        let qty = 1;
        if (has('数量')) { qty = Math.floor(Number(kv['数量'])); if (!Number.isFinite(qty) || qty < 1) return { ok: false, why: '数量要是正整数' }; }
        if (op === '+') {
          const loc = locGiven ? locVal : '';
          const hit = items.find((x) => x.name === name && (x.loc || '') === loc);
          if (hit) {
            hit.qty += qty;
            /* v6.5.0：+ 合并保留并补全 note / relic（不拿空值覆盖已有值） */
            if (has('说明') && String(kv['说明'] || '').trim()) hit.note = String(kv['说明']).trim();
            if (relicId) hit.relic = relicId;
          }
          else {
            const one = { id: nextListId(items, 'pi'), name, qty, loc };
            if (relicId) one.relic = relicId;
            if (has('说明') && String(kv['说明'] || '').trim()) one.note = String(kv['说明']).trim();
            items.push(one);
          }
          save();
          return { ok: true, title: '物品 + ' + name + '×' + qty, player: true };
        }
        let cands = items.filter((x) => x.name === name);
        if (locGiven) cands = cands.filter((x) => (x.loc || '') === locVal);
        if (!cands.length) return { ok: false, why: '没有物品「' + name + '」' + (locGiven ? '（位置：' + (locVal || '随身') + '）' : '') };
        if (cands.length > 1) return { ok: false, why: '有 ' + cands.length + ' 件同名物品「' + name + '」，请写 位置:… 指定哪一件（随身 / 位置文本）' };
        const it0 = cands[0];
        if (qty >= it0.qty) ext.items = items.filter((x) => x !== it0); else it0.qty -= qty;
        save();
        return { ok: true, title: '物品 - ' + name + '×' + qty, player: true };
      }
      let cands = items.filter((x) => x.name === name);
      if (has('原位置')) { const s = String(kv['原位置'] || '').trim(); const ol = (s === '随身') ? '' : s; cands = cands.filter((x) => (x.loc || '') === ol); }
      if (!cands.length) return { ok: false, why: '没有物品「' + name + '」' };
      if (cands.length > 1) return { ok: false, why: '有 ' + cands.length + ' 件同名物品「' + name + '」，请写 原位置:… 指定哪一件' };
      const it0 = cands[0];
      const oldLoc0 = it0.loc || '';
      let changed = 0;
      if (has('数量')) { const q = Math.floor(Number(kv['数量'])); if (!Number.isFinite(q) || q < 1) return { ok: false, why: '数量要是正整数（删物品用 -）' }; it0.qty = q; changed++; }
      if (locGiven) { it0.loc = locVal; changed++; }
      if (has('说明')) { const s = String(kv['说明'] || '').trim(); if (s) it0.note = s; else delete it0.note; changed++; }
      if (has('器物')) { if (relicId) it0.relic = relicId; else delete it0.relic; changed++; }
      if (!changed) return { ok: false, why: '没有要改的内容（可用 数量 / 位置 / 说明 / 器物 / 原位置）' };
      /* v6.5.0：移动到新位置时，若目标位置已有同名同位置物品 → 合并数量（并保留缺失的说明/器物） */
      if (locGiven && locVal !== oldLoc0) {
        const same = items.find((x) => x !== it0 && x.name === name && (x.loc || '') === locVal);
        if (same) {
          same.qty += it0.qty;
          if (!same.note && it0.note) same.note = it0.note;
          if (!same.relic && it0.relic) same.relic = it0.relic;
          ext.items = items.filter((x) => x !== it0);
          save();
          return { ok: true, title: '物品 ~ ' + name + '（并入同位置 ' + same.qty + ' 件）', player: true };
        }
      }
      save();
      return { ok: true, title: '物品 ~ ' + name, player: true };
    }
    return { ok: false, why: '不认的玩家行「' + kind + '」（可用：金钱 / 负债 / 物品，如 $ 金钱｜现金｜-30元）' };
  }

  /* 关系类型词判定：返回 { kind, swap? } 或 { why }。 */
  function weRelKindFor(locA, locB, typeWord) {
    const tw = String(typeWord || '').trim();
    const na = String(locA.item.title || ''), nb = String(locB.item.title || '');
    const both = function () { return '「' + na + '」与「' + nb + '」'; };
    if (!tw) {
      if (relEndsOk('role', locA, locB)) return { kind: 'role' };
      if (relEndsOk('orgrel', locA, locB)) return { kind: 'orgrel' };
      if (relEndsOk('affil', locA, locB)) return { kind: 'affil' };
      if (relEndsOk('affil', locB, locA)) return { why: both() + '之间方向反了：甲称:X 表示甲是乙的X（如 = 林知夏｜青龙会｜甲称:学生）' };
      return { why: '要写关系类型：常住地址 / 归属 / 隶属 / 位置 / 主人 / 关联（如 = 林知夏｜北京｜常住地址）' };
    }
    const map = { '角色关系': 'role', '角色': 'role', '常住地址': 'addr', '地址': 'addr', '归属': 'own', '属于': 'own', '隶属': 'affil', '位置': 'place', '所在地': 'place', '驻地': 'place', '校区': 'place', '势力关系': 'orgrel', '势力': 'orgrel', '主人': 'master', '关联': 'about', '有关': 'about' };
    const kind = map[tw] || '';
    if (!kind) return { why: '不认的关系类型「' + tw + '」；可用：' + REL_KINDS.map((k) => REL_DEFS[k].label).join(' / ') };
    if (relEndsOk(kind, locA, locB)) return { kind: kind };
    if (kind === 'own' && relEndsOk('affil', locA, locB)) return { kind: 'affil' };
    if (kind === 'affil' && relEndsOk('own', locA, locB)) return { kind: 'own' };
    if ((kind === 'addr' || kind === 'own' || kind === 'master' || kind === 'about' || kind === 'place') && relEndsOk(kind, locB, locA)) return { kind: kind, swap: true };
    if (relEndsOk(kind, locB, locA)) {
      return { why: both() + '之间「' + tw + '」方向反了：把「甲」写在前面（甲称:X 表示甲是乙的X；如 = 角色｜势力｜甲称:学生）' };
    }
    return { why: both() + '之间不允许「' + tw + '」关系；可用：' + relAllowedHint(locA, locB) };
  }

  /* `=` 行：建固定关系（多目标仅「关联」支持逗号分隔）。 */
  function weRelV2(base, parts, ctx) {
    ctx = ctx || {};
    const aTok = String(parts[0] || '').trim();
    const bTok = String(parts[1] || '').trim();
    if (!aTok || !bTok) return { ok: false, why: '关系要写「= 甲｜乙｜关系类型」（如 = 林知夏｜北京｜常住地址）' };
    const rest = parts.slice(2).map((x) => String(x == null ? '' : x).trim()).filter(Boolean);
    let typeWord = '', ab = '', ba = '';
    for (const seg of rest) {
      const kv = weKV(seg);
      if (kv && /^(甲称|乙称|称谓)$/.test(kv.k)) { if (kv.k === '乙称') ba = kv.v; else ab = kv.v; continue; }
      if (kv && /^(类型|关系)$/.test(kv.k)) { typeWord = kv.v; continue; }
      if (!typeWord) typeWord = seg;
      else if (kv) { if (kv.k === '甲称') ab = kv.v; else if (kv.k === '乙称') ba = kv.v; }
    }
    const A = weRelResolve(base, aTok);
    if (!A.ok) return A;
    const la0 = { cat: A.cat, item: A.item };
    const bToks = /[,，、]/.test(bTok) ? bTok.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) : [bTok];
    if (!bToks.length) return { ok: false, why: '关系要写「= 甲｜乙｜关系类型」（如 = 林知夏｜北京｜常住地址）' };
    const multi = bToks.length > 1;
    /* v6.5.0：多目标逗号分隔原子预校验 —— 全部目标先解析 / 校验通过，再统一写入（不半途而废） */
    const plan = [];
    for (const bt of bToks) {
      const B = weRelResolve(base, bt);
      if (!B.ok) return B;
      if (!ctx.replay && (isCatOff(A.cat) || isCatOff(B.cat))) return { ok: false, why: '分类「' + (isCatOff(A.cat) ? A.cat : B.cat) + '」已停用：AI 不能写涉及它的关系' };
      if (A.item.id === B.item.id) return { ok: false, why: '关系两端不能是同一条' };
      const kd = weRelKindFor(la0, { cat: B.cat, item: B.item }, multi ? (typeWord || '关联') : typeWord);
      if (!kd.kind) return { ok: false, why: kd.why };
      if (multi && kd.kind !== 'about') return { ok: false, why: '只有「关联」（历史 → 目标）可以在第二段写多个目标（逗号分隔）' };
      plan.push({ B: B, kd: kd });
    }
    let created = 0, updated = 0, existed = 0, lastId = '';
    for (const p of plan) {
      const B = p.B, kd = p.kd;
      let aId = A.item.id, bId = B.item.id;
      if (kd.swap) { aId = B.item.id; bId = A.item.id; }
      const seed = ['rel', ctx.layerKey || 'x', String(ctx.opIdx == null ? 0 : ctx.opIdx), kd.kind, aId, bId, ab + '|' + ba].join('|');
      const r = relUpsert(base, kd.kind, aId, bId, ab, ba, { dry: !!ctx.dry, id: newId(seed) });
      if (!r.ok) return r;
      if (r.created) created++; else if (r.updated) updated++; else existed++;
      lastId = r.id || lastId;
    }
    return { ok: true, title: A.item.title + ' ↔ ' + (bToks.length > 1 ? bToks.join('、') : bToks[0]).slice(0, 30), created: created, updated: updated, existed: existed, id: lastId };
  }

  /* `- =` 行：解除固定关系（无向匹配；R1/R5 省略称谓删该对全部）。 */
  function weRelDelV2(base, parts, ctx) {
    ctx = ctx || {};
    const aTok = String(parts[0] || '').trim();
    const bTok = String(parts[1] || '').trim();
    if (!aTok || !bTok) return { ok: false, why: '解除关系要写「- = 甲｜乙｜关系类型」' };
    const rest = parts.slice(2).map((x) => String(x == null ? '' : x).trim()).filter(Boolean);
    let typeWord = '', ab = '', ba = '';
    for (const seg of rest) {
      const kv = weKV(seg);
      if (kv && /^(甲称|乙称|称谓)$/.test(kv.k)) { if (kv.k === '乙称') ba = kv.v; else ab = kv.v; continue; }
      if (kv && /^(类型|关系)$/.test(kv.k)) { typeWord = kv.v; continue; }
      if (!typeWord) typeWord = seg;
    }
    const A = weRelResolve(base, aTok);
    if (!A.ok) return A;
    const bToks = /[,，、]/.test(bTok) ? bTok.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) : [bTok];
    if (!bToks.length) return { ok: false, why: '解除关系要写「- = 甲｜乙｜关系类型」' };
    /* v6.5.0：多目标原子预校验（先全部解析 / 校验，再统一删除） */
    const plan = [];
    for (const bt of bToks) {
      const B = weRelResolve(base, bt);
      if (!B.ok) return B;
      if (!ctx.replay && (isCatOff(A.cat) || isCatOff(B.cat))) return { ok: false, why: '分类「' + (isCatOff(A.cat) ? A.cat : B.cat) + '」已停用：AI 不能写涉及它的关系' };
      if (A.item.id === B.item.id) return { ok: false, why: '关系两端不能是同一条' };
      const kd = weRelKindFor({ cat: A.cat, item: A.item }, { cat: B.cat, item: B.item }, typeWord);
      if (!kd.kind) return { ok: false, why: kd.why };
      plan.push({ B: B, kd: kd });
    }
    let count = 0;
    for (const p of plan) {
      const B = p.B, kd = p.kd;
      let aId = A.item.id, bId = B.item.id;
      if (kd.swap) { aId = B.item.id; bId = A.item.id; }
      const r = relDelete(base, kd.kind, aId, bId, ab, ba, { dry: !!ctx.dry });
      if (!r.ok) return r;
      count += r.count || 1;
    }
    return { ok: true, title: '解除关系 ' + A.item.title + ' ↔ ' + bTok, count: count };
  }

  /* `#` 分类操作：v2 起分类固定 8 类 —— 一律拒绝并给出原因。 */
  function weCat() {
    return { ok: false, why: '分类固定为 8 类（' + CAT_NAMES.join(' / ') + '），不能增删改分类' };
  }

  /* v3.1.1：`! 设定方向｜方向原文｜达成` —— AI 报某条设定方向已满足（没被自动判定时兜底）。 */
  function weGoalDone(parts, opts) {
    const clean = (parts || []).map((p) => String(p == null ? '' : p).trim()).filter(Boolean);
    if (!clean.length) return { ok: false, why: '方向达成行写「! 设定方向｜方向原文｜达成」' };
    if (opts && (opts.noFx || opts.silent)) return { ok: true, title: '设定方向' };
    const statusRe = /^(达成|完成|已达成|done|ok)$/i;
    const head = clean[0];
    const labelHead = /^(设定方向|方向|目标|完成)$/.test(head);
    const cands = (labelHead ? clean.slice(1) : clean.slice()).filter((x) => !statusRe.test(x));
    const norm = (s) => String(s == null ? '' : s)
      .replace(/[\s，。；、：:,.;!?！？"'“”‘’「」『』（）()【】\[\]…—\-~·*<>|]/g, '').toLowerCase();
    const cs = cands.map(norm).filter((x) => x.length >= 2);
    if (!cs.length) return { ok: false, why: '方向达成行缺方向原文（写「! 设定方向｜方向原文｜达成」）' };
    const d = readGoals();
    const alive = d.list.filter((g) => g && goalAlive(g));
    const namesOf = (g) => {
      const arr = [norm(g.text)];
      if (g.kind !== 'build' && g.target) arr.push(norm(g.target));
      return arr.filter(Boolean);
    };
    let hit = alive.find((g) => cs.some((c) => namesOf(g).some((t) => t === c)));
    if (!hit) {
      hit = alive.find((g) => cs.some((c) => namesOf(g).some((t) =>
        t.length >= 3 && c.length >= 3 && (t.indexOf(c) >= 0 || c.indexOf(t) >= 0))));
    }
    if (!hit) return { ok: false, why: '没找到对应的设定方向（原文：' + clean.join('｜').slice(0, 60) + '）' };
    hit.done = true;
    writeGoals(d);
    try { log('设定方向已达成（AI 报 !）：' + String(hit.text || hit.target || '').slice(0, 40)); } catch (e) {}
    return { ok: true, title: String(hit.text || hit.target || '设定方向').slice(0, 40) };
  }
  /* v3.1.1：修改类方向 —— AI 成功 `~` 改写（或 `+` 更新）了目标条目 → 自动标记达成。
   * v4.0.0：catName 用归一后的分类名（角色 / 势力组织…），sub 用归一后的二级。 */
  function goalMarkModifyDone(catName, title, sub) {
    const ct = String(catName || '').trim();
    const tt = String(title || '').trim();
    if (!tt) return false;
    const d = readGoals();
    let hit = false;
    for (const g of d.list) {
      if (!g || g.kind === 'build' || g.on === false || g.done === true) continue;
      if (String(g.target || '').trim() !== tt) continue;
      const gc = String(g.cat || '').trim();
      if (gc && gc !== ct && gc !== (ct + (sub ? '·' + sub : ''))) continue;
      g.done = true;
      hit = true;
    }
    if (hit) {
      writeGoals(d);
      try { log('设定方向自动达成（已改写目标条目）：' + tt); } catch (e) {}
    }
    return hit;
  }

  /* 应用一批操作（v2）。返回 { done, skip, changed }。
   * allowAdd：本轮是否有「设定方向」在跟踪 —— 有 = 新增额度 3 条；没有 = 1 条。
   * manual：手动重试 / 重扫不受「本轮额度」限制。
   * dry：重放中间态（只改传入的 base，不落盘）；noFx：不写回收站 / 不写反馈箱；
   * layerKey + opIdx：新建 id 的确定性种子（与标题 / 路径无关，重放稳定）。 */
  function weApply(ops, opts) {
    opts = opts || {};
    const allowAdd = !!opts.allowAdd;
    const manual = !!opts.manual;
    /* v5.2.0：行数 / 新增上限可由调用方覆盖（副 API 管理员 maxOps=maxNew=30）；
     * 不传时保持原口径（主 AI 每轮 12 行、新增 3/5 条；手动重试 12 行 12 条新增）。 */
    const capOverridden = (opts.maxOps != null && Number.isFinite(Number(opts.maxOps)));
    const maxOps = capOverridden ? Math.max(1, Math.floor(Number(opts.maxOps))) : WE_MAX_OPS;
    const maxNew = (opts.maxNew != null && Number.isFinite(Number(opts.maxNew)))
      ? Math.max(0, Math.floor(Number(opts.maxNew)))
      : (manual ? WE_MAX_OPS : (allowAdd ? WE_MAX_NEW : WE_BASE_NEW));
    const capTag = capOverridden ? '单批' : '每轮';
    const dry = !!opts.dry;
    const noFx = !!opts.noFx;
    const silent = !!opts.silent;
    const replay = !!opts.replay;
    const base = opts.base ? opts.base : readBase();
    const layerKey = opts.layerKey || 'x';
    const done = [], skip = [];
    const deadIds = new Set();
    const pendingGeos = [];
    const relOps = [];
    let newCount = 0;
    let opIdx = 0;
    for (const op of ops) {
      /* 重放带原 opIdx（patch.idxs）：新条目/新关系的确定性 id 依赖 opIdx，若不还原，
       * 重放会生成不同的 id（如关系 `=` 被后置处理后顺序变了）→ 被误判为外部改写。 */
      if (op.sym === '=') {
        const ri = (op.idx != null) ? op.idx : opIdx++;
        if (op.idx != null && op.idx >= opIdx) opIdx = op.idx + 1;
        relOps.push({ op: op, opIdx: ri });
        continue;
      }
      if (done.length >= maxOps || done.length + skip.length >= maxOps * 3) { skip.push({ raw: op.raw, why: '超过' + capTag + ' ' + maxOps + ' 行上限' }); continue; }
      let r;
      const usedIdx = (op.idx != null) ? op.idx : opIdx++;
      if (op.idx != null && op.idx >= opIdx) opIdx = op.idx + 1;
      const ctx = { layerKey: layerKey, opIdx: usedIdx, dry: noFx, replay: replay, canAdd: newCount < maxNew, maxNew: maxNew, allowAdd: allowAdd, allowAuthorPlan: !!opts.allowAuthorPlan };
      try {
        const gateRc = (op.sym === '+' || op.sym === '~' || op.sym === '-') ? weResolveCat(op.parts && op.parts[0]) : null;
        if (!replay && gateRc && gateRc.cat && isCatOff(gateRc.cat)) {
          r = { ok: false, why: '分类「' + gateRc.cat + '」已停用：提示词已关闭，AI 不能写入这类条目（作者可在「分类」里重新启用）' };
        } else if (op.sym === '+') {
          r = weAddV2(base, op.parts, ctx);
          if (r && r.ok && r.newItem) newCount++;
        } else if (op.sym === '~') r = weUpdV2(base, op.parts, ctx);
        else if (op.sym === '-') r = weDelV2(base, op.parts, deadIds, ctx);
        else if (op.sym === '#') r = weCat();
        else if (op.sym === '?') {
          const obj = String(op.parts[0] || '').trim();
          const q = String(op.parts[1] || '').trim();
          if (!q) { skip.push({ raw: op.raw, why: '提问要写「【对象】｜问题」' }); continue; }
          if (noFx || silent) { r = { ok: true, title: '提问：' + (obj || '（未指明）') }; }
          else {
            const fb = readFb();
            const qTitle = obj || '（未指明）';
            const qMkey = opts.fbMkey != null ? String(opts.fbMkey) : '';
            const dup = (fb.items || []).some((x) => x && x.state === 'open' && x.kind === '问' && x.title === qTitle && x.problem === q && String(x.mkey || '') === qMkey);
            if (!dup) {
              fb.items = (fb.items || []).concat([fbNewItem({ kind: '问', cat: '', title: qTitle, problem: q, at: chatLen(),
                floor: opts.floor, mkey: qMkey })]);
              writeFb({ v: 1, at: fb.at, runs: fb.runs, items: fb.items });
            }
            r = { ok: true, title: '提问：' + qTitle };
          }
        }
        else if (op.sym === '!') r = weGoalDone(op.parts, { noFx: noFx, silent: silent });
        else if (op.sym === '$') r = wePlayerOp(base, op.parts, ctx);
        else r = { ok: false, why: '不认识的符号' };
      } catch (e) {
        r = { ok: false, why: '应用出错：' + ((e && e.message) || e) };
      }
      if (r && r.ok && r.wantParent && r.id) pendingGeos.push({ itemId: r.id, token: r.wantParent });
      if (r && r.ok && !noFx && !silent && (op.sym === '~' || (op.sym === '+' && r.updated))) {
        try { goalMarkModifyDone(r.cat || (op.parts && op.parts[0]), r.oldTitle || r.title || (op.parts && op.parts[1])); } catch (e) {}
      }
      if (r && r.ok) done.push({ raw: op.raw, title: r.title || '', dup: false, updated: !!r.updated, idx: usedIdx });
      else skip.push({ raw: op.raw, why: (r && r.why) || '未执行' });
    }
    /* 后置重挂（v6.5.0：先于 `=` 关系行 —— 本轮新建地理条目的上级先补好，位置关系才能按地理树正确折叠/校验）。 */
    if (pendingGeos.length) reparentPass(base, pendingGeos);
    /* `=` 关系行后置：同一块里 `+` 新建的条目可能先被 `=` 引用（顺序写反也能成）。 */
    for (const it0 of relOps) {
      const op = it0.op;
      if (done.length >= maxOps || done.length + skip.length >= maxOps * 3) { skip.push({ raw: op.raw, why: '超过' + capTag + ' ' + maxOps + ' 行上限' }); continue; }
      let r = null;
      try {
        r = op.del ? weRelDelV2(base, op.parts, { dry: noFx, replay: replay, layerKey: layerKey, opIdx: it0.opIdx })
                   : weRelV2(base, op.parts, { dry: noFx, replay: replay, layerKey: layerKey, opIdx: it0.opIdx });
      } catch (e) { r = { ok: false, why: '应用出错：' + ((e && e.message) || e) }; }
      if (r && r.ok) done.push({ raw: op.raw, title: r.title || '', dup: false, updated: false, idx: it0.opIdx });
      else skip.push({ raw: op.raw, why: (r && r.why) || '未执行' });
    }
    /* 后置重挂兜底（pendingGeos 已在 `=` 之前处理；此处只保留原注释位置避免重复调用）。 */
    if (done.length) {
      if (deadIds.size) {
        try { dropRelsFor(base, deadIds, { dry: noFx }); } catch (e) {}
      }
      /* v4.0.14：本轮新建 / 改上级（含 reparentPass 补挂）可能让地理树出现新的祖先链 →
       * 把位置关系里同链的上层地点归一掉（重放 / 中间态 noFx 时不写回收站）。 */
      try { placeNormalize(base, { dry: noFx }); } catch (e) {}
      if (!dry) {
        WE_AI_WRITING = true;
        try { writeBase(base); } finally { WE_AI_WRITING = false; }
      }
    }
    return { done: done, skip: skip, changed: done.length > 0, newCats: [] };
  }

  /* 后置重挂：给本轮新建 / 改写的地理条目补上级（只认唯一命中，绝不猜）。 */
  function reparentPass(base, pending) {
    if (!pending || !pending.length) return 0;
    const c = (base.cats || []).find((x) => x.name === '地理环境');
    if (!c || !(c.items || []).length) return 0;
    let n = 0;
    for (const p of pending) {
      const item = (c.items || []).find((x) => x && x.id === p.itemId);
      if (!item || item.parent) continue;
      const segs = weGeoPathSegs(p.token);
      if (!segs.length || segs.some((x) => !x)) continue;
      let hit = null;
      if (segs.length > 1) {
        const h = weFindGeoByPath(base, segs);
        if (h.ok) hit = h.item;
      } else {
        const cands = (c.items || []).filter((x) => x && String(x.title || '').trim() === segs[0] && x.id !== item.id);
        if (cands.length === 1) hit = cands[0];
      }
      if (!hit || hit.id === item.id) continue;
      let cur = hit, guard = 0, bad = false;
      while (cur && guard++ < 64) {
        if (cur.id === item.id) { bad = true; break; }
        cur = cur.parent ? (c.items || []).find((x) => x && x.id === cur.parent) : null;
      }
      if (bad) continue;
      item.parent = hit.id;
      /* v6.5.0：新建子地理默认触发词 = 标题（补挂上级成功后同样生效） */
      if (!Array.isArray(item.trigger) || !item.trigger.length) {
        const tt = String(item.title || '').trim();
        if (tt) item.trigger = [tt];
      }
      n++;
    }
    return n;
  }

  function weSnapshot() {
    try {
      return JSON.stringify({ base: readBase() });
    } catch (e) { return ''; }
  }
  function weRestore(snap) {
    if (!snap) return false;
    try {
      const o = JSON.parse(snap);
      if (o && o.base) writeBase(normBase(o.base));
      return true;
    } catch (e) { warn('回滚失败', e); return false; }
  }

  /* 消息指纹：位置 + swipe + 长度 + 简单哈希。
   * 只比内容不够 —— 重新生成可能生成一模一样的文本，那次也要算"新应用"。 */
  function weFp(m, idx) {
    const s = String((m && m.mes) || '');
    let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) | 0;
    return [idx, (m && m.swipe_id != null) ? m.swipe_id : 0, s.length, h].join(':');
  }

  /* patch 的键（v1.9.0）：内容哈希 + swipe + 长度，**不带楼层下标**。
   * 删掉中间一层会让后面每个下标前移 —— 用下标作键，重放时全部错位。
   * swipe 与内容都进指纹：重新生成换了版本 → 旧 patch 自然不再匹配。 */
  function weKey(m) {
    const s = String((m && m.mes) || '');
    let h = 0;
    for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) | 0;
    /* v6.5.0：存在 send_date 时纳入指纹（同一内容不同发送时间视为不同楼层）；无 send_date 的测试夹具保持原口径 */
    const sd = (m && m.send_date != null && String(m.send_date) !== '') ? String(m.send_date) : '';
    return String(h) + '|' + String((m && m.swipe_id != null) ? m.swipe_id : 0) + '|' + s.length + (sd ? ('|' + sd) : '');
  }
  function weLastKey() {
    try {
      const arr = ctx().chat || [];
      for (let i = arr.length - 1; i >= 0; i--) if (arr[i] && !arr[i].is_user) return weKey(arr[i]);
    } catch (e) {}
    return '';
  }

  /* 基线登记：任何**非 AI** 的写入（面板改条目 / 套模板 / 导入 / 补默认分类）都会走到这里。
   * 语义：用户手动定下的事实成为新起点，之前的补丁作废（那些楼层的自动改动不再参与重放）。
   * 这样"手动改过的内容"不会在删楼时被冲掉 —— 冲掉用户手写的东西比不回退更严重。 */
  let WE_BASIS_LOCK = false;
  function weMarkBasis() {
    if (WE_BASIS_LOCK) return;
    WE_BASIS_LOCK = true;
    try {
      const o = readOps();
      orgSealOps(o);     // v5.1.0：新基线已含整理结果 → 活跃整理批次封存进 orgLog（不再重放）
      o.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() };
      o.patches = {};
      o.dirPatches = {};
      writeOps(o);
    } catch (e) { /* 基线登记失败不影响主流程：大不了这一轮不可回退 */ }
    finally { WE_BASIS_LOCK = false; }
  }

  /* v5.2.0 优化 4：「设定方向 · 立即执行」批次重放。每个批次 = 某次立即执行成功的行原文 + 原始 opIdx +
   * 自己的 layerKey（新条目 / 新关系的确定性 id 依赖 layerKey + opIdx，必须原样重放才能同构）。 */
  function weApplyDirBatches(base, batches) {
    for (const b of (Array.isArray(batches) ? batches : [])) {
      if (!b || !Array.isArray(b.lines) || !b.lines.length) continue;
      const list = b.lines.map((raw, i) => {
        const op = weParseLine(raw);
        if (op && Array.isArray(b.idxs) && b.idxs[i] != null) op.idx = b.idxs[i];
        return op;
      }).filter(Boolean);
      if (!list.length) continue;
      weApply(list, {
        manual: true, base: base, dry: true, noFx: true, silent: true, replay: true,
        layerKey: String(b.layerKey || 'dir'), maxOps: MGR_MAX_OPS, maxNew: MGR_MAX_OPS,
      });
    }
  }

  /* 重放：从基线出发，按**现存楼层顺序**应用各层 patch，得到"到 upto（不含）为止"的状态。
   * 关键：只遍历当前 chat 数组 —— 被删掉的楼层根本不存在，自然就不参与重放，
   * 于是"删楼即回退"不需要任何撤销逻辑。
   * v5.2.0 优化 4：楼层补丁旁可挂 dirPatches[key]（设定方向立即执行批次）；默认在本层补丁之后重放，
   * 若本层补丁标了 dirsFirst（强制重跑本层时方向结果先被保留进 base），则先重放方向批次再重放本层补丁。 */
  function weRebuild(upto, o) {
    const ops = o || readOps();
    if (!ops.basis || !ops.basis.base) return null;
    let base;
    try { base = normBase(JSON.parse(JSON.stringify(ops.basis.base))); } catch (e) { return null; }
    let arr;
    try { arr = ctx().chat; } catch (e) { arr = null; }
    if (!Array.isArray(arr)) arr = [];
    const end = Math.max(0, Math.min(upto == null ? arr.length : upto, arr.length));
    let used = 0;
    for (let i = 0; i < end; i++) {
      const msg = arr[i];
      if (!msg || msg.is_user) continue;
      const mk = weKey(msg);
      const p = ops.patches[mk];
      const dBatches = (ops.dirPatches && Array.isArray(ops.dirPatches[mk])) ? ops.dirPatches[mk] : [];
      if (!p && !dBatches.length) continue;
      let layerUsed = false;
      const runLines = () => {
        if (!p || !Array.isArray(p.lines) || !p.lines.length) return;
        const list = p.lines.map((raw, j) => {
          const op = weParseLine(raw);
          if (op && Array.isArray(p.idxs) && p.idxs[j] != null) op.idx = p.idxs[j];
          return op;
        }).filter(Boolean);
        if (!list.length) return;
        /* 走与当初完全相同的解析与校验；manual 让它不受"本轮额度"影响（重放不是新生效），
         * dry 拦住落盘/回收站/反馈箱这些副作用。
         * v5.2.0：副 API 管理员楼层补丁必须按 MGR_MAX_OPS（30 行/30 条新增）重放 ——
         * 否则超过 12 行的部分会在重放时被截掉 → 重放结果与当前设定不一致（删后楼层补丁/外部改写守卫全乱）。 */
        const ro = { manual: true, base: base, dry: true, noFx: true, silent: true, replay: true, layerKey: mk };
        if (p.src === 'sub') { ro.maxOps = MGR_MAX_OPS; ro.maxNew = MGR_MAX_OPS; }
        weApply(list, ro);
        layerUsed = true;
      };
      const runDirs = () => {
        if (!dBatches.length) return;
        weApplyDirBatches(base, dBatches);
        layerUsed = true;
      };
      if (p && p.dirsFirst) { runDirs(); runLines(); } else { runLines(); runDirs(); }
      if (layerUsed) used++;
    }
    /* v5.1.0：重放顺序 = 基线 → 楼层补丁 → 自动整理批次（只改关系边与触发词）。
     * 整理批次存的是 before/after 快照，按序套用即可；条目/边对不上就跳过（不抛错）。 */
    try {
      for (const b of (Array.isArray(ops.org) ? ops.org : [])) orgApplyBatch(base, b);
    } catch (e) {}
    return { base: normBase(base), used: used };
  }

  /* 键序无关的序列化：只用来比较两份设定是否**语义相同**。
   * 直接 JSON.stringify 会因对象键的插入顺序不同而误判"内容变了"。 */
  function weStable(v) {
    const walk = (x) => {
      if (Array.isArray(x)) return x.map(walk);
      if (x && typeof x === 'object') {
        const o = {};
        for (const k of Object.keys(x).sort()) o[k] = walk(x[k]);
        return o;
      }
      return x;
    };
    try { return JSON.stringify(walk(v)); } catch (e) { return ''; }
  }

  /* 外部写入守卫（v1.9.0）。
   * 重放的前提是"元数据里的设定 = 基线与补丁算出来的结果"。一旦有人绕过 writeBase
   * 直接改 chatMetadata（别的脚本、手动改聊天文件、桌面编辑器的导入），这个前提就破了 ——
   * 继续重放会把外面刚写进来的内容冲掉。
   * 所以先比一次：不一致 → 以**元数据当前内容**为新基线。代价是这份设定的历史楼层不可回退，
   * 但那比"把用户刚改的东西抹掉"轻得多。 */
  function weAdoptExternal(o, idx) {
    if (!o || !o.basis) return false;
    const st = weRebuild(idx, o);
    if (!st) return false;
    let cur = null;
    try { cur = normBase(readBase()); } catch (e) { return false; }
    if (weStable(st.base) === weStable(cur)) return false;
    orgSealOps(o);     // v5.1.0：当前内容成新基线（已含整理结果）→ 封存活跃整理批次，别再重放二次套用
    o.basis = { base: cur, at: Date.now(), n: chatLen() };
    o.patches = {};
    o.dirPatches = {};
    /* v5.1.0：以前这里只改内存里的 o 就返回 —— 本轮 `body == null` 时 consumeWorldEdit 直接 return，
     * 新基线（与封存的 orgLog）没落盘，下次读到的还是旧基线。这里当场写回。 */
    try { writeOps(o); } catch (e) {}
    log('检测到元数据被外部改写 → 以当前内容为新基线（更早楼层不再可回退）');
    return true;
  }

  function weCommit(st) {
    if (!st) return false;
    WE_AI_WRITING = true;
    try { writeBase(st.base); } finally { WE_AI_WRITING = false; }
    return true;
  }

  /* 删楼 / 编辑消息之后把设定同步回去（v1.9.0）。
   * 做法只有一件事：按**现存楼层**重放。
   *   · 删掉一层 → 该层的 patch 键已经不在 chat 里 → 自然跳过 → 状态退回上一层；
   *   · 删掉几轮 → 同上，一次重放到新的最后一层；
   *   · 编辑一层 → 内容哈希变了 → 旧 patch 失效、新内容若带区块由 consumeWorldEdit 重新记录。
   * 顺手清掉失效 patch，免得聊天文件里长期躺着一堆用不上的键。 */
  function rebuildFromChat() {
    try {
      if (isLegacyChat()) return false;      // 旧结构只读：不重放、不写
      fbPruneDeadFloors();                   // v5.3.4：楼层被删 / 编辑 / swipe → 清掉该楼层留下的全部/提问反馈
      try { storyPruneDeadEvents(); } catch (e) {}   // v6.0.0 P4：同样按楼层 mkey 清掉该层记的事件流水
      const o = readOps();
      if (!o.basis) return false;
      let arr = [];
      try { arr = ctx().chat || []; } catch (e) { arr = []; }
      const alive = {};
      for (const msg of arr) { if (msg && !msg.is_user) alive[weKey(msg)] = 1; }
      let dropped = 0;
      for (const k of Object.keys(o.patches)) {
        if (!alive[k]) { delete o.patches[k]; dropped++; }
      }
      for (const k of Object.keys(o.dirPatches || {})) {
        if (!alive[k]) { delete o.dirPatches[k]; dropped++; }
      }
      /* v5.3.4：最近一次变更记录指向的楼层已不在（被删 / 编辑 / swipe 换掉）→ 清掉，
       * 否则「最近 AI 设定变更」在没有存活补丁时会退回显示这层已被回退的旧变化。 */
      let lastDead = false;
      if (o.last && Array.isArray(o.last.lines) && o.last.lines.length) {
        if (o.last.key) { if (!alive[String(o.last.key)]) lastDead = true; }
        else if (o.last.fp) {
          const ok = arr.some((msg, i) => msg && !msg.is_user && weFp(msg, i) === String(o.last.fp));
          if (!ok) lastDead = true;
        }
        if (lastDead) o.last = null;
      }
      const st = weRebuild(arr.length, o);
      if (!st) return false;
      if (st.used || dropped || lastDead) { weCommit(st); writeOps(o); }
      return true;
    } catch (e) { warn('按楼层重建设定失败', e); return false; }
  }

  /* v6.5.0：非末楼被编辑 → 重扫该楼 <world_edit> 生成补丁（无区块 / 全被挡则旧补丁保持清除态）。 */
  function rescanFloorEdit(idx) {
    try {
      const arr = ctx().chat || [];
      const m = arr[idx];
      if (!m || m.is_user || isLegacyChat() || mgrIsSub()) return false;
      const o = readOps();
      if (!o.basis) return false;
      const key = weKey(m);
      if (o.patches[key]) return false;
      const body = weExtract(m.mes);
      if (body == null) return false;
      const st = weRebuild(idx, o);
      if (!st) return false;
      const work = normBase(JSON.parse(JSON.stringify(st.base)));
      const ops = [];
      let opIdx = 0;
      for (const ln of String(body || '').split(/\r?\n/)) {
        const one = weParseLine(ln);
        if (!one) continue;
        one.idx = opIdx++;
        ops.push(one);
      }
      if (!ops.length) return false;
      const r = weApply(ops, { allowAdd: goalActive(), manual: true, base: work, dry: true, noFx: true, silent: true, layerKey: key, floor: idx + 1, fbMkey: key });
      const lines = r.done.map((x) => x.raw).filter(Boolean);
      const idxs = r.done.map((x) => x.idx);
      if (!lines.length) return false;
      o.patches[key] = { fp: weFp(m, idx), lines: lines, idxs: idxs, at: Date.now() };
      writeOps(o);
      log('非末楼被编辑：已重扫该楼 <world_edit>（' + lines.length + ' 条）');
      return true;
    } catch (e) { return false; }
  }

  /* 入口：读最后一条 AI 消息里的区块并应用。
   * ⚠️ 只在**最后一条是 AI** 时动作：用户刚发完话、AI 还没回时不该动任何东西。 */
  function consumeWorldEdit() {
    let arr;
    try { arr = ctx().chat; } catch (e) { return; }
    if (!Array.isArray(arr) || !arr.length) return;
    const idx = arr.length - 1;
    const m = arr[idx];
    if (!m || m.is_user) return;
    if (isLegacyChat()) return;             // 旧结构只读：不解析、不反馈、不改数据
    if (mgrIsSub()) return;                 // v5.2.0 副 API 接管：主 AI 正文里的 <world_edit> 不解析（单一维护者）

    const body = weExtract(m.mes);
    const o = readOps();
    const key = weKey(m);
    if (o.basis && o.patches[key]) return;          // 这条消息已经处理过 → 幂等（先于外部写入守卫，免把本层误判为外部改写）
    /* 老聊天（v1 的单快照 / 从来没写过）→ 以**当前状态**为基线，从这一层起才可回退。
     * 不把历史改动补进来：v1 只存了一个 total 快照，还原不出逐层差异；
     * 强行重建会把已有设定算错 —— 宁可"从今往后可回退"。 */
    if (!o.basis) {
      o.basis = { base: normBase(readBase()), at: Date.now(), n: chatLen() };
      o.patches = {};
      o.dirPatches = {};
    } else {
      let handledRegen = false;
      const prevLastKey = (o.last && Number(o.last.mesId) === idx && o.last.key && String(o.last.key) !== key) ? String(o.last.key) : '';
      if (prevLastKey && o.patches && o.patches[prevLastKey]) {
        const alive = {};
        for (const mm of arr) if (mm && !mm.is_user) alive[weKey(mm)] = 1;
        if (!alive[prevLastKey]) {
          const stPre = weRebuild(idx, o);
          let curNow = null;
          try { curNow = normBase(readBase()); } catch (e) {}
          if (stPre && curNow && weStable(stPre.base) !== weStable(curNow)) {
            const stPrevBase = normBase(JSON.parse(JSON.stringify(stPre.base)));
            const pp = o.patches[prevLastKey];
            if (pp && Array.isArray(pp.lines) && pp.lines.length) {
              const pList = pp.lines.map((raw, j) => {
                const op = weParseLine(raw);
                if (op && Array.isArray(pp.idxs) && pp.idxs[j] != null) op.idx = pp.idxs[j];
                return op;
              }).filter(Boolean);
              if (pList.length) {
                const ro = { manual: true, base: stPrevBase, dry: true, noFx: true, silent: true, replay: true, layerKey: prevLastKey };
                if (pp.src === 'sub') { ro.maxOps = MGR_MAX_OPS; ro.maxNew = MGR_MAX_OPS; }
                weApply(pList, ro);
              }
            }
            const dp = (o.dirPatches && Array.isArray(o.dirPatches[prevLastKey])) ? o.dirPatches[prevLastKey] : [];
            if (dp.length) weApplyDirBatches(stPrevBase, dp);
            try { for (const b of (Array.isArray(o.org) ? o.org : [])) orgApplyBatch(stPrevBase, b); } catch (e) {}
            if (weStable(normBase(stPrevBase)) === weStable(curNow)) {
              delete o.patches[prevLastKey];
              if (o.dirPatches && o.dirPatches[prevLastKey]) delete o.dirPatches[prevLastKey];
              try { fbDropFloorKeys([prevLastKey]); } catch (e) {}
              try { storyDropFloorKeys([prevLastKey]); } catch (e) {}
              try { writeOps(o); } catch (e) {}
              handledRegen = true;
              log('检测到单卡重新生成（无 MESSAGE_SWIPED），已清除旧版补丁准备回滚');
            }
          }
        }
      }
      if (!handledRegen) weAdoptExternal(o, idx);
    }

    if (body == null) {
      /* 没有任何区块。**这里不能直接 return** —— 重新生成后 AI 没写区块是常见情形，
       * 此时必须把设定退回"上一层"的状态，否则上一轮的改动就永久留下了（v1.8.0 的缺陷）。 */
      const st = weRebuild(idx, o);
      let curNow = null;
      try { curNow = normBase(readBase()); } catch (e) {}
      if (st && curNow && weStable(st.base) !== weStable(curNow)) {
        weCommit(st);
        o.last = { mesId: idx, key: key, fp: weFp(m, idx), snap: '', at: Date.now(), n: 0, skipN: 0, raw: 0, patched: 0, lines: [] };
        writeOps(o);
        /* v6.5.0：不在引擎内 inject/rerender（钩子统一做一次），只返回是否有变更 */
        try { diagPush({ k: 'r', f: idx + 1, n: 0, ok: 0, sk: 0, ch: 1, rb: 2, d: [], s: [] }); } catch (e2) {}
        return true;
      }
      return false;
    }

    /* 先把状态重放到"本层之前"，再应用本层的新记录 —— 相当于旧的"先回滚再应用"，但不依赖快照。 */
    const st = weRebuild(idx, o) || { base: normBase(readBase()) };
    let curBeforeApply = null;
    try { curBeforeApply = normBase(readBase()); } catch (e) {}
    const ops = [];
    for (const ln of String(body == null ? '' : body).split(/\r?\n/)) {
      const one = weParseLine(ln);
      if (one) ops.push(one);
    }
    const r = ops.length
      ? weApply(ops, { allowAdd: goalActive(), base: st.base, dry: true, layerKey: key, floor: idx + 1, fbMkey: key })
      : { done: [], skip: [], changed: false };
    const nDone = r.done.length;
    const nSkip = r.skip.length;

    /* patch 只存**成功行原文**：
     *   · 存整块会把当初被挡下的行也带进去，重放时额度/分类状态变了可能"莫名其妙生效"；
     *   · 存全量快照则是一层十几 KB，删楼时还要逐层回滚 —— 那是 v1.8.0 的老路。
     * 成功行按原名重放是幂等的，体积也只有一个区块的量级。 */
    const lines = r.done.map((x) => x.raw).filter(Boolean);
    const idxs = r.done.map((x) => x.idx);
    if (lines.length) {
      o.patches[key] = { fp: weFp(m, idx), lines: lines, idxs: idxs, at: Date.now() };
    }
    const rolledBackDiff = !!(curBeforeApply && weStable(normBase(st.base)) !== weStable(curBeforeApply));
    if (r.changed || rolledBackDiff) weCommit(st);

    o.last = {
      mesId: idx, key: key, fp: weFp(m, idx), snap: '', at: Date.now(),
      n: nDone, skipN: nSkip, raw: ops.length, patched: lines.length,
      lines: lines,
    };
    writeOps(o);

    /* v4.0.7：写诊断日志（本轮读过什么、哪几行生效、哪几行被挡及原因） */
    try {
      if (ops.length || r.changed || rolledBackDiff || nSkip || (st && st.used)) {
        const briefs = [];
        for (const x of r.done) {
          const b = weFormatOpLabel(x.raw, x.title, x.updated).brief;
          if (b && briefs.indexOf(b) < 0) briefs.push(b);
        }
        diagPush({
          k: 'r', f: idx + 1, n: ops.length, ok: nDone, sk: nSkip, ch: (r.changed || rolledBackDiff) ? 1 : 0,
          rb: (st && st.used) ? 1 : (rolledBackDiff ? 2 : 0),
          d: briefs.slice(0, 6).map((x) => String(x).slice(0, 80)),
          s: r.skip.slice(0, 6).map((x) => ({ r: String(x.raw || '').slice(0, 90), w: String(x.why || '').slice(0, 140) })),
        });
      }
    } catch (e2) {}

    const didChange = !!(r.changed || rolledBackDiff);
    if (didChange) { /* v6.5.0：由调用钩子统一 inject/rerender */ }
    if (r.changed) {
      log('主 API 写入：设定 ' + r.done.length + ' 条 · 跳过 ' + nSkip
        + (st.used ? '（已重放到本层之前）' : ''));
      if (r.done.length) {
        const seenBrief = new Set();
        const briefs = [];
        for (const x of r.done) {
          const b = weFormatOpLabel(x.raw, x.title, x.updated).brief;
          if (b && !seenBrief.has(b)) { seenBrief.add(b); briefs.push(b); }
        }
        const summary = briefs.slice(0, 3).join('、') + (briefs.length > 3 ? ' 等' : '');
        toast('success', 'AI 已更新设定（' + r.done.length + ' 条）'
          + (summary ? ('：' + summary) : '')
          + (r.newCats && r.newCats.length ? ('（新建分类：' + r.newCats.join('、') + '）') : '')
          + (nSkip ? ('，' + nSkip + ' 条没生效（面板「反馈」页可查）') : ''));
      }
    } else if (nSkip) {
      log('主 API 写入全部未生效：' + r.skip.map((x) => x.why).join('；'));
      /* 全失败时**更要**说清楚：用户看到的只是「设定没变」，
       * 没有这一条就完全查不出是"AI 没写"还是"写了没通过校验"。 */
      toast('warning', 'AI 想记录 ' + nSkip + ' 条变化，但都被挡下了（原因见「反馈」页）');
    }
    /* 跳过的原因不能只活在 toast 里 —— 三秒后用户就只剩"怎么没生效"。
     * 无论本轮有没有生效项，逐条写进提问箱。 */
    for (const s of r.skip) {
      try {
        const fb = readFb();
        /* ⚠️ 直接 push，不能用 fbMerge：后者的语义是「本轮结果替换掉旧的 open 项」，
         * 用它逐条写会把上一条刚写进去的跳过原因冲掉（2026-12-02 踩过一次）。 */
        /* 同一行原文已经有一条 open 的失败记录 → 不重复堆（swipe 回滚再应用会撞上）。 */
        const dup = fb.items.some((x) => x && x.state === 'open'
          && x.title === '未生效的记录' && String(x.raw || '') === String(s.raw || ''));
        if (dup) continue;
        fb.items.push(fbNewItem({
          /* kind 用「挡」而不是「问」：它跟 AI 主动提问是两件事，
           * 混在一起会让人以为"AI 在问我这条要不要建"（2026-12-04 用户截图里就是这样）。 */
          kind: '挡', cat: '', title: '未生效的记录', raw: String(s.raw || ''),
          problem: s.why + ' ｜ 原文：' + String(s.raw || '').slice(0, 120), at: chatLen(),
          floor: idx + 1, mkey: key,
        }));
        writeFb({ v: 1, at: fb.at, runs: fb.runs, items: fb.items });
      } catch (e) {}
    }
    return didChange;
  }

  /* ---------- 8.10 命名模板库（存在 ST 全局，跨聊天共享） ----------
   * 解决的事：设定本来存在**聊天**里（chatMetadata.sjda_base），所以每开一个新聊天都是空的，
   * 要手动导入一次。模板库把「一份基准设定」存到 **ST 全局**，新聊天自动带上。
   *
   * 三条硬语义（缺一条这个功能就是坑）：
   *   ① **复制**，不是共享：套用/自动带入写进本聊天的是一份**深拷贝**。
   *      本聊天怎么改都不会影响模板，也不会影响别的聊天。
   *   ② **只在「本聊天完全没有设定」时**自动带入；已有内容一律不动（绝不覆盖用户在写的东西）。
   *   ③ 带入的是**默认模板**（用户显式指定的那一个），**不是「上一个聊天用过的」** ——
   *      否则某个聊天的特化改动会顺着「上次」扩散到以后所有新聊天，正是要避免的。
   *      想把某个聊天的改动固化进模板，必须显式点「把本聊天存为模板」。
   *
   * 存储通道（两条都是 ST 官方暴露的，见 public/scripts/st-context.js）：
   *   首选 accountStorage（账号级 KV，setItem 内部自动 saveSettingsDebounced 落盘）；
   *   退路 extensionSettings + saveSettingsDebounced()。
   * 两条都不在 → 功能降级为「不支持」，并如实告诉用户，不影响本聊天原有能力。
   */
  const TPL_KEY = 'sjda_templates';
  const TPL_VER = 2;                   // v2：模板可绑定一个用户（persona）
  const TPL_SKIP = 'sjda_noauto';      // 本聊天标记：不要再自动套用（写在聊天元数据里）
  const TPL_USED = 'sjda_tpl_used';    // 本聊天「是由哪个模板起的」记录（只用于提示条，不参与注入、不进导出）

  function globalStore() {
    const c = ctx();
    const as = c.accountStorage;
    if (as && typeof as.getItem === 'function' && typeof as.setItem === 'function') {
      return {
        kind: 'accountStorage',
        get(k) { try { return as.getItem(k); } catch (e) { return null; } },
        set(k, v) { try { as.setItem(k, v); return true; } catch (e) { return false; } },
      };
    }
    const es = c.extensionSettings;
    const save = c.saveSettingsDebounced;
    if (es && typeof es === 'object' && typeof save === 'function') {
      return {
        kind: 'extensionSettings',
        get(k) { try { const v = es[k]; return v == null ? null : String(v); } catch (e) { return null; } },
        set(k, v) { try { es[k] = String(v); save(); return true; } catch (e) { return false; } },
      };
    }
    return null;
  }

  /* 模板绑定的用户（v2.1）。两个字段都留：
   *   name   = 显示名（**主键**：用户看的就是它，改了名字也还是同一个人）
   *   avatar = ST 里 persona 的头像文件名（**只做兜底**：改名后靠它认回来）。
   * ⚠️ getContext() **不暴露** user_avatar，只能由 powerUserSettings.personas 反查；
   *    取不到也照常工作 —— 名字本来就能做主键，失去的只是改名后自动认回这一条。
   *    UI 里对没有头像的绑定会标「仅按名字认」，只是提示，不是故障。 */
  function tplNormPersona(p) {
    if (!p || typeof p !== 'object') return null;
    /* 兼容备份文件里的中文键（绑定用户: {名字, 头像}）—— 手写的备份也能认。 */
    const name = String(p.name != null ? p.name : (p.名字 != null ? p.名字 : '')).trim();
    const avatar = String(p.avatar != null ? p.avatar : (p.头像 != null ? p.头像 : '')).trim();
    if (!name && !avatar) return null;
    return { name: name, avatar: avatar };
  }
  function tplEmptyLib() { return { v: TPL_VER, def: '', list: [] }; }
  function tplNormLib(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const seen = new Set();      // 一个用户最多绑一个模板（v2.1）：先出现的那条留下，其余当没绑
    const list = (Array.isArray(src.list) ? src.list : []).map((t) => {
      if (!t || typeof t !== 'object') return null;
      const name = String(t.name == null ? '' : t.name).trim();
      if (!name) return null;
      const isV2 = !!(t.base && t.base.v === 2);
      let one;
      if (isV2) {
        one = { name: name, schema: 2, base: normBase(t.base), updatedAt: String(t.updatedAt == null ? '' : t.updatedAt) };
        const cm = normCatsMapE(t.cats);
        if (Object.keys(cm).length) one.cats = cm;
      } else {
        one = { name: name, base: t.base, updatedAt: String(t.updatedAt == null ? '' : t.updatedAt) };
      }
      const ps = tplNormPersona(t.persona);
      if (ps) {
        const keys = [];
        if (ps.avatar) keys.push('av:' + ps.avatar);
        if (ps.name) keys.push('nm:' + ps.name);
        if (!keys.some((k) => seen.has(k))) {
          keys.forEach((k) => seen.add(k));
          one.persona = ps;
        }
      }
      return one;
    }).filter(Boolean);
    // 默认模板必须真实存在，否则清掉 —— 免得指向一个不存在的名字，用户以为"设了默认却没生效"
    const def = list.some((t) => t.name === src.def) ? String(src.def) : '';
    return { v: TPL_VER, def: def, list: list };
  }
  /* 轻量读（v2.2.1）：只取「这个用户该用哪套」需要的东西（name / persona / def），
   * **不跑 normBase**。personaNotice 在每次 rerender 时都会判断一次 ——
   * 若每次把十几个模板的整套条目都归一化一遍，点一下面板就是几十毫秒白烧。
   * 拿不到（存储不可用 / JSON 坏）返回 null，调用方按"没有模板"处理。 */
  function tplPeekLib() {
    const st = globalStore();
    if (!st) return null;
    let raw = null;
    try { raw = st.get(TPL_KEY); } catch (e) { return null; }
    if (!raw) return { def: '', list: [] };
    try {
      const o = JSON.parse(String(raw));
      const list = (Array.isArray(o && o.list) ? o.list : []).map((t) => {
        const nm = String(t && t.name != null ? t.name : '').trim();
        return { name: nm, persona: tplNormPersona(t && t.persona), schema: (t && t.base && t.base.v === 2) ? 2 : 0 };
      }).filter((t) => t.name);
      const def = list.some((t) => t.name === (o && o.def)) ? String(o.def) : '';
      return { def: def, list: list };
    } catch (e) { return null; }
  }
  function tplFind(lib, name) {
    const want = String(name == null ? '' : name).trim();
    if (!want) return null;
    return ((lib && lib.list) || []).find((t) => t.name === want) || null;
  }
  // 同名即覆盖（用户点了确认之后才调用）
  function tplUpsert(lib, name, base, at, catsCfg) {
    const nm = String(name == null ? '' : name).trim();
    if (!nm) return null;
    const one = { name: nm, schema: 2, base: normBase(JSON.parse(JSON.stringify(base))), updatedAt: String(at == null ? '' : at) };
    const cm = normCatsMapE(catsCfg && catsCfg.cats ? catsCfg : {});
    if (Object.keys(cm).length) one.cats = cm;
    const hit = tplFind(lib, nm);
    if (hit) {
      hit.base = one.base; hit.updatedAt = one.updatedAt;
      if (one.cats) hit.cats = one.cats; else delete hit.cats;
      return hit;
    }
    lib.list.push(one);
    return one;
  }
  function tplRemove(lib, name) {
    const before = lib.list.length;
    lib.list = lib.list.filter((t) => t.name !== String(name == null ? '' : name).trim());
    if (lib.def === String(name == null ? '' : name).trim()) lib.def = '';
    return lib.list.length < before;
  }
  function tplLoadLib() {
    const st = globalStore();
    if (!st) return { lib: tplEmptyLib(), unavailable: true, kind: '' };
    let raw = null;
    try { raw = st.get(TPL_KEY); } catch (e) {}
    if (!raw) return { lib: tplEmptyLib(), unavailable: false, kind: st.kind };
    let o = null;
    try { o = JSON.parse(String(raw)); }
    catch (e) {
      // 只传消息不传 Error 对象：jsdom 之类的测试环境会把 Error 对象回显成"未捕获异常"堆栈，
      // 看起来像崩了（其实没有）。消息里已含出错位置，够定位。
      warn('模板库内容不是合法 JSON，已按空库处理（不影响本聊天的设定）：' + String((e && e.message) || e));
    }
    return { lib: tplNormLib(o), unavailable: false, kind: st.kind };
  }
  function tplSaveLib(lib) {
    const st = globalStore();
    if (!st) return false;
    return st.set(TPL_KEY, JSON.stringify(tplNormLib(lib)));
  }
  function tplNow() {
    const d = new Date();
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function tplSkipped() {
    try { return meta()[TPL_SKIP] === 1 || meta()[TPL_SKIP] === '1'; } catch (e) { return false; }
  }
  function tplSetSkip(v) {
    try { meta()[TPL_SKIP] = v ? 1 : 0; schedulePersist(); } catch (e) {}
  }

  /* ---------- 8.10.1 模板绑定用户（v2.1）----------
   * 目标：换 <user> 就换一套设定，于是 persona 里只留名字，主角的来历/关系全在模板条目里。
   *
   * 三条硬语义：
   *   ① **只在「本聊天一条设定都没有」时自动套用** —— 切 persona 是全局动作，
   *      不能据此断言"用户想换掉正在写的这份设定"。已有设定时只出提示条，点了才换。
   *   ② 匹配 **avatar 优先、名字兜底**；两样都没有 → 退回全局默认模板。
   *   ③ 一个用户最多绑一个模板；绑新的自动解绑旧的（不留两套互相打架的数据）。
   */
  function curPersona() {
    const c = ctx();
    const name = String(c.name1 == null ? '' : c.name1).trim();
    let avatar = '';
    try {
      const pu = c.powerUserSettings || c.power_user || {};
      const map = (pu && typeof pu === 'object') ? pu.personas : null;
      if (map && typeof map === 'object' && name) {
        /* ST 的结构是 { 头像文件名: 显示名 }，不是反过来 —— 见 power-user.js 的 fuzzySearchPersonas
         * （它用 power_user.personas[x] 当 name，x 是头像键）。 */
        for (const k of Object.keys(map)) {
          if (String(map[k] == null ? '' : map[k]).trim() === name) { avatar = String(k || ''); break; }
        }
      }
    } catch (e) {}
    return { name: name, avatar: avatar };
  }
  function personaHas(w) { return !!(w && (w.name || w.avatar)); }
  /* 找这个用户绑定的模板。**名字是主键、头像只做兜底**（2026-11-16 用户反馈后调整）。
   * 为什么不是头像优先：
   *   ① 用户看的是名字 —— 让他因为换了张图就失配，是反直觉的；
   *   ② ST 新建 persona 时会给每条生成唯一文件名（`<时间戳>-<名字>.png`，图 = 默认头像），
   *      所以不弄头像本来也不影响识别 —— 但那是实现细节，不该让用户为它负责；
   *   ③ 同名（两条模板绑了同名用户）在 tplNormLib 归一化时已被去重成一条，名字不会歧义。
   * 头像兜底保住的场景：用户把 persona **改名**了 → 名字失配，仍能靠头像认回来。 */
  function tplForPersona(lib, who) {
    const w = who || curPersona();
    /* v4.0.0：旧格式模板只读，不参与自动绑定 / 自动套用。 */
    const list = ((lib && lib.list) || []).filter((t) => t && t.schema === 2);
    if (w.name) {
      const hit = list.find((t) => t.persona && t.persona.name && t.persona.name === w.name);
      if (hit) return hit;
    }
    if (w.avatar) {
      const hit = list.find((t) => t.persona && t.persona.avatar && t.persona.avatar === w.avatar);
      if (hit) return hit;
    }
    return null;
  }
  /* 绑定 / 解绑。返回 { ok, msg } —— 文案由调用方拼（这里只管数据）。 */
  function tplBind(lib, name, who) {
    const w = who || curPersona();
    const t = tplFind(lib, name);
    if (!t) return { ok: false, msg: '找不到这个模板。' };
    if (t.schema !== 2) return { ok: false, msg: '旧格式模板只读（不可绑定）；请用桌面编辑器迁移。' };
    if (!personaHas(w)) return { ok: false, msg: '取不到当前用户（ST 没给 name1），无法绑定。' };
    let off = '';
    for (const x of lib.list) {
      if (x === t || !x.persona) continue;
      const same = (w.avatar && x.persona.avatar === w.avatar) || (w.name && x.persona.name === w.name);
      if (same) { off = x.name; delete x.persona; }
    }
    t.persona = { name: w.name, avatar: w.avatar };
    return { ok: true, msg: (off && off !== name) ? ('原《' + off + '》不再绑定这个用户。') : '' };
  }
  function tplUnbind(lib, name) {
    const t = tplFind(lib, name);
    if (!t || !t.persona) return false;
    delete t.persona;
    return true;
  }
  /* 本聊天"是由哪个模板起的"。**只给提示条用**：不参与注入、不进导出、不写进 base。
   * 没有这条记录也不会坏 —— 提示条会退化成"没记过用哪套，也照样提"。 */
  function tplUsedRead() {
    try {
      const raw = meta()[TPL_USED];
      const o = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null;
      if (!o || typeof o !== 'object') return null;
      const name = String(o.name == null ? '' : o.name).trim();
      if (!name) return null;
      /* at 已删（v2.2.1）：没有任何地方读它，少存一个字段就少一份会过期的信息。 */
      return {
        name: name,
        persona: String(o.persona == null ? '' : o.persona),
        avatar: String(o.avatar == null ? '' : o.avatar),
      };
    } catch (e) { return null; }
  }
  function tplUsedWrite(o) {
    try {
      const m = meta();
      if (!o) delete m[TPL_USED];
      else m[TPL_USED] = JSON.stringify({ name: o.name, persona: o.persona || '', avatar: o.avatar || '' });
      schedulePersist();
    } catch (e) {}
  }
  /* 提示条该不该出现。返回 null = 什么都不用说。
   * 条件：本聊天**已有设定** + 当前用户**绑了模板** + 本聊天不是用那套起的。
   * 为什么不做成"每轮提醒"：常驻提醒会变成噪声，用户会把真的提醒一起忽略（v2.0 反馈页同理）。 */
  function personaNotice() {
    const base = readBase();
    if (!(base.cats || []).length && !countItems(base)) return null;   // 空聊天交给自动套用
    const who = curPersona();
    if (!personaHas(who)) return null;
    const lib = tplPeekLib();
    if (!lib) return null;
    const want = tplForPersona(lib, who);
    if (!want) return null;
    const used = tplUsedRead();
    if (used && used.name === want.name) return null;                  // 本来就是这套，不吵
    return { tpl: want, who: who, used: used };
  }
  function personaNoticeHtml() {
    const n = personaNotice();
    if (!n) return '';
    const t = n.tpl;
    return '<div class="sjda-pnotice">'
      + '<div class="sjda-pnoticetext">当前用户是 <b>' + esc(n.who.name || '（无名）') + '</b>，绑定了模板《' + esc(t.name) + '》'
      + (n.used ? '；本聊天是用《' + esc(n.used.name) + '》起的' : '；本聊天还没记过用的哪套')
      + '。<b>切用户不会自动覆盖</b>这里的设定。</div>'
      + '<div class="sjda-pnoticeops">'
      + '<button class="sjda-mini" data-sjda-papply="' + esc(t.name) + '">换成《' + esc(t.name) + '》</button>'
      + '</div></div>';
  }
  function tplBindTap(name) {
    const r = tplLoadLib();
    if (r.unavailable) { toast('error', '全局存储不可用，改不了绑定。'); return; }
    const res = tplBind(r.lib, name, curPersona());
    if (!res.ok) { toast('warning', res.msg); return; }
    if (!tplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已把《' + name + '》绑定到当前用户。新聊天会自动用它。' + (res.msg ? ' ' + res.msg : ''));
    doTemplates();
  }
  function tplUnbindTap(name) {
    const r = tplLoadLib();
    if (r.unavailable) { toast('error', '全局存储不可用，改不了绑定。'); return; }
    if (!tplUnbind(r.lib, name)) { toast('warning', '这套模板没有绑定用户。'); return; }
    if (!tplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已解除《' + name + '》的用户绑定（新聊天改回用默认模板）。');
    doTemplates();
  }

  // 新聊天自动套用模板。返回 true 表示「确实套用了」。
  // v2.1：先看**当前用户绑定的模板**，没有再退回全局默认模板。
  function applyTemplateIfEmpty() {
    if (tplSkipped()) return false;
    /* ⚠️ v2.2.1：chat 还没载入时**绝不写**（PERSONA_CHANGED 可能在启动阶段就触发，
     * 那一刻 chatMetadata 还是空的 → 写进去就是一份没人认领的孤儿设定）。 */
    if (!chatReady()) return false;
    if (isLegacyChat()) return false;      // v4.0.7：旧结构聊天只读，绝不拿模板覆盖
    /* ② 只在完全没有设定时才动 —— v4 修复：normBase/emptyBase 恒带 8 个空分类，
     * 不能再判 cats.length（那样永远为真 → 模板从不自动套用）；只看有没有条目。 */
    const existing = readBase();
    if (countItems(existing)) return false;
    const r = tplLoadLib();
    if (r.unavailable) return false;
    const who = curPersona();
    let t = tplForPersona(r.lib, who);
    let why = t ? ('用户「' + (who.name || '无名') + '」绑定的') : '';
    if (!t && r.lib.def) { t = tplFind(r.lib, r.lib.def); why = '默认的'; }
    if (!t) return false;
    if (!(t.base && t.base.v === 2)) { log('跳过旧格式模板《' + t.name + '》：只读，不可套用（请用桌面编辑器迁移）'); return false; }
    writeBase(JSON.parse(JSON.stringify(t.base)));   // ① 深拷贝：本聊天拿到的是副本
    writeCatsCfg({ v: 1, cats: t.cats || {} });
    applyCatsRuntime();
    tplUsedWrite({ name: t.name, persona: who.name, avatar: who.avatar });   // 只给提示条用
    log('已按' + why + '设定模板《' + t.name + '》初始化本聊天（副本；本聊天的改动不会回写模板）');
    try { toast('info', '已按' + why + '设定模板《' + t.name + '》初始化本聊天。本聊天的修改不会影响模板。'); } catch (e) {}
    return true;
  }

  function doTemplates() {
    const r = tplLoadLib();
    if (r.unavailable) {
      openSheet({
        title: '设定模板',
        body: '<div>当前 ST 版本没有向扩展暴露全局存储（<b>accountStorage</b> 与 <b>extensionSettings</b> 都取不到），'
          + '所以模板库暂时用不了。设定本身不受影响，仍可用「导出 / 导入」在两个聊天之间搬。</div>',
        foot: '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">关闭</button>',
      });
      return;
    }
    const ri = itplLoadLib();          // 条目模板库（同一通道；不可用时下面那块给一句说明）
    const lib = r.lib;
    const base = readBase();
    const who = curPersona();
    const rows = lib.list.map((t) => {
      if (t.schema !== 2) {
        return '<div class="sjda-tplrow sjda-tplold">'
          + '<div class="sjda-tplhead"><span class="sjda-tplname">' + esc(t.name) + '</span>'
          + '<span class="sjda-tplmeta">旧格式 · 不可修改</span></div>'
          + '<div class="sjda-tplmeta">版本 1 的模板：只读，不可套用 / 绑定 / 改名；请导出后用桌面编辑器迁移成版本 2。</div>'
          + '<div class="sjda-tplops">'
          + '<button class="sjda-mini" data-sjda-tploldexp="' + esc(t.name) + '">导出</button>'
          + '<button class="sjda-mini sjda-mini-danger" data-sjda-tpldel="' + esc(t.name) + '">删除</button>'
          + '</div></div>';
      }
      const isDef = t.name === lib.def;
      /* 绑定状态（v2.1）。三态必须分得清，否则用户不知道点下去会发生什么：
       *   未绑定 → 「绑定到当前用户」；绑的是当前用户 → 「解除绑定」；绑的是别人 → 「改绑到当前用户」。 */
      const mine = !!(t.persona && ((who.avatar && t.persona.avatar === who.avatar) || (who.name && t.persona.name === who.name)));
      const psTxt = t.persona
        ? ('用户：' + esc(t.persona.name || '（无名）') + (t.persona.avatar ? '' : '（仅按名字认）'))
        : '用户：未绑定';
      const bindAttr = mine ? ('data-sjda-tplunbind="' + esc(t.name) + '"') : ('data-sjda-tplbind="' + esc(t.name) + '"');
      const bindTxt = mine ? '解除绑定'
        : (t.persona ? '改绑到「' + (who.name || '当前用户') + '」' : '绑定到当前用户' + (who.name ? '「' + who.name + '」' : ''));
      return '<div class="sjda-tplrow">'
        + '<div class="sjda-tplhead"><span class="sjda-tplname">' + (isDef ? '★ ' : '') + esc(t.name) + '</span>'
        + '<span class="sjda-tplmeta">' + ((t.base.cats || []).length) + ' 类 · ' + countItems(t.base) + ' 条'
        + (t.updatedAt ? ' · ' + esc(t.updatedAt) : '') + '</span></div>'
        + '<div class="sjda-tplmeta">' + psTxt + '</div>'
        + '<div class="sjda-tplops">'
        + '<button class="sjda-mini" data-sjda-tpluse="' + esc(t.name) + '">套用到本聊天</button>'
        + '<button class="sjda-mini" data-sjda-tplreplace="' + esc(t.name) + '" title="把本聊天当前的设定整体写回这套模板（名称与用户绑定不变）">用本聊天替换</button>'
        + '<button class="sjda-mini" ' + bindAttr + '>' + esc(bindTxt) + '</button>'
        + '<button class="sjda-mini" data-sjda-tpldef="' + esc(t.name) + '">' + (isDef ? '取消默认' : '设为新聊天默认') + '</button>'
        + '<button class="sjda-mini" data-sjda-tplren="' + esc(t.name) + '">改名</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-tpldel="' + esc(t.name) + '">删除</button>'
        + '</div></div>';
    }).join('');
    /* 条目模板行（v2.2）：不显示"用户/默认"，因为它两样都不参与 —— 少两行比多两行好读。 */
    const irows = (ri.lib.list || []).map((t) => {
      if (t.schema !== 2) {
        return '<div class="sjda-tplrow sjda-tplold">'
          + '<div class="sjda-tplhead"><span class="sjda-tplname">' + esc(t.name) + '</span>'
          + '<span class="sjda-tplmeta">旧格式 · 不可修改</span></div>'
          + '<div class="sjda-tplops">'
          + '<button class="sjda-mini" data-sjda-itploldexp="' + esc(t.name) + '">导出</button>'
          + '<button class="sjda-mini sjda-mini-danger" data-sjda-itpldel="' + esc(t.name) + '">删除</button>'
          + '</div></div>';
      }
      const cats = ((t.base && t.base.cats) || []).map((c) => String(c.name || '').trim()).filter(Boolean);
      const catTxt = cats.length ? (cats.slice(0, 3).join('、') + (cats.length > 3 ? '…' : '')) : '';
      return '<div class="sjda-tplrow">'
        + '<div class="sjda-tplhead"><span class="sjda-tplname">' + esc(t.name) + '</span>'
        + '<span class="sjda-tplmeta">' + countItems(t.base) + ' 条'
        + (catTxt ? ' · ' + esc(catTxt) : '')
        + (t.updatedAt ? ' · ' + esc(t.updatedAt) : '') + '</span></div>'
        + '<div class="sjda-tplops">'
        + '<button class="sjda-mini" data-sjda-itpluse="' + esc(t.name) + '">导入…</button>'
        + '<button class="sjda-mini" data-sjda-itplren="' + esc(t.name) + '">改名</button>'
        + '<button class="sjda-mini sjda-mini-danger" data-sjda-itpldel="' + esc(t.name) + '">删除</button>'
        + '</div></div>';
    }).join('');
    const itplBlock = ri.unavailable
      ? '<div class="sjda-sheetnote">全局存储不可用，条目模板读不出来。</div>'
      : ('<div class="sjda-tplgroup">条目模板<span>片段 · 手动导入 · 只合并不覆盖</span></div>'
        + '<div class="sjda-tplbtns"><button class="sjda-btn" data-sjda-itplnew="1">从本聊天挑条目…</button></div>'
        + (irows || '<div class="sjda-sheetnote">还没有条目模板。用上面的按钮挑几条打包，之后可以在任何聊天里挑着导入。</div>'));
    openSheet({
      title: '设定模板',
      body: '<div>模板存在 <b>ST 全局</b>，分两种：</div>'
        + '<div><b>基础模板</b> = 整套设定。绑到某个<b>用户</b>后，<b>新聊天</b>自动带入（先看绑定、再看默认）；'
        + '套用时<b>整体替换</b>（套前自动存快照，可换回）。带入的永远是<b>副本</b> —— 本聊天里怎么改，都<b>不会</b>回写模板。</div>'
        + '<div><b>条目模板</b> = 若干条目的片段。<b>只合并、不覆盖</b>：同分类已有同名条目会跳过并报数，分类不存在就新建。'
        + '不绑用户、不参与自动带入。</div>'
        + '<div class="sjda-sheetnote">本聊天当前：' + ((base.cats || []).length) + ' 个分类 · ' + countItems(base) + ' 条'
        + ' ｜ 当前用户：' + (personaHas(who) ? esc(who.name || '（无名）') + (who.avatar ? '' : '（仅名字）') : '取不到')
        + ' ｜ 存储通道：' + esc(r.kind) + '</div>'
        + '<div class="sjda-tplgroup">基础模板<span>整套设定 · 绑用户 · 新聊天自动带入</span></div>'
        + '<div class="sjda-tplbtns">'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-tplsave="1">存为基础模板…</button>'
        + '<button class="sjda-btn" data-sjda-tplnew="1" title="只把勾中的条目存成基础模板（套用时仍是整体替换）">挑条目存…</button>'
        + '<button class="sjda-btn" data-sjda-tplskip="1">' + (tplSkipped() ? '恢复自动套用' : '本聊天别再自动套用') + '</button>'
        + '</div>'
        + (rows || '<div class="sjda-sheetnote">还没有基础模板。先在某个聊天里写好整套设定（或导入一份 .json），再点上面的按钮。</div>')
        + itplBlock,
      foot: '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">关闭</button>',
    });
  }

  function tplStoreCurrent() {
    const w = hostWin();
    const base = readBase();
    /* v6.5.0：只有玩家条目也允许存为模板（仅玩家模板） */
    if (!countItems(base) && !playerOf(base)) { toast('warning', '本聊天还没有设定，没什么可存的。'); return; }
    const r = tplLoadLib();
    if (r.unavailable) { toast('error', '当前 ST 版本不支持全局存储，无法保存模板。'); return; }
    const guess = '模板 ' + tplNow();
    openPromptSheet({
      title: '存为模板',
      label: '模板名称',
      value: guess,
      okText: '保存',
      onOk: (name) => {
        const nm = String(name == null ? '' : name).trim();
        if (!nm) return '名称不能为空。';
        return () => {
          const w = hostWin();
          const r2 = tplLoadLib();
          if (r2.unavailable) { toast('error', '当前 ST 版本不支持全局存储，无法保存模板。'); return; }
          const lib = r2.lib;
          const base2 = readBase();
          const hit = tplFind(lib, nm);
          if (hit && w.confirm && !w.confirm('已有同名模板「' + nm + '」（' + countItems(hit.base) + ' 条）。用本聊天当前设定覆盖它？')) return;
          tplUpsert(lib, nm, base2, tplNow(), readCatsCfg());
          /* v2.1：**当前用户还没绑任何模板时**顺手绑上。
           * 为什么不问一句：这一步几乎总是用户想要的（他刚在这套设定里写完了自己的人设），
           * 多问一次就是一次打断。已经有绑定则绝不改 —— 覆盖绑定比不绑更糟。 */
          let autoBind = '';
          const who = curPersona();
          if (personaHas(who) && !tplForPersona(lib, who)) {
            const br = tplBind(lib, nm, who);
            if (br.ok) autoBind = ' 已顺带绑定到当前用户「' + (who.name || '无名') + '」（可在上面解除）。';
          }
          if (!tplSaveLib(lib)) { toast('error', '保存模板失败（全局存储写入被拒绝）。'); return; }
          toast('success', '已存为模板《' + nm + '》' + (hit ? '（覆盖了旧的）' : '') + '。' + autoBind);
          doTemplates();
        };
      },
    });
  }
  function tplUse(name) {
    const w = hostWin();
    const r = tplLoadLib();
    const t = tplFind(r.lib, name);
    if (!t) { toast('warning', '找不到这个模板。'); return; }
    if (t.schema !== 2) { toast('warning', '这是旧格式模板（只读，不可套用）。请用「模板备份」导出，再用桌面编辑器迁移成版本 2。'); return; }
    const cur = countItems(readBase());
    if (w.confirm && !w.confirm('把模板《' + name + '》（' + countItems(t.base) + ' 条）套用到本聊天？\n'
      + (cur ? '本聊天当前的 ' + cur + ' 条设定会被整体替换（模板本身不受影响）。\n'
        + '当前的设定会先存一份到「最近删除」，之后可以整体换回来。\n' : '')
      + '模板不会被改动。')) return;
    UI.catId = null; UI.itemId = null; UI.mode = 'read';
    const snapped = pushSnapshot('套用模板《' + name + '》前的设定');   // ← 必须在 writeBase 之前
    writeBase(JSON.parse(JSON.stringify(t.base)));    // 又一处深拷贝：套用 = 复制一份
    writeCatsCfg({ v: 1, cats: t.cats || {} });
    applyCatsRuntime();
    const who = curPersona();
    tplUsedWrite({ name: name, persona: who.name, avatar: who.avatar });   // 记下来，提示条才不会一直催
    inject(); closeSheet(); rerender();
    toast('success', '已套用模板《' + name + '》。之后在本聊天的修改不会影响模板。'
      + (snapped ? '原来的设定已存进「最近删除」，可以换回来。' : ''));
  }
  /* 用本聊天当前的设定整体替换模板内容（v2.4）。
   * 只换 base 与时间戳：**名称与 persona 绑定都保留** —— 换内容不该顺手把"这套是给谁用的"弄丢。
   * 这是模板侧唯一的"覆盖写入"，没有撤销；所以确认框把后果写全。 */
  function tplReplaceFromChat(name) {
    const w = hostWin();
    const r = tplLoadLib();
    const t = tplFind(r.lib, name);
    if (!t) { toast('warning', '找不到这个模板。'); return; }
    if (t.schema !== 2) { toast('warning', '旧格式模板只读（不可修改）；请用桌面编辑器迁移。'); return; }
    const base = readBase();
    const n = countItems(base);
    if (!n && !playerOf(base)) { toast('warning', '本聊天还没有设定，不能用空的去替换模板。'); return; }
    if (w.confirm && !w.confirm('把《' + name + '》的内容整体替换为本聊天当前的 ' + n + ' 条设定？\n'
      + '模板名称与它绑定的用户不变；本聊天不受影响。\n'
      + '⚠️ 模板里原来的 ' + countItems(t.base) + ' 条内容会被覆盖，且无法撤销。')) return;
    tplUpsert(r.lib, name, base, tplNow(), readCatsCfg());
    if (!tplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已用本聊天替换《' + name + '》的内容（' + n + ' 条；名称与绑定不变）。');
    doTemplates();
  }
  function tplToggleDefault(name) {
    const r = tplLoadLib();
    const tt = tplFind(r.lib, name);
    if (!tt) return;
    if (tt.schema !== 2) { toast('warning', '旧格式模板只读（不可设为默认）；请用桌面编辑器迁移。'); return; }
    r.lib.def = (r.lib.def === name) ? '' : name;
    if (!tplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', r.lib.def
      ? '已把《' + name + '》设为新聊天默认模板（只对没绑定模板的用户生效）。'
      : '已取消默认模板（没绑定模板的用户，新聊天会回到空骨架）。');
    doTemplates();
  }
  function tplRename(name) {
    const r = tplLoadLib();
    const t = tplFind(r.lib, name);
    if (!t) return;
    if (t.schema !== 2) { toast('warning', '旧格式模板只读（不可改名）；请用桌面编辑器迁移。'); return; }
    openPromptSheet({
      title: '模板改名',
      label: '新名称',
      value: name,
      okText: '改名',
      onOk: (to) => {
        const nm = String(to == null ? '' : to).trim();
        if (!nm || nm === name) return () => {};
        if (tplFind(tplLoadLib().lib, nm)) return '已有同名模板「' + nm + '」。';
        return () => {
          const r2 = tplLoadLib();
          const t2 = tplFind(r2.lib, name);
          if (!t2) return;
          t2.name = nm;
          if (r2.lib.def === name) r2.lib.def = nm;
          if (!tplSaveLib(r2.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
          toast('success', '模板已改名为《' + nm + '》。');
          doTemplates();
        };
      },
    });
  }
  function tplDelete(name) {
    const w = hostWin();
    const r = tplLoadLib();
    const t = tplFind(r.lib, name);
    if (!t) return;
    if (w.confirm && !w.confirm('删除模板《' + name + '》？\n（只删模板，不影响任何聊天的设定；'
      + '若它绑着某个用户，那个用户之后的新聊天会改用默认模板）')) return;
    tplRemove(r.lib, name);
    if (!tplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已删除模板《' + name + '》。');
    doTemplates();
  }
  function tplToggleSkip() {
    const on = tplSkipped();
    tplSetSkip(!on);
    toast('success', on ? '本聊天已恢复「自动套用模板」。' : '本聊天不会再自动套用模板了。');
    doTemplates();
  }

  /* ---------- 8.10.2 条目模板（v2.2）----------
   * 与**基础模板**的分工（写死在这里，免得两个概念越用越混）：
   *   基础模板 = 整套设定 · 绑用户 · 新聊天自动带入 · 套用时**整体替换**（有快照可换回）
   *   条目模板 = 若干条目的**片段** · 不绑用户 · 不参与自动带入 · 只**合并**进当前设定
   *
   * 为什么另开一个库（ITPL_KEY）而不是给模板加 kind 字段：
   *   ① 基础模板要绑 persona / 有 def，片段两样都不该有 —— 混在一条 list 里，
   *      "一个用户最多一套"的归一逻辑就得同时理解两种东西；
   *   ② 两者**同名不该互相干扰**（《云港》既是基础模板、又有一份同名片段，很正常）；
   *   ③ 旧库不用迁移，回滚 v2.1 也不会撞结构。
   *
   * 三条硬语义：
   *   ① **只合并不覆盖**：同分类同标题已存在 → 跳过并报数，绝不改动已有条目（用户拍板）；
   *   ② 分类按**名字**认：没有就新建，同名分类直接用现成的；
   *   ③ 进来时**换新 id**、并**丢掉 rel** —— 关系指向的 id 只在本设定内有意义，
   *      原样搬过去就是"对方已删除"的孤儿（宁可少一条关系，不留坏数据）。
   */
  const ITPL_KEY = 'sjda_itemtpls';
  const ITPL_VER = 1;

  function itplEmptyLib() { return { v: ITPL_VER, list: [] }; }
  function itplNormLib(o) {
    const src = (o && typeof o === 'object') ? o : {};
    const seen = new Set();
    const list = [];
    for (const t of (Array.isArray(src.list) ? src.list : [])) {
      if (!t || typeof t !== 'object') continue;
      const name = String(t.name == null ? '' : t.name).trim();
      if (!name || seen.has(name)) continue;
      const isV2 = !!(t.base && t.base.v === 2);
      if (isV2) {
        const base = normBase(t.base);
        if (!countItems(base)) continue;      // 0 条的片段没有意义，读的时候就不留
        seen.add(name);
        list.push({ name: name, schema: 2, base: base, updatedAt: String(t.updatedAt == null ? '' : t.updatedAt) });
      } else {
        seen.add(name);
        list.push({ name: name, base: t.base, updatedAt: String(t.updatedAt == null ? '' : t.updatedAt) });   // 旧格式：只读保留
      }
    }
    return { v: ITPL_VER, list: list };
  }
  function itplLoadLib() {
    const st = globalStore();
    if (!st) return { lib: itplEmptyLib(), unavailable: true, kind: '' };
    let raw = null;
    try { raw = st.get(ITPL_KEY); } catch (e) {}
    if (!raw) return { lib: itplEmptyLib(), unavailable: false, kind: st.kind };
    let o = null;
    try { o = JSON.parse(String(raw)); }
    catch (e) { warn('条目模板库不是合法 JSON，已按空库处理（不影响设定）：' + String((e && e.message) || e)); }
    return { lib: itplNormLib(o), unavailable: false, kind: st.kind };
  }
  function itplSaveLib(lib) {
    const st = globalStore();
    if (!st) return false;
    return st.set(ITPL_KEY, JSON.stringify(itplNormLib(lib)));
  }

  /* ---------- 模板备份（v2.8）：两个库整体导出 / 导入 ----------
   * 为什么需要它：模板存在 ST 全局存储里，换设备 / 重装 / 清理浏览器数据就没了；
   * 而"重做一个角色的整套世界观"成本很高。
   *
   * 格式刻意做成**和「导出设定」同一套便携格式**（中文键、关系按名字写）：
   *   ① 用户能看懂、能手改；② 备份文件里的每套模板，内容本身就是一个合法的设定文件，
   *   想单独用哪套，把它的「设定」原样粘到「导入设定」里也能用。
   * 不含心气：心气存本聊天元数据，不属于世界观底色（模板只装"世界是什么样"）。
   *
   * 绑定用户会一起导出（名字 + 头像文件名）。导进别的环境后名字对不上，
   * 到模板列表里点「改绑」即可 —— 这也是用户说的"导入后重新绑定人物就行"。 */
  /* 模板里的「设定」也要写成便携格式（这样每套模板单独拿去「导入设定」也能用）。
   * 为什么不复用 exportText：它在 test-drift 的 SHARED 名单里、必须与桌面端逐字相同，
   * 给它加参数会牵动那条守卫；而这里只需要"结构相同、但更窄"的一套映射，单独写清楚更安全。 */
  function tplPortableOf(base) {
    const p = portableOfBase(normBase(JSON.parse(JSON.stringify(base || {}))));
    const out = { 分类: p.分类, 关系: p.关系 };
    if (p.玩家) out.玩家 = p.玩家;      // v5.0.0：玩家随基础模板保存 / 复用
    return out;
  }
  /* 旧版（版本 1）便携格式 → 内部 v1 结构（旧模板只读保留 / 导出用） */
  function legacyBaseFromPortable(p) {
    const cats = [];
    for (const c of (Array.isArray(p && p.分类) ? p.分类 : [])) {
      const name = String((c && (c.名称 != null ? c.名称 : c.name)) || '').trim();
      if (!name) continue;
      const items = [];
      for (const it of (Array.isArray(c && c.条目) ? c.条目 : [])) {
        const title = String((it && (it.标题 != null ? it.标题 : it.title)) || '');
        const body = String((it && (it.内容 != null ? it.内容 : it.body)) || '');
        if (!title && !body) continue;
        const o = { id: newId(), title: title, body: body };
        if (it.停用 === true) o.on = false;
        if (it.触发词 != null) { const tr = normTriggerList(it.触发词); if (tr.length) o.trigger = tr; }
        if (it.粘性 != null && it.粘性 !== '') { const st = Math.floor(Number(it.粘性)); if (Number.isFinite(st) && st >= 0) o.sticky = Math.min(st, 9); }
        if (it.跟随 === true) o.follow = true;
        items.push(o);
      }
      cats.push({ id: newId(), name: name, items: items });
    }
    return { v: 1, cats: cats };
  }
  /* 导出单个旧模板（版本 1 便携格式）。
   * v4.0.10（用户反馈「旧模板只能复制？超过字数怎么办？必须能直接导出」）：
   *   点「导出」直接触发下载 .json 文件（长内容不受剪贴板 / 文本框限制）；
   *   同时保留浮层：显示字节数 + 全文，提供「保存为文件」「复制全文」「关闭」——
   *   个别 WebView 拦截下载时仍可重试保存或复制全文（textarea 全文不截断）。 */
  function tplOldExport(lib, name) {
    const t = tplFind(lib, name);
    if (!t) return;
    const text = exportTextLegacy(t.base);
    const safe = String(name == null ? '' : name).replace(/[\\/:*?"<>|\r\n\t]+/g, '_').trim().slice(0, 40) || '模板';
    const fname = '世界基底-自动-旧模板-' + safe + '-v1-' + stamp() + '.json';
    sheetSaveName = fname;
    const ok = saveTextFile(fname, text);
    toast(ok ? 'success' : 'warning', ok
      ? ('已触发下载：' + fname)
      : '浏览器没有触发下载 —— 请点「保存为文件」重试，或「复制全文」');
    openSheet({
      title: '导出旧模板（版本 1）',
      body: '<div class="sjda-sheetnote">旧格式模板的原始数据（版本 1，' + byteLen(text) + ' 字节，<b>' + esc(name) + '</b>）。'
        + (ok ? '已直接触发下载：<b>' + esc(fname) + '</b>；若浏览器没有弹出保存框，点下面「保存为文件」再试一次。'
              : '<span class="sjda-sheetbad">浏览器没有触发下载</span> —— 点下面「保存为文件」重试，或「复制全文」另存。')
        + '请用<b>桌面编辑器</b>迁移成版本 2 后再导入。</div>'
        + '<textarea class="sjda-sheetarea" data-sjda-exporttext="1" readonly>' + esc(text) + '</textarea>',
      foot: '<button class="sjda-btn" data-sjda-sheetcopy="1">复制全文</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetsave="1" title="部分设备不允许下载；失败就用复制全文">保存为文件</button>'
        + '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>',
    });
  }
  function _OLD_TPL_PORTABLE_ANCHOR() {
    return {
      版本: 1,
      分类: (base.cats || []).map((c) => ({
        名称: c.name,
        条目: (c.items || []).map((it) => {
          const o = { 标题: it.title, 内容: it.body };
          if (it.on === false) o.停用 = true;
          if (Array.isArray(it.trigger) && it.trigger.length) o.触发词 = it.trigger.slice();
          if (it.sticky != null && it.sticky !== '') o.粘性 = it.sticky;
          if (it.follow === true) o.跟随 = true;
          if (it.rel) {
            const A = findItemById(base, it.rel.a), B = findItemById(base, it.rel.b);
            const na = A ? String(A.item.title || '').trim() : '';
            const nb = B ? String(B.item.title || '').trim() : '';
            if (na && nb) {
              o.关系 = { 甲: na, 甲分类: A.cat, 乙: nb, 乙分类: B.cat,
                甲称: String(it.rel.ab || ''), 乙称: String(it.rel.ba || '') };
            }
          }
          return o;
        }),
      })),
    };
  }

  const TPL_BK_FMT = '世界基底-自动-模板备份';
  /* only = 选中的键集合（'t:0' / 'i:1'）；不传 = 全部。
   * v2.10.0：支持「只导出单个/几套」—— 想把某一套给别人时，不必把整个库都带走。 */
  function tplBackupObj(only) {
    const t = tplLoadLib();
    const i = itplLoadLib();
    const one = (x, withPersona) => {
      const o = { 名称: x.name, 设定: tplPortableOf(x.base) };
      if (withPersona && x.persona) o.绑定用户 = { 名字: x.persona.name, 头像: x.persona.avatar };
      o.更新时间 = x.updatedAt || '';
      return o;
    };
    const keep = (key) => (!only || only.has(key));
    const isV2 = (x) => !!(x && x.schema === 2);
    const oldOne = (x, kind) => ({ 类别: kind, 名称: x.name, 原对象: x.base, 更新时间: x.updatedAt || '' });
    const tl = (((t.lib && t.lib.list) || []));
    const il = (((i.lib && i.lib.list) || []));
    const pickT = tl.map((x, k) => ({ x: x, k: 't:' + k })).filter((r) => keep(r.k));
    const pickI = il.map((x, k) => ({ x: x, k: 'i:' + k })).filter((r) => keep(r.k));
    return {
      格式: TPL_BK_FMT,
      版本: 2,
      导出时间: stamp(),
      默认模板: keep('def') ? ((t.lib && t.lib.def) || '') : '',
      基础模板: pickT.filter((r) => isV2(r.x)).map((r) => one(r.x, true)),
      条目模板: pickI.filter((r) => isV2(r.x)).map((r) => one(r.x, false)),
      旧模板备份: pickT.filter((r) => !isV2(r.x)).map((r) => oldOne(r.x, '基础模板'))
        .concat(pickI.filter((r) => !isV2(r.x)).map((r) => oldOne(r.x, '条目模板'))),
    };
  }
  function tplBackupText(only) { return JSON.stringify(tplBackupObj(only), null, 2); }

  /* 解析备份文本。**只解析、不落盘** —— 先让用户看到"会导入什么"再决定。 */
  function tplBackupParse(text) {
    const src = String(text == null ? '' : text).trim();
    if (!src) return { ok: false, error: '内容为空。请粘贴模板备份的 JSON，或点「选择 .json 文件」。' };
    let raw = null;
    try { raw = JSON.parse(src); }
    catch (e) {
      return { ok: false, error: '不是合法的 JSON：' + String((e && e.message) || e) + '\n（常见原因：粘贴被截断、或混进了说明文字）' };
    }
    if (!raw || typeof raw !== 'object') return { ok: false, error: '顶层不是对象。' };
    if (raw.格式 !== TPL_BK_FMT && !Array.isArray(raw.基础模板) && !Array.isArray(raw.条目模板)) {
      return { ok: false, error: '这不像模板备份 —— 里面既没有「基础模板」也没有「条目模板」。\n（如果你拿的是某个聊天的设定导出，请到「当前设定 → 导入」里用）' };
    }
    const ver = (raw.版本 != null) ? Number(raw.版本) : 1;
    const pick = (arr, withPersona) => {
      const list = [], bad = [];
      for (const x of (Array.isArray(arr) ? arr : [])) {
        const nm = String((x && (x.名称 != null ? x.名称 : x.name)) || '').trim();
        if (!nm) continue;
        const set = (x && x.设定 != null) ? x.设定 : (x && x.base);
        let obj = set;
        if (typeof obj === 'string') { try { obj = JSON.parse(obj); } catch (e) { obj = null; } }
        if (!obj || typeof obj !== 'object') { bad.push(nm); continue; }
        if (ver === 2) {
          /* 版本 2：内层「设定」可以没有 版本 键（桌面编辑器产物），补上再走同一套校验。 */
          const wrapped = (obj.版本 === 2 || obj.v === 2) ? obj : Object.assign({ 版本: 2 }, obj);
          const r = parseImportEx(JSON.stringify(wrapped));
          if (!r.ok) { bad.push(nm); continue; }
          list.push({
            name: nm, schema: 2, base: r.base,
            updatedAt: String((x && (x.更新时间 || x.updatedAt)) || ''),
            persona: withPersona ? tplNormPersona(x && (x.绑定用户 || x.persona)) : null,
          });
        } else {
          /* 版本 1 / 无版本：旧格式模板原样收成只读（不自动迁移） */
          const base = (obj.v === 1 && Array.isArray(obj.cats)) ? obj : legacyBaseFromPortable(obj);
          list.push({
            name: nm, base: base,
            updatedAt: String((x && (x.更新时间 || x.updatedAt)) || ''),
            persona: withPersona ? tplNormPersona(x && (x.绑定用户 || x.persona)) : null,
          });
        }
      }
      return { list: list, bad: bad };
    };
    const old = [];
    for (const x of (Array.isArray(raw.旧模板备份) ? raw.旧模板备份 : [])) {
      const nm = String((x && x.名称) || '').trim();
      const base = x && x.原对象;
      if (!nm || !base || typeof base !== 'object') continue;
      old.push({ kind: String((x && x.类别) || '基础模板'), name: nm, base: base, updatedAt: String((x && x.更新时间) || '') });
    }
    return {
      ok: true,
      def: String(raw.默认模板 || ''),
      t: pick(raw.基础模板, true),
      i: pick(raw.条目模板, false),
      old: old,
    };
  }

  /* 落到两个库。mode 三选一（v2.10.0）：
   *   'skip'      = 合并·跳过同名（默认；绝不覆盖你现有的）
   *   'overwrite' = 合并·覆盖同名（一对一替换：备份里有的，同名那份用备份的盖掉）
   *   'replace'   = 替换全部（先清空两个库再导入）
   * 为什么把 'replace' 布尔改成字符串：原来的 true/false 只有两态，
   * 而"覆盖同名"既不是跳过也不是清空 —— 三态必须用枚举，布尔塞不下。 */
  function tplBackupApply(p, mode) {
    const replace = (mode === 'replace');
    const over = (mode === 'overwrite');
    const t = tplLoadLib();
    const i = itplLoadLib();
    if (t.unavailable || i.unavailable) {
      return { ok: false, error: '全局存储不可用 —— 模板存不进去（聊天里的设定不受影响）。' };
    }
    const libT = replace ? tplEmptyLib() : t.lib;
    const libI = replace ? itplEmptyLib() : i.lib;
    let addT = 0, skipT = 0, addI = 0, skipI = 0, bound = 0;
    /* 覆盖同名时把"跳过"改成"就地替换"；条目模板同理。替换后仍保留备份里的绑定用户。 */
    const putT = (x) => {
      const hit = tplFind(libT, x.name);
      const rec = Object.assign({ name: x.name, schema: 2, base: x.base, updatedAt: x.updatedAt },
        x.persona ? { persona: x.persona } : {});
      if (hit) {
        if (over) {
          const at = libT.list.indexOf(hit);
          libT.list[at] = rec;
          if (x.persona) bound++;
          return 'over';
        }
        return 'skip';
      }
      libT.list.push(rec);
      if (x.persona) bound++;
      return 'add';
    };
    const putI = (x) => {
      const hit = tplFind(libI, x.name);
      const rec = { name: x.name, schema: 2, base: x.base, updatedAt: x.updatedAt };
      if (hit) {
        if (over) {
          const at = libI.list.indexOf(hit);
          libI.list[at] = rec;
          return 'over';
        }
        return 'skip';
      }
      libI.list.push(rec);
      return 'add';
    };
    let overT = 0, overI = 0;
    for (const x of (p.t.list || [])) {
      const r = putT(x);
      if (r === 'add') addT++; else if (r === 'skip') skipT++; else overT++;
    }
    for (const x of (p.i.list || [])) {
      const r = putI(x);
      if (r === 'add') addI++; else if (r === 'skip') skipI++; else overI++;
    }
    /* 旧模板备份（只读保留）：同名按 skip / overwrite 规则；不进绑定。 */
    let addOld = 0;
    for (const o of (p.old || [])) {
      if (!o || !o.name || !o.base) continue;
      const isT = (o.kind === '基础模板');
      const lib2 = isT ? libT : libI;
      const hit = tplFind(lib2, o.name);
      if (hit) {
        if (!over) { if (isT) skipT++; else skipI++; continue; }
        const at = lib2.list.indexOf(hit);
        lib2.list[at] = { name: o.name, base: o.base, updatedAt: o.updatedAt || '' };
        if (isT) overT++; else overI++;
      } else {
        lib2.list.push({ name: o.name, base: o.base, updatedAt: o.updatedAt || '' });
        if (isT) addT++; else addI++;
        addOld++;
      }
    }
    /* 默认模板：只有原来没有、且备份里那套确实在库里时才设 —— 不抢你现在的默认 */
    if (!libT.def && p.def) { const dt = tplFind(libT, p.def); if (dt && dt.schema === 2) libT.def = p.def; }
    tplSaveLib(libT);
    itplSaveLib(libI);
    return { ok: true, addT: addT, skipT: skipT, overT: overT, addI: addI, skipI: skipI, overI: overI,
      old: addOld, bound: bound, bad: (p.t.bad || []).concat(p.i.bad || []) };
  }

  /* ---------- 模板备份的浮层 ---------- */
  let tplBkMode = 'out';       // out = 导出；in = 导入
  let tplBkMsg = '';
  /* v2.10.0：导出可以只挑几套。键 't:0'（基础第 0 套）/ 'i:1'（条目第 1 套）/ 'def'（默认模板跟随）。
   * null = 全选（默认）。用 Set 是因为"要几套"是集合语义，数组查重太啰嗦。 */
  let tplBkPicked = null;
  /* v2.10.0：导入方式三选一。默认 skip —— 老用户的行为一字不变。 */
  let tplBkImportMode = 'skip';
  function openTplBackupSheet() {
    tplBkMode = 'out';
    tplBkMsg = '';
    tplBkPicked = null;
    tplBkImportMode = 'skip';
    openSheet({ title: '模板备份', body: '', foot: '', onOpen: () => paintTplBackupSheet() });
  }
  function paintTplBackupSheet() {
    const root = panelRoot();
    const box = root && root.querySelector ? root.querySelector('.sjda-sheet .sjda-sheetbody') : null;
    const foot = root && root.querySelector ? root.querySelector('.sjda-sheet .sjda-sheetfoot') : null;
    if (!box) return;
    const t = tplLoadLib();
    const i = itplLoadLib();
    const nT = ((t.lib && t.lib.list) || []).length;
    const nI = ((i.lib && i.lib.list) || []).length;
    const seg = '<div class="sjda-mindseg">'
      + '<button class="sjda-mindsegbtn' + (tplBkMode === 'out' ? ' sjda-mindsegon' : '') + '" data-sjda-tplbkmode="out">导出备份</button>'
      + '<button class="sjda-mindsegbtn' + (tplBkMode === 'in' ? ' sjda-mindsegon' : '') + '" data-sjda-tplbkmode="in">导入备份</button>'
      + '</div>';
    const stat = '<div class="sjda-injtip" style="margin-top:8px">当前库：基础模板 <b>' + nT + '</b> 套 · 条目模板 <b>' + nI + '</b> 套。</div>';
    if (t.unavailable || i.unavailable) {
      box.innerHTML = seg
        + '<div class="sjda-sheetnote sjda-sheetbad">全局存储不可用 —— 模板本来就存不下来，备份也就无从谈起。'
        + '本聊天的设定不受影响。</div>';
      if (foot) foot.innerHTML = '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>';
      return;
    }
    if (tplBkMode === 'out') {
      sheetSaveName = '世界基底-自动-模板备份-' + stamp() + '.json';
      /* 勾选列表（v2.10.0）：想只导出单个/几套时，取消其它的勾就行。 */
      const all = [];
      ((t.lib && t.lib.list) || []).forEach((x, k) => all.push({ key: 't:' + k, label: '基础 · ' + x.name,
        sub: countItems(x.base) + ' 条' + (x.persona && x.persona.name ? ' · 绑定 ' + x.persona.name : '') }));
      ((i.lib && i.lib.list) || []).forEach((x, k) => all.push({ key: 'i:' + k, label: '条目 · ' + x.name,
        sub: countItems(x.base) + ' 条' }));
      const on = (k) => (!tplBkPicked || tplBkPicked.has(k));
      const nOn = all.filter((r) => on(r.key)).length;
      const rows = all.map((r) => '<label class="sjda-tplbkrow">'
        + '<input type="checkbox" data-sjda-tplbkcheck="' + esc(r.key) + '"' + (on(r.key) ? ' checked' : '') + '>'
        + '<span class="sjda-tplbkmain"><b>' + esc(r.label) + '</b><span class="sjda-tplbksub">' + esc(r.sub) + '</span></span>'
        + '</label>').join('');
      const text = tplBackupText(tplBkPicked);
      box.innerHTML = seg + stat
        + '<div class="sjda-sheetnote" style="margin-top:8px">'
        + '默认把两个库<b>整份</b>导出。<b>只想要某几套就取消其它的勾</b> —— 勾 1 套就是"只导出这一个"。<br>'
        + '每套的内容是一份普通设定（标题 + 内容，关系按名字写），换设备、换环境都能导回来；'
        + '<b>绑定用户</b>的名字会一起带上。'
        + '</div>'
        + '<div class="sjda-tplbkacts">'
        + '<button class="sjda-mini" data-sjda-tplbkall="1">全选</button>'
        + '<button class="sjda-mini" data-sjda-tplbknone="1">全不选</button>'
        + '<span class="sjda-tplbkcount">已选 <b>' + nOn + '</b> / ' + all.length + ' 套</span>'
        + '</div>'
        + (rows || '<div class="sjda-sheetnote">库里还没有模板，没什么可导的。</div>')
        + '<textarea class="sjda-sheetarea" data-sjda-exporttext="1" readonly style="margin-top:8px">' + esc(text) + '</textarea>';
      if (foot) foot.innerHTML = '<button class="sjda-btn" data-sjda-sheetcopy="1">复制</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-sheetsave="1" title="部分设备不允许下载；失败就用复制">保存为文件</button>'
        + '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">关闭</button>';
    } else {
      const modes = [
        ['skip', '跳过同名', '合并：同名的保留你现有的，<b>绝不覆盖</b>'],
        ['overwrite', '覆盖同名', '合并：同名的<b>用备份里的替换</b>（一对一）'],
        ['replace', '替换全部', '先清空两个库，再导入备份里的'],
      ].map(([k, label, tip]) =>
        '<button class="sjda-mindsegbtn' + (tplBkImportMode === k ? ' sjda-mindsegon' : '')
        + '" data-sjda-tplbkmode2="' + k + '" title="' + esc(tip) + '">' + label + '</button>').join('');
      const modeTip = {
        skip: '同名的跳过，只加备份里多出来的 —— 最安全。',
        overwrite: '备份里有的，同名那份<b>整份换掉</b>；备份里没有的照旧留着。适合「更新某几套」。',
        replace: '先清空两个库再导入 —— <b>以备份为准</b>。模板删了不可恢复，建议先导出留底。',
      }[tplBkImportMode];
      box.innerHTML = seg + stat
        + '<div class="sjda-sheetnote" style="margin-top:8px">'
        + '粘贴备份 JSON，或点「选择 .json 文件」。备份里可以只有一套 —— 那就是"只导入这一个"。'
        + '</div>'
        + (tplBkMsg ? '<div class="sjda-sheetnote sjda-sheetok" style="margin-top:6px">' + esc(tplBkMsg) + '</div>' : '')
        + '<div class="sjda-formtitle" style="margin-top:10px">导入方式</div>'
        + '<div class="sjda-mindseg">' + modes + '</div>'
        + '<div class="sjda-injtip sjda-tplbktip" style="margin-top:6px">' + modeTip + '</div>'
        + '<div class="sjda-pickrow" style="margin-top:8px"><button class="sjda-btn" data-sjda-pickfile="tplbkp">选择 .json 文件…</button></div>'
        + '<textarea class="sjda-sheetarea" data-sjda-importtext="tplbkp" placeholder="把模板备份的 JSON 粘到这里"></textarea>'
        + '<div class="sjda-sheeterr"></div>';
      if (foot) foot.innerHTML = '<button class="sjda-btn" data-sjda-sheetclose="1">关闭</button>'
        + '<button class="sjda-btn sjda-btn-primary" data-sjda-tplbkrun="1">执行导入</button>';
    }
  }

  /* 只重算导出文本与勾选计数 —— **不重绘整个浮层**（重绘会把滚动位置清零、
   * textarea 里用户选中的文字也丢）。 */
  function refreshTplBkExport() {
    const root = panelRoot();
    const box = root && root.querySelector ? root.querySelector('.sjda-sheet .sjda-sheetbody') : null;
    if (!box) return;
    const t = tplLoadLib(), i = itplLoadLib();
    const nAll = (((t.lib && t.lib.list) || []).length) + (((i.lib && i.lib.list) || []).length);
    const on = (k) => (!tplBkPicked || tplBkPicked.has(k));
    let nOn = 0;
    ((t.lib && t.lib.list) || []).forEach((x, k) => { if (on('t:' + k)) nOn++; });
    ((i.lib && i.lib.list) || []).forEach((x, k) => { if (on('i:' + k)) nOn++; });
    const cnt = box.querySelector('.sjda-tplbkcount');
    if (cnt) cnt.innerHTML = '已选 <b>' + nOn + '</b> / ' + nAll + ' 套';
    const ta = box.querySelector('[data-sjda-exporttext]');
    if (ta) ta.value = tplBackupText(tplBkPicked);
  }

  function tplBackupDo() {
    const mode = tplBkImportMode;
    const s = sheetEl();
    const ta = (s && s.querySelector) ? s.querySelector('[data-sjda-importtext="tplbkp"]') : null;
    const p = tplBackupParse(ta ? ta.value : '');
    if (!p.ok) { sheetErr(p.error); return; }
    const nT = (p.t.list || []).length, nI = (p.i.list || []).length;
    if (!nT && !nI) { sheetErr('备份里没有任何可用的模板（也可能全部解析失败）。'); return; }
    if (mode === 'replace') {
      const t0 = tplLoadLib(), i0 = itplLoadLib();
      const had = (((t0.lib && t0.lib.list) || []).length) + (((i0.lib && i0.lib.list) || []).length);
      const ok = !hostWin().confirm || hostWin().confirm(
        '替换全部：先清空现有 ' + had + ' 套模板，再导入备份里的 ' + (nT + nI) + ' 套。\n'
        + '（聊天里的设定不受影响；模板删了不可恢复，建议先「导出备份」留一份）');
      if (!ok) return;
    }
    const r = tplBackupApply(p, mode);
    if (!r.ok) { sheetErr(r.error); return; }
    const parts = [];
    const tailT = r.skipT ? ('（跳过同名 ' + r.skipT + '）') : (r.overT ? ('（覆盖同名 ' + r.overT + '）') : '');
    const tailI = r.skipI ? ('（跳过同名 ' + r.skipI + '）') : (r.overI ? ('（覆盖同名 ' + r.overI + '）') : '');
    if (r.addT || r.skipT || r.overT) parts.push('基础 ' + r.addT + ' 套' + tailT);
    if (r.addI || r.skipI || r.overI) parts.push('条目 ' + r.addI + ' 套' + tailI);
    tplBkMsg = '导入完成：' + (parts.join(' · ') || '没有新增')
      + (r.bound ? '；其中 ' + r.bound + ' 套带着用户绑定' : '')
      + (r.bad.length ? '；' + r.bad.length + ' 套解析失败：' + r.bad.join('、') : '')
      + '。';
    toast('success', '模板导入完成。');
    paintTplBackupSheet();
  }
  function itplFind(lib, name) {
    const want = String(name == null ? '' : name).trim();
    return want ? (((lib && lib.list) || []).find((t) => t.name === want) || null) : null;
  }
  function itplUpsert(lib, name, base, at) {
    const nm = String(name == null ? '' : name).trim();
    if (!nm) return null;
    const one = { name: nm, base: normBase(JSON.parse(JSON.stringify(base))), updatedAt: String(at == null ? '' : at) };
    const hit = itplFind(lib, nm);
    if (hit) { hit.base = one.base; hit.updatedAt = one.updatedAt; return hit; }
    lib.list.push(one);
    return one;
  }
  /* 关系条目**不进片段**：它带的是本设定内的条目 id，换个聊天就是空的。 */
  function itplPickableGroups(base) {
    return (base.cats || [])
      .filter((c) => String(c.name || '') !== REL_CAT_NAME)
      .map((c) => ({
        id: String(c.id || ''),
        name: String(c.name || ''),
        items: (c.items || []).filter((x) => x && !x.rel && !isPlayerItem(x)),
      }))
      .filter((g) => g.items.length);
  }
  function itplPickRow(catId, it) {
    const cname = ((readBase().cats || []).find((x) => x.id === catId) || {}).name || '';
    const snip0 = fieldsText(it, cname, it.sub).replace(/\s+/g, ' ').slice(0, 24);
    return '<label class="sjda-itplrow">'
      + '<input type="checkbox" data-sjda-itplpick="' + esc(catId) + '|' + esc(String(it.id || '')) + '">'
      + '<span class="sjda-itpltitle">' + esc(String(it.title || '（无标题）')) + '</span>'
      + '<span class="sjda-itplsnip">' + esc(snip0) + '</span>'
      + '</label>';
  }
  function itplSyncCount() {
    const r = panelRoot();
    if (!r || !r.querySelector) return;
    const n = r.querySelectorAll('[data-sjda-itplpick]:checked').length;
    const el = r.querySelector('[data-sjda-itplcnt]');
    if (el) el.textContent = '已选 ' + n + ' 条';
  }
  /* 全选 / 清空。**只作用于当前浮层**（浮层是唯一会渲染勾选项的地方）。
   * v2.2.1 删掉了"按分类筛选"的分支：界面上从来没有分类级全选按钮，
   * 留着只是一段永远走不到的代码。 */
  function itplCheckAll(on) {
    const r = panelRoot();
    if (!r || !r.querySelectorAll) return;
    for (const el of r.querySelectorAll('[data-sjda-itplpick]')) el.checked = !!on;
    itplSyncCount();
  }
  /* 浮层 1：从本聊天挑条目。
   * v2.4 起同一个浮层服务两个目标（pickMode）：
   *   'itpl' → 存成条目模板（片段，导入时合并）
   *   'tpl'  → 存成基础模板（整套，套用时整体替换；关系按"两端都选中"自动带上）
   * 浮层是模态的、不会并发打开，所以用一个模块变量记住目标就够了。 */
  let pickMode = 'itpl';
  function itplPickSheet(mode) {
    pickMode = (mode === 'tpl') ? 'tpl' : 'itpl';
    const isTpl = (pickMode === 'tpl');
    const base = readBase();
    const groups = itplPickableGroups(base);
    if (!groups.length) { toast('warning', '本聊天还没有可存的条目。'); return; }
    const total = groups.reduce((a, g) => a + g.items.length, 0);
    const body = (isTpl
      ? '<div>勾选要放进这套<b>基础模板</b>的条目（可跨分类）。套用时是<b>整体替换</b>，所以没勾的条目不会出现在模板里。</div>'
        + '<div class="sjda-sheetnote">共 ' + total + ' 条可选 ｜ <b>两端都被勾中</b>的关系会自动带上</div>'
        + '<input class="sjda-input" data-sjda-itplname placeholder="模板名称，如：云港·白鹭线" maxlength="40">'
      : '<div>勾选要打包的条目（可跨分类）。存的是<b>副本</b> —— 之后在这条聊天里改它们，不会影响模板。</div>'
        + '<div class="sjda-sheetnote">共 ' + total + ' 条可选 ｜ 关系条目不在其中（它只在本设定内有意义）</div>'
        + '<input class="sjda-input" data-sjda-itplname placeholder="模板名称，如：宗门三件套" maxlength="40">')
      + '<div class="sjda-itplbar">'
      + '<button class="sjda-mini" data-sjda-itplall="1">全选</button>'
      + '<button class="sjda-mini" data-sjda-itplnone="1">清空</button>'
      + '<span class="sjda-grow"></span><span class="sjda-itplcount" data-sjda-itplcnt="1">已选 0 条</span>'
      + '</div>'
      + groups.map((g) => '<div class="sjda-itplcat">' + esc(g.name) + '<span class="sjda-itplcatn">' + g.items.length + '</span></div>'
        + g.items.map((it) => itplPickRow(g.id, it)).join('')).join('');
    openSheet({
      title: isTpl ? '挑条目存为基础模板' : '存为条目模板',
      body: body,
      foot: '<button class="sjda-btn sjda-btn-primary" data-sjda-itplsave="1">'
        + (isTpl ? '存为基础模板' : '保存为条目模板') + '</button>'
        + '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">取消</button>',
    });
  }
  function itplSaveFromSheet() {
    const root = panelRoot();
    const w = hostWin();
    if (!root) return;
    const nameEl = root.querySelector('[data-sjda-itplname]');
    const nm = String(nameEl ? nameEl.value : '').trim();
    if (!nm) { toast('warning', '先给这份片段起个名字。'); if (nameEl && nameEl.focus) nameEl.focus(); return; }
    const picked = new Set(Array.from(root.querySelectorAll('[data-sjda-itplpick]:checked'))
      .map((el) => String(el.getAttribute('data-sjda-itplpick') || '')));
    if (!picked.size) { toast('warning', '一条都没勾，没什么可存的。'); return; }
    const base = readBase();
    const out = { v: 2, cats: [] };
    const pickedIds = new Set();
    for (const c of (base.cats || [])) {
      const cid = String(c.id || '');
      const items = (c.items || []).filter((x) => {
        const hitOne = !!(x && !x.rel && picked.has(cid + '|' + String(x.id || '')));
        if (hitOne) pickedIds.add(String(x.id || ''));
        return hitOne;
      });
      if (!items.length) continue;
      out.cats.push({
        id: newId(),
        name: String(c.name || ''),
        items: items.map((x) => JSON.parse(JSON.stringify(x))),
      });
    }
    /* v2.4：存基础模板时，把「两端都被勾中」的关系一并带上（只勾一端不带）。 */
    if (pickMode === 'tpl') {
      const rc = relsForPicked(base, pickedIds);
      if (rc) out.cats.push(rc);
      const rt = tplLoadLib();
      if (rt.unavailable) { toast('error', '全局存储不可用，存不了基础模板。'); return; }
      const hitT = tplFind(rt.lib, nm);
      if (hitT && w.confirm && !w.confirm('已有同名基础模板《' + nm + '》（' + countItems(hitT.base) + ' 条）。覆盖它？')) return;
      /* v6.5.0：存基础模板时保留当前聊天的分类配置（cats） */
      tplUpsert(rt.lib, nm, out, tplNow(), readCatsCfg());
      let autoBind = '';
      const who = curPersona();
      if (personaHas(who) && !tplForPersona(rt.lib, who)) {
        const br = tplBind(rt.lib, nm, who);
        if (br.ok) autoBind = ' 已顺带绑定到当前用户「' + (who.name || '无名') + '」。';
      }
      if (!tplSaveLib(rt.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
      toast('success', '已存为基础模板《' + nm + '》（' + countItems(out) + ' 条）。' + autoBind);
      doTemplates();
      return;
    }
    const r = itplLoadLib();
    if (r.unavailable) { toast('error', '全局存储不可用，存不了条目模板。'); return; }
    const hit = itplFind(r.lib, nm);
    if (hit && w.confirm && !w.confirm('已有同名条目模板《' + nm + '》（' + countItems(hit.base) + ' 条）。覆盖它？')) return;
    itplUpsert(r.lib, nm, out, tplNow());
    if (!itplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已存为条目模板《' + nm + '》（' + countItems(out) + ' 条）。');
    doTemplates();
  }
  /* 浮层 2：挑这个片段里的条目 → 合并进当前设定 */
  function itplUseSheet(name) {
    const r = itplLoadLib();
    if (r.unavailable) { toast('error', '全局存储不可用，读不了条目模板。'); return; }
    const t = itplFind(r.lib, name);
    if (!t) { toast('warning', '找不到这个条目模板。'); return; }
    const groups = (t.base.cats || []).map((c) => ({
      id: String(c.id || ''),
      name: String(c.name || ''),
      items: (c.items || []).filter((x) => x && !x.rel),
    })).filter((g) => g.items.length);
    const total = groups.reduce((a, g) => a + g.items.length, 0);
    const body = '<div><b>只合并不覆盖</b>：同分类下已有同名条目的会<b>跳过</b>并报数，不会改动你现有的任何一条。</div>'
      + '<div class="sjda-sheetnote">共 ' + total + ' 条 ｜ 分类不存在会自动新建</div>'
      + '<div class="sjda-itplbar">'
      + '<button class="sjda-mini" data-sjda-itplall="1">全选</button>'
      + '<button class="sjda-mini" data-sjda-itplnone="1">清空</button>'
      + '<span class="sjda-grow"></span><span class="sjda-itplcount" data-sjda-itplcnt="1">已选 ' + total + ' 条</span>'
      + '</div>'
      + groups.map((g) => '<div class="sjda-itplcat">' + esc(g.name) + '<span class="sjda-itplcatn">' + g.items.length + '</span></div>'
        + g.items.map((it) => itplPickRow(g.id, it)).join('')).join('');
    openSheet({
      title: '导入条目模板《' + name + '》',
      body: body,
      foot: '<button class="sjda-btn sjda-btn-primary" data-sjda-itplapply="' + esc(name) + '">导入所选项</button>'
        + '<button class="sjda-btn sjda-btn-close" data-sjda-sheetclose="1">取消</button>',
      /* 默认全选：多数场景就是"整个片段都想要"，逐个勾比逐个取消更累。 */
      onOpen: (sh) => { for (const el of sh.querySelectorAll('[data-sjda-itplpick]')) el.checked = true; itplSyncCount(); },
    });
  }
  function itplApply(name) {
    const root = panelRoot();
    if (!root) return;
    const r = itplLoadLib();
    const t = itplFind(r.lib, name);
    if (!t) { toast('warning', '找不到这个条目模板。'); return; }
    if (t.schema !== 2) { toast('warning', '这是旧格式（版本 1）的条目模板，只读不可套用。请用桌面编辑器迁移后再导入。'); return; }
    const picked = new Set(Array.from(root.querySelectorAll('[data-sjda-itplpick]:checked'))
      .map((el) => String(el.getAttribute('data-sjda-itplpick') || '')));
    if (!picked.size) { toast('warning', '一条都没勾。'); return; }
    /* 只取选中条目；两端都被选中的关系一并带上（v2：走 mergeBase 重绑 id / parent） */
    const srcBase = normBase(JSON.parse(JSON.stringify(t.base)));
    const pickedIds = new Set();
    const sub = { v: 2, cats: [] };
    for (const c of srcBase.cats) {
      if (c.name === REL_CAT_NAME) continue;
      const keep = (c.items || []).filter((it) => picked.has(String(c.id || '') + '|' + String(it.id || '')));
      for (const k of keep) pickedIds.add(String(k.id));
      if (keep.length) sub.cats.push({ name: c.name, items: JSON.parse(JSON.stringify(keep)) });
    }
    const rcats = srcBase.cats.find((c) => c.name === REL_CAT_NAME);
    if (rcats) {
      const rels = (rcats.items || []).filter((e) => e && e.rel && pickedIds.has(String(e.rel.a)) && pickedIds.has(String(e.rel.b)));
      if (rels.length) sub.cats.push({ name: REL_CAT_NAME, items: JSON.parse(JSON.stringify(rels)) });
    }
    const mg = mergeBase(readBase(), sub, { skipSameTitle: true });
    const rep = mg.report;
    if (!rep.addedItems && !rep.addedRels) {
      toast('warning', rep.conflicts.length
        ? '同名条目本聊天已经有了（字段不同，未改动现有条目）。'
        : '没有可导入的条目（本聊天都已经有了，同名跳过、未改动）。');
      return;
    }
    writeBase(mg.base); inject();
    closeSheet(); rerender();
    toast('success', '已导入 ' + rep.addedItems + ' 条' + (rep.addedRels ? '、' + rep.addedRels + ' 条关系' : '')
      + (rep.skipped.length ? '；跳过 ' + rep.skipped.length + ' 条重复' : '')
      + (rep.conflicts.length ? '；' + rep.conflicts.length + ' 条同名但字段不同（都保留了，请核对）' : '') + '。');
  }
  function itplRename(name) {
    const r = itplLoadLib();
    const t = itplFind(r.lib, name);
    if (!t) return;
    openPromptSheet({
      title: '条目模板改名',
      label: '新名称',
      value: name,
      okText: '改名',
      onOk: (to) => {
        const nm = String(to == null ? '' : to).trim();
        if (!nm || nm === name) return () => {};
        if (itplFind(itplLoadLib().lib, nm)) return '已有同名条目模板「' + nm + '」。';
        return () => {
          const r2 = itplLoadLib();
          const t2 = itplFind(r2.lib, name);
          if (!t2) return;
          t2.name = nm;
          if (!itplSaveLib(r2.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
          toast('success', '条目模板已改名为《' + nm + '》。');
          doTemplates();
        };
      },
    });
  }
  function itplDelete(name) {
    const w = hostWin();
    const r = itplLoadLib();
    if (!itplFind(r.lib, name)) return;
    if (w.confirm && !w.confirm('删除条目模板《' + name + '》？\n（只删这份片段；任何聊天里已经导入的条目不受影响）')) return;
    const nm = String(name == null ? '' : name).trim();
    r.lib.list = r.lib.list.filter((t) => t.name !== nm);
    if (!itplSaveLib(r.lib)) { toast('error', '保存失败（全局存储写入被拒绝）。'); return; }
    toast('success', '已删除条目模板《' + nm + '》。');
    doTemplates();
  }

  /* ---------- 9. 入口：魔棒菜单项（主）+ 脚本按钮（兜底） ---------- */

  /* 把入口挂进 ST 输入框左侧的魔棒菜单（`#extensionsMenu`）。
   * 这是 ST 的扩展菜单，酒馆助手自己也把「变量管理器 / 提示词查看器 / 日志查看器」
   * 用同样的结构挂在这里（源码里是 Vue Teleport 到 `#extensionsMenu`）。
   *
   * 为什么用 DOM 注入而不是 API：酒馆助手没有"注册外部菜单项"的接口，
   * 魔棒菜单本身又是 ST 的公共容器（社区扩展一律往里 append），所以这是**唯一**的路。
   * 代价是要跟 ST 的 DOM 结构绑定 → 结构对不上时返回 false，由调用方退回顶栏按钮。
   * **失败方向：多一个入口，而不是没有入口。**
   *
   * ⚠️ v2.6.3：菜单和魔棒按钮都会被 Vue 重建，所以**点击一律走 document 委托**
   *（见 bindEntryEvents）；每次点魔棒还会补挂一次，不怕被别的插件清空。 */
  let extMenuMounted = false;
  function mountExtMenuItem() {
    const doc = hostDoc();
    const menu = (doc && doc.getElementById) ? doc.getElementById('extensionsMenu') : null;
    if (!menu) { extMenuMounted = false; return false; }
    /* v2.6.3：不能只看「这个 id 在不在 document 里」。
     * 菜单被别的插件/ST 重建后，节点可能成了游离节点或挂到别处 ——
     * 「我们以为挂好了、其实菜单里没有」正是"点不进"的一种形态。
     * 所以判据改成**它是否还在菜单里**；不在就删掉重建。 */
    const cur = doc.getElementById(EXT_ITEM_ID);
    if (cur && menu.contains(cur)) { extMenuMounted = true; return true; }
    if (cur) { try { cur.remove(); } catch (e) {} }
    try {
      /* ⚠️ 绝对不要 `menu.querySelector('.extension_container')` 去"复用别人的容器"（v2.6.5）。
       * 真机上踩到的：yuzuki-Memory 把**它自己的入口**做成了一个 `.extension_container`
       * 并插在 `#extensionsMenu` 最前面 —— 我们一 query 就选中了它，
       * 于是我们的按钮成了它那个「长按开关」条目的**子节点**。
       * 它的 pointerdown 会 `preventDefault()`（这会吞掉后续的 click），
       * 结果就是「按钮看得见、点不动」。这就是用户说的"占位冲突"。
       * 所以：**永远自己建一个容器**，只往里放我们自己的东西。 */
      let holder = doc.getElementById(EXT_WRAP_ID);
      if (holder && (holder.parentElement !== menu)) { try { holder.remove(); } catch (e) { holder = null; } }
      if (!holder) {
        holder = doc.createElement('div');
        holder.id = EXT_WRAP_ID;
        holder.className = 'extension_container';
        /* 插在最后：别人的入口爱插最前面就让它插，我们不抢位置、也不跟它同层。 */
        menu.appendChild(holder);
      }
      const item = doc.createElement('div');
      item.id = EXT_ITEM_ID;
      /* 结构与类名照抄酒馆助手自己那几项（list-group-item + interactable + 图标继承
       * `.extensionsMenuExtensionButton`），这样主题换色、手机端字号都自动跟随，
       * 不会出现"菜单里就我们这一项长得不一样"。 */
      item.className = 'list-group-item flex-container flexGap5 interactable';
      item.tabIndex = 0;
      item.setAttribute('role', 'listitem');
      item.title = '世界基底（自动）：编辑本聊天的设定（按聊天保存 · 每轮按触发分流注入）';
      item.innerHTML = '<div class="fa-fw fa-solid fa-book-atlas extensionsMenuExtensionButton"></div>'
        + '<span>编辑世界基底（自动）</span>';
      holder.appendChild(item);
      extMenuMounted = true;
      log('入口已挂进魔棒菜单（#extensionsMenu）');
      return true;
    } catch (e) {
      warn('注入魔棒菜单项失败', e);
      extMenuMounted = false;
      return false;
    }
  }

  /* 入口的全部交互都绑在这里：**window 级捕获委托，不往节点上挂**。
   *
   * 为什么这么绑（三次迭代才定下来，每次都是真机踩出来的）：
   *   ① 挂在**菜单项节点**上 → ST/Vue 一重建节点就静默失效（v2.6.3 前）；
   *   ② 挂在 document 上但用「已绑定」标记挡住重复绑定 → **脚本被重新执行时**，
   *      新实例不肯绑、旧实例的监听又随它的 iframe 一起消失 →
   *      页面还在、程序还在，但点了没反应，**只有整页刷新才恢复**（用户 11-17 二次报的）。
   *      ⚠️ 这就是"重启应用后大概率能进去"的真正原因：重启 = 换了一个干净的 window。
   *   所以现在：**绑在 window 上（捕获阶段最早，谁拦都拦不住），且每次都把上一个换掉**。
   *   旧监听找不到就找不到了（随 iframe 死了），removeEventListener 对死函数是空操作。
   *
   * 两件事：① 点魔棒 → 补挂菜单项；② 点我们那一项 → 开面板。 */
  function bindEntryEvents() {
    const win = hostWin();
    if (!win || !win.addEventListener) return;
    try {
      if (win.__sjdaEntryHandler) win.removeEventListener('click', win.__sjdaEntryHandler, true);
    } catch (e) { /* 旧监听属于已经死掉的 iframe，删不掉也无所谓 */ }
    const handler = (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#' + EXT_ITEM_ID)) {
        log('魔棒菜单项被点击，开始打开面板…（v' + VERSION + '）');
        try { openPanel(); log('面板已挂载 =', !!hostDoc().getElementById(PANEL_ID)); }
        catch (err) { warn('打开面板抛错', err); toast('error', '打开面板失败：' + ((err && err.message) || err)); }
        return;
      }
      if (t.closest('#extensionsMenuButton')) {
        setTimeout(() => {
          try { mountExtMenuItem(); } catch (err) { warn('补挂魔棒项失败', err); }
        }, 0);
      }
    };
    win.__sjdaEntryHandler = handler;
    win.addEventListener('click', handler, true);
  }

  /* 把**我们自己**那颗顶栏脚本按钮摘掉（v2.6.7）。
   *
   * 背景：v2.6.3 之前版本用 appendInexistentScriptButtons 注册过一颗，它会被写进
   * 酒馆助手的设置里、**跨会话留存**；之后的版本不再注册，但那颗旧的不会自己消失。
   * 用户明确要求"只留魔棒里的按钮"，所以这里做一次性的清场。
   *
   * ⚠️ 三条纪律（缺一条就变回"跟别人互相清空"）：
   *   ① 列表里没有我们那一项 → **一次都不调用** replace（干净安装不碰别人的表）；
   *   ② 写回去的是整份列表**减掉我们这一项**，别人的项原样保留；
   *   ③ 只在魔棒可用时调用（菜单挂不上时它是唯一入口）。
   * 做完之后下一次加载「列表里没有我们」→ 自动不再写，属于自终止。 */
  function clearOwnScriptButton() {
    if (!TH.listButtons || !TH.replaceButtons) return;
    let cur = null;
    try { cur = TH.listButtons(); } catch (e) { return; }
    if (!Array.isArray(cur)) return;
    const mine = cur.filter((b) => b && b.name === BTN_NAME);
    if (!mine.length) return;                       // ← 没有残留：什么都不做
    const rest = cur.filter((b) => !(b && b.name === BTN_NAME));
    try {
      TH.replaceButtons(rest);
      log('已摘掉历史遗留的顶栏脚本按钮（保留其余 ' + rest.length + ' 项）');
    } catch (e) { warn('清理顶栏脚本按钮失败（不影响使用）', e); }
  }

  let btnBound = false;
  function refreshButton() {
    try {
      const inMenu = mountExtMenuItem();
      bindEntryEvents();
      /* v2.6.4：按用户要求**只留魔棒一个入口** —— 不再注册酒馆助手的脚本按钮。
       * v2.6.7：**并把历史版本注册过的那颗摘掉**（不是隐藏 —— 藏着也还是占了顶栏）。
       * 唯一例外：魔棒菜单整个找不到（老 ST / 结构变了）→ 才退回按钮，避免"一个入口都没有"。 */
      if (inMenu) clearOwnScriptButton();
      if (!inMenu && TH_OK && TH.appendButtons) {
        TH.appendButtons([{ name: BTN_NAME, visible: true }]);
        log('入口：顶栏脚本按钮（魔棒菜单挂不上，兜底）');
      } else {
        log(inMenu ? '入口：魔棒菜单' : '入口：找不到 #extensionsMenu，且没有酒馆助手可退；请确认 ST 的魔棒菜单可用');
      }
      if (inMenu || btnBound) return;

      const onHit = () => {
        log('按钮被点击，开始打开面板…');
        try { openPanel(); log('面板已挂载 =', !!hostDoc().getElementById(PANEL_ID)); }
        catch (e) { warn('打开面板抛错', e); }
      };
      // 两种官方写法都挂（不同版本酒馆助手走不同那条），失败的那条静默
      if (TH.onButton) { try { TH.onButton(BTN_NAME, onHit); log('按钮绑定：eventOnButton'); } catch (e) { warn('eventOnButton 绑定失败', e); } }
      if (TH.eventOn && TH.getButtonEvent) {
        try { TH.eventOn(TH.getButtonEvent(BTN_NAME), onHit); log('按钮绑定：eventOn(getButtonEvent)'); }
        catch (e) { warn('eventOn(getButtonEvent) 绑定失败', e); }
      }
      btnBound = true;
    } catch (e) { warn('注册入口失败', e); }
  }

  /* ---------- 10. 卸载清理 ---------- */
  let bootPollTimer = null;
  let bootToastTimer = null;
  let tornDown = false;
  const flushOnLeave = () => { try { if (autosavePending) flushPersist(); } catch (e) {} };
  const onVisChange = () => { if (typeof document !== 'undefined' && document.visibilityState === 'hidden') flushOnLeave(); };

  function teardown() {
    if (tornDown) return;
    tornDown = true;
    try {
      if (bootPollTimer) { clearInterval(bootPollTimer); bootPollTimer = null; }
      if (bootToastTimer) { clearTimeout(bootToastTimer); bootToastTimer = null; }
      if (orgSchedTimer) { clearTimeout(orgSchedTimer); orgSchedTimer = null; }
      if (typeof mgrTimer !== 'undefined' && mgrTimer) { clearTimeout(mgrTimer); mgrTimer = null; }
      flushPersist();     // 卸载前把待写的一次性结清（先于清注入/关面板）
      const c = ctx();
      for (const [ev, cb] of hooked) {
        if (c.eventSource && typeof c.eventSource.removeListener === 'function') c.eventSource.removeListener(ev, cb);
        else if (c.eventSource && typeof c.eventSource.off === 'function') c.eventSource.off(ev, cb);
      }
      hooked.length = 0;
      if (typeof c.setExtensionPrompt === 'function') {
        const none = (PT.NONE != null ? PT.NONE : (PT.IN_NONE != null ? PT.IN_NONE : -1));
        c.setExtensionPrompt(TAG_INJECT, '', none, INJECT_DEPTH, false);
        /* v2.1.0：BEFORE_PROMPT 单槽 + 三个 legacy key，全部清掉，
         * 不清就会在卸载后继续注入（幽灵方向盘）。 */
        c.setExtensionPrompt(TAG_BEFORE, '', none, 0, false);
        for (const k of LEGACY_BEFORE_KEYS) {
          try { c.setExtensionPrompt(k, '', none, 0, false); } catch (e2) {}
        }
        /* 旧 key（12-04 之前叫 sjda_dir）：不清的话，卸载后老聊天里会留一条幽灵方向。 */
        try { c.setExtensionPrompt('sjda_dir', '', none, 0, false); } catch (e2) {}
        /* v1.9.0：请求通道已删，这里不再需要清 REQ_KEY。
         * 但**老版本残留**仍可能挂在提示词里（升级前登记过一条请求、之后没生成过）——
         * 用字面量清一次，避免"升级后还在被一条幽灵请求干扰"。 */
        try { c.setExtensionPrompt('sjda_req', '', none, 0, false); } catch (e2) {}
      }
      closePanel();
      /* 魔棒菜单项是我们注入到宿主页面的节点，卸载时得自己收走 ——
       * 否则脚本删了、菜单里还留一个点了没反应的死项。 */
      try {
        const wrap = hostDoc().getElementById(EXT_WRAP_ID);
        if (wrap && wrap.remove) wrap.remove();
        else {
          const mi = hostDoc().getElementById(EXT_ITEM_ID);
          if (mi && mi.remove) mi.remove();
        }
      } catch (e) {}
      /* 入口委托也要摘（v2.6.4）—— 否则卸载后点一下还会开出一个"幽灵面板" */
      try {
        const win = hostWin();
        if (win && win.__sjdaEntryHandler) {
          win.removeEventListener('click', win.__sjdaEntryHandler, true);
          win.__sjdaEntryHandler = null;
        }
        if (win && win.__sjdaOpen) win.__sjdaOpen = null;
        if (win && win.__sjdaOrgNow) win.__sjdaOrgNow = null;
        if (win && win.__sjdaOrgUndo) win.__sjdaOrgUndo = null;
        if (win && win.__sjdaMgrNow) win.__sjdaMgrNow = null;
        if (win && win.__sjdaMgrUndo) win.__sjdaMgrUndo = null;
        if (win && win.__sjdaDirRun) win.__sjdaDirRun = null;
        if (win && win.__sjdaStorySum) win.__sjdaStorySum = null;
        if (win && win.__sjdaMaintPreview) win.__sjdaMaintPreview = null;
        if (win && win.__sjdaMaintApply) win.__sjdaMaintApply = null;
        if (win && win.__sjdaMaintUndo) win.__sjdaMaintUndo = null;
        if (win && win.__sjdaAssistSend) win.__sjdaAssistSend = null;
        if (win && win.__sjdaAssistApply) win.__sjdaAssistApply = null;
        if (win && win.__sjdaAssistUndo) win.__sjdaAssistUndo = null;
        if (win && win.__sjdaAssistSetPerm) win.__sjdaAssistSetPerm = null;
        if (win && win.__sjdaAssistState) win.__sjdaAssistState = null;
        if (win && win.__sjdaAssistOpen) win.__sjdaAssistOpen = null;
        if (win && win.__sjdaAssistSetMode) win.__sjdaAssistSetMode = null;
        if (win && win.__sjdaBpRead) win.__sjdaBpRead = null;
        if (win && win.__sjdaBpWrite) win.__sjdaBpWrite = null;
        if (win && win.__sjdaBpDropNext) win.__sjdaBpDropNext = null;
        if (win && win.__sjdaBpArchive) win.__sjdaBpArchive = null;
        if (win && win.__sjdaBpInject) win.__sjdaBpInject = null;
      } catch (e) {}
      try {
        if (globalThis.$ && typeof globalThis.$(window).off === 'function') globalThis.$(window).off('pagehide', teardown);
        else if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('pagehide', teardown);
        if (typeof document !== 'undefined' && document.removeEventListener) document.removeEventListener('visibilitychange', onVisChange);
        if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('beforeunload', flushOnLeave);
      } catch (e) {}
      extMenuMounted = false;
      log('已卸载清理。');
    } catch (e) { warn('清理失败', e); }
  }
  try {
    if (globalThis.$ && typeof globalThis.$(window).on === 'function') {
      globalThis.$(window).on('pagehide', teardown);
    } else {
      window.addEventListener('pagehide', teardown);
    }
  } catch (e) { warn('注册卸载钩子失败', e); }

  // 再补一层保险：切到后台/关标签页前，把待落的改动结清（不等防抖计时器）。
  try {
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', onVisChange);
    }
    window.addEventListener('beforeunload', flushOnLeave);
  } catch (e) { warn('注册落盘钩子失败', e); }

  /* ---------- 11. 启动 ---------- */
  log('已加载 v' + VERSION + '。存储键 =', KEY,
      '｜CHAT_CHANGED =', ET.CHAT_CHANGED ? 'OK' : '失败',
      '｜面板按钮 =', TH_OK ? 'OK' : '不可用（降级为纯注入）');
  // 诊断用：把"哪些事件真的挂上了"打出来 —— 没挂上就没有对应的功能，
  // 与其让用户报"没反应"，不如直接在这里说明白。
  /* v2.9.0：补注入挂在 MESSAGE_SENT（GENERATION_AFTER_COMMANDS 先于 chat.push()，
   * 扫不到刚发的那条消息，必须再补一次）。
   * 2026-12-02：**MESSAGE_RECEIVED 成了主 API 写入的唯一入口** —— 它挂不上，
   * AI 写的 <world_edit> 就永远不会被读，而症状只是"设定没变"（完全看不出原因）。
   * 所以这条自检必须单独列出来。 */
  log('已挂事件 =', hooked.length ? hooked.map((h) => h[0]).join(' / ') : '（无）',
      '｜MESSAGE_SENT 补注入 =', hooked.some((h) => h[0] === ET.MESSAGE_SENT) ? 'OK' : '未挂上（刚发的消息可能扫不到）',
      '｜MESSAGE_RECEIVED 主API写入 =', hooked.some((h) => h[0] === ET.MESSAGE_RECEIVED)
        ? 'OK' : '未挂上（AI 写的 <world_edit> 不会被读取 —— 当前 ST 的 event_types 里没有它）');
  log('隐藏正则 =', hideRegexState());

  /* 排查用的手动入口：控制台执行 __sjdaOpen() 能强制开一次面板。
   * 用途：万一点魔棒没反应，用它就能分清"是入口没绑上"还是"面板打不开"。 */
  try { hostWin().__sjdaOpen = () => openPanel(); } catch (e) {}
  /* v5.1.0 排查/测试入口：控制台执行 __sjdaOrgNow() 手动整理一次、__sjdaOrgUndo() 撤销最近一次。 */
  try { hostWin().__sjdaOrgNow = (mode) => orgRun(mode || 'manual'); } catch (e) {}
  try { hostWin().__sjdaOrgUndo = () => orgUndoLast(); } catch (e) {}
  /* v5.2.0 排查/测试入口：__sjdaMgrNow() 立即管理最后一条 AI 回复；__sjdaMgrUndo() 撤销本层管理；__sjdaDirRun() 立即执行设定方向。 */
  try { hostWin().__sjdaMgrNow = () => mgrRunFloor(null, { manual: true, force: true }); } catch (e) {}
  try { hostWin().__sjdaMgrUndo = () => mgrUndoFloor(); } catch (e) {}
  try { hostWin().__sjdaDirRun = () => mgrRunDirections(); } catch (e) {}
  /* v6.0.0 P4 排查/测试入口：__sjdaStorySum() 手动生成大总结（{} = 追加新版；{ regen: true } = 重生成）。 */
  try { hostWin().__sjdaStorySum = (opts) => storyGenSummary(opts || {}); } catch (e) {}
  /* v6.0.0 P5 排查/测试入口：__sjdaMaintPreview(form) 生成维护预览；__sjdaMaintApply({del}) 应用预览；__sjdaMaintUndo() 撤销这次维护。 */
  try {
    hostWin().__sjdaMaintPreview = async (form) => {
      maintForm = Object.assign({ mode: '整理', cats: [], add: '' }, form || {});
      const pv = await maintBuildPreview(maintForm);
      maintPreview = pv;
      return pv;
    };
  } catch (e) {}
  try { hostWin().__sjdaMaintApply = (opts) => { maintApply(opts || {}); return readOps().maint || null; }; } catch (e) {}
  try { hostWin().__sjdaMaintUndo = () => { maintUndo(); return true; }; } catch (e) {}
  /* v6.9.0 排查/测试入口：副 API 设定共创助手 */
  try { hostWin().__sjdaAssistSend = (txt, opts) => assistSend(txt, opts || {}); } catch (e) {}
  try { hostWin().__sjdaAssistApply = (id, opts) => assistApplyProposal(id, opts || {}); } catch (e) {}
  try { hostWin().__sjdaAssistUndo = (id) => assistUndoLast(id); } catch (e) {}
  try { hostWin().__sjdaAssistSetPerm = (p) => assistSetPerm(p); } catch (e) {}
  try { hostWin().__sjdaAssistState = () => ({ chat: assistReadChat(), snap: assistReadSnap(), busy: assistBusy, err: assistLastErr, checks: assistChecks }); } catch (e) {}
  try { hostWin().__sjdaAssistOpen = (entry, opts) => openAssistSheet(entry, opts || {}); } catch (e) {}
  try { hostWin().__sjdaAssistSetMode = (m) => assistSetMode(m); } catch (e) {}
  try { hostWin().__sjdaBpRead = () => readBlueprint(); } catch (e) {}
  try { hostWin().__sjdaBpWrite = (bp) => writeBlueprint(bp); } catch (e) {}
  try { hostWin().__sjdaBpDropNext = (kind, id) => bpDropToNext(kind, id); } catch (e) {}
  try { hostWin().__sjdaBpArchive = (opts) => bpArchiveVolume(opts || {}); } catch (e) {}
  try { hostWin().__sjdaBpInject = (base) => bpInjectBlock(base); } catch (e) {}
  try { mgrSyncModeGlobal(); } catch (e) {}

  refreshButton();

  // ⚠️ 启动时机很关键：
  //   页面刚加载时，ST 可能**还没把聊天文件读进来**（chat_metadata 仍是空的 {}）。
  //   若此刻就 seedIfEmpty()，会写入一份空分类；随后 ST 载入真实聊天 → 我们的写入被覆盖，
  //   而且用户会看到「设定凭空丢了」。所以**首启不主动写**，只等一个「确认真有聊天上下文」的时机。
  //
  //   判定「聊天已就绪」的保守信号：当前聊天 id 存在（ctx().chatId 或 getCurrentChatId()）。
  function chatReady() {
    try {
      const c = ctx();
      if (typeof c.getCurrentChatId === 'function' && c.getCurrentChatId()) return true;
      if (c.chatId) return true;
    } catch (e) {}
    return false;
  }

  function bootAfterChatReady() {
    if (tornDown) return true;
    if (!chatReady()) return false;
    // 先看有没有「默认模板」可带入（只在完全没有设定时才动），没有才退回"预置默认分类"
    if (!applyTemplateIfEmpty()) seedIfEmpty();
    inject();
    /* 旧版留下的 <mind_now> 隐藏正则：启动就清一次（幂等）。
     * 只在「打开面板」时清的话，没开过面板的那一局里它会一直躺在正则表里。 */
    try { cleanupMindNowRegex(); } catch (e) { /* 旧版遗留正则，清不掉也无妨 */ }
    return true;
  }

  // 先试一次（多数情况下加载顺序已经是就绪的）
  const booted = bootAfterChatReady();
  // 没就绪就等 CHAT_CHANGED（切聊天/首次载入完成都会触发），再补一次
  if (!booted) {
    let tries = 0;
    bootPollTimer = setInterval(() => {
      tries++;
      if (bootAfterChatReady() || tries > 40) { clearInterval(bootPollTimer); bootPollTimer = null; if (tries > 40) warn('等待聊天就绪超时，跳过一次预置（不影响已有设定）。'); }
    }, 250);
  }

  bootToastTimer = setTimeout(() => {
    bootToastTimer = null;
    if (tornDown) return;
    const n = countItems(readBase());
    // 存储自检：确认「读到的元数据对象」可用，并提示落盘能力
    let metaOk = false, saveOk = false;
    try { const c = ctx(); metaOk = !!c.chatMetadata; saveOk = typeof c.saveMetadata === 'function'; } catch (e) {}
    log('存储自检：元数据对象 =', metaOk ? '就绪' : '不可用', '｜落盘接口 =', saveOk ? 'saveMetadata' : '缺失');
    toast('success', `世界基底（自动）已加载${TH_OK ? '，点「' + BTN_NAME + '」编辑设定' : ''}（当前 ${n} 条设定）`);
  }, 300);
  if (typeof globalThis.$ === 'function') { try { globalThis.$(() => { if (!tornDown) inject(); }); } catch (e) {} }
  return { teardown, openPanel, inject, version: VERSION };
}
