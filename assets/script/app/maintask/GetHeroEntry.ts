import { _decorator, Component, Label, SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';
import { Toast } from '../common/Toast';
import { GoodsBox } from '../itemdetail/GoodsBox';
import { ItemInfoPage } from '../itemdetail/ItemInfoPage';
import { loadItemIconArt, loadItemQualityFrame } from '../itemdetail/ItemDetailArtLoader';
import { mainTaskRepository, type IHeroTaskSnapshot, type IMainTaskRepository } from './MainTaskRepository';
import { GET_HERO_TEXTS } from './MainTaskTexts';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus } from '../net/RequestGuard';

const { ccclass, property } = _decorator;

@ccclass('GetHeroEntry')
export class GetHeroEntry extends Component {
    @property({ type: GoodsBox, tooltip: 'Goods：奖励物品框（带 `Frame`/`Icon`/`Num` 三件套）' })
    goods: GoodsBox = null!;

    @property({ type: Label, tooltip: 'ValueLabel：进度文案 `(7/10)`' })
    valueLabel: Label = null!;

    @property({ type: RedDot, tooltip: 'RedDot：可领取红点（只有 FINISH 才亮）' })
    redDot: RedDot = null!;

    private repo: IMainTaskRepository = mainTaskRepository;
    private snapshot: IHeroTaskSnapshot | null = null;
    private qualityFrame: SpriteFrame | null = null;
    private iconFrame: SpriteFrame | null = null;
    private revision = 0;
    private busy = false;

    protected onDestroy(): void {
        GameNet.instance.removeCaller(this);
    }

    protected onLoad(): void {
        this.goods.onClick = () => { void this.onGoodsClick(); };
        void this.refresh();
    }

    setRepository(repository: IMainTaskRepository): void {
        this.repo = repository;
    }

    async refresh(): Promise<void> {
        const revision = ++this.revision;
        const snapshot = await this.repo.load();
        if (!this.isAlive() || revision !== this.revision) return;

        const [qualityFrame, iconFrame] = await Promise.all([
            loadItemQualityFrame(snapshot.rewardQuality),
            loadItemIconArt(snapshot.rewardIcon),
        ]);
        if (!this.isAlive() || revision !== this.revision) return;

        this.snapshot = snapshot;
        this.qualityFrame = qualityFrame;
        this.iconFrame = iconFrame;
        this.applySnapshot(snapshot);
    }

    applySnapshot(snapshot: IHeroTaskSnapshot): void {
        this.node.active = snapshot.visible;
        this.valueLabel.string = snapshot.configured ? snapshot.progressText : '';
        this.redDot.setRedDot(snapshot.showRedDot);
        this.goods.render(this.qualityFrame, this.iconFrame, '', false);
    }

    private isAlive(): boolean {
        return !!this.node && this.node.isValid;
    }

    private async onGoodsClick(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot || !snapshot.configured) return;
        if (snapshot.canClaim) {
            await this.claim();
            return;
        }
        if (snapshot.rewardResId > 0) {
            await ItemInfoPage.open({
                userData: { resId: snapshot.rewardResId, number: snapshot.rewardNumber },
            });
        }
    }

    private async claim(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot || this.busy) return;
        const texts = GET_HERO_TEXTS;
        this.busy = true;
        try {
            const result = await this.repo.claim(snapshot.resId, this);
            if (!this.isAlive()) return;
            if (result === NetRequestStatus.Ok) {
                Toast.show(texts.claimed);
                await this.refresh();
                return;
            }
            Toast.show(result === NetRequestStatus.Offline ? texts.offlineWarn : texts.claimFailed);
        } finally {
            this.busy = false;
        }
    }
}
