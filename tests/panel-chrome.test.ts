/**
 * 校验公共标题栏的组件和引用，以及常用弹窗自身的关闭按钮配置。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const PREFAB_DIR = path.join(ROOT, 'assets/resources/ui/common');
const HEADER_PREFAB = path.join(PREFAB_DIR, 'PanelHeader.prefab');
const HEADER_SCRIPT = path.join(ROOT, 'assets/script/app/common/PanelHeader.ts');
const TITLE_META = path.join(ROOT, 'assets/resources/image/common/ui/panel/title.png.meta');
const CLOSE_META = path.join(ROOT, 'assets/resources/image/common/ui/close/btn_close_red.png.meta');

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Cocos 的 uuid → 23 位压缩 cid。 */
function compressUuid(uuid: string): string {
    const s = String(uuid).replace(/-/g, '');
    assert.equal(s.length, 32, `不是合法 uuid: ${uuid}`);
    let out = s.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const a = parseInt(s[i], 16);
        const b = parseInt(s[i + 1], 16);
        const c = parseInt(s[i + 2], 16);
        out += B64[(a << 2) | (b >> 2)] + B64[((b & 3) << 4) | c];
    }
    return out;
}

interface IObj {
    __type__?: string;
    _name?: string;
    _children?: { __id__: number }[];
    _components?: { __id__: number }[];
    _layer?: number;
    _prefab?: { __id__: number };
    asset?: { __id__: number } | null;
    fileId?: string;
    _spriteFrame?: { __uuid__?: string };
    _transition?: number;
    _target?: unknown;
    [k: string]: unknown;
}

const HEADER_OBJS = JSON.parse(readFileSync(HEADER_PREFAB, 'utf8')) as IObj[];
const HEADER_CID = compressUuid(JSON.parse(readFileSync(`${HEADER_SCRIPT}.meta`, 'utf8')).uuid as string);
const TITLE_UUID = JSON.parse(readFileSync(TITLE_META, 'utf8')).uuid as string;
const CLOSE_UUID = JSON.parse(readFileSync(CLOSE_META, 'utf8')).uuid as string;

const nodeIdx = (objs: IObj[], name: string): number => {
    const i = objs.findIndex((o) => o.__type__ === 'cc.Node' && o._name === name);
    assert.ok(i >= 0, `找不到节点 ${name}`);
    return i;
};
const compsOf = (objs: IObj[], i: number): IObj[] => (objs[i]._components ?? []).map((c) => objs[c.__id__]);

test('PanelHeader 根节点挂着 PanelHeader 脚本，木牌与标题引用正确', () => {
    const root = nodeIdx(HEADER_OBJS, 'PanelHeader');
    const script = compsOf(HEADER_OBJS, root).find((c) => c.__type__ === HEADER_CID) as Record<string, { __id__: number }>;
    assert.ok(script, `根节点没有 ${HEADER_CID}（脚本改动后要同步刷新 prefab）`);

    const refType = (prop: string): string => {
        const ref = script[prop];
        assert.ok(ref && typeof ref.__id__ === 'number', `${prop} 没有绑定`);
        return HEADER_OBJS[ref.__id__].__type__ as string;
    };
    assert.equal(refType('titlePlate'), 'cc.Sprite', 'titlePlate 必须指向 Sprite，不能指 Node');
    assert.equal(refType('titleLabel'), 'cc.Label');

    const plate = compsOf(HEADER_OBJS, nodeIdx(HEADER_OBJS, 'TitlePlate')).find((c) => c.__type__ === 'cc.Sprite');
    assert.ok(plate, 'TitlePlate 上没有 Sprite');
    assert.equal(plate!._spriteFrame?.__uuid__, `${TITLE_UUID}@f9941`, '标题木牌必须用 common/ui/panel/title');
});

test('公共弹窗的关闭节点直接引用关闭图，并保留各自的按钮过渡', () => {
    const dialogs = [
        { prefab: 'CommonDialog.prefab', node: 'CloseBtn', transition: 3 },
        { prefab: 'CommonTips.prefab', node: 'btn_close', transition: 0 },
    ];
    for (const { prefab, node, transition } of dialogs) {
        const objs = JSON.parse(readFileSync(path.join(PREFAB_DIR, prefab), 'utf8')) as IObj[];
        const comps = compsOf(objs, nodeIdx(objs, node));
        const sprite = comps.find((c) => c.__type__ === 'cc.Sprite');
        const button = comps.find((c) => c.__type__ === 'cc.Button');
        const label = `${prefab} 的 ${node}`;
        assert.ok(sprite, `${label} 缺少 Sprite`);
        assert.ok(button, `${label} 缺少 Button`);
        assert.equal(sprite._spriteFrame?.__uuid__, `${CLOSE_UUID}@f9941`, `${label} 必须使用 btn_close_red`);
        assert.equal(button._transition, transition, `${label} 的 Button 过渡配置有误`);
        assert.equal(button._target, null, `${label} 的 Button.target 必须留空`);
    }
});

test('PanelHeader 的 fileId 全 22 位且唯一', () => {
    const ids = HEADER_OBJS
        .filter((o) => o.__type__ === 'cc.PrefabInfo' || o.__type__ === 'cc.CompPrefabInfo')
        .map((o) => o.fileId as string);
    assert.ok(ids.length > 0, '没扫到 fileId');
    for (const id of ids) assert.equal(id.length, 22, `fileId 长度不对: ${id}`);
    assert.equal(new Set(ids).size, ids.length, 'fileId 有重复');
});

test('PanelHeader 节点 layer = UI_2D，且 PrefabInfo.asset 指向本 prefab', () => {
    for (const [i, o] of HEADER_OBJS.entries()) {
        if (o.__type__ !== 'cc.Node') continue;
        assert.equal(o._layer, 33554432, `${o._name} 的 layer 不是 UI_2D（整棵子树不渲染）`);
        assert.ok(
            compsOf(HEADER_OBJS, i).some((c) => c.__type__ === 'cc.UITransform'),
            `${o._name} 缺 cc.UITransform`,
        );
        const info = HEADER_OBJS[o._prefab?.__id__ as number];
        assert.ok(info, `${o._name} 没有 PrefabInfo`);
        assert.deepEqual(info.asset, { __id__: 0 }, `${o._name} 的 PrefabInfo.asset 不是 {__id__:0}`);
    }
});

