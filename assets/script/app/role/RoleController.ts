import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { RoleEvent, type RoleIntentEvent, type RoleOutputEvent, RoleOutput, RoleIntent } from './RoleEvents';
import { ROLE_NAV_READY, getGemChange, isRoleBagTabReady } from './RoleTable';
import type { GameRequestStatus } from '../net/RequestGuard';
import type { ProtoInput } from '../../framework/net/RequestMsg';
import { RoleBagKind, type IRoleEquipActionView, type IRoleEquipGrowth, type IRoleEquipPlan, type IRoleGemGrowth, type IRoleGrowthProtocol, type IRoleDecomposeResult, type IRoleEquipSlotData, type IRoleGemEntry, type IRoleGemSocket, type IRoleSnapshot, type RoleBagTabId, type RoleGemChangeEvent, RoleGemChange } from './RoleTypes';
import { ROLE_TEXTS, rolePartName, roleQualityName } from './RoleTexts';
import { confirmEquipWash, gemLockTransition, requestEquipLevel, requestEquipLevelAll, requestEquipQuality, requestEquipWashPreview, requestGemLock, roleRequestTip } from './RoleActions';
import type { IRoleUiPort, IRoleUiReader } from './RoleUiPort';
import {
    buildRoleComposeView,
    composeGemOf,
    ROLE_COMPOSE_HIGH_QUALITY,
    type IRoleComposeQuality,
    type IRoleComposeView,
} from './RoleComposeView';
import { NetRequestStatus } from '../net/RequestGuard';
import { FEATURE_LOCKED_TIP } from '../main/MainFeatureKeys';
import type { FeatureLockState } from '../main/FeatureUnlock';
import { CardLineupEvent } from '../card/CardLineupEvents';

export interface IRoleGemDialog {
    readonly title: string;
    readonly content?: string;
    readonly sureText?: string;
    readonly cancelText?: string;
    readonly confirmAgainText?: string;
    readonly compose?: IRoleComposeView;
    readonly equipAction?: IRoleEquipActionView;
}

export interface IRoleGrowthOperations {
    readonly equip: (id: string | null, partId: number | null) => Promise<IRoleEquipGrowth | null>;
    readonly washAttributes: (ids: readonly number[], values: readonly number[]) => Promise<readonly string[]>;
    readonly gem: (id: string) => Promise<IRoleGemGrowth | null>;
    readonly plans: () => Promise<readonly IRoleEquipPlan[]>;
    readonly filters: () => Promise<readonly { id: number; name: string }[]>;
    request<K extends keyof IRoleGrowthProtocol>(
        proto: K, payload: ProtoInput<IRoleGrowthProtocol[K][0]>, caller: object,
        apply?: (response: IRoleGrowthProtocol[K][1]) => void,
    ): Promise<GameRequestStatus>;
}

type RoleOperationIntent = Exclude<RoleIntentEvent, { kind: RoleIntent.Bag | RoleIntent.Nav | RoleIntent.PowerTip }>;

export interface IRoleGemOperations {
    readonly slots: () => readonly IRoleEquipSlotData[];
    readonly find: (id: string) => IRoleGemEntry | null;
    readonly change: (change: RoleGemChangeEvent, caller: object) => Promise<GameRequestStatus>;
    readonly preview: (caller: object) => Promise<{ status: GameRequestStatus; materials: readonly { id: string; count: number }[] }>;
    readonly compose: (caller: object) => Promise<{ status: GameRequestStatus; rewards: CmdGoods[] }>;
    readonly decompose: (ids: readonly string[], caller: object) => Promise<IRoleDecomposeResult>;
    readonly qualities: () => Promise<readonly IRoleComposeQuality[]>;
    readonly showRewards: (rewards: CmdGoods[]) => void;
    readonly dialog: (data: IRoleGemDialog) => Promise<'confirm' | 'alternate' | null>;
    readonly cancel: () => void;
}

