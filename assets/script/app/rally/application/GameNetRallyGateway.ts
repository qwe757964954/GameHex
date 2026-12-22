import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { toIdString } from '../../../core/value/Coerce';
import type { RequestMsg } from '../../../framework/net/RequestMsg';
import { NetFailureReason } from '../../../core/types/NetResult';
import { GameNet } from '../../net/GameNet';
import { ScopedNetSender, ScopedRequestStatus } from '../../net/ScopedNetSender';
import { WRITE_TIMEOUT_MS } from '../../net/Timeouts';
import type { IRallyGateway, IRallyGatewayOutcome } from './RallyRepository';
import {
    RequestAutoJoinSet,
    RequestAutoJoinStop,
    RequestRallyCreate,
    RequestRallyDisband,
    RequestRallyJoin,
    RequestRallyKick,
    RequestRallyList,
    RequestRallyQuit,
    RequestRallyStart,
    RequestTeamInvite,
    RequestTeamRecruitJoin,
    RequestTeamRecruitSend,
    RequestTeamReplyInvite,
} from './RequestRallyMsg';

const UINT64_TEXT = /^[1-9]\d{0,19}$/;
const UINT64_MAX = '18446744073709551615';
const CURSOR_TEXT = /^\d{1,20}$/;

function validId(value: string): boolean {
    return UINT64_TEXT.test(value) && (value.length < 20 || value <= UINT64_MAX);
}

function validUint(value: number): boolean {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
}

const warnedOnce = new Set<string>();
function warnOnce(reason: string): void {
    if (warnedOnce.has(reason)) return;
    warnedOnce.add(reason);
    console.warn(`[Rally] ${reason}`);
}

export class GameNetRallyGateway implements IRallyGateway {
    private readonly sender: ScopedNetSender;

    constructor(isOwnerCurrent: () => boolean = () => true, scope?: ResourceScope) {
        this.sender = new ScopedNetSender(() => GameNet.instance, this, {
            name: 'rally-gateway',
            scope,
            isAlive: isOwnerCurrent,
        });
    }

    dispose(): void {
        this.sender.dispose();
    }

    create(targetId: number): Promise<IRallyGatewayOutcome> {
        if (!validUint(targetId) || targetId === 0) throw new Error('[Rally] 非法目标 ID');
        return this.send('CmdRallyCreateReqMsg', receive => new RequestRallyCreate({ targetId }, this, receive), false);
    }

    list(levelMin: number, levelMax: number, cursor: string): Promise<IRallyGatewayOutcome> {
        if (!validUint(levelMin) || !validUint(levelMax) || !CURSOR_TEXT.test(cursor)) {
            throw new Error('[Rally] 非法列表查询参数');
        }
        return this.send('CmdRallyListReqMsg', receive => new RequestRallyList({ levelMin, levelMax, cursor }, this, receive), true);
    }

    join(teamId: string): Promise<IRallyGatewayOutcome> {
        this.assertId(teamId);
        return this.send('CmdRallyJoinReqMsg', receive => new RequestRallyJoin({ teamId }, this, receive), false);
    }

    start(teamId: string): Promise<IRallyGatewayOutcome> {
        this.assertId(teamId);
        return this.send('CmdRallyStartReqMsg', receive => new RequestRallyStart({ teamId }, this, receive), false);
    }

    disband(teamId: string): Promise<IRallyGatewayOutcome> {
        this.assertId(teamId);
        return this.send('CmdRallyDisbandReqMsg', receive => new RequestRallyDisband({ teamId }, this, receive), false);
    }

    quit(teamId: string): Promise<IRallyGatewayOutcome> {
        this.assertId(teamId);
        return this.send('CmdRallyQuitReqMsg', receive => new RequestRallyQuit({ teamId }, this, receive), false);
    }

    kick(teamId: string, memberId: string): Promise<IRallyGatewayOutcome> {
        this.assertId(teamId);
        this.assertId(memberId);
        return this.send('CmdRallyKickReqMsg', receive => new RequestRallyKick({ teamId, memberId }, this, receive), false);
    }

    setAutoJoin(joinTypes: readonly number[], count: number, attr: CmdBattleRoleAttr): Promise<IRallyGatewayOutcome> {
        if (!Array.isArray(joinTypes) || joinTypes.length === 0 || joinTypes.some(id => !validUint(id) || id === 0)) {
            throw new Error('[Rally] 非法自动加入类型');
        }
        if (!validUint(count) || count === 0) throw new Error('[Rally] 非法自动加入次数');
        if (!attr || typeof attr !== 'object') throw new Error('[Rally] 缺少出战数据');
        const payload = {
            joinTypes: Array.from(joinTypes),
            count,
            attr: this.attrPayload(attr),
        };
        return this.send('CmdAutoJoinSetReqMsg', receive => new RequestAutoJoinSet(payload, this, receive), false);
    }

