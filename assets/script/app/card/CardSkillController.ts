import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import type { ICardRepository, CardSkillListData, UpgradeHeroSkillResultEvent } from './CardRepository';
import { CardSkillPhase, type CardSkillListPresentation, type ICardSkillOpenData } from './CardPresentations';
import { resolveCardSkills, resolveSkillLevel, skillLevelRow, skillLevelUnlocked, skillMaxLevel, type ZCArmySkill } from './CardSkillList';
import { CardPopupEvent, CardSkillOutput, type CardSkillOutputEvent } from './CardPopupEvents';
import { UpgradeHeroSkillResult } from './CardUpgradeResults';

/** 一行技能的会话状态：技能本体 + 服务端确认档 + 当前（预览）档位。 */
interface SkillRowState {
    readonly skill: ZCArmySkill;
    /** 服务端已确认的档位。 */
    serverLevel: number;
    /** 当前预览档位（「↑」按下后立刻 +1，失败时回退到 `serverLevel`）。 */
    level: number;
}

export interface ICardSkillControllerOptions {
    /** 所选英雄与技能。 */
    readonly data: ICardSkillOpenData;
    readonly repository: Pick<ICardRepository, 'loadSkillList' | 'upgradeHeroSkill'>;
}

/** 单技能会话由组合层持有，关闭时解除意图与在途请求。 */
export class CardSkillController extends ControllerBase {
    private readonly heroId: number;
    private readonly cardId: string;
    private rows: SkillRowState[] = [];
    private heroLevel = 0;
    private busy = false;
    private phase: CardSkillPhase = CardSkillPhase.Idle;
    private loaded = false;
    private revision = 0;
    private skillData: CardSkillListData | null = null;

    constructor(context: IControllerContext, private readonly options: ICardSkillControllerOptions) {
        super(context, 'card-skill');
        this.heroId = Math.floor(Number(options.data.heroId) || 0);
        this.cardId = String(this.heroId);
    }

    async start(): Promise<void> {
        this.listen(CardPopupEvent.SkillIntent, this.onUpgradeIntent);
        if (!Number.isSafeInteger(this.heroId) || this.heroId <= 0
            || !Number.isSafeInteger(this.options.data.skillId) || this.options.data.skillId <= 0) {
            this.emitOutput({ kind: CardSkillOutput.Failed, error: new Error('[CardSkillController] 缺少合法 heroId / skillId') });
            this.emitOutput({ kind: CardSkillOutput.Close });
            return;
        }
        this.rows = [];
        this.heroLevel = 0;
        this.busy = false;
        this.phase = CardSkillPhase.Idle;
        this.loaded = false;
        this.publish();
        await this.refresh();
    }

    private emitOutput(output: CardSkillOutputEvent): void {
        if (this.isDisposed) {
            return;
        }
        EventMgr.instance.emit(CardPopupEvent.SkillOutput, output, this);
    }

    private publish(): void {
        this.emitOutput({ kind: CardSkillOutput.Render, state: this.buildPresentation() });
    }

    private buildPresentation(): CardSkillListPresentation | null {
        if (!this.loaded) return null;
        const row = this.rows[0];
        const next = row ? skillLevelRow(row.skill, row.serverLevel + 1) : undefined;
        const costs = (next?.costs ?? []).map(cost => ({
            ...cost, ...(this.skillData?.costItems?.get(cost.itemId) ?? {
                itemId: cost.itemId, name: String(cost.itemId), owned: 0, frame: null,
            }),
        }));
        const meta = this.skillData?.skillDetails?.get(this.options.data.skillId);
        return {
            skillKind: meta?.kind ?? '',
            cooldown: meta?.cooldown ?? 0,
            costs,
            canUpgrade: !!next && !this.busy && this.heroLevel >= next.unlockHeroLevel
                && costs.every(cost => cost.owned >= cost.need),
            heroId: this.heroId,
            heroLevel: this.heroLevel,
            busy: this.busy,
            phase: this.phase,
            rows: this.rows.map((row) => {
                const levelRow = skillLevelRow(row.skill, row.level);
                const lastLevel = row.skill.levels[row.skill.levels.length - 1];
                return {
                    skill: row.skill,
                    level: row.level,
                    desc: levelRow?.desc || lastLevel.desc || '',
                    source: row.level === row.serverLevel ? 'server' : 'local',
                };
            }),
        };
    }

