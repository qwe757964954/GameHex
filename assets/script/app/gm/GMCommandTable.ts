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

export interface GMCommandDef {
    gm: string;
    desc: string;
}

export type GMHandler = (args: string[]) => void | Promise<void>;

export class GMCommandTable {
    static lastInput: string = 'addItem';

    private static _inited = false;
    private static _handlers = new Map<string, GMHandler>();
    private static _list: GMCommandDef[] = [];
    private static _serverList: GMCommandDef[] = [];

    static onTip: ((message: string) => void) | null = null;
    static onToggleEntrance: ((visible: boolean) => void) | null = null;

    static tip(message: string): void {
        if (GMCommandTable.onTip) GMCommandTable.onTip(message);
        else devLog('[GM]', message);
    }

    static init(): void {
        if (GMCommandTable._inited) return;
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
            const onResult = (result: { message: string }) => { message = result.message; };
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
            const onResult = (result: IZCDebugDrawCardResult) => { message = result.message; };
            EventMgr.instance.on(ZCGameUiEvent.DebugDrawCardResult, onResult, GMCommandTable);
            try {
                EventMgr.instance.emit(ZCGameUiEvent.DebugDrawCard, { cardId: args[1], count: Number(args[2]) });
            } finally {
                EventMgr.instance.off(ZCGameUiEvent.DebugDrawCardResult, onResult, GMCommandTable);
            }
            GMCommandTable.tip(message);
        });
        this.registerLocal('fps', () => {
            if (profiler.isShowingStats()) profiler.hideStats();
            else profiler.showStats();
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
            if (GMCommandTable.onToggleEntrance) GMCommandTable.onToggleEntrance(false);
            GMCommandTable.tip('已隐藏 GM 入口');
        });
        this.registerLocal('showGMEntrance', () => {
            if (GMCommandTable.onToggleEntrance) GMCommandTable.onToggleEntrance(true);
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
            { gm: 'addBattleGold 100000', desc: '加自己对局金币' },
            { gm: 'addBattleCard 68001 1', desc: '指定翻格卡' },
            { gm: 'heroObtain', desc: '打开获得英雄展示页' },
            { gm: '3经验 6钻石 7银币', desc: '资源ID' },
            { gm: '8洗炼石 9体力 10充值币', desc: '资源ID' },
            { gm: 'addItem 10001 1', desc: '发道具资源' },
            { gm: 'add 10001 1', desc: '发道具' },
            { gm: 'addGem 1000000 1 1', desc: '发宝石' },
            { gm: 'addCoin 100000', desc: '加钻石' },
            { gm: 'addDiamond 100000', desc: '加钻石' },
            { gm: 'addExp 100000', desc: '加经验' },
            { gm: 'superRole', desc: '超级账号' },
            { gm: 'consume 10001 1', desc: '消耗物品' },
            { gm: 'clearRole', desc: '清号' },
            { gm: 'fps', desc: '切换帧率' },
            { gm: 'hideLog', desc: '关闭日志' },
            { gm: 'log main', desc: '切换日志' },
            { gm: 'hideGMEntrance', desc: '隐藏GM入口' },
            { gm: 'showGMEntrance', desc: '显示GM入口' },
            { gm: 'TestCloseSocket', desc: '断开连接' },
            { gm: 'TestReconnectSocket', desc: '重新连接' },
            { gm: 'testLogin', desc: '返回登录' },
        ];
    }

    static getCommandList(): GMCommandDef[] {
        return GMCommandTable._list.concat(GMCommandTable._serverList);
    }

    static registerLocal(cmd: string, handler: GMHandler): void {
        GMCommandTable._handlers.set(cmd, handler);
    }

    static async execute(text: string): Promise<boolean> {
        const trimmed = text.trim();
        if (!trimmed) return false;
        GMCommandTable.lastInput = trimmed;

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
                if (rsp?.tlCmdGoods?.length) FW.ShowReward(rsp.tlCmdGoods);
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
            if (!failureTipShown) GMCommandTable.tip('GM指令未确认（超时或网络忙）');
            return false;
        }
        return true;
    }

    static requestServerList(onDone: (list: GMCommandDef[]) => void): void {
        void GameNet.sendRequest(() => new RequestGmList({}, GMCommandTable, (rsp: CmdGmListRspMsg) => {
            if (rsp && Array.isArray(rsp.cmd)) {
                GMCommandTable._serverList = rsp.cmd.map((item) => ({ gm: item.cmd, desc: item.desc ?? '' }));
            }
        }), { tag: 'GM' }).then(() => onDone(GMCommandTable.getCommandList()));
    }
}