    stopAutoJoin(): Promise<IRallyGatewayOutcome> {
        return this.send('CmdAutoJoinStopReqMsg', receive => new RequestAutoJoinStop({}, this, receive), false);
    }

    invite(targetId: string, battleType: number, battleId: number, attr: CmdBattleRoleAttr): Promise<IRallyGatewayOutcome> {
        this.assertId(targetId);
        this.assertBattle(battleType, battleId);
        const payload = {
            targetId,
            battleType,
            battleId,
            attr: this.attrPayload(attr),
        };
        return this.send('CmdTeamInviteReqMsg', receive => new RequestTeamInvite(payload, this, receive), false);
    }

    replyInvite(inviteId: string, agree: boolean, attr: CmdBattleRoleAttr | null): Promise<IRallyGatewayOutcome> {
        this.assertId(inviteId);
        const payload = attr
            ? { inviteId, agree, attr: this.attrPayload(attr) }
            : { inviteId, agree };
        return this.send('CmdTeamReplyInviteReqMsg', receive => new RequestTeamReplyInvite(payload, this, receive), false);
    }

    recruitSend(battleType: number, battleId: number, attr: CmdBattleRoleAttr | null): Promise<IRallyGatewayOutcome> {
        this.assertBattle(battleType, battleId);
        const payload = attr
            ? { battleType, battleId, attr: this.attrPayload(attr) }
            : { battleType, battleId };
        return this.send('CmdTeamRecruitSendReqMsg', receive => new RequestTeamRecruitSend(payload, this, receive), false);
    }

    recruitJoin(roleId: string, attr: CmdBattleRoleAttr): Promise<IRallyGatewayOutcome> {
        this.assertId(roleId);
        const payload = { roleId, attr: this.attrPayload(attr) };
        return this.send('CmdTeamRecruitJoinReqMsg', receive => new RequestTeamRecruitJoin(payload, this, receive), false);
    }

    private assertBattle(battleType: number, battleId: number): void {
        if (!validUint(battleType) || battleType === 0 || !validUint(battleId) || battleId === 0) {
            throw new Error('[Rally] 非法战斗类型或战斗 ID');
        }
    }

    private attrPayload(attr: CmdBattleRoleAttr): {
        roleId: string;
        attrKeys: string[];
        attrValues: number[];
        cards: number[];
        modifyList: number[];
    } {
        if (!attr || typeof attr !== 'object') throw new Error('[Rally] 缺少出战数据');
        return {
            roleId: toIdString(attr.roleId),
            attrKeys: Array.isArray(attr.attrKeys) ? attr.attrKeys.map(String) : [],
            attrValues: Array.isArray(attr.attrValues) ? attr.attrValues.map(Number) : [],
            cards: Array.isArray(attr.cards) ? attr.cards.map(Number) : [],
            modifyList: Array.isArray(attr.modifyList) ? attr.modifyList.map(Number) : [],
        };
    }

    private assertId(value: string): void {
        if (typeof value !== 'string' || !validId(value)) throw new Error('[Rally] 非法队伍或成员 ID');
    }

    private send(
        name: string,
        make: (receive: (response: unknown) => void) => RequestMsg<unknown, unknown>,
        allowRetry: boolean,
    ): Promise<IRallyGatewayOutcome> {
        return this.sender.send(
            receive => make(receive),
            {
                timeoutMs: WRITE_TIMEOUT_MS,
                expiresMs: WRITE_TIMEOUT_MS,
                tag: 'Rally',
                allowRetry,
                onBlock: (status, failure) => this.reportBlock(name, status, failure),
            },
        );
    }

    private reportBlock(
        name: string,
        status: Exclude<ScopedRequestStatus, ScopedRequestStatus.Ok>,
        failure: NetFailureReason | null,
    ): void {
        if (status === ScopedRequestStatus.Rejected) {
            console.warn(`[Rally] ${name} 被服务端拒绝：CmdTips 已提示原因`);
            return;
        }
        if (failure === NetFailureReason.Disposed || failure === NetFailureReason.OwnerChanged) return;
        if (failure === NetFailureReason.OwnerSwitched) {
            warnOnce('存档已切换 / 页面已关闭：请求没有发出');
            return;
        }
        if (failure === NetFailureReason.Offline) {
            warnOnce('网络未连接：请求没有发出');
            return;
        }
        if (failure === NetFailureReason.Cancelled || failure === NetFailureReason.SendFail) {
            warnOnce(`发送失败 ${name}（${failure}）：请求没有发出`);
            return;
        }
        warnOnce(`未确认 ${name}（${failure ?? '超时 / 无回包'}）：回包没到，服务端可能已执行`);
    }
}