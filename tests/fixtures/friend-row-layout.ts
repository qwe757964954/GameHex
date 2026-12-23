/** Friend 行「整组位移」夹具：与 Friend.prefab 里 RowTemplate/DeleteGroupAnchor 的本地坐标一致。 */
export const FRIEND_ROW_GROUP_NORMAL: { readonly x: number; readonly y: number } = { x: 0, y: 0 };
export const FRIEND_ROW_GROUP_DELETE: { readonly x: number; readonly y: number } = { x: 40, y: 0 };

export function rowGroupPosition(deleteMode: boolean): { readonly x: number; readonly y: number } {
    return deleteMode ? FRIEND_ROW_GROUP_DELETE : FRIEND_ROW_GROUP_NORMAL;
}