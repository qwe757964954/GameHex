export const CHAT_TITLE: readonly string[] = Object.freeze([
    '招募',
    '战区',
    '世界',
    '私聊',
    '联盟',
]);

export const CHAT_TEXTS = {
    title: '聊天',
    inputPrompt: '点击输入聊天内容',
    send: '发送',
    empty: '暂无聊天',
    recruitSilent: '该频道不可发言',
    joinTeam: '点击加入',
    powerTemplate: '战力：{0}',

    sensitiveWord: '输入内容包含敏感词',
    cannotJoinSelf: '不能加入自己的队伍',
    cannotJoinInBattle: '战斗状态下不能加入队伍',
    noPointAtMe: '该玩家不可查看',

    sensitiveCheckUnavailable: '（Demo3.8 无 SDK 层，敏感词校验未接入）',
    joinUnavailable: '战前属性尚未接入，暂不能加入队伍',
    lineupMissing: '请先选择出战方案',
    joinOk: '已加入队伍',
    joinFailed: '加入队伍失败',
    playerInfoUnavailable: '玩家资料界面尚未接入',
    emptyInput: '请输入内容',
    sendOk: '发送成功',
    offline: '当前未连接服务器',
    requestFailed: '请求失败，请稍后重试',
    deleteOk: '已删除',
} as const;

import { formatPlaceholders } from '../../core/text/Placeholder';

export function formatText(template: string, ...args: (string | number)[]): string {
    return formatPlaceholders(template, args, { missing: 'empty', nullish: 'string' });
}

export function channelTitle(channel: number): string {
    return CHAT_TITLE[channel] ?? '';
}
