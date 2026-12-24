import { RefUtil } from '../../framework/ref/RefUtil';
import { CacheMgr } from '../cache/CacheMgr';
import { toCount, toIdString, type GameRequestStatus, NetRequestStatus } from '../net/RequestGuard';
import type { ProtoInput } from '../../framework/net/RequestMsg';
import { cardRepository } from '../card/CardRepository';
import { readItemCounts } from '../card/ItemBag';
import { type IEquipRedDots, type IRoleBagEntry, type IRoleDecomposeOptions, type IRoleDecomposeResult, type IRoleEquipSlotData, type IRoleGemEntry, type IRoleSnapshot, type RoleBagTabId, type RoleGemChangeEvent, ROLE_EQUIP_PART_COUNT, type IRoleEquipCostFact, type IRoleEquipGrowth, type IRoleEquipPlan, type IRoleGemGrowth, type IRoleGrowthProtocol, RoleBagKind } from './RoleTypes';
import { type IGemAttrFact, ROLE_BAG_TAB_KINDS, buildEquipSlotPlan, buildGemSockets, buildRoleNavs, equipDisplayQuality, equipLevelAttackOf, equipLevelOf, equipPartIdOf, equipRankAttackOf, equipUpMark, gemFactsByOrder, gemSameAttrWorn, gemUpMark, normalizeEquipRows, sortBagEntries, visibleGemBagEntries } from './RoleTable';
import { buildEquipRedDots, emptyEquipRedDots, type IEquipPartCostFacts } from './RoleEquipRedDotTable';
import { EQUIP_DECOMPOSE_DEFAULT_GAIN_PER, equipDecomposeGain, summarizeDecompose } from './EquipDecomposeTable';
import { RoleGateway } from './RoleGateway';

import { HEAD_TABLE, ITEM_TABLE } from '../../core/config/TableNames';
import type { IRoleComposeQuality } from './RoleComposeView';
import { ROLE_TEXTS } from './RoleTexts';
import { EQUIP_EXTRA_ATTR_KEYS } from './RolePowerTable';
const GEM_LOCK_WEAR = 2;

const GOLD_ICON_PATH = 'icons/resource/图标_钻石';

function indexBy<T>(rows: readonly T[] | null | undefined, field: keyof T): Map<number, T> {
    const map = new Map<number, T>();
    for (const row of rows ?? []) {
        const key = toCount(row[field]);
        if (Number.isFinite(key)) map.set(key, row);
    }
    return map;
}

function equipRankKey(rank: number, qualityLevel: number): string {
    return `${rank}:${qualityLevel}`;
}

type ReportMissingConfig = (table: string, key: string) => void;

class RoleRepository {
    private _gemBag: IRoleGemEntry[] = [];
    private describeGem: (id: string) => IRoleGemEntry | null = () => null;
    private loadRevision = 0;
    private _equipBag: IRoleBagEntry[] = [];
    private _itemBag: IRoleBagEntry[] = [];
    private _equipSlots: IRoleEquipSlotData[] = [];
    private _decomposeResId = 0;
    private readonly gateway = new RoleGateway();

    reset(): void {
        this.loadRevision += 1;
        this._gemBag = [];
        this.describeGem = () => null;
        this._equipBag = [];
        this._itemBag = [];
        this._equipSlots = [];
        this._decomposeResId = 0;
    }

    async load(caller?: object): Promise<IRoleSnapshot> {
        const cachedPower = cardRepository.getCachedLineupPower();
        const revision = ++this.loadRevision;
        const missing = new Map<string, Set<string>>();
        const reportMissing: ReportMissingConfig = (table, key) => {
            let keys = missing.get(table);
            if (!keys) {
                keys = new Set();
                missing.set(table, keys);
            }
            keys.add(key);
        };
        const [{ bag: gemBag, describe }, equip, itemBag, power, leadInfo, towers] = await Promise.all([
            this.readGemBag(reportMissing),
            this.readEquipBag(reportMissing),
            this.readItemBag(reportMissing),
            cachedPower ?? cardRepository.loadLineupPower(),
            caller ? this.loadLeadInfo(caller) : undefined,
            caller ? this.loadTowers(caller) : undefined,
        ]);
        if (revision === this.loadRevision) {
            this._gemBag = gemBag;
            this.describeGem = describe;
            this._equipBag = equip.bag;
            this._equipSlots = equip.slots;
            this._decomposeResId = equip.decomposeResId;
            this._itemBag = itemBag;
            if (missing.size > 0) {
                const details = Array.from(missing, ([table, keys]) =>
                    `${table} [${Array.from(keys).join(', ')}]`).join(' | ');
                console.warn(`[RoleRepository] 缺少角色物品配置 ${details}`);
            }
        }

        return {
            ...(leadInfo ? { leadInfo } : {}),
            ...(towers ? { towers } : {}),
            power,
            navs: buildRoleNavs(),
            bagCounts: {
                1: gemBag.length,
                2: equip.bag.length,
                3: itemBag.length,
            },
        };
    }

