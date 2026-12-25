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
    'assets/resources/image/login/login_title.png',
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
    'assets/resources/image/maintask/mt_detail_frame.png',
    'assets/resources/image/maintask/mt_detail_btn.png',
    'assets/resources/image/maintask/mt_entry_icon.png',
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
    'assets/bundles/main-pages/image/league/bg_header_wood_levy.png',
    'assets/bundles/main-pages/image/friend/fd_panel_bg.png',
    'assets/bundles/main-pages/image/mail/bg_popup_frame.png',
    'assets/bundles/main-pages/image/mail/bg_popup_frame_inbox.png',
    'assets/bundles/main-pages/image/chat/bg_chat_frame.png',
    'assets/bundles/main-pages/image/chat/bg_chat_panel.png',
    'assets/bundles/main-pages/image/chat/bg_chat_header_wood.png',
    'assets/bundles/main-pages/image/playerinfo/pi_panel_frame.png',
    'assets/bundles/main-pages/image/card_quality_bonus/qb_panel.png',
    'assets/bundles/main-pages/image/card_quality_bonus/qb_title_plank.png',
] as const;

const SLICED_MASTERS: ReadonlyArray<{ rel: string; maxW: number; maxH: number }> = [
    { rel: 'assets/resources/image/common/ui/panel/bg.png', maxW: 128, maxH: 140 },
    { rel: 'assets/resources/image/common/ui/panel/frame_tan.png', maxW: 64, maxH: 64 },
    { rel: 'assets/resources/image/common/ui/panel/panel_dark_body.png', maxW: 32, maxH: 128 },
    { rel: 'assets/resources/image/common/ui/button/btn_primary_yellow.png', maxW: 100, maxH: 100 },
    { rel: 'assets/resources/image/common/ui/button/btn_primary_white.png', maxW: 100, maxH: 100 },
    { rel: 'assets/resources/image/common/ui/button/btn_secondary_green.png', maxW: 100, maxH: 100 },
    { rel: 'assets/resources/image/common/ui/button/btn_cancel_blue.png', maxW: 100, maxH: 100 },
    { rel: 'assets/bundles/main-pages/image/card_board/ba_dik_01.png', maxW: 64, maxH: 100 },
    { rel: 'assets/bundles/bigmap/image/concept/popup/panel_bg.png', maxW: 72, maxH: 72 },
    { rel: 'assets/bundles/main-pages/image/role_forge/rl_forge_panel.png', maxW: 32, maxH: 48 },
];

const SIMPLE_MASTERS = [
    'assets/resources/image/common/ui/button/btn_back.png',
    'assets/resources/image/common/ui/close/btn_close_red.png',
] as const;

const RETIRED_BUTTONS = [
    'cu_btn_fan_hui', 'cu_ty_btn06', 'cu_ty_btn21', 'cu_ty_btn22',
    'cu_ty_btn23', 'cu_ty_btn27', 'cu_zb_btn02',
] as const;

const RETIRED_CLOSE_BUTTONS = ['btn_close', 'cu_btn_close_01'] as const;

const RETIRED_PANEL_ART = [
    'cu_tybg', 'cu_panel_window_01_9gong', 'cu_title_brown', 'titlebg', 'title_02',
    'cu_frame_zhikuang01', 'cu_frame_zhikuang06',
] as const;

const RETIRED_COMMON_TITLE = ['assets/resources/image/common/title_01.png'] as const;

/** 主界面目录已复用 common 公共按钮/公共品质框，或确认无运行时引用的旧切图：已删除且不回流。 */
const MAIN_RETIRED_ART = [
    'assets/resources/image/main/chest/chest_btn_blue.png',
    'assets/resources/image/main/chest/chest_btn_gold.png',
    'assets/resources/image/main/chest/chest_btn_green.png',
    'assets/resources/image/main/chest/detail/btn.png',
    'assets/resources/image/main/chest/detail/btn_open.png',
    'assets/resources/image/main/chest/detail/btn_speed_up.png',
    'assets/resources/image/main/chest/detail/quality_frame.png',
    'assets/resources/image/main/hud/hud_entry_recruit.png',
    'assets/resources/image/main/hud/hud_recruit_badge_coin.png',
] as const;

/** 大地图设计稿目录按钮已复用公共九宫按钮，绿勾收敛到 common 供 battle/bigmap 共用：旧切图已删除且不回流。 */
const BIGMAP_DESIGN_RETIRED_ART = [
    'assets/bundles/bigmap/image/design/btn_01.png',
    'assets/bundles/bigmap/image/design/btn_02.png',
    'assets/bundles/bigmap/image/design/btn_04.png',
    'assets/bundles/bigmap/image/design/btn_gou.png',
    'assets/bundles/battle/image/gameui/btn_gou.png',
] as const;

