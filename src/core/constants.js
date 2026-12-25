/* ============================================================
 * 世界基底（自动）v4.0 · 核心常量与八面隔离定义
 * ------------------------------------------------------------
 * 严格遵循八面隔离清单：所有运行时键、注入槽、DOM/CSS 前缀
 * 统一使用 wb4_* 命名空间，与旧版 sjda_* / tsxt_* 及第三方
 * MVU stat_data 彻底隔离。
 * ============================================================ */

export const WB4_VERSION = '5.0.2';
export const SCHEMA_VERSION = 4;
export const USER_TOKEN = '__USER__';

export const KEYS = Object.freeze({
  CHAT_STATE: 'wb4_state',
  CHAT_OPS: 'wb4_ops',
  CHAT_TRASH: 'wb4_trash',
  CHAT_TPL_USED: 'wb4_tpl_used',
  CHAT_NO_AUTO_TPL: 'wb4_noauto',
  GLOBAL_SETTINGS: 'world_base_v4',
  GLOBAL_TEMPLATES: 'wb4_templates',
  GLOBAL_ITEM_TPLS: 'wb4_itemtpls',
  GLOBAL_REL_TYPES: 'wb4_reltypes',
  GLOBAL_SUBAPI: 'wb4_subapi',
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
  SPECIAL_SYSTEM: 'special_system',
  GOD_ON: 'god_mode',
  GOD_OFF: 'god_mode_off',
});

export const CATEGORY_ROLES = Object.freeze({
  RULE: 'rule',
  LOCATION: 'location',
  FACTION: 'faction',
  CHARACTER: 'character',
  ITEM: 'item',
  HISTORY: 'history',
  OTHER: 'other',
});

export const DEFAULT_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'cat_rules', name: '世界规则', role: CATEGORY_ROLES.RULE, fixed: true, isRuleCategory: true, order: 0 }),
  Object.freeze({ id: 'cat_geo', name: '地理环境', role: CATEGORY_ROLES.LOCATION, fixed: true, isRuleCategory: false, order: 1 }),
  Object.freeze({ id: 'cat_faction', name: '势力组织', role: CATEGORY_ROLES.FACTION, fixed: true, isRuleCategory: false, order: 2 }),
  Object.freeze({ id: 'cat_char', name: '角色', role: CATEGORY_ROLES.CHARACTER, fixed: true, isRuleCategory: false, order: 3 }),
  Object.freeze({ id: 'cat_item', name: '器物', role: CATEGORY_ROLES.ITEM, fixed: true, isRuleCategory: false, order: 4 }),
  Object.freeze({ id: 'cat_history', name: '历史', role: CATEGORY_ROLES.HISTORY, fixed: true, isRuleCategory: false, order: 5 }),
  Object.freeze({ id: 'cat_other', name: '其他', role: CATEGORY_ROLES.OTHER, fixed: true, isRuleCategory: false, order: 6 }),
]);