    async loadLeadInfo(caller: object): Promise<Readonly<CmdLeadInfoRspMsg> | undefined> {
        let info: CmdLeadInfoRspMsg | undefined;
        const status = await this.requestGrowth('CmdLeadInfoReqMsg', {}, caller, response => {
            info = response;
        });
        return status === NetRequestStatus.Ok ? info : undefined;
    }

    async leadSkinModel(skinId: number): Promise<string | undefined> {
        const row: IRefleadSkin | null = await RefUtil.instance.getRefAsync('leadSkin', 'id', skinId);
        return row?.model || undefined;
    }

    async loadTowers(caller: object): Promise<readonly Readonly<CmdTowerDefence>[] | undefined> {
        let towers: readonly CmdTowerDefence[] | undefined;
        const status = await this.requestGrowth('CmdTowerDefenceInfoListReqMsg', {}, caller, response => {
            towers = response.infos ?? [];
        });
        return status === NetRequestStatus.Ok ? towers : undefined;
    }

    bagEntries(tab: RoleBagTabId): IRoleBagEntry[] {
        const kind = ROLE_BAG_TAB_KINDS[tab];
        // 宝石背包已镶嵌（装备中）的宝石隐藏不展示（2026-12-21）；findGem/findBagEntry 仍查全量 _gemBag。
        if (kind === 'gem') return sortBagEntries(visibleGemBagEntries(this._gemBag));
        // 装备背包已穿戴的装备隐藏不展示（2026-12-23）；findBagEntry/_equipBag 仍保留全量供详情/槽位查询。
        if (kind === 'equip') return sortBagEntries(this._equipBag.filter(entry => !entry.equipped));
        return sortBagEntries(this._itemBag);
    }

    decomposeCandidates(): IRoleBagEntry[] {
        return this.bagEntries(2).filter(entry =>
            entry.kind === RoleBagKind.Equip && !entry.equipped && !!entry.uniqueId);
    }

    decomposeSummary(ids: readonly (string | number)[]): {
        readonly ids: readonly string[];
        readonly count: number;
        readonly gain: number;
        readonly resId: number;
    } {
        const candidates = this.decomposeCandidates();
        const summary = summarizeDecompose(candidates.map(entry => ({
            uniqueId: entry.uniqueId ?? '',
            rank: entry.rank,
            quality: entry.quality,
            decompose: entry.decompose ?? 0,
            equipped: entry.equipped,
        })), ids.map(id => String(id ?? '')));
        return { ...summary, resId: this._decomposeResId };
    }

    decomposeEquips(
        ids: readonly (string | number)[],
        caller: object,
        options: IRoleDecomposeOptions = {},
    ): Promise<IRoleDecomposeResult> {
        return this.gateway.decomposeEquips(ids, caller, options);
    }

    equipParts(): readonly IRoleEquipSlotData[] {
        return this._equipSlots;
    }

    findGem(id: string): IRoleGemEntry | null {
        return this._gemBag.find(gem => gem.gemId === id) ?? this.describeGem(id);
    }

    findBagEntry(kind: RoleBagKind, uniqueIdOrResId: string | number): IRoleBagEntry | null {
        const idStr = String(uniqueIdOrResId);
        if (kind === RoleBagKind.Equip) {
            return this._equipBag.find(e => e.uniqueId === idStr || String(e.id) === idStr) ?? null;
        }
        if (kind === RoleBagKind.Gem) {
            return this._gemBag.find(e => (e as IRoleGemEntry).gemId === idStr || String(e.id) === idStr) ?? null;
        }
        return this._itemBag.find(e => String(e.resId) === idStr || String(e.id) === idStr) ?? null;
    }

    requestGrowth<K extends keyof IRoleGrowthProtocol>(
        proto: K, payload: ProtoInput<IRoleGrowthProtocol[K][0]>, caller: object,
        apply?: (response: IRoleGrowthProtocol[K][1]) => void,
    ): Promise<GameRequestStatus> {
        return this.gateway.requestGrowth(proto, payload, caller, apply);
    }