export interface IRoleControllerOptions<T> {
    readonly gems?: IRoleGemOperations;
    readonly growth?: IRoleGrowthOperations;
    readonly reader?: IRoleUiReader;
    readonly repository: {
        readonly load: (caller: object) => Promise<T>;
        readonly reset?: () => void;
    };
    readonly popups?: {
        readonly equipInfo?: boolean;
        readonly equipEvolve?: boolean;
        readonly gemInfo?: boolean;
    };
}
export class RoleController<T> extends ControllerBase {
    private revision = 0;
    private selectionRevision = 0;
    private selectedBag: RoleBagTabId = 1;
    private selectedSocket: IRoleGemSocket | null = null;
    private gemBusy = false;

    private navFeatureLocks: ReadonlyMap<number, FeatureLockState> = new Map();

    setNavFeatureLocks(locks: ReadonlyMap<number, FeatureLockState>): void {
        this.navFeatureLocks = new Map(locks);
    }
    private gemSession = 0;
    private gemFilter: { id: number; name: string } = { id: 0, name: ROLE_TEXTS.gemFilterAll };
    constructor(context: IControllerContext | (() => IControllerContext), private readonly options: IRoleControllerOptions<T>) {
        super(context, 'role');
    }
    start(): void {
        this.listen(RoleEvent.Intent, this.onIntent);
        this.listen(RoleEvent.GemChanged, this.onGemChanged);
        this.listen(RoleEvent.EquipChanged, this.onEquipChanged);
        // 装备变化会改阵容战力；等战力真值落定后刷新一次，避免赶上 CardRepository 缓存里的旧值。
        this.listen(CardLineupEvent.LineupPowerChanged, this.onLineupPowerChanged);
    }
    private onLineupPowerChanged(): void {
        void this.refresh(false);
    }
    private onGemChanged(): void {
        void this.refresh(false);
    }
    private onEquipChanged(): void {
        void this.refresh(false);
    }
    async refresh(resetBag = true): Promise<void> {
        if (this.isDisposed) return;
        const revision = ++this.revision, selection = this.selectionRevision;
        try {
            const snapshot = await this.options.repository.load(this);
            if (this.isDisposed || revision !== this.revision) return;
            this.emitOutput({ kind: RoleOutput.Render, snapshot });
            if (this.isDisposed || revision !== this.revision || selection !== this.selectionRevision) return;
            if (resetBag) this.selectBag(1);
            else this.showSelectedBag();
        } catch (error) {
            if (!this.isDisposed && revision === this.revision) this.emitOutput({ kind: RoleOutput.Failed, error });
        }
    }
    private resetSession(): void {
        this.revision++;
        this.selectionRevision++;
        this.gemSession++;
        this.selectedSocket = null;
        this.gemFilter = { id: 0, name: ROLE_TEXTS.gemFilterAll };
        if (this.gemBusy) this.options.gems?.cancel();
        this.gemBusy = false;
    }

    cancel(): void {
        this.resetSession();
        this.clearCallbackOwners();
    }

    dispose(): void {
        this.resetSession();
        this.options.repository.reset?.();
        super.dispose();
    }

    createUiPort(load: (caller?: object) => Promise<IRoleSnapshot>): IRoleUiPort | null {
        const gems = this.options.gems;
        const growth = this.options.growth;
        const reader = this.options.reader;
        if (!gems || !growth || !reader) return null;
        return {
            findGem: id => gems.find(id),
            findBagEntry: (kind, id) => reader.findBagEntry(kind, id),
            bagEntries: tab => reader.bagEntries(tab),
            equipParts: () => gems.slots(),
            equipRedDots: () => reader.equipRedDots(),
            roleLevel: () => reader.roleLevel(),
            equipmentGrowth: (bagId, partId) => growth.equip(bagId, partId),
            equipmentWashAttributes: (ids, values) => growth.washAttributes(ids, values),
            gemGrowth: id => growth.gem(id),
            gemFilters: () => growth.filters(),
            gemSkillName: skillId => reader.gemSkillName(skillId),
            decomposeCandidates: () => reader.decomposeCandidates(),
            decomposeSummary: ids => reader.decomposeSummary(ids),
            requestGemLock: (gemId, lock, caller) => requestGemLock(growth, gemId, lock, caller),
            changeGem: (change, caller) => gems.change(change, caller),
            requestEquipLevel: (baseId, caller) => requestEquipLevel(growth, baseId, caller),
            requestEquipLevelAll: caller => requestEquipLevelAll(growth, caller),
            requestEquipQuality: (baseId, caller) => requestEquipQuality(growth, baseId, caller),
            requestEquipWashPreview: (baseId, caller, apply) => requestEquipWashPreview(growth, baseId, caller, apply),
            confirmEquipWash: (equipId, change, caller) => confirmEquipWash(growth, equipId, change, caller),
            load: caller => load(caller ?? this),
        };
    }