/** 大地图集结弹窗按钮已复用公共九宫按钮（黄/绿/蓝），并清理两张零引用图：旧切图已删除且不回流。 */
const BIGMAP_RALLY_RETIRED_ART = [
    'assets/bundles/bigmap/image/rally/btn_yellow_primary.png',
    'assets/bundles/bigmap/image/rally/btn_green_primary.png',
    'assets/bundles/bigmap/image/rally/btn_blue_primary.png',
    'assets/bundles/bigmap/image/rally/rally_btn_join_9slice.png',
    'assets/bundles/bigmap/image/rally/icon_refresh.png',
    'assets/bundles/bigmap/image/rally/tag_status_red.png',
] as const;

const BIGMAP_RALLY_RETIRED_UUIDS = [
    '1bc31d02-3d40-4963-b97c-0272cd2651d9@f9941',
    'b5c1f467-c853-47a2-928d-f106ad3bf157@f9941',
    'c85990d6-c699-45ce-97a9-875cfe323f02@f9941',
    '859e8a8a-7edb-4556-81af-8e9ba93316b3@f9941',
] as const;

/** 大地图城池弹窗的战斗/玩家操作按钮已复用公共金钮：旧切图已删除且不回流。 */
const BIGMAP_CONCEPT_RETIRED_ART = [
    'assets/bundles/bigmap/image/concept/popup/btn_fight.png',
] as const;

const BIGMAP_CONCEPT_RETIRED_UUID = 'c09e46f2-1497-49d0-b0b6-e4857e955baa@f9941';

/** main-pages 卡牌布阵/装备分解弹窗按钮已复用公共九宫按钮（黄/蓝）：旧切图已删除且不回流。 */
const CARD_BOARD_RETIRED_ART = [
    'assets/bundles/main-pages/image/card_board/btn_01.png',
    'assets/bundles/main-pages/image/card_board/btn_reset.png',
] as const;

const CARD_BOARD_RETIRED_UUIDS = [
    'eef0ae9a-a516-4fbc-913c-726907b05d0c@f9941',
    'c67fab78-39cb-4489-a67d-3002f8202ac1@f9941',
] as const;

/** main-pages/carddetail 技能/升级/测试场景按钮已复用公共九宫按钮（黄/蓝）：旧切图已删除且不回流。 */
const CARDDETAIL_RETIRED_ART = [
    'assets/bundles/main-pages/image/carddetail/skill/btn_01.png',
    'assets/bundles/main-pages/image/carddetail/upgrade/btn_03.png',
    'assets/bundles/main-pages/image/carddetail/upgrade/btn_s_02.png',
] as const;

const CARDDETAIL_RETIRED_UUIDS = [
    'a5f00e61-f127-4d3e-8211-94bf023cb867@f9941',
    '0d789c53-ad33-4bda-b553-fb6c57eda9fb@f9941',
    '8fa083b6-2e93-4026-ab4b-55ece07a740f@f9941',
] as const;

/** main-pages/chat 聊天界面黄/绿按钮已复用公共九宫按钮（黄钮同时被 Chat 与 6 个联盟弹窗共用）：旧切图已删除且不回流。 */
const CHAT_RETIRED_ART = [
    'assets/bundles/main-pages/image/chat/btn_yellow_primary.png',
    'assets/bundles/main-pages/image/chat/btn_green_primary.png',
] as const;

const CHAT_RETIRED_UUIDS = [
    '2c1d2b15-1e4f-4364-bb4a-a3000b161be3@f9941',
    'a794ee40-e474-41d5-8524-a146afa8ed3f@f9941',
] as const;

/** main-pages/guide 引导地图提示条/姓名牌背景已复用公共黄色九宫按钮：旧 guide_tab 切图已删除且不回流。 */
const GUIDE_RETIRED_ART = [
    'assets/bundles/main-pages/image/guide/guide_tab.png',
] as const;

const GUIDE_RETIRED_UUIDS = [
    '54fa8489-ab13-42b3-86fd-40224a13cb5b@f9941',
] as const;

/** main-pages/image/league 旧项目残留面板/底框/标题条/按钮已收敛到 common 公共件：旧切图已删除且不回流。 */
const LEAGUE_RETIRED_ART = [
    'assets/bundles/main-pages/image/league/panel_window_01_9gong.png',
    'assets/bundles/main-pages/image/league/panel_window_02_9gong.png',
    'assets/bundles/main-pages/image/league/frame_Zhikuang01.png',
    'assets/bundles/main-pages/image/league/BB_img03.png',
    'assets/bundles/main-pages/image/league/TY_btn07.png',
    'assets/bundles/main-pages/image/league/TY_btn09.png',
    'assets/bundles/main-pages/image/league/TY_btn10.png',
    'assets/bundles/main-pages/image/league/league_entry_btn_create.png',
    'assets/bundles/main-pages/image/league/league_entry_btn_quick_join.png',
] as const;

