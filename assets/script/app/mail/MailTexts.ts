import { formatPlaceholders } from '../../core/text/Placeholder';

export function formatText(template: string, ...args: readonly (string | number)[]): string {
    return formatPlaceholders(template, args, { missing: 'keep', nullish: 'keep' });
}

export const MAIL_TEXTS = {
    title: '邮件',
    detailTitle: '邮件详情',
    bannerTitle: '收件箱',
    sections: {
        list: '邮件列表',
        attach: '邮件附件',
    },
    sender: '发件人：系统管理员',
    buttons: {
        deleteOneKey: '一键删除',
        takeOneKey: '一键领取',
        take: '领取',
        delete: '删除',
        view: '查看',
    },
    templates: {
        bannerSub: '共{0}封 · {1}封可领取',
        unread: '未读 {0}',
        autoDelete: '超过{0}天未领取或未领取总数超出{1}的将会自动删除',
        rowStatus: '{0} · {1}',
        remainingDays: '剩余{0}天',
        taken: '已领取',
        remainDetail: '剩余 {0}天{1}小时',
    },
    empty: '邮箱内没有任何信件',
    time: {
        days: '{0}天前',
        hours: '{0}小时前',
        minutes: '{0}分钟前',
        justNow: '刚刚',
    },
    deleteConfirm: {
        content: '确定要删除已读邮件吗？',
        ok: '确定',
        cancel: '取消',
    },
    tips: {
        noDeletable: '没有可删除的邮件',
        takeNone: '没有可领取的邮件',
        takeOk: '领取成功',
        deleteOk: '删除成功',
        requestFailed: '操作失败，请稍后再试',
        offline: '网络未连接，操作未生效',
    },
} as const;