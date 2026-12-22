import { FW } from '../../framework/FW';
import { CommonTips } from '../common/CommonTips';

interface LeagueHelpEntry {
    title: string;
    content: string;
}

const LEAGUE_HELP_CONTENT: Record<string, LeagueHelpEntry> = {
    league: {
        title: '联盟帮助',
        content: [
            '· 联盟是玩家互助组织，加入后可参与联盟任务、捐献、商店与北伐中原等活动。',
            '· 联盟任务：完成每日任务积累进度，领取任务奖励与进度宝箱。',
            '· 联盟捐献：捐献钻石可获得个人贡献，贡献用于在联盟商店兑换道具。',
            '· 联盟商店：用贡献兑换各类资源与道具。',
            '· 北伐中原：联盟集体活动，在开放时段内参与擂鼓、扫荡与挑战获取奖励。',
            '· 成员管理：盟主与副盟主可审核申请、管理成员与调整职位。',
        ].join('\n'),
    },
    leaguefb01: {
        title: '北境远征说明',
        content: [
            '· 北境远征（北伐中原）是联盟集体活动，仅在每天的开放时段内可参与。',
            '· 擂鼓：消耗次数鼓舞士气，提升全体成员属性加成。',
            '· 扫荡：在开放时段内快速领取挑战奖励。',
            '· 挑战：挑战北境 Boss，需进入 PVE 副本战斗。',
            '· 排行 / 奖励：可在对应入口查看个人与联盟的进度奖励。',
            '· 注意：本端「挑战」所需的 PVE 副本战斗尚未接入，挑战功能暂未开放。',
        ].join('\n'),
    },
};

export function openLeagueHelp(id: string): void {
    const entry = LEAGUE_HELP_CONTENT[id];
    if (!entry) {
        FW.showTip('帮助内容暂未配置');
        return;
    }
    void CommonTips.open({
        userData: { title: entry.title, content: entry.content, showCancel: false },
    });
}