const LEAGUE_RETIRED_UUIDS = [
    'a295d231-ef9a-4bea-9818-0e0d85794ef0@f9941', // panel_window_01_9gong
    '34749ccd-f624-4b0c-bc0d-3f9c617af574@f9941', // panel_window_02_9gong
    'dac21f1f-62e9-4f7c-98c9-8125b51c0f49@f9941', // frame_Zhikuang01
    'e7dd22cc-dc8b-4cb8-92b1-b1c6ac085db3@f9941', // BB_img03
    '0f92b28c-0dc5-49fe-b839-8fe1bdd20a37@f9941', // TY_btn07
    'fd868d70-2397-4927-bc77-7ea533aee982@f9941', // TY_btn09
    'c482418e-efac-46f8-9753-eebf8be436af@f9941', // TY_btn10
    '13f14f27-9442-4d06-ae64-8bd1ef60c3ea@f9941', // league_entry_btn_create
    'ec933ef1-8b9c-b514-6c92-1fcab095ed72@f9941', // league_entry_btn_quick_join
] as const;

/** main-pages/image/role 旧按钮切图已收敛到 common 公共按钮（btn_04 复用 card_lineup/btn_04）：旧切图已删除且不回流。 */
const ROLE_RETIRED_ART = [
    'assets/bundles/main-pages/image/role/btn_01.png',
    'assets/bundles/main-pages/image/role/btn_02.png',
    'assets/bundles/main-pages/image/role/btn_03.png',
    'assets/bundles/main-pages/image/role/btn_04.png',
    'assets/bundles/main-pages/image/role/role_btn_yellow.png',
] as const;

const ROLE_RETIRED_UUIDS = [
    '867aa4a9-6606-4f9e-bb8c-7a3a73e18615@f9941', // btn_01
    '34b8c99e-6bf2-46aa-b344-037e69ea8d00@f9941', // btn_02
    'd6db3d86-b1ac-4347-bff2-48776aff2d2c@f9941', // btn_03（零引用旧青蓝钮）
    '526c3b65-88aa-4a1e-905f-450efa7cbae7@f9941', // btn_04（改用同字节 card_lineup/btn_04）
    'fea4f3d2-c2b4-440f-84cb-2f1798a5acbd@f9941', // role_btn_yellow
] as const;

/** main-pages/image/roleSkin 绿/黄按钮切图已收敛到 common 公共按钮：旧切图已删除且不回流。 */
const ROLESKIN_RETIRED_ART = [
    'assets/bundles/main-pages/image/roleSkin/btn_green_base.png',
    'assets/bundles/main-pages/image/roleSkin/btn_yellow_base.png',
] as const;

const ROLESKIN_RETIRED_UUIDS = [
    'da16af53-d04b-6d37-61d6-20ec2067ba94@f9941', // btn_green_base
    '332c88ae-e03b-2a91-d4b7-85909bb320aa@f9941', // btn_yellow_base
] as const;

/** main-pages/image/tower 黄/蓝按钮切图已收敛到 common 公共按钮（状态徽章仍用 recruit_modal_btn_gold）：旧切图已删除且不回流。 */
const TOWER_RETIRED_ART = [
    'assets/bundles/main-pages/image/tower/formation_btn_blue.png',
    'assets/bundles/main-pages/image/tower/formation_btn_gold.png',
    'assets/bundles/main-pages/image/tower/growth_btn.png',
    'assets/bundles/main-pages/image/tower/gold.png',
    'assets/bundles/main-pages/image/tower/recruit_modal_btn_blue.png',
] as const;

const TOWER_RETIRED_UUIDS = [
    '9806d83f-1f65-4d28-a4a8-ffdff5e9bf27@f9941', // formation_btn_blue
    '54e6c911-cfac-4c48-877b-8dce92372c67@f9941', // formation_btn_gold
    'f25af649-aec6-4c02-a55d-1d65897588f8@f9941', // growth_btn
    'b5f17249-42b3-4968-b50e-b3479cc6ec04@f9941', // gold
    'bd4332ab-17e0-4641-95f5-f088e21ef6b2@f9941', // recruit_modal_btn_blue
] as const;

/** resources/image/militia 激活按钮已收敛到 common 公共黄钮：旧切图已删除且不回流。 */
const MILITIA_RETIRED_ART = [
    'assets/resources/image/militia/talent-activate.png',
] as const;

const MILITIA_RETIRED_UUIDS = [
    'cab2cabf-6ebc-4715-a54d-319f986365a6@f9941', // talent-activate
] as const;

/** main-pages/image/wall 黄色/灰色/旧锁态按钮已收敛到公共黄/蓝/绿/白钮，旧切图已删除且不回流。 */
const WALL_RETIRED_ART = [
    'assets/bundles/main-pages/image/wall/button-gold.png',
    'assets/bundles/main-pages/image/wall/button-grey.png',
    'assets/bundles/main-pages/image/wall/button-lock.png',
    'assets/bundles/main-pages/image/wall/primary-gold.png',
    'assets/bundles/main-pages/image/wall/primary-grey.png',
] as const;

const WALL_RETIRED_UUIDS = [
    '38232cf6-2dc3-48a3-b57a-ec9df99104e7@f9941', // button-gold
    'f24e290d-19bc-4a26-abff-dd6a7dd89fd9@f9941', // button-grey
    '5a9ce71b-b188-4457-b109-ca3033b307ea@f9941', // button-lock
    'a293eb7c-f084-4683-8ddb-77336e7a5738@f9941', // primary-gold
    '3d9f2a5f-e7ed-41df-a9d2-b852bfd67492@f9941', // primary-grey
] as const;

