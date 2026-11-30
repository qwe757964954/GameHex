/**
 * 「好友」模块里由代码写进控件的文案 —— 改文案只动这一个文件。来源是老端 FGUI 的
 * `Button title` / `text` 字面量与语言表键。
 *
 * prefab 上静态的那部分（三个弹窗标题、搜索框 prompt、行内「私聊」按钮文案）留在 prefab，
 * 这里不再抄一份：代码不消费的常量改了也不会生效，只会误导。
 *
 * 占位统一用 `{0}`，由 `formatText` 替换（不引老端带框架依赖的 `StringUtil`）。
 */

import { formatPlaceholders } from '../../core/text/Placeholder';

/** `{0}` / `{1}` 顺序替换；缺参保留原样（便于一眼看出漏传）。 */
export function formatText(template: string, ...args: readonly (string | number)[]): string {
    return formatPlaceholders(template, args, { missing: 'keep', nullish: 'keep' });
}

/**
 * 行文案包 —— `FriendTable.IFriendRowTexts` 需要的 9 条。
 *
 * 不写成 `: IFriendRowTexts`：那会让本文件 import `FriendTable`，依赖方向就成了「文案 → 判定」，
 * 而 `FriendTable` 刻意不引 `FriendTexts` 正是为了保住这条单向边。
 */
export const FRIEND_ROW_TEXTS = {
    /** 未赠送过 → 可点。 */
    gift: '赠送',
    /** 已赠送 → 置灰（老端 `GIFT_BTN_1`）。 */
    gifted: '已赠送',
    /** 未申请过 → 可点（老端 `APPLY_BTN`）。 */
    apply: '申请',
    /** 已申请 → 置灰。 */
    applied: '已申请',
    /** 黑名单行。 */
    remove: '移除',
    /** 领取体力弹窗的行主按钮。 */
    take: '领取',
    /** 战力前缀（老端 `COMBAT_POWER_TEXT`）。 */
    powerPrefix: '战力：',
    /** 在线标（`ONLINE_TEXT`）。 */
    online: '在线',
    /** 领取行的体力数（老端 `GIFT_NUM`）。 */
    endNumTemplate: '体力数:{0}',
} as const;

/** 「好友」模块界面、按钮、模板与提示文案的唯一出口。 */
export const FRIEND_TEXTS = {
    /** 三个页签的标题（顺序 = `FRIEND_TAB_KEYS` 的顺序）。 */
    tabLabels: ['好友列表', '添加好友', '黑名单'] as readonly string[],
    /** 主容器与子弹窗的按钮文案。 */
    buttons: {
        removeMode: '管理',
        removeModeBack: '返回',
        sendOneKey: '一键赠送',
        getEnd: '领取体力',
        refresh: '换一批',
        applyList: '好友申请',
        removeOneKey: '一键删除',
        search: '搜索',
        refuseOneKey: '一键拒绝',
        agreeOneKey: '一键同意',
        getEndOneKey: '一键领取',
    },
    applyEmpty: '暂无申请',
    /** 计数与次数模板。 */
    templates: {
        friendCount: '{0}/{1}',
        blackCount: '{0}/{1}',
        sendTimes: '{0} 次',
        getEndTimes: '今日还可领取{0}次',
        removeSelect: '已选择 {0} 人',
        tagCount: '{0} 人',
    },
    /** v2 区块标签行的标题。 */
    tags: {
        list: '好友列表',
        add: '推荐好友',
        black: '黑名单',
        remove: '批量删除',
    },
    /** 顶部提示与请求结果提示。 */
    tips: {
        sendMax: '今日赠送次数已用完',
        getMax: '今日领取次数已用完',
        cantSearchSelf: '不能搜索自己',
        notFriend: '还不是好友，无法私聊',
        /** 私聊点不动时的提示（Demo3.8 无聊天模块）。 */
        chatMissing: '聊天功能暂未开放',
        searchEmpty: '请输入玩家名称或ID',
        applyOk: '申请成功',
        agreeOk: '添加成功',
        refuseOk: '拒绝成功',
        deleteOk: '删除成功',
        removeBlackOk: '移出黑名单成功',
        sendOk: '赠送成功',
        getOk: '领取成功',
        agreeOneKeyOk: '已同意全部申请',
        refuseOneKeyOk: '已拒绝全部申请',
        refreshEmpty: '暂时没有推荐的好友',
        requestFailed: '操作失败，请稍后再试',
        offline: '网络未连接，操作未生效',
    },
} as const;
