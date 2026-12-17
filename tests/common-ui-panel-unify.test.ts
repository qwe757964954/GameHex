/**
 * 公共 UI 面板底板、三色圆角按钮、返回按钮与关闭按钮收敛守卫。
 *
 * 防止已合并至 `assets/resources/image/common/ui/` 的重复切图与大尺寸九宫底板回流，
 * 并锁定所有引用极简九宫母图的预制体 Sprite 均配置 `SLICED(1) + CUSTOM(0) + _isTrimmedMode=false`。
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { atlasReport, isPackablePng } from '../tools/verify/auto_atlas_capacity.mjs';

const COMMON_ATLAS = 'assets/resources/image/common/auto-atlas.pac.meta';

const DELETED_DUPLICATES = [
    'assets/resources/image/login/login_panel.png',
    'assets/resources/image/common/ui/panel/common_tips_bg.png',
    'assets/resources/image/militia/attr-panel.png',
    'assets/resources/image/territory/panel/monsterbox/bg.png',
    'assets/bundles/main-pages/image/hang/hj_ui_panel.png',
    'assets/resources/image/territory/panel/playerlevel/bg.png',
    'assets/resources/image/main/panel/levelinfo/bg_levelinfo.png',
    'assets/bundles/main-pages/image/equipdecompose/bg.png',
    'assets/bundles/main-pages/image/carddetail/skill/jntc_bg.png',
    'assets/bundles/main-pages/image/card_board/bz_bg_01.png',
    'assets/bundles/main-pages/image/card_lineup/yx_bg_02.png',
    'assets/resources/image/chapter-select/btn_back.png',
    'assets/bundles/bigmap/image/design/btn_fanhui_02.png',
    'assets/bundles/main-pages/image/league/btn_FanHui.png',
    'assets/resources/image/maintask/mt_btn_close.png',
    'assets/resources/image/militia/attr-close.png',
    'assets/bundles/main-pages/image/hang/hj_ui_close.png',
    'assets/bundles/main-pages/image/role_forge/rl_forge_btn_main.png',
    'assets/bundles/main-pages/image/tower/btn_01.png',
    'assets/bundles/main-pages/image/adventure/stamina-claim.png',
    'assets/bundles/main-pages/image/hang/hj_ui_btn_orange.png',
    'assets/bundles/battle/image/settlement/btn_01.png',
    'assets/bundles/main-pages/image/hang/hj_ui_btn_green.png',
    'assets/bundles/battle/image/settlement/btn_02.png',
    'assets/resources/image/territory/panel/playerlevel/btn_secondary.png',
    'assets/bundles/main-pages/image/role_forge/rl_forge_btn_sub.png',
] as const;

const SLICED_MASTERS: ReadonlyArray<{ rel: string; maxW: number; maxH: number }> = [
    { rel: 'assets/resources/image/common/ui/panel/bg.png', maxW: 128, maxH: 140 },
    { rel: 'assets/resources/image/common/ui/panel/frame_tan.png', maxW: 64, maxH: 64 },
    { rel: 'assets/resources/image/common/ui/panel/panel_dark_body.png', maxW: 32, maxH: 128 },
    { rel: 'assets/resources/image/common/ui/button/btn_primary_yellow.png', maxW: 100, maxH: 100 },
    { rel: 'assets/resources/image/common/ui/button/btn_secondary_green.png', maxW: 100, maxH: 100 },
    { rel: 'assets/resources/image/common/ui/button/btn_cancel_blue.png', maxW: 100, maxH: 100 },
    { rel: 'assets/bundles/main-pages/image/card_board/ba_dik_01.png', maxW: 64, maxH: 100 },
    { rel: 'assets/bundles/bigmap/image/concept/popup/panel_bg.png', maxW: 72, maxH: 72 },
    { rel: 'assets/bundles/main-pages/image/role_forge/rl_forge_panel.png', maxW: 32, maxH: 48 },
];

const SIMPLE_MASTERS = [
    'assets/resources/image/common/ui/button/btn_back.png',
    'assets/resources/image/common/ui/button/cu_btn_fan_hui.png',
    'assets/resources/image/common/ui/close/btn_close_red.png',
] as const;

function walkPrefabs(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === 'units' || entry.name === 'skel') continue;
            walkPrefabs(full, out);
        } else if (entry.name.endsWith('.prefab') || entry.name.endsWith('.scene')) {
            out.push(full);
        }
    }
    return out;
}

test('已收敛的 26 份重复面板/按钮/返回/关闭切图已删除且不回流', () => {
    for (const rel of DELETED_DUPLICATES) {
        assert.equal(existsSync(rel), false, `重复资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `残留 meta 应一并删除：${rel}.meta`);
    }
});

test('极简九宫母图与公共返回/关闭钮均落盘、配置有效边框并开启 packable', () => {
    for (const { rel, maxW, maxH } of SLICED_MASTERS) {
        assert.equal(existsSync(rel), true, `缺母图：${rel}`);
        assert.equal(isPackablePng(rel), true, `${rel} 应开启 packable 参与合批`);
        const meta = JSON.parse(readFileSync(`${rel}.meta`, 'utf8'));
        const sf = meta.subMetas.f9941.userData;
        assert.ok(sf.width <= maxW && sf.height <= maxH,
            `${rel} 应保持极简九宫（≤${maxW}×${maxH}），实际 ${sf.width}×${sf.height}`);
        assert.ok(sf.borderTop > 0 && sf.borderBottom > 0 && sf.borderLeft > 0 && sf.borderRight > 0,
            `${rel} 必须配置完整九宫四边 border`);
    }
    for (const rel of SIMPLE_MASTERS) {
        assert.equal(existsSync(rel), true, `缺公共件：${rel}`);
        assert.equal(isPackablePng(rel), true, `${rel} 应开启 packable`);
    }
});

test('image/common 自动图集 2048² 单页装得下全部公共 UI（零跨页拆分）', () => {
    const report = atlasReport(COMMON_ATLAS);
    assert.equal(report.maxWidth, 2048);
    assert.equal(report.maxHeight, 2048);
    assert.equal(report.oversizedSingle, false, report.reasons.join('；'));
    assert.equal(report.ok, true, report.reasons.join('；'));
});

test('全仓预制体引用极简九宫母图时，均强制 SLICED(1) + CUSTOM(0) + _isTrimmedMode=false', () => {
    const slicedUuids = new Map<string, string>();
    for (const { rel } of SLICED_MASTERS) {
        const meta = JSON.parse(readFileSync(`${rel}.meta`, 'utf8'));
        slicedUuids.set(meta.uuid, rel);
    }

    const bad: string[] = [];
    for (const pf of walkPrefabs('assets')) {
        const arr = JSON.parse(readFileSync(pf, 'utf8')) as Array<Record<string, any>>;
        for (const obj of arr) {
            if (obj?.__type__ !== 'cc.Sprite') continue;
            const uuid = String(obj._spriteFrame?.__uuid__ ?? '').split('@')[0];
            if (!slicedUuids.has(uuid)) continue;
            if (obj._type !== 1 || obj._sizeMode !== 0 || obj._isTrimmedMode !== false) {
                const nid = obj.node?.__id__;
                const nname = nid !== undefined ? arr[nid]?._name : '?';
                bad.push(`${pf}::${nname} (type=${obj._type}, sizeMode=${obj._sizeMode}, trim=${obj._isTrimmedMode})`);
            }
        }
    }
    assert.deepEqual(bad, [], `以下九宫母图引用未按 SLICED+CUSTOM+trim=false 配置：\n${bad.join('\n')}`);
});
