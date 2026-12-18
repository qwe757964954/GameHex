import { _decorator, Component, instantiate, Node, Prefab, UITransform } from 'cc';
import { OSRewardSlot } from './OSRewardSlot';
import type { CelebrationFrames } from './CelebrationFrames';
import type { ICelebrationReward, ICelebrationSnapshot } from './CelebrationRepository';

const { ccclass, property } = _decorator;

const OS_REWARD_NATIVE_W = 84;
const OS_REWARD_NATIVE_H = 85;

@ccclass('OSArtStrip')
export class OSArtStrip extends Component {
    @property({
        type: Prefab,
        tooltip: '条目预制体（ui/Celebration/OSRankRewardItem），必须烘成 cc.Prefab 引用；'
            + '填字符串不会报错，只会退化成空条。',
    })
    itemPrefab: Prefab = null!;

    @property({ tooltip: '条目显示宽（庆典目标 84 / 庆典排名 72.24 = 84×0.86）' })
    itemWidth: number = OS_REWARD_NATIVE_W;

    @property({ tooltip: '条目原生高（只对齐设计稿 84×85，排布用节点 UITransform 高度）' })
    itemHeight: number = OS_REWARD_NATIVE_H;

    @property({ tooltip: '列距（FGUI colGap：庆典目标 7 / 庆典排名 6.02 = 7×0.86）' })
    gap: number = 7;

    private readonly _pool: Node[] = [];

    private _transform: UITransform = null!;

    protected onLoad(): void {
        this._transform = this.getComponent(UITransform);
    }

    render(snapshot: ICelebrationSnapshot, rewards: readonly ICelebrationReward[], frames: CelebrationFrames): void {
        const count = rewards.length;
        if (count === 0) {
            this.hide();
            return;
        }
        this.node.active = true;

        this._ensurePool(count);

        const listH = this._transform.height;
        const centerY = -listH / 2;
        const scaleX = this.itemWidth / OS_REWARD_NATIVE_W;
        const scaleY = this.itemHeight / OS_REWARD_NATIVE_H;

        for (let i = 0; i < this._pool.length; i++) {
            const node = this._pool[i];
            const reward = i < count ? rewards[i] : null;
            if (!reward) {
                node.active = false;
                continue;
            }
            node.setScale(scaleX, scaleY, 1);
            node.setPosition(i * (this.itemWidth + this.gap) + this.itemWidth / 2, centerY, 0);
            const slot = node.getComponent(OSRewardSlot);
            slot.render(
                frames.iconOf(snapshot, reward.resId),
                frames.qualityOf(snapshot, reward.resId),
                reward.number,
            );
        }
    }

    hide(): void {
        for (const node of this._pool) node.active = false;
        this.node.active = false;
    }

    private _ensurePool(count: number): void {
        while (this._pool.length < count) {
            const node = instantiate(this.itemPrefab);
            node.name = `Reward${this._pool.length}`;
            node.setParent(this.node);
            this._pool.push(node);
        }
    }
}
