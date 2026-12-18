import { _decorator, Node } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PanelHeader } from './PanelHeader';

const { ccclass, property } = _decorator;

export interface ICommonDialogOptions {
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
        this.header.bindClose(this.handleHeaderClose);
    }

    private readonly handleHeaderClose = (): void => {
        this.closeByButton();
    };

    protected onOpen(userData?: ICommonDialogOptions): void {
        if (userData?.title) this.header.setTitle(userData.title);
    }

    setTitle(title: string): void {
        this.header.setTitle(title);
    }
}