    private onIntent(event: RoleIntentEvent): void {
        if (event.kind === RoleIntent.PowerTip) {
            this.tip(ROLE_TEXTS.powerTip);
            return;
        }
        if (event.kind === RoleIntent.GemFilterPick) {
            this.gemFilter = { id: event.id, name: event.name };
            this.selectedSocket = null;
            this.selectBag(1);
            return;
        }
        if (event.kind !== RoleIntent.Bag && event.kind !== RoleIntent.Nav) {
            if (event.kind === RoleIntent.Forge && this.options.popups?.equipEvolve) {
                this.emitOutput({ kind: RoleOutput.OpenEquipEvolve, partId: event.partId });
                return;
            }
            const gems = this.options.gems;
            if (gems && !this.gemBusy) void this.handleGem(event, gems);
            return;
        }
        if (event.kind === RoleIntent.Bag) { this.selectBag(event.tab); return; }
        const lock = this.navFeatureLocks.get(event.navId);
        if (lock?.locked) {
            this.tip(lock.tip || FEATURE_LOCKED_TIP);
            return;
        }
        if (event.navId === 1) { this.emitOutput({ kind: RoleOutput.OpenSkin }); return; }
        if (event.navId === 2) { this.emitOutput({ kind: RoleOutput.OpenTalent }); return; }
        if (event.navId === 3) { this.emitOutput({ kind: RoleOutput.OpenMine }); return; }
        if (event.navId === 4) {
            this.emitOutput({ kind: RoleOutput.OpenWall });
            return;
        }
        if (event.navId === 5) { this.emitOutput({ kind: RoleOutput.OpenTower }); return; }
        if (event.navId === 6) {
            this.emitOutput({ kind: RoleOutput.OpenTreasure });
            return;
        }
        if (!ROLE_NAV_READY.has(event.navId)) this.tip(ROLE_TEXTS.navMissing);
    }

    private async handleGem(
        event: RoleOperationIntent,
        operations: IRoleGemOperations,
    ): Promise<void> {
        const session = this.gemSession;
        this.gemBusy = true;
        try {
            if (event.kind === RoleIntent.Socket) await this.chooseSocket(event.partId, event.order, operations, session);
            else if (event.kind === RoleIntent.Gem) await this.inspectGem(event.id, operations, session);
            else if (event.kind === RoleIntent.Compose) await this.compose(operations, session);
            else if (event.kind === RoleIntent.Decompose) await this.decompose(event.ids, operations, session);
            else if (this.options.growth) await this.handleGrowth(event, operations, this.options.growth, session);
        } catch (error) {
            if (this.isGemSession(session)) {
                if (event.kind === RoleIntent.Decompose) {
                    this.emitOutput({ kind: RoleOutput.DecomposeDone, status: NetRequestStatus.Failed, removedIds: [], rewards: [] });
                }
                this.emitOutput({ kind: RoleOutput.Failed, error });
                this.tip(ROLE_TEXTS.failed);
            }
        } finally {
            if (this.isGemSession(session)) this.gemBusy = false;
        }
    }

