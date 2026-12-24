/**
 * auto-atlas 容量账护栏（代码审查规范 §4「构建期才切图 / 糊图」）。
 *
 * 历史失效：给 `image/buildings/` 加图后没同步扩 `auto-atlas.pac.meta` 容量，
 * 本地零报错，构建期才切图 / 糊图（规则 403）。
 *
 * 判据口径 2026-11-05 实测校正：
 *  · 全库 56 个 auto-atlas 中 15 个目录像素总量超 1024² 且运行正常（Cocos 分多页），
 *    所以「总量 ≤ 单页容量」**不是**全库硬规则，只对要求单页的关键目录生效；
 *  · 全库硬规则是容量字段合法 + 单图不超尺寸，已知例外按**基线锁定**（新增或消失都要红）。
 *
 * 真源函数在 tools/verify/auto_atlas_capacity.mjs，本用例不在测试里另抄像素算法。
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
    atlasReport,
    isPackablePng,
    listAtlases,
    listPngs,
    readAtlasLimit,
} from '../tools/verify/auto_atlas_capacity.mjs';

const BUILDINGS = 'assets/resources/image/buildings/auto-atlas.pac.meta';

/** 容量字段为 0 / 缺失的目录基线：icons/common 已补齐容量，当前为空集，再出现即新增要红。 */
const KNOWN_BAD_LIMIT: string[] = [];

/** 2026-11-05 实测快照：单图尺寸超出所在图集容量（大背景，非图集碎图）。
 * 2026-11-05 晚：`image/bg_match`（720×1610）与 `bigmap/bigMapBG`（2048×2048）已移出图集覆盖范围
 * （前者进 `resources/image` 根，后者进 bigmap bundle 的 image 根目录），本基线回到空集 —— 再出现即新增，要红。 */
const KNOWN_OVERSIZED_SINGLE: string[] = [];

const dirOf = (metaPath: string) => metaPath.replace(/\/auto-atlas\.pac\.meta$/, '');

test('C1 全库 auto-atlas 容量字段合法：0 值例外只允许登记过的那一个', () => {
    const metas = listAtlases();
    assert.ok(metas.length >= 50, `auto-atlas 数量应 ≥50，实际 ${metas.length}（扫描根目录写错会掉到 0）`);
    const bad = metas
        .filter((metaPath) => {
            const { maxWidth, maxHeight } = readAtlasLimit(metaPath);
            return !Number.isInteger(maxWidth) || maxWidth <= 0
                || !Number.isInteger(maxHeight) || maxHeight <= 0;
        })
        .map(dirOf)
        .sort();
    assert.deepEqual(bad, KNOWN_BAD_LIMIT.slice().sort(),
        '容量字段为 0 / 缺失的目录集合变了：新增要修配置，消失要把基线例外一并删掉');
});

test('C2 image/buildings 容量账：加图后已扩容到 2048，且 1024 确实装不下', () => {
    const report = atlasReport(BUILDINGS);
    assert.equal(report.maxWidth, 2048, '规则 403：该目录必须扩到 2048');
    assert.equal(report.maxHeight, 2048);
    assert.ok(report.files > 0, '目录里一张图都没扫到 ⇒ 扫描路径失效，后面全是假绿');
    assert.ok(report.pixels > 1024 * 1024,
        `2.27M 像素的历史前提变了（实测 ${report.pixels}），1024² 若已够用请重新确认是否需要 2048`);
    assert.ok(report.pixels <= report.capacity,
        `像素总量 ${report.pixels} 超出单页容量 ${report.capacity}，加图后没扩容`);
    assert.equal(report.oversizedSingle, false);
    assert.equal(report.ok, true, report.reasons.join('；'));
});

test('C3 护栏有效性：把容量注入回 1024 必须立刻判不通过（不扩散容就红）', () => {
    const report = atlasReport(BUILDINGS, { maxWidth: 1024, maxHeight: 1024 });
    assert.equal(report.ok, false, '容量不足时报告必须不通过，否则整个护栏是摆设');
    assert.equal(report.overCapacity, true);
    assert.ok(report.pixels > report.capacity);
    assert.ok(report.reasons.some((reason) => reason.includes('单页容量')),
        `诊断信息要能直接指出原因，实际：${report.reasons.join('；')}`);
});

