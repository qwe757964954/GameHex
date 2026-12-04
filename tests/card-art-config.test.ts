import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { CARD_ART_TABLES, REQUIRED_CARD_ART_KEYS, parseCardArtConfig } from '../assets/script/app/card/CardArtConfig';
import { CARD_ROLE_ICON_BY_CLASS } from '../assets/script/app/ArtPaths';
import type { ICardArtTableRows } from '../assets/script/app/card/CardArtConfig';
import * as configModule from '../assets/script/app/card/CardArtConfig';
import { cardArtConfig, readCardArtTables } from './helpers/card-art-config';
import { assetPath } from './helpers/asset-paths';
import * as cardTypes from '../assets/script/app/card/CardLineupTypes';
import type { RuntimeCardRepository } from '../assets/script/app/card/CardRepository';
import type { CardArtProvider } from '../assets/script/app/card/CardArtProvider';
import type { ZCDeckCard } from '../assets/script/app/zcds/model/ZCCombatCatalog';

function runtime<T>(name: string, dependencies: Record<string, unknown>): T {
    const exports = {};
    const code = ts.transpileModule(readFileSync(`assets/script/app/card/${name}.ts`, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, { exports, console, require: (name: string) => dependencies[name] ?? {} });
    return exports as T;
}

test('升级材料沿用物品表和共用图标加载器，缺图、空帧或失败时回退到下一个物品', async () => {
    const rows: number[] = [], icons: string[] = [];
    const frame = {};
    const { RuntimeCardRepository: Repository } = runtime<{ RuntimeCardRepository: new () => RuntimeCardRepository }>('CardRepository', {
        // 材料图标先按 roleProperty 判货币；这里给空表，全部回落物品表（本用例的路径）。
        '../../framework/ref/RefUtil': { RefUtil: { instance: { getRefAllAsync: async () => [] } } },
        '../common/ResTypes': {
            ResBarCell: { RoleProperty: 'roleProperty', Item: 'item', Unknown: 'unknown' },
            resBarCellOfRefId: () => ({ kind: 'unknown' }),
            resBarIconSpritePath: () => '',
        },
        '../itemdetail/ItemDetailRepository': { itemDetailRepository: {
            loadItemRow: async (id: number) => {
                rows.push(id);
                return id === 1 ? null : { icon: id === 2 ? '' : String(id) };
            },
        } },
        '../itemdetail/ItemDetailArtLoader': {
            loadItemIconArt: async (icon: string) => {
                icons.push(icon);
                if (icon === '4') throw new Error('missing art');
                return icon === '3' ? null : frame;
            },
        },
    });
    const repository = new Repository();
    const result = await repository.loadMaterialIcon(['', '1', '2', '3', '4', '5']);
    assert.equal(result.itemId, '5');
    assert.equal(result.frame, frame);
    assert.deepEqual(rows, [1, 2, 3, 4, 5]);
    assert.deepEqual(icons, ['3', '4', '5']);
    assert.equal(await repository.loadMaterialIcon(['', '1', '2', '3']), null);
});

test('升级材料：roleProperty（金币）优先取货币图标，不走物品表', async () => {
    const icons: string[] = [];
    const frame = {};
    const { RuntimeCardRepository: Repository } = runtime<{ RuntimeCardRepository: new () => RuntimeCardRepository }>('CardRepository', {
        '../../framework/ref/RefUtil': { RefUtil: { instance: { getRefAllAsync: async () => [] } } },
        '../common/ResTypes': {
            ResBarCell: { RoleProperty: 'roleProperty', Item: 'item', Unknown: 'unknown' },
            resBarCellOfRefId: (refId: number) => refId === 7
                ? { refId, kind: 'roleProperty', key: 'gold', icon: '图标_铜币', iconIsPath: false, name: '银币' }
                : { refId, kind: 'unknown', key: '', icon: '', iconIsPath: false, name: '' },
            resBarIconSpritePath: (cell: { icon?: string }) => cell?.icon ? `icons/resource/${cell.icon}` : '',
        },
        '../itemdetail/ItemDetailRepository': { itemDetailRepository: { loadItemRow: async () => null } },
        '../itemdetail/ItemDetailArtLoader': { loadItemIconArt: async (icon: string) => { icons.push(icon); return frame; } },
    });
    const repository = new Repository();
    const result = await repository.loadMaterialIcon(['7']);
    assert.equal(result?.itemId, '7');
    assert.equal(result?.frame, frame);
    assert.deepEqual(icons, ['icons/resource/图标_铜币'], '货币图标按 resIconRoot 拼路径，不查 item.icon');
});

test('三张矩阵表解析出全部映射且资源真实存在', () => {
    assert.equal(cardArtConfig.paths.size, REQUIRED_CARD_ART_KEYS.length);
    for (const [key, path] of cardArtConfig.paths) assert.ok(assetPath(`${path}.png`), key);
});

test('卡牌配置模块的正则不依赖原生 V8 的 ICU 属性转义', () => {
    const source = ts.createSourceFile('CardArtConfig.ts',
        readFileSync('assets/script/app/card/CardArtConfig.ts', 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
        if (ts.isRegularExpressionLiteral(node)) assert.doesNotMatch(node.text, /\\[pP]\{/);
        ts.forEachChild(node, visit);
    };
    visit(source);
});

test('路径支持中英文、数字、下划线及连字符，并拒绝越界或带后缀的路径', () => {
    const tables = readCardArtTables();
    const withFace = (face: string): ICardArtTableRows => ({
        ...tables,
        rarity: [{ ...(tables.rarity[0] as Record<string, unknown>), face }, ...tables.rarity.slice(1)],
    });
    const valid = 'icons/card/中文_Az09-头像';
    assert.ok([...parseCardArtConfig(withFace(valid), []).paths.values()].includes(valid));
    for (const path of ['image/../bad', 'other/card/a', 'icons//a', 'icons/card/a.png',
        'icons/card/a/spriteFrame', 'icons/card/a b', 'icons/card/a\\b', 'icons/card/a/']) {
        assert.throws(() => parseCardArtConfig(withFace(path), []), /路径无效/, path);
    }
});

for (const [name, change, error] of [
    ['缺键', (tables: ICardArtTableRows) => ({ ...tables, camp: tables.camp.slice(1) }), /缺少映射/],
    ['重复品级', (tables: ICardArtTableRows) => ({ ...tables, rarity: [...tables.rarity, tables.rarity[0]] }), /重复品级/],
    ['未知品级', (tables: ICardArtTableRows) => ({
        ...tables,
        rarity: [...tables.rarity, { ...(tables.rarity[0] as Record<string, unknown>), rarity: '红' }],
    }), /未知品级/],
    ['中文品级被拒绝', (tables: ICardArtTableRows) => ({
        ...tables,
        rarity: [{ ...(tables.rarity[0] as Record<string, unknown>), rarity: '金' }, ...tables.rarity.slice(1)],
    }), /未知品级/],
    ['非法路径', (tables: ICardArtTableRows) => ({
        ...tables,
        rarity: [{ ...(tables.rarity[0] as Record<string, unknown>), face: 'image/../bad' }, ...tables.rarity.slice(1)],
    }), /路径无效/],
    ['enumId 与职业不一致', (tables: ICardArtTableRows) => ({
        ...tables,
        cardClass: tables.cardClass.map((row: Record<string, unknown>) => row.class === 'mage'
            ? { ...row, enumId: 2 } : row),
    }), /enumId 与 class 不一致/],
] as const) {
    test(`配置${name}在边界明确报错`, () => assert.throws(
        () => parseCardArtConfig(change(readCardArtTables()), []), error));
}

test('表内 name / sort 列解析成维度元数据', () => {
    const lineup = cardArtConfig.lineup;
    assert.deepEqual(lineup.classes.map((meta) => meta.id), cardTypes.ZC_CARD_CLASSES);
    assert.deepEqual(lineup.camps.map((meta) => meta.id), cardTypes.ZC_CARD_CAMPS);
    assert.equal(lineup.classes.length, 4);
    assert.equal(lineup.camps.length, 4);
    assert.equal(new Set(lineup.classes.map((meta) => meta.name)).size, 4, '职业名唯一');
    assert.equal(new Set(lineup.classes.map((meta) => meta.sort)).size, 4, '职业排序权重唯一');
    assert.deepEqual(lineup.rarities.map((meta) => meta.id), cardTypes.ZC_CARD_RARITIES);
    assert.equal(new Set(lineup.rarities.map((meta) => meta.name)).size, 4, '品级名唯一');
    assert.equal(new Set(lineup.rarities.map((meta) => meta.sort)).size, 4, '品级排序权重唯一');
    assert.equal(lineup.rarities.find((meta) => meta.id === 4)?.name, '传说');
    assert.equal(new Set(lineup.camps.map((meta) => meta.name)).size, 4, '阵营名唯一');
});

test('职业角标常量与 cardUiArtClass.badge 同源', () => {
    const classes = cardArtConfig.lineup.classes;
    assert.deepEqual(Object.keys(CARD_ROLE_ICON_BY_CLASS).sort(), classes.map((meta) => meta.id).sort());
    for (const meta of classes) {
        const badge = cardArtConfig.paths.get(`badge.${meta.id}`);
        assert.ok(badge, `${meta.id} 缺少 badge 路径`);
        assert.equal(CARD_ROLE_ICON_BY_CLASS[meta.id], badge.split('/').pop(),
            `${meta.id} 角标文件名与 cardUiArtClass.badge 不一致`);
    }
});

test('运行时按 ID 区分同名的品级、职业和阵营', () => {
    const tables = readCardArtTables();
    const sameNames = (rows: readonly unknown[]) => rows.map(row => ({
        ...(row as Record<string, unknown>),
        name: '同名',
    }));
    const { lineup } = parseCardArtConfig({
        rarity: sameNames(tables.rarity),
        cardClass: sameNames(tables.cardClass),
        camp: sameNames(tables.camp),
    }, []);
    for (const entries of [lineup.rarities, lineup.classes, lineup.camps]) {
        assert.equal(new Set(entries.map(entry => entry.id)).size, entries.length);
        assert.ok(entries.every(entry => entry.name === '同名'));
    }
});

for (const [name, change, error] of [
    ['职业排序权重重复', (tables: ICardArtTableRows) => ({
        ...tables,
        cardClass: [{ ...(tables.cardClass[0] as Record<string, unknown>), sort: (tables.cardClass[1] as any).sort }, ...tables.cardClass.slice(1)],
    }), /sort 重复/],
    ['排序权重非整数', (tables: ICardArtTableRows) => ({
        ...tables,
        rarity: [{ ...(tables.rarity[0] as Record<string, unknown>), sort: 1.5 }, ...tables.rarity.slice(1)],
    }), /sort 无效/],
    ['阵营名缺失', (tables: ICardArtTableRows) => ({
        ...tables,
        camp: [{ ...(tables.camp[0] as Record<string, unknown>), name: '' }, ...tables.camp.slice(1)],
    }), /name 无效/],
] as const) {
    test(`配置${name}在边界明确报错`, () => assert.throws(
        () => parseCardArtConfig(change(readCardArtTables()), []), error));
}

test('Repository 合并配置请求，失败后可重试，成功后只复用已校验的配置', async () => {
    let reads = 0, bad = true;
    const { RuntimeCardRepository: Repository } = runtime<{ RuntimeCardRepository: new () => RuntimeCardRepository }>('CardRepository', {
        '../../framework/ref/RefUtil': { RefUtil: { instance: { getRefAllAsync: async (name: string) => {
            reads++;
            if (name === 'icon') return [];
            if (bad) return [];
            const tables = readCardArtTables();
            if (name === CARD_ART_TABLES.rarity) return tables.rarity;
            if (name === CARD_ART_TABLES.cardClass) return tables.cardClass;
            return tables.camp;
        } } } },
        './CardArtConfig': configModule,
        '../zcds/model/ZCCombatCatalog': { setCardRarityMeta: () => {}, getPlayerDeck: () => [] },
    });
    const repository = new Repository();
    const first = repository.loadArtConfig();
    assert.equal(repository.loadArtConfig(), first);
    await assert.rejects(first, /缺少映射/);
    bad = false;
    const ready = await repository.loadArtConfig();
    assert.equal(ready.paths.size, REQUIRED_CARD_ART_KEYS.length);
    assert.equal(await repository.loadArtConfig(), ready);
    assert.equal(reads, 8, '两次尝试各读四张表，缓存命中不再读表');
});

test('详情品质与职业使用新版切图，专属立绘缺失时回退布阵占位立绘', async () => {
    const requested: string[] = [];
    const { CardArtProvider: Provider } = runtime<{ CardArtProvider: new () => CardArtProvider }>('CardArtProvider', {
        './CardLineupTypes': cardTypes,
        // 建筑图兜底只对「没有 headIcon 的建筑卡」生效；本用例是兵种卡，给空映射即可。
        '../zcds/model/ZCCombatCatalog': { cardTypeToBuilding: () => null },
        '../ArtPaths': { BUILDING_ART_ROOT: 'image/buildings', spriteFramePath: (root: string, name: string) => `${root}/${name}/spriteFrame` },
        './CardLineupIcons': { loadCardDetailArt: async (path: string) => path, loadIconByArtPath: async (path: string) => {
            requested.push(path);
            return path.endsWith('/missing') ? null : path;
        } },
    });
    const provider = new Provider();
    const art = parseCardArtConfig(readCardArtTables(), [{ key: '专属图', path: 'ui://图标_兵种_头像/missing' }]);
    const card = { id: '1', rarity: 1, traits: { attack: 3 }, headIcon: '专属图' } as ZCDeckCard;
    const result = await provider.loadDetail(card, art);
    assert.equal(result.hero, art.paths.get('boardHero.mage'));
    assert.equal(result.diamond, 'image/carddetail/identity/icon_quality_uncommon');
    assert.equal(result.classTag, 'identity/icon_class_mage');
    assert.ok(requested.includes('icons/cardHead/missing'));
    const tables = readCardArtTables();
    const different = parseCardArtConfig({
        ...tables,
        rarity: tables.rarity.map((row: Record<string, unknown>) => row.rarity === 'green'
            ? { ...row, diamond: 'image/carddetail/identity/另一个品质图' } : row),
        cardClass: tables.cardClass.map((row: Record<string, unknown>) => row.class === 'mage'
            ? { ...row, boardHero: 'icons/card/另一个占位', badge: 'icons/card/另一个角标' } : row),
    }, []);
    assert.equal((await provider.loadDetail(card, different)).hero, 'icons/card/另一个占位');
    assert.equal((await provider.loadDetail(card, different)).diamond, 'image/carddetail/identity/另一个品质图');
    assert.equal((await provider.loadLineupCard(card, different)).badge, 'icons/card/另一个角标');
    assert.equal((await provider.loadLineupSlot(card, different)).badge, 'icons/card/另一个角标');
    assert.equal((await provider.loadDetail(card, art)).hero, art.paths.get('boardHero.mage'), '不同宿主的配置不能串用');
    for (const [rarity, file] of [[4, 'legendary'], [3, 'epic'], [2, 'rare'], [1, 'uncommon']] as const) {
        const frames = await provider.loadDetail({ ...card, rarity } as ZCDeckCard, art);
        assert.equal(frames.diamond, `image/carddetail/identity/icon_quality_${file}`);
        assert.ok(assetPath(`${frames.diamond}.png`));
    }
    const traitByClass: Readonly<Record<string, number>> = { archer: 1, warrior: 2, mage: 3, tank: 4 };
    for (const meta of art.lineup.classes) {
        const frames = await provider.loadDetail({ ...card, traits: { attack: traitByClass[meta.id] } as ZCDeckCard['traits'] }, art);
        assert.equal(frames.classTag, `identity/icon_class_${meta.id}`);
        assert.ok(assetPath(`image/carddetail/${frames.classTag}.png`));
    }
    const empty = await provider.loadDetail(null, art);
    assert.equal(empty.hero, null);
    assert.equal(empty.diamond, null);
    assert.equal(empty.classTag, null);
});