    private async chooseSocket(partId: number, order: number, ops: IRoleGemOperations, session: number): Promise<void> {
        const slot = ops.slots().find(part => part.partId === partId);
        const socket = slot?.sockets.find(candidate => candidate.order === order);
        this.selectedSocket = null;
        if (!socket) {
            this.tip(ROLE_TEXTS.gemUnavailable);
            return;
        }
        if (this.selectedBag !== 1) this.selectBag(1);
        if (!this.isGemSession(session)) return;
        if (!socket.gemId) {
            this.selectedSocket = socket;
            this.tip(ROLE_TEXTS.gemChoose(order));
            return;
        }

        const gem = ops.find(socket.gemId);
        const choice = await ops.dialog({
            title: gem?.name ?? ROLE_TEXTS.gemUnknown(socket.gemId),
            content: [gem?.desc, ROLE_TEXTS.gemDownPrompt].filter(Boolean).join('\n'),
            sureText: ROLE_TEXTS.gemDown,
            cancelText: ROLE_TEXTS.gemChooseReplacement,
        });
        if (!this.isGemSession(session)) return;
        if (choice === 'alternate') {
            this.selectedSocket = socket;
            this.tip(ROLE_TEXTS.gemChoose(order));
        } else if (choice === 'confirm') {
            await this.changeGem(socket, null, ops, session);
        }
    }

    private async inspectGem(id: string, ops: IRoleGemOperations, session: number): Promise<void> {
        const gem = ops.find(id);
        if (!gem || gem.count <= 0) return;
        const socket = this.selectedSocket;
        const change = socket && getGemChange(ops.slots().flatMap(slot => slot.sockets), socket, gem);
        const details = ROLE_TEXTS.gemDetails(gem.desc, gem.count, gem.equipped);
        if (!change) {
            if (!socket && this.options.popups?.gemInfo) {
                this.emitOutput({ kind: RoleOutput.OpenGemInfo, gemId: id });
                return;
            }
            const growth = this.options.growth;
            const choice = await ops.dialog({
                title: gem.name,
                content: `${details}\n${socket ? ROLE_TEXTS.gemInvalid : ROLE_TEXTS.gemChooseSocket}`,
                sureText: growth ? ROLE_TEXTS.gemGrowth : undefined,
            });
            if (growth && choice === 'confirm' && this.isGemSession(session)) {
                await this.manageGem(gem, ops, growth, session);
            }
            return;
        }
        const choice = await ops.dialog({
            title: gem.name,
            content: `${details}\n${ROLE_TEXTS.gemSocket(socket.order)}`,
            sureText: change.kind === RoleGemChange.On ? ROLE_TEXTS.gemOn : ROLE_TEXTS.gemReplace,
        });
        if (choice === 'confirm' && this.isGemSession(session)) {
            await this.changeGem(socket, gem, ops, session);
        }
    }

    private async changeGem(
        socket: IRoleGemSocket, gem: IRoleGemEntry | null, ops: IRoleGemOperations, session: number,
    ): Promise<void> {
        const currentGem = gem ? ops.find(gem.gemId) : null;
        const change = gem && !currentGem
            ? null
            : getGemChange(ops.slots().flatMap(slot => slot.sockets), socket, currentGem);
        if (!change) {
            this.tip(ROLE_TEXTS.gemInvalid);
            return;
        }
        const status = await ops.change(change, this);
        if (!this.isGemSession(session) || !this.gemSucceeded(status)) return;
        this.selectedSocket = null;
        this.tip(ROLE_TEXTS.gemChanged);
        await this.refresh(false);
    }

