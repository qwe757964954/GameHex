/**
 * 配置枚举的运行时值域。
 *
 * 数字枚举的 `Object.values` 会同时返回数字值和字符串反向名称，这里只保留数字；
 * 遍历顺序即枚举声明顺序。业务侧需要遍历或判定枚举时用本函数，不再为每个枚举
 * 在生成物里维护一份数组。
 */
export function zcNumericEnumValues<T extends number>(source: object): T[] {
    return Object.values(source).filter((value): value is T => typeof value === 'number');
}
