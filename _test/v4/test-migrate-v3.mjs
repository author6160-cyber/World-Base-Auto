import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEGACY_KEYS } from '../../src/core/constants.js';
import {
  detectLegacyV3,
  migrateV3ChatMetadata,
  migrateV3PortableJson,
  migrateV3TemplateBackup,
} from '../../src/core/migrate-v3.js';
import { resolveEntityRef } from '../../src/core/schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('=== [v4] test-migrate-v3.mjs ===');

test('migrate real _docs/样例-东北纺织厂1998.json cleanly', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, '_docs/样例-东北纺织厂1998.json'), 'utf8'));
  const { state, report } = migrateV3PortableJson(raw);

  assert.equal(report.entities, 26, '3 rules + 5 geo + 4 factions + 10 chars + 2 items + 2 history = 26');
  assert.equal(report.relations, 10, 'all 10 valid relations migrated');
  assert.equal(report.skippedRelations, 0);
  assert.deepEqual(report.ignoredLegacyFields, ['心气']);

  const ruleEnt = resolveEntityRef(state, '厂里说了算').entity;
  assert.ok(ruleEnt);
  assert.equal(ruleEnt.flags.alwaysOn, true, 'rule without triggers stays alwaysOn');

  const charEnt = resolveEntityRef(state, '陈建国').entity;
  assert.ok(charEnt);
  assert.equal(charEnt.flags.alwaysOn, false);
  assert.deepEqual(charEnt.aliases, ['陈建国', '爸', '老陈']);
  assert.equal(charEnt.meta.stickyHint, 3);
  assert.ok(charEnt.lod.l0.includes('陈建国'));
  assert.ok(charEnt.lod.l1.length > 0);
  assert.equal(charEnt.catId, 'cat_char', 'legacy 人物 must migrate into fixed cat_char');
  assert.equal(state.categories.find((c) => c.id === 'cat_char').name, '角色');
  assert.equal(state.categories.some((c) => c.name === '人物'), false, 'must NOT create duplicate 人物 category');
});

test('migrate real _docs/样例-模板库.json including malformed trailing relation row', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, '_docs/样例-模板库.json'), 'utf8'));
  const out = migrateV3TemplateBackup(raw);

  assert.equal(out.baseTemplates.length, 1);
  assert.equal(out.baseTemplates[0].name, '都市-林洋');
  assert.equal(out.reports[0].entities, 9); // 1 school + 8 chars
  assert.equal(out.reports[0].relations, 11);
  assert.equal(out.reports[0].skippedRelations, 1, 'trailing relation row without 关系 object should be skipped safely');
  assert.ok(resolveEntityRef(out.baseTemplates[0].state, '李宸').entity);
});

test('non-destructive migrateV3ChatMetadata preserves legacy sjda_*/tsxt_* keys', () => {
  const legacyMeta = {
    [LEGACY_KEYS.BASE]: JSON.stringify({
      v: 1,
      cats: [
        {
          id: 'c_rules',
          name: '世界规则',
          items: [{ id: 'r1', title: '不许撒谎', body: '违者失声。' }],
        },
        {
          id: 'c_char',
          name: '人物',
          items: [
            { id: 'p1', title: '陈建国', body: '老工人', trigger: ['老陈'], sticky: 3, lock: true },
            { id: 'p2', title: '林晚', body: '记者', trigger: ['小晚'], follow: true },
          ],
        },
        {
          id: 'c_rel',
          name: '人物关系',
          items: [
            { id: 'rel1', title: '陈建国 ↔ 林晚', rel: { a: 'p1', b: 'p2', ab: '线人', ba: '记者' } },
          ],
        },
      ],
    }),
    [LEGACY_KEYS.GOALS]: JSON.stringify({
      v: 4,
      list: [
        { id: 'g1', kind: 'build', text: '补两名医生', cat: '人物', need: 2, on: true, done: false, from: 0, base: 2 },
        { id: 'g2', kind: 'auto', text: '查出内鬼', cat: '', need: 0, on: true, done: true, from: 3, base: 0 },
      ],
    }),
    [LEGACY_KEYS.DIRECTOR]: JSON.stringify({ v: 1, at: 5, text: '让林晚当面质问陈建国' }),
    [LEGACY_KEYS.GOD]: JSON.stringify({ v: 1, on: false, offFrom: 4 }),
  };
  const legacySnapshot = JSON.stringify(legacyMeta);
  const det = detectLegacyV3(legacyMeta, { [LEGACY_KEYS.TEMPLATES]: '{"v":2}' });
  assert.equal(det.found, true);
  assert.equal(det.chatKeys.length, 4);
  assert.equal(det.globalKeys.length, 1);

  const { state, report } = migrateV3ChatMetadata(legacyMeta);
  assert.equal(JSON.stringify(legacyMeta), legacySnapshot, 'legacy metadata must remain untouched');
  assert.equal(report.entities, 3);
  assert.equal(report.relations, 1);
  assert.equal(report.goals, 2);
  assert.equal(report.directorMigrated, true);
  assert.equal(report.godMigrated, true);

  assert.equal(resolveEntityRef(state, '陈建国').entity.flags.locked, true);
  assert.equal(resolveEntityRef(state, '林晚').entity.meta.followHint, true);
  assert.equal(state.goals.g1.need, 2);
  assert.equal(state.goals.g2.done, true);
  assert.equal(state.director.note.at, 5);
  assert.equal(state.director.note.text, '让林晚当面质问陈建国');
  assert.equal(state.director.godMode.offFrom, 4);
});

console.log(`ALL PASSED (${passed} tests)`);