    async equipmentGrowth(bagId: string | null, partId: number | null): Promise<IRoleEquipGrowth | null> {
        const cache = CacheMgr.instance;
        const cmd = partId === null
            ? cache.getCmdEquipItem(bagId)
            : cache.getCmdEquipPart(partId)?.equip;
        if (!cmd) return null;
        const page = cache.getTlCmdRole()[0]?.selectEquipPage;
        const selected = page == null ? null : cache.getCmdEquipPage(page);
        const level = equipLevelOf(selected?.tlCmdEquip, toCount(cmd.baseId) || toCount(cmd.resId));
        const ref = RefUtil.instance;
        const [item, levelRow, nextLevel, rank, prevRank, nextRank, costConfig] = await Promise.all([
            ref.getRefAsync('equip', 'resId', cmd.resId),
            ref.getRefAsync('equipLevel', 'equipLevel', level),
            ref.getRefAsync('equipLevel', 'equipLevel', level + 1),
            ref.getRefAsync('equipRank', ['rank', 'qualityLevel'], cmd.rank, cmd.curQuality),
            ref.getRefAsync('equipRank', ['rank', 'qualityLevel'], cmd.rank, cmd.curQuality - 1),
            ref.getRefAsync('equipRank', ['rank', 'qualityLevel'], cmd.rank, cmd.curQuality + 1),
            ref.getRefAsync('gameConfig', 'key', 'equipAddQualityCostId'),
        ]) as Array<Record<string, unknown> | undefined>;
        if (!item) return null;
        const rankRow = rank ?? prevRank;
        const [drawings, qualityMaterial, libraries] = await Promise.all([
            ref.getRefAsync(ITEM_TABLE, 'resId', toCount(item.consumeId)),
            ref.getRefAsync(ITEM_TABLE, 'resId', toCount(costConfig?.value)),
            ref.getRefAllAsync('equipLib'),
        ]) as [Record<string, unknown> | undefined, Record<string, unknown> | undefined, Record<string, unknown>[]];
        const libById = indexBy(libraries, 'id');
        const amount = (name: unknown, id: unknown, count: unknown) => `${name ?? id} × ${toCount(count)}`;
        const counts = readItemCounts();
        const ownedGold = toCount(cache.getTlCmdRole()[0]?.gold);
        const costConfigId = toCount(costConfig?.value);
        const ownedMaterial = counts.get(String(costConfigId)) ?? 0;
        const drawingsId = toCount(item.consumeId);
        const costFact = (name: unknown, need: unknown, owned: number, icon: unknown): IRoleEquipCostFact => ({
            name: String(name ?? ''), need: toCount(need), owned, iconPath: String(icon ?? ''),
        });
        const gemEffects = partId === null ? [] : await this.gemEffectsOf(cmd.resId);
        return {
            id: toIdString(cmd.uniqueId),
            baseId: cmd.baseId,
            name: String(item.name ?? ''),
            level,
            rank: cmd.rank,
            worn: partId !== null,
            attack: toCount(levelRow?.attack) + toCount(rankRow?.attack),
            hpPercent: (toCount(levelRow?.hpPer) + toCount(rankRow?.hpPer)) / 100,
            nextAttack: nextLevel ? toCount(nextLevel.attack) + toCount(rankRow?.attack) : undefined,
            nextHpPercent: nextLevel ? (toCount(nextLevel.hpPer) + toCount(rankRow?.hpPer)) / 100 : undefined,
            nextRankAttack: nextRank ? toCount(levelRow?.attack) + toCount(nextRank.attack) : undefined,
            nextRankHpPercent: nextRank ? (toCount(levelRow?.hpPer) + toCount(nextRank.hpPer)) / 100 : undefined,
            effects: (cmd.tlEffects ?? []).map((id, index) =>
                `${libById.get(id)?.attribute ?? id} +${toCount(rankRow?.[EQUIP_EXTRA_ATTR_KEYS[index]])}`),
            gemEffects,
            washValues: EQUIP_EXTRA_ATTR_KEYS.map(key => toCount(rankRow?.[key])),
            levelCost: nextLevel ? [
                amount('钻石', 2, nextLevel.gold), amount(drawings?.name, item.consumeId, nextLevel.drawings),
            ] : [],
            qualityCost: rankRow && nextRank ? amount(qualityMaterial?.name, costConfig?.value, rankRow.cost) : null,
            washCost: rankRow && toCount(rankRow.libCount) >= 2
                ? amount(qualityMaterial?.name, costConfig?.value, rankRow.washCost) : null,
            rarityName: String(rankRow?.rarityName ?? ''),
            nextRarityName: nextRank ? String(nextRank.rarityName ?? '') : null,
            effectRows: (cmd.tlEffects ?? []).map((id, index) => {
                const key = EQUIP_EXTRA_ATTR_KEYS[index];
                const attr = String(libById.get(id)?.attribute ?? id);
                const cur = toCount(rankRow?.[key]);
                const next = nextRank ? toCount(nextRank[key]) : cur;
                return attr.includes('百分比')
                    ? { name: `${attr}：`, cur: String(cur), next: `${next}%` }
                    : { name: `${attr}：`, cur: `+${cur}`, next: `+${next}` };
            }),
            levelCostFacts: nextLevel ? [
                { name: '钻石', need: toCount(nextLevel.gold), owned: ownedGold, iconPath: GOLD_ICON_PATH },
                costFact(drawings?.name, nextLevel.drawings, counts.get(String(drawingsId)) ?? 0, drawings?.icon),
            ] : [],
            qualityCostFact: rankRow && nextRank
                ? costFact(qualityMaterial?.name, rankRow.cost, ownedMaterial, qualityMaterial?.icon) : null,
            washCostFact: rankRow && toCount(rankRow.libCount) >= 2
                ? costFact(qualityMaterial?.name, rankRow.washCost, ownedMaterial, qualityMaterial?.icon) : null,
        };
    }

