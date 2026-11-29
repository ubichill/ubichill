/** 種から毎回同じ並びを返す乱数（mulberry32）。星の配置を大きさが変わっても・人が違っても同じにする。 */
export type Random = () => number;

export function createRandom(seed: number): Random {
    const state = { value: seed >>> 0 };
    return () => {
        state.value = (state.value + 0x6d2b79f5) >>> 0;
        const a = Math.imul(state.value ^ (state.value >>> 15), state.value | 1);
        const b = (a + Math.imul(a ^ (a >>> 7), a | 61)) ^ a;
        return ((b ^ (b >>> 14)) >>> 0) / 4294967296;
    };
}

/** 2 つの整数から種を作る（流れ星の枠ごとの種など）。 */
export function mixSeed(seed: number, index: number): number {
    const a = Math.imul((seed ^ 0x9e3779b9) >>> 0, 0x85ebca6b);
    const b = Math.imul((a ^ (index + 0x632be5ab)) >>> 0, 0xc2b2ae35);
    return (b ^ (b >>> 16)) >>> 0;
}

export const between = (random: Random, min: number, max: number): number => min + (max - min) * random();