    /**
     * 重刷技能列表。取表失败不外抛（`onSkillStep` 是 `void` 调用），
     * 且只要会话还活着、轮次没被抢就 `publish()` 一次，保证 `busy = false` 落到视图。
     */
    private async refresh(): Promise<void> {
        const revision = ++this.revision;
        let data: CardSkillListData | null = null;
        try {
            data = await this.options.repository.loadSkillList(this.heroId);
        } catch (error) {
            this.emitOutput({ kind: CardSkillOutput.Failed, error });
        }
        if (this.isDisposed || revision !== this.revision) return;
        if (!data) {
            //  保留已有行，只把状态刷下去，列表不会变成空态。
            this.publish();
            return;
        }
        const skills = resolveCardSkills(data.table, data.skillIds, this.cardId)
            .filter(skill => skill.skillId === this.options.data.skillId);
        if (skills.length === 0) {
            this.emitOutput({ kind: CardSkillOutput.Failed, error: new Error('[CardSkillController] 技能不属于当前英雄或缺少配置') });
            this.emitOutput({ kind: CardSkillOutput.Close });
            return;
        }
        this.skillData = data;
        const previous = new Map(this.rows.map((row) => [row.skill.skillId, row]));
        this.rows = skills.map((skill) => {
            const known = data.levels.some((item) => item.skillId === skill.skillId);
            const kept = previous.get(skill.skillId);
            //  服务端给了等级才覆盖；没给就保留现有档位，避免刷新把刚升的档冲回第 1 档。
            const level = known ? resolveSkillLevel(skill, data.levels) : (kept ? kept.level : resolveSkillLevel(skill, []));
            return { skill, serverLevel: level, level };
        });
        this.heroLevel = data.heroLevel;
        this.loaded = true;
        this.publish();
    }

    private onUpgradeIntent(): void {
        void this.step(this.options.data.skillId, 1).catch(error => {
            this.emitOutput({ kind: CardSkillOutput.Failed, error });
        });
    }

    /**
     * 「↑ / ↓」。`direction = -1` 只改本地预览档；`+1` 且预览档已追上服务端档时才发包。
     *
     * 口径与迁移前的 `CardSkillPage.step` 完全一致，行为护栏见
     * `tests/card-runtime-regression.test.ts`（不复制算法，直接跑本方法）。
     */
    async step(skillId: number, direction: 1 | -1): Promise<void> {
        if (this.busy) return;
        const row = this.rows.find((item) => item.skill.skillId === skillId);
        if (!row) {
            console.warn(`[CardSkillController] 找不到技能 ${skillId} 的行`);
            return;
        }
        const maxLevel = skillMaxLevel(row.skill);
        const target = row.level + direction;
        if (target < 1 || target > maxLevel) return;
        if (!skillLevelRow(row.skill, target)) return;

        if (direction < 0 || target <= row.serverLevel) {
            //  ↓ 本地往回看，或预览档还落后服务端档时 ↑ 只是回到当前档：都不发包。
            row.level = target;
            this.phase = CardSkillPhase.Idle;
            this.publish();
            return;
        }
        if (!skillLevelUnlocked(row.skill, target, this.heroLevel)) return;
        if (!this.buildPresentation()?.canUpgrade) return;
        row.level = target;
        this.busy = true;
        this.phase = CardSkillPhase.Idle;
        this.publish();

        const revision = this.revision;
        let result: UpgradeHeroSkillResultEvent;
        try {
            result = await this.options.repository.upgradeHeroSkill(this.heroId, skillId, this);
        } catch (error) {
            console.warn('[CardSkillController] 技能升级请求异常', error);
            result = { kind: UpgradeHeroSkillResult.Failed };
        }
        if (this.isDisposed || revision !== this.revision) {
            //  会话已结束 / 轮次已变：复位可变状态，不让在途请求留下脏 busy。
            this.busy = false;
            row.level = row.serverLevel;
            return;
        }
        this.busy = false;
        if (result.kind !== UpgradeHeroSkillResult.Success) {
            row.level = row.serverLevel;
            this.phase = result.kind === UpgradeHeroSkillResult.Offline
                ? CardSkillPhase.Offline
                : CardSkillPhase.Failed;
            this.publish();
            this.emitOutput({
                kind: CardSkillOutput.Notify,
                status: result.kind === UpgradeHeroSkillResult.Offline ? CardSkillPhase.Offline : CardSkillPhase.Failed,
            });
            return;
        }
        //  服务端确认档优先，不猜 `target`：服务端可能连升 / 只升半档。
        const confirmed = Math.min(Math.floor(Number(result.level) || row.serverLevel), maxLevel);
        row.serverLevel = confirmed;
        row.level = confirmed;
        await this.refresh();
    }
}
