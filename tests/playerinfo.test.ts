/**
 * 个人信息模块（`assets/script/app/playerinfo/`）的单测。
 *
 * 覆盖四层：
 *
 * | 段 | 内容 | 为什么 |
 * |---|---|---|
 * | A | `PlayerInfoTable.writeFailText` 与区服解析（零 `cc`） | 区分 offline 与 failed；登录会话区服名与回落口径 |
 * | B | 合并版 `PlayerInfo.prefab` 结构对账 | 头像 4×2 网格、音量滑动条、开关、兑换码输入框与页面绑定 |
 * | C | 调用点源码接线 + 反向守卫 | 换头像 / 改名 / 兑换码 / 他人信息均走 `writeFailText` 与 `Button.EventType.CLICK` |
 * | D | 发包壳与旧资源清理守卫 | `PlayerInfoRepository.send` 走公共发包壳；废弃 Setting / ChangeHead 独立资源已清理 |
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
    formatFreeRenameTips,
    formatServerDisplay,
    isHeadUnlocked,
    PLATFORM_HEAD_ID,
    resolveSessionServerName,
    writeFailText,
} from '../assets/script/app/playerinfo/PlayerInfoTable';
import { PLAYER_INFO_TEXTS } from '../assets/script/app/playerinfo/PlayerInfoTexts';
import { assetPath } from './helpers/asset-paths';

const ROOT = 'assets/script/app/playerinfo';
const src = (file: string): string => readFileSync(`${ROOT}/${file}`, 'utf8');

/** 剥掉注释（反向断言前必须做：注释里提到旧写法不算违规）。 */
function stripComments(code: string): string {
    return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

const near = (a: number, b: number, eps = 1e-3): boolean => Math.abs(a - b) <= eps;

// ============================================================
// A. 写请求失败文案 & 区服格式化
// ============================================================

test('★ writeFailText：offline（没连上服务器）不能说成「xx 失败」', () => {
    assert.equal(writeFailText('offline', PLAYER_INFO_TEXTS.changeHeadFailed), PLAYER_INFO_TEXTS.offlineTip);
    assert.equal(writeFailText('failed', PLAYER_INFO_TEXTS.changeHeadFailed), PLAYER_INFO_TEXTS.changeHeadFailed);
    assert.equal(writeFailText('ok', PLAYER_INFO_TEXTS.changeHeadFailed), PLAYER_INFO_TEXTS.changeHeadFailed);
});

test('⚠️ 两条文案必须真的不同 —— 否则「分开」是假的', () => {
    assert.ok(PLAYER_INFO_TEXTS.offlineTip.length > 0, 'offlineTip 不能是空串（Toast.show 会静默丢弃）');
    assert.notEqual(PLAYER_INFO_TEXTS.offlineTip, PLAYER_INFO_TEXTS.changeHeadFailed);
    assert.notEqual(PLAYER_INFO_TEXTS.offlineTip, PLAYER_INFO_TEXTS.renameRequestFailed);
    assert.notEqual(PLAYER_INFO_TEXTS.offlineTip, PLAYER_INFO_TEXTS.redeemFailed);
    assert.notEqual(PLAYER_INFO_TEXTS.offlineTip, PLAYER_INFO_TEXTS.otherLoadFailed);
});

test('writeFailText 透传任意「xx 失败」文案', () => {
    for (const text of [
        PLAYER_INFO_TEXTS.changeHeadFailed,
        PLAYER_INFO_TEXTS.renameRequestFailed,
        PLAYER_INFO_TEXTS.redeemFailed,
        PLAYER_INFO_TEXTS.otherLoadFailed,
    ]) {
        assert.equal(writeFailText('failed', text), text);
    }
});

test('resolveSessionServerName / formatServerDisplay：优先区服名，缺省回落为 N区', () => {
    assert.equal(resolveSessionServerName(JSON.stringify({ serverAddress: { name: ' 双线1区 ' } })), '双线1区');
    assert.equal(resolveSessionServerName('invalid-json'), '');
    assert.equal(resolveSessionServerName(null), '');
    assert.equal(formatServerDisplay('双线1区', 1), '双线1区');
    assert.equal(formatServerDisplay('', 3), '3区');
    assert.equal(formatServerDisplay('', 0), '');
});

// ============================================================
// B. 合并版 PlayerInfo.prefab 静态结构对账
// ============================================================

test('⚠️ 空值与平台头像边界：空串/null 不能被当成平台头像解锁', () => {
    assert.equal(isHeadUnlocked(PLATFORM_HEAD_ID, new Set()), true);
    assert.equal(isHeadUnlocked('', new Set()), false);
    assert.equal(isHeadUnlocked('  ', new Set()), false);
    assert.equal(isHeadUnlocked(null, new Set()), false);
    assert.equal(isHeadUnlocked(undefined, new Set()), false);
    assert.equal(isHeadUnlocked(1001, new Set([1001])), true);
    assert.equal(isHeadUnlocked(1001, [1001]), true);
    assert.equal(isHeadUnlocked(1001, []), false);
});

test('formatFreeRenameTips 前缀取自单一文案常量，非法计数回落 0', () => {
    assert.equal(formatFreeRenameTips(3), `${PLAYER_INFO_TEXTS.renameFreeTipsPrefix}3`);
    assert.equal(formatFreeRenameTips(-1), `${PLAYER_INFO_TEXTS.renameFreeTipsPrefix}0`);
    assert.equal(formatFreeRenameTips(Number.NaN), `${PLAYER_INFO_TEXTS.renameFreeTipsPrefix}0`);
});

const PREFAB = JSON.parse(readFileSync(assetPath('ui/PlayerInfo/PlayerInfo.prefab'), 'utf8')) as any[];

test('★ 合并版 PlayerInfo.prefab 的 8 个头像槽位按 4 列 × 2 行排布（步进 124 / 120）', () => {
    const slots = PREFAB.filter((o) => o && o.__type__ === 'cc.Node' && /^Slot\d+$/.test(o._name ?? ''));
    assert.equal(slots.length, 8, 'prefab 里的头像槽位数应为 8');

    for (let i = 0; i < 8; i += 1) {
        const node = slots.find((o) => o._name === `Slot${i + 1}`);
        assert.ok(node, `prefab 里缺 Slot${i + 1}`);
        const expectedX = 54 + (i % 4) * 124;
        const expectedY = -54 - Math.floor(i / 4) * 120;
        assert.ok(near(node._lpos.x, expectedX), `Slot${i + 1}.x 应 ${expectedX}，实际 ${node._lpos.x}`);
        assert.ok(near(node._lpos.y, expectedY), `Slot${i + 1}.y 应 ${expectedY}，实际 ${node._lpos.y}`);
    }
});

test('★ 合并版 PlayerInfo.prefab 包含内联改名、头像网格、音乐/音效滑动条与开关、兑换码与切换角色节点', () => {
    const nodeNames = new Set(
        PREFAB.filter((o) => o && o.__type__ === 'cc.Node').map((o) => o._name as string),
    );
    for (const required of [
        'PlayerCard',
        'NameInputBox',
        'NameEditBox',
        'RenameFreeBtn',
        'RenamePaidBtn',
        'RenameTipsLabel',
        'AvatarSection',
        'HeadList',
        'SettingSection',
        'MusicSlider',
        'MusicSwitch',
        'SoundSlider',
        'SoundSwitch',
        'RedeemSection',
        'RedeemEditBox',
        'RedeemBtn',
        'LogoutBtn',
    ]) {
        assert.ok(nodeNames.has(required), `PlayerInfo.prefab 缺少必要节点 ${required}`);
    }
    assert.ok(!nodeNames.has('RenameBtn'), '头像上旧的弹出改名按钮 RenameBtn 应已移除');
});

test('★ PlayerInfo.prefab 全部 EditBox 的文本与占位标签锚点均为 (0,1) 且对齐左上角（防运行时漂出输入框）', () => {
    const editBoxes = PREFAB.filter((o) => o && o.__type__ === 'cc.EditBox');
    assert.equal(editBoxes.length, 2, 'PlayerInfo.prefab 应包含 NameEditBox 与 RedeemEditBox 两个输入框');

    for (const eb of editBoxes) {
        const ebNode = PREFAB[eb.node.__id__];
        const ebUi = ebNode._components.map((c: { __id__: number }) => PREFAB[c.__id__]).find((c: any) => c.__type__ === 'cc.UITransform');
        const expectedX = -ebUi._contentSize.width * ebUi._anchorPoint.x;
        const expectedY = ebUi._contentSize.height * (1 - ebUi._anchorPoint.y);

        for (const field of ['_textLabel', '_placeholderLabel'] as const) {
            const lblNode = PREFAB[PREFAB[eb[field].__id__].node.__id__];
            const lblUi = lblNode._components.map((c: { __id__: number }) => PREFAB[c.__id__]).find((c: any) => c.__type__ === 'cc.UITransform');
            assert.equal(lblUi._anchorPoint.x, 0, `${ebNode._name}.${field} anchorX 必须为 0`);
            assert.equal(lblUi._anchorPoint.y, 1, `${ebNode._name}.${field} anchorY 必须为 1`);
            assert.ok(near(lblNode._lpos.x, expectedX), `${ebNode._name}.${field}.x 应为 ${expectedX}，实际 ${lblNode._lpos.x}`);
            assert.ok(near(lblNode._lpos.y, expectedY), `${ebNode._name}.${field}.y 应为 ${expectedY}，实际 ${lblNode._lpos.y}`);
        }
    }
});

// ============================================================
// C. 调用点接线（反向守卫）
// ============================================================

test('★ 四个失败提示都经 writeFailText（offline 与 failed 分开）', () => {
    const EXPECT: Array<[string, RegExp, string]> = [
        ['PlayerInfoPage.ts', /Toast\.show\(writeFailText\(result, PLAYER_INFO_TEXTS\.changeHeadFailed\)\)/, '换头像'],
        ['PlayerInfoRenameSection.ts', /Toast\.show\(writeFailText\(result, PLAYER_INFO_TEXTS\.renameRequestFailed\)\)/, '改名'],
        ['PlayerInfoRedeemSection.ts', /Toast\.show\(writeFailText\(result, PLAYER_INFO_TEXTS\.redeemFailed\)\)/, '兑换码'],
        ['PlayerInfoOtherPage.ts', /Toast\.show\(writeFailText\(other\.status, PLAYER_INFO_TEXTS\.otherLoadFailed\)\)/, '他人信息'],
    ];
    const miss: string[] = [];
    for (const [file, re, label] of EXPECT) {
        if (!re.test(stripComments(src(file)))) miss.push(`${label}（${file}）`);
    }
    assert.deepEqual(miss, [], `这些调用点还没走 writeFailText：${miss.join('、')}`);
});

test('⚠️ 反向：个人信息页直呼 this.xxx.on(CLICK, this.handler, this)，不引 bindButton / TOUCH_END 兜底', () => {
    const PAGES = ['PlayerInfoOtherPage.ts', 'PlayerInfoPage.ts'];
    const misses: string[] = [];
    for (const file of PAGES) {
        const body = stripComments(src(file));
        if (!/this\.\w+\.on\(Button\.EventType\.CLICK, this\.\w+, this\);/.test(body)) {
            misses.push(`${file} 未直呼绑定 CLICK`);
        }
        if (/bindButton|ClickBinding|bindButtonCompat|TOUCH_END/.test(body)) {
            misses.push(`${file} 仍有 bindButton / 兼容分流残留`);
        }
    }
    assert.deepEqual(misses, [], misses.join('；'));
});

test('⚠️ 反向：playerinfo 生产脚本不引用已删除的注释编号（文件头 / 注释）', () => {
    const bad: string[] = [];
    for (const file of readdirSync(ROOT).filter((name) => name.endsWith('.ts'))) {
        const code = src(file);
        if (/文件头/.test(code)) bad.push(file);
    }
    assert.deepEqual(bad, [], `tooltip 仍引用已删除的章节注释：${bad.join('、')}`);
});

test('⚠️ 反向：不许再出现裸的失败文案（绕过 writeFailText）', () => {
    const BARE = ['changeHeadFailed', 'renameRequestFailed', 'redeemFailed', 'otherLoadFailed'];
    const ALLOWED: Record<string, Record<string, number>> = {
        'PlayerInfoOtherPage.ts': { otherLoadFailed: 1 },
    };

    const bad: string[] = [];
    for (const file of ['PlayerInfoPage.ts', 'PlayerInfoOtherPage.ts', 'PlayerInfoRenameSection.ts', 'PlayerInfoRedeemSection.ts']) {
        const code = stripComments(src(file));
        for (const key of BARE) {
            const count = code.match(new RegExp(`Toast\\.show\\(PLAYER_INFO_TEXTS\\.${key}\\)`, 'g'))?.length ?? 0;
            const allowed = ALLOWED[file]?.[key] ?? 0;
            if (count > allowed) bad.push(`${file} → PLAYER_INFO_TEXTS.${key}（裸用 ${count} 处，只允许 ${allowed} 处）`);
        }
    }
    assert.deepEqual(bad, [], `这些地方又退回裸文案了：${bad.join('、')}`);
});

// ============================================================
// D. 发包壳与旧资源清理守卫
// ============================================================

test('⚠️ 反向：`send()` 必须走公共发包壳（offline 由壳统一早退，别并进 failed）', () => {
    const code = stripComments(readFileSync('assets/script/app/playerinfo/PlayerInfoRepository.ts', 'utf8'));
    assert.match(code, /GameNet\.sendRequest\(make/, '`PlayerInfoRepository.send` 没走公共发包壳');
    assert.match(code, /tag: 'PlayerInfo'/, '必须带 PlayerInfo tag');
});

test('⚠️ 反向：他人信息按十进制字符串传 roleId，请求挂 caller，关闭时 removeCaller', () => {
    const repo = stripComments(src('PlayerInfoRepository.ts'));
    assert.match(repo, /toIdString\(roleId\)/, 'loadOther 未用 toIdString 保留 uint64 精度');
    assert.doesNotMatch(repo, /roleId:\s*toCount\(roleId\)/, 'loadOther 不能把 roleId 转成 number');

    const other = stripComments(src('PlayerInfoOtherPage.ts'));
    assert.match(other, /loadOther\(this\.roleId,\s*this\.serverId,\s*this\)/, 'loadOther 未挂 caller');
    assert.match(other, /friendRepo\.remove\(\[this\.roleId\],\s*this\)/, '删好友未挂 caller');
    assert.match(other, /friendRepo\.apply\(this\.roleId,\s*this\)/, '加好友未挂 caller');
    assert.match(other, /friendRepo\.blackRemove\(this\.roleId,\s*this\)/, '解除拉黑未挂 caller');
    assert.match(other, /friendRepo\.black\(this\.roleId,\s*this\)/, '拉黑未挂 caller');
    assert.match(other, /GameNet\.instance\.removeCaller\(this\)/, '关闭弹窗未取消请求');
    assert.doesNotMatch(other, /const id = String\(other\.snapshot\.img\)/, '平台头像 img=0 不应进入 loadHeadFrame');
});

test('已合并淘汰的独立 Setting / ChangeHead / Rename 预制体、脚本与旧图均已清理', () => {
    const removed = [
        'assets/bundles/main-pages/ui/PlayerInfo/Setting.prefab',
        'assets/bundles/main-pages/ui/PlayerInfo/ChangeHead.prefab',
        'assets/bundles/main-pages/ui/PlayerInfo/ChangeHeadItem.prefab',
        'assets/bundles/main-pages/ui/PlayerInfo/Rename.prefab',
        'assets/script/app/playerinfo/SettingPage.ts',
        'assets/script/app/playerinfo/ChangeHeadPage.ts',
        'assets/script/app/playerinfo/RenamePage.ts',
        'assets/script/app/playerinfo/PlayerInfoArt.ts',
        'assets/resources/image/setting',
        'assets/bundles/main-pages/image/playerinfo/pi_9g_content.png',
        'assets/bundles/main-pages/image/playerinfo/pi_9g_input.png',
        'assets/bundles/main-pages/image/playerinfo/pi_btn_edit.png',
        'assets/bundles/main-pages/image/playerinfo/pi_input_bg.png',
        'assets/bundles/main-pages/image/playerinfo/pi_name_bg.png',
        'assets/bundles/main-pages/image/playerinfo/pi_progress_bg.png',
        'assets/bundles/main-pages/image/playerinfo/pi_progress_fg.png',
    ];
    const leftovers = removed.filter((p) => existsSync(p));
    assert.deepEqual(leftovers, [], `以下废弃资源未清理：${leftovers.join('、')}`);
});
