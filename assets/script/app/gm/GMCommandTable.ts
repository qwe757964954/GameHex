import { devLog } from '../../framework/log/DevLog';
import { game, profiler } from 'cc';
import { GameRoute } from '../../core/runtime/GameRoute';
import { EventMgr } from '../../framework/event/EventMgr';
import { FW } from '../../framework/FW';
import { Log } from '../../framework/log/Log';
import { ProcedureManager } from '../../framework/procedure/ProcedureManager';
import { HERO_OBTAIN_DEMO_USER_DATA } from '../card/HeroObtainData';
import { HeroObtainPage } from '../card/view/HeroObtainPage';
import { RequestGmList, RequestSystemGm } from '../generated/requestMsg/RequestSystemMsg';
import { GameNet } from '../net/GameNet';
import { ZCGameUiEvent, type IZCDebugDrawCardResult } from '../zcds/application/ZCGameHudEvents';
import { NetRequestStatus } from '../net/RequestGuard';

export enum GMCategory {
    Common = 'common',
    Resource = 'resource',
    Battle = 'battle',
    Item = 'item',
    Hero = 'hero',
}

export enum GMCommandIcon {
    GoldBag = 'goldBag',
    FlipCard = 'flipCard',
    HeroCrown = 'heroCrown',
    ItemPouch = 'itemPouch',
    RubyGem = 'rubyGem',
    Diamond = 'diamond',
}

export interface GMCommandDef {
    gm: string;
    desc: string;
    category?: GMCategory;
    icon?: GMCommandIcon;
}

export interface IGMQuickIdDef {
    readonly id: number;
    readonly label: string;
}

export const GM_QUICK_IDS: readonly IGMQuickIdDef[] = Object.freeze([
    Object.freeze({ id: 3, label: '3经验' }),
    Object.freeze({ id: 6, label: '6钻石' }),
    Object.freeze({ id: 7, label: '7银币' }),
    Object.freeze({ id: 8, label: '8洗炼石' }),
    Object.freeze({ id: 9, label: '9体力' }),
    Object.freeze({ id: 10, label: '10充值币' }),
]);

export const GM_CATEGORY_TABS: readonly { readonly category: GMCategory; readonly label: string }[] = Object.freeze([
    Object.freeze({ category: GMCategory.Common, label: '常用' }),
    Object.freeze({ category: GMCategory.Resource, label: '资源' }),
    Object.freeze({ category: GMCategory.Battle, label: '战斗' }),
    Object.freeze({ category: GMCategory.Item, label: '道具' }),
    Object.freeze({ category: GMCategory.Hero, label: '英雄' }),
]);

const MAX_HISTORY_COUNT = 30;
const QUICK_ID_DEFAULT_AMOUNT = 10000;

export type GMHandler = (args: string[]) => void | Promise<void>;

export function inferGMCommandCategory(gm: string): GMCategory {
    const head = gm.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    if (head.includes('battle') || head === 'fps') {
        return GMCategory.Battle;
    }
    if (head.includes('hero') || head.includes('role')) {
        return GMCategory.Hero;
    }
    if (head.includes('diamond') || head.includes('coin') || head.includes('exp')) {
        return GMCategory.Resource;
    }
    if (head.includes('item') || head.includes('gem') || head === 'add' || head === 'consume') {
        return GMCategory.Item;
    }
    return GMCategory.Common;
}

export function inferGMCommandIcon(gm: string): GMCommandIcon {
    const head = gm.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    if (head.includes('gold') || head === 'addcoin') {
        return GMCommandIcon.GoldBag;
    }
    if (head.includes('card')) {
        return GMCommandIcon.FlipCard;
    }
    if (head.includes('hero') || head.includes('role')) {
        return GMCommandIcon.HeroCrown;
    }
    if (head.includes('gem')) {
        return GMCommandIcon.RubyGem;
    }
    if (head.includes('diamond') || head.includes('exp')) {
        return GMCommandIcon.Diamond;
    }
    return GMCommandIcon.ItemPouch;
}

