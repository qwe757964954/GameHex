/**
 * 配置枚举「单源」护栏。
 *
 * ① `tools/config/config_enums.json` 是 zcds 配置枚举的登记单：表里出现的每个值都必须登记，
 *    否则说明策划新加了一个值、代码还没跟进，运行时只会静默走默认分支。
 * ② `ZCConfigEnums.ts` 必须与登记单渲染结果逐字一致：它是生成物，手改会在下次导表被覆盖。
 * ③ 生成物是唯一真源，业务模块只做 re-export；改取值先改登记单，再跑生成脚本。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { renderModule, validateConfigEnums } from '../tools/config/gen_config_enums.mjs';

const REPOSITORY_ROOT = resolve(import.meta.dirname, '..');
const MANIFEST_PATH = resolve(REPOSITORY_ROOT, 'tools', 'config', 'config_enums.json');
const TABLE_DIRECTORY = resolve(REPOSITORY_ROOT, 'assets', 'remoteRef');
const GENERATED_PATH = resolve(
    REPOSITORY_ROOT, 'assets', 'script', 'app', 'generated', 'refGen', 'ZCConfigEnums.ts',
);

test('配置表里出现的枚举值全部已在 config_enums.json 登记', () => {
    const { errors } = validateConfigEnums(MANIFEST_PATH, TABLE_DIRECTORY);
    assert.deepEqual(errors, [], errors.join('\n'));
});

test('ZCConfigEnums.ts 与登记单渲染结果一致，手改会被发现', () => {
    const { manifest, definitions } = validateConfigEnums(MANIFEST_PATH, TABLE_DIRECTORY);
    const expected = renderModule(manifest, definitions);
    const actual = readFileSync(GENERATED_PATH, 'utf8');
    assert.equal(actual, expected, '生成物被手改或未重新生成，跑 npm run config:enums');
});

test('卡牌维度枚举来自生成物，业务模块不再手写第二份', async () => {
    const generated = await import('../assets/script/app/generated/refGen/ZCConfigEnums');
    const catalog = await import('../assets/script/app/zcds/model/ZCCombatCatalog');
    assert.equal(catalog.ZCCardType, generated.ZCCardType, '卡牌类型必须是同一个引用');
    assert.deepEqual(
        catalog.ZC_ATTACK_TRAITS,
        ['射手', '战士', '法师', '坦克'],
        '职业顺序是受击特效目录的约定顺序，改表时必须同步确认',
    );
    assert.equal(catalog.ZC_CARD_RARITIES, generated.ZC_CARD_RARITIES, '品级数组必须是同一个引用');
});