/** main-pages/image/mail 蓝/绿/黄按钮已复用 common 公共九宫按钮：旧切图已删除且不回流（米色次级钮无公共同色保留）。 */
const MAIL_RETIRED_ART = [
    'assets/bundles/main-pages/image/mail/btn_blue_primary.png',
    'assets/bundles/main-pages/image/mail/btn_green_primary.png',
    'assets/bundles/main-pages/image/mail/btn_yellow_primary.png',
] as const;

const MAIL_RETIRED_UUIDS = [
    '876ea042-3a5b-4eb9-9c92-779118448b61@f9941', // btn_blue_primary
    'c573a33b-6fb1-4c96-bc31-d6e614ac71bc@f9941', // btn_green_primary
    '65e99cf7-1c19-4c43-91b1-131f4f45d8b6@f9941', // btn_yellow_primary
] as const;

/** 旧 FGUI 皮 / 旧按钮散落在 `image/common` 根目录的切图，已全部收敛至 `common/ui` 或工程新公共图。 */
const RETIRED_COMMON_ROOT_ART = [
    'anniu_01', 'anniu_02',
    'cu_9g_bar_01_bg', 'cu_9g_bar_02', 'cu_bb_img03', 'cu_bb_pic18', 'cu_bb_pic20', 'cu_bb_pic20_sj',
    'cu_diban_bg', 'cu_frame_white_zhijiao', 'cu_icon_fg1', 'cu_icon_fg_selected', 'cu_icon_lock_01',
    'cu_img_jian_tou_01', 'cu_img_jian_tou_05', 'cu_img_star_bg', 'cu_img_star_fg', 'cu_list_02_9gong',
    'cu_tag_gou', 'cu_tag_zhuang_bei_zhong', 'cu_ty_btn09', 'cu_ty_btn10', 'cu_ty_btn13', 'cu_ty_btn14',
    'cu_ty_btn24', 'cu_ty_btn28', 'cu_ty_btn29', 'cu_tycb_pt', 'id_title_gray',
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

test('已收敛的重复面板/按钮/返回/关闭/标题切图已删除且不回流', () => {
    for (const rel of DELETED_DUPLICATES) {
        assert.equal(existsSync(rel), false, `重复资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `残留 meta 应一并删除：${rel}.meta`);
    }
});

test('旧版公共按钮与关闭按钮已清理且不回流', () => {
    const retired = [
        ...RETIRED_BUTTONS.map((name) => `assets/resources/image/common/ui/button/${name}.png`),
        ...RETIRED_CLOSE_BUTTONS.map((name) => `assets/resources/image/common/ui/close/${name}.png`),
    ];
    for (const rel of retired) {
        assert.equal(existsSync(rel), false, `旧版公共按钮不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `旧版公共按钮残留 meta：${rel}.meta`);
    }
});

test('旧版公共面板与旧标题图已清理且不回流', () => {
    const retired = [
        ...RETIRED_PANEL_ART.map((name) => `assets/resources/image/common/ui/panel/${name}.png`),
        ...RETIRED_COMMON_TITLE,
    ];
    for (const rel of retired) {
        assert.equal(existsSync(rel), false, `旧版公共面板/标题不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `旧版公共面板/标题残留 meta：${rel}.meta`);
    }
});

test('main 目录已复用公共按钮/品质框的专属切图与未使用图已清理且不回流', () => {
    for (const rel of MAIN_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
});

test('bigmap/image/design 已复用公共按钮的专属切图与重复绿勾已清理且不回流', () => {
    for (const rel of BIGMAP_DESIGN_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    assert.equal(existsSync('assets/resources/image/common/ui/button/btn_gou.png'), true, '公共绿勾按钮必须落盘');
});

test('bigmap/image/rally 已复用公共按钮的旧切图与未使用图已清理且不回流', () => {
    for (const rel of BIGMAP_RALLY_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets/bundles/bigmap')) {
        const text = readFileSync(rel, 'utf8');
        for (const uuid of BIGMAP_RALLY_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退集结按钮 ${uuid}`);
        }
    }
});

test('bigmap/image/concept/popup 已复用公共按钮的旧切图已清理且不回流', () => {
    for (const rel of BIGMAP_CONCEPT_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets/bundles/bigmap')) {
        const text = readFileSync(rel, 'utf8');
        assert.equal(text.includes(BIGMAP_CONCEPT_RETIRED_UUID), false, `${rel} 仍引用已清退城池弹窗按钮`);
    }
});

test('main-pages/image/card_board 已复用公共按钮的旧切图已清理且不回流', () => {
    for (const rel of CARD_BOARD_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets/bundles/main-pages')) {
        const text = readFileSync(rel, 'utf8');
        for (const uuid of CARD_BOARD_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退 card_board 按钮 ${uuid}`);
        }
    }
});

test('main-pages/image/carddetail 已复用公共按钮的旧切图已清理且不回流', () => {
    for (const rel of CARDDETAIL_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    const targets = [...walkPrefabs('assets/bundles/main-pages'), 'assets/TestKapai.scene'];
    for (const rel of targets) {
        if (!existsSync(rel)) continue;
        const text = readFileSync(rel, 'utf8');
        for (const uuid of CARDDETAIL_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退 carddetail 按钮 ${uuid}`);
        }
    }
});

