import { formatPlaceholders } from '../../core/text/Placeholder';

export function formatText(template: string, ...args: readonly (string | number)[]): string {
    return formatPlaceholders(template, args, { missing: 'keep', nullish: 'keep' });
}

export const FRIEND_ROW_TEXTS = {
    gift: '赠体力',
    gifted: '已赠送',
    apply: '申请',
    applied: '已申请',
    remove: '移出',
    take: '领取',
    claim: '领体力',
    blocked: '已屏蔽',
    powerPrefix: '战力：',
    powerInline: '战力 ',
    online: '在线',
    offlineAgoTemplate: '{0}前',
    endNumTemplate: '体力数:{0}',
} as const;

export const FRIEND_TEXTS = {
    tabLabels: ['好友列表', '添加好友', '黑名单'] as readonly string[],
    buttons: {
        removeMode: '管理',
        removeModeBack: '返回',
        sendOneKey: '一键赠送',
        getEnd: '一键领取',
        refresh: '换一批',
        applyList: '好友申请',
        removeOneKey: '一键删除',
        search: '搜索',
        refuseOneKey: '一键拒绝',
        agreeOneKey: '一键同意',
        getEndOneKey: '一键领取',
    },
    applyEmpty: '暂无申请',
    templates: {
        pendingApplications: '待处理申请 {0}人',
        friendCapacity: '好友位 {0}/{1}',
        friendCount: '{0}/{1}',
        blackCount: '{0}/{1}',
        sendTimes: '{0}次',
        getEndTimes: '今日还可领取{0}次',
        removeSelect: '已选择 {0} 人',
        tagCount: '（{0}人）',
    },
    tags: {
        add: '推荐好友',
    },
    tips: {
        sendMax: '今日赠送次数已用完',
        getMax: '今日领取次数已用完',
        cantSearchSelf: '不能搜索自己',
        notFriend: '还不是好友，无法私聊',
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