    private async compose(ops: IRoleGemOperations, session: number): Promise<void> {
        const [preview, qualities] = await Promise.all([ops.preview(this), ops.qualities()]);
        if (!this.isGemSession(session) || !this.gemSucceeded(preview.status)) return;
        if (!preview.materials.length) {
            this.tip(ROLE_TEXTS.gemComposeEmpty);
            return;
        }
        const view = buildRoleComposeView(
            preview.materials,
            id => {
                const gem = ops.find(id);
                return gem ? composeGemOf(gem) : null;
            },
            qualities,
        );
        if (!view.materials.length) {
            this.tip(ROLE_TEXTS.gemComposeEmpty);
            return;
        }
        const choice = await ops.dialog({
            title: ROLE_TEXTS.gemCompose,
            compose: view,
            sureText: ROLE_TEXTS.gemComposeConfirm,
            confirmAgainText: view.topQuality >= ROLE_COMPOSE_HIGH_QUALITY
                ? ROLE_TEXTS.gemComposeAgain(roleQualityName(view.topQuality))
                : undefined,
        });
        if (choice !== 'confirm' || !this.isGemSession(session)) return;
        const result = await ops.compose(this);
        if (!this.isGemSession(session) || !this.gemSucceeded(result.status)) return;
        this.selectedSocket = null;
        if (result.rewards.length) ops.showRewards(result.rewards);
        else this.tip(ROLE_TEXTS.gemComposed);
        await this.refresh(false);
    }

    private async decompose(ids: readonly string[], ops: IRoleGemOperations, session: number): Promise<void> {
        if (!ids.length) return;
        const result = await ops.decompose(ids, this);
        if (!this.isGemSession(session)) return;
        this.emitOutput({ kind: RoleOutput.DecomposeDone, ...result });
    }

    private async handleGrowth(
        event: Exclude<RoleOperationIntent, { kind: RoleIntent.Gem | RoleIntent.Socket | RoleIntent.Compose | RoleIntent.Decompose }>,
        ops: IRoleGemOperations, growth: IRoleGrowthOperations, session: number,
    ): Promise<void> {
        const t = ROLE_TEXTS;
        if (event.kind === RoleIntent.GemFilter) {
            const filters = [{ id: 0, name: t.gemFilterAll }, ...await growth.filters()];
            if (!this.isGemSession(session)) return;
            this.emitOutput({
                kind: RoleOutput.OpenGemFilter,
                filters,
                selectedId: this.gemFilter.id,
            });
            return;
        }
        if (event.kind === RoleIntent.GemFilterPick) return;
        if (event.kind === RoleIntent.Forge) {
            if (this.options.popups?.equipEvolve) {
                this.emitOutput({ kind: RoleOutput.OpenEquipEvolve, partId: event.partId });
                return;
            }
            const choice = await ops.dialog({
                title: t.equipForge, content: t.equipChoose, sureText: t.equipAllLevel, cancelText: t.equipPlans,
            });
            if (choice === 'confirm' && this.isGemSession(session)) {
                await this.confirmEquipWrite(t.equipAllLevel, t.equipAllLevelConfirm, ops, session,
                    () => requestEquipLevelAll(growth, this));
            } else if (choice === 'alternate' && this.isGemSession(session)) {
                await this.selectEquipPlan(ops, growth, session);
            }
            return;
        }

        if (event.kind === RoleIntent.EquipPart && this.options.popups?.equipInfo) {
            this.emitOutput({ kind: RoleOutput.OpenEquipInfo, partId: event.partId });
            return;
        }
        if (event.kind === RoleIntent.Equip && !event.action && this.options.popups?.equipInfo) {
            this.emitOutput({ kind: RoleOutput.OpenEquipInfo, partId: 0, bagUniqueId: event.id });
            return;
        }

        const gear = await (event.kind === RoleIntent.Equip
            ? growth.equip(event.id, null)
            : growth.equip(null, event.partId));
        if (!this.isGemSession(session)) return;
        if (!gear) {
            this.tip(t.equipEmpty);
            return;
        }
        if (event.kind === RoleIntent.Equip && event.action) {
            if (gear.worn) return;
            if (event.action === 'wear') {
                await this.finishEquipWrite(await growth.request('CmdEquipReplaceReqMsg', { uniqueId: gear.id }, this), session);
                return;
            }
            await this.confirmEquipWrite(t.equipDecompose, t.equipDecomposeConfirm(gear.name), ops, session,
                () => growth.request('CmdEquipDecomposeReqMsg', { tlUniqueIds: [gear.id] }, this, response => {
                    if (response.tlCmdGoods?.length) ops.showRewards(response.tlCmdGoods);
                }));
            return;
        }
        const details = [t.equipDetails(gear.rank, gear.level, gear.attack, gear.hpPercent), ...gear.effects].join('\n');
        if (!gear.worn) {
            const equipAction = this.buildEquipAction(gear, ops);
            const choice = await ops.dialog({
                title: gear.name, content: details, sureText: t.equipWear, cancelText: t.equipDecompose, equipAction,
            });
            if (!this.isGemSession(session)) return;
            if (choice === 'confirm') {
                await this.finishEquipWrite(await growth.request('CmdEquipReplaceReqMsg', { uniqueId: gear.id }, this), session);
            } else if (choice === 'alternate') {
                await this.confirmEquipWrite(t.equipDecompose, t.equipDecomposeConfirm(gear.name), ops, session,
                    () => growth.request('CmdEquipDecomposeReqMsg', { tlUniqueIds: [gear.id] }, this, response => {
                        if (response.tlCmdGoods?.length) ops.showRewards(response.tlCmdGoods);
                    }));
            }
            return;
        }

        const more = gear.qualityCost !== null || gear.washCost !== null;
        const choice = await ops.dialog({
            title: gear.name, content: details, sureText: gear.levelCost.length ? t.equipLevel : more ? t.equipMore : undefined,
            cancelText: gear.levelCost.length && more ? t.equipMore : undefined,
        });
        if (!this.isGemSession(session) || !choice) return;
        if (choice === 'confirm' && gear.levelCost.length) {
            await this.confirmEquipWrite(t.equipLevel, t.equipConfirmCost(t.equipLevel, gear.levelCost.join('、')),
                ops, session, () => growth.request('CmdEquipUpLevelReqMsg', { id: gear.baseId, type: 0 }, this));
        } else if (more) {
            await this.equipMore(gear, ops, growth, session);
        }
    }

