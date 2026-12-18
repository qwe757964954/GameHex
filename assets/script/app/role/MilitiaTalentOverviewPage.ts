import { _decorator } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { militiaRepository } from './MilitiaRepository';
import { MilitiaAttrItem } from './MilitiaAttrItem';
import { ROLE_TEXTS } from './RoleTexts';

const { ccclass, property } = _decorator;

@ccclass('MilitiaTalentOverviewPage')
export class MilitiaTalentOverviewPage extends PopupBase {
    static prefabPath = 'ui/Role/MilitiaTalentOverview';

    @property({ type: VirtualScrollView, tooltip: '属性聚合列表' })
    private attrList: VirtualScrollView = null!;

    @property({ type: VirtualScrollView, tooltip: '已解锁描述列表' })
    private descList: VirtualScrollView = null!;

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    private header: PanelHeader = null!;

    private attrs: string[] = [];
    private descs: string[] = [];

    protected onInit(): void {
        this.attrList.renderItemFn = (node, index) => node.getComponent(MilitiaAttrItem).render(this.attrs[index]);
        this.descList.renderItemFn = (node, index) => node.getComponent(MilitiaAttrItem).render(this.descs[index]);
        this.header.bindClose(() => this.closeByButton());
    }

    protected onOpen(): void {
        void this.refresh();
    }

    private async refresh(): Promise<void> {
        const context = this.popupOpenContext;
        await militiaRepository.loadTables();
        if (!this.isValid || !context || context.cancelled) return;

        const { attrs, descs } = militiaRepository.overview();
        this.attrs = attrs.length || descs.length ? attrs : [ROLE_TEXTS.talentEmpty];
        this.descs = descs;
        this.attrList.setTotalCount(this.attrs.length);
        this.descList.setTotalCount(this.descs.length);
        this.attrList.scrollToTop(false);
        this.descList.scrollToTop(false);
    }
}
