/** 与 BigMapCampWorld 一致：正式 ID 优先，编辑器编号通过 label 对应 campId。 */
export function resolveCampId(city, campIds) {
    if (campIds.has(city.cityId)) return city.cityId;
    const label = Number(city.label);
    return Number.isInteger(label) && campIds.has(label) ? label : null;
}

export function checkLayoutCatalog(layout, campIds, monsterIds) {
    const issues = [];
    const warnings = [];
    const placed = new Map();
    if (!campIds?.size) {
        issues.push('无法读取 bigMapCamp，不能核对城池编号');
    } else {
        for (const city of layout.cities) {
            const id = resolveCampId(city, campIds);
            if (id === null) {
                if (city.cityId >= 2001) issues.push(`城池 ${city.cityId} 的编号「${city.label}」不是有效 campId`);
                else warnings.push(`旧城池 ${city.cityId} 无对应据点，客户端将重新分配`);
            } else if (placed.has(id)) {
                issues.push(`城池 ${placed.get(id)} 和 ${city.cityId} 重复使用 campId ${id}`);
            } else {
                placed.set(id, city.cityId);
            }
        }
        const missing = [...campIds].filter(id => !placed.has(id));
        if (missing.length) warnings.push(`未放置 ${missing.length} 座城，客户端会补位并重算范围：${missing.join('、')}`);
    }
    for (const id of new Set(layout.monsters.map(monster => monster.monsterId))) {
        if (!monsterIds?.has(id)) issues.push(`野怪 ${id} 不在 bigmapMonster 中`);
    }
    return { issues, warnings };
}

/** 格号或行列从 0 开始，# 前缀用于区分格号和城池编号。 */
export function findMapTarget(input, layout, camps) {
    const query = input.trim();
    const pair = /^(\d+)\s*[,，]\s*(\d+)$/.exec(query);
    if (pair) {
        const row = Number(pair[1]), column = Number(pair[2]);
        if (row >= layout.rows || column >= layout.columns) return null;
        return { kind: 'hex', id: row * layout.columns + column };
    }
    if (!query) return null;
    if (!query.startsWith('#')) {
        const city = layout.cities.find(item => item.cityId === Number(query))
            ?? layout.cities.find(item => resolveCampId(item, camps) === Number(query))
            ?? layout.cities.find(item => camps.get(resolveCampId(item, camps))?.cityName.includes(query));
        if (city) return { kind: 'city', id: city.cityId };
    }
    const id = Number(query.replace(/^#/, ''));
    return /^#?\d+$/.test(query) && id < layout.rows * layout.columns ? { kind: 'hex', id } : null;
}