    private async gemEffectsOf(equipResId: number): Promise<string[]> {
        const cache = CacheMgr.instance;
        const pageId = cache.getTlCmdRole()[0]?.selectEquipPage;
        if (pageId == null) return [];
        const row = cache.getCmdEquipPage(pageId)?.tlCmdEquip?.find(item => toCount(item.equipId) === equipResId);
        const out: string[] = [];
        for (const info of row?.tlCmdGemInfo ?? []) {
            const gemId = toIdString(info.gemId);
            if (!/^[1-9]\d*$/.test(gemId)) continue;
            const attrId = cache.getCmdGem(gemId)?.attribute || Number(gemId.slice(-4));
            if (!attrId) continue;
            const attr = await RefUtil.instance.getRefAsync('gemAttribute', 'id', attrId);
            let desc = String(attr?.modifyDesc ?? '');
            if (!desc) {
                const rows = await RefUtil.instance.getTlRefAsync('gemAttribute', ['quality', 'type'],
                    Math.floor(attrId / 1000) + 1, attrId % 1000);
                desc = String(rows?.[0]?.modifyDesc ?? '');
            }
            if (desc) out.push(desc);
        }
        return out;
    }

    async equipRedDots(): Promise<IEquipRedDots> {
        const cache = CacheMgr.instance;
        const role = cache.getTlCmdRole()[0];
        if (!role) return emptyEquipRedDots();
        const page = cache.getCmdEquipPage(toCount(role.selectEquipPage));
        const counts = readItemCounts();
        const ref = RefUtil.instance;
        const costConfig = await ref.getRefAsync('gameConfig', 'key', 'equipAddQualityCostId') as Record<string, unknown> | undefined;
        const ownedGold = toCount(role.gold);
        const ownedMaterial = counts.get(String(toCount(costConfig?.value))) ?? 0;
        const facts = await Promise.all(
            Array.from({ length: ROLE_EQUIP_PART_COUNT }, (_unused, index) =>
                this.equipPartCostFacts(index + 1, page, ref, ownedGold, ownedMaterial, counts)),
        );
        return buildEquipRedDots(facts);
    }