    private buildEquipAction(gear: IRoleEquipGrowth, ops: IRoleGemOperations): IRoleEquipActionView {
        const partId = gear.baseId >= 1 && gear.baseId <= 6 ? gear.baseId : 0;
        const reader = this.options.reader;
        const bagEntry = reader ? reader.findBagEntry(RoleBagKind.Equip, gear.id) : null;
        const slot = partId > 0 ? ops.slots().find(item => item.partId === partId) : undefined;
        const slotEntry = slot ? slot.entry : null;
        const bagIcon = bagEntry ? bagEntry.iconKey : '';
        const bagQuality = bagEntry ? bagEntry.quality : 0;
        const slotIcon = slotEntry ? slotEntry.iconKey : '';
        const slotQuality = slotEntry ? slotEntry.quality : 0;
        return {
            name: gear.name || rolePartName(partId),
            partId,
            iconKey: bagIcon || slotIcon,
            quality: bagQuality || slotQuality || gear.rank || 1,
            rank: gear.rank,
            attack: gear.attack,
            hpPercent: gear.hpPercent,
            effects: gear.effects,
        };
    }

    private async selectEquipPlan(ops: IRoleGemOperations, growth: IRoleGrowthOperations, session: number): Promise<void> {
        const plans = await growth.plans();
        if (!this.isGemSession(session)) return;
        const t = ROLE_TEXTS;
        if (!plans.length) {
            this.tip(t.equipPlanEmpty);
            return;
        }
        let index = Math.max(0, plans.findIndex(plan => plan.selected));
        while (this.isGemSession(session)) {
            const plan = plans[index];
            const choice = await ops.dialog({
                title: t.equipPlans,
                content: [plan.name, plan.selected ? t.equipPlanCurrent :
                    plan.lockedUntil ? t.pageLocked(plan.lockedUntil) : ''].filter(Boolean).join('\n'),
                sureText: plan.selected || plan.lockedUntil ? t.equipPlans : t.equipPlanUse,
                cancelText: plans.length > 1 ? t.equipPlanNext : undefined,
            });
            if (!this.isGemSession(session) || !choice) return;
            if (choice === 'confirm') {
                if (!plan.selected && !plan.lockedUntil) {
                    await this.finishEquipWrite(await growth.request('CmdEquipSelectPageReqMsg', { page: plan.page }, this), session);
                }
                return;
            }
            index = (index + 1) % plans.length;
        }
    }