export const CATEGORY_SYNONYM_MAP = Object.freeze({
  // 角色
  '角色': 'cat_char', '人物': 'cat_char', '人物档案': 'cat_char', '角色档案': 'cat_char',
  'npc': 'cat_char', '伙伴': 'cat_char', '宠物': 'cat_char', '灵宠': 'cat_char',
  '坐骑': 'cat_char', '生物': 'cat_char', '随从': 'cat_char',
  'character': 'cat_char', 'characters': 'cat_char', 'person': 'cat_char',
  'people': 'cat_char', 'pet': 'cat_char', 'creature': 'cat_char',
  // 势力组织
  '势力组织': 'cat_faction', '势力': 'cat_faction', '组织': 'cat_faction', '阵营': 'cat_faction',
  '门派': 'cat_faction', '帮派': 'cat_faction', '宗门': 'cat_faction', '家族': 'cat_faction',
  '机构': 'cat_faction', '团体': 'cat_faction', '派系': 'cat_faction', '公司': 'cat_faction',
  '部门': 'cat_faction', '单位': 'cat_faction',
  'faction': 'cat_faction', 'factions': 'cat_faction', 'organization': 'cat_faction',
  'org': 'cat_faction', 'guild': 'cat_faction', 'clan': 'cat_faction',
  // 器物
  '器物': 'cat_item', '物品': 'cat_item', '道具': 'cat_item', '装备': 'cat_item',
  '武器': 'cat_item', '法宝': 'cat_item', '宝物': 'cat_item', '工具': 'cat_item',
  '载具': 'cat_item', '信物': 'cat_item', '文献': 'cat_item', '典籍': 'cat_item',
  'item': 'cat_item', 'items': 'cat_item', 'artifact': 'cat_item',
  'weapon': 'cat_item', 'equipment': 'cat_item', 'object': 'cat_item',
  // 地理环境
  '地理环境': 'cat_geo', '地理': 'cat_geo', '地点': 'cat_geo', '场景': 'cat_geo',
  '区域': 'cat_geo', '建筑': 'cat_geo', '城市': 'cat_geo', '世界地理': 'cat_geo',
  '场所': 'cat_geo',
  'location': 'cat_geo', 'locations': 'cat_geo', 'place': 'cat_geo',
  'places': 'cat_geo', 'geo': 'cat_geo', 'region': 'cat_geo',
  // 世界规则
  '世界规则': 'cat_rules', '规则': 'cat_rules', '法则': 'cat_rules', '世界观': 'cat_rules',
  '世界设定': 'cat_rules', '体系': 'cat_rules', '铁律': 'cat_rules',
  'rule': 'cat_rules', 'rules': 'cat_rules', 'world_rule': 'cat_rules', 'lore_rule': 'cat_rules',
  // 历史
  '历史': 'cat_history', '历史事件': 'cat_history', '大事记': 'cat_history',
  '往事': 'cat_history', '传说': 'cat_history',
  'history': 'cat_history', 'timeline': 'cat_history', 'event': 'cat_history',
  // 其他
  '其他': 'cat_other', '杂项': 'cat_other', '未分类': 'cat_other', 'other': 'cat_other', 'misc': 'cat_other',
});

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
  MAX_QUESTIONS_PER_FLOOR: 1,
  WE_MAX_OPS: 8,
  WE_MAX_NEW_DEFAULT: 1,
  WE_MAX_NEW_WITH_GOAL: 3,
  WE_MAX_CHRONICLE_PER_TURN: 2,
  WE_MAX_THREAD_PER_TURN: 2,
  WE_GOAL_CONTEXT_MAX_CHARS: 6000,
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
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  BLOCKED_LINE: 'BLOCKED_LINE',
});

export const HIGH_RISK_LABELS = Object.freeze({
  DELETE: '删除条目',
  LOCKED: '已锁定保护',
  WORLD_RULE: '世界规则变动',
  CORE_CANON_REWRITE: '改写基础设定',
  MAJOR_REL_CHANGE: '重大关系变动',
  CONFLICT: '与已有设定冲突',
  AMBIGUOUS_TARGET: '同名目标待确认',
  AI_QUESTION: 'AI 提问待确认',
  QUOTA_EXCEEDED: '超出本轮新增上限',
  BLOCKED_LINE: '写入行被拦截',
});

export const OP_LABELS = Object.freeze({
  entity_create: '新建条目',
  entity_patch_state: '更新当前状态',
  entity_patch_canon: '修改基础设定',
  entity_delete: '删除条目',
  relation_upsert: '更新关系',
  relation_delete: '删除关系',
  chronicle_append: '新增编年史',
  thread_upsert: '更新伏笔线索',
  goal_progress: '更新设定方向',
  alias_add: '补充别名',
});

export function getRiskLabel(reason) {
  const key = String(reason || '').trim();
  return HIGH_RISK_LABELS[key] || key || '待确认';
}

export function getOpLabel(opType) {
  const key = String(opType || '').trim();
  return OP_LABELS[key] || key || '变更';
}

export function getGenrePreset(presetId) {
  return GENRE_PRESETS.find((p) => p.id === presetId) || GENRE_PRESETS[0];
}
