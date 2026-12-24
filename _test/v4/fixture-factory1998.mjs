/* ============================================================
 * 纯 v4 结构测试夹具：东北纺织厂 1998
 * ------------------------------------------------------------
 * v4.2 起已移除 4.0 之前的旧版迁移器，相关测试统一直接构造 v4 状态。
 * ============================================================ */
import { createEmptyState, createEntity, createRelation } from '../../src/core/schema.js';

export function createFactory1998State() {
  const s = createEmptyState({ genrePreset: 'general' });
  s.scene.inWorldTime = '1998年11月 傍晚';
  s.scene.locationName = '澡堂';
  s.scene.atmosphere = '下班后蒸汽弥漫';

  const entities = [
    createEntity({
      id: 'ent_chen',
      catId: 'cat_char',
      name: '陈建国',
      aliases: ['老陈'],
      summary: '老机修工，患尘肺多年，掌握当年仓库账本线索。',
      state: { statusText: '咳嗽加重', locationText: '机修车间' },
    }),
    createEntity({
      id: 'ent_sun',
      catId: 'cat_char',
      name: '孙玉梅',
      aliases: ['孙秘书'],
      summary: '厂办秘书，手里攥着下岗名单与药费报销审批单。',
      state: { statusText: '整理名单', locationText: '厂办' },
    }),
    createEntity({
      id: 'ent_lin',
      catId: 'cat_char',
      name: '林晚',
      summary: '年轻纺织女工，陈建国的徒弟，正在暗查工伤赔付。',
      state: { statusText: '值夜班', locationText: '细纱车间' },
    }),
    createEntity({
      id: 'ent_fac_union',
      catId: 'cat_faction',
      name: '红星纺织厂厂办',
      summary: '厂内行政中枢，统筹改制、下岗名单与医疗报销。',
    }),
    createEntity({
      id: 'ent_fac_repair',
      catId: 'cat_faction',
      name: '机修班',
      summary: '技术老工人聚集地，消息灵通且抱团。',
    }),
    createEntity({
      id: 'ent_item_list',
      catId: 'cat_item',
      name: '下岗名单',
      summary: '决定年末去留的敏感文件。',
    }),
    createEntity({
      id: 'ent_item_ledger',
      catId: 'cat_item',
      name: '旧仓库钥匙',
      summary: '遗落在旧铁柜里的铜钥匙，暂无明确归属。',
    }),
    createEntity({
      id: 'ent_geo_bath',
      catId: 'cat_geo',
      name: '大澡堂',
      summary: '工人下班聊消息的聚集地，门口摆着一排竹牌。',
    }),
    createEntity({
      id: 'ent_rule_curfew',
      catId: 'cat_rules',
      name: '厂区夜间门禁',
      summary: '晚十点后凭值班证进出大门。',
    }),
    createEntity({
      id: 'ent_hist_fire',
      catId: 'cat_history',
      name: '1995年原料仓火情',
      summary: '造成账册损毁，此后厂里很少再提。',
    }),
  ];

  for (const e of entities) {
    s.entities[e.id] = e;
  }
  s.scene.presentEntityIds = ['ent_chen'];

  const rels = [
    createRelation({ id: 'rel_chen_lin', fromId: 'ent_chen', toId: 'ent_lin', labelAB: '师父', labelBA: '徒弟', group: '社会' }),
    createRelation({ id: 'rel_chen_sun', fromId: 'ent_chen', toId: 'ent_sun', labelAB: '催讨报销', labelBA: '拖延审批', group: '冲突' }),
    createRelation({ id: 'rel_sun_fac', fromId: 'ent_sun', toId: 'ent_fac_union', labelAB: '任职秘书', labelBA: '核心文书', group: '归属' }),
    createRelation({ id: 'rel_chen_repair', fromId: 'ent_chen', toId: 'ent_fac_repair', labelAB: '班组骨干', labelBA: '成员', group: '归属' }),
    createRelation({ id: 'rel_sun_list', fromId: 'ent_item_list', toId: 'ent_sun', labelAB: '保管', labelBA: '持有', group: '归属' }),
  ];

  for (const r of rels) {
    s.relations[r.id] = r;
  }

  return s;
}