    private async equipPartCostFacts(
        partId: number,
        page: CmdEquipPage | undefined,
        ref: RefUtil,
        ownedGold: number,
        ownedMaterial: number,
        counts: ReadonlyMap<string, number>,
    ): Promise<IEquipPartCostFacts> {
        const cmd = CacheMgr.instance.getCmdEquipPart(partId)?.equip;
        if (!cmd) {
            return {
                partId, level: 0, hasNextLevel: false, nextLevelGold: 0, nextLevelDrawings: 0,
                nextRankCost: null, washLibCount: 0, washCost: null, ownedGold, ownedDrawings: 0, ownedMaterial,
            };
        }
        const level = equipLevelOf(page?.tlCmdEquip, toCount(cmd.baseId) || toCount(cmd.resId));
        const [item, nextLevel, rank, prevRank, nextRank] = await Promise.all([
            ref.getRefAsync('equip', 'resId', cmd.resId),
            ref.getRefAsync('equipLevel', 'equipLevel', level + 1),
            ref.getRefAsync('equipRank', ['rank', 'qualityLevel'], cmd.rank, cmd.curQuality),
            ref.getRefAsync('equipRank', ['rank', 'qualityLevel'], cmd.rank, cmd.curQuality - 1),
            ref.getRefAsync('equipRank', ['rank', 'qualityLevel'], cmd.rank, cmd.curQuality + 1),
        ]) as Array<Record<string, unknown> | undefined>;
        const rankRow = rank ?? prevRank;
        const drawingsId = toCount(item?.consumeId);
        return {
            partId,
            level,
            hasNextLevel: !!nextLevel,
            nextLevelGold: toCount(nextLevel?.gold),
            nextLevelDrawings: toCount(nextLevel?.drawings),
            nextRankCost: rankRow && nextRank ? toCount(rankRow.cost) : null,
            washLibCount: toCount(rankRow?.libCount),
            washCost: rankRow ? toCount(rankRow.washCost) : null,
            ownedGold,
            ownedDrawings: drawingsId > 0 ? counts.get(String(drawingsId)) ?? 0 : 0,
            ownedMaterial,
        };
    }

    async equipmentWashAttributes(ids: readonly number[], values: readonly number[]): Promise<readonly string[]> {
        const rows = await RefUtil.instance.getRefAllAsync('equipLib') as Record<string, unknown>[];
        const byId = indexBy(rows, 'id');
        return ids.map((id, index) => `${byId.get(id)?.attribute ?? id} +${values[index] ?? 0}`);
    }

    async equipPlans(): Promise<readonly IRoleEquipPlan[]> {
        const config = await RefUtil.instance.getRefAsync('gameConfig', 'key', 'gemTabOpen');
        const requirements: readonly number[] = Array.isArray(config?.value) ? config.value : [];
        const cache = CacheMgr.instance;
        const role = cache.getTlCmdRole()[0];
        if (!role) return [];
        const pages = cache.getTlCmdEquipPage();
        const pageIds = new Set([...requirements.map((_, index) => index + 1), ...pages.map(plan => plan.page)]);
        return Array.from(pageIds, page => {
            const plan = pages.find(row => row.page === page);
            const level = requirements[page - 1] ?? 0;
            return {
                page,
                name: plan?.name || ROLE_TEXTS.pageFallback(page),
                selected: role.selectEquipPage === page,
                lockedUntil: !plan && role.lv < level ? level : 0,
            };
        });
    }

    async gemFilters(): Promise<readonly { id: number; name: string }[]> {
        const rows = await RefUtil.instance.getRefAllAsync('gem') as Record<string, unknown>[];
        return (rows ?? []).map(row => ({ id: toCount(row.equipId), name: String(row.desc) }));
    }

    async gemComposeQualities(): Promise<readonly IRoleComposeQuality[]> {
        const rows = await RefUtil.instance.getRefAllAsync('gemQuality') as Record<string, unknown>[];
        return (rows ?? []).map(row => ({
            quality: toCount(row.quality),
            consume: toCount(row.consume),
            iconKey: String(row.icon ?? ''),
        }));
    }

    async gemGrowth(id: string): Promise<IRoleGemGrowth | null> {
        const cmd = CacheMgr.instance.getCmdGem(id);
        const gem = this.findGem(id);
        if (!cmd || !gem) return null;
        const ref = RefUtil.instance;
        const [quality, pending] = await Promise.all([
            ref.getRefAsync('gemQuality', 'quality', gem.quality),
            cmd.newAttribute ? ref.getRefAsync('gemAttribute', 'id', cmd.newAttribute) : null,
        ]) as Array<Record<string, unknown> | null>;
        return {
            lock: cmd.lock,
            refineCost: toCount(quality?.consume1),
            pendingAttribute: cmd.newAttribute ? String(pending?.modifyDesc ?? cmd.newAttribute) : '',
        };
    }

    async gemSkillName(skillId: number): Promise<string> {
        if (!skillId) return '';
        const row = await RefUtil.instance.getRefAsync('skillType', 'id', skillId) as { name?: unknown } | null;
        return typeof row?.name === 'string' ? row.name : '';
    }

    changeGem(change: RoleGemChangeEvent, caller: object): Promise<GameRequestStatus> {
        return this.gateway.changeGem(change, caller);
    }

