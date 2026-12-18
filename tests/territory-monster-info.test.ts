import { configSource } from './helpers/config-source';
/**
 * 巡逻宝箱「守护怪小卡」点开的属性面板（2026-12-08 第 143 批）。
 *
 * 用户原话（配图 = 宝箱面板的「守护怪」三格 + 战斗里点兵营弹的面板）：
 * 「点击弹窗弹出怪物卡牌的属性信息，展示形式和战斗中的兵营弹窗形式一致」。
 *
 * ## 判据分三层
 *
 * 1. **模型**：`monsterCard` 的 `unit*` 列 → 五行文案（血量 / 攻击 / 攻击间隔 /
 *    攻击范围 / 移动速度）。顺序与行号是视图按下标写值的唯一真源，钉死。
 * 2. **透传**：`buildTerritoryCampaign` 装配的 `monsterGroupByLevelId` 必须带 `info`，
 *    `buildTerritoryMonsterBoxDetail` 原样交给 `guards[].info` —— 中间丢一环，
 *    面板点开就是空的（零报错）。
 * 3. **prefab**：`Panel/MonsterInfo` 必须是 Panel 的**最后一个**子节点（压在最上层），
 *    尺寸/位置/组件类型/图片都照战斗里那张面板，且图片统一复用 **resources 领地包副本**
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import {
    buildTerritoryMonsterInfo,
    TERRITORY_MONSTER_ATTACK_NAME,
    TERRITORY_MONSTER_INFO_ROW_COUNT,
    territoryMonsterAttackDescription,
} from '../assets/script/app/territory/model/TerritoryMonsterInfo';
import { buildTerritoryCampaign } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import { buildTerritoryMonsterBoxDetail } from '../assets/script/app/territory/model/TerritoryMonsterBoxDetail';
import { TERRITORY_SITE_TYPE, type TerritoryCampaignStage, type TerritorySite } from '../assets/script/app/territory/model/TerritoryMapConfig';
import type { ITerritoryMonsterBoxGroup } from '../assets/script/app/territory/model/TerritoryMonsterBoxConfig';
import { readRefRows } from './helpers/ref-kvc';

const PREFAB = 'assets/resources/ui/territory/TerritoryMonsterBoxPanel.prefab';
const VIEW = 'assets/script/app/territory/view/TerritoryMonsterInfoView.ts';
const PANEL = 'assets/script/app/territory/view/TerritoryMonsterBoxPanel.ts';
const COORD = 'assets/script/app/territory/presentation/TerritoryDetailCoordinator.ts';
/** 视图脚本压缩 uuid（`TerritoryMonsterInfoView.ts.meta` 的 uuid 压缩形式）。 */
const VIEW_TYPE = '0d6c8K/YZ9IZJ4t8UCioGHf';

