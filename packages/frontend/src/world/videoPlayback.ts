import { effectiveVolume, type MediaOutputLevel } from '@ubichill/react';

/**
 * `core:video` を流すか（純粋）。エディタで編集中・動きを減らす設定・タブが裏にあるときは止める（今のコマを見せる）。
 * 背景の動画・画像の動きと同じ決まり。
 */
export function videoShouldPlay(state: { editing: boolean; reduced: boolean; hidden: boolean }): boolean {
    return !state.editing && !state.reduced && !state.hidden;
}

/**
 * `<video>` の音（純粋）。音を出す設定でも、見る人がページを操作するまでは音なし（ブラウザが音のある自動再生を断り、
 * 動画ごと止まるため）。HUD の「音声」のミュート・音量に従う。
 */
export function videoSound(
    sound: boolean,
    interacted: boolean,
    level: MediaOutputLevel,
): { muted: boolean; volume: number } {
    const muted = !sound || !interacted || level.muted;
    return { muted, volume: muted ? 0 : effectiveVolume(1, level) };
}
