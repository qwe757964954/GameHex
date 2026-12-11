import { _decorator, Component } from 'cc';
import { LockBreakPlayer } from '../../common/LockBreak';
import type { FeatureLockState } from '../../main/FeatureUnlock';
import { AdventureCard } from './AdventureCard';

const { ccclass, property } = _decorator;

/**
 * 挑战页（`ui/adventure/AdventurePage`）：五张副本 / 福利入口卡片容器。
 *
 * 单卡的压暗、挂锁与点击意图由 {@link AdventureCard} 各自负责，这里只按 `open` 表 url 分发锁态；
 * 「锁消失」的演出留在页面这一层（与底栏 `TabButton`、角色页 `RoleNavItem` 同一个），
 * 因为一次读表会同时更新五张卡，只有页面知道哪几张是「这一拍刚放开」。
 */
@ccclass('AdventurePage')
export class AdventurePage extends Component {
    @property([AdventureCard])
    private cards: AdventureCard[] = [];

    /** 每张卡一份「锁消失」演出（下标 = 卡片序）。 */
    private readonly lockBreaks: LockBreakPlayer[] = [];

    /** 落锁态：键 = open 表 url；缺席的 url 按未锁处理。 */
    applyFeatureLocks(locks: ReadonlyMap<string, FeatureLockState>): void {
        for (let index = 0; index < this.cards.length; index++) {
            const card = this.cards[index];
            const locked = locks.get(card.featureUrl)?.locked === true;
            const lock = card.lockIcon;
            // 锁原来是亮的、这一拍解开 ⇒ 演一次消失；反复渲染同一状态不演。
            const lockWasVisible = lock.active;
            card.setLocked(locked);
            if (!locked && lockWasVisible) this.lockBreakOf(index).play(lock);
        }
    }

    update(dt?: number): void {
        for (const player of this.lockBreaks) player.update(dt);
    }

    private lockBreakOf(index: number): LockBreakPlayer {
        if (!this.lockBreaks[index]) this.lockBreaks[index] = new LockBreakPlayer();
        return this.lockBreaks[index];
    }
}