test('C4 单图超容量只允许登记过的目录（新增即红）', () => {
    const oversized = listAtlases()
        .map((metaPath) => atlasReport(metaPath))
        .filter((report) => report.limitValid && report.oversizedSingle)
        .map((report) => report.dir)
        .sort();
    assert.deepEqual(oversized, KNOWN_OVERSIZED_SINGLE.slice().sort(),
        '单图尺寸超容量的目录集合变了：新加的大图要么扩容、要么显式登记为已知例外');
});

test('C5 容量字段非法时也必须判不通过（0 值不能被当成「不限制」悄悄放过）', () => {
    const report = atlasReport(BUILDINGS, { maxWidth: 0 });
    assert.equal(report.limitValid, false);
    assert.equal(report.ok, false);
    assert.equal(report.capacity, 0);
    assert.ok(report.reasons.some((reason) => reason.includes('容量字段非法')));
});

/**
 * 2026-11-30 删除旧 `damage_stats_panel.png`（2.2 MB，已被 panel_v2 取代）后，
 * gameui 目录剩 57 张、951,506 像素。2048 容量保留（57 张仍有打包余量），
 * 回退 768 必须判超容量 —— 1024 已能装下当前内容，不能再拿它当“必红”护栏。
 * 2026-12-24 斜纹底板 `bg_01`（663×130）迁至公共 `common/ui/panel/panel_striped_dark.png` 后，
 * 当前 55 张、576,775 像素，768² 已能装下，回退 640² 必须判超容量。
 */
test('C6 battle/gameui 容量覆盖当前 HUD 图：回退 640 必须报超容量', () => {
    const meta = 'assets/bundles/battle/image/gameui/auto-atlas.pac.meta';
    const report = atlasReport(meta);
    assert.ok(report.files > 0);
    assert.equal(report.oversizedSingle, false, report.reasons.join('；'));
    assert.ok(report.pixels <= report.capacity,
        `像素总量 ${report.pixels} 超出单页容量 ${report.capacity}`);
    const rollback = atlasReport(meta, { maxWidth: 640, maxHeight: 640 });
    assert.equal(rollback.ok, false);
    assert.equal(rollback.overCapacity, true);
});

/**
 * 结算页目录**要求单页装得下**（不是全库规则，只对这类目录成立）。
 *
 * 该目录 `removeTextureInBundle` / `removeImageInBundle` / `removeSpriteAtlasInBundle`
 * 三条全为 true：出包时原图不进包、只留图集，所以一旦分页或装不下，运行期就是
 * `frame should not be invalid` → `SpriteFrame.getGFXTexture` 空指针（每帧崩）。
 *
 * 2026-11-19 实测：r1479 加 MVP 卡六张图后 1,243,300 像素 > 1,048,576（超 18.6%），
 * 已把全屏底板 `bg_01` 移出该目录（671×811 = 544,181，占 43.8%）→ 剩 699,119。
 * 2026-11-30 删除 5 张旧结算图后剩 503,196，仍要求单页装得下；
 * 再加图前先看这条；大图请移出目录，不要靠扩容 —— 2048² 只为装 0.5M 像素，白占 12MB 显存。
 */
const SETTLEMENT_ATLAS = 'assets/bundles/battle/image/settlement/auto-atlas.pac.meta';

test('C7 settlement 图集必须单页装得下：该目录原图不进包，分页即运行期崩', () => {
    const report = atlasReport(SETTLEMENT_ATLAS);
    assert.ok(report.files > 0, '目录里一张图都没扫到 ⇒ 扫描路径失效，后面全是假绿');
    assert.ok(report.pixels <= report.capacity,
        `像素总量 ${report.pixels} 超出单页容量 ${report.capacity}：大图（全屏底板一类）请移出该目录，`
        + '不要靠扩容 —— 该目录三条 remove*InBundle 会把原图剔出包，分页就会在 Batcher2D 提交坏帧');
    assert.equal(report.oversizedSingle, false, report.reasons.join('；'));
    assert.equal(report.ok, true, report.reasons.join('；'));
    // 护栏自检（与 C3 同口径）：容量压到 512² 必须立刻判不通过，否则这条是摆设。
    assert.equal(atlasReport(SETTLEMENT_ATLAS, { maxWidth: 512, maxHeight: 512 }).ok, false,
        '容量不足时报告必须不通过');
});

