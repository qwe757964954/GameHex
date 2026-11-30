/**
 * 「邮件」模块的全部文案 —— **改文案只动这一个文件**。
 *
 * 来源（逐条可回溯）：
 * · FGUI `邮件/组件/组件_邮件_主界面.xml`：`Button title`「一键删除」「一键领取」、
 * `文本_无邮件提示`「邮箱内没有任何信件」、`文本_自动删除提示`（带 `vars="true"` 占位）
 * · FGUI `邮件/组件/组件_邮件_邮件内容.xml`：`Button title`（`gearText` 的两页「领取」「删除」）
 * · FGUI `邮件/组件/组件_邮件_主界面Item.xml`：`状态`（`gearText` 的「已领取」/ default「已读」）
 * · 老端 `LayerMail.ts` 的 `FW.showTip(FW.G_W("MAIL_NO_DELETABLE"))` 与 `PanelDialog` 配置
 *
 * 占位符统一用 `{0}` 形式（不用老端的 `StringUtil.format` 的 `%s`），
 * 由 `formatText` 替换 —— 与本模块其余文案同一口径。
 */

import { formatPlaceholders } from '../../core/text/Placeholder';

/** `{0}` / `{1}` 顺序替换；缺参保留原样（便于一眼看出漏传）。 */
export function formatText(template: string, ...args: readonly (string | number)[]): string {
    return formatPlaceholders(template, args, { missing: 'keep', nullish: 'keep' });
}

/** 「邮件」模块全部界面、按钮、模板、确认与提示文案的唯一出口。 */
export const MAIL_TEXTS = {
    /** 主弹窗与详情弹窗标题（老端都是 `FW.G_W("MAIL_TITLE")`）。 */
    title: '邮件',
    detailTitle: '邮件',
    /** 主界面与详情页按钮文案。 */
    buttons: {
        deleteOneKey: '一键删除',
        takeOneKey: '一键领取',
        take: '领取',
        delete: '删除',
    },
    /** 收件箱计数与自动删除提示模板。 */
    templates: {
        bannerSub: '共 {0} 封 · {1} 封可领取',
        tagCount: '共 {0} 封',
        unread: '未读 {0}',
        autoDelete: '超过{0}天未领取或未领取总数超出{1}的将会自动删除',
    },
    /** 空态（FGUI `文本_无邮件提示` 原值）。 */
    empty: '邮箱内没有任何信件',
    /** 行内状态文本（FGUI `状态` 的 `gearText`）。 */
    state: {
        read: '已读',
        taken: '已领取',
    },
    /** 时间文案（老端 `TimeUtil.timeSec2HMSStr15` 的四档）。 */
    time: {
        days: '{0}天前',
        hours: '{0}小时前',
        minutes: '{0}分钟前',
        justNow: '刚刚',
    },
    /** 一键删除的二次确认（老端 `LayerMail` 里硬编码的 `DialogConfig`）。 */
    deleteConfirm: {
        content: '确定要删除已读邮件吗？',
        ok: '确定',
        cancel: '取消',
    },
    /** 提示（老端 `FW.showTip` 的对应键）。 */
    tips: {
        noDeletable: '没有可删除的邮件',
        takeNone: '没有可领取的邮件',
        takeOk: '领取成功',
        deleteOk: '删除成功',
        requestFailed: '操作失败，请稍后再试',
        offline: '网络未连接，操作未生效',
    },
} as const;
