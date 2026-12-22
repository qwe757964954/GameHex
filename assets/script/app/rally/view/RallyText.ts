import { RallyNotice } from '../application/RallyEvents';
import { RallyAutoJoinCloseReason } from '../model/RallyTypes';

export const RALLY_TEXT = Object.freeze({
    teamTitle: '集结队伍',
    listTitle: '集结列表',
    autoJoinTitle: '自动加入',
    start: '立即战斗',
    disband: '解散',
    quit: '退出',
    kick: '踢出',
    invite: '邀请',
    recruit: '招募',
    refresh: '刷新',
    loadMore: '加载更多',
    join: '加入',
    openList: '加入集结',
    openAutoJoin: '自动加入',
    close: '关闭',
    stop: '停止',
    confirmAutoJoin: '开启自动加入',
    chooseLineup: '出战方案',
    target: '目标',
    level: '等级',
    countdown: '倒计时',
    members: '成员',
    bonus: '伤害加成',
    leader: '队长',
    autoJoinSeat: '自动加入托管',
    listEmpty: '暂无符合条件的队伍',
    listLoading: '正在加载…',
    listFilterOff: '不筛选等级',
    minLevel: '下限',
    maxLevel: '上限',
    unlimited: '不限',
    teamWaiting: '等待队长开始战斗',
    teamStarted: '已开战',
    autoJoinNotOpen: '未开启',
    autoJoinOpen: '开启中',
    autoJoinEndAt: '剩余时间',
    autoJoinUsed: '已参与',
    autoJoinPrepaid: '预扣体力',
    autoJoinRefund: '预计退还',
    autoJoinCount: '参与次数',
    autoJoinLineupMissing: '请选择出战方案',
    autoJoinLineupReady: '已选择出战方案',
    autoJoinQueue: '当前队列',
    autoJoinCloseExpired: '自动加入已到期',
    autoJoinCloseCountUsed: '自动加入次数已用完',
    autoJoinCloseManual: '已停止自动加入',
    teamRewardMail: '奖励已通过邮件发放',
    inviteTitle: '邀请好友',
    inviteHint: '选择要邀请加入集结的好友',
    inviteLoading: '正在加载好友…',
    inviteEmpty: '暂无可邀请的好友',
    inviteOnline: '在线',
    inviteOffline: '离线',
    inviteIncomingTitle: '集结邀请',
    inviteIncomingJoined: '邀请你加入集结队伍',
    inviteIncomingTarget: '目标',
    inviteIncomingPower: '战力',
    inviteAccept: '接受',
    inviteDecline: '拒绝',
    inviteSelf: '我',
});

const RALLY_NOTICE_TEXT: Readonly<Record<RallyNotice, string>> = Object.freeze({
    [RallyNotice.RequestInvalid]: '操作参数无效',
    [RallyNotice.RequestBusy]: '操作处理中，请稍候',
    [RallyNotice.RequestOffline]: '网络未连接，请稍后重试',
    [RallyNotice.RequestUnconfirmed]: '服务器未确认操作，请刷新后重试',
    [RallyNotice.ActionUnavailable]: '当前无法执行该操作',
    [RallyNotice.TeamUnavailable]: '当前没有集结队伍',
    [RallyNotice.TeamDisbanded]: '集结队伍已解散',
    [RallyNotice.TeamTimeout]: '集结倒计时结束，队伍已解散',
    [RallyNotice.RemovedFromTeam]: '已离开集结队伍',
    [RallyNotice.LineupMissing]: '请先选择出战方案',
    [RallyNotice.LineupLocked]: '请先停止自动加入再重新开启',
    [RallyNotice.AutoJoinDisabled]: '自动加入暂未开放',
    [RallyNotice.AutoJoinCountInvalid]: '请选择可参与的次数',
    [RallyNotice.ListDisabled]: '集结列表暂未开放',
    [RallyNotice.BattleStartFailed]: '进入战斗失败，请稍后重试',
    [RallyNotice.AutoJoinExpired]: RALLY_TEXT.autoJoinCloseExpired,
    [RallyNotice.AutoJoinCountUsed]: RALLY_TEXT.autoJoinCloseCountUsed,
    [RallyNotice.AutoJoinStopped]: RALLY_TEXT.autoJoinCloseManual,
    [RallyNotice.InviteSent]: '邀请已发送',
    [RallyNotice.InviteFailed]: '邀请失败',
    [RallyNotice.RecruitSent]: '招募已发布',
    [RallyNotice.RecruitFailed]: '发布招募失败',
    [RallyNotice.InviteReplyFailed]: '回复邀请失败',
    [RallyNotice.RecruitJoinFailed]: '加入招募失败',
});

export function rallyNoticeText(notice: RallyNotice): string {
    return RALLY_NOTICE_TEXT[notice] ?? '';
}

export function formatRallyRemain(seconds: number): string {
    const total = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const rest = total % 60;
    const mm = String(minutes).padStart(2, '0');
    const ss = String(rest).padStart(2, '0');
    return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function autoJoinCloseReasonText(reason: number): string {
    if (reason === RallyAutoJoinCloseReason.Expired) return RALLY_TEXT.autoJoinCloseExpired;
    if (reason === RallyAutoJoinCloseReason.CountUsed) return RALLY_TEXT.autoJoinCloseCountUsed;
    if (reason === RallyAutoJoinCloseReason.Manual) return RALLY_TEXT.autoJoinCloseManual;
    return '';
}

export function formatRallyTeamBonus(percent: number): string {
    return `${RALLY_TEXT.bonus} +${Math.max(0, percent)}%`;
}