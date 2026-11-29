/**
 * 流れ星（純粋）。時間を区切った枠ごとに、種から「流れるか・どこを・どれだけの間」を決める。
 * 状態を持たないので、どの時刻でも同じ流れ星が求まる（止めて再開しても飛ばない・テストできる）。
 */
import { between, createRandom, mixSeed } from './random';

/** 1 つの枠の長さ（秒）。流れ星は 1 枠より短い。 */
export const METEOR_SLOT_SEC = 3.6;
/** 1 つの枠で流れる確率。平均の間隔はおよそ 枠 ÷ 確率（約 9 秒）。 */
export const METEOR_CHANCE = 0.4;

export interface Meteor {
    /** 頭と尾（CSS px）。 */
    readonly head: readonly [number, number];
    readonly tail: readonly [number, number];
    /** 明るさ（0〜1）。出てすぐ明るくなり、消えるときに暗くなる。 */
    readonly alpha: number;
}

interface MeteorPlan {
    readonly start: number;
    readonly duration: number;
    readonly from: readonly [number, number];
    readonly direction: readonly [number, number];
    readonly travel: number;
    readonly trail: number;
}

function planFor(slot: number, width: number, height: number, seed: number): MeteorPlan | null {
    const random = createRandom(mixSeed(seed, slot));
    if (random() >= METEOR_CHANCE) return null;
    const rightward = random() < 0.5;
    const angle = ((rightward ? between(random, 18, 38) : between(random, 142, 162)) * Math.PI) / 180;
    const span = Math.min(width, height);
    return {
        start: slot * METEOR_SLOT_SEC + random() * METEOR_SLOT_SEC * 0.5,
        duration: between(random, 0.7, 1.3),
        from: [between(random, width * 0.1, width * 0.9), between(random, height * 0.04, height * 0.45)],
        direction: [Math.cos(angle), Math.sin(angle)],
        travel: span * between(random, 0.22, 0.4),
        trail: between(random, 90, 190) * Math.min(1.5, Math.max(0.7, span / 900)),
    };
}

/** `elapsedSec` の時点で流れている流れ星。 */
export function meteorsAt(elapsedSec: number, width: number, height: number, seed: number): Meteor[] {
    if (!(width > 0 && height > 0) || !Number.isFinite(elapsedSec) || elapsedSec < 0) return [];
    const slot = Math.floor(elapsedSec / METEOR_SLOT_SEC);
    return [slot - 1, slot]
        .filter((s) => s >= 0)
        .flatMap((s) => {
            const plan = planFor(s, width, height, seed);
            if (!plan) return [];
            const progress = (elapsedSec - plan.start) / plan.duration;
            if (progress < 0 || progress > 1) return [];
            // 初めは速く、終わりにゆっくり（空気で燃え尽きる感じ）
            const eased = 1 - (1 - progress) ** 2;
            const head: [number, number] = [
                plan.from[0] + plan.direction[0] * plan.travel * eased,
                plan.from[1] + plan.direction[1] * plan.travel * eased,
            ];
            const length = plan.trail * Math.min(1, progress * 4) * (1 - progress * 0.4);
            const tail: [number, number] = [head[0] - plan.direction[0] * length, head[1] - plan.direction[1] * length];
            return [{ head, tail, alpha: Math.sin(Math.PI * progress) ** 0.6 }];
        });
}
