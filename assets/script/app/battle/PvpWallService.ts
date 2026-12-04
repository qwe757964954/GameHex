import { RequestMsg, type ProtoInput } from '../../framework/net/RequestMsg';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus } from '../../core/types/NetResult';

export interface IPvpWallInfo {
    readonly wall: Readonly<CmdPvpWall>;
    readonly skills: readonly Readonly<CmdPvpWallSkill>[];
    readonly skinStars: readonly Readonly<CmdPvpWallSkinStar>[];
}

class RequestPvpWall<TRequest, TResponse> extends RequestMsg<TRequest, TResponse> {
    constructor(
        private readonly protoName: ReqMsgProtoName,
        body: TRequest | ProtoInput<TRequest>,
        caller: object,
        receive: (response: TResponse) => void,
    ) {
        super(body, caller, receive);
        this.allowRetry = protoName === 'CmdPvpWallInfoListReqMsg';
    }

    getReqMsgProtoName(): ReqMsgProtoName {
        return this.protoName;
    }
}

async function send<TRequest, TResponse>(
    protoName: ReqMsgProtoName, body: TRequest | ProtoInput<TRequest>, caller: object,
): Promise<TResponse | null> {
    let response: TResponse | null = null;
    const status = await GameNet.instance.request(() => new RequestPvpWall<TRequest, TResponse>(
        protoName, body, caller, value => { response = value; },
    ), { tag: 'PvpWallService' });
    return status === NetRequestStatus.Ok ? response : null;
}

function isUInt32(value: number): boolean {
    return Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
}

function readWall(wall: CmdPvpWall | null | undefined): Readonly<CmdPvpWall> | null {
    return wall && isUInt32(wall.level) && isUInt32(wall.selectType) ? wall : null;
}

function isWallSkill(skill: CmdPvpWallSkill | null | undefined): skill is CmdPvpWallSkill {
    return !!skill && isUInt32(skill.id) && isUInt32(skill.level);
}

function isSkinStar(skinStar: CmdPvpWallSkinStar | null | undefined): skinStar is CmdPvpWallSkinStar {
    return !!skinStar && isUInt32(skinStar.type) && isUInt32(skinStar.star);
}

/** 由调用方持有响应。请求失败、取消或响应无效时返回 null。*/
export async function fetchWallInfo(caller: object): Promise<IPvpWallInfo | null> {
    const response = await send<CmdPvpWallInfoListReqMsg, CmdPvpWallInfoListRspMsg>(
        'CmdPvpWallInfoListReqMsg', {}, caller);
    if (!response) return null;
    const wall = readWall(response.wall);
    const skills = response.skills ?? [];
    const skinStars = response.skinStars ?? [];
    if (!wall || !Array.isArray(skills) || !skills.every(isWallSkill)
        || !Array.isArray(skinStars) || !skinStars.every(isSkinStar)) return null;
    return { wall, skills, skinStars };
}

export async function upgradeWall(caller: object): Promise<Readonly<CmdPvpWall> | null> {
    const response = await send<CmdPvpWallUpLevelReqMsg, CmdPvpWallUpLevelRspMsg>(
        'CmdPvpWallUpLevelReqMsg', {}, caller);
    return readWall(response?.wall);
}

export async function upgradeWallSkill(id: number, caller: object): Promise<Readonly<CmdPvpWallSkill> | null> {
    if (!isUInt32(id)) return null;
    const response = await send<CmdPvpWallUpSkillLevelReqMsg, CmdPvpWallUpSkillLevelRspMsg>(
        'CmdPvpWallUpSkillLevelReqMsg', { id }, caller);
    const skill = response?.skill;
    return isWallSkill(skill) && skill.id === id ? skill : null;
}

export async function upgradeWallSkin(wallType: number, caller: object): Promise<Readonly<CmdPvpWallSkinStar> | null> {
    if (!isUInt32(wallType)) return null;
    const response = await send<CmdPvpWallSkinUpStarReqMsg, CmdPvpWallSkinUpStarRspMsg>(
        'CmdPvpWallSkinUpStarReqMsg', { wallType }, caller);
    const skinStar = response?.skinStar;
    return isSkinStar(skinStar) && skinStar.type === wallType ? skinStar : null;
}

export async function selectWallSkin(type: number, caller: object): Promise<Readonly<CmdPvpWall> | null> {
    if (!isUInt32(type)) return null;
    const response = await send<CmdPvpWallSelectReqMsg, CmdPvpWallSelectRspMsg>(
        'CmdPvpWallSelectReqMsg', { type }, caller);
    const wall = readWall(response?.wall);
    return wall?.selectType === type ? wall : null;
}
