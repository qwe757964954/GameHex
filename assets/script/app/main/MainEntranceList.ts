import { _decorator, CCInteger, Component, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { MS_PER_DAY } from '../../core/time/TimeMs';
import { ART_ROOT } from '../ArtPaths';
import { createSessionSpriteFrameCache } from '../common/SpriteFrameCache';
import { HeadArt } from '../HeadArt';
import { IconArtResolver, loadIconByKey } from '../HeadArtModel';
import { RefUtil } from '../../framework/ref/RefUtil';
import { CacheMgr } from '../cache/CacheMgr';
import { toCount } from '../net/RequestGuard';
import { PopupManager } from '../../framework/ui/PopupManager';
import type { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { FirstRechargePage } from '../firstRecharge/FirstRechargePage';
import { FriendPage } from '../friend/FriendPage';
import { GiftPage } from '../gift/GiftPage';
import { MonthCardGiftPage } from '../monthcard/MonthCardGiftPage';
import { SevenDayPage } from '../sevenDay/SevenDayPage';
import { BattleTokenPage } from '../battletoken/BattleTokenPage';
import { LayerActivityPage } from '../activity/LayerActivityPage';
import { LimitTimeActPage } from '../limitTimeAct/LimitTimeActPage';
import { MailPage } from '../mail/MailPage';
import { WallPage } from '../wall/view/WallPage';
import { ChatPage } from '../chat/ChatPage';
import { MainTabHost } from './MainTabHost';
import { RedDot } from '../common/RedDot';
import { resolveAllRdExprs, type RdExprResolveResult } from '../rd/RdExprResolver';
import { RdExprBinding } from '../rd/RedDotBinding';
import { EntrancePopupKey, resolveEntranceRoute, EntranceRoute } from './MainEntranceRoute';
import {
    collectEntranceItems,
    EntranceBelond,
    ENTRANCE_ITEM_SIZE,
    ENTRANCE_SIDE_LAYOUT,
    MainEntranceItem,
    normalizeBelond,
    OpenRowLike,
} from './MainEntranceTypes';
import { EMPTY_ENTRANCE_PLAYER_STATE, indexOpenRowsByRefId, isEntranceRowVisible, type EntrancePlayerState } from './MainEntranceVisible';
import { isLevelPassed } from './BattleLevelPassed';

import { OPEN_TABLE } from '../../core/config/TableNames';
const { ccclass, property } = _decorator;

const ENTRANCE_ART_ROOT = `${ART_ROOT}/activityIcon`;

const ENTRANCE_RED_DOT_NAME = 'RedDot';

const FIRST_RECHARGE_TABLE = 'firstRechargeNew';

@ccclass('MainEntranceList')
export class MainEntranceList extends Component {
    @property({ type: CCInteger, tooltip: 'belond：2=左侧，3=右侧' })
    belond: number = EntranceBelond.Left;

    private static readonly POPUP_CLASSES: Partial<Record<EntrancePopupKey, new () => PopupBase>> = {
        [EntrancePopupKey.FirstRecharge]: FirstRechargePage,
        [EntrancePopupKey.SevenDay]: SevenDayPage,
        [EntrancePopupKey.MonthCardGift]: MonthCardGiftPage,
        [EntrancePopupKey.Gift]: GiftPage,
        [EntrancePopupKey.Activity]: LayerActivityPage,
        [EntrancePopupKey.BattleToken]: BattleTokenPage,
        [EntrancePopupKey.Friend]: FriendPage,
        [EntrancePopupKey.Mail]: MailPage,
        [EntrancePopupKey.Chat]: ChatPage,
        [EntrancePopupKey.LimitTimeBuy]: LimitTimeActPage,
        [EntrancePopupKey.Wall]: WallPage,
    };

    private items: MainEntranceItem[] = [];
    private readonly frames = new Map<string, SpriteFrame | null>();
    private readonly iconSprites = new Map<Node, Sprite>();
    private list: VirtualScrollView | null = null;
    private loading = false;

    private rdExprByRefId: ReadonlyMap<number, string> = new Map();

    private readonly redDots = new Map<Node, RedDot>();

    private readonly rdBindings = new Map<RedDot, RdExprBinding>();

    private warnedMissingRedDot = false;

    onLoad(): void {
        const list = this.node.getComponent(VirtualScrollView);
        this.list = list;

        list.renderItemFn = (node, index) => this.renderItem(node, index);
        list.onItemClickFn = (_node, index) => this.onItemClick(index);

        CacheMgr.instance.setEventUpdate('CmdRole', this, this.onRoleCacheUpdate);
        void this.reload();
    }

    private onRoleCacheUpdate = (): void => {
        void this.reload();
    };

    onDestroy(): void {
        CacheMgr.instance.removeEventUpdate('CmdRole', this, this.onRoleCacheUpdate);
        for (const binding of this.rdBindings.values()) binding.unbind();
        this.rdBindings.clear();
        this.redDots.clear();
    }

    async reload(): Promise<void> {
        if (this.loading) return;
        this.loading = true;
        try {
            const openRows = (await RefUtil.instance.getRefAllAsync(OPEN_TABLE)) as OpenRowLike[];

            const state = await this.resolvePlayerState();
            const byRefId = indexOpenRowsByRefId(openRows);

            this.items = collectEntranceItems(openRows, normalizeBelond(this.belond), (row) =>
                isEntranceRowVisible(row, byRefId, state),
            );

            this.rdExprByRefId = buildEntranceRdExprs(openRows);

            const resolver = await HeadArt.loadIconArtResolver();
            await Promise.all(this.items.map((item) => this.loadFrame(item, resolver)));
            if (!this.isValid) return;

            this.applyList();
        } catch (error) {
            console.error('[MainEntranceList] 入口列表加载失败', error);
        } finally {
            this.loading = false;
        }
    }

    private async resolvePlayerState(): Promise<EntrancePlayerState> {
        let role: CmdRole | null = null;
        try {
            const rows = CacheMgr.instance.getTlCmdRole() ?? [];
            role = rows.find((row) => row != null) ?? null;
        } catch (error) {
            console.warn('[MainEntranceList] CmdRole 缓存不可用', error);
        }

        if (!role) {
            console.warn('[MainEntranceList] 拿不到 CmdRole，入口按「未登录」口径过滤。');
            return EMPTY_ENTRANCE_PLAYER_STATE;
        }

        const rechargeCount = toCount(role.recharge);
        const firstRechargeId = toCount(role.cmdFirstRechargeInfo?.id);
        const firstRechargeNextExists =
            rechargeCount > 0 && firstRechargeId > 0 ? await firstRechargeTierExists(firstRechargeId + 1) : true;

        return {
            hasRole: true,
            roleLevel: toCount(role.lv),
            createdDays: createdDaysOf(toCount(role.createTime), Date.now()),
            rechargeCount,
            firstRechargeId,
            firstRechargeNextExists,
            audit: false,
            guardExists: false,
            lotteryOpenIds: [],
            miningShow: role.miningShow === true,
            dailyShareShow: false,
            osRankShow: false,
            isLevelPassed,
            isTerritoryLevelPassed: () => false,
            isTerritoryLevelActivated: () => false,
        };
    }

    private applyList(): void {
        const list = this.list;
        if (!list || !list.isValid) return;

        list.refreshList(this.items);

        const layout = ENTRANCE_SIDE_LAYOUT[normalizeBelond(this.belond)];
        if (layout.startAtTail) list.scrollToBottom(false);
        else list.scrollToTop(false);
    }

    private async loadFrame(item: MainEntranceItem, resolver: IconArtResolver): Promise<void> {
        if (this.frames.has(item.iconKey)) return;
        const frame = await loadIconByKey(item.iconKey, resolver, loadEntranceSprite);
        this.frames.set(item.iconKey, frame ?? null);
        if (!frame) console.warn(`[MainEntranceList] 入口图标取不到：${item.iconKey}`);
    }

    private renderItem(node: Node, index: number): void {
        const item = this.items[index];
        const frame = item ? (this.frames.get(item.iconKey) ?? null) : null;

        this.applyEntranceRedDot(node, item);

        const sprite = this.spriteOf(node);
        if (!sprite) return;

        sprite.trim = false;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = frame;

        const ut = sprite.node.getComponent(UITransform);
        if (!ut) return;
        const raw = frame?.originalSize;
        if (!raw || raw.width <= 0 || raw.height <= 0) {
            ut.setContentSize(ENTRANCE_ITEM_SIZE, ENTRANCE_ITEM_SIZE);
            return;
        }
        const fit = Math.min(ENTRANCE_ITEM_SIZE / raw.width, ENTRANCE_ITEM_SIZE / raw.height);
        ut.setContentSize(raw.width * fit, raw.height * fit);
    }

    private applyEntranceRedDot(node: Node, item: MainEntranceItem | undefined): void {
        const redDot = this.redDotOf(node);
        if (!redDot) return;

        const expr = item ? (this.rdExprByRefId.get(item.refId) ?? '') : '';
        const binding = this.bindingOf(redDot);
        if (binding.currentExpr === expr) return;
        binding.bind(expr);
    }

    private redDotOf(node: Node): RedDot | null {
        const cached = this.redDots.get(node);
        if (cached && cached.isValid) return cached;

        const found = node.getChildByName(ENTRANCE_RED_DOT_NAME)?.getComponent(RedDot) ?? null;
        if (!found) {
            if (!this.warnedMissingRedDot) {
                this.warnedMissingRedDot = true;
                console.warn(
                    `[MainEntranceList] ${node.name} 下没有 ${ENTRANCE_RED_DOT_NAME}（RedDot），`
                    + '入口红点不会显示 —— 检查 ArenaRoot.prefab 的左侧/右侧入口条目模板。',
                );
            }
            return null;
        }
        this.redDots.set(node, found);
        return found;
    }

    private bindingOf(redDot: RedDot): RdExprBinding {
        let binding = this.rdBindings.get(redDot);
        if (!binding) {
            binding = new RdExprBinding(redDot);
            this.rdBindings.set(redDot, binding);
        }
        return binding;
    }

    private spriteOf(node: Node): Sprite | null {
        const cached = this.iconSprites.get(node);
        if (cached && cached.isValid) return cached;
        const sprite = node.getChildByName('Icon')?.getComponent(Sprite) ?? null;
        if (sprite) this.iconSprites.set(node, sprite);
        return sprite;
    }

    private onItemClick(index: number): void {
        const item = this.items[index];
        if (!item) return;

        const route = resolveEntranceRoute(item.url);
        if (route.kind === EntranceRoute.None) {
            console.warn(
                `[MainEntranceList] 入口 refId=${item.refId}（${item.url || '未配置 url'}）还没有界面，忽略点击`,
            );
            return;
        }

        void this.openPopupRoute(route.key, item);
    }

    private async openPopupRoute(key: EntrancePopupKey, item: MainEntranceItem): Promise<void> {
        if (key === EntrancePopupKey.Role) {
            const host = this.node.scene?.getComponentInChildren(MainTabHost);
            if (!host) {
                console.error(`[MainEntranceList] 入口 refId=${item.refId} 要切角色页，但场景里没有 MainTabHost`);
                return;
            }
            host.switchToRoleMain();
            return;
        }

        const cls = MainEntranceList.POPUP_CLASSES[key];
        const manager = PopupManager.inst;
        if (!cls) {
            console.error(`[MainEntranceList] 入口 refId=${item.refId} 路由 ${key}，但没有配置弹窗类`);
            return;
        }
        const popup = await manager.openAsync(cls);
        if (!popup) console.error(`[MainEntranceList] 入口 refId=${item.refId} 的弹窗 ${key} 打开失败`);
    }
}

function createdDaysOf(createTimeMs: number, nowMs: number): number {
    if (!Number.isFinite(createTimeMs) || createTimeMs <= 0) return 0;
    const created = startOfLocalDay(createTimeMs);
    const today = startOfLocalDay(nowMs);
    return Math.max(1, Math.round((today - created) / MS_PER_DAY) + 1);
}

function startOfLocalDay(timeMs: number): number {
    const date = new Date(timeMs);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
}

async function firstRechargeTierExists(tierId: number): Promise<boolean> {
    try {
        const rows = (await RefUtil.instance.getRefAllAsync(FIRST_RECHARGE_TABLE)) as { id?: unknown }[];
        return (rows ?? []).some((row) => toCount(row?.id) === tierId);
    } catch (error) {
        console.warn('[MainEntranceList] 读 firstRechargeNew 失败，首充入口按已买完处理', error);
        return false;
    }
}

function buildEntranceRdExprs(rows: readonly OpenRowLike[]): ReadonlyMap<number, string> {
    const out = new Map<number, string>();
    let resolved: Map<number, RdExprResolveResult>;
    try {
        resolved = resolveAllRdExprs(rows);
    } catch (error) {
        console.error('[MainEntranceList] 红点表达式聚合失败，入口红点全部按「无」处理', error);
        return out;
    }

    const warned = new Set<string>();
    for (const [refId, result] of resolved) {
        if (result.expr) out.set(refId, result.expr);
        for (const warning of result.warnings) {
            if (warned.has(warning)) continue;
            warned.add(warning);
            console.warn(`[MainEntranceList] open.json 红点配置：${warning}`);
        }
    }
    return out;
}

const entranceCache = createSessionSpriteFrameCache('MainEntranceList');

function loadEntranceSprite(name: string, root: string = ENTRANCE_ART_ROOT): Promise<SpriteFrame | null> {
    return entranceCache.loadNamed(name, root);
}
