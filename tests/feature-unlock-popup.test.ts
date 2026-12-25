/**
 * 「功能解锁弹窗」：配置开关、去重、本地已播记录、主色光晕与关闭飞行曲线。
 *
 * 钉住四件事：
 *  ① 运行时 `open` 表里角色行真的开了 `isShowOpen=1` 且文案可拆出「名称：描述」；
 *  ② 只给「未锁 + 开关开 + 没播过」的功能入队（列表页/底栏锁着的不能误弹）；
 *  ③ 图标主色采样（`dominantColorOfRgba`）与角色光色；
 *  ④ 弹窗 prefab 的整屏点击结构、普通 Alpha 混合光晕与接线守卫。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { dominantColorOfRgba } from '../assets/script/app/common/DominantColor';
import {
    FEATURE_UNLOCK_DEFAULT_GLOW,
    FEATURE_UNLOCK_FLIGHT_END_SCALE,
    FEATURE_UNLOCK_FLIGHT_SPEED,
    FEATURE_UNLOCK_REVEAL_AFTER_STEP,
    FEATURE_UNLOCK_GLOW_COLORS,
    featureUnlockAnnouncedStorageKey,
    featureUnlockRevealAfterStepOf,
    featureUnlockFlightAt,
    featureUnlockFlightSeconds,
    featureUnlockGlowColorOf,
    featureUnlockOwnerKeyOf,
    formatFeatureUnlockMessage,
    parseAnnouncedFeatureUnlocks,
    planFeatureUnlockPopups,
    resolveFeatureUnlockPopup,
    serializeAnnouncedFeatureUnlocks,
    splitFeatureUnlockName,
    type FeatureUnlockPopupRow,
} from '../assets/script/app/main/FeatureUnlockPopup';
import type { FeatureOpenRow, FeatureLockState } from '../assets/script/app/main/FeatureUnlock';
import { FEATURE_URL } from '../assets/script/app/main/MainFeatureKeys';

function recordExists(records: readonly unknown[], id: number | undefined): boolean {
    return id !== undefined && id >= 0 && id < records.length;
}

function readOpenRows(): FeatureOpenRow[] {
    const raw = JSON.parse(readFileSync('assets/remoteRef/refSmallAll.json', 'utf8')) as {
        open?: { k: string[]; v: unknown[][] };
    };
    const block = raw.open;
    if (!block) throw new Error('refSmallAll.json 里没有 open 块');
    return block.v.map((values) => {
        const row: Record<string, unknown> = {};
        block.k.forEach((key, index) => { row[key] = values[index]; });
        return row as unknown as FeatureOpenRow;
    });
}

const OPEN_ROWS = readOpenRows();
const ROLE_ROW = OPEN_ROWS.find(row => row.url === FEATURE_URL.RoleMain) as FeatureUnlockPopupRow | undefined;
const UNLOCKED: FeatureLockState = { locked: false, tip: '' };
const LOCKED: FeatureLockState = { locked: true, tip: '打赢巡逻宝箱解锁' };

test('★表：角色行开了开启动画并配了「名称：描述」', () => {
    const row = OPEN_ROWS.find(item => item.url === FEATURE_URL.RoleMain) as FeatureUnlockPopupRow | undefined;
    assert.ok(row, 'open 表缺少 TabRoleMain 行');
    assert.equal(Number(row.isShowOpen), 1, '角色系统开启动画应配 isShowOpen=1');
    assert.equal(row.name, '角色：解锁角色系统');
    const content = resolveFeatureUnlockPopup(row, FEATURE_URL.RoleMain);
    assert.ok(content);
    assert.equal(content.title, '角色');
    assert.equal(content.description, '解锁角色系统');
    assert.equal(formatFeatureUnlockMessage(content), '【角色】：解锁角色系统');
});

test('名称拆分：全角/半角冒号都行，没有冒号整段当名称', () => {
    assert.deepEqual(splitFeatureUnlockName('角色：解锁角色系统'), { title: '角色', description: '解锁角色系统' });
    assert.deepEqual(splitFeatureUnlockName(' 商店: 买卖道具 '), { title: '商店', description: '买卖道具' });
    assert.deepEqual(splitFeatureUnlockName('联盟'), { title: '联盟', description: '' });
    assert.deepEqual(splitFeatureUnlockName(''), { title: '', description: '' });
    assert.deepEqual(splitFeatureUnlockName(null), { title: '', description: '' });
});

test('开关没开 / 行不存在 ⇒ 不生成弹窗内容', () => {
    assert.equal(resolveFeatureUnlockPopup(null, 'TabRoleMain'), null);
    assert.equal(resolveFeatureUnlockPopup({ refId: 2, isShowOpen: 0, name: '角色：x' }, 'TabRoleMain'), null);
    assert.equal(resolveFeatureUnlockPopup({ refId: 2, isShowOpen: 1, name: '' }, 'TabRoleMain')?.title, '新功能');
});

test('只给「未锁 + 没播过 + isShowOpen=1」的功能入队，按 refId 升序', () => {
    const rows: FeatureOpenRow[] = [
        { refId: 2, url: 'TabRoleMain', isShowOpen: 1, name: '角色：解锁角色系统' } as FeatureUnlockPopupRow,
        { refId: 5, url: 'TabChallenge', isShowOpen: 1, name: '挑战：解锁挑战' } as FeatureUnlockPopupRow,
        { refId: 1, url: 'TabStore', isShowOpen: 0, name: '商店：x' } as FeatureUnlockPopupRow,
        { refId: 7, url: 'TabLocked', isShowOpen: 1, name: '锁：还锁着' } as FeatureUnlockPopupRow,
    ];
    const locks = new Map<string, FeatureLockState>([
        ['TabRoleMain', UNLOCKED], ['TabChallenge', UNLOCKED], ['TabStore', UNLOCKED], ['TabLocked', LOCKED],
    ]);
    const fresh = planFeatureUnlockPopups(rows, locks, new Set());
    assert.deepEqual(fresh.map(item => item.refId), [2, 5]);
    // 已经播过 2 的 ⇒ 只剩 5
    assert.deepEqual(planFeatureUnlockPopups(rows, locks, new Set([2])).map(item => item.refId), [5]);
    // 锁着的不弹
    assert.deepEqual(planFeatureUnlockPopups(rows, new Map([['TabLocked', LOCKED]]), new Set()), []);
});

test('已播记录：可往返解析，坏数据当空集合（宁可重播一次也别卡死）', () => {
    assert.equal(serializeAnnouncedFeatureUnlocks([5, 2, 2, -1, 0, 3]), '2,3,5');
    assert.deepEqual(Array.from(parseAnnouncedFeatureUnlocks('2,3,5')).sort(), [2, 3, 5]);
    assert.deepEqual(Array.from(parseAnnouncedFeatureUnlocks('')), []);
    assert.deepEqual(Array.from(parseAnnouncedFeatureUnlocks(null)), []);
    assert.deepEqual(Array.from(parseAnnouncedFeatureUnlocks('abc, -2, 7')), [7]);
});

test('★已播键按账号隔离：换新账号不继承旧账号的已播记录（同浏览器新账号仍能弹）', () => {
    const oldAccount = featureUnlockOwnerKeyOf({ roleId: 10001, serverId: 1 });
    const newAccount = featureUnlockOwnerKeyOf({ roleId: 10002, serverId: 1 });
    const otherServer = featureUnlockOwnerKeyOf({ roleId: 10001, serverId: 2 });
    assert.equal(oldAccount, '1:10001');
    assert.equal(newAccount, '1:10002');
    assert.equal(otherServer, '2:10001');
    assert.equal(featureUnlockAnnouncedStorageKey(oldAccount), 'feature_unlock_popup_announced:1:10001');
    assert.notEqual(featureUnlockAnnouncedStorageKey(oldAccount), featureUnlockAnnouncedStorageKey(newAccount));
    assert.notEqual(featureUnlockAnnouncedStorageKey(oldAccount), featureUnlockAnnouncedStorageKey(otherServer));
    // 读不到角色不读写旧的整机键（老键 `feature_unlock_popup_announced` 里可能已被别的账号写过 2）
    assert.equal(featureUnlockOwnerKeyOf(null), '');
    assert.equal(featureUnlockOwnerKeyOf({ roleId: '', serverId: 1 }), '');
    assert.equal(featureUnlockAnnouncedStorageKey(''), 'feature_unlock_popup_announced:anonymous');
    assert.notEqual(featureUnlockAnnouncedStorageKey(''), 'feature_unlock_popup_announced');
    // 缺 serverId 兜 0，不与其它服混
    assert.equal(featureUnlockOwnerKeyOf({ roleId: 9 }), '0:9');
});

test('图标主色：滤掉透明/近白/近黑/低饱和，取命中最多桶的均值', () => {
    const pixels = new Uint8Array([
        0, 0, 0, 0,            // 透明
        255, 255, 255, 255,    // 近白
        10, 10, 10, 255,       // 近黑
        120, 120, 120, 255,    // 低饱和灰
        80, 140, 30, 255,      // 主体绿（2 像素，同一 8 级桶）
        82, 142, 28, 255,
        70, 60, 200, 255,      // 蓝色（1 像素）
    ]);
    const color = dominantColorOfRgba(pixels);
    assert.deepEqual(color, { r: 81, g: 141, b: 29 });
    // 全是灰/白 ⇒ 回落白色
    assert.deepEqual(dominantColorOfRgba(new Uint8Array([255, 255, 255, 255])), { r: 255, g: 255, b: 255 });
});

test('角色光色登记的是 nav_role 采样结果；未知功能回落纯白', () => {
    assert.deepEqual(FEATURE_UNLOCK_GLOW_COLORS.TabRoleMain, { r: 85, g: 139, b: 28 });
    assert.deepEqual(featureUnlockGlowColorOf(FEATURE_URL.RoleMain), { r: 85, g: 139, b: 28 });
    assert.deepEqual(featureUnlockGlowColorOf('NoSuchFeature'), FEATURE_UNLOCK_DEFAULT_GLOW);
});

test('★飞行：575px/s 匀速直线飞向目标图标（原 230px/s 提速 2.5 倍），终点精确落点、缩放匹配底栏图标、光晕淡出', () => {
    const from = { x: 0, y: 80 };
    const to = { x: 20, y: -560 };
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const seconds = featureUnlockFlightSeconds(from, to);
    assert.equal(FEATURE_UNLOCK_FLIGHT_SPEED, 575, '飞行速度 575px/s（230 × 2.5，2026-12-25 用户口径）');
    assert.ok(Math.abs(seconds - distance / 575) < 1e-9, '时长只由距离决定（距离 ÷ 575）');

    const start = featureUnlockFlightAt(0, from, to);
    assert.equal(start.x, from.x);
    assert.equal(start.y, from.y);
    assert.equal(start.scale, 1);
    assert.equal(start.glowAlpha, 1);

    const end = featureUnlockFlightAt(seconds, from, to);
    assert.ok(Math.abs(end.x - to.x) < 1e-6, '终点 x 精确落在目标图标中心');
    assert.ok(Math.abs(end.y - to.y) < 1e-6, '终点 y 精确落在目标图标中心');
    assert.ok(Math.abs(end.scale - FEATURE_UNLOCK_FLIGHT_END_SCALE) < 1e-9);
    assert.equal(end.glowAlpha, 0);
    // 超时后不越界
    assert.deepEqual(featureUnlockFlightAt(seconds * 3, from, to), end);

    // 半程：正好在线性中点（不做弧线/缓动），已飞距离 = 总距离一半 ⇒ 保持 575px/s 匀速。
    const mid = featureUnlockFlightAt(seconds / 2, from, to);
    assert.ok(Math.abs(mid.x - (from.x + dx / 2)) < 1e-6, '直线飞行，不做上抛弧');
    assert.ok(Math.abs(mid.y - (from.y + dy / 2)) < 1e-6, '直线飞行，不做上抛弧');
    const midDistance = Math.hypot(mid.x - from.x, mid.y - from.y);
    assert.ok(Math.abs(midDistance - distance / 2) < 1e-6, '半程距离恰为一半（匀速）');

    // 终点缩放按底栏图标实宽传入：例如底栏图标 86 / 弹窗图标 156 ⇒ 0.551…
    const custom = featureUnlockFlightAt(seconds, from, to, 86 / 156);
    assert.ok(Math.abs(custom.scale - 86 / 156) < 1e-9);

    // 起终点重合：立即到达，不除零出 NaN
    const zero = featureUnlockFlightSeconds({ x: 1, y: 2 }, { x: 1, y: 2 });
    assert.equal(zero, 0);
    assert.equal(featureUnlockFlightAt(0, { x: 1, y: 2 }, { x: 1, y: 2 }).x, 1);
});

test('★展示门槛：角色系统 5-3 解锁后要等 `6-1`（巡逻宝箱 1001 胜利回主界面）才播展示页', () => {
    assert.equal(FEATURE_UNLOCK_REVEAL_AFTER_STEP.TabRoleMain, '6-1');
    assert.equal(featureUnlockRevealAfterStepOf(FEATURE_URL.RoleMain), '6-1');
    assert.equal(featureUnlockRevealAfterStepOf('TabChallenge'), '', '其它功能没有延迟门槛');
    assert.equal(featureUnlockRevealAfterStepOf(''), '');
    const tabs = readFileSync('assets/script/app/bootstrap/main/MainTabsComposition.ts', 'utf8');
    assert.match(tabs, /if \(this\.isUnlockPopupDeferred\(this\.unlockPopupQueue\[0\]\)\) return;/,
        '展示页排队前先判前置步骤：没打完 1001 回主界面就不弹（留在队列里、页签继续挂锁）');
    assert.match(tabs, /private isUnlockPopupDeferred\(content: FeatureUnlockPopupContent\): boolean \{[\s\S]*?featureUnlockRevealAfterStepOf\(content\.url\)[\s\S]*?!isGuideStepCompletedSync\(guideStepId\)/,
        '延迟门槛读引导存档的 `6-1` 完成态');
    assert.match(tabs, /if \(queued \|\| this\.unlockPopupQueue\.length > 0\) this\.presentNextFeatureUnlockPopup\(\);/,
        '之前被门槛挡下的队列要在每次重算（含 6-1 完成）时再尝试放行');
    const access = readFileSync('assets/script/app/main/MainFeatureAccess.ts', 'utf8');
    assert.match(access, /export function isGuideStepCompletedSync\(stepId: string\): boolean \{/);
    assert.match(access, /return !!key && guideCompletedStepIds\(\)\.has\(key\);/);
});

test('★prefab：整屏 Touch、透明底、普通 Alpha 混合光晕、图标/横幅帧都接上了', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/featureUnlock/FeatureUnlocked.prefab', 'utf8')) as Record<string, any>[];
    const scriptMeta = JSON.parse(readFileSync('assets/script/app/main/FeatureUnlockedPopupPage.ts.meta', 'utf8')) as { uuid: string };
    const bannerMeta = JSON.parse(readFileSync('assets/bundles/main-pages/image/featureUnlock/feat_unlock_banner.png.meta', 'utf8')) as { uuid: string };
    const glowMeta = JSON.parse(readFileSync('assets/bundles/main-pages/image/featureUnlock/feat_unlock_glow.png.meta', 'utf8')) as { uuid: string; subMetas: Record<string, any> };
    const srGlowMeta = JSON.parse(readFileSync('assets/bundles/main-pages/image/showReward/sr_glow.png.meta', 'utf8')) as { uuid: string };
    const iconMeta = JSON.parse(readFileSync('assets/resources/image/main/city/nav_role.png.meta', 'utf8')) as { uuid: string };
    const script = prefab.find(record => typeof record.__type__ === 'string' && record.__type__.length === 23 && record.popupLayer === 0);
    assert.ok(script, '根节点缺 FeatureUnlockedPopupPage 脚本组件');
    assert.equal(script.closeOnBlank, false, '整屏由 Touch 接点击，不走基类空白关闭');
    assert.equal(script.motionEnabled, false, '自定义入场/飞行，不叠基类过渡');
    assert.ok(scriptMeta.uuid.length === 36);
    const button = prefab.find(record => record.__type__ === 'cc.Button');
    assert.ok(button, '缺少整屏 Touch 的 cc.Button');
    assert.equal(button._transition, 0);
    const sprites = prefab.filter(record => record.__type__ === 'cc.Sprite');
    const spriteFrames = sprites.map(item => item._spriteFrame?.__uuid__);
    assert.ok(spriteFrames.includes(`${bannerMeta.uuid}@f9941`), '横幅帧没接上');
    assert.ok(spriteFrames.includes(`${glowMeta.uuid}@f9941`), '底光帧要用通用 icon 底光 feat_unlock_glow（212×212 白底光）');
    assert.ok(!spriteFrames.includes(`${srGlowMeta.uuid}@f9941`), '不再复用奖励弹窗那张模糊的 sr_glow');
    assert.ok(spriteFrames.includes(`${iconMeta.uuid}@f9941`), '图标帧应复用 nav_role');
    assert.equal(glowMeta.subMetas.f9941.userData.rawWidth, 212, '底光素材原生 212×212');
    assert.equal(glowMeta.subMetas.f9941.userData.rawHeight, 212);
    assert.ok(readFileSync('assets/bundles/main-pages/image/featureUnlock/feat_unlock_glow.png').length > 1000);
    for (const record of sprites) {
        assert.equal(record._srcBlendFactor, 2, '普通 Alpha 混合（SRC_ALPHA）');
        assert.equal(record._dstBlendFactor, 4, '普通 Alpha 混合（ONE_MINUS_SRC_ALPHA）');
    }
    assert.ok(readFileSync('assets/bundles/main-pages/image/featureUnlock/feat_unlock_banner.png').length > 1000);
    const glowNode = prefab.find(record => record.__type__ === 'cc.Node' && record._name === 'Glow');
    assert.ok(glowNode, '缺少 Glow 节点');
    const glowTransform = prefab[glowNode._components.map((item: { __id__: number }) => item.__id__).find((id: number) => prefab[id].__type__ === 'cc.UITransform')!];
    assert.equal(glowTransform._contentSize.width, 212, '按素材原生 212 显示，不放大发虚');
    assert.equal(glowTransform._contentSize.height, 212);
});

test('★prefab：全屏黑色遮罩与奖励弹窗 Dim 一致（dot_white 染黑 alpha=150），最底渲染', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/featureUnlock/FeatureUnlocked.prefab', 'utf8')) as Record<string, any>[];
    const dimMeta = JSON.parse(readFileSync('assets/bundles/main-pages/image/card/dot_white.png.meta', 'utf8')) as { uuid: string };
    const root = prefab.find(record => record.__type__ === 'cc.Node' && record._name === 'FeatureUnlocked');
    assert.ok(root, '缺少 FeatureUnlocked 根节点');
    const dimNode = prefab.find(record => record.__type__ === 'cc.Node' && record._name === 'Dim');
    assert.ok(dimNode, '缺少 Dim 遮罩节点');
    const children: number[] = root._children.map((item: { __id__: number }) => item.__id__);
    const dimIndex = children.indexOf(prefab.indexOf(dimNode));
    const touchIndex = children.indexOf(prefab.findIndex(record => record.__type__ === 'cc.Node' && record._name === 'Touch'));
    assert.ok(dimIndex >= 0 && touchIndex >= 0 && dimIndex < touchIndex, 'Dim 要在 Touch/内容之前渲染，盖住主城但在弹窗之下');
    const dimSpriteId = dimNode._components
        .map((item: { __id__: number }) => item.__id__)
        .find((id: number) => prefab[id].__type__ === 'cc.Sprite');
    assert.ok(dimSpriteId !== undefined, 'Dim 缺 cc.Sprite');
    const dimSprite = prefab[dimSpriteId];
    assert.equal(dimSprite._spriteFrame?.__uuid__, `${dimMeta.uuid}@f9941`, 'Dim 复用 dot_white 帧');
    assert.equal(dimSprite._color.r, 0);
    assert.equal(dimSprite._color.g, 0);
    assert.equal(dimSprite._color.b, 0);
    assert.equal(dimSprite._color.a, 150, '与 ShowReward 的 Dim 同透明度');
    assert.equal(dimSprite._srcBlendFactor, 2);
    assert.equal(dimSprite._dstBlendFactor, 4);
    const dimTransform = prefab[dimNode._components.map((item: { __id__: number }) => item.__id__).find((id: number) => prefab[id].__type__ === 'cc.UITransform')!];
    assert.equal(dimTransform._contentSize.width, 720);
    assert.equal(dimTransform._contentSize.height, 1280);
    const dimWidget = prefab[dimNode._components.map((item: { __id__: number }) => item.__id__).find((id: number) => prefab[id].__type__ === 'cc.Widget')!];
    assert.equal(dimWidget._alignFlags, 45, '四边拉伸铺满全屏');
    const script = prefab.find(record => typeof record.__type__ === 'string' && record.__type__.length === 23 && record.popupLayer === 0);
    assert.ok(script && recordExists(prefab, script.dim?.__id__), '脚本 dim 属性要接到 Dim 的 Sprite');
});

test('★顶部艺术字：900+ 宽原图素材已接入，BannerRoot 接上横幅帧且页面脚本含遮罩属性', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/featureUnlock/FeatureUnlocked.prefab', 'utf8')) as Record<string, any>[];
    const banner = prefab.find(record => record.__type__ === 'cc.Node' && record._name === 'BannerRoot');
    assert.ok(banner, '缺少 BannerRoot（顶部艺术字）');
    const bannerSprite = prefab[banner._components.map((item: { __id__: number }) => item.__id__).find((id: number) => prefab[id].__type__ === 'cc.Sprite')!];
    const bannerMeta = JSON.parse(readFileSync('assets/bundles/main-pages/image/featureUnlock/feat_unlock_banner.png.meta', 'utf8')) as { uuid: string; subMetas: Record<string, any> };
    assert.equal(bannerSprite._spriteFrame?.__uuid__, `${bannerMeta.uuid}@f9941`);
    const frameMeta = bannerMeta.subMetas.f9941.userData;
    assert.equal(frameMeta.rawWidth, 980);
    assert.equal(frameMeta.rawHeight, 236);
    assert.ok(prefab[banner._components.map((item: { __id__: number }) => item.__id__).find((id: number) => prefab[id].__type__ === 'cc.Widget')!]._alignFlags === 17, '横幅顶部水平居中');
    const page = readFileSync('assets/script/app/main/FeatureUnlockedPopupPage.ts', 'utf8');
    assert.match(page, /export const FEATURE_UNLOCK_DIM_ALPHA = 150/);
    assert.match(page, /@property\(\{ type: Sprite, tooltip: '[^']*Dim[^']*' \}\)\s*dim: Sprite = null!;/);
    assert.match(page, /this\.dim\.color = this\.dimColor/);
    assert.match(page, /Math\.round\(FEATURE_UNLOCK_DIM_ALPHA \* frame\.glowAlpha\)/);
});

test('★接线：查弹窗、去重已播、飞向底栏图标中心并传实宽，落地后才放行页签', () => {
    const tabs = readFileSync('assets/script/app/bootstrap/main/MainTabsComposition.ts', 'utf8');
    assert.match(tabs, /queryFeatureUnlockPopupsSync\(locksByUrl, this\.announcedFeatureUnlocks\(\)\)/);
    assert.match(tabs, /FeatureUnlockedPopupPage\.open\(\{[\s\S]*?userData: \{ content, targetWorld: target\.targetWorld, targetWidth: target\.targetWidth \}[\s\S]*?onClose/);
    assert.match(tabs, /this\.host\.getGuideTabIconNode\(tab\)/, '终点用目标页签的图标节点（不是页签根节点）');
    assert.doesNotMatch(tabs, /this\.host\.getGuideTabNode\(tab\)/, '别再用页签根节点当飞行终点');
    assert.match(tabs, /const transform = node\.getComponent\(UITransform\);[\s\S]*?const width = transform \? transform\.width \* Math\.abs\(node\.worldScale\.x\) : 0;/);
    assert.match(tabs, /if \(this\.unlockPopupQueue\.some\(item => item\.refId === content\.refId\)\) continue;/);
    assert.match(tabs, /PopupManager\.inst\.openedPopups\.length > 0/, '别和奖励弹窗叠在一起');
    assert.match(tabs, /featureUnlockAnnouncedStorageKey\(ownerKey\)/);
    assert.match(tabs, /featureUnlockOwnerKeyOf\(readTerritorySaveOwner\(\)\)/);
    // 先查询新解锁 → 入队并把目标页签按住（holdFeatureUnlock）→ 再广播锁态
    assert.match(tabs, /const fresh = this\.queryFreshFeatureUnlockPopups\(byKey, urls\);\s*const queued = this\.enqueueFeatureUnlockPopups\(fresh\);\s*this\.tabs\.applyFeatureLocks\(locks\);/,
        '按住目标页签必须先于 applyFeatureLocks，否则底栏提前点亮');
    assert.match(tabs, /if \(tab !== undefined\) this\.host\.holdFeatureUnlock\(tab\);/);
    // 弹窗关闭（图标飞到目标图标那一拍）后 finally 里才松开：底栏变亮 + 锁抖动消失
    assert.match(tabs, /\.finally\(\(\) => \{[\s\S]*?const heldTab = this\.featureTabsByUrl\.get\(content\.url\);\s*if \(heldTab !== undefined\) this\.host\.releaseFeatureUnlock\(heldTab\);/);
    // 页面侧：230px/s 匀速、终点缩放按目标实宽、飞行结束才 close
    const page = readFileSync('assets/script/app/main/FeatureUnlockedPopupPage.ts', 'utf8');
    assert.match(page, /this\.flightSeconds = featureUnlockFlightSeconds\(this\.flightFrom, this\.flightTo\);/);
    assert.match(page, /featureUnlockFlightAt\(this\.flightElapsed, this\.flightFrom, this\.flightTo, this\.flightEndScale\)/);
    assert.match(page, /this\.flightEndScale = this\.resolveFlightEndScale\(data\?\.targetWidth \?\? null\);/);
    assert.match(page, /if \(this\.flightElapsed >= this\.flightSeconds\) \{\s*this\.closing = true;\s*this\.closeByButton\(\);/);
    // 已播记录只在弹窗真的打开后写（开窗失败不能吞掉下次重试）
    assert.doesNotMatch(tabs, /const content = this\.unlockPopupQueue\.shift\(\)!;\s*this\.rememberAnnouncedUnlock\(content\.refId\);/);
    assert.match(tabs, /\.then\(\(popup\) => \{\s*if \(!popup\) \{\s*settle\(\);\s*return;\s*\}\s*\/\/ 真的开出来了才记[\s\S]*?this\.rememberAnnouncedUnlock\(content\.refId\);/);
});

test('★IconRoot 的 Widget 是 ALWAYS 每帧对齐，飞行前必须停用否则图标停在中间缩光淡出', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/main-pages/ui/featureUnlock/FeatureUnlocked.prefab', 'utf8')) as Record<string, any>[];
    const iconRoot = prefab.find(record => record.__type__ === 'cc.Node' && record._name === 'IconRoot');
    assert.ok(iconRoot, '缺少 IconRoot');
    const widgetId = iconRoot._components
        .map((item: { __id__: number }) => item.__id__)
        .find((id: number) => prefab[id].__type__ === 'cc.Widget');
    assert.ok(widgetId !== undefined, 'IconRoot 缺 cc.Widget');
    assert.equal(prefab[widgetId]._alignMode, 1, 'Widget ALWAYS（1）= 每帧对齐，会把 setPosition 掰回垂直居中');
    const page = readFileSync('assets/script/app/main/FeatureUnlockedPopupPage.ts', 'utf8');
    assert.match(page, /import \{[^}]*\bWidget\b[^}]*\} from 'cc';/);
    assert.match(page, /const widget = this\.iconRoot\.getComponent\(Widget\);\s*if \(widget\) widget\.enabled = false;/,
        'onInit 要停用 IconRoot 的 Widget，位置交给脚本的飞行/归位');
});

test('★底栏按住语义：解锁弹窗飞行期间目标页签保持置灰挂锁，落地释放才点亮（锁抖动消失 0.42s ≤ 0.5s）', () => {
    interface IFakeButton {
        tabType: number;
        node: { position: { x: number }; on(): void };
        icon: { isValid: boolean; node: { name: string } };
        enabled: boolean;
        setEnabled(enabled: boolean): void;
    }
    const source = readFileSync('assets/script/app/main/MainTabHost.ts', 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText;
    const moduleExports: Record<string, any> = {};
    runInNewContext(code, { exports: moduleExports, require: (name: string) => {
        if (name === 'cc') return {
            _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
            Component: class { isValid = true; scheduleOnce(): void {} unschedule(): void {} },
            Node: class {}, UITransform: class {}, UIOpacity: class {},
            Button: { EventType: { CLICK: 'click' } }, CCInteger: Number, Vec3: { ZERO: {} },
        };
        if (name.endsWith('/EventMgr')) return { EventMgr: { instance: { emit(): void {}, on(): void {} } } };
        if (name.endsWith('/FW')) return { FW: { showTip(): void {} } };
        if (name.endsWith('/TabButton')) return { TabButton: class {} };
        if (name.endsWith('/MainTabModel')) return {
            MainTab: { Role: 2, Alliance: 5 },
            isMainTabLocked: (tab: number) => tab === 2,
            mainTabFeatureUrl: () => '',
        };
        if (name.endsWith('/MainTabEvents')) return { MainTabEvent: { Select: 'select' } };
        if (name.endsWith('/MainTabItems')) return { mainTabItem: () => ({ name: 'x' }) };
        if (name.endsWith('/MainFeatureKeys')) return { FEATURE_LOCKED_TIP: '通关解锁' };
        return {};
    } });
    const Host = moduleExports.MainTabHost as new () => {
        navBar: { getComponentsInChildren(): IFakeButton[] };
        onLoad(): void;
        renderFeatureLocks(locks: ReadonlyMap<number, { locked: boolean; tip: string }>): void;
        holdFeatureUnlock(tab: number): void;
        releaseFeatureUnlock(tab: number): void;
        getGuideTabIconNode(tab: number): unknown;
        onDestroy(): void;
    };
    const makeButton = (tabType: number, x: number): IFakeButton => ({
        tabType,
        node: { position: { x }, on(): void {} },
        icon: { isValid: true, node: { name: `Icon${tabType}` } },
        enabled: false,
        setEnabled(enabled: boolean): void { this.enabled = enabled; },
    });
    const role = makeButton(2, 0);
    const alliance = makeButton(5, 1);
    const host = new Host();
    host.navBar = { getComponentsInChildren: () => [alliance, role] };
    host.onLoad();
    assert.equal(role.enabled, false, '静态锁着');

    // 解锁弹窗出现：数据已解锁，但先 hold 再灌新锁态 ⇒ 底栏仍置灰挂锁（不提前播锁消失）
    host.holdFeatureUnlock(2);
    host.renderFeatureLocks(new Map([[2, { locked: false, tip: '' }], [5, { locked: false, tip: '' }]]));
    assert.equal(role.enabled, false, '飞行期间按住：不能提前变亮');
    assert.equal(alliance.enabled, true, '其它页签照常更新');

    // 重复 hold（多条弹窗同拍）按计数持有：释放一次仍按住
    host.holdFeatureUnlock(2);
    host.releaseFeatureUnlock(2);
    assert.equal(role.enabled, false, '还有一条待播，继续按住');

    // 最后一条落地释放：启用态翻真（TabButton.setEnabled 此时才触发 lockBreak.play，0.42s 抖动消失）
    host.releaseFeatureUnlock(2);
    assert.equal(role.enabled, true, '落地才变亮');
    assert.equal(host.getGuideTabIconNode(2), role.icon.node, '飞行终点取页签图标节点');
    assert.equal(host.getGuideTabIconNode(5), alliance.icon.node);

    const lockBreak = readFileSync('assets/script/app/common/LockBreak.ts', 'utf8');
    assert.match(lockBreak, /export const LOCK_BREAK_SECONDS = 0\.42;/, '锁抖动消失 0.42s（0.5s 内完成）');
    const tabButton = readFileSync('assets/script/app/common/TabButton.ts', 'utf8');
    assert.match(tabButton, /if \(enabled && lockWasVisible\) this\.lockBreak\.play\(this\.lockIcon\)/);
    host.onDestroy();
});

test('★时序：8-2 对话结束 → 功能解锁弹窗（含图标飞行）→ 新手引导奖励弹窗', () => {
    const tabs = readFileSync('assets/script/app/bootstrap/main/MainTabsComposition.ts', 'utf8');
    const guide = readFileSync('assets/script/app/bootstrap/guide/GuideComposition.ts', 'utf8');
    // 1) 8-2 对话/演出期间压住解锁弹窗，不能提前盖在对话上
    assert.match(guide, /isHoldingFeatureUnlockPopup\(\): boolean/);
    assert.match(tabs, /if \(this\.guide\?\.isHoldingFeatureUnlockPopup\(\)\)/);
    // 2) 8-2 完成时奖励弹窗交给组合层调度，而不是自己立刻 showRewardQueued
    assert.match(guide, /scheduleFinishReward: GuideFinishRewardScheduler \| null = null/);
    assert.match(guide, /if \(this\.scheduleFinishReward\) this\.scheduleFinishReward\(present\);/);
    // 3) 组合层：先刷锁态播解锁弹窗；等它真正关闭（onClose，非 open 的 Promise）再放行奖励
    assert.match(tabs, /scheduleGuideFinishReward\(present: \(\) => void\): void \{[\s\S]*?this\.refreshFeatureLocks\(\)\.then/);
    assert.match(tabs, /afterUnlockPopups\.push\(present\)/);
    assert.match(tabs, /onClose: \(\) => settle\(\)/);
    assert.match(tabs, /private flushAfterUnlockPopups\(\): void/);
    assert.match(tabs, /present => this\.scheduleGuideFinishReward\(present\)/);
    // 4) 奖励弹窗在解锁弹窗关闭后的 finally 链里放行（队列空且不在播）
    assert.match(tabs, /if \(!this\.unlockPopupQueue\.length\) \{\s*this\.flushAfterUnlockPopups\(\);\s*return;\s*\}/);
});