    previewGemCompose(caller: object): Promise<{ status: GameRequestStatus; materials: readonly CmdGemPreview[] }> {
        return this.gateway.previewGemCompose(caller);
    }

    composeGems(caller: object): Promise<{ status: GameRequestStatus; rewards: CmdGoods[] }> {
        return this.gateway.composeGems(caller);
    }

    roleLevel(): number {
        const row = CacheMgr.instance.getTlCmdRole()[0];
        return row ? row.lv : 0;
    }

    private async readGemBag(reportMissing: ReportMissingConfig): Promise<{
        bag: IRoleGemEntry[];
        describe: (id: string) => IRoleGemEntry | null;
    }> {
        const [gemRows, qualityRows, attrRows, equipRows] = await Promise.all([
            RefUtil.instance.getRefAllAsync('gem'),
            RefUtil.instance.getRefAllAsync('gemQuality'),
            RefUtil.instance.getRefAllAsync('gemAttribute'),
            RefUtil.instance.getRefAllAsync('equip'),
        ]);
        const gemByResId = indexBy(gemRows as Array<Record<string, unknown>>, 'resId');
        const qualityByQ = indexBy(qualityRows as Array<Record<string, unknown>>, 'quality');
        const attrById = indexBy(attrRows as Array<Record<string, unknown>>, 'id');
        const equipByResId = normalizeEquipRows(equipRows as Array<Record<string, unknown>>);

        const cache = CacheMgr.instance;
        const pageId = cache.getTlCmdRole()[0]?.selectEquipPage;
        const page = pageId == null ? undefined : cache.getCmdEquipPage(pageId);

        const pageEquipByType = new Map<number, CmdEquip>();
        for (const row of page?.tlCmdEquip ?? []) {
            const type = equipByResId.get(toCount(row.equipId))?.equipType ?? 0;
            if (type > 0 && !pageEquipByType.has(type)) pageEquipByType.set(type, row);
        }

        const wornByType = new Map<number, { facts: (IGemAttrFact | null)[]; ids: Set<string> } | null>();
        const wornOf = (type: number): { facts: (IGemAttrFact | null)[]; ids: Set<string> } | null => {
            if (wornByType.has(type)) return wornByType.get(type) ?? null;
            const row = pageEquipByType.get(type);
            if (!row) {
                wornByType.set(type, null);
                return null;
            }
            const ids = new Set<string>();
            const entries = (row.tlCmdGemInfo ?? []).map(info => {
                const id = toIdString(info.gemId);
                if (!/^[1-9]\d*$/.test(id)) return { order: info.order, fact: null };
                ids.add(id);
                const attrId = cache.getCmdGem(id)?.attribute || Number(id.slice(-4));
                const attr = attrId > 0 ? attrById.get(attrId) : undefined;
                if (!attr) return { order: info.order, fact: null };
                return {
                    order: info.order,
                    fact: {
                        type: toCount(attr.type),
                        quality: toCount(attr.quality) || Math.floor(attrId / 1000) + 1,
                        skillId: toCount(attr.skillId),
                    } satisfies IGemAttrFact,
                };
            });
            const facts = gemFactsByOrder(entries);
            const worn = { facts, ids };
            wornByType.set(type, worn);
            return worn;
        };

        const describe = (gemId: string, cmd?: CmdGem, report?: ReportMissingConfig): IRoleGemEntry | null => {
            if (!/^[1-9]\d*$/.test(gemId)) return null;
            const attrId = cmd?.attribute || Number(gemId.slice(-4));
            const resId = cmd ? toCount(cmd.resId) : Number(gemId.slice(0, -4)) * 10000;
            const gem = gemByResId.get(resId);
            const attr = attrById.get(attrId);
            const quality = attr ? toCount(attr.quality) : Math.floor(attrId / 1000) + 1;
            const qualityRef = qualityByQ.get(quality);
            if (!gem) report?.('gem', `resId=${resId} (gemId=${gemId})`);
            if (!attr && attrId > 0) report?.('gemAttribute', `id=${attrId} (gemId=${gemId})`);
            if (!qualityRef) report?.('gemQuality', `quality=${quality} (gemId=${gemId})`);
            if (!gem || !qualityRef) return null;

            const current: IGemAttrFact | null = attr ? {
                type: toCount(attr.type),
                quality,
                skillId: toCount(attr.skillId),
            } : null;
            const worn = wornOf(toCount(gem.gemType));
            const wornOnCurrent = worn?.ids.has(gemId) ?? false;

            return {
                id: Number(gemId),
                gemId,
                equipId: toCount(gem.equipId),
                resId,
                kind: RoleBagKind.Gem,
                iconKey: String(qualityRef.icon ?? ''),
                iconPath: '',
                name: `${gem.desc ?? ''}·${qualityRef.desc ?? ''}`,
                desc: String(attr?.modifyDesc ?? ''),
                quality,
                rank: 0,
                count: cmd?.num ?? 0,
                equipped: !!cmd && toCount(cmd.lock) >= GEM_LOCK_WEAR,
                attrType: current?.type ?? 0,
                skillId: current?.skillId ?? 0,
                upMark: gemUpMark(current, worn?.facts ?? null, wornOnCurrent, cmd?.num ?? 0),
                masked: !wornOnCurrent && gemSameAttrWorn(current, worn?.facts ?? null),
            };
        };

        const bag: IRoleGemEntry[] = [];
        for (const cmd of CacheMgr.instance.getTlCmdGem()) {
            const row = cmd.num > 0 ? describe(toIdString(cmd.id), cmd, reportMissing) : null;
            if (row) bag.push(row);
        }
        return { bag, describe };
    }

