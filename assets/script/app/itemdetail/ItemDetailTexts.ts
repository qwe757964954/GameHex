import { formatPlaceholders } from '../../core/text/Placeholder';

export const ITEM_DETAIL_TEXTS = {
    qualityLabel: '品质:',
    countLabel: '数量:',
    descTitle: '道具说明',
    contentTitle: '内容',
    accessTitle: '获取途径',
    goBtn: '前往',
    goBtn1: '前往',
    composBtn: '合成',
    unknownName: '未知物品',
    noDesc: '暂无描述',
    noAccess: '暂无获取途径',
    composNotWired: '合成未接入',

    infoTypeLine: '类型：{0}',
    infoQualityLine: '品质：{0}',
} as const;

export function formatText(template: string, ...args: readonly (string | number)[]): string {
    return formatPlaceholders(template, args, { missing: 'keep', nullish: 'string' });
}