    private async equipMore(
        gear: IRoleEquipGrowth, ops: IRoleGemOperations, growth: IRoleGrowthOperations, session: number,
    ): Promise<void> {
        const t = ROLE_TEXTS;
        const { qualityCost, washCost } = gear;
        const choice = await ops.dialog({
            title: gear.name,
            content: [qualityCost && t.equipConfirmCost(t.equipQuality, qualityCost),
                washCost && t.equipConfirmCost(t.equipWash, washCost)].filter(Boolean).join('\n'),
            sureText: qualityCost ? t.equipQuality : t.equipWash,
            cancelText: qualityCost && washCost ? t.equipWash : undefined,
        });
        if (!this.isGemSession(session) || !choice) return;
        if (choice === 'confirm' && qualityCost) {
            await this.confirmEquipWrite(t.equipQuality, t.equipConfirmCost(t.equipQuality, qualityCost),
                ops, session, () => requestEquipQuality(growth, gear.baseId, this));
            return;
        }
        if (!washCost) return;
        const confirm = await ops.dialog({
            title: t.equipWash, content: t.equipConfirmCost(t.equipWash, washCost), sureText: t.equipWash,
        });
        if (confirm !== 'confirm' || !this.isGemSession(session)) return;
        let preview: CmdEquipWashRspMsg | null = null;
        const status = await requestEquipWashPreview(growth, gear.baseId, this, response => {
            preview = response;
        });
        if (!this.isGemSession(session) || !this.gemSucceeded(status) || !preview) return;
        const after = await growth.washAttributes(preview.tlLibs ?? [], gear.washValues);
        if (!this.isGemSession(session)) return;
        const result = await ops.dialog({
            title: gear.name,
            content: [t.equipBefore, ...gear.effects, t.equipAfter, ...after].join('\n'),
            sureText: t.equipApplyWash, cancelText: t.equipKeepWash,
        });
        if (!this.isGemSession(session)) return;
        await this.finishEquipWrite(await confirmEquipWash(growth, preview.equipId ?? gear.baseId, result === 'confirm', this), session);
    }

    private async confirmEquipWrite(
        title: string, content: string, ops: IRoleGemOperations, session: number, write: () => Promise<GameRequestStatus>,
    ): Promise<void> {
        const choice = await ops.dialog({ title, content, sureText: title });
        if (choice === 'confirm' && this.isGemSession(session)) await this.finishEquipWrite(await write(), session);
    }

    private async finishEquipWrite(status: GameRequestStatus, session: number): Promise<void> {
        if (!this.isGemSession(session) || !this.gemSucceeded(status)) return;
        this.selectedSocket = null;
        this.tip(ROLE_TEXTS.equipChanged);
        await this.refresh(false);
    }

    private async manageGem(
        gem: IRoleGemEntry, ops: IRoleGemOperations, growth: IRoleGrowthOperations, session: number,
    ): Promise<void> {
        const state = await growth.gem(gem.gemId);
        if (!state || !this.isGemSession(session)) return;
        const t = ROLE_TEXTS;
        const transition = gemLockTransition(state.lock);
        const label = transition.locked ? t.gemUnlock : t.gemLock;
        const canRefine = state.refineCost > 0 || !!state.pendingAttribute;
        const choice = await ops.dialog({
            title: gem.name, content: gem.desc || gem.name, sureText: label,
            cancelText: canRefine ? t.gemRefine : undefined,
        });
        if (!this.isGemSession(session)) return;
        if (choice === 'alternate' && canRefine) {
            await this.refineGem(gem, state, ops, growth, session);
        } else if (choice === 'confirm') {
            if (transition.confirmWorn) {
                const unlock = await ops.dialog({ title: label, content: t.gemUnlockWorn, sureText: label });
                if (unlock !== 'confirm' || !this.isGemSession(session)) return;
            }
            await this.finishGemWrite(await requestGemLock(growth, gem.gemId, transition.targetLock, this), session);
        }
    }

