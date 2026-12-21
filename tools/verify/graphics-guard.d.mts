export interface IGraphicsConflict {
    file: string;
    nodePath: string;
    withTypes: string[];
}

export interface IGraphicsOrphan {
    file: string;
    nodePath: string;
    index: number;
}

export interface IGraphicsPrefabNode {
    file: string;
    nodePath: string;
}

export interface IGraphicsTsUsage {
    file: string;
    dynamicAdd: boolean;
}

export interface IGraphicsDrawNewColor {
    file: string;
    line: number;
    text: string;
}

export interface IGraphicsScan {
    conflicts: IGraphicsConflict[];
    orphans: IGraphicsOrphan[];
    standalonePrefabs: IGraphicsPrefabNode[];
    ellipseMasks: IGraphicsPrefabNode[];
    maskOwnedGraphicsCount: number;
    tsUsages: IGraphicsTsUsage[];
    drawNewColors: IGraphicsDrawNewColor[];
}

export interface IGraphicsAllowlist {
    version: number;
    prefabNodes: Record<string, { category: string; reason: string }>;
    tsFiles: Record<string, { category: string; reason: string }>;
    ellipseMasks: Record<string, { category: string; reason: string }>;
}

export interface IGraphicsFinding {
    code: string;
    message: string;
}

export const ALLOWLIST_PATH: string;
export function scanGraphics(root?: string): IGraphicsScan;
export function loadAllowlist(filePath?: string): IGraphicsAllowlist;
export function checkGraphics(root?: string, allowlist?: IGraphicsAllowlist): {
    scan: IGraphicsScan;
    errors: IGraphicsFinding[];
    warnings: IGraphicsFinding[];
};
