/**
 * 配置枚举「单源」护栏。
 *
 * ① `tools/config/config_enums.json` 是 zcds 配置枚举的登记单：表里出现的每个值都必须登记，
 *    否则说明策划新加了一个值、代码还没跟进，运行时只会静默走默认分支。
 * ② `ZCConfigEnums.ts` 必须与登记单渲染结果逐字一致：它是生成物，手改会在下次导表被覆盖。
 * ③ 生成物是唯一真源，业务模块只做 re-export；改取值先改登记单，再跑生成脚本。
 * ④ 展示名/美术资源键由 `cardUiArt*` 四张表生成 `ZCConfigEnumMeta.ts`，不再维护手写标签模块。
 */
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { buildEnumMeta, renderEnumMeta } from '../tools/config/gen_config_enum_meta.mjs';
import { renderModule, validateConfigEnums } from '../tools/config/gen_config_enums.mjs';

const REPOSITORY_ROOT = resolve(import.meta.dirname, '..');
const MANIFEST_PATH = resolve(REPOSITORY_ROOT, 'tools', 'config', 'config_enums.json');
const TABLE_DIRECTORY = resolve(REPOSITORY_ROOT, 'assets', 'remoteRef');
const GENERATED_PATH = resolve(
    REPOSITORY_ROOT, 'assets', 'script', 'app', 'generated', 'refGen', 'ZCConfigEnums.ts',
);
const META_GENERATED_PATH = resolve(
    REPOSITORY_ROOT, 'assets', 'script', 'app', 'generated', 'refGen', 'ZCConfigEnumMeta.ts',
);

test('配置表里出现的枚举值全部已在 config_enums.json 登记', () => {
    const { errors } = validateConfigEnums(MANIFEST_PATH, TABLE_DIRECTORY);
    assert.deepEqual(errors, [], errors.join('\n'));
});

test('open 表 visibleCondition/condition 的条件类型全部收进 ZCEntranceConditionType', async () => {
    const rows = JSON.parse(readFileSync(resolve(TABLE_DIRECTORY, 'open.json'), 'utf8')) as {
        visibleCondition?: { type?: string }[];
        condition?: { type?: string }[];
    }[];
    const used = new Set<string>();
    for (const row of rows) {
        for (const condition of [...(row.visibleCondition ?? []), ...(row.condition ?? [])]) {
            if (condition?.type) used.add(condition.type);
        }
    }
    const generated = await import('../assets/script/app/generated/refGen/ZCConfigEnums');
    const registered = new Set<string>(Object.values(generated.ZCEntranceConditionType));
    const missing = [...used].filter((type) => !registered.has(type));
    assert.deepEqual(missing, [], 'open 表条件类型必须全部登记到 ZCEntranceConditionType');
});

test('ZCConfigEnums.ts 与登记单渲染结果一致，手改会被发现', () => {
    const { manifest, definitions } = validateConfigEnums(MANIFEST_PATH, TABLE_DIRECTORY);
    const expected = renderModule(manifest, definitions);
    const actual = readFileSync(GENERATED_PATH, 'utf8');
    assert.equal(actual, expected, '生成物被手改或未重新生成，跑 npm run config:enums');
});

test('ZCConfigEnumMeta.ts 与四张卡牌美术表的展示名/资源键一致', () => {
    const { meta, errors } = buildEnumMeta(TABLE_DIRECTORY, MANIFEST_PATH);
    assert.deepEqual(errors, [], errors.join('\n'));
    const actual = readFileSync(META_GENERATED_PATH, 'utf8');
    assert.equal(actual, renderEnumMeta(meta), '展示元数据被手改或未重新生成，跑 npm run config:enum-meta');
});

test('配表校验拒绝同一张卡牌美术表内去除空白后重复的展示名', t => {
    const fixture = mkdtempSync(resolve(tmpdir(), 'demo38-enum-meta-'));
    t.after(() => rmSync(fixture, { recursive: true, force: true }));
    for (const table of ['cardUiArtType', 'cardUiArtCamp', 'cardUiArtRarity']) {
        copyFileSync(resolve(TABLE_DIRECTORY, `${table}.json`), resolve(fixture, `${table}.json`));
    }
    writeFileSync(resolve(fixture, 'cardUiArtClass.json'), JSON.stringify([
        { enumId: 1, class: 'archer', name: '射手' },
        { enumId: 2, class: 'warrior', name: ' 射手 ' },
        { enumId: 3, class: 'mage', name: '法师' },
        { enumId: 4, class: 'tank', name: '坦克' },
    ]));
    const { errors } = buildEnumMeta(fixture, MANIFEST_PATH);
    assert.deepEqual(errors, ['cardUiArtClass[1] name 重复：射手']);
});

test('数字枚举一律生成 export enum，不再附带 typeof 联合别名', () => {
    const { manifest } = validateConfigEnums(MANIFEST_PATH, TABLE_DIRECTORY);
    const generated = readFileSync(GENERATED_PATH, 'utf8');
    for (const [name, definition] of Object.entries(manifest.enums)) {
        if (definition.type !== 'number') continue;
        assert.match(generated, new RegExp(`export enum ${name} \\{`), `${name} 应使用 enum`);
        assert.doesNotMatch(
            generated,
            new RegExp(`export type ${name} = \\(typeof ${name}\\)\\[keyof typeof ${name}\\]`),
            `${name} 不应再生成 typeof 联合别名`,
        );
    }
});

test('卡牌维度枚举来自生成物，业务模块不再手写第二份', async () => {
    const generated = await import('../assets/script/app/generated/refGen/ZCConfigEnums');
    const catalog = await import('../assets/script/app/zcds/model/ZCCombatCatalog');
    assert.equal(catalog.ZCCardType, generated.ZCCardType, '卡牌类型必须是同一个引用');
    assert.deepEqual(
        catalog.ZC_ATTACK_TRAITS,
        [1, 2, 3, 4],
        '职业顺序是受击特效目录的约定顺序，改表时必须同步确认',
    );
    assert.deepEqual(catalog.ZC_CARD_RARITIES, [4, 3, 2, 1], '品级从金到绿，值直接是 1..4 档位');
    assert.deepEqual(catalog.ZC_CAMP_TRAITS, [1, 2, 3, 4], '阵营 1..4');
    assert.deepEqual(
        catalog.ZC_CARD_RARITIES,
        Object.values(generated.ZCCardRarity).filter((value) => typeof value === 'number'),
        '品级数组必须由枚举派生，不再单独登记',
    );
    // 羁绊不再有私有枚举：效果类型统一由「J-技能表 / 修改器」的 id 表达。
    assert.equal('ZCBondEffectType' in generated, false, 'pvpBond 不登记效果枚举，效果挂修改器 id');
    const generatedSource = readFileSync(GENERATED_PATH, 'utf8');
    assert.doesNotMatch(generatedSource, /export const ZC_[A-Z_]+: readonly .+\[\] = \[/,
        '生成物不得再输出枚举数组，业务侧应从枚举派生');
    assert.doesNotMatch(generatedSource, /export const ZC_\w+_NAMES\b/,
        'ZCConfigEnums.ts 只放数字枚举，中文标签移到 ZCConfigEnumMeta.ts');
    assert.ok(existsSync(META_GENERATED_PATH), '展示元数据必须由配置表生成');
    assert.equal(existsSync(resolve(REPOSITORY_ROOT, 'assets/script/app/zcds/model/ZCConfigEnumLabels.ts')), false,
        '禁止再新增手写枚举标签模块');
});