test('main-pages/image/chat 黄/绿按钮已复用公共按钮的旧切图已清理且不回流', () => {
    for (const rel of CHAT_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets/bundles/main-pages')) {
        const text = readFileSync(rel, 'utf8');
        for (const uuid of CHAT_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退 chat 按钮 ${uuid}`);
        }
    }
});

test('main-pages/image/guide 提示条/姓名牌已复用公共按钮的旧切图已清理且不回流', () => {
    for (const rel of GUIDE_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets/bundles/main-pages')) {
        const text = readFileSync(rel, 'utf8');
        for (const uuid of GUIDE_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退 guide 按钮 ${uuid}`);
        }
    }
});

test('main-pages/image/role 旧按钮已复用公共按钮/现有按钮、旧切图已清理且不回流', () => {
    for (const rel of ROLE_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets/bundles/main-pages')) {
        const text = readFileSync(rel, 'utf8');
        for (const uuid of ROLE_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退 role 旧按钮 ${uuid}`);
        }
    }
});

test('main-pages/image/roleSkin 绿/黄按钮已复用公共按钮、旧切图已清理且不回流', () => {
    for (const rel of ROLESKIN_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets/bundles/main-pages')) {
        const text = readFileSync(rel, 'utf8');
        for (const uuid of ROLESKIN_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退 roleSkin 旧按钮 ${uuid}`);
        }
    }
});

test('main-pages/image/tower 黄/蓝按钮已复用公共按钮、旧切图已清理且不回流', () => {
    for (const rel of TOWER_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets/bundles/main-pages')) {
        const text = readFileSync(rel, 'utf8');
        for (const uuid of TOWER_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退 tower 旧按钮 ${uuid}`);
        }
    }
});

test('resources/image/militia 激活按钮已复用公共按钮、旧切图已清理且不回流', () => {
    for (const rel of MILITIA_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets/bundles/main-pages')) {
        const text = readFileSync(rel, 'utf8');
        for (const uuid of MILITIA_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退 militia 旧按钮 ${uuid}`);
        }
    }
});

