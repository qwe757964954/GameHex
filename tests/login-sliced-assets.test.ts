/**
 * login 切图九宫格化守卫（2026-12-24）。
 *
 * | 组 | 内容 | 错了会怎样 |
 * |---|---|---|
 * | LS1 | 7 张母图 PNG 实际像素尺寸、border、trimType、packable、vertices ↔ `.meta` 对账 | 九宫拉伸后变形，或母图又被换回大图撑包体/图集 |
 * | LS2 | LoginRoot / LaunchProgress / ServerSelectItem 默认 Sprite 为 SLICED(1) + CUSTOM(0) + trim=false，节点尺寸不变 | 母图缩小后仍 SIMPLE/TRIMMED，会显示成小块或被裁小 |
 * | LS3 | 图标、圆点、眼睛、勾选框保持原样且仍 SIMPLE，FILLED 进度条保持 FILLED；login 18 张 PNG 全部有引用 | 误把图标做九宫格或留下未使用资源 |
 * | LS4 | 选服条目三态底图与 LoginRoot 运行时换帧共享同一几何，三态 size/border 完全一致 | 运行时换帧九宫几何跳变 |
 *
 * 离线九宫渲染 vs 原图/显示尺寸参考逐像素：
 * - login_input 原 342×60 → 23×23 border [11,11,11,11]，目标 342×60 diff = 0；
 * - login_input_password 原 342×60（旧显示 332×50）→ 23×23 border [11,11,11,11]，目标 332×50 diff = 0；
 * - login_server 原 479×61 → 19×21 border [9,10,9,10]，目标 479×61 diff = 0；
 * - login_loading_progress_track 原 568×26 → 13×13 border [6,6,6,6]，目标 568×26 diff = 0；
 * - login_server_row/_disabled/_selected 原 160×96 → 59×96 border [29,30,29,30]，目标 540×92 diff = 0。
 * 字节合计 25,602 → 21,647 B（-3,955 B）；源像素面积 131,107 → 18,618 px²（-112,489 px²）。
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { assetDirPaths, assetPath } from './helpers/asset-paths';

type Obj = Record<string, any>;

const DIR = 'image/login';
const PREFABS = {
    login: assetPath('ui/login/LoginRoot.prefab'),
    serverItem: assetPath('ui/login/ServerSelectItem.prefab'),
    launch: assetPath('ui/loading/LaunchProgress.prefab'),
    tips: assetPath('ui/common/CommonTips.prefab'),
};

const SLICED = [
    'login_input',
    'login_input_password',
    'login_server',
    'login_loading_progress_track',
    'login_server_row',
    'login_server_row_disabled',
    'login_server_row_selected',
] as const;

const UNCHANGED_TYPES: Readonly<Record<string, string>> = {
    login_arrow: 'auto',
    login_check: 'custom',
    login_checkbox: 'custom',
    login_dot_full: 'auto',
    login_dot_maintenance: 'auto',
    login_dot_normal: 'auto',
    login_eye: 'custom',
    login_eye_open: 'auto',
    login_server_check: 'custom',
    login_server_dot: 'custom',
};

function spriteMeta(name: string): { frameUuid: string; data: Obj } {
    const meta = JSON.parse(readFileSync(assetPath(`${DIR}/${name}.png.meta`), 'utf8')) as {
        subMetas: Record<string, { uuid: string; userData: Obj }>;
    };
    return { frameUuid: meta.subMetas.f9941.uuid, data: meta.subMetas.f9941.userData };
}

/** 直接读 PNG IHDR，防止只改 meta 没换实际母图。 */
function pngSize(name: string): [number, number] {
    const buf = readFileSync(assetPath(`${DIR}/${name}.png`));
    assert.equal(buf.readUInt32BE(0), 0x89504e47, `${name} 不是合法 PNG`);
    return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

function readPrefab(path: string): Obj[] {
    return JSON.parse(readFileSync(path, 'utf8')) as Obj[];
}

function spritesOf(prefab: Obj[], frameUuid: string): Obj[] {
    return prefab.filter((entry) => entry?.__type__ === 'cc.Sprite'
        && entry._spriteFrame?.__uuid__ === frameUuid);
}

function spriteOwner(prefab: Obj[], sprite: Obj): { name: string; size: [number, number] } {
    const index = prefab.indexOf(sprite);
    const node = prefab.find((entry) => entry?.__type__ === 'cc.Node'
        && (entry._components ?? []).some((ref: Obj) => ref.__id__ === index));
    assert.ok(node, 'Sprite 找不到归属节点');
    const transform = (node._components ?? [])
        .map((ref: Obj) => prefab[ref.__id__])
        .find((entry: Obj) => entry?.__type__ === 'cc.UITransform');
    assert.ok(transform, `节点 ${node._name} 缺少 UITransform`);
    return {
        name: node._name,
        size: [transform._contentSize.width, transform._contentSize.height],
    };
}

test('LS1 7 张九宫母图已缩到最小且 PNG/meta 对账一致', () => {
    // [left, top, right, bottom]
    const expected: ReadonlyArray<{
        name: string;
        size: readonly [number, number];
        border: readonly [number, number, number, number];
    }> = [
        { name: 'login_input', size: [23, 23], border: [11, 11, 11, 11] },
        { name: 'login_input_password', size: [23, 23], border: [11, 11, 11, 11] },
        { name: 'login_server', size: [19, 21], border: [9, 10, 9, 10] },
        { name: 'login_loading_progress_track', size: [13, 13], border: [6, 6, 6, 6] },
        // 仅横向九宫：保留全高 96、纵向 30/30，中间 102 列恒定取 1 列
        { name: 'login_server_row', size: [59, 96], border: [29, 30, 29, 30] },
        { name: 'login_server_row_disabled', size: [59, 96], border: [29, 30, 29, 30] },
        { name: 'login_server_row_selected', size: [59, 96], border: [29, 30, 29, 30] },
    ];
    for (const { name, size, border } of expected) {
        const { data } = spriteMeta(name);
        assert.deepEqual(pngSize(name), [...size], `${name} 实际 PNG 尺寸`);
        assert.equal(data.width, size[0], `${name} width`);
        assert.equal(data.height, size[1], `${name} height`);
        assert.equal(data.rawWidth, size[0], `${name} rawWidth`);
        assert.equal(data.rawHeight, size[1], `${name} rawHeight`);
        assert.equal(data.offsetX, 0, `${name} offsetX 必须清零`);
        assert.equal(data.offsetY, 0, `${name} offsetY 必须清零`);
        assert.equal(data.trimX, 0, `${name} trimX 必须清零`);
        assert.equal(data.trimY, 0, `${name} trimY 必须清零`);
        assert.equal(data.trimType, 'none', `${name} trimType 必须 none，否则 border 会偏`);
        assert.equal(data.borderLeft, border[0], `${name} borderLeft`);
        assert.equal(data.borderTop, border[1], `${name} borderTop`);
        assert.equal(data.borderRight, border[2], `${name} borderRight`);
        assert.equal(data.borderBottom, border[3], `${name} borderBottom`);
        assert.equal(data.packable, true, `${name} packable`);
        const W = size[0], H = size[1];
        assert.deepEqual(data.vertices.uv, [0, H, W, H, 0, 0, W, 0], `${name} vertices.uv 未同步母图尺寸`);
        assert.deepEqual(data.vertices.nuv, [0, 0, 1, 0, 0, 1, 1, 1], `${name} vertices.nuv`);
        assert.deepEqual(data.vertices.rawPosition, [-W / 2, -H / 2, 0, W / 2, -H / 2, 0, -W / 2, H / 2, 0, W / 2, H / 2, 0],
            `${name} vertices.rawPosition 未同步母图尺寸`);
        assert.deepEqual(data.vertices.indexes, [0, 1, 2, 2, 1, 3], `${name} vertices.indexes`);
    }
});

test('LS2 prefab 默认 Sprite 全部 SLICED(1) + CUSTOM(0) + 不裁剪，节点尺寸不变', () => {
    const login = readPrefab(PREFABS.login);
    const launch = readPrefab(PREFABS.launch);
    const serverItem = readPrefab(PREFABS.serverItem);
    const expected: ReadonlyArray<{
        name: string;
        prefab: Obj[];
        node: string;
        nodeSize: readonly [number, number];
    }> = [
        { name: 'login_input', prefab: login, node: 'AccountEditFrame', nodeSize: [342, 60] },
        { name: 'login_input_password', prefab: login, node: 'PasswordAccountFrame', nodeSize: [332, 50] },
        { name: 'login_server', prefab: login, node: 'ServerBtn', nodeSize: [479, 61] },
        { name: 'login_loading_progress_track', prefab: launch, node: 'ProgressTrack', nodeSize: [568, 26] },
        { name: 'login_server_row_selected', prefab: serverItem, node: 'Background', nodeSize: [540, 92] },
    ];
    for (const { name, prefab, node, nodeSize } of expected) {
        const sprites = spritesOf(prefab, spriteMeta(name).frameUuid);
        assert.equal(sprites.length, 1, `${name} 的 Sprite 引用数量变了`);
        const sprite = sprites[0];
        assert.equal(sprite._type, 1, `${name} 应设为 SLICED(1)`);
        assert.equal(sprite._sizeMode, 0, `${name} 应保持 CUSTOM(0)`);
        assert.equal(sprite._isTrimmedMode, false, `${name} 必须关闭 _isTrimmedMode`);
        assert.deepEqual(spriteOwner(prefab, sprite), { name: node, size: [...nodeSize] },
            `${name} 的归属节点或尺寸不应被改动`);
    }
});

test('LS3 图标/圆点/眼睛/勾选框保持原样且仍 SIMPLE，FILLED 进度条不动，18 张 PNG 全部被引用', () => {
    for (const [name, trimType] of Object.entries(UNCHANGED_TYPES)) {
        const { data } = spriteMeta(name);
        assert.equal(data.borderLeft + data.borderTop + data.borderRight + data.borderBottom, 0,
            `${name} 是图标/圆点/文字图，不做九宫格`);
        assert.equal(data.trimType, trimType, `${name} trimType 应保持原值`);
    }

    const login = readPrefab(PREFABS.login);
    const serverItem = readPrefab(PREFABS.serverItem);
    const launch = readPrefab(PREFABS.launch);
    const tips = readPrefab(PREFABS.tips);
    const simpleChecks: ReadonlyArray<{ name: string; prefab: Obj[]; count: number }> = [
        { name: 'login_checkbox', prefab: login, count: 1 },
        { name: 'login_check', prefab: login, count: 1 },
        { name: 'login_eye', prefab: login, count: 1 },
        { name: 'login_dot_maintenance', prefab: login, count: 1 },
        { name: 'login_arrow', prefab: login, count: 1 },
        { name: 'login_server_dot', prefab: serverItem, count: 1 },
        { name: 'login_server_check', prefab: serverItem, count: 1 },
        // CommonTips 以 40×40 显示 login_checkbox，43×42 原图按 SIMPLE 缩放，不能改九宫格
        { name: 'login_checkbox', prefab: tips, count: 1 },
        { name: 'login_check', prefab: tips, count: 1 },
    ];
    for (const { name, prefab, count } of simpleChecks) {
        const sprites = spritesOf(prefab, spriteMeta(name).frameUuid);
        assert.equal(sprites.length, count, `${name} 的 Sprite 引用数量变了`);
        for (const sprite of sprites) {
            assert.equal(sprite._type, 0, `${name} 保持 SIMPLE(0)`);
        }
    }

    const fill = spritesOf(launch, spriteMeta('login_loading_progress_fill').frameUuid);
    assert.equal(fill.length, 1, 'login_loading_progress_fill 的 Sprite 引用数量变了');
    assert.equal(fill[0]._type, 3, '进度填充条保持 FILLED(3)');

    // login 目录所有 PNG 均应在现有弹窗/prefab 中有真实引用，不存在未使用资源
    const dirs = assetDirPaths(DIR);
    const pngs = dirs.flatMap((dir) => readdirSync(dir).filter((file) => file.endsWith('.png')).map((file) => file.replace(/\.png$/, '')));
    const allNames = [...SLICED, ...Object.keys(UNCHANGED_TYPES), 'login_loading_progress_fill'].sort();
    assert.deepEqual([...new Set(pngs)].sort(), allNames, 'login 目录 PNG 清单与受控清单不一致');
    assert.equal(pngs.length, allNames.length, 'login 目录不应出现重名/多余 PNG');
    const prefabTexts = [PREFABS.login, PREFABS.serverItem, PREFABS.launch, PREFABS.tips]
        .map((path) => readFileSync(path, 'utf8'));
    for (const name of allNames) {
        const uuid = spriteMeta(name).frameUuid;
        assert.ok(prefabTexts.some((text) => text.includes(uuid)), `${name} 至少应被一个 prefab/脚本属性引用`);
    }
});

test('LS4 运行时换帧共享同一几何：选服三态底图 size/border 完全一致，LoginRoot 脚本换帧引用齐全', () => {
    const row = spriteMeta('login_server_row').data;
    for (const name of ['login_server_row', 'login_server_row_disabled', 'login_server_row_selected']) {
        const { data } = spriteMeta(name);
        assert.equal(data.width, 59, `${name} width 必须为 59`);
        assert.equal(data.height, 96, `${name} height 必须为 96`);
        assert.deepEqual(
            [data.borderLeft, data.borderTop, data.borderRight, data.borderBottom],
            [29, 30, 29, 30],
            `${name} border 必须与同一 Background 上的其余状态一致`,
        );
        assert.ok(data.width - data.borderLeft - data.borderRight >= 1, `${name} 横向至少保留 1px 中心列`);
        assert.ok(data.height - data.borderTop - data.borderBottom >= 1, `${name} 纵向至少保留 1px 中心行`);
    }
    assert.equal(row.borderLeft, 29, 'login_server_row 左侧固定区保持 29');
    assert.equal(row.borderTop, 30, 'login_server_row 顶部固定区保持 30');

    const serverItem = readPrefab(PREFABS.serverItem);
    const script = serverItem.find((entry) => entry?.normalFrame && entry?.selectedFrame && entry?.disabledFrame);
    assert.ok(script, 'ServerSelectItem 缺少三态换帧脚本组件');
    const uuid = (name: string) => spriteMeta(name).frameUuid;
    assert.equal(script.normalFrame.__uuid__, uuid('login_server_row'), 'normalFrame 应绑定 login_server_row');
    assert.equal(script.selectedFrame.__uuid__, uuid('login_server_row_selected'), 'selectedFrame 应绑定 login_server_row_selected');
    assert.equal(script.disabledFrame.__uuid__, uuid('login_server_row_disabled'), 'disabledFrame 应绑定 login_server_row_disabled');

    const login = readPrefab(PREFABS.login);
    const loginScript = login.find((entry) => entry?.passwordHiddenFrame && entry?.passwordVisibleFrame);
    assert.ok(loginScript, 'LoginRoot 缺少密码/服务器状态换帧脚本组件');
    assert.equal(loginScript.passwordHiddenFrame.__uuid__, uuid('login_eye'));
    assert.equal(loginScript.passwordVisibleFrame.__uuid__, uuid('login_eye_open'));
    assert.equal(loginScript.serverDotNormalFrame.__uuid__, uuid('login_dot_normal'));
    assert.equal(loginScript.serverDotFullFrame.__uuid__, uuid('login_dot_full'));
    assert.equal(loginScript.serverDotMaintenanceFrame.__uuid__, uuid('login_dot_maintenance'));
});