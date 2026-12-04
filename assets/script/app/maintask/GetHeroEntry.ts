import { _decorator, Component, Label, SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';
import { Toast } from '../common/Toast';
import { GoodsBox } from '../itemdetail/GoodsBox';
import { ItemInfoPage } from '../itemdetail/ItemInfoPage';
import { loadItemIconArt, loadItemQualityFrame } from '../itemdetail/ItemDetailArtLoader';
import { mainTaskRepository } from './MainTaskRepository';
import type { IHeroTaskSnapshot, IMainTaskRepository } from './MainTaskRepository';
import { GET_HERO_TEXTS } from './MainTaskTexts';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus } from '../../core/types/NetResult';

const { ccclass, property } = _decorator;

/**
 * 主界面「10级领取」HUD：显隐由 applySnapshot 绝对赋值。
 * 图标先加载完再铺，避免异步回来时节点已销毁。
 */
@ccclass('GetHeroEntry')
export class GetHeroEntry extends Component {
    @property({ type: GoodsBox, tooltip: 'Goods：奖励物品框（带 `Frame`/`Icon`/`Num` 三件套）' })
    goods: GoodsBox = null!;

    @property({ type: Label, tooltip: 'ValueLabel：进度文案 `(7/10)`' })
    valueLabel: Label = null!;

    @property({ type: RedDot, tooltip: 'RedDot：可领取红点（只有 FINISH 才亮）' })
    redDot: RedDot = null!;

    /** 数据端口；测试可替换。 */
    private repo: IMainTaskRepository = mainTaskRepository;
    /** 当前快照。 */
    private snapshot: IHeroTaskSnapshot | null = null;
    /** 预加载的图：`applySnapshot` 是同步的，不能在里面现加载。 */
    private qualityFrame: SpriteFrame | null = null;
    private iconFrame: SpriteFrame | null = null;
    /** 每次 refresh 递增，用来丢弃过期的异步结果。 */
    private revision = 0;
    /** 领奖请求进行中（防连点）。 */
    private busy = false;

    protected onDestroy(): void {
        GameNet.instance.removeCaller(this);
    }

    protected onLoad(): void {
        this.goods.onClick = () => { void this.onGoodsClick(); };
        void this.refresh();
    }

    /** 供测试注入替身 Repository。 */
    setRepository(repository: IMainTaskRepository): void {
        this.repo = repository;
    }

    /** 读表 + 读缓存 + 预加载图 → 铺 HUD。 */
    async refresh(): Promise<void> {
        const revision = ++this.revision;
        const snapshot = await this.repo.load();
        if (!this.isAlive() || revision !== this.revision) return;

        // 图先 await 完再铺：applySnapshot 是同步的，现加载会闪一帧旧图或静默留白。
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

    /** 铺 HUD：每处都无条件写（节点默认 active，只在翻转时写会漏掉首次隐藏）。 */
    applySnapshot(snapshot: IHeroTaskSnapshot): void {
        this.node.active = snapshot.visible;
        this.valueLabel.string = snapshot.configured ? snapshot.progressText : '';
        this.redDot.setRedDot(snapshot.showRedDot);
        // 奖励物品框：格子里不显示数量。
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
        // 不能领时打开该物品详情（公共物品框的默认点击行为）。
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
            // offline 与 failed 分开提示：前者一个包都没发，说「领取失败」会以为服务端拒了。
            Toast.show(result === NetRequestStatus.Offline ? texts.offlineWarn : texts.claimFailed);
        } finally {
            this.busy = false;
        }
    }
}
