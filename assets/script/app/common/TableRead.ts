export interface IRefRowsSource {
    getRefAllAsync(table: string): Promise<unknown[] | null | undefined>;
}

export async function readRefRows(source: IRefRowsSource, table: string): Promise<unknown[]> {
    return (await source.getRefAllAsync(table)) ?? [];
}

export async function readRefRowsSafe(
    source: IRefRowsSource,
    table: string,
    label: string,
): Promise<unknown[]> {
    try {
        return (await source.getRefAllAsync(table)) ?? [];
    } catch (error) {
        console.warn(`[${label}] 读配置表 ${table} 失败`, error);
        return [];
    }
}