test('main-pages/image/wall 黄/灰按钮已复用公共黄钮与新建公共白钮（禁用态）、旧切图已清理且不回流', () => {
    for (const rel of WALL_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets/bundles/main-pages')) {
        const text = readFileSync(rel, 'utf8');
        for (const uuid of WALL_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退 wall 旧按钮 ${uuid}`);
        }
    }
    const frameOf = (rel: string) => `${(JSON.parse(readFileSync(`${rel}.meta`, 'utf8')) as { uuid: string }).uuid}@f9941`;
    const yellow = frameOf('assets/resources/image/common/ui/button/btn_primary_yellow.png');
    const white = frameOf('assets/resources/image/common/ui/button/btn_primary_white.png');
    const blue = frameOf('assets/resources/image/common/ui/button/btn_cancel_blue.png');
    const green = frameOf('assets/resources/image/common/ui/button/btn_secondary_green.png');
    type Obj = Record<string, any>;
    const byName = (arr: Obj[], name: string) => {
        const hits = arr.filter((o) => o?.__type__ === 'cc.Node' && o._name === name);
        assert.equal(hits.length, 1, `${name} 节点数量`);
        const spriteId = (hits[0]._components as { __id__: number }[])
            .map((c) => c.__id__).find((id) => arr[id]?.__type__ === 'cc.Sprite');
        assert.ok(spriteId !== undefined, `${name} 缺 cc.Sprite`);
        return arr[spriteId];
    };
    const expectButton = (arr: Obj[], name: string, frame: string) => {
        const sprite = byName(arr, name);
        assert.equal(sprite._spriteFrame.__uuid__, frame, `${name} 贴图`);
        assert.equal(sprite._type, 1, `${name} 应为 SLICED`);
    };

    const wall = JSON.parse(readFileSync('assets/bundles/main-pages/ui/Wall/WallPage.prefab', 'utf8')) as Obj[];
    expectButton(wall, 'BtnUpgrade', yellow);
    expectButton(wall, 'BtnUse', blue);
    expectButton(wall, 'BtnActivate', green);
    expectButton(wall, 'SkillUpgradeBtn', green);
    expectButton(wall, 'Retry', yellow);
    const wallComp = wall.find((o) => Array.isArray(o?.upgradeButtonFrames))!;
    assert.deepEqual(wallComp.upgradeButtonFrames.map((f: Obj) => f.__uuid__), [yellow, white], 'upgradeButtonFrames 0/1');
    assert.deepEqual(wallComp.activateButtonFrames.map((f: Obj) => f.__uuid__), [green, white], 'activateButtonFrames 0/1');

    const treasure = JSON.parse(readFileSync('assets/bundles/main-pages/ui/Treasure/TreasurePage.prefab', 'utf8')) as Obj[];
    expectButton(treasure, 'Submit', yellow);
    expectButton(treasure, 'LevelTab', yellow);
    expectButton(treasure, 'StarTab', white);
    expectButton(treasure, 'Retry', yellow);
    const treasureComp = treasure.find((o) => Array.isArray(o?.buttonFrames))!;
    assert.deepEqual(treasureComp.buttonFrames.map((f: Obj) => f.__uuid__), [yellow, white], 'buttonFrames 0/1');
});

test('main-pages/image/mail 蓝/绿/黄按钮已复用公共按钮、旧切图已清理且不回流', () => {
    for (const rel of MAIL_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets')) {
        const text = readFileSync(rel, 'utf8');
        for (const uuid of MAIL_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退 mail 旧按钮 ${uuid}`);
        }
    }
    const frameOf = (rel: string) => `${(JSON.parse(readFileSync(`${rel}.meta`, 'utf8')) as { uuid: string }).uuid}@f9941`;
    const blue = frameOf('assets/resources/image/common/ui/button/btn_cancel_blue.png');
    const green = frameOf('assets/resources/image/common/ui/button/btn_secondary_green.png');
    const yellow = frameOf('assets/resources/image/common/ui/button/btn_primary_yellow.png');
    const tan = frameOf('assets/bundles/main-pages/image/mail/btn_tan_secondary.png');
    type Obj = Record<string, any>;
    const expectButton = (arr: Obj[], name: string, frame: string) => {
        const hits = arr.filter((o) => o?.__type__ === 'cc.Node' && o._name === name);
        assert.equal(hits.length, 1, `${name} 节点数量`);
        const sprite = (hits[0]._components as { __id__: number }[])
            .map((c) => arr[c.__id__]).find((c) => c?.__type__ === 'cc.Sprite');
        assert.ok(sprite, `${name} 缺 cc.Sprite`);
        assert.equal(sprite._spriteFrame.__uuid__, frame, `${name} 贴图`);
        assert.equal(sprite._type, 1, `${name} 应为 SLICED`);
        assert.equal(sprite._sizeMode, 0, `${name} 应为 CUSTOM`);
        assert.equal(sprite._isTrimmedMode, false, `${name} 应关 trim`);
    };
    const load = (rel: string) => JSON.parse(readFileSync(rel, 'utf8')) as Obj[];

    const friend = load('assets/bundles/main-pages/ui/Friend/Friend.prefab');
    expectButton(friend, 'ActionBtn', green);
    expectButton(friend, 'SendOneKeyBtn', blue);
    expectButton(friend, 'GetEndBtn', yellow);
    expectButton(friend, 'RefreshBtn', blue);
    expectButton(friend, 'ApplyListBtn', yellow);
    expectButton(friend, 'RemoveOneKeyBtn', blue);
    expectButton(friend, 'SearchBtn', yellow);
    expectButton(friend, 'BatchRemoveBtn', tan);

    const friendApply = load('assets/bundles/main-pages/ui/Friend/FriendApply.prefab');
    expectButton(friendApply, 'AgreeBtn', green);
    expectButton(friendApply, 'AgreeOneKeyBtn', yellow);

    const donate = load('assets/bundles/main-pages/ui/League/LeagueDonate.prefab');
    expectButton(donate, 'BtnFreeAd', green);

    const info = load('assets/bundles/main-pages/ui/League/LeagueInfo.prefab');
    expectButton(info, 'BtnJoin', green);

    const mail = load('assets/bundles/main-pages/ui/Mail/Mail.prefab');
    expectButton(mail, 'ClaimBtn', green);
    expectButton(mail, 'BatchRemoveBtn', blue);
    expectButton(mail, 'GetOneKeyBtn', yellow);
    expectButton(mail, 'ViewBtn', tan);

    const detail = load('assets/bundles/main-pages/ui/Mail/MailDetail.prefab');
    expectButton(detail, 'TakeBtn', yellow);

    const other = load('assets/bundles/main-pages/ui/PlayerInfo/PlayerInfoOther.prefab');
    expectButton(other, 'FriendPlate', tan);
    expectButton(other, 'ChatPlate', tan);
    const friendComp = other.find((o) => o && 'friendAddFrame' in o && 'friendPendingFrame' in o);
    assert.ok(friendComp, 'PlayerInfoOther 缺 friendAddFrame/friendPendingFrame');
    assert.equal(friendComp.friendAddFrame.__uuid__, green, 'friendAddFrame 应复用公共绿钮');
    assert.equal(friendComp.friendPendingFrame.__uuid__, tan, 'friendPendingFrame 保留米色次级钮');
});