export function filterGMCommands(list: readonly GMCommandDef[], category: GMCategory): GMCommandDef[] {
    if (category === GMCategory.Common) {
        return list.slice();
    }
    return list.filter((item) => (item.category ?? inferGMCommandCategory(item.gm)) === category);
}

/** 点击快捷资源 ID：若当前已是 addItem/add/consume 指令则替换资源 ID，否则填入默认发道具指令。 */
export function applyGMQuickId(currentInput: string, resId: number): string {
    const trimmed = currentInput.trim();
    const parts = trimmed ? trimmed.split(/\s+/) : [];
    const head = parts[0] ?? '';
    if (head === 'addItem' || head === 'add' || head === 'consume') {
        const count = parts[2] ?? String(QUICK_ID_DEFAULT_AMOUNT);
        return `${head} ${resId} ${count}`;
    }
    return `addItem ${resId} ${QUICK_ID_DEFAULT_AMOUNT}`;
}

export class GMCommandTable {
    static lastInput: string = 'addBattleGold 100000';

    private static _inited = false;
    private static _handlers = new Map<string, GMHandler>();
    private static _list: GMCommandDef[] = [];
    private static _serverList: GMCommandDef[] = [];
    private static _history: GMCommandDef[] = [];

    static onTip: ((message: string) => void) | null = null;
    static onToggleEntrance: ((visible: boolean) => void) | null = null;

    static tip(message: string): void {
        if (GMCommandTable.onTip) {
            GMCommandTable.onTip(message);
        } else {
            devLog('[GM]', message);
        }
    }