const src = (path: string): string => readFileSync(path, 'utf8');
/** 去掉注释再断言，避免「注释里写了就算接线」。 */
const body = (path: string): string => src(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ---------------------------------------------------------------------------
// ① 模型：五行文案
// ---------------------------------------------------------------------------

test('模型：五行顺序 = 血量/攻击/攻速/射程/移速，攻速保留两位、非法值归 0', () => {
    const info = buildTerritoryMonsterInfo({
        monsterId: 50014, name: '菇八戒',
        unitMaxHp: 50, unitAttack: 13, unitAttackInterval: 1.8, unitAttackRange: 500, unitMoveSpeed: 32,
    });
    assert.equal(info.monsterId, 50014);
    assert.equal(info.name, '菇八戒');
    assert.deepEqual(info.stats, ['50', '13', '1.8', '500', '32']);
    assert.equal(info.stats.length, TERRITORY_MONSTER_INFO_ROW_COUNT, '行数必须等于面板 Stats 的格子数');

    // 攻速 1.80 / 2.00 的尾零要吃掉（`toFixed(2)` 原样会写成「1.80」）
    assert.equal(buildTerritoryMonsterInfo({
        monsterId: 1, name: 'X', unitMaxHp: 1, unitAttack: 1,
        unitAttackInterval: 2, unitAttackRange: 1, unitMoveSpeed: 1,
    }).stats[2], '2');
    assert.equal(buildTerritoryMonsterInfo({
        monsterId: 1, name: 'X', unitMaxHp: 1, unitAttack: 1,
        unitAttackInterval: 1.5, unitAttackRange: 1, unitMoveSpeed: 1,
    }).stats[2], '1.5');

    // 缺列（老 pvpCard 行 / 表没填）按 0，不许写出 `-1` 或 `NaN`
    assert.deepEqual(buildTerritoryMonsterInfo({
        monsterId: 2, name: '', unitMaxHp: -5, unitAttack: Number.NaN,
        unitAttackInterval: 0, unitAttackRange: -1, unitMoveSpeed: Number.POSITIVE_INFINITY,
    }).stats, ['0', '0', '0', '0', '0']);
});

// ---------------------------------------------------------------------------
// ② 技能栏：只放普通攻击，说明 = 卡名 + 普攻
// ---------------------------------------------------------------------------

test('技能栏：标题恒为「普通攻击」，说明取 pvpSkill.desc，缺省退回卡名 + 普攻', () => {
    const base = {
        monsterId: 50014, name: '菇八戒',
        unitMaxHp: 50, unitAttack: 13, unitAttackInterval: 1.8, unitAttackRange: 500, unitMoveSpeed: 32,
    };
    // 没给 desc（旧夹具 / pvpSkill 缺表）⇒ 退回卡名 + 普攻
    const fallback = buildTerritoryMonsterInfo(base);
    assert.equal(fallback.attackName, TERRITORY_MONSTER_ATTACK_NAME);
    assert.equal(fallback.attackName, '普通攻击');
    assert.equal(fallback.attackDescription, '菇八戒普攻');
    // 给了 desc ⇒ 气泡描述直接用表里的文案（去掉首尾空白）
    const withDesc = buildTerritoryMonsterInfo({ ...base, attackDescription: '  挥锤砸击并配合盾击，命中处带出反击气刃。  ' });
    assert.equal(withDesc.attackName, '普通攻击');
    assert.equal(withDesc.attackDescription, '挥锤砸击并配合盾击，命中处带出反击气刃。');
    // 全空白 desc 也退回兜底
    assert.equal(buildTerritoryMonsterInfo({ ...base, attackDescription: '   ' }).attackDescription, '菇八戒普攻');

    // 卡名缺失 / 全是空白 ⇒ 占位名，不留空说明（气泡 title 为空会点开一片空白）
    for (const name of ['', '   ']) {
        assert.equal(territoryMonsterAttackDescription(name), '守护怪普攻');
    }
    assert.equal(buildTerritoryMonsterInfo({
        monsterId: 2, name: '', unitMaxHp: 1, unitAttack: 1,
        unitAttackInterval: 1, unitAttackRange: 1, unitMoveSpeed: 1,
    }).attackDescription, '守护怪普攻');
});

// ---------------------------------------------------------------------------
// ③ 透传：真表 → 章节装配 → 宝箱详情
// ---------------------------------------------------------------------------

test('★真表：60001 首只守护怪 = 菇八戒，属性与 monsterCard 表逐值一致', () => {
    const rows = readRefRows('monsterCard') as Record<string, unknown>[];
    const card = rows.find((row) => Number(row.id) === 50014);
    assert.ok(card, 'monsterCard 表里没有 50014（菇八戒）—— 表被重导坏了？');

    const campaign = buildTerritoryCampaign(
        readRefRows('levelInfo'), readRefRows('monsterCard'), [], readRefRows('pvpCard'), 1, [], [], [], readRefRows('pvpSkill'),
    );
    const group = campaign.monsterGroupByLevelId.get(60001);
    assert.ok(group && group.length >= 1, '60001 没有守护怪配置');

    const first = group[0];
    assert.equal(first.monsterId, 50014, '60001 首只怪应是 50014');
    assert.equal(first.count, 44, '截图上的「数量：44」就是这一列');
    assert.ok(first.info, '装配时必须带 info，否则点开面板是空的');
    assert.equal(first.info!.name, String(card.name));
    assert.deepEqual(first.info!.stats, [
        String(Math.round(Number(card.unitMaxHp))),
        String(Math.round(Number(card.unitAttack))),
        String(Number(card.unitAttackInterval)),
        String(Math.round(Number(card.unitAttackRange))),
        String(Math.round(Number(card.unitMoveSpeed))),
    ], 'stats 必须逐值对应 monsterCard 的 unit* 五列');
    assert.equal(first.info!.attackName, '普通攻击', '怪物卡统一用「普通攻击」这个普攻名字');
    assert.equal(
        first.info!.attackDescription,
        '挥锤砸击并配合盾击，命中处带出反击气刃。',
        '说明必须取同名 pvpCard 普攻行（菇八戒 68012 → 30271）的 pvpSkill.desc',
    );
});

test('★真表：巡逻宝箱全部守护怪的说明都来自 pvpSkill.desc（没有一张退回兜底）', () => {
    const pvpSkills = readRefRows('pvpSkill') as Record<string, unknown>[];
    const pvpCards = readRefRows('pvpCard') as Record<string, unknown>[];
    const pvpCardByName = new Map(pvpCards.map((row) => [String(row.name).trim(), row]));
    const descOf = new Map(pvpSkills.map((row) => [Number(row.skillId), String(row.desc ?? '').trim()] as const));
    const campaign = buildTerritoryCampaign(
        readRefRows('levelInfo'), readRefRows('monsterCard'), [], pvpCards, 1, [], [], [], pvpSkills,
    );
    const checked = new Set<number>();
    for (const group of campaign.monsterGroupByLevelId.values()) {
        for (const monster of group) {
            const info = monster.info;
            assert.ok(info, `${monster.monsterId} 缺 info`);
            checked.add(monster.monsterId);
            assert.equal(info!.attackName, '普通攻击');
            const card = pvpCardByName.get(info!.name);
            assert.ok(card, `${info!.name} 没有同名 pvpCard，说明无从取 pvpSkill.desc`);
            const expected = descOf.get(Number(card!.unitSkillId)) ?? '';
            assert.ok(expected.length > 0, `${info!.name} 的普攻行 ${String(card!.unitSkillId)} 没配 pvpSkill.desc`);
            assert.equal(info!.attackDescription, expected, `${info!.name} 的说明应等于其普攻行的 desc`);
            assert.notEqual(info!.attackDescription, `${info!.name}普攻`, '不能再落回「卡名+普攻」兜底');
        }
    }
    assert.ok(checked.size >= 12, '巡逻宝箱守护怪至少覆盖 12 张怪物卡');
});

test('★真表：pvpSkill.desc 三写一致（remoteRef / client 同一 skillId 同文案）', () => {
    const remote = readRefRows('pvpSkill') as Record<string, unknown>[];
    const clientPath = `${configSource('client')}/pvpSkill.json`;
    const client = JSON.parse(readFileSync(clientPath, 'utf8')) as Record<string, unknown>[];
    const clientDesc = new Map(client.map((row) => [Number(row.skillId), String(row.desc ?? '').trim()] as const));
    const withDesc = remote.filter((row) => typeof row.desc === 'string' && String(row.desc).trim() !== '');
    assert.ok(withDesc.length >= 32, `remoteRef 应至少有 32 条普攻描述，实际 ${withDesc.length}`);
    for (const row of remote) {
        const skillId = Number(row.skillId);
        const remoteDesc = typeof row.desc === 'string' ? row.desc.trim() : '';
        assert.equal(clientDesc.get(skillId) ?? '', remoteDesc, `skillId=${skillId} 两份产物 desc 不一致`);
    }
    // 抽查两条：普通弹道与近战
    const byId = new Map(withDesc.map((row) => [Number(row.skillId), String(row.desc)] as const));
    assert.equal(byId.get(30701), '从嘴部射出一颗豌豆子弹。');
    assert.equal(byId.get(30705), '用近战武器或餐箱砸击目标，触发普攻打击特效。');
});

test('★宝箱详情：guards[].info 原样透传；没配怪的格子是 null（点开不弹）', () => {
    const guard = buildTerritoryMonsterInfo({
        monsterId: 50014, name: '菇八戒',
        unitMaxHp: 50, unitAttack: 13, unitAttackInterval: 1.8, unitAttackRange: 500, unitMoveSpeed: 32,
    });
    const group: ITerritoryMonsterBoxGroup = {
        grades: [
            { grade: 1, levelId: 60001, upCostCoins: 0, upCostDiamond: 0, upPro: 0, maxFailTimes: 0, rewards: [] },
            { grade: 2, levelId: 60001, upCostCoins: 20, upCostDiamond: 2, upPro: 90, maxFailTimes: 9, rewards: [] },
        ],
    };
    const site = {
        id: 'patrol_9', type: TERRITORY_SITE_TYPE.PatrolChest, cellId: 9, footprint: [9],
        unlock: { silver: 0 },
    } as unknown as TerritorySite;

    const detail = buildTerritoryMonsterBoxDetail({
        site,
        stage: { levelId: 60001 } as unknown as TerritoryCampaignStage,
        lv: 1,
        group,
        // 只配了一只怪：后面两格按「没配」处理
        monsterGroupByLevelId: new Map([[60001, [{ monsterId: 50014, headIcon: 'icons/cardHead/gubajie', count: 44, info: guard }]]]),
    });
    assert.ok(detail);
    assert.equal(detail!.guards[0].info, guard, '第一格必须原样拿到模型算好的 info');
    assert.equal(detail!.guards[0].countText, '数量：44');
    assert.equal(detail!.guards[1].info, null, '没配怪的格子 info 为 null（点它不弹面板）');
    assert.equal(detail!.guards[2].info, null);
});

test('★接线：协调器把 info 交给面板，面板源码里有 open/close 两个口', () => {
    const coord = body(COORD);
    assert.match(coord, /info: guard\.info,/, '`monsterBoxContentOf` 必须把 info 转交给 view 层');
    const panel = body(PANEL);
    assert.match(panel, /this\.guardSlots\[index\]\.node\.on\(Button\.EventType\.CLICK, this\.handleGuardTap, this\);?/,
        '守护怪卡的点击必须绑具名方法（匿名回调不许用）');
    assert.match(panel, /if \(!guard\?\.info\) return;/, '没属性就什么都不做');
    assert.match(panel, /this\.monsterInfo\?\.show\(guard\.info, guard\.icon, guard\.countText\);/, '点卡 → 把 info / 头像 / 数量交给浮层');
    assert.match(body(VIEW), /this\.portraitNode\.active = portrait !== null;/, '没头像只收头像，立绘框留着');
    assert.match(body(VIEW), /this\.node\.on\(Button\.EventType\.CLICK, this\.closeByTap, this\);/, '点浮层自身收起');
});

test('★点击行为：浮层开着时点任意处只收浮层，不关巡逻宝箱弹窗（12-10 第 178 批）', () => {
    const panel = body(PANEL);

    // ① 全屏拦截面：建在 Panel 下（弹窗根的直接子节点会被「内容区」判定吃掉，见视图注释）
    assert.match(panel, /const INFO_CATCHER_NAME = '__MonsterInfoCatch';/, '拦截面要有固定名字，便于排查');
    assert.match(panel, /const host = info\?\.node\.parent \?\? null;/, '拦截面必须挂在 Panel（浮层的父节点）下，不许挂弹窗根');
    assert.match(panel, /catcher\.addComponent\(Button\);\s*button\.transition = Button\.Transition\.NONE;\s*button\.target = null;\s*catcher\.on\(Button\.EventType\.CLICK, this\.handleInfoCatcherTap, this\);/, '拦截面收点击走 Button.CLICK 与具名方法');
    assert.doesNotMatch(panel, /Node\.EventType\.TOUCH_END/, '拦截面不得再用 TOUCH_END 兜底');
    assert.match(panel, /private handleInfoCatcherTap\(\): void \{\s*this\.closeMonsterInfo\(\);/,
        '点拦截面 = 只收浮层');
    assert.match(panel, /host\.insertChild\(catcher, 0\)/, '必须垫到 Panel 最底层（兄弟越后越上层，功能按钮要优先命中）');
    assert.match(panel, /catcher\.setSiblingIndex\(0\)/, '已经挂过也要重新压回最底层');

    // ② 点开浮层就铺、收起就撤
    assert.match(panel, /this\.monsterInfo\?\.show\(guard\.info, guard\.icon, guard\.countText\);\s*this\.showInfoCatcher\(\);/,
        '点卡打开浮层的同一拍要把拦截面铺上');
    assert.match(panel, /private closeMonsterInfo\(\): void \{[\s\S]{0,200}?this\.hideInfoCatcher\(\);/,
        '收浮层的唯一出口必须把拦截面一起撤掉');

    // ③ 兜底：万一这拍落到弹窗基类的空白层，也只收浮层
    assert.match(panel, /protected canCloseOnBlank\(\): boolean \{\s*if \(!this\.monsterInfo\?\.isOpen\) return true;[\s\S]{0,200}?return false;/,
        '点空白时浮层开着 ⇒ 先收浮层，返回 false 压住「关弹窗」');

    // ④ 浮层被玩家点掉后，同格重绘不许把它弹回来
    assert.match(panel, /if \(opened\?\.info && this\.monsterInfo\?\.isOpen\)/, '重绘前要认浮层是否真的还开着');
    assert.match(panel, /private syncMonsterInfoState\(\): void \{[\s\S]{0,200}?this\.closeMonsterInfo\(\);/,
        '每帧把 openedGuardIndex 与浮层的实际显隐对齐');
    assert.match(panel, /update\(\): void \{\s*this\.syncMonsterInfoState\(\);/, 'update 首行同步');
});

// ---------------------------------------------------------------------------
// ③ prefab 结构
// ---------------------------------------------------------------------------

interface IPrefabObject {
    __type__?: string;
    _name?: string;
    node?: { __id__: number };
    _components?: { __id__: number }[];
    _children?: { __id__: number }[];
    _parent?: { __id__: number };
    _lpos?: { x?: number; y?: number };
    _contentSize?: { width?: number; height?: number };
    _spriteFrame?: { __uuid__?: string } | null;
    _string?: string;
    _transition?: number;
    [key: string]: unknown;
}

const objects = JSON.parse(readFileSync(PREFAB, 'utf8')) as IPrefabObject[];
const byName = (name: string): number => {
    const index = objects.findIndex((object) => object?.__type__ === 'cc.Node' && object._name === name);
    assert.ok(index >= 0, `prefab 里没有节点 ${name}`);
    return index;
};
/** 取某个节点下第一个同名子节点（`Panel` 与浮层各有一个 `Bg`，必须按父节点定位）。 */
const childByName = (parentId: number, name: string): number => {
    for (const ref of objects[parentId]._children ?? []) {
        const child = objects[ref.__id__];
        if (child?.__type__ === 'cc.Node' && child._name === name) return ref.__id__;
    }
    assert.fail(`节点 ${objects[parentId]._name} 下没有子节点 ${name}`);
};
const componentOn = (nodeId: number, type: string): IPrefabObject | null => {
    for (const ref of objects[nodeId]._components ?? []) {
        const component = objects[ref.__id__];
        if (component?.__type__ === type) return component;
    }
    return null;
};
const childNames = (nodeId: number): string[] =>
    (objects[nodeId]._children ?? []).map((ref) => objects[ref.__id__]?._name ?? '?');

test('★prefab：MonsterInfo 压在所有可见子节点之上，尺寸 664×256 @ y=110', () => {
    const panel = byName('Panel');
    const info = byName('MonsterInfo');
    assert.equal(objects[info]._parent?.__id__, panel, 'MonsterInfo 必须直接挂在 Panel 下');
    const names = childNames(panel);
    // Cocos 兄弟越后越上层。浮层要压在所有**初始可见**的内容之上；它后面只允许放默认隐藏的
    // 运行时模板（如 `NumShineTemplate`，数字刷光带的克隆源），隐藏节点不渲染、也不挡触摸。
    for (const name of names.slice(names.indexOf('MonsterInfo') + 1)) {
        const id = childByName(panel, name);
        assert.equal(objects[id]._active, false, `MonsterInfo 之后只许放默认隐藏的特效模板，实际是 ${name}`);
    }
    // 2026-12-16 第 248 批：用户要求浮层上移 70px（点击后别挡住野怪 icon），40 → 110。
    assert.equal(objects[info]._lpos?.y, 110);
    const transform = componentOn(info, 'cc.UITransform');
    assert.equal(transform?._contentSize?.width, 664);
    assert.equal(transform?._contentSize?.height, 256, '与战斗里那张面板同尺寸');
});

test('★prefab：浮层组件绑的是 Sprite/Label/Node，不是同名节点名', () => {
    const info = byName('MonsterInfo');
    const view = componentOn(info, VIEW_TYPE);
    assert.ok(view, 'MonsterInfo 上缺 TerritoryMonsterInfoView 组件');
    const typeOf = (key: string): string | undefined => {
        const ref = view![key] as { __id__?: number } | undefined;
        return ref && ref.__id__ !== undefined ? objects[ref.__id__]?.__type__ : undefined;
    };
    assert.equal(typeOf('portraitSprite'), 'cc.Sprite');
    assert.equal(typeOf('portraitNode'), 'cc.Node');
    assert.equal(typeOf('nameLabel'), 'cc.Label');
    assert.equal(typeOf('countLabel'), 'cc.Label');
    const values = view!.statValues as { __id__: number }[];
    assert.equal(values.length, TERRITORY_MONSTER_INFO_ROW_COUNT);
    for (const ref of values) assert.equal(objects[ref.__id__]?.__type__, 'cc.Label');
    // 面板侧引用也要指向组件（指向节点会在运行期抛「Cannot set properties of undefined」）
    const panelComp = objects.find((object) => object?.__type__ === 'c4e8aH3K5NNbo9Rmnw7Dl0k');
    const ref = panelComp?.monsterInfo as { __id__?: number } | undefined;
    assert.ok(ref && ref.__id__ !== undefined, '面板没有绑定 monsterInfo');
    assert.equal(objects[ref!.__id__]?.__type__, VIEW_TYPE);
    assert.equal((objects[ref!.__id__] as { node?: { __id__: number } }).node?.__id__, info);
});

test('★prefab：六行属性（血量/攻击/攻击间隔/攻击范围/移动速度/数量）与立绘框都在', () => {
    const stats = byName('Stats');
    const rows = childNames(stats);
    assert.deepEqual(rows, ['Row0', 'Row1', 'Row2', 'Row3', 'Row4', 'Row5']);
    const expected = ['血量', '攻击', '攻击间隔', '攻击范围', '移动速度', '数量'];
    for (let index = 0; index < rows.length; index += 1) {
        const row = byName(rows[index]);
        const labels = (objects[row]._children ?? [])
            .map((ref) => objects[ref.__id__]?._name);
        assert.deepEqual(labels, ['Icon', 'Label', 'Value'], `${rows[index]} 的子节点顺序变了`);
        const captionNode = (objects[row]._children ?? [])
            .map((ref) => objects[ref.__id__])
            .find((child) => child?._name === 'Label');
        assert.ok(captionNode, `${rows[index]} 缺行名 Label`);
        assert.equal(componentOn((objects[row]._children ?? [])
            .find((ref) => objects[ref.__id__]?._name === 'Label')!.__id__, 'cc.Label')?._string,
        expected[index], `${rows[index]} 的行名`);
    }
    const frame = byName('PortraitFrame');
    const transform = componentOn(frame, 'cc.UITransform');
    assert.equal(transform?._contentSize?.width, 160);
    assert.equal(transform?._contentSize?.height, 223);
    assert.deepEqual(childNames(frame), ['Portrait', 'Name']);
});

test('★prefab：图片统一复用 resources 领地副本（battle 重复副本已合并删除）', () => {
    const localMeta = (name: string): string => JSON.parse(
        readFileSync(`assets/resources/image/territory/panel/monsterinfo/${name}.png.meta`, 'utf8'),
    ).uuid as string;
    const battlePrefab = readFileSync('assets/bundles/battle/ui/ZCBarracksInfo.prefab', 'utf8');

    for (const name of ['barracks_info_bg', 'barracks_info_row', 'barracks_portrait_frame']) {
        assert.equal(existsSync(`assets/bundles/battle/image/barracks/${name}.png`), false,
            `${name} 的 battle 重复副本应已删除`);
        assert.ok(readFileSync(`assets/resources/image/territory/panel/monsterinfo/${name}.png`).length > 0);
        assert.ok(battlePrefab.includes(`${localMeta(name)}@f9941`),
            `ZCBarracksInfo 应引用 resources 的 ${name}`);
    }

    const info = byName('MonsterInfo');
    const frameUuid = (nodeId: number): string | undefined => {
        const sprite = componentOn(nodeId, 'cc.Sprite');
        return sprite?._spriteFrame?.__uuid__;
    };
    assert.equal(frameUuid(childByName(info, 'Bg')), `${localMeta('barracks_info_bg')}@f9941`, '浮层底图用领地包那份');
    assert.equal(frameUuid(childByName(info, 'PortraitFrame')), `${localMeta('barracks_portrait_frame')}@f9941`);
    assert.equal(frameUuid(childByName(childByName(info, 'Stats'), 'Row0')), `${localMeta('barracks_info_row')}@f9941`);
});

test('★prefab：浮层初始不激活（首帧不许闪一张空牌），点开后才由 show() 激活', () => {
    const info = byName('MonsterInfo');
    assert.equal(objects[info].__type__, 'cc.Node');
    assert.equal((objects[info] as { _active?: boolean })._active, false,
        'prefab 里必须 active=false：面板是实例化即显示的，初始激活会闪一张空牌');
    const view = body(VIEW);
    assert.match(view, /this\.node\.active = true;/, 'show 负责激活');
    assert.match(view, /this\.node\.active = false;/, 'hide 负责收起');
});

test('★prefab：三个守护格都挂了 Button（NONE、target=null），点击才有 CLICK 派发', () => {
    for (const name of ['Guard_1', 'Guard_2', 'Guard_3']) {
        const button = componentOn(byName(name), 'cc.Button');
        assert.ok(button, `${name} 缺 cc.Button —— 节点上只绑监听收不到 CLICK`);
        assert.equal(button!._transition, 0, '卡牌不做缩放反馈（NONE）');
        assert.equal(button!._target, null);
        assert.deepEqual(button!.clickEvents, []);
    }
});

// ---------------------------------------------------------------------------
// ④ 技能栏：prefab 一格 + 说明气泡，样式照战斗里的兵营面板
// ---------------------------------------------------------------------------

test('★prefab：技能栏只有一格（77×87 @ -79.5,-65.5，坐标照兵营面板），挂 Button 收 CLICK', () => {
    const info = byName('MonsterInfo');
    assert.deepEqual(childNames(info), ['Bg', 'PortraitFrame', 'Stats', 'Skills', 'SkillTip'],
        'Skills 排在 Stats 之后、SkillTip 压最上层');
    const skills = childByName(info, 'Skills');
    assert.deepEqual(childNames(skills), ['Skill0'], '守护怪只有普通攻击，技能栏只放一格');

    const slot = childByName(skills, 'Skill0');
    const transform = componentOn(slot, 'cc.UITransform');
    assert.equal(transform?._contentSize?.width, 77);
    assert.equal(transform?._contentSize?.height, 87);
    assert.equal(objects[slot]._lpos?.x, -79.5);
    assert.equal(objects[slot]._lpos?.y, -65.5);

    const button = componentOn(slot, 'cc.Button');
    assert.ok(button, 'Skill0 缺 cc.Button —— 只绑监听收不到 CLICK');
    assert.equal(button!._transition, 0, '技能格不做缩放反馈（NONE）');
    assert.equal(button!._target, null);
    assert.deepEqual(button!.clickEvents, []);
});

test('★prefab：技能说明气泡居中挂在技能格正下方（2026-12-16 第 249 批）', () => {
    const info = byName('MonsterInfo');
    const slot = childByName(childByName(info, 'Skills'), 'Skill0');
    const tip = childByName(info, 'SkillTip');
    const slotT = componentOn(slot, 'cc.UITransform')!;
    const tipT = componentOn(tip, 'cc.UITransform')!;
    const slotX = objects[slot]._lpos!.x!;
    const slotBottom = objects[slot]._lpos!.y! - (slotT._contentSize!.height as number) / 2;
    const tipX = objects[tip]._lpos!.x!;
    const tipTop = objects[tip]._lpos!.y! + (tipT._contentSize!.height as number) / 2;
    assert.equal(tipX, slotX, '气泡横向中心必须对准技能格中心（底图尖角在中线上）');
    assert.ok(tipTop < slotBottom, `气泡顶边应在技能格底边（${slotBottom}）下方，实际 ${tipTop}`);
    assert.ok(slotBottom - tipTop <= 12, `气泡与技能格之间只留一点缝，实际 ${(slotBottom - tipTop).toFixed(1)}`);
});

test('★prefab：技能格金底与说明气泡复用 resources 领地副本（battle 重复副本已合并删除）', () => {
    const localMeta = (name: string): string => JSON.parse(
        readFileSync(`assets/resources/image/territory/panel/monsterinfo/${name}.png.meta`, 'utf8'),
    ).uuid as string;
    const battlePrefab = readFileSync('assets/bundles/battle/ui/ZCBarracksInfo.prefab', 'utf8');
    for (const name of ['barracks_skill_gold', 'barracks_info_tip']) {
        assert.equal(existsSync(`assets/bundles/battle/image/barracks/${name}.png`), false,
            `${name} 的 battle 重复副本应已删除`);
        assert.ok(battlePrefab.includes(`${localMeta(name)}@f9941`),
            `ZCBarracksInfo 应引用 resources 的 ${name}`);
    }
    const info = byName('MonsterInfo');
    const slot = childByName(childByName(info, 'Skills'), 'Skill0');
    const tip = childByName(info, 'SkillTip');
    assert.equal(componentOn(slot, 'cc.Sprite')?._spriteFrame?.__uuid__,
        `${localMeta('barracks_skill_gold')}@f9941`, '技能格用领地包那份金底');
    assert.equal(componentOn(tip, 'cc.Sprite')?._spriteFrame?.__uuid__,
        `${localMeta('barracks_info_tip')}@f9941`, '说明气泡用领地包那份');
});

test('★prefab：说明气泡初始收起，标题/描述各一个 Label，点技能格才弹', () => {
    const tip = byName('SkillTip');
    assert.equal((objects[tip] as { _active?: boolean })._active, false, 'prefab 里必须收着');
    assert.deepEqual(childNames(tip), ['TipTitle', 'TipDesc']);
    assert.equal(componentOn(childByName(tip, 'TipTitle'), 'cc.Label')?._string, '普通攻击');
    assert.equal(componentOn(childByName(tip, 'TipDesc'), 'cc.Label')?._string, '守护怪普攻');
    assert.ok(componentOn(tip, 'cc.BlockInputEvents'), '气泡要挡住点击，别一点说明就把浮层关了');

    const view = body(VIEW);
    assert.match(view, /this\.skillNode\.on\(Button\.EventType\.CLICK, this\.showAttackTip, this\);?/,
        '技能格点击必须绑具名方法');
    assert.match(view, /this\.tipDesc\.string = this\.attackDescription;/, '描述来自模型（pvpSkill.desc，缺省兜底卡名 + 普攻）');
    assert.match(view, /this\.tipNode\.active = false;/, '换牌 / 收起时先关说明');
});

test('★prefab：浮层组件绑了技能栏四个引用（Node/Node/Label/Label，不许退化成同名节点）', () => {
    const info = byName('MonsterInfo');
    const view = componentOn(info, VIEW_TYPE);
    const typeOf = (key: string): string | undefined => {
        const ref = view![key] as { __id__?: number } | undefined;
        return ref && ref.__id__ !== undefined ? objects[ref.__id__]?.__type__ : undefined;
    };
    assert.equal(typeOf('skillNode'), 'cc.Node');
    assert.equal(typeOf('tipNode'), 'cc.Node');
    assert.equal(typeOf('tipTitle'), 'cc.Label');
    assert.equal(typeOf('tipDesc'), 'cc.Label');
});
