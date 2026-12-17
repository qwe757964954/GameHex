import { BIGMAP_MOVE_HINT } from '../application/BigMapEvents';
import type { IBigMapPlotDetailView, IBigMapMonsterView } from '../application/BigMapViewState';

export function bigMapHexCorners(width: number, height: number): readonly { readonly x: number; readonly y: number }[] {
    return [
        { x: width / 2, y: 0 },
        { x: width / 4, y: height / 2 },
        { x: -width / 4, y: height / 2 },
        { x: -width / 2, y: 0 },
        { x: -width / 4, y: -height / 2 },
        { x: width / 4, y: -height / 2 },
    ];
}

export function buildBigMapProgressPolyline(
    width: number, height: number, progress: number,
): readonly { readonly x: number; readonly y: number }[] {
    const ratio = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
    if (ratio <= 0) return [];
    const corners = bigMapHexCorners(width, height);
    const lit = ratio * corners.length;
    const points: { x: number; y: number }[] = [corners[0]];
    for (let edge = 1; edge <= corners.length; edge += 1) {
        const target = corners[edge % corners.length];
        const previous = corners[edge - 1];
        if (edge <= lit) {
            points.push(target);
            continue;
        }

        const t = lit - (edge - 1);
        if (t > 0) points.push({ x: previous.x + (target.x - previous.x) * t, y: previous.y + (target.y - previous.y) * t });
        break;
    }
    return points;
}

export const BIGMAP_PRESENTATION_TEXT = {

    baseToggle: '基地',
    worldToggle: '大地图',
    emptyPlot: '＋',

    buildingLevel: '等级',
    build: '建造',
    upgrade: '升级',
    cancelBuild: '取消建造',

    move: '移动',
    moveCancel: '取消移动',
    moveHint: BIGMAP_MOVE_HINT,
    emptyQueue: '暂无建造任务',
    stored: '可收取',
    harvest: '收取',

    buffTitle: '增益效果',

    scoreLabel: '积分',

    attack: '进攻',
    cannotAttack: '不可进攻',
    featureNotOpen: '功能暂未开放',
} as const;

export function formatBigMapCityOpening(openDay: number): string {
    return openDay > 0 ? `未开放\n开服第${openDay}天开放` : '未开放';
}

export function formatBigMapDuration(seconds: number): string {
    const total = Math.max(0, Math.ceil(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const rest = total % 60;
    const mm = String(minutes).padStart(2, '0');
    const ss = String(rest).padStart(2, '0');
    return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatBigMapRate(perHour: number): string {
    if (!Number.isFinite(perHour) || perHour <= 0) return '0/h';
    if (perHour < 1000) return `${Math.round(perHour)}/h`;
    const k = perHour / 1000;
    return `${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10}K/h`;
}

export function formatBigMapPlotDetail(detail: IBigMapPlotDetailView): string {

    if (detail.queueSlotIndex >= 0) {
        return `进度 ${Math.round(detail.progress * 100)}%`
            + '\n取消将按原规则返还资源';
    }
    const lines: string[] = [];
    if (detail.resType !== '' && (detail.produceNow > 0 || detail.produceNext > 0)) {

        if (detail.produceNow > 0 && detail.produceNext > 0) {
            const delta = detail.produceNext - detail.produceNow;
            lines.push(`产量 ${formatBigMapRate(detail.produceNow)} → ${formatBigMapRate(detail.produceNext)}`
                + (delta > 0 ? `　+${formatBigMapRate(delta)}` : ''));
        } else if (detail.produceNext > 0) {
            lines.push(`建成后产量 ${formatBigMapRate(detail.produceNext)}`);
        } else {
            lines.push(`产量 ${formatBigMapRate(detail.produceNow)}`);
        }
        if (detail.produceCap > 0) lines.push(`储存上限 ${detail.produceCap}`);
    }
    if (detail.attrBonus > 0) lines.push(`属性加成 +${(detail.attrBonus / 10).toFixed(1)}%`);

    if (detail.costGrain > 0 || detail.costWood > 0 || detail.costIron > 0) {
        lines.push(`消耗　粮食 ${detail.costGrain}　木材 ${detail.costWood}　铁矿 ${detail.costIron}`);
    }
    if (detail.buildTime > 0) lines.push(`耗时 ${formatBigMapDuration(detail.buildTime)}`);
    const pending = detail.preBuild.filter((pre) => !pre.done);
    if (pending.length > 0) {
        lines.push(`前置　${pending.map((pre) => `${pre.name} Lv.${pre.level}`).join('　')}`);
    }
    if (!detail.canUpgrade && detail.reason !== '') lines.push(detail.reason);
    return lines.join('\n');
}

export function formatBigMapMonsterDetail(monster: IBigMapMonsterView): string {

    const progress = monster.clearedLevel > 0 ? `　已通关最高 ${monster.clearedLevel} 级` : '';
    const battle = monster.battle;
    if (battle) {
        return [
            `${monster.unlocked ? '状态：已解锁' : `条件：${monster.reason}`}${progress}`,
            `推荐战力：${battle.recommendAttack}`,
            `消耗行动力：${monster.staminaCost}`,
            battle.rallyOpen ? `支持集结${battle.rallyNum > 0 ? `：${battle.rallyNum} 人` : ''}` : '个人挑战',
            `首杀奖励：${battle.firstKillDrops.length} 项　普通奖励：${battle.normalDrops.length} 项`,
            monster.attackReason,
        ].filter((line) => line !== '').join('\n');
    }
    return [
        `${monster.unlocked ? '状态：可挑战' : `条件：${monster.reason}`}${progress}`,
        `血量：${Math.round((monster.hpRatio ?? 0) * 100)}%`,
        `消耗行动力：${monster.staminaCost}`,
        monster.respawnInSeconds > 0 ? `刷新倒计时：${monster.respawnInSeconds}s` : '已刷新',
        '',
        '野怪必须逐级通关：攻 5 级需先通关 4 级。',
    ].join('\n');
}