    static init(): void {
        if (GMCommandTable._inited) {
            return;
        }
        GMCommandTable._inited = true;
        GMCommandTable._handlers.clear();
        GMCommandTable._list = [];
        GMCommandTable._serverList = [];

        this.registerLocal('addBattleGold', (args) => {
            if (args.length !== 2 || !/^\d+$/.test(args[1]) || !Number.isSafeInteger(Number(args[1])) || Number(args[1]) <= 0) {
                GMCommandTable.tip('用法：addBattleGold <金币数量（正整数）>');
                return;
            }
            let message = '请先进入战斗并完成出生点选择';
            const onResult = (result: { message: string }) => {
                message = result.message;
            };
            EventMgr.instance.on(ZCGameUiEvent.DebugAddGoldResult, onResult, GMCommandTable);
            try {
                EventMgr.instance.emit(ZCGameUiEvent.DebugAddGold, Number(args[1]));
            } finally {
                EventMgr.instance.off(ZCGameUiEvent.DebugAddGoldResult, onResult, GMCommandTable);
            }
            GMCommandTable.tip(message);
        });
        this.registerLocal('addBattleCard', (args) => {
            if (args.length !== 3 || !/^\d+$/.test(args[1]) || !/^\d+$/.test(args[2])) {
                GMCommandTable.tip('用法：addBattleCard <卡牌ID> <翻格次数>');
                return;
            }
            let message = '请先进入战斗并完成出生点选择';
            const onResult = (result: IZCDebugDrawCardResult) => {
                message = result.message;
            };
            EventMgr.instance.on(ZCGameUiEvent.DebugDrawCardResult, onResult, GMCommandTable);
            try {
                EventMgr.instance.emit(ZCGameUiEvent.DebugDrawCard, { cardId: args[1], count: Number(args[2]) });
            } finally {
                EventMgr.instance.off(ZCGameUiEvent.DebugDrawCardResult, onResult, GMCommandTable);
            }
            GMCommandTable.tip(message);
        });
        this.registerLocal('fps', () => {
            if (profiler.isShowingStats()) {
                profiler.hideStats();
            } else {
                profiler.showStats();
            }
            GMCommandTable.tip(`fps显示:${profiler.isShowingStats() ? '开' : '关'} 帧率:${game.frameRate}`);
        });

        this.registerLocal('hideLog', () => {
            Log.hideLog();
            GMCommandTable.tip('已关闭打印（console.log/info/debug/trace）');
        });

        this.registerLocal('heroObtain', (args) => {
            const heroId = args[1] && /^\d+$/.test(args[1]) ? Number(args[1]) : HERO_OBTAIN_DEMO_USER_DATA.heroId;
            const current = args[2] && /^\d+$/.test(args[2]) ? Number(args[2]) : 53;
            const max = args[3] && /^\d+$/.test(args[3]) ? Number(args[3]) : 53;
            void HeroObtainPage.open({
                userData: { heroId, progressCurrent: current, progressMax: max },
            });
            GMCommandTable.tip(`打开「获得英雄」展示页 heroId=${heroId} ${current}/${max}`);
        });

        this.registerLocal('log', (args) => {
            const name = (args[1] ?? '').trim();
            const log = Log.tmLogsss.get(name);
            if (!log) {
                GMCommandTable.tip(`未找到日志 ${name}，可用:${Array.from(Log.tmLogsss.keys()).join('，')}`);
                return;
            }
            const next = !log.getEnabled();
            log.setEnabled(next);
            GMCommandTable.tip(`log ${name} -> ${next ? '打开' : '关闭'}`);
        });

        this.registerLocal('hideGMEntrance', () => {
            if (GMCommandTable.onToggleEntrance) {
                GMCommandTable.onToggleEntrance(false);
            }
            GMCommandTable.tip('已隐藏 GM 入口');
        });
        this.registerLocal('showGMEntrance', () => {
            if (GMCommandTable.onToggleEntrance) {
                GMCommandTable.onToggleEntrance(true);
            }
            GMCommandTable.tip('已显示 GM 入口');
        });

        this.registerLocal('TestCloseSocket', () => {
            const net = GameNet.instance;
            if (!net.isConnected) {
                GMCommandTable.tip('当前未连接 socket');
                return;
            }
            net.closeSocket();
            GMCommandTable.tip('已关闭 socket');
        });

        this.registerLocal('TestReconnectSocket', async () => {
            const socket = GameNet.instance.netSocket;
            if (!socket) {
                GMCommandTable.tip('网络未初始化');
                return;
            }
            const ok = await socket.reconnect();
            GMCommandTable.tip(ok ? 'Socket 重连成功' : 'Socket 重连失败');
        });

        this.registerLocal('testLogin', async () => {
            await GameNet.instance.resetNetState();
            ProcedureManager.navigate(GameRoute.Login);
        });

        GMCommandTable._list = [
            { gm: 'addBattleGold 100000', desc: '加对局金币', category: GMCategory.Battle, icon: GMCommandIcon.GoldBag },
            { gm: 'addBattleCard 68001 1', desc: '指定翻格卡', category: GMCategory.Battle, icon: GMCommandIcon.FlipCard },
            { gm: 'heroObtain', desc: '获得英雄展示', category: GMCategory.Hero, icon: GMCommandIcon.HeroCrown },
            { gm: 'addItem 10001 1', desc: '发道具资源', category: GMCategory.Item, icon: GMCommandIcon.ItemPouch },
            { gm: 'addGem 1000000 1 1', desc: '发宝石', category: GMCategory.Item, icon: GMCommandIcon.RubyGem },
            { gm: 'addDiamond 100000', desc: '加钻石', category: GMCategory.Resource, icon: GMCommandIcon.Diamond },
            { gm: 'addCoin 100000', desc: '加银币', category: GMCategory.Resource, icon: GMCommandIcon.GoldBag },
            { gm: 'addExp 100000', desc: '加经验', category: GMCategory.Resource, icon: GMCommandIcon.Diamond },
            { gm: 'add 10001 1', desc: '发道具', category: GMCategory.Item, icon: GMCommandIcon.ItemPouch },
            { gm: 'consume 10001 1', desc: '消耗物品', category: GMCategory.Item, icon: GMCommandIcon.ItemPouch },
            { gm: 'superRole', desc: '超级账号', category: GMCategory.Hero, icon: GMCommandIcon.HeroCrown },
            { gm: 'clearRole', desc: '清号', category: GMCategory.Hero, icon: GMCommandIcon.HeroCrown },
            { gm: 'fps', desc: '切换帧率', category: GMCategory.Battle, icon: GMCommandIcon.FlipCard },
            { gm: 'hideLog', desc: '关闭日志', category: GMCategory.Common, icon: GMCommandIcon.ItemPouch },
            { gm: 'log main', desc: '切换日志', category: GMCategory.Common, icon: GMCommandIcon.ItemPouch },
            { gm: 'hideGMEntrance', desc: '隐藏GM入口', category: GMCategory.Common, icon: GMCommandIcon.ItemPouch },
            { gm: 'showGMEntrance', desc: '显示GM入口', category: GMCategory.Common, icon: GMCommandIcon.ItemPouch },
            { gm: 'TestCloseSocket', desc: '断开连接', category: GMCategory.Common, icon: GMCommandIcon.ItemPouch },
            { gm: 'TestReconnectSocket', desc: '重新连接', category: GMCategory.Common, icon: GMCommandIcon.ItemPouch },
            { gm: 'testLogin', desc: '返回登录', category: GMCategory.Common, icon: GMCommandIcon.HeroCrown },
        ];
    }

