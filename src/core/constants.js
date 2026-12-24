/* ============================================================
 * 世界基底（自动）v4.0 · 核心常量与八面隔离定义
 * ------------------------------------------------------------
 * 严格遵循八面隔离清单：所有运行时键、注入槽、DOM/CSS 前缀
 * 统一使用 wb4_* 命名空间，与旧版 sjda_* / tsxt_* 及第三方
 * MVU stat_data 彻底隔离。
 * ============================================================ */

export const WB4_VERSION = '4.0.0-alpha.1';
export const SCHEMA_VERSION = 4;
export const USER_TOKEN = '__USER__';
export const REL_CAT_NAME = '人物关系';

export const KEYS = Object.freeze({
  CHAT_STATE: 'wb4_state',
  CHAT_OPS: 'wb4_ops',
  CHAT_TRASH: 'wb4_trash',
  GLOBAL_SETTINGS: 'world_base_v4',
  GLOBAL_TEMPLATES: 'wb4_templates',
  GLOBAL_ITEM_TPLS: 'wb4_itemtpls',
  GLOBAL_REL_TYPES: 'wb4_reltypes',
  GLOBAL_SUBAPI: 'wb4_subapi',
});

export const LEGACY_KEYS = Object.freeze({
  BASE: 'sjda_base',
  HITS: 'sjda_hits',
  GOALS: 'sjda_setgoals',
  FEEDBACK: 'sjda_feedback',
  OPS: 'sjda_ops',
  TRASH: 'sjda_trash',
  TEMPLATES: 'sjda_templates',
  ITEM_TPLS: 'sjda_itemtpls',
  REL_TYPES: 'sjda_reltypes',
  DIRECTOR: 'tsxt_director',
  DIRECTOR_LAST: 'tsxt_director_last',
  GOD: 'tsxt_god',
});

export const SLOTS = Object.freeze({
  RULES_TOP: 'wb4_rules_top',
  CANON_MID: 'wb4_canon_mid',
  SCENE_D1: 'wb4_scene_d1',
  DIRECTOR_D0: 'wb4_director_d0',
});

export const DOM = Object.freeze({
  PANEL_ID: 'wb4-panel',
  HUD_BALL_ID: 'wb4-hud-ball',
  MENU_WRAP_ID: 'wb4-ext-menu-wrap',
  SETTINGS_ID: 'wb4-ext-settings',
  CSS_PREFIX: 'wb4-',
});

export const TAGS = Object.freeze({
  SCENE: 'scene_now',
  ENTITIES: 'world_entities',
  SECRETS: 'secret_boundaries',
  CHRONICLE: 'chronicle',
  THREADS: 'active_threads',
  INDEX: 'world_index',
  DIRECTOR: 'director_note',
  GOD_ON: 'god_mode',
  GOD_OFF: 'god_mode_off',
});

export const DEFAULT_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'cat_rules', name: '世界规则', isRuleCategory: true, order: 0 }),
  Object.freeze({ id: 'cat_geo', name: '地理环境', isRuleCategory: false, order: 1 }),
  Object.freeze({ id: 'cat_faction', name: '势力组织', isRuleCategory: false, order: 2 }),
  Object.freeze({ id: 'cat_char', name: '人物', isRuleCategory: false, order: 3 }),
  Object.freeze({ id: 'cat_item', name: '器物', isRuleCategory: false, order: 4 }),
  Object.freeze({ id: 'cat_history', name: '历史', isRuleCategory: false, order: 5 }),
  Object.freeze({ id: 'cat_other', name: '其他', isRuleCategory: false, order: 6 }),
]);

