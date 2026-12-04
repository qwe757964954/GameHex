/**
 * CommonDialog — 通用弹窗外壳（`ui/common/CommonDialog`）
 * ------------------------------------------------------------------
 * 提供「背景 + 木牌标题 + 右上角关闭按钮 + 内容插槽」四件套，
 * 标题与关闭钮由公共件 `PanelHeader` 统一管理，生命周期与「点空白关闭」全部由 PopupBase 负责：
 *
 *   1. `CommonDialog.open({ userData: { title: '宝箱详情' } })`
 *   2. 把业务内容挂到 `contentRoot` 下（或直接继承本类）
 *
 * 尺寸约定（预制体已配好，改尺寸只动 Panel 一个节点）：
 *   · Root 四边 Widget —— 铺满任意分辨率；
 *   · Panel 水平/垂直居中 Widget —— 永远居中，尺寸可自由调整；
 *   · Content 四边 Widget —— Panel 改多大，内容区自动跟随。
 */

import { _decorator, Node } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PanelHeader } from './PanelHeader';

const { ccclass, property } = _decorator;

/** CommonDialog 的 userData 结构。 */
export interface ICommonDialogOptions {
    /** 标题文案；缺省时保留预制体上的默认文案 */
    title?: string;
}

@ccclass('CommonDialog')
export class CommonDialog extends PopupBase {
    static prefabPath = 'ui/common/CommonDialog';

    @property({ group: '外壳', tooltip: '公共标题栏：标题文字 + 关闭按钮（ui/common/PanelHeader）' })
    header: PanelHeader = null!;

    @property({ group: '外壳', tooltip: '内容插槽：业务内容挂到这个节点下' })
    contentRoot: Node = null!;

    protected onInit(): void {
        this.header.bindClose(() => this.closeByButton());
    }

    protected onOpen(userData?: ICommonDialogOptions): void {
        if (userData?.title) this.header.setTitle(userData.title);
    }

    /** 打开后修改标题（初始化时用 `userData.title` 即可）。 */
    setTitle(title: string): void {
        this.header.setTitle(title);
    }
}
