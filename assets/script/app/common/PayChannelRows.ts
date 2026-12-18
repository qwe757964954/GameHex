import { toCount, toText } from '../../core/value/Coerce';
import { parseRows } from '../../core/table/RowParse';

export interface IPayChannelBaseRow {
    readonly id: number;
    readonly name: string;
    readonly rmb: number;
}

export function parsePayChannelBaseRows(values: unknown): IPayChannelBaseRow[] {
    return parseRows(values, (row) => {
        const id = toCount(row.id);
        if (id <= 0) return null;
        return { id, name: toText(row.name), rmb: toCount(row.rmb) };
    });
}
