import { formatHmsMs, MS_PER_DAY, toMillis } from '../../../core/time/TimeMs';
import { toIdString, toPositiveInt } from '../../../core/value/Coerce';

const MS_PER_HOUR = MS_PER_DAY / 24;
// 粮仓的收成时刻以北京时间显示，库存和过期仍以服务器时间戳为准。
const HARVEST_TIME_OFFSET_MS = 8 * MS_PER_HOUR;
const HARVEST_ID_PATTERN = /^[1-9][0-9]*$/;

export interface IStaminaHarvestConfigRow {
    readonly key: string;
    readonly value: unknown;
}

export interface IStaminaHarvestConfig {
    readonly hours: readonly number[];
    readonly amount: number;
    readonly capacity: number;
}

export interface IStaminaHarvestSlot {
    readonly id: string | null;
    readonly hour: number;
    readonly remainingMs: number;
}

export interface IStaminaHarvestState {
    readonly slots: readonly IStaminaHarvestSlot[];
    readonly amount: number;
    readonly capacity: number;
    readonly readyCount: number;
    readonly pending: boolean;
}

export function readStaminaHarvestConfig(rows: readonly IStaminaHarvestConfigRow[]): IStaminaHarvestConfig {
    const config = new Map(rows.map(row => [row.key, row.value]));
    const hours = config.get('endGranaryHourList');
    const amount = toPositiveInt(config.get('endGranaryOneAdd'));
    const capacity = toPositiveInt(config.get('endGranaryMaxCount'));
    if (!Array.isArray(hours) || !hours.length || hours.some(hour => !Number.isInteger(hour) || hour < 0 || hour > 23)
        || amount === null || capacity === null) {
        throw new Error('粮仓配置缺失或无效');
    }
    return { hours: [...new Set<number>(hours)].sort((a, b) => a - b), amount, capacity };
}

function nextHarvestTime(now: number, hours: readonly number[]): number {
    const dayStart = Math.floor((now + HARVEST_TIME_OFFSET_MS) / MS_PER_DAY) * MS_PER_DAY - HARVEST_TIME_OFFSET_MS;
    const nextHour = hours.find(hour => dayStart + hour * MS_PER_HOUR > now);
    return nextHour === undefined ? dayStart + MS_PER_DAY + hours[0] * MS_PER_HOUR : dayStart + nextHour * MS_PER_HOUR;
}

function harvestHour(time: number): number {
    return new Date(time + HARVEST_TIME_OFFSET_MS).getUTCHours();
}

export function confirmedHarvestIds(values: readonly unknown[]): string[] {
    return Array.from(new Set(values.map(toIdString).filter(id => HARVEST_ID_PATTERN.test(id))));
}

export function buildStaminaHarvestState(
    config: IStaminaHarvestConfig, batches: readonly CmdGranary[], now: number, pending: boolean,
): IStaminaHarvestState {
    const ready: IStaminaHarvestSlot[] = [];
    for (const batch of batches) {
        const id = toIdString(batch.id);
        const genTime = toMillis(batch.genTime);
        const outTime = toMillis(batch.outTime);
        if (HARVEST_ID_PATTERN.test(id) && genTime > 0 && genTime <= now && outTime > now) {
            ready.push({ id, hour: harvestHour(genTime), remainingMs: outTime - now });
        }
    }
    ready.sort((a, b) => a.remainingMs - b.remainingMs);
    const next = nextHarvestTime(now, config.hours);
    return {
        slots: [{ id: null, hour: harvestHour(next), remainingMs: next - now }, ...ready],
        amount: config.amount, capacity: config.capacity, readyCount: ready.length, pending,
    };
}

export function formatHarvestCountdown(ms: number): string {
    const days = Math.floor(ms / MS_PER_DAY);
    if (days <= 0) return formatHmsMs(ms);
    const hours = Math.floor((ms % MS_PER_DAY) / MS_PER_HOUR);
    return `${days}天${hours}小时`;
}
