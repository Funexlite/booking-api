export function buildUpdate(changes, columnMap) {
    const sets = [];
    const values = [];
    for (const [key, value] of Object.entries(changes)) {
        if (!Object.hasOwn(columnMap, key)) continue;
        values.push(value);
        sets.push(`${columnMap[key]} = $${values.length}`);
    }
    return { sets, values };
}