    private async refineGem(
        gem: IRoleGemEntry, state: IRoleGemGrowth, ops: IRoleGemOperations, growth: IRoleGrowthOperations, session: number,
    ): Promise<void> {
        const t = ROLE_TEXTS;
        const refineType = state.lock >= 2 ? 2 : 1;
        let candidate = state.pendingAttribute;
        let saveType = refineType;
        if (!candidate) {
            const choice = await ops.dialog({
                title: t.gemRefine,
                content: [t.gemRefineCost(state.refineCost), refineType === 2 ? t.gemRefineWorn : ''].filter(Boolean).join('\n'),
                sureText: t.gemRefine,
            });
            if (!this.isGemSession(session) || choice !== 'confirm') return;
            const status = await growth.request('CmdGemRefineReqMsg', { id: gem.gemId, type: refineType }, this);
            if (!this.isGemSession(session) || !this.gemSucceeded(status)) return;
            const updated = await growth.gem(gem.gemId);
            if (!this.isGemSession(session)) return;
            candidate = updated?.pendingAttribute ?? '';
            saveType = 1;
            if (!candidate) {
                await this.refresh(false);
                return;
            }
        }
        const decision = await ops.dialog({
            title: t.gemRefine,
            content: [t.gemOldAttr(gem.desc), t.gemNewAttr(candidate)].join('\n'),
            sureText: t.gemSaveAttr, cancelText: t.gemDiscardAttr,
        });
        if (!this.isGemSession(session)) return;
        if (!decision) {
            await this.refresh(false);
            return;
        }
        await this.finishGemWrite(await growth.request('CmdGemRefineSaveReqMsg', {
            id: gem.gemId, type: decision === 'confirm' ? saveType : 0,
        }, this), session);
    }

    private async finishGemWrite(status: GameRequestStatus, session: number): Promise<void> {
        if (!this.isGemSession(session) || !this.gemSucceeded(status)) return;
        this.selectedSocket = null;
        this.tip(ROLE_TEXTS.gemChanged);
        await this.refresh(false);
    }

    private showSelectedBag(): void {
        if (this.selectedBag === 1 && this.gemFilter.id) {
            this.emitOutput({ kind: RoleOutput.ShowBag, tab: 1, filter: this.gemFilter.id, filterName: this.gemFilter.name });
            return;
        }
        this.emitOutput({ kind: RoleOutput.ShowBag, tab: this.selectedBag });
    }

    private isGemSession(session: number): boolean {
        return !this.isDisposed && session === this.gemSession;
    }

    private gemSucceeded(status: GameRequestStatus): boolean {
        if (status === NetRequestStatus.Ok) return true;
        this.tip(roleRequestTip(status));
        return false;
    }
    private selectBag(tab: RoleBagTabId): void {
        if (!isRoleBagTabReady(tab)) { this.tip(ROLE_TEXTS.bagTabMissing); return; }
        this.selectionRevision++;
        this.selectedBag = tab;
        if (tab !== 1) this.selectedSocket = null;
        this.emitOutput({ kind: RoleOutput.SelectBag, tab });
        this.showSelectedBag();
    }
    private tip(text: string): void {
        this.emitOutput({ kind: RoleOutput.Tip, text });
    }
    private emitOutput(output: RoleOutputEvent<T>): void {
        EventMgr.instance.emit(RoleEvent.Output, output);
    }
}