/**
 * territory 自动图集单页合批护栏（2026-12-10 升级为 2048² 单页）：
 *  · 旧口径 1024² 会把 32 张建筑打散到 3 页、云影打散到 2 页，且把地图动画建筑（篝火 4 帧 + 木马 8 帧）
 *    以及弹窗碎图（chest_open_chest / xlbx_bg_01）挡在图集外，导致断批；
 *  · 现口径扩容到 2048² 单页（引擎 preview-pac 实测 1 页 1518×2047，88 帧全收），
 *    地图低配光环（60 帧）拆进平级独立图集 `image/territory-aura/`（1024² 单页），
 *    同时继续排除弹窗高清光环（60 帧）、云拆图母版（7 张）、海面大图/平铺 tile（4 张）与两张弹窗大底板（bg.png）。
 */
const TERRITORY_ATLAS = 'assets/resources/image/territory/auto-atlas.pac.meta';
const TERRITORY_AURA_ATLAS = 'assets/resources/image/territory-aura/auto-atlas.pac.meta';

test('C8 territory 图集 2048² 单页合批：地图动画建筑/弹窗碎图进图集，大图/母版/高清光环保持排除', () => {
    const dir = 'assets/resources/image/territory';
    const all = listPngs(dir, { packableOnly: false });
    const packed = listPngs(dir);

    assert.ok(all.length > packed.length, 'territory 必须存在 packable:false 的图，否则过滤没生效');
    // 2026-12-17：monsterbox/bg、playerlevel/bg 统一收敛至 common/ui/panel/bg 后，
    // 排除数由 67 降至 65 ⇒ 阈值同步到 62，仍能抓住"高清光环/海面被误打包"。
    assert.ok(all.length - packed.length >= 62,
        `移出图集的图少于 62 张（实际 ${all.length - packed.length}）：高清光环/海面可能被误打包`);

    // 地图层动画建筑 + 弹窗碎图必须进共享图集参与合批
    assert.equal(isPackablePng(path.join(dir, 'campfire', 'gh_0000.png')), true);
    assert.equal(isPackablePng(path.join(dir, 'campfire', 'gh_0003.png')), true);
    assert.equal(isPackablePng(path.join(dir, 'yymm', 'yymm_0000.png')), true);
    assert.equal(isPackablePng(path.join(dir, 'yymm', 'yymm_0007.png')), true);
    assert.equal(isPackablePng(path.join(dir, 'chest_open', 'chest_open_chest.png')), true);
    assert.equal(isPackablePng(path.join(dir, 'panel', 'monsterbox', 'xlbx_bg_01.png')), true);

    // 离线母版、海面平铺/大图与弹窗高清光环保持不进图集
    assert.equal(isPackablePng(path.join(dir, 'cloud', 'cloud_idle_0.png')), false);
    assert.equal(isPackablePng(path.join(dir, 'sea', 'bg_sea_dark_flat_2500.png')), false);
    assert.equal(isPackablePng(path.join(dir, 'sea', 'tile_wave_lines_512.png')), false);
    assert.equal(isPackablePng(path.join(dir, 'effect_pic', 'aura_gold', '021 SLBLJS aura_rare_foreground-1_00.png')), false);

    const report = atlasReport(TERRITORY_ATLAS);
    assert.equal(report.maxWidth, 2048, 'territory 图集必须保持 2048 单页合批容量');
    assert.equal(report.maxHeight, 2048);
    assert.ok(report.files >= 82 && report.files <= 105,
        `territory 入图集帧数异常：${report.files}（应约 96）`);
    assert.ok(report.pixels <= report.capacity,
        `territory 入图集像素 ${report.pixels} 超出 2048² 单页容量 ${report.capacity}`);
    assert.equal(report.oversizedSingle, false, report.reasons.join('；'));
    assert.equal(report.ok, true, report.reasons.join('；'));

    // 护栏自检（与 C3/C6/C7 同口径）：回退 1024² 必须立即报超容量
    const rollback = atlasReport(TERRITORY_ATLAS, { maxWidth: 1024, maxHeight: 1024 });
    assert.equal(rollback.ok, false, '回退 1024² 时必须判不通过');
    assert.equal(rollback.overCapacity, true);
});

