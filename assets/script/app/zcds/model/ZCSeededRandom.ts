/**
 * 基于服务端种子的确定性随机源（xmur3 混洗与 sfc32 输出），无 Cocos 依赖。
*/

const UINT32_RANGE = 4294967296;

/** 将十进制种子字符串散列为 4 个 32 位初始状态（xmur3）。*/
function seedWords(text: string): readonly [number, number, number, number] {
    let h = 1779033703 ^ text.length;
    for (let i = 0; i < text.length; i += 1) {
        h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
        h = (h << 13) | (h >>> 19);
    }
    const next = (): number => {
        h = Math.imul(h ^ (h >>> 16), 2246822507);
        h = Math.imul(h ^ (h >>> 13), 3266489909);
        h ^= h >>> 16;
        return h >>> 0;
    };
    return [next(), next(), next(), next()];
}

/**
 * 由种子生成返回 [0, 1) 的随机函数；空或缺省种子回落 Math.random。
*/
export function createSeededRandom(seed: string | null | undefined): () => number {
    const text = typeof seed === 'string' ? seed.trim() : '';
    if (!text) return Math.random;

    const words = seedWords(text);
    let a = words[0];
    let b = words[1];
    let c = words[2];
    let d = words[3];
    return (): number => {
        a >>>= 0;
        b >>>= 0;
        c >>>= 0;
        d >>>= 0;
        let t = (a + b) | 0;
        a = b ^ (b >>> 9);
        b = (c + (c << 3)) | 0;
        c = (c << 21) | (c >>> 11);
        d = (d + 1) | 0;
        t = (t + d) | 0;
        c = (c + t) | 0;
        return (t >>> 0) / UINT32_RANGE;
    };
}