const MIGRATED = [
    { page: 'MailPage', prefab: 'assets/bundles/main-pages/ui/Mail/Mail.prefab', script: 'assets/script/app/mail/MailPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'FriendPage', prefab: 'assets/bundles/main-pages/ui/Friend/Friend.prefab', script: 'assets/script/app/friend/FriendPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'MailDetailPage', prefab: 'assets/bundles/main-pages/ui/Mail/MailDetail.prefab', script: 'assets/script/app/mail/MailDetailPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'ChestDetailPanel', prefab: 'assets/resources/ui/main/ChestDetailPanel.prefab', script: 'assets/script/app/main/ChestDetailPanel.ts', titleNode: 'Title', hasClose: true },
    { page: 'LevelTipPanel', prefab: 'assets/resources/ui/main/LevelTipPanel.prefab', script: 'assets/script/app/main/LevelTipPanel.ts', titleNode: 'Title', hasClose: false },
    { page: 'TerritoryMonsterBoxPanel', prefab: 'assets/resources/ui/territory/TerritoryMonsterBoxPanel.prefab', script: 'assets/script/app/territory/view/TerritoryMonsterBoxPanel.ts', titleNode: 'Title', hasClose: true },
    { page: 'ServerSelectPanel', prefab: 'assets/resources/ui/login/ServerSelectPanel.prefab', script: 'assets/script/app/login/ServerSelectPanel.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LoginPage', prefab: 'assets/resources/ui/login/LoginRoot.prefab', script: 'assets/script/app/login/LoginPage.ts', titleNode: 'TitleBg', hasClose: false },
    { page: 'PlayerInfoPage', prefab: 'assets/bundles/main-pages/ui/PlayerInfo/PlayerInfo.prefab', script: 'assets/script/app/playerinfo/PlayerInfoPage.ts', titleNode: 'TitlePlaque', hasClose: true },
    { page: 'PlayerInfoOtherPage', prefab: 'assets/bundles/main-pages/ui/PlayerInfo/PlayerInfoOther.prefab', script: 'assets/script/app/playerinfo/PlayerInfoOtherPage.ts', titleNode: 'TitleRibbon', hasClose: true },
    { page: 'LeagueApplyListPage', prefab: 'assets/bundles/main-pages/ui/League/LeagueApplyList.prefab', script: 'assets/script/app/league/LeagueApplyListPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueCreatePage', prefab: 'assets/bundles/main-pages/ui/League/LeagueCreate.prefab', script: 'assets/script/app/league/LeagueCreatePage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueDiscountPage', prefab: 'assets/bundles/main-pages/ui/League/LeagueDiscount.prefab', script: 'assets/script/app/league/LeagueDiscountPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueDonatePage', prefab: 'assets/bundles/main-pages/ui/League/LeagueDonate.prefab', script: 'assets/script/app/league/LeagueDonatePage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueEditPage', prefab: 'assets/bundles/main-pages/ui/League/LeagueEdit.prefab', script: 'assets/script/app/league/LeagueEditPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueHelpPage', prefab: 'assets/bundles/main-pages/ui/League/LeagueHelp.prefab', script: 'assets/script/app/league/LeagueHelpPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueInfoPage', prefab: 'assets/bundles/main-pages/ui/League/LeagueInfo.prefab', script: 'assets/script/app/league/LeagueInfoPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueLevelPreviewPage', prefab: 'assets/bundles/main-pages/ui/League/LeagueLevelPreview.prefab', script: 'assets/script/app/league/LeagueLevelPreviewPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueMgrPage', prefab: 'assets/bundles/main-pages/ui/League/LeagueMgr.prefab', script: 'assets/script/app/league/LeagueMgrPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueNorthRankPage', prefab: 'assets/bundles/main-pages/ui/League/LeagueNorthRank.prefab', script: 'assets/script/app/league/LeagueNorthRankPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueNorthRewardPage', prefab: 'assets/bundles/main-pages/ui/League/LeagueNorthReward.prefab', script: 'assets/script/app/league/LeagueNorthRewardPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueStorePage', prefab: 'assets/bundles/main-pages/ui/League/LeagueStore.prefab', script: 'assets/script/app/league/LeagueStorePage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LeagueTaskPage', prefab: 'assets/bundles/main-pages/ui/League/LeagueTask.prefab', script: 'assets/script/app/league/LeagueTaskPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'FriendApplyPage', prefab: 'assets/bundles/main-pages/ui/Friend/FriendApply.prefab', script: 'assets/script/app/friend/FriendApplyPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'FriendGetEndPage', prefab: 'assets/bundles/main-pages/ui/Friend/FriendGetEnd.prefab', script: 'assets/script/app/friend/FriendGetEndPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'ChatPage', prefab: 'assets/bundles/main-pages/ui/Chat/Chat.prefab', script: 'assets/script/app/chat/ChatPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'HangPage', prefab: 'assets/bundles/main-pages/ui/Hang/Hang.prefab', script: 'assets/script/app/hang/HangPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'MilitiaTalentOverviewPage', prefab: 'assets/bundles/main-pages/ui/Role/MilitiaTalentOverview.prefab', script: 'assets/script/app/role/MilitiaTalentOverviewPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'RoleGongMingPopup', prefab: 'assets/bundles/main-pages/ui/Role/RoleGongMing.prefab', script: 'assets/script/app/role/RoleGongMingPopup.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'OSRankRankDetailPage', prefab: 'assets/bundles/main-pages/ui/Celebration/OSRankRankDetail.prefab', script: 'assets/script/app/celebration/OSRankRankDetailPage.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'GMPanel', prefab: 'assets/bundles/main-pages/ui/gm/GMPanel.prefab', script: 'assets/script/app/gm/GMPanel.ts', titleNode: 'TitleBg', hasClose: true },
    { page: 'LimitTimeActPage', prefab: 'assets/bundles/main-pages/ui/LimitTimeAct/LimitTimeAct.prefab', script: 'assets/script/app/limitTimeAct/LimitTimeActPage.ts', titleNode: 'TitleBg', hasClose: true },
] as const;

test('已迁移页面：页面 header 指向标题节点上的 PanelHeader，旧 closeButton 字段已退场', () => {
    for (const item of MIGRATED) {
        const objs = JSON.parse(readFileSync(path.join(ROOT, item.prefab), 'utf8')) as IObj[];
        const pageCid = compressUuid(JSON.parse(readFileSync(path.join(ROOT, `${item.script}.meta`), 'utf8')).uuid as string);
        const page = objs.find((o) => o.__type__ === pageCid) as (IObj & Record<string, { __id__: number }>) | undefined;
        assert.ok(page, `${item.page} 没挂在 ${item.prefab} 根节点`);
        assert.equal(page!.closeButton, undefined, `${item.page} 还留着旧 closeButton 字段`);

        const headerRef = page!.header;
        assert.ok(headerRef && typeof headerRef.__id__ === 'number', `${item.page}.header 未回填`);
        const header = objs[headerRef.__id__];
        assert.equal(header.__type__, HEADER_CID, `${item.page}.header 指的不是 PanelHeader`);
        assert.equal(objs[(header.node as { __id__: number }).__id__]._name, item.titleNode, `PanelHeader 必须挂在 ${item.titleNode}`);
        assert.equal(objs[(header.titlePlate as { __id__: number }).__id__].__type__, 'cc.Sprite');
        assert.equal(objs[(header.titleLabel as { __id__: number }).__id__].__type__, 'cc.Label');
        if (item.hasClose) {
            assert.equal(objs[(header.closeButton as { __id__: number }).__id__].__type__, 'cc.Button');
        } else {
            assert.equal(header.closeButton, null, `${item.page} 的标题栏没有关闭钮，closeButton 必须留空`);
        }
    }
});
