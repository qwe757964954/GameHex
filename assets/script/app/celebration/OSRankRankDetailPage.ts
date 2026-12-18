import { _decorator, Label, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { Toast } from '../common/Toast';
import { OSDetailRow } from './OSDetailRow';
import { CL_NOT_IN_RANK, celebrationRepository, celebrationSelfRoleId, type ICelebrationRankEntry } from './CelebrationRepository';
import { CL_TEXTS } from './CelebrationTexts';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

const CL_DETAIL_SHOW_NUM = 50;

export interface IOsRankDetailParams {
    readonly rankType?: number;
    readonly rankKey?: string;
}

const CL_EMPTY_RANK_ENTRY: ICelebrationRankEntry = {
    rank: CL_NOT_IN_RANK,
    roleName: '',
    power: 0,
    usedSkinResId: 0,
};

@ccclass('OSRankRankDetailPage')
export class OSRankRankDetailPage extends PopupBase {
    static prefabPath = 'ui/Celebration/OSRankRankDetail';

    @property({ type: VirtualScrollView, tooltip: 'List：排行列表（FGUI list，item = OSRankDetailRow）' })
    list: VirtualScrollView = null!;

    @property({ type: OSDetailRow, tooltip: 'HeroRow：自己那一行（FGUI heroItem，不在列表里，见文件头）' })
    heroRow: OSDetailRow = null!;

    @property({ type: Label, tooltip: 'ColPower：表头第三格（FGUI lab_key，运行时被 rankKey 覆盖）' })
    colPower: Label = null!;

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    private _rows: readonly ICelebrationRankEntry[] = [];

    private _openSeq = 0;

    protected onInit(): void {
        this.header.bindClose(() => this._onClose());
        this.list.renderItemFn = this._renderRow;
    }

    protected async onOpen(userData?: IOsRankDetailParams): Promise<void> {
        const seq = ++this._openSeq;
        const rankType = Number(userData?.rankType) || 0;
        this.colPower.string = typeof userData?.rankKey === 'string' ? userData.rankKey : '';

        this._rows = [];
        this.heroRow.render(CL_EMPTY_RANK_ENTRY);

        const result = await celebrationRepository.requestRank(
            rankType,
            CL_DETAIL_SHOW_NUM,
            celebrationSelfRoleId(),
            this,
        );
        if (seq !== this._openSeq || !this.isValid || !this.isPopupOpen) return;
        if (!result.detail || result.status !== NetRequestStatus.Ok) {
            Toast.show(result.status === NetRequestStatus.Offline ? CL_TEXTS.offlineTip : CL_TEXTS.failedTip);
            return;
        }

        this._rows = result.detail.list;
        this.heroRow.render(result.detail.myRank);
    }

    protected onViewReady(): void {
        this.list.setTotalCount(this._rows.length);
        this.list.scrollToTop(false);
    }

    private _onClose(): void {
        this.closeByButton();
    }

    private readonly _renderRow = (node: Node, index: number): void => {
        const entry = this._rows[index];
        const item = node.getComponent(OSDetailRow);
        if (!entry || !item) return;
        item.render(entry);
    };
}