export const BUILTIN_REL_TYPES = Object.freeze([
  Object.freeze({ group: '亲属', labelAB: '父亲', labelBA: '子女', sym: false }),
  Object.freeze({ group: '亲属', labelAB: '母亲', labelBA: '子女', sym: false }),
  Object.freeze({ group: '亲属', labelAB: '夫妻', labelBA: '夫妻', sym: true }),
  Object.freeze({ group: '亲属', labelAB: '兄弟', labelBA: '兄弟', sym: true }),
  Object.freeze({ group: '亲属', labelAB: '姐妹', labelBA: '姐妹', sym: true }),
  Object.freeze({ group: '亲属', labelAB: '亲属', labelBA: '亲属', sym: true }),
  Object.freeze({ group: '社会', labelAB: '朋友', labelBA: '朋友', sym: true }),
  Object.freeze({ group: '社会', labelAB: '恋人', labelBA: '恋人', sym: true }),
  Object.freeze({ group: '社会', labelAB: '同事', labelBA: '同事', sym: true }),
  Object.freeze({ group: '社会', labelAB: '同学', labelBA: '同学', sym: true }),
  Object.freeze({ group: '社会', labelAB: '宿敌', labelBA: '宿敌', sym: true }),
  Object.freeze({ group: '组织', labelAB: '上级', labelBA: '下属', sym: false }),
  Object.freeze({ group: '组织', labelAB: '师傅', labelBA: '徒弟', sym: false }),
  Object.freeze({ group: '组织', labelAB: '同门', labelBA: '同门', sym: true }),
]);

export const GENRE_PRESETS = Object.freeze([
  Object.freeze({
    id: 'general',
    name: '通用叙事',
    description: '适用于大多数日常、群像与自由题材角色扮演。',
    stateFields: Object.freeze([
      Object.freeze({ key: 'location', label: '位置', placeholder: '如 城南旧码头' }),
      Object.freeze({ key: 'condition', label: '状态/伤势', placeholder: '如 完好 / 右臂擦伤' }),
      Object.freeze({ key: 'mood', label: '情绪', placeholder: '如 警惕 / 平静' }),
      Object.freeze({ key: 'outfit', label: '装束', placeholder: '如 深蓝工装' }),
      Object.freeze({ key: 'holding', label: '随身物品', placeholder: '如 锈钥匙' }),
    ]),
  }),
  Object.freeze({
    id: 'modern',
    name: '现代都市',
    description: '适合现代校园、职场、生活流与都市情感剧本。',
    stateFields: Object.freeze([
      Object.freeze({ key: 'location', label: '位置', placeholder: '如 公司茶水间' }),
      Object.freeze({ key: 'mood', label: '情绪', placeholder: '如 烦躁 / 期待' }),
      Object.freeze({ key: 'outfit', label: '穿着', placeholder: '如 黑色风衣' }),
      Object.freeze({ key: 'holding', label: '持物', placeholder: '如 车钥匙、文件袋' }),
      Object.freeze({ key: 'finance', label: '财务/资金', placeholder: '如 手头紧张' }),
      Object.freeze({ key: 'social', label: '手机/社交动态', placeholder: '如 收到三条未读' }),
    ]),
  }),
  Object.freeze({
    id: 'ancient',
    name: '古风权谋',
    description: '适合朝堂争斗、江湖门阀、宅斗与历史架空。',
    stateFields: Object.freeze([
      Object.freeze({ key: 'location', label: '所在处所', placeholder: '如 吏部值房' }),
      Object.freeze({ key: 'condition', label: '身体状况', placeholder: '如 风寒未愈' }),
      Object.freeze({ key: 'rank', label: '官职/爵位', placeholder: '如 从四品侍郎' }),
      Object.freeze({ key: 'stance', label: '明面立场', placeholder: '如 中立观望' }),
      Object.freeze({ key: 'leverage', label: '暗中筹码', placeholder: '如 盐铁密账' }),
      Object.freeze({ key: 'token', label: '随身信物', placeholder: '如 玄铁腰牌' }),
    ]),
  }),
  Object.freeze({
    id: 'fantasy',
    name: '奇幻/仙侠',
    description: '适合修真、西幻冒险、领主争霸与规则系超凡世界。',
    stateFields: Object.freeze([
      Object.freeze({ key: 'location', label: '位置', placeholder: '如 外门丹房' }),
      Object.freeze({ key: 'realm', label: '境界/修为', placeholder: '如 筑基中期' }),
      Object.freeze({ key: 'condition', label: '灵力/伤势', placeholder: '如 灵力余六成' }),
      Object.freeze({ key: 'artifacts', label: '功法/法宝', placeholder: '如 青竹剑、敛息诀' }),
      Object.freeze({ key: 'reputation', label: '宗门声望', placeholder: '如 崭露头角' }),
      Object.freeze({ key: 'karma', label: '因果印记', placeholder: '如 欠长老一人情' }),
    ]),
  }),
  Object.freeze({
    id: 'scifi',
    name: '科幻/赛博',
    description: '适合赛博朋克、太空歌剧、末日废土与机甲题材。',
    stateFields: Object.freeze([
      Object.freeze({ key: 'location', label: '位置', placeholder: '如 下城区暗巷' }),
      Object.freeze({ key: 'cyber', label: '义体/耐久', placeholder: '如 义眼过热警告' }),
      Object.freeze({ key: 'clearance', label: '接入权限', placeholder: '如 二级临时通行' }),
      Object.freeze({ key: 'gear', label: '装备/芯片', placeholder: '如 破译插片' }),
      Object.freeze({ key: 'wanted', label: '通缉/信用评级', placeholder: '如 灰名单/低风险' }),
    ]),
  }),
  Object.freeze({
    id: 'mystery',
    name: '悬疑/推理',
    description: '适合刑侦、密室、怪谈调查与多线伏笔叙事。',
    stateFields: Object.freeze([
      Object.freeze({ key: 'location', label: '位置', placeholder: '如 档案室三号库' }),
      Object.freeze({ key: 'alibi', label: '不在场证明', placeholder: '如 自称 22 点在茶楼' }),
      Object.freeze({ key: 'stress', label: '心理压力', placeholder: '如 高度紧绷' }),
      Object.freeze({ key: 'evidence', label: '持有证物', placeholder: '如 撕碎的船票' }),
      Object.freeze({ key: 'suspect', label: '怀疑对象', placeholder: '如 疑心仓库管理员' }),
    ]),
  }),
]);

