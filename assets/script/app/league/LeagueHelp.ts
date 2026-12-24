import { FW } from '../../framework/FW';
import { LeagueHelpPage, type ILeagueHelpContent } from './LeagueHelpPage';

export const LEAGUE_HELP_CONTENT: Record<string, ILeagueHelpContent> = {
    league: {
        title: '联盟帮助',
        sectionTitle: '玩法说明',
        intro: '联盟是玩家互助组织，加入后可参与联盟任务、捐献、商店与北伐中原等活动。',
        rules: [
            { title: '联盟任务：', body: '完成每日任务积累进度，领取任务奖励与进度宝箱。' },
            { title: '联盟捐献：', body: '捐献钻石可获得个人贡献，贡献用于在联盟商店兑换道具。' },
            { title: '联盟商店：', body: '用贡献兑换各类资源与道具。' },
            { title: '北伐中原：', body: '联盟集体活动，在开放时段内参与擂鼓、扫荡与挑战获取奖励。' },
            { title: '成员管理：', body: '盟主与副盟主可审核申请、管理成员。' },
        ],
    },
    leaguefb01: {
        title: '北境远征说明',
        sectionTitle: '玩法说明',
        intro: '北境远征（北伐中原）是联盟集体活动，仅在每天的开放时段内可参与。',
        rules: [
            { title: '擂鼓：', body: '消耗次数鼓舞士气，提升全体成员属性加成。' },
            { title: '扫荡：', body: '在开放时段内快速领取挑战奖励。' },
            { title: '挑战：', body: '挑战北境 Boss，需进入 PVE 副本战斗。' },
            { title: '排行 / 奖励：', body: '可在对应入口查看个人与联盟的进度奖励。' },
            { title: '注意：', body: '本端「挑战」所需的 PVE 副本战斗尚未接入，挑战功能暂未开放。' },
        ],
    },
};

export function openLeagueHelp(id: string): void {
    const content = LEAGUE_HELP_CONTENT[id];
    if (!content) {
        FW.showTip('帮助内容暂未配置');
        return;
    }
    void LeagueHelpPage.open({ userData: { content } });
}