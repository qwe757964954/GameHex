import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const ROOT = process.cwd();

function loadGMCommandTable() {
    const exports: Record<string, any> = {};
    runInNewContext(ts.transpileModule(readFileSync(join(ROOT, 'assets/script/app/gm/GMCommandTable.ts'), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, {
        exports,
        console,
        require: () => ({}),
    });
    return exports;
}

const SLICED_BORDERS: Readonly<Record<string, readonly [number, number, number, number]>> = {
    'assets/resources/image/gm/gm_entry_bg.png.meta': [20, 20, 20, 20],
    'assets/bundles/main-pages/image/gm/gm_panel_visor_badge.png.meta': [20, 20, 16, 16],
    'assets/bundles/main-pages/image/gm/gm_input_lcd_bg.png.meta': [22, 22, 22, 22],
    'assets/bundles/main-pages/image/gm/gm_btn_exec_green.png.meta': [22, 22, 22, 26],
    'assets/bundles/main-pages/image/gm/gm_tab_track_bg.png.meta': [28, 28, 20, 20],
    'assets/bundles/main-pages/image/gm/gm_tab_active.png.meta': [20, 20, 16, 16],
    'assets/bundles/main-pages/image/gm/gm_tab_normal.png.meta': [20, 20, 16, 16],
    'assets/bundles/main-pages/image/gm/gm_quickid_tray_bg.png.meta': [22, 22, 22, 22],
    'assets/bundles/main-pages/image/gm/gm_row_card_bg.png.meta': [20, 20, 20, 20],
    'assets/bundles/main-pages/image/gm/gm_btn_fill_ivory.png.meta': [18, 18, 16, 20],
    'assets/bundles/main-pages/image/gm/gm_btn_run_green.png.meta': [18, 18, 16, 20],
    'assets/bundles/main-pages/image/gm/gm_btn_history_bg.png.meta': [20, 20, 16, 16],
};

test('GM 指令表默认首屏 6 条与效果图一致，分类筛选、快捷ID与历史记录语义正确', () => {
    const mod = loadGMCommandTable();
    const { GMCommandTable, GMCategory, GM_QUICK_IDS, filterGMCommands, applyGMQuickId } = mod;

    GMCommandTable.init();
    const all = GMCommandTable.getCommandList();
    assert.deepEqual(
        Array.from(all.slice(0, 6), (item: { gm: string; desc: string }) => [item.desc, item.gm]),
        [
            ['加对局金币', 'addBattleGold 100000'],
            ['指定翻格卡', 'addBattleCard 68001 1'],
            ['获得英雄展示', 'heroObtain'],
            ['发道具资源', 'addItem 10001 1'],
            ['发宝石', 'addGem 1000000 1 1'],
            ['加钻石', 'addDiamond 100000'],
        ],
    );
    assert.equal(GMCommandTable.lastInput, 'addBattleGold 100000');

    assert.equal(GM_QUICK_IDS.length, 6);
    assert.deepEqual(
        Array.from(GM_QUICK_IDS, (q: { id: number; label: string }) => q.label),
        ['3经验', '6钻石', '7银币', '8洗炼石', '9体力', '10充值币'],
    );

    assert.equal(filterGMCommands(all, GMCategory.Common).length, all.length);
    assert.ok(filterGMCommands(all, GMCategory.Resource).some((i: { gm: string }) => i.gm.startsWith('addDiamond')));
    assert.ok(filterGMCommands(all, GMCategory.Battle).some((i: { gm: string }) => i.gm.startsWith('addBattleGold')));
    assert.ok(filterGMCommands(all, GMCategory.Item).some((i: { gm: string }) => i.gm.startsWith('addItem')));
    assert.ok(filterGMCommands(all, GMCategory.Hero).some((i: { gm: string }) => i.gm === 'heroObtain'));

    assert.equal(applyGMQuickId('addBattleGold 100000', 6), 'addItem 6 10000');
    assert.equal(applyGMQuickId('addItem 10001 50', 7), 'addItem 7 50');
    assert.equal(applyGMQuickId('consume 10001 2', 9), 'consume 9 2');

    GMCommandTable.recordHistory('addBattleGold 100000');
    GMCommandTable.recordHistory('heroObtain');
    GMCommandTable.recordHistory('addBattleGold 100000');
    const history = GMCommandTable.getHistory();
    assert.deepEqual(Array.from(history, (h: { gm: string }) => h.gm), ['addBattleGold 100000', 'heroObtain']);
});

test('GM 九宫格切图 meta 均配置正确 border、trimType=none 且 packable=false', () => {
    for (const [relPath, expected] of Object.entries(SLICED_BORDERS)) {
        const meta = JSON.parse(readFileSync(join(ROOT, relPath), 'utf8')) as {
            subMetas?: { f9941?: { userData?: Record<string, unknown> } };
        };
        const ud = meta.subMetas?.f9941?.userData;
        assert.ok(ud, `${relPath} 缺少 spriteFrame subMeta`);
        assert.equal(ud!.trimType, 'none', `${relPath} 必须 trimType=none`);
        assert.equal(ud!.packable, false, `${relPath} 九宫格底图必须 packable=false`);
        assert.deepEqual(
            [ud!.borderLeft, ud!.borderRight, ud!.borderTop, ud!.borderBottom],
            expected,
            `${relPath} 九宫格边距不符合规范`,
        );
    }
});

test('GMPanel.prefab 关键节点、尺寸、按钮与脚本绑定完整', () => {
    const objs = JSON.parse(readFileSync(join(ROOT, 'assets/bundles/main-pages/ui/gm/GMPanel.prefab'), 'utf8')) as Array<Record<string, any>>;
    const byName = new Map<string, Record<string, any>>();
    for (const o of objs) {
        if (o?.__type__ === 'cc.Node' && typeof o._name === 'string') {
            byName.set(o._name, o);
        }
    }
    const compOf = (node: Record<string, any>, type: string) => {
        for (const ref of node._components ?? []) {
            const c = objs[ref.__id__];
            if (c?.__type__ === type) return c;
        }
        return null;
    };

    const panel = byName.get('Panel');
    assert.ok(panel, '缺少 Panel 节点');
    assert.deepEqual(compOf(panel!, 'cc.UITransform')?._contentSize, { __type__: 'cc.Size', width: 604, height: 964 });

    for (const name of [
        'TitleBg', 'TitleLab', 'ConnLed', 'ConnLabel', 'BtnClose',
        'Input', 'PromptLabel', 'CmdEdit', 'BtnExecute',
        'TabTrack', 'TabCommon', 'TabResource', 'TabBattle', 'TabItem', 'TabHero',
        'QuickIdTray', 'QuickId0', 'QuickId1', 'QuickId2', 'QuickId3', 'QuickId4', 'QuickId5',
        'ListView', 'Row', 'IconBg', 'BtnFill', 'BtnRun', 'StatusLabel', 'BtnHistory',
    ]) {
        const node = byName.get(name);
        assert.ok(node, `GMPanel.prefab 缺少节点 ${name}`);
        assert.equal(node!._layer, 33554432, `${name} 必须是 UI_2D layer`);
    }

    for (const btnName of [
        'BtnClose', 'BtnExecute', 'BtnHistory', 'BtnFill', 'BtnRun',
        'TabCommon', 'TabResource', 'TabBattle', 'TabItem', 'TabHero',
        'QuickId0', 'QuickId1', 'QuickId2', 'QuickId3', 'QuickId4', 'QuickId5',
    ]) {
        const btn = compOf(byName.get(btnName)!, 'cc.Button');
        assert.ok(btn, `${btnName} 必须挂载 cc.Button`);
    }
});

test('Root.scene 的 Canvas/GMButton 符合掌机胶囊入口规范', () => {
    const objs = JSON.parse(readFileSync(join(ROOT, 'assets/Root.scene'), 'utf8')) as Array<Record<string, any>>;
    const gmBtn = objs.find((o) => o?.__type__ === 'cc.Node' && o._name === 'GMButton');
    assert.ok(gmBtn, 'Root.scene 缺少 GMButton');
    const tf = gmBtn!._components.map((r: { __id__: number }) => objs[r.__id__]).find((c: Record<string, any>) => c.__type__ === 'cc.UITransform');
    assert.deepEqual(tf?._contentSize, { __type__: 'cc.Size', width: 148, height: 64 });
    const childNames = (gmBtn!._children ?? []).map((r: { __id__: number }) => objs[r.__id__]?._name);
    assert.deepEqual(childNames, ['Led', 'Wrench', 'GMLabel']);
});