export const DEFAULT_BUDGET_RATIOS = Object.freeze({
  archive: 0.55,
  chronicle: 0.20,
  threads: 0.15,
  index: 0.10,
});

export const BUDGET_PRESETS = Object.freeze({
  compact: Object.freeze({
    id: 'compact',
    name: '省流档',
    totalTokens: 2000,
    ratios: DEFAULT_BUDGET_RATIOS,
  }),
  balanced: Object.freeze({
    id: 'balanced',
    name: '均衡档',
    totalTokens: 4000,
    ratios: DEFAULT_BUDGET_RATIOS,
  }),
  deep: Object.freeze({
    id: 'deep',
    name: '深度档',
    totalTokens: 6000,
    ratios: DEFAULT_BUDGET_RATIOS,
  }),
});

export const LIMITS = Object.freeze({
  MAX_OPS_WINDOW: 60,
  MAX_AUDIT_LOG: 500,
  MAX_TRASH_PARTIAL: 20,
  MAX_TRASH_SNAPSHOT: 5,
  DIRECTOR_MAX_CHARS: 300,
  GOD_OFF_TURNS: 2,
  CHRONICLE_ARCHIVE_THRESHOLD: 20,
  MAX_ENTITY_NAME: 80,
  MAX_CANON_SUMMARY: 4000,
  MAX_L0: 80,
  MAX_L1: 300,
  MAX_STATUS_TEXT: 600,
  MAX_ALIASES: 24,
  MAX_TAGS: 24,
});

export const OP_TYPES = Object.freeze({
  ENTITY_CREATE: 'entity_create',
  ENTITY_PATCH_STATE: 'entity_patch_state',
  ENTITY_PATCH_CANON: 'entity_patch_canon',
  ENTITY_DELETE: 'entity_delete',
  RELATION_UPSERT: 'relation_upsert',
  RELATION_DELETE: 'relation_delete',
  CHRONICLE_APPEND: 'chronicle_append',
  THREAD_UPSERT: 'thread_upsert',
  GOAL_PROGRESS: 'goal_progress',
  ALIAS_ADD: 'alias_add',
});

export const HIGH_RISK_REASONS = Object.freeze({
  DELETE: 'DELETE',
  LOCKED: 'LOCKED',
  WORLD_RULE: 'WORLD_RULE',
  CORE_CANON_REWRITE: 'CORE_CANON_REWRITE',
  MAJOR_REL_CHANGE: 'MAJOR_REL_CHANGE',
  CONFLICT: 'CONFLICT',
  AMBIGUOUS_TARGET: 'AMBIGUOUS_TARGET',
  AI_QUESTION: 'AI_QUESTION',
});

export function getGenrePreset(presetId) {
  return GENRE_PRESETS.find((p) => p.id === presetId) || GENRE_PRESETS[0];
}