test('main-pages/image/league 旧 FGUI 残留面板/按钮已复用公共件、旧切图已清理且不回流', () => {
    for (const rel of LEAGUE_RETIRED_ART) {
        assert.equal(existsSync(rel), false, `已清理的旧资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `已清理的旧资源残留 meta：${rel}.meta`);
    }
    for (const rel of walkPrefabs('assets/bundles/main-pages')) {
        const text = readFileSync(rel, 'utf8');
        for (const uuid of LEAGUE_RETIRED_UUIDS) {
            assert.equal(text.includes(uuid), false, `${rel} 仍引用已清退 league 旧资源 ${uuid}`);
        }
    }
});

test('image/common 根目录旧 FGUI 皮与旧按钮已清理且不回流', () => {
    for (const name of RETIRED_COMMON_ROOT_ART) {
        const rel = `assets/resources/image/common/${name}.png`;
        assert.equal(existsSync(rel), false, `旧公共资源不应回流：${rel}`);
        assert.equal(existsSync(`${rel}.meta`), false, `旧公共资源残留 meta：${rel}.meta`);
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

test('18 个已统一弹窗与 TerritoryMonsterBoxPanel 共享公共背景框、标题木牌与标题字样式', () => {
    const bgUuid = `${JSON.parse(readFileSync('assets/resources/image/common/ui/panel/bg.png.meta', 'utf8')).uuid}@f9941`;
    const titleUuid = `${JSON.parse(readFileSync('assets/resources/image/common/ui/panel/title.png.meta', 'utf8')).uuid}@f9941`;

    const nodeByPath = (arr: Array<Record<string, any>>, targetPath: string): Record<string, any> => {
        const byId = new Map<number, Record<string, any>>();
        arr.forEach((o, i) => {
            if (o?.__type__ === 'cc.Node') byId.set(i, o);
        });
        const pathOf = (idx: number): string => {
            const segs: string[] = [];
            let cur: number | null = idx;
            while (cur !== null && byId.has(cur)) {
                const n = byId.get(cur)!;
                segs.unshift(n._name);
                cur = n._parent?.__id__ ?? null;
            }
            return segs.join('/');
        };
        for (const [idx, n] of byId) {
            if (pathOf(idx) === targetPath) return n;
        }
        assert.fail(`找不到节点 ${targetPath}`);
    };
    const compOf = (arr: Array<Record<string, any>>, node: Record<string, any>, type: string): Record<string, any> => {
        const comp = (node._components ?? []).map((ref: { __id__: number }) => arr[ref.__id__]).find((c: any) => c?.__type__ === type);
        assert.ok(comp, `${node._name} 缺少 ${type}`);
        return comp;
    };

    const refArr = JSON.parse(readFileSync('assets/resources/ui/territory/TerritoryMonsterBoxPanel.prefab', 'utf8')) as Array<Record<string, any>>;
    const refLabel = compOf(refArr, nodeByPath(refArr, 'TerritoryMonsterBoxPanel/Panel/TitleLabel'), 'cc.Label');

    const targets: ReadonlyArray<{ prefab: string; bg: string; title: string; label: string }> = [
        { prefab: 'assets/bundles/main-pages/ui/League/LeagueInfo.prefab', bg: 'LeagueInfo/PopupBg', title: 'LeagueInfo/TitleBg', label: 'LeagueInfo/Title' },
        { prefab: 'assets/bundles/main-pages/ui/League/LeagueCreate.prefab', bg: 'LeagueCreate/PanelBg', title: 'LeagueCreate/TitleBg', label: 'LeagueCreate/Title' },
        { prefab: 'assets/bundles/main-pages/ui/Friend/Friend.prefab', bg: 'Friend/PanelBg', title: 'Friend/TitleBg', label: 'Friend/Title' },
        { prefab: 'assets/bundles/main-pages/ui/Mail/Mail.prefab', bg: 'Mail/PanelBg', title: 'Mail/TitleBg', label: 'Mail/Title' },
        { prefab: 'assets/bundles/main-pages/ui/Mail/MailDetail.prefab', bg: 'MailDetail/PanelBg', title: 'MailDetail/TitleBg', label: 'MailDetail/Title' },
        { prefab: 'assets/bundles/main-pages/ui/Chat/Chat.prefab', bg: 'Chat/PanelBg', title: 'Chat/TitleBg', label: 'Chat/Title' },
        { prefab: 'assets/bundles/main-pages/ui/PlayerInfo/PlayerInfoOther.prefab', bg: 'PlayerInfoOther/PopBg/PanelWindow', title: 'PlayerInfoOther/PopBg/TitleRibbon', label: 'PlayerInfoOther/PopBg/TitleLabel' },
        { prefab: 'assets/bundles/main-pages/ui/Friend/FriendApply.prefab', bg: 'FriendApply/PanelBg', title: 'FriendApply/TitleBg', label: 'FriendApply/Title' },
        { prefab: 'assets/bundles/main-pages/ui/PlayerInfo/PlayerInfo.prefab', bg: 'PlayerInfo/PopBg/PanelWindow', title: 'PlayerInfo/PopBg/TitlePlaque', label: 'PlayerInfo/PopBg/TitlePlaque/TitleLabel' },
        { prefab: 'assets/bundles/main-pages/ui/Store/StoreProbability.prefab', bg: 'StoreProbability/Panel', title: 'StoreProbability/Panel/Title/Plank', label: 'StoreProbability/Panel/Title/TitleLabel' },
        { prefab: 'assets/bundles/main-pages/ui/card/LineupQualityBonus.prefab', bg: 'LineupQualityBonus/Panel', title: 'LineupQualityBonus/Panel/Title/Plank', label: 'LineupQualityBonus/Panel/Title/TitleLabel' },
        { prefab: 'assets/bundles/bigmap/ui/RallyListPopup.prefab', bg: 'RallyListPopup/Panel', title: 'RallyListPopup/Panel/Header', label: 'RallyListPopup/Panel/Header/TitleLabel' },
        { prefab: 'assets/bundles/bigmap/ui/AutoJoinPopup.prefab', bg: 'AutoJoinPopup/Panel', title: 'AutoJoinPopup/Panel/Header', label: 'AutoJoinPopup/Panel/Header/TitleLabel' },
        { prefab: 'assets/bundles/bigmap/ui/BigMapMonsterPopup.prefab', bg: 'BigMapMonsterPopup/Panel', title: 'BigMapMonsterPopup/Panel/Header', label: 'BigMapMonsterPopup/Panel/Header/TitleLabel' },
        { prefab: 'assets/bundles/bigmap/ui/BigMapInfoPopup.prefab', bg: 'BigMapInfoPopup/Panel', title: 'BigMapInfoPopup/Panel/Header', label: 'BigMapInfoPopup/Panel/Header/TitleLabel' },
        { prefab: 'assets/bundles/bigmap/ui/RallyInviteAnswerPopup.prefab', bg: 'RallyInviteAnswerPopup/Panel', title: 'RallyInviteAnswerPopup/Panel/Header', label: 'RallyInviteAnswerPopup/Panel/Header/TitleLabel' },
        { prefab: 'assets/bundles/bigmap/ui/RallyInvitePopup.prefab', bg: 'RallyInvitePopup/Panel', title: 'RallyInvitePopup/Panel/Header', label: 'RallyInvitePopup/Panel/Header/TitleLabel' },
        { prefab: 'assets/bundles/bigmap/ui/RallyTeamPopup.prefab', bg: 'RallyTeamPopup/Panel', title: 'RallyTeamPopup/Panel/Header', label: 'RallyTeamPopup/Panel/Header/TitleLabel' },
    ];

    for (const item of targets) {
        const arr = JSON.parse(readFileSync(item.prefab, 'utf8')) as Array<Record<string, any>>;
        const bgSpr = compOf(arr, nodeByPath(arr, item.bg), 'cc.Sprite');
        assert.equal(bgSpr._spriteFrame?.__uuid__, bgUuid, `${item.prefab} 背景框必须复用 common/ui/panel/bg`);
        assert.equal(bgSpr._type, 1, `${item.prefab} 背景框必须是 SLICED`);
        assert.equal(bgSpr._sizeMode, 0, `${item.prefab} 背景框必须是 CUSTOM`);
        assert.equal(bgSpr._isTrimmedMode, false, `${item.prefab} 背景框必须关 trim`);

        const titleNode = nodeByPath(arr, item.title);
        const titleSpr = compOf(arr, titleNode, 'cc.Sprite');
        const titleUi = compOf(arr, titleNode, 'cc.UITransform');
        assert.equal(titleSpr._spriteFrame?.__uuid__, titleUuid, `${item.prefab} 标题木牌必须复用 common/ui/panel/title`);
        assert.equal(titleSpr._type, 0, `${item.prefab} 标题木牌必须是 SIMPLE`);
        assert.equal(titleSpr._sizeMode, 0, `${item.prefab} 标题木牌必须是 CUSTOM`);
        assert.equal(titleSpr._isTrimmedMode, false, `${item.prefab} 标题木牌必须关 trim`);
        assert.deepEqual([titleUi._contentSize.width, titleUi._contentSize.height], [420, 122], `${item.prefab} 标题木牌尺寸应为 420×122`);

        const lbl = compOf(arr, nodeByPath(arr, item.label), 'cc.Label');
        assert.equal(lbl._fontSize, refLabel._fontSize, `${item.prefab} 标题字号`);
        assert.equal(lbl._lineHeight, refLabel._lineHeight, `${item.prefab} 标题行高`);
        assert.equal(lbl._spacingX, refLabel._spacingX, `${item.prefab} 标题字距`);
        assert.equal(lbl._isBold, refLabel._isBold, `${item.prefab} 标题粗体`);
        assert.equal(lbl._overflow, refLabel._overflow, `${item.prefab} 标题溢出模式`);
        assert.deepEqual(lbl._color, refLabel._color, `${item.prefab} 标题颜色`);
        assert.equal(lbl._enableOutline, refLabel._enableOutline, `${item.prefab} 标题描边开关`);
        assert.deepEqual(lbl._outlineColor, refLabel._outlineColor, `${item.prefab} 标题描边颜色`);
        assert.equal(lbl._outlineWidth, refLabel._outlineWidth, `${item.prefab} 标题描边宽度`);
        assert.equal(lbl._enableShadow, refLabel._enableShadow, `${item.prefab} 标题阴影开关`);
    }
});