    private async readEquipBag(reportMissing: ReportMissingConfig): Promise<{
        bag: IRoleBagEntry[];
        slots: IRoleEquipSlotData[];
        decomposeResId: number;
    }> {
        const [equipRows, rankRows, levelRows, gainConfig, costConfig] = await Promise.all([
            RefUtil.instance.getRefAllAsync('equip'),
            RefUtil.instance.getRefAllAsync('equipRank'),
            RefUtil.instance.getRefAllAsync('equipLevel'),
            RefUtil.instance.getRefAsync('gameConfig', 'key', 'equipDecomposeGainPer'),
            RefUtil.instance.getRefAsync('gameConfig', 'key', 'equipAddQualityCostId'),
        ]) as [
            Array<Record<string, unknown>>,
            Array<Record<string, unknown>>,
            Array<Record<string, unknown>>,
            Record<string, unknown> | undefined,
            Record<string, unknown> | undefined,
        ];
        const equipByResId = indexBy(equipRows, 'resId');

        const rankByKey = new Map<string, Record<string, unknown>>();
        for (const row of rankRows) {
            const key = equipRankKey(toCount(row.rank), toCount(row.qualityLevel));
            if (row) rankByKey.set(key, row);
        }
        const gainPer = toCount(gainConfig?.value) || EQUIP_DECOMPOSE_DEFAULT_GAIN_PER;
        const decomposeResId = toCount(costConfig?.value);

        const cache = CacheMgr.instance;
        const cmds = cache.getTlCmdEquipItem();
        const parts = cache.getTlCmdEquipPart();

        const equippedIds = new Set<number>();
        const wornByPart = new Map<number, CmdEquipItem>();
        for (const part of parts) {
            if (!part?.equip) continue;
            const partId = toCount(part.equipId);
            if (partId >= 1 && partId <= ROLE_EQUIP_PART_COUNT) wornByPart.set(partId, part.equip);
            equippedIds.add(toCount(part.equip.uniqueId));
            const resId = part.equip.resId;
            if (resId > 0 && !equipByResId.has(resId)) reportMissing('equip', `resId=${resId}`);
        }

        const pageId = cache.getTlCmdRole()[0]?.selectEquipPage;
        const pageRows = pageId == null ? [] : (cache.getCmdEquipPage(pageId)?.tlCmdEquip ?? []);
        const wornLevelByPart = new Map<number, number>();
        for (const [partId, worn] of wornByPart) {
            const level = equipLevelOf(pageRows, toCount(worn.baseId) || toCount(worn.resId));
            if (level > 0) wornLevelByPart.set(partId, level);
        }
        const qualityLevelOf = (cmd: CmdEquipItem): number =>
            toCount(cmd.curQuality) || toCount(equipByResId.get(toCount(cmd.resId))?.quality) || 1;
        const attackOf = (cmd: CmdEquipItem, partId: number, qualityLevel: number): number => {
            const level = wornLevelByPart.get(partId) ?? toCount(cmd.rank);
            return equipLevelAttackOf(levelRows, level) + equipRankAttackOf(rankRows, toCount(cmd.rank), qualityLevel);
        };

        const out: IRoleBagEntry[] = [];
        const seenUniqueIds = new Set<number>();
        const pushEquip = (cmd: CmdEquipItem, equipped: boolean) => {
            const resId = cmd.resId;
            const equip = equipByResId.get(resId);
            if (!equip) {
                reportMissing('equip', `resId=${resId}`);
                return;
            }
            const uniqueId = toCount(cmd.uniqueId);
            if (seenUniqueIds.has(uniqueId)) return;
            seenUniqueIds.add(uniqueId);
            const rank = toCount(cmd.rank);
            const qualityLevel = toCount(cmd.curQuality);
            const fallbackQuality = toCount(equip.quality) || 1;
            const quality = qualityLevel > 0
                ? equipDisplayQuality(rankRows, rank, qualityLevel, fallbackQuality)
                : fallbackQuality;
            const baseRank = rankByKey.get(equipRankKey(rank, toCount(cmd.baseQuality)))
                ?? (qualityLevel > 0 ? rankByKey.get(equipRankKey(rank, qualityLevel)) : undefined);
            const partId = equipPartIdOf(cmd, toCount(equip.equipType));
            const worn = !equipped && partId > 0 ? wornByPart.get(partId) ?? null : null;
            out.push({
                id: uniqueId,
                uniqueId: toIdString(cmd.uniqueId),
                resId,
                kind: RoleBagKind.Equip,
                iconKey: String(equip.icon ?? ''),
                iconPath: '',
                name: String(equip.name ?? ''),
                desc: '',
                quality,
                rank,
                decompose: equipDecomposeGain(toCount(baseRank?.decompose), toCount(cmd.costNum), gainPer),
                count: 1,
                equipped,
                upMark: !equipped && partId > 0 && equipUpMark(
                    { uniqueId, attack: attackOf(cmd, partId, qualityLevel) },
                    worn ? { uniqueId: toCount(worn.uniqueId), attack: attackOf(worn, partId, qualityLevelOf(worn)) } : null,
                ),
            });
        };

        for (const part of parts) {
            if (part.equip) pushEquip(part.equip, true);
        }
        for (const cmd of cmds) {
            pushEquip(cmd, equippedIds.has(toCount(cmd.uniqueId)));
        }

        const slots = this.buildEquipSlots(parts, equipRows, equipByResId, rankRows);
        return { bag: out, slots, decomposeResId };
    }