test('首通奖励独立图集整页容纳 96 帧光圈和 21 张图标', () => {
    const dir = 'assets/resources/image/territory-stage-reward';
    const meta = path.join(dir, 'auto-atlas.pac.meta');
    const files = listPngs(dir);
    assert.equal(files.filter(file => path.basename(file).startsWith('reward_aura_')).length, 96);
    assert.equal(files.length, 117);
    const report = atlasReport(meta);
    assert.equal(report.maxWidth, 2048);
    assert.equal(report.maxHeight, 2048);
    assert.equal(report.ok, true, report.reasons.join('；'));
    assert.equal(atlasReport(meta, { maxWidth: 1024, maxHeight: 1024 }).overCapacity, true);
});

test('C9 territory-aura 独立图集 1024² 单页合批：3/4 级地图巡逻宝箱光环 60 帧全进单页', () => {
    const dir = 'assets/resources/image/territory-aura';
    const all = listPngs(dir, { packableOnly: false });
    const packed = listPngs(dir);

    assert.equal(all.length, 60, `territory-aura 应包含紫/金各 30 帧，实际 ${all.length}`);
    assert.equal(packed.length, 60, `territory-aura 必须全部 packable:true，实际 ${packed.length}`);

    const report = atlasReport(TERRITORY_AURA_ATLAS);
    assert.equal(report.maxWidth, 1024);
    assert.equal(report.maxHeight, 1024);
    assert.equal(report.files, 60);
    assert.ok(report.pixels <= report.capacity,
        `territory-aura 像素 ${report.pixels} 超出 1024² 单页容量 ${report.capacity}`);
    assert.equal(report.oversizedSingle, false, report.reasons.join('；'));
    assert.equal(report.ok, true, report.reasons.join('；'));

    // 护栏自检：回退 512² 必须立即报超容量
    const rollback = atlasReport(TERRITORY_AURA_ATLAS, { maxWidth: 512, maxHeight: 512 });
    assert.equal(rollback.ok, false, '回退 512² 时必须判不通过');
    assert.equal(rollback.overCapacity, true);
});

const MAIN_ATLAS = 'assets/resources/image/main/auto-atlas.pac.meta';
const MAIN_SPLIT_ATLASES = [
    'assets/bundles/main-pages/image/tower/auto-atlas.pac.meta',
    'assets/bundles/main-pages/image/wall/auto-atlas.pac.meta',
    'assets/bundles/main-pages/image/roleSkin/auto-atlas.pac.meta',
    'assets/bundles/main-pages/image/tabbar/auto-atlas.pac.meta',
    'assets/bundles/main-pages/image/equipdecompose/auto-atlas.pac.meta',
] as const;

test('C10 image/main 保持 1024² 单页合批：二级页与大图拆出 main-pages 后不再越界分页', () => {
    const report = atlasReport(MAIN_ATLAS);
    assert.equal(report.maxWidth, 1024, 'image/main 必须保持 1024 单页容量');
    assert.equal(report.maxHeight, 1024);
    assert.ok(report.files > 0 && report.files <= 90, `image/main 入图集帧数异常：${report.files}`);
    assert.ok(report.pixels <= report.capacity,
        `image/main 像素总量 ${report.pixels} 超出 1024² 单页容量 ${report.capacity}：非主城首屏切图请放入对应分包或独立目录`);
    assert.equal(report.oversizedSingle, false, report.reasons.join('；'));
    assert.equal(report.ok, true, report.reasons.join('；'));

    // 护栏自检：回退 768² 必须立即报超容量
    const rollback = atlasReport(MAIN_ATLAS, { maxWidth: 768, maxHeight: 768 });
    assert.equal(rollback.ok, false, '回退 768² 时必须判不通过');
    assert.equal(rollback.overCapacity, true);

    // 迁出到 main-pages 的 5 个独立图集同样满足 1024² 单页装得下，且两张防御塔大图保持 packable:false
    assert.equal(isPackablePng('assets/bundles/main-pages/image/tower/bg_01.png'), false);
    assert.equal(isPackablePng('assets/bundles/main-pages/image/tower/dik.png'), false);
    for (const meta of MAIN_SPLIT_ATLASES) {
        const sub = atlasReport(meta);
        assert.ok(sub.files > 0, `${meta} 目录内未扫到可打包 PNG`);
        assert.equal(sub.ok, true, `${meta} 超出单页容量：${sub.reasons.join('；')}`);
    }
});