    static getCommandList(): GMCommandDef[] {
        return GMCommandTable._list.concat(GMCommandTable._serverList);
    }

    static getHistory(): GMCommandDef[] {
        return GMCommandTable._history.slice();
    }

    static recordHistory(gm: string): void {
        const trimmed = gm.trim();
        if (!trimmed) {
            return;
        }
        const matched = GMCommandTable.getCommandList().find((item) => item.gm === trimmed);
        const entry: GMCommandDef = matched
            ? { ...matched }
            : {
                gm: trimmed,
                desc: '历史指令',
                category: inferGMCommandCategory(trimmed),
                icon: inferGMCommandIcon(trimmed),
            };
        GMCommandTable._history = [
            entry,
            ...GMCommandTable._history.filter((item) => item.gm !== trimmed),
        ].slice(0, MAX_HISTORY_COUNT);
    }

    static registerLocal(cmd: string, handler: GMHandler): void {
        GMCommandTable._handlers.set(cmd, handler);
    }

    static async execute(text: string): Promise<boolean> {
        const trimmed = text.trim();
        if (!trimmed) {
            return false;
        }
        GMCommandTable.lastInput = trimmed;
        GMCommandTable.recordHistory(trimmed);

        const parts = trimmed.split(/\s+/);
        const head = parts[0];

        const local = GMCommandTable._handlers.get(head);
        if (local) {
            try {
                await local(parts);
            } catch (error) {
                console.error('[GM] 本地指令执行失败', head, error);
                GMCommandTable.tip(`指令执行失败:${String(error)}`);
            }
            return true;
        }

        let failureTipShown = false;
        const status = await GameNet.sendRequest(() => new RequestSystemGm(
            { cmd: trimmed },
            GMCommandTable,
            (rsp: CmdSystemGmRspMsg) => {
                GMCommandTable.tip('GM指令发送成功');
                if (rsp?.tlCmdGoods?.length) {
                    FW.ShowReward(rsp.tlCmdGoods);
                }
            },
            () => {
                failureTipShown = true;
                GMCommandTable.tip('GM指令发送失败');
            },
        ), { tag: 'GM' });
        if (status === NetRequestStatus.Offline) {
            GMCommandTable.tip('未连接游戏服，服务器指令无法发送');
            return false;
        }
        if (status !== NetRequestStatus.Ok) {
            if (!failureTipShown) {
                GMCommandTable.tip('GM指令未确认（超时或网络忙）');
            }
            return false;
        }
        return true;
    }

    static requestServerList(onDone: (list: GMCommandDef[]) => void): void {
        void GameNet.sendRequest(() => new RequestGmList({}, GMCommandTable, (rsp: CmdGmListRspMsg) => {
            if (rsp && Array.isArray(rsp.cmd)) {
                GMCommandTable._serverList = rsp.cmd.map((item) => ({
                    gm: item.cmd,
                    desc: item.desc ?? '',
                    category: inferGMCommandCategory(item.cmd),
                    icon: inferGMCommandIcon(item.cmd),
                }));
            }
        }), { tag: 'GM' }).then(() => onDone(GMCommandTable.getCommandList()));
    }
}
