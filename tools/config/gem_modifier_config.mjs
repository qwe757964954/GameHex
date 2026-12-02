import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PILOT_EFFECTS = new Map([
    [101, { key: '宝石攻击力', label: '攻击力' }],
    [102, { key: '宝石生命值', label: '生命' }],
]);

function indexModifiers(rows) {
    const index = new Map();
    for (const row of rows) {
        index.set(row.id, index.has(row.id) ? null : row);
    }
    return index;
}

function writeRows(path, rows) {
    writeFileSync(path, `[${rows.map((row) => JSON.stringify(row)).join(',\r\n')}]\r\n`, 'utf8');
}

export function projectGemModifiers(directory, isClient) {
    const gemPath = join(directory, 'gemAttribute.json');
    const modifierPath = join(directory, 'skillAttrModifier.json');
    const gems = JSON.parse(readFileSync(gemPath, 'utf8'));
    const modifiers = JSON.parse(readFileSync(modifierPath, 'utf8'));
    const pilot = gems.filter((gem) => PILOT_EFFECTS.has(gem.type));
    const configured = gems.filter((gem) => gem.effectValue != null);
    if (!configured.length) return;
    for (const gem of configured) {
        if (!PILOT_EFFECTS.has(gem.type)) {
            throw new Error(`gemAttribute[id=${gem.id}].effectValue 仅适用于试点攻击和生命词条`);
        }
    }

    const byId = indexModifiers(modifiers);
    const references = new Map();
    for (const gem of gems) {
        for (const id of gem.modify ?? []) references.set(id, (references.get(id) ?? 0) + 1);
    }
    for (const gem of pilot) {
        const value = gem.effectValue;
        const field = `gemAttribute[id=${gem.id}]`;
        if (!Number.isSafeInteger(value) || value < 0) {
            throw new Error(`${field}.effectValue 必须是非负整数`);
        }
        const id = gem.modify?.[0];
        const modifier = byId.get(id);
        if (gem.modify?.length !== 1 || !modifier || references.get(id) !== 1) {
            throw new Error(`${field}.modify 必须引用一个独立且唯一的修改器：${id}`);
        }
        const effect = PILOT_EFFECTS.get(gem.type);
        modifier.desc = `${effect.label}+${value}`;
        modifier.modify = [{ data: { [effect.key]: value }, type: '修改属性' }];
        if (isClient) {
            modifier.describe = { [`${effect.key}+`]: value };
        }
    }
    writeRows(gemPath, gems.map((gem) => {
        if (!PILOT_EFFECTS.has(gem.type)) return gem;
        const { id, modify, effectValue, ...fields } = gem;
        if (isClient) return { id, modify, modifyDesc: byId.get(modify[0]).desc, ...fields };
        return { id, modify, ...fields };
    }));
    writeRows(modifierPath, modifiers);
}

export function validateGemModifiers(gems, modifiers, errors, side, displayGems = gems) {
    const byId = indexModifiers(modifiers);
    const displayById = new Map(displayGems.map((gem) => [gem.id, gem.modifyDesc]));
    for (const gem of gems) {
        const field = `${side} gemAttribute[id=${gem.id}].modify`;
        if (!Array.isArray(gem.modify) || !gem.modify.length) {
            errors.push(`${field} 必须包含修改器 ID`);
            continue;
        }
        for (const id of gem.modify) {
            const modifier = byId.get(id);
            if (!modifier) {
                errors.push(`${field} 引用的 skillAttrModifier.id ${byId.has(id) ? '重复' : '不存在'}：${id}`);
                continue;
            }
            const effect = PILOT_EFFECTS.get(gem.type);
            if (!effect) continue;
            const [operation] = Array.isArray(modifier.modify) ? modifier.modify : [];
            const value = operation?.data?.[effect.key];
            const description = `${effect.label}+${value}`;
            if (gem.modify.length !== 1 || modifier.modify?.length !== 1
                || operation?.type !== '修改属性' || !Number.isSafeInteger(value) || value < 0
                || Object.keys(operation.data).length !== 1
                || description !== modifier.desc || description !== displayById.get(gem.id)) {
                errors.push(`${field} 的修改器 ${id} 与显示文案或实际数值不一致`);
            }
        }
    }
}
