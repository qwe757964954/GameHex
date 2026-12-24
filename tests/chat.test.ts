/**
 * 「聊天」界面（720×1280 效果图改版）回归网。
 *
 * 结构：A 纯函数口径 / B 33 张切图资源口径 / C prefab 结构与几何 / D 数据与交互源码接线 / E 文案表。
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import {
    atTag,
    canSpeak,
    CHAT_BUBBLE_FONT_SIZE,
    ChatChannel,
    CHAT_CHANNEL_ORDER,
    CHAT_DEFAULT_CHANNEL,
    CHAT_THEATER_HEAD_ID,
    chatBubbleHeight,
    chatBubbleMetrics,
    chatBubbleRowHeight,
    chatBubbleWidth,
    chatKey,
    channelsFor,
    chatTextLines,
    emojiTags,
    EMOJI_COUNT,
    fallbackStageName,
    filterPrivateHeads,
    formatChatTime,
    formatStageName,
    hasUnread,
    isPrivateChannel,
    isReadonlyChannel,
    isSelfMessage,
    isSelfRecruit,
    isSystemRoleId,
    needsAtButton,
    nextPrivateRoleId,
    normalizeChatRole,
    normalizeFriendAsRole,
    normalizeFriends,
    normalizeMessage,
    normalizeMessages,
    normalizeRecruit,
    normalizeRecruits,
    normalizeSpeaker,
    parseRichText,
    previewText,
    selectPrivateRoleId,
    serverLabelOf,
    toIdString,
    unreadCountOf,
    type IChatMessage,
} from '../assets/script/app/chat/ChatTable';
import {
    CHAT_ART,
    CHAT_ART_DIRS,
    CHAT_ART_SLICED,
    chatSpriteType,
    chatTint,
    emojiArtName,
    emojiRichSrc,
} from '../assets/script/app/chat/ChatArt';
import { CHAT_TEXTS, channelTitle, formatText } from '../assets/script/app/chat/ChatTexts';
import { COMMON_SPRITE_TYPE, COMMON_TINT } from '../assets/script/app/common/CommonArt';
import { assetPath } from './helpers/asset-paths';

// ============================================================
// A. 纯函数口径
// ============================================================

test('A1 频道顺序 / 发言 / 只读 / 艾特判定', () => {
    assert.deepEqual(channelsFor(false), [0, 1, 2, 3]);
    assert.deepEqual(channelsFor(true), [0, 1, 2, 3, 4]);
    assert.deepEqual(CHAT_CHANNEL_ORDER, [0, 1, 2, 3]);
    assert.equal(CHAT_DEFAULT_CHANNEL, ChatChannel.Recruit);
    assert.equal(canSpeak(ChatChannel.World), true);
    assert.equal(canSpeak(ChatChannel.Union), true);
    assert.equal(canSpeak(ChatChannel.Private), true);
    assert.equal(canSpeak(ChatChannel.Theater), true);
    assert.equal(canSpeak(ChatChannel.Recruit), false);
    assert.equal(isReadonlyChannel(ChatChannel.Recruit), true);
    assert.equal(isReadonlyChannel(ChatChannel.Theater), false);
    assert.equal(needsAtButton(ChatChannel.Theater), true);
    assert.equal(needsAtButton(ChatChannel.World), true);
    assert.equal(needsAtButton(ChatChannel.Union), true);
    assert.equal(needsAtButton(ChatChannel.Recruit), false);
    assert.equal(needsAtButton(ChatChannel.Private), false);
    assert.equal(isPrivateChannel(ChatChannel.Private), true);
    assert.equal(isPrivateChannel(ChatChannel.World), false);
});

test('A2 uint64 字段的长整型对象形态不丢值，且新增角色字段归一化', () => {
    const long = (value: string) => ({ toString: () => value });
    const message = normalizeMessage({
        channel: 2,
        id: long('99'),
        chatId: long('123456789012345678'),
        content: 'hello',
        sendTime: long('1766400000000'),
        speaker: {
            roleId: long('123456'),
            name: '玩家甲',
            img: long('70001'),
            serverId: 3,
            selectServerId: 12,
            level: 18,
            power: long('987654'),
            headFrame: 2,
            lastOfflineTime: long('1766300000000'),
            titleId: 5,
        },
    });
    assert.ok(message);
    assert.equal(message?.id, 99);
    assert.equal(message?.chatId, 123456789012345678);
    assert.equal(message?.sendTime, 1766400000000);
    assert.equal(message?.speaker.roleId, '123456');
    assert.equal(message?.speaker.img, '70001');
    assert.equal(message?.speaker.level, 18);
    assert.equal(message?.speaker.power, 987654);
    assert.equal(message?.speaker.headFrame, 2);
    assert.equal(message?.speaker.lastOfflineTime, 1766300000000);
    assert.equal(message?.speaker.titleId, 5);
    assert.equal(toIdString(123), '123');
    assert.equal(toIdString('12a'), '');
    assert.equal(normalizeSpeaker({ name: 'no id' }), null);
    assert.equal(normalizeMessages([{ speaker: { roleId: '1' } }]).length, 1);
});

test('A3 私聊联系人过滤自己与系统号，选中规则保持稳定', () => {
    const rows = [
        { roleId: '123456', name: '我' },
        { roleId: '9999', name: '系统' },
        { roleId: '200001', name: '好友A', level: 9 },
        { roleId: '200002', name: '好友B' },
    ];
    const heads = filterPrivateHeads(rows, '123456');
    assert.deepEqual(heads.map((row) => row.roleId), ['200001', '200002']);
    assert.equal(heads[0].level, 9);
    assert.equal(selectPrivateRoleId(heads, '', '123456'), '200001');
    assert.equal(selectPrivateRoleId(heads, '200002', '123456'), '200002');
    assert.equal(selectPrivateRoleId(heads, '123456', '123456'), '200001');
    assert.equal(selectPrivateRoleId(heads, '123456789', '123456'), '123456789');
    assert.equal(nextPrivateRoleId(heads, 'missing'), '200001');
    assert.equal(isSystemRoleId('09999'), true);
    assert.equal(isSystemRoleId('10000'), false);
    assert.equal(chatKey(ChatChannel.Private, 200001), '3_200001');
    assert.equal(chatKey(ChatChannel.World, 200001), '2');
});

test('A4 消息 / 招募 / 好友归一化与身份判定', () => {
    assert.equal(isSelfMessage({
        channel: 2,
        id: 1,
        chatId: 1,
        content: '',
        sendTime: 0,
        speaker: { roleId: '100', name: '我', img: '', serverId: 0, selectServerId: 0, level: 0, power: 0, headFrame: 0, lastOfflineTime: 0, titleId: 0 },
    }, '100'), true);
    const recruit = normalizeRecruit({ roleId: '123456', name: '队长', level: 30, power: 8888, sendTime: '20' });
    assert.ok(recruit);
    assert.equal(recruit?.level, 30);
    assert.equal(recruit?.power, 8888);
    assert.equal(isSelfRecruit(recruit!, '123456'), true);
    const sorted = normalizeRecruits([
        { roleId: '200002', sendTime: 20 },
        { roleId: '200001', sendTime: 10 },
    ]);
    assert.deepEqual(sorted.map((row) => row.roleId), ['200001', '200002']);
    assert.equal(formatStageName('', 3), '');
    assert.equal(fallbackStageName(10001), '第1层');
    const friendRole = normalizeFriendAsRole({ friendId: '300001', name: '好友', level: 12 });
    assert.equal(friendRole?.roleId, '300001');
    assert.equal(friendRole?.level, 12);
    assert.equal(normalizeFriends([{ friendId: '300002' }, {}]).length, 1);
});

test('A5 富文本 / 表情 / 艾特与未读计数', () => {
    assert.equal(EMOJI_COUNT, 44);
    assert.equal(emojiTags().length, 44);
    assert.equal(atTag('甲'), '[color=#00ff00]@甲[/color]');
    assert.equal(parseRichText('hi[:0]', (i) => `src_${i}`), "hi<img src='src_0'/>");
    assert.equal(parseRichText('[color=#ff0000]红[/color]', () => ''), '<color=#ff0000>红</color>');
    assert.equal(parseRichText('<b>', () => ''), '＜b>');
    const list: IChatMessage[] = [
        {
            channel: 3, id: 1, chatId: 1, content: 'a', sendTime: 100,
            speaker: { roleId: '1', name: '', img: '', serverId: 0, selectServerId: 0, level: 0, power: 0, headFrame: 0, lastOfflineTime: 0, titleId: 0 },
        },
        {
            channel: 3, id: 2, chatId: 2, content: 'b', sendTime: 200,
            speaker: { roleId: '1', name: '', img: '', serverId: 0, selectServerId: 0, level: 0, power: 0, headFrame: 0, lastOfflineTime: 0, titleId: 0 },
        },
    ];
    assert.equal(hasUnread(list, 150), true);
    assert.equal(hasUnread(list, 250), false);
    assert.equal(unreadCountOf(list, 150), 1);
    assert.equal(unreadCountOf(list, 0), 2);
    assert.equal(unreadCountOf(list, 0, '1'), 0);
    const recent = [{ ...list[0], sendTime: 1760000001 }];
    assert.equal(unreadCountOf(recent, 1760000000000), 1);
    assert.equal(hasUnread(recent, 1760000001000), false);
});

test('A6 时间 / 区服 / 摘要 / 气泡尺寸口径', () => {
    const now = new Date(2026, 11, 22, 15, 30, 0).getTime();
    assert.equal(serverLabelOf(12), '12服');
    assert.equal(serverLabelOf(0), '');
    assert.equal(formatChatTime(0, now), '');
    assert.equal(formatChatTime(new Date(2026, 11, 22, 9, 5).getTime(), now), '09:05');
    assert.equal(formatChatTime(new Date(2026, 11, 21, 20, 0).getTime(), now), '昨天');
    assert.equal(formatChatTime(new Date(2026, 11, 1, 8, 0).getTime(), now), '12/1 08:00');
    assert.equal(formatChatTime(Math.floor(new Date(2026, 11, 22, 9, 5).getTime() / 1000), now), '09:05');
    assert.equal(previewText('[color=#00ff00]@玩家[:1][/color] 你好呀'), '@玩家[表情] 你好呀');
    assert.ok(previewText('一二三四五六七八九十十一十二十三', 10).endsWith('…'));
    assert.equal(chatTextLines('短', 300), 1);
    assert.equal(chatTextLines('一二三四五六七八九十', 44), 10);
    assert.equal(chatTextLines('一\n二', 280), 2);
    assert.equal(chatTextLines('[:0][:1][:2]', 64), 2);
    assert.equal(chatBubbleWidth(''), 120);
    assert.equal(chatBubbleWidth('一'.repeat(40)), 334);
    assert.equal(chatBubbleHeight(1), 68);
    assert.equal(chatBubbleMetrics('一'.repeat(100)).lines, 9);
    const metrics = chatBubbleMetrics('你好世界');
    assert.equal(metrics.width, chatBubbleWidth('你好世界'));
    assert.ok(metrics.rowHeight > metrics.height);
    assert.equal(chatBubbleRowHeight('你好世界'), metrics.rowHeight);
    assert.equal(CHAT_BUBBLE_FONT_SIZE, 24);
});

// ============================================================
// B. 33 张切图资源口径
// ============================================================

const ART_NAMES = Object.freeze(
    Object.values(CHAT_ART).filter((name) => name !== CHAT_ART.emojiPrefix && name !== CHAT_ART.headFrameName),
);
const COMMON_BUTTON_ART = new Set<string>([CHAT_ART.yellowBtn, CHAT_ART.greenBtn]);

test('B1 CHAT_ART 恰好映射 32 张 ASCII 切图，公共面板/标题归 image/common/ui/panel、黄/绿按钮归 image/common/ui/button，其余归 image/chat', () => {
    assert.equal(ART_NAMES.length, 32);
    assert.equal(new Set(ART_NAMES).size, 32);
    for (const name of ART_NAMES) {
        assert.match(name, /^[a-z0-9_]+$/, `${name} 必须为 ASCII`);
        const dir = name === CHAT_ART.panelBg || name === CHAT_ART.headerWood
            ? 'image/common/ui/panel'
            : COMMON_BUTTON_ART.has(name)
                ? 'image/common/ui/button'
                : 'image/chat';
        assert.equal(CHAT_ART_DIRS[name], dir, `${name} 应归属 ${dir}`);
        assert.ok(existsSync(assetPath(`${dir}/${name}.png`)), `缺少 ${dir}/${name}.png`);
        const metaPath = assetPath(`${dir}/${name}.png.meta`);
        const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as {
            uuid: string;
            subMetas: Record<string, { uuid: string; userData: Record<string, unknown> }>;
        };
        const frame = meta.subMetas.f9941;
        assert.ok(frame, `${name}.meta 缺 spriteFrame 子资源`);
        assert.equal(frame.uuid, `${meta.uuid}@f9941`);
    }
    assert.ok(existsSync(assetPath('image/league/img_Touxiang_01.png')), '头像占位图需存在');
});

test('B2 九宫格 18 项 meta 边框全部 > 0，SIMPLE 项边框为 0', () => {
    assert.equal(CHAT_ART_SLICED.size, 18);
    for (const name of ART_NAMES) {
        const dir = CHAT_ART_DIRS[name];
        const metaPath = assetPath(`${dir}/${name}.png.meta`);
        const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as {
            subMetas: Record<string, { userData: Record<string, number> }>;
        };
        const u = meta.subMetas.f9941.userData;
        const borders = [u.borderTop, u.borderBottom, u.borderLeft, u.borderRight];
        if (CHAT_ART_SLICED.has(name)) {
            assert.ok(borders.every((value) => value > 0), `${name} 是 SLICED 但边框未配齐`);
            assert.equal(u.rawWidth < u.borderLeft + u.borderRight + 1, false, `${name} 左右边框超出原图`);
            assert.equal(u.rawHeight < u.borderTop + u.borderBottom + 1, false, `${name} 上下边框超出原图`);
            assert.equal(chatSpriteType(name), COMMON_SPRITE_TYPE.SLICED);
        } else {
            assert.ok(borders.every((value) => value === 0), `${name} 为 SIMPLE 不应带 border`);
            assert.equal(chatSpriteType(name), COMMON_SPRITE_TYPE.SIMPLE);
        }
    }
});

test('B3 表情命名 / 富文本 src / 染色口径', () => {
    assert.equal(emojiArtName(0), 'ct_emoji_0');
    assert.equal(emojiRichSrc(5), 'image/chat/ct_emoji_5/spriteFrame');
    assert.deepEqual(chatTint(false), COMMON_TINT.NORMAL);
    assert.deepEqual(chatTint(true), COMMON_TINT.GRAY);
    assert.equal(CHAT_THEATER_HEAD_ID, '70003');
});

// ============================================================
// C. prefab 结构与几何
// ============================================================

const PREFAB = assetPath('ui/Chat/Chat.prefab');
const ALL = JSON.parse(readFileSync(PREFAB, 'utf8')) as Record<string, any>[];

function compressUuid(uuid: string): string {
    const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const value = parseInt(hex.slice(i, i + 3), 16);
        out += KEYS[value >> 6] + KEYS[value & 63];
    }
    return out;
}

const SCRIPT_FILES: Readonly<Record<string, string>> = {
    ChatPage: 'assets/script/app/chat/ChatPage.ts',
    ChatBubble: 'assets/script/app/chat/ChatBubble.ts',
    ChatRecruitRow: 'assets/script/app/chat/ChatRecruitRow.ts',
    ChatPrivateHead: 'assets/script/app/chat/ChatPrivateHead.ts',
    ChatAtRow: 'assets/script/app/chat/ChatAtRow.ts',
    ChatEmojiItem: 'assets/script/app/chat/ChatEmojiItem.ts',
    FriendTabButton: 'assets/script/app/friend/FriendTabButton.ts',
    PanelHeader: 'assets/script/app/common/PanelHeader.ts',
    VScrollView: 'assets/script/vscrollview/VScrollView.ts',
    CircleAvatar: 'assets/script/engine/CircleAvatar.ts',
};

const CID_OF: Record<string, string> = {};
for (const [name, path] of Object.entries(SCRIPT_FILES)) {
    const meta = JSON.parse(readFileSync(`${path}.meta`, 'utf8')) as { uuid: string };
    CID_OF[name] = compressUuid(meta.uuid);
}

function byId(id: number): Record<string, any> {
    return ALL[id];
}

function compOf(node: Record<string, any>, type: string): Record<string, any> | null {
    for (const ref of node._components ?? []) {
        const comp = byId(ref.__id__);
        if (comp?.__type__ === type) return comp;
    }
    return null;
}

function scriptOf(node: Record<string, any>, name: string): Record<string, any> | null {
    return compOf(node, CID_OF[name]);
}

function nodeOfPath(rootPath: string, sep = '/'): Record<string, any> {
    const parts = rootPath.split(sep);
    let nodeId = 1;
    for (const part of parts) {
        const node = byId(nodeId);
        const child = (node._children ?? []).find((ref: { __id__: number }) => byId(ref.__id__)._name === part);
        assert.ok(child, `找不到节点路径 ${rootPath}（缺 ${part}）`);
        nodeId = child.__id__;
    }
    return byId(nodeId);
}

function idOfPath(rootPath: string): number {
    const parts = rootPath.split('/');
    let nodeId = 1;
    for (const part of parts) {
        const node = byId(nodeId);
        const child = (node._children ?? []).find((ref: { __id__: number }) => byId(ref.__id__)._name === part);
        assert.ok(child, `找不到节点路径 ${rootPath}（缺 ${part}）`);
        nodeId = child.__id__;
    }
    return nodeId;
}

function uiOf(node: Record<string, any>): Record<string, any> {
    const ui = compOf(node, 'cc.UITransform');
    assert.ok(ui, `${node._name} 缺 UITransform`);
    return ui;
}

function namedChildren(node: Record<string, any>): string[] {
    return (node._children ?? []).map((ref: { __id__: number }) => String(byId(ref.__id__)._name));
}

test('C1 根结构：161 节点 / 70 Sprite / 45 Label / 22 Button / 7 Mask / 7 VScrollView，直接子节点有序', () => {
    const count = (type: string): number => ALL.filter((item) => item.__type__ === type).length;
    assert.equal(ALL[0].__type__, 'cc.Prefab');
    assert.equal(count('cc.Node'), 161);
    assert.equal(count('cc.Sprite'), 70);
    assert.equal(count('cc.Label'), 45);
    assert.equal(count('cc.Button'), 22);
    assert.equal(count('cc.Mask'), 7);
    assert.equal(count(CID_OF.VScrollView), 7);
    assert.deepEqual(namedChildren(byId(1)), [
        'PanelBg', 'HeaderFill', 'ContentBg', 'TitleBg', 'Title', 'CloseBtn',
        'RowView', 'ApplyList', 'PrivateList', 'HeadList', 'Empty', 'MessageScrollTrack', 'Mask', 'TabBar',
        'TabDivider', 'TabDividerLower',
        'SilentLabel', 'InputBar', 'PrivateInputBar', 'PrivateFindBar', 'PrivateBackBtn',
        'PlayerMenu', 'EmojiPopup', 'AtPopup',
    ]);
});

test('C2 脚本 cid 全部可解析，旧 ChatPrivateBubble 已从 prefab 移除', () => {
    const expected: Record<string, number> = {
        ChatPage: 1,
        ChatBubble: 2,
        ChatRecruitRow: 1,
        ChatPrivateHead: 1,
        ChatAtRow: 1,
        ChatEmojiItem: 1,
        FriendTabButton: 1,
        PanelHeader: 1,
        VScrollView: 7,
        CircleAvatar: 7,
    };
    for (const [name, amount] of Object.entries(expected)) {
        const hits = ALL.filter((item) => item.__type__ === CID_OF[name]).length;
        assert.equal(hits, amount, `${name} 组件数量不对`);
    }
    assert.equal(existsSync('assets/script/app/chat/ChatPrivateBubble.ts'), false);
    assert.equal(/\bChatPrivateBubble\b/.test(readFileSync(PREFAB, 'utf8')), false);
});

test('C3 换皮贴图 uuid 与 meta 对齐，关闭钮沿用 btn_close_red', () => {
    const frameUuidOf = (name: string): string => {
        const dir = CHAT_ART_DIRS[name] ?? 'image/chat';
        const meta = JSON.parse(readFileSync(assetPath(`${dir}/${name}.png.meta`), 'utf8')) as {
            uuid: string;
        };
        return `${meta.uuid}@f9941`;
    };
    const spriteUuidAt = (path: string): string => {
        const node = nodeOfPath(path);
        const sprite = compOf(node, 'cc.Sprite');
        assert.ok(sprite, `${path} 缺 Sprite`);
        return String(sprite?._spriteFrame?.__uuid__ ?? '');
    };
    assert.equal(spriteUuidAt('PanelBg'), frameUuidOf(CHAT_ART.panelBg));
    assert.equal(compOf(nodeOfPath('ContentBg'), 'cc.Sprite')?._enabled, false);
    assert.equal(spriteUuidAt('ContentBg/RecessBg'), frameUuidOf(CHAT_ART.contentBg));
    assert.equal(spriteUuidAt('TitleBg'), frameUuidOf(CHAT_ART.headerWood));
    assert.equal(spriteUuidAt('CloseBtn'), '25830478-5b3e-489c-81ca-848e1d152794@f9941');
    const closeNode = nodeOfPath('CloseBtn');
    const closeUi = uiOf(closeNode);
    assert.equal(closeUi._contentSize.width, 64);
    assert.equal(closeUi._contentSize.height, 64);
    assert.equal(closeNode._lpos.x, 283);
    assert.equal(closeNode._lpos.y, 452);
    assert.equal(spriteUuidAt('InputBar/SendBtn'), frameUuidOf(CHAT_ART.yellowBtn));
    assert.equal(spriteUuidAt('PrivateInputBar/SendBtn'), frameUuidOf(CHAT_ART.yellowBtn));
    assert.equal(spriteUuidAt('PrivateFindBar/FindBtn'), frameUuidOf(CHAT_ART.yellowBtn));
    assert.equal(spriteUuidAt('PlayerMenu/PrivateBtn'), frameUuidOf(CHAT_ART.yellowBtn));
    assert.equal(spriteUuidAt('ApplyList/content/RowTemplate/JoinBtn'), frameUuidOf(CHAT_ART.greenBtn));
});

test('C4 面板 / 列表 / 输入条 / 弹窗关键几何与效果稿一致', () => {
    const sizeOf = (path: string): { w: number; h: number } => {
        const ui = uiOf(nodeOfPath(path));
        return { w: ui._contentSize.width, h: ui._contentSize.height };
    };
    const posOf = (path: string): { x: number; y: number } => {
        const node = nodeOfPath(path);
        return { x: node._lpos.x, y: node._lpos.y };
    };
    assert.deepEqual(sizeOf('PanelBg'), { w: 624, h: 953 });
    assert.deepEqual(posOf('PanelBg'), { x: 0, y: -5.5 });
    assert.deepEqual(sizeOf('ContentBg'), { w: 578, h: 854 });
    assert.deepEqual(posOf('ContentBg'), { x: 0, y: -30 });
    assert.deepEqual(sizeOf('ContentBg/RecessBg'), { w: 540, h: 632 });
    assert.equal(posOf('ContentBg/RecessBg').y, -2);
    assert.deepEqual(sizeOf('TitleBg'), { w: 420, h: 122 });
    assert.deepEqual(posOf('TitleBg'), { x: 0, y: 464.5 });
    assert.equal(nodeOfPath('TitleBg')._euler.z, 0);
    assert.equal(nodeOfPath('TitleBg')._lrot.z, 0);
    assert.equal(nodeOfPath('HeaderFill')._active, false);
    assert.equal(nodeOfPath('Title')._lpos.y, 462.5);
    assert.equal(nodeOfPath('Title')._euler.z, 0);
    assert.equal(compOf(nodeOfPath('Title'), 'cc.Label')._string, '聊天');
    assert.deepEqual(sizeOf('RowView'), { w: 540, h: 632 });
    assert.deepEqual(sizeOf('ApplyList'), { w: 540, h: 632 });
    assert.deepEqual(sizeOf('PrivateList'), { w: 540, h: 632 });
    assert.deepEqual(sizeOf('HeadList'), { w: 540, h: 632 });
    assert.deepEqual(sizeOf('TabBar'), { w: 540, h: 66 });
    assert.equal(posOf('InputBar').y, -402);
    assert.equal(posOf('PrivateInputBar').y, -402);
    assert.equal(posOf('PrivateFindBar').y, -402);
    assert.deepEqual(sizeOf('PlayerMenu'), { w: 168, h: 216 });
    assert.deepEqual(sizeOf('EmojiPopup'), { w: 540, h: 266 });
    assert.deepEqual(sizeOf('AtPopup'), { w: 540, h: 266 });
    assert.equal(nodeOfPath('EmojiPopup')._lpos.y, -213);
    assert.deepEqual(namedChildren(nodeOfPath('EmojiPopup')), ['Tail', 'EmojiBg', 'EmojiList', 'ScrollTrack']);
    assert.deepEqual(namedChildren(nodeOfPath('AtPopup')), ['Tail', 'AtBg', 'RoleList']);
    assert.deepEqual(sizeOf('MessageScrollTrack'), { w: 11, h: 602 });
    assert.deepEqual(sizeOf('EmojiPopup/ScrollTrack'), { w: 11, h: 204 });
    assert.deepEqual(sizeOf('PrivateInputBar/InputBg'), { w: 334, h: 58 });
    const emojiVs = compOf(nodeOfPath('EmojiPopup/EmojiList'), CID_OF.VScrollView);
    assert.equal(emojiVs?.gridCount, 7);
    const atVs = compOf(nodeOfPath('AtPopup/RoleList'), CID_OF.VScrollView);
    assert.equal(atVs?.gridCount, 2);
});

test('C5 页签 / 气泡 / 招募卡 / 联系人模板结构与脚本绑定齐全', () => {
    assert.deepEqual(namedChildren(nodeOfPath('TabBar/content/RowTemplate')), ['Label', 'Badge']);
    const tabScript = scriptOf(nodeOfPath('TabBar/content/RowTemplate'), 'FriendTabButton');
    assert.ok(tabScript);
    assert.ok(tabScript?.badgeRoot, 'FriendTabButton 缺 badgeRoot 绑定');
    assert.ok(tabScript?.badgeLabel, 'FriendTabButton 缺 badgeLabel 绑定');

    const bubblePaths = ['RowView/content/RowTemplate', 'PrivateList/content/RowTemplate'];
    const bubbleProps = [
        'leftGroup', 'leftHeadNode', 'leftNameNode', 'leftHead', 'leftFrame', 'leftLevelRoot',
        'leftLevelLabel', 'leftServerTag', 'leftServerLabel', 'leftName', 'leftTime', 'leftBg', 'leftMsg',
        'rightGroup', 'rightHead', 'rightFrame', 'rightLevelRoot', 'rightLevelLabel', 'rightName',
        'rightTime', 'rightBg', 'rightMsg',
    ];
    for (const path of bubblePaths) {
        const script = scriptOf(nodeOfPath(path), 'ChatBubble');
        assert.ok(script, `${path} 缺 ChatBubble`);
        for (const prop of bubbleProps) {
            assert.ok(script?.[prop] && typeof script[prop].__id__ === 'number', `${path} 缺 ${prop}`);
        }
        assert.deepEqual(namedChildren(nodeOfPath(`${path}/Left`)), ['Head', 'ServerTag', 'Name', 'Time', 'Bg', 'Msg']);
        assert.deepEqual(namedChildren(nodeOfPath(`${path}/Right`)), ['Head', 'Name', 'Time', 'Bg', 'Msg']);
        assert.equal(nodeOfPath(`${path}/Left/Head`)._lpos.y, 1);
        assert.equal(nodeOfPath(`${path}/Left/ServerTag`)._lpos.y, 46);
        assert.equal(nodeOfPath(`${path}/Left/Bg`)._lpos.y, -33);
        assert.equal(uiOf(nodeOfPath(`${path}/Left/Bg`))._contentSize.height, 96);
        const leftMsg = nodeOfPath(`${path}/Left/Msg`);
        assert.equal(leftMsg._lpos.x, -118);
        assert.equal(leftMsg._lpos.y, 1);
        assert.equal(compOf(leftMsg, 'cc.RichText')._maxWidth, 256);
        const rightMsg = nodeOfPath(`${path}/Right/Msg`);
        assert.equal(rightMsg._lpos.x, -107);
        assert.equal(rightMsg._lpos.y, 1);
        assert.equal(compOf(rightMsg, 'cc.RichText')._maxWidth, 216);
    }

    const recruitScript = scriptOf(nodeOfPath('ApplyList/content/RowTemplate'), 'ChatRecruitRow');
    assert.ok(recruitScript);
    for (const prop of [
        'background', 'headNode', 'headIcon', 'headFrame', 'levelRoot', 'levelLabel', 'nameLabel',
        'tagNode', 'tagLabel', 'timeLabel', 'stageLabel', 'powerLabel', 'joinButton', 'joinLabel',
    ]) {
        assert.ok(recruitScript?.[prop] && typeof recruitScript[prop].__id__ === 'number', `ChatRecruitRow 缺 ${prop}`);
    }
    assert.equal(recruitScript?.infoGroup, undefined);
    assert.equal(recruitScript?.declareLabel, undefined);
    assert.deepEqual(namedChildren(nodeOfPath('ApplyList/content/RowTemplate')), [
        'CardBorder', 'Bg', 'Head', 'Name', 'Tag', 'Time', 'Stage', 'Power', 'JoinBtn',
    ]);
    assert.equal(compOf(nodeOfPath('ApplyList/content/RowTemplate/JoinBtn/Label'), 'cc.Label')._string, '加入');

    const headScript = scriptOf(nodeOfPath('HeadList/content/RowTemplate'), 'ChatPrivateHead');
    assert.ok(headScript);
    for (const prop of [
        'background', 'headIcon', 'headFrame', 'levelRoot', 'levelLabel', 'nameLabel',
        'timeLabel', 'lastMsgLabel', 'onlineDot', 'unreadNode', 'unreadLabel',
    ]) {
        assert.ok(headScript?.[prop] && typeof headScript[prop].__id__ === 'number', `ChatPrivateHead 缺 ${prop}`);
    }
    assert.equal(headScript?.removeButton, undefined);
    assert.deepEqual(namedChildren(nodeOfPath('HeadList/content/RowTemplate')), ['CardBorder', 'Bg', 'Head', 'Name', 'Time', 'LastMsg', 'Unread']);
    assert.equal(nodeOfPath('HeadList/content/RowTemplate/Unread')._active, false);

    const atScript = scriptOf(nodeOfPath('AtPopup/RoleList/content/RowTemplate'), 'ChatAtRow');
    assert.ok(atScript);
    for (const prop of ['background', 'headIcon', 'nameLabel', 'serverLabel']) {
        assert.ok(atScript?.[prop] && typeof atScript[prop].__id__ === 'number', `ChatAtRow 缺 ${prop}`);
    }
    assert.deepEqual(namedChildren(nodeOfPath('AtPopup/RoleList/content/RowTemplate')), ['Bg', 'Head', 'Name', 'Server']);
});

test('C6 ChatPage 属性全部非空，Mask 在输入区与菜单之下，动态高度开启', () => {
    const page = scriptOf(byId(1), 'ChatPage');
    assert.ok(page);
    const props = [
        'header', 'tabList', 'rowList', 'applyList', 'privateList', 'headList', 'emojiList', 'roleList',
        'emptyLabel', 'silentLabel', 'inputBar', 'inputBox', 'emojiButton', 'sendButton', 'atButton',
        'privateInputBar', 'privateInputBox', 'privateEmojiButton', 'privateSendButton', 'privateFindBar',
        'privateFindButton', 'privateBackButton', 'playerMenu', 'playerPrivateButton', 'playerAddFriendButton',
        'playerProfileButton', 'maskButton', 'emojiPopup', 'atPopup',
        'messageScrollTrack', 'messageScrollThumb', 'emojiScrollTrack', 'emojiScrollThumb',
    ];
    assert.equal(props.length, 33);
    for (const prop of props) {
        assert.ok(page?.[prop] && typeof page[prop].__id__ === 'number', `ChatPage 缺 ${prop}`);
        assert.ok(byId(page[prop].__id__), `ChatPage.${prop} 指向不存在的对象`);
    }
    assert.equal(page?.bottomBg, undefined);
    assert.equal(page?.privateBottomBg, undefined);
    const order = namedChildren(byId(1));
    assert.ok(order.indexOf('Mask') < order.indexOf('PlayerMenu'), 'Mask 必须在 PlayerMenu 之下');
    assert.ok(order.indexOf('Mask') < order.indexOf('InputBar'), '表情打开时输入条需保持可交互');
    assert.ok(order.indexOf('PlayerMenu') < order.indexOf('EmojiPopup'));
    const header = scriptOf(nodeOfPath('TitleBg'), 'PanelHeader');
    assert.ok(header?.titleLabel && header?.closeButton, 'TitleBg 上 PanelHeader 绑定不完整');
    for (const path of ['RowView', 'PrivateList']) {
        const vs = compOf(nodeOfPath(path), CID_OF.VScrollView);
        assert.equal(vs?.useDynamicSize, true, `${path} 必须开启动态高度`);
    }
    assert.equal(nodeOfPath('HeadList/content/RowTemplate')._active, true);
    assert.equal(nodeOfPath('SilentLabel')._active, true);
    assert.equal(nodeOfPath('InputBar')._active, false);
    assert.equal(nodeOfPath('PrivateInputBar')._active, false);
    assert.equal(nodeOfPath('PrivateFindBar')._active, false);
    assert.equal(nodeOfPath('PrivateBackBtn')._active, false);
    assert.equal(nodeOfPath('PlayerMenu')._active, false);
    assert.equal(nodeOfPath('Mask')._active, false);
    assert.equal(nodeOfPath('EmojiPopup')._active, false);
    assert.equal(nodeOfPath('AtPopup')._active, false);
});

// ============================================================
// D. 数据与交互源码接线
// ============================================================

const read = (rel: string): string => readFileSync(rel, 'utf8');

test('D1 聊天模块不直连 resources.load / 硬编码 image 路径，资源统一走 ChatArt + loadArt', () => {
    const files = ['ChatArt.ts', 'ChatPage.ts', 'ChatBubble.ts', 'ChatRecruitRow.ts', 'ChatPrivateHead.ts', 'ChatAtRow.ts'];
    for (const file of files) {
        const src = read(`assets/script/app/chat/${file}`);
        assert.equal(/resources\.load\(/.test(src), false, `${file} 禁止直调 resources.load`);
        assert.equal(/['"`]image\//.test(src), false, `${file} 禁止硬编码 image 路径`);
    }
    const page = read('assets/script/app/chat/ChatPage.ts');
    assert.match(page, /loadArt\(CHAT_ART\.tabOn, CHAT_ART_ROOT\)/);
    assert.match(page, /loadArt\(CHAT_ART\.avatarBlue, CHAT_ART_ROOT\)/);
    assert.match(page, /loadArt\(CHAT_ART\.emojiBtnOff, CHAT_ART_ROOT\)/);
    assert.match(page, /loadArt\(CHAT_ART\.dotOnline, CHAT_ART_ROOT\)/);
    assert.equal(/ChatPrivateBubble/.test(page), false);
});

test('D2 ChatPage 七个 renderItemFn 只在 onInit 绑定一次，异步后统一用 revision/alive 守卫', () => {
    const page = read('assets/script/app/chat/ChatPage.ts');
    const binds = page.match(/renderItemFn\s*=/g) ?? [];
    assert.equal(binds.length, 7);
    const onInit = page.slice(page.indexOf('protected onInit'), page.indexOf('protected async onOpen'));
    assert.equal((onInit.match(/renderItemFn\s*=/g) ?? []).length, 7);
    assert.match(page, /if \(!this\.alive \|\| revision !== this\.revision\) return;/);
    assert.equal(/nextPopupFrame\(/.test(page), false);
    assert.match(page, /this\.rowList\.useDynamicSize = true/);
    assert.match(page, /this\.privateList\.useDynamicSize = true/);
    assert.match(page, /chatBubbleRowHeight\(/);
});

test('D3 私聊列表 / 会话态 / 找好友 / 返回 / 未读摘要接线', () => {
    const page = read('assets/script/app/chat/ChatPage.ts');
    assert.match(page, /this\.privateChatting/);
    assert.match(page, /privateFindButton/);
    assert.match(page, /privateBackButton/);
    assert.match(page, /PopupManager\.inst\.openAsync\(FriendPage\)/);
    assert.match(page, /buildPrivateSummaries\(/);
    assert.match(page, /startPrivatePrefetch\(/);
    assert.match(page, /this\.repo\.messagesOf\(ChatChannel\.Private, id\)/);
    assert.match(page, /this\.repo\.markRead\(this\.privateRoleId\)/);
    assert.match(page, /unreadCountOf\(/);
    assert.equal(/this\.repo\.delTarget\(/.test(page), false, '列表页不再提供删除入口，delTarget 不应在 ChatPage 调用');
});

test('D4 玩家菜单三项操作接线（私聊 / 加好友 / 查看资料）', () => {
    const page = read('assets/script/app/chat/ChatPage.ts');
    assert.match(page, /playerPrivateButton/);
    assert.match(page, /playerAddFriendButton/);
    assert.match(page, /playerProfileButton/);
    assert.match(page, /friendRepository\.apply\(target\.roleId, this\)/);
    assert.match(page, /PopupManager\.inst\.openAsync\(PlayerInfoOtherPage, \{ userData \}\)/);
    assert.match(page, /bubble\.onPlayer = \(roleId, serverId, anchor\) => this\.openPlayerMenu\(/);
    assert.match(page, /row\.onHead = \(\) => this\.openPlayerMenu\(/);
    assert.equal(/playerInfoUnavailable/.test(page), false);
    assert.equal(/playerInfoUnavailable/.test(read('assets/script/app/chat/ChatTexts.ts')), false);
});

test('D5 招募卡 / 气泡 / 联系人组件按新结构渲染', () => {
    const recruit = read('assets/script/app/chat/ChatRecruitRow.ts');
    assert.match(recruit, /tagText/);
    assert.match(recruit, /levelRoot/);
    assert.match(recruit, /headFrame/);
    assert.match(recruit, /timeLabel/);
    assert.equal(/SelfLayout/.test(recruit), false);
    assert.equal(/declareLabel/.test(recruit), false);

    const bubble = read('assets/script/app/chat/ChatBubble.ts');
    assert.match(bubble, /chatBubbleMetrics\(/);
    assert.match(bubble, /leftServerTag\.active = serverText\.length > 0/);
    assert.match(bubble, /onPlayer:/);
    assert.match(bubble, /Button\.EventType\.CLICK/);

    const head = read('assets/script/app/chat/ChatPrivateHead.ts');
    assert.match(head, /view\.unread/);
    assert.match(head, /view\.lastMsg/);
    assert.match(head, /onlineDot\.spriteFrame/);
    assert.equal(/removeButton/.test(head), false);

    const tab = read('assets/script/app/friend/FriendTabButton.ts');
    assert.match(tab, /badgeRoot/);
    assert.match(tab, /badge = ''/);
    assert.match(tab, /badgeLabel/);

    const repo = read('assets/script/app/chat/ChatRepository.ts');
    assert.match(repo, /messagesOf\(channel: number, id: number\)/);
});

// ============================================================
// E. 文案表
// ============================================================

test('E1 改版文案表与占位格式化', () => {
    assert.equal(CHAT_TEXTS.title, '聊天');
    assert.equal(CHAT_TEXTS.empty, '暂无聊天');
    assert.equal(CHAT_TEXTS.inputPrompt, '点击输入聊天内容');
    assert.equal(CHAT_TEXTS.joinTeam, '加入');
    assert.equal(CHAT_TEXTS.published, '已发布');
    assert.equal(CHAT_TEXTS.recruitTag, '组队副本');
    assert.equal(CHAT_TEXTS.privateListPrompt, '点击好友进入私聊');
    assert.equal(CHAT_TEXTS.findFriend, '找好友');
    assert.equal(CHAT_TEXTS.privateBack, '返回');
    assert.equal(CHAT_TEXTS.playerPrivate, '私聊');
    assert.equal(CHAT_TEXTS.playerAddFriend, '加好友');
    assert.equal(CHAT_TEXTS.playerProfile, '查看资料');
    assert.equal(CHAT_TEXTS.friendApplyOk, '好友申请已发送');
    assert.match(CHAT_TEXTS.sensitiveCheckUnavailable, /Demo3\.8/);
    assert.match(CHAT_TEXTS.joinUnavailable, /战前属性/);
    assert.equal(formatText(CHAT_TEXTS.powerTemplate, 12345), '战力：12345');
    assert.equal(channelTitle(ChatChannel.Recruit), '招募');
    assert.equal(channelTitle(ChatChannel.Theater), '战区');
    assert.equal(channelTitle(ChatChannel.World), '世界');
    assert.equal(channelTitle(ChatChannel.Private), '私聊');
    assert.equal(channelTitle(ChatChannel.Union), '联盟');
    assert.equal(channelTitle(99), '');
});



