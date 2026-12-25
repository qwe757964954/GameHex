import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import * as ArtPaths from '../assets/script/app/ArtPaths';
import * as HeadArtModel from '../assets/script/app/HeadArtModel';
import * as TableNames from '../assets/script/core/config/TableNames';
import * as ItemDetailArt from '../assets/script/app/itemdetail/ItemDetailArt';
import * as RoleArt from '../assets/script/app/role/RoleArt';
import * as RoleTypes from '../assets/script/app/role/RoleTypes';
import * as RedDotState from '../assets/script/app/common/RedDotState';
import { qualityFrameSuffixOf } from '../assets/script/app/itemdetail/ItemDetailTable';
import { resIconRoot } from '../assets/script/app/common/ResTypes';
import { loadSpriteFrameCacheWithSession, TestSpriteFrame } from './helpers/sprite-frame-cache';

function fixture<T>(file: string, extras: Record<string, unknown> = {}) {
    const paths: string[] = [];
    const frames: TestSpriteFrame[] = [];
    const session = loadSpriteFrameCacheWithSession((path: string, _type: unknown, done: (error: null, frame: TestSpriteFrame) => void) => {
        paths.push(path);
        const frame = new TestSpriteFrame(); frames.push(frame);
        done(null, frame);
    });
    const shared = session.api;
    const exports = {};
    const dependencies: Record<string, unknown> = {
        '../ArtPaths': ArtPaths, './ArtPaths': ArtPaths,
        '../common/SpriteFrameCache': shared, './common/SpriteFrameCache': shared, './SpriteFrameCache': shared,
        '../HeadArt': { HeadArt: {} }, './HeadArtModel': HeadArtModel,
        '../framework/ref/RefUtil': {}, './ItemDetailArt': ItemDetailArt,
        './ItemDetailTable': { qualityFrameSuffixOf },
        './RoleArt': RoleArt, './RoleTypes': RoleTypes, './RedDotState': RedDotState, '../itemdetail/ItemDetailTable': { qualityFrameSuffixOf },
        '../common/ResTypes': { resIconRoot },
        '../core/config/TableNames': TableNames,
        ...extras,
    };
    runInNewContext(ts.transpileModule(readFileSync(`assets/script/app/${file}.ts`, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, console, require(name: string) {
        if (name in dependencies) return dependencies[name];
        throw new Error(`Unexpected dependency: ${name}`);
    } });
    return { api: exports as T, paths, frames, disposeSession: session.disposeSession };
}

test('卡牌按名与直接路径入口共享图，退出登录释放引用', async () => {
    const { api, paths, frames, disposeSession } = fixture<typeof import('../assets/script/app/card/CardLineupIcons')>('card/CardLineupIcons');
    const first = await api.loadArt('icon', 'icons/card');
    assert.equal(await api.loadIconByArtPath('icons/card/icon/spriteFrame'), first);
    assert.deepEqual(paths, ['icons/card/icon/spriteFrame']);
    api.releaseArtCache();
    disposeSession();
    assert.equal(frames[0].refs, 0);
});

test('商城保留资源路径与释放入口', async () => {
    const { api, paths, frames, disposeSession } = fixture<typeof import('../assets/script/app/store/StoreArt')>('store/StoreArt');
    await Promise.all([api.loadStoreIcon('icons/item/a'), api.loadStoreIcon('icons/item/a')]);
    assert.deepEqual(paths, ['icons/item/a/spriteFrame']);
    api.releaseStoreArt();
    disposeSession();
    assert.equal(frames[0].refs, 0);
});

test('物品图标与品质框共用会话缓存，reset 后释放引用', async () => {
    const { api, paths, frames, disposeSession } = fixture<typeof import('../assets/script/app/itemdetail/ItemDetailArtLoader')>('itemdetail/ItemDetailArtLoader');
    const icon = await api.loadItemIconArt('icons/item/a');
    assert.equal(await api.loadItemIconArt('icons/item/a'), icon);
    const frame = await api.loadItemQualityFrame(3);
    assert.notEqual(frame, icon);
    assert.deepEqual(paths, ['icons/item/a/spriteFrame', 'image/frame/common_img_pzk_04/spriteFrame']);
    api.resetIdArtCacheForTest();
    disposeSession();
    assert.ok(frames.every((item) => item.refs === 0));
});

test('角色键经原路径解析，背包按类型分目录；reset 同时释放两类图', async () => {
    const { api, paths, frames, disposeSession } = fixture<typeof import('../assets/script/app/role/RoleArtLoader')>('role/RoleArtLoader', {
        '../itemdetail/ItemDetailArtLoader': {},
    });
    const key = 'listRow';
    assert.equal(api.roleFramePathOf('不存在的key'), '');
    const first = await api.loadRoleArt(key);
    assert.equal(api.peekRoleArt(key), first);
    await api.loadRoleBagIconSprite('gem', 'a');
    await api.loadRoleBagIconSprite('equip', 'a');
    assert.deepEqual(paths, [`${RoleArt.roleArtRelPath(key)}/spriteFrame`, 'icons/gem/a/spriteFrame', 'icons/equip/a/spriteFrame']);
    api.resetRoleArtCacheForTest();
    assert.equal(api.peekRoleArt(key), null);
    disposeSession();
    assert.ok(frames.every((frame) => frame.refs === 0));
});

test('角色品质框复用 RewardItem 同一套通用品质框（frame/common_img_pzk_0N），不再加载 role/rl_bag_quality_* 副本', async () => {
    const item = fixture<typeof import('../assets/script/app/itemdetail/ItemDetailArtLoader')>('itemdetail/ItemDetailArtLoader');
    const role = fixture<typeof import('../assets/script/app/role/RoleArtLoader')>('role/RoleArtLoader', {
        '../itemdetail/ItemDetailArtLoader': item.api,
    });
    const [roleFrame, rewardFrame] = await Promise.all([
        role.api.loadRoleQualityFrame(4),
        item.api.loadItemQualityFrame(4),
    ]);
    assert.ok(roleFrame);
    assert.equal(roleFrame, rewardFrame, '角色页品质框与 RewardItem 必须命中同一份 SpriteFrame');
    assert.deepEqual(item.paths, ['image/frame/common_img_pzk_02/spriteFrame']);
    assert.deepEqual(role.paths, [], '不得再加载角色包内的独立品质框副本');
    role.api.resetRoleArtCacheForTest();
    item.api.resetIdArtCacheForTest();
    role.disposeSession();
    item.disposeSession();
    assert.ok(item.frames.every((frame) => frame.refs === 0));
});

test('头像按原目录并发去重，reset 释放图片', async () => {
    const { api, paths, frames, disposeSession } = fixture<typeof import('../assets/script/app/HeadArt')>('HeadArt');
    const [first, same] = await Promise.all([api.HeadArt.loadHeadSprite('a'), api.HeadArt.loadHeadSprite('a')]);
    assert.equal(first, same);
    assert.deepEqual(paths, [`${ArtPaths.HEAD_ART_ROOT}/a/spriteFrame`]);
    api.HeadArt.resetCacheForTest();
    disposeSession();
    assert.equal(frames[0].refs, 0);
});

test('头像表数据缺失不永久缓存空解析器，后续调用可重试', async () => {
    let calls = 0;
    const { api } = fixture<typeof import('../assets/script/app/HeadArt')>('HeadArt', {
        '../framework/ref/RefUtil': {
            RefUtil: { instance: { getRefAllAsync: async () => { calls++; return undefined; } } },
        },
    });
    await api.HeadArt.loadHeadArtResolver();
    const afterFirst = calls;
    assert.ok(afterFirst > 0);
    await api.HeadArt.loadHeadArtResolver();
    assert.ok(calls > afterFirst, '缺失表数据后必须允许重新读表');
    api.HeadArt.releaseSessionArt();
});

test('头像表旧会话滞后失败不得清掉新会话正在进行的读表任务', async () => {
    let rejectFirst!: (error: Error) => void;
    let resolveSecondHead!: (rows: unknown) => void;
    let resolveSecondIcon!: (rows: unknown) => void;
    let headReads = 0;
    let iconReads = 0;
    const { api } = fixture<typeof import('../assets/script/app/HeadArt')>('HeadArt', {
        '../framework/ref/RefUtil': {
            RefUtil: {
                instance: {
                    getRefAllAsync: (name: string) => {
                        if (name === TableNames.HEAD_TABLE) {
                            headReads += 1;
                            if (headReads === 1) {
                                return new Promise((_, reject) => {
                                    rejectFirst = reject;
                                });
                            }
                            return new Promise((resolve) => {
                                resolveSecondHead = resolve;
                            });
                        }
                        iconReads += 1;
                        if (iconReads === 1) return Promise.resolve([]);
                        return new Promise((resolve) => {
                            resolveSecondIcon = resolve;
                        });
                    },
                },
            },
        },
    });

    const firstTask = api.HeadArt.loadHeadArtResolver();
    await Promise.resolve();
    api.HeadArt.releaseSessionArt();

    const secondTask = api.HeadArt.loadHeadArtResolver();
    await Promise.resolve();
    rejectFirst(new Error('old session failed'));
    const firstResolver = await firstTask;
    assert.equal(firstResolver.artName('70001'), '');

    const thirdTask = api.HeadArt.loadHeadArtResolver();
    assert.equal(headReads, 2, '旧会话失败不得清空新会话缓存任务导致第三次读表');

    resolveSecondHead([{ resId: 70001, icon: '图标_头像_主角' }]);
    resolveSecondIcon([{ key: '图标_头像_主角', path: 'ui://图标/图标_头像_主角' }]);
    const [secondResolver, thirdResolver] = await Promise.all([secondTask, thirdTask]);
    assert.equal(secondResolver.artName('70001'), '图标_头像_主角');
    assert.equal(thirdResolver.artName('70001'), '图标_头像_主角');
    api.HeadArt.releaseSessionArt();
});

test('头像表读取同步抛错时不缓存失败结果，后续调用可重试成功', async () => {
    let attempt = 0;
    const { api } = fixture<typeof import('../assets/script/app/HeadArt')>('HeadArt');
    const configs = {
        getTable(name: string) {
            attempt += 1;
            if (attempt === 1) throw new Error('sync boom');
            if (name === TableNames.HEAD_TABLE) return Promise.resolve([{ resId: 70001, icon: '图标_头像_主角' }]);
            return Promise.resolve([{ key: '图标_头像_主角', path: 'ui://图标/图标_头像_主角' }]);
        },
    } as unknown as import('../assets/script/core/config/ConfigService').ConfigService;

    const failed = await api.HeadArt.loadHeadArtResolver(configs);
    assert.equal(failed.artName('70001'), '');
    assert.equal(attempt, 1);

    const retried = await api.HeadArt.loadHeadArtResolver(configs);
    assert.equal(retried.artName('70001'), '图标_头像_主角');
    assert.equal(attempt, 3);
    api.HeadArt.releaseSessionArt();
});

test('红点加载保留美术表并在退出时释放', async () => {
    const { api, paths, frames, disposeSession } = fixture<typeof import('../assets/script/app/common/RedDotArt')>('common/RedDotArt');
    await api.preloadRedDotFrames();
    assert.deepEqual(paths, Array.from(api.RED_DOT_ART_KEYS, (key) => api.redDotArtPath(key)));
    api.releaseRedDotFrames();
    disposeSession();
    assert.ok(frames.every((frame) => frame.refs === 0));
});

test('资源栏默认目录仍走货币映射，同时支持显式根目录', async () => {
    const { api, paths } = fixture<typeof import('../assets/script/app/main/MainResBarArt')>('main/MainResBarArt');
    await api.loadResBarSprite('图标_经验值');
    await api.loadResBarSprite('a', 'custom');
    assert.deepEqual(paths, [`${resIconRoot('图标_经验值')}/图标_经验值/spriteFrame`, 'custom/a/spriteFrame']);
});

test('公共奖励格美术缓存并发去重，退出登录统一释放引用', async () => {
    const { api, paths, frames, disposeSession } = fixture<typeof import('../assets/script/app/common/RewardItemArt')>('common/RewardItemArt', {
        '../../core/config/TableNames': TableNames,
        '../../framework/ref/RefUtil': { RefUtil: { instance: { getRefAllAsync: async () => [] } } },
        '../itemdetail/ItemDetailArtLoader': { itemQualityFrameRelPath: () => 'image/common/cu_quality_01' },
        '../itemdetail/ItemDetailTable': { cardItemIdsOf: () => new Set(), itemFrameQualityOf: (q: number) => q },
        './GemReward': { GEM_TABLE: 'gem', GEM_QUALITY_TABLE: 'gemQuality', gemRewardOf: () => null, parseGemRows: () => new Map(), parseGemQualityRows: () => new Map() },
        './ResTypes': { ResBarCell: { Unknown: 'unknown' }, resBarCellOfRefId: () => null, resBarIconSpritePath: () => '', parseEquipRows: () => new Map() },
    });
    const [first, same] = await Promise.all([
        api.loadRewardItemFrame('image/common/cu_quality_01'),
        api.loadRewardItemFrame('image/common/cu_quality_01'),
    ]);
    assert.equal(first, same);
    assert.deepEqual(paths, ['image/common/cu_quality_01/spriteFrame']);
    api.releaseRewardItemArt();
    disposeSession();
    assert.ok(frames.every((frame) => frame.refs === 0));
});
