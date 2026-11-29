/**
 * 視差（スクロールで動く速さ）の描き方。スクロールのたびに React を描き直さず、スクロールする要素の祖先に
 * `--ubi-scroll-x`・`--ubi-scroll-y`（px）を書き、CSS の calc でずらす。見た目だけで、当たり判定は transform のまま。
 */
import { PARALLAX_RANGE } from '@ubichill/shared';
import type React from 'react';

export const SCROLL_X_VAR = '--ubi-scroll-x';
export const SCROLL_Y_VAR = '--ubi-scroll-y';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** 有限の数だけ通し、範囲に収める。無い・壊れた値は 1（ワールドと同じ）。 */
function normalize(value: number | undefined, max: number): number {
    return value !== undefined && Number.isFinite(value) ? clamp(value, 0, max) : 1;
}

const scrollTimes = (factor: number) =>
    `translate(calc(var(${SCROLL_X_VAR}, 0px) * ${factor}), calc(var(${SCROLL_Y_VAR}, 0px) * ${factor}))`;

/**
 * ワールドの Entity の見た目のずれ（CSS の transform の先頭に足す）。ワールドの中にあるので、
 * スクロールで既に 1 の速さで動いている。速さを parallax にするには、scroll × (1 − parallax) だけ戻す。
 * 1・止めるときは null（ずらさない）。
 */
export function parallaxShift(parallax: number | undefined, still: boolean): string | null {
    if (still) return null;
    const p = normalize(parallax, PARALLAX_RANGE.max);
    return p === 1 ? null : scrollTimes(1 - p);
}

/**
 * 背景（画像・動画）を描く場所。1（既定）・止めるときはワールドの中に描き、ブラウザがスクロールといっしょに動かす
 * （CSS 変数は scroll イベントで書くので、慣性スクロールで 1 コマ以上遅れる）。1 未満のときだけ奥の層で動かす。
 */
export function backgroundMediaPlace(parallax: number | undefined, still: boolean): 'world' | 'backdrop' {
    return still || normalize(parallax, 1) === 1 ? 'world' : 'backdrop';
}

/**
 * 奥の層の背景（画像・動画）の箱。奥の層は画面に固定なので、箱を「画面 + (ワールド − 画面) × p」にして
 * scroll × p だけ動かす。p = 1 でワールドと同じ大きさ・同じ動き（足す前の見た目）、p = 0 で画面に固定。
 * 止めるときは 1（視差を消し、ワールドといっしょに動く）。
 */
export function backdropMediaBox(
    parallax: number | undefined,
    worldSize: { width: number; height: number },
    still: boolean,
): React.CSSProperties {
    const p = still ? 1 : normalize(parallax, 1);
    const span = (size: number) => (p === 0 ? '100%' : `max(100%, calc(100% + (${size}px - 100%) * ${p}))`);
    return {
        position: 'absolute',
        left: 0,
        top: 0,
        width: span(worldSize.width),
        height: span(worldSize.height),
        transform: p === 0 ? undefined : scrollTimes(-p),
    };
}

/** 置いた絵の動きを、同じ絵を並べてもそろって動かないようにずらす（負の animation-delay、秒）。 */
export function motionPhase(seed: string, periodSeconds: number): number {
    const hash = Array.from(seed).reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);
    return -((Math.abs(hash) % 1000) / 1000) * periodSeconds;
}