    private buildEquipSlots(
        parts: readonly unknown[],
        equipRows: readonly unknown[],
        equipByResId: ReadonlyMap<number, Record<string, unknown>>,
        rankRows: readonly unknown[],
    ): IRoleEquipSlotData[] {
        const cache = CacheMgr.instance;
        const pages = cache.getTlCmdEquipPage();
        const activePage = cache.getTlCmdRole()[0]?.selectEquipPage;
        const selected = pages.find(page => page.page === activePage);
        const selectedByPart = new Map((selected?.tlCmdEquip ?? []).map(row => [
            toCount(equipByResId.get(row.equipId)?.equipType), row,
        ]));
        return buildEquipSlotPlan(parts, pages, equipRows, rankRows).map(plan => {
            const row = selectedByPart.get(plan.partId);
            return {
                ...plan,
                level: plan.entry && row ? row.level : plan.level,
                sockets: plan.entry && selected && row ? buildGemSockets(selected.page, row.equipId, [selected]) : [],
            };
        });
    }

    private async readItemBag(reportMissing: ReportMissingConfig): Promise<IRoleBagEntry[]> {
        const [itemRows, headRows] = await Promise.all([
            RefUtil.instance.getRefAllAsync(ITEM_TABLE),
            RefUtil.instance.getRefAllAsync(HEAD_TABLE),
        ]);
        const headByResId = indexBy(headRows as Array<Record<string, unknown>>, 'resId');
        const itemByResId = indexBy(itemRows as Array<Record<string, unknown>>, 'resId');
        const counts = await readItemCounts();

        const out: IRoleBagEntry[] = [];
        for (const [resIdStr, count] of counts) {
            const resId = toCount(resIdStr);
            const item = itemByResId.get(resId);
            if (!item) {
                if (!headByResId.has(resId)) reportMissing(ITEM_TABLE, `resId=${resIdStr}`);
                continue;
            }
            out.push({
                id: resId,
                resId,
                kind: RoleBagKind.Item,
                iconKey: '',
                iconPath: String(item.icon ?? ''),
                name: String(item.name ?? ''),
                desc: String(item.desc ?? ''),
                quality: toCount(item.quality) || 1,
                rank: 0,
                count: Math.max(1, count),
                equipped: false,
                upMark: false,
            });
        }
        return out;
    }
}

export const roleRepository = new RoleRepository();
