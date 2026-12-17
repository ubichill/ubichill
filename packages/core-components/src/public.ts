/**
 * mod にも公開できる、Zod 非依存の Core Component API。
 *
 * このパッケージが持つのは「Host 組み込み Component のデータ形式」だけ。
 * Collider の型や幾何計算は実行時の振る舞いなので `@ubichill/runtime` が持つ
 * （Host も mod もそちらから取る）。
 */
export const CORE_COMPONENT_TYPES = {
    collider: 'core:collider',
    ui: 'core:ui',
    image: 'core:image',
    text: 'core:text',
    portal: 'core:portal',
    spawn: 'core:spawn',
    warp: 'core:warp',
    switch: 'core:switch',
    feed: 'core:feed',
    video: 'core:video',
    remix: 'core:remix',
} as const;

export type CoreComponentType = (typeof CORE_COMPONENT_TYPES)[keyof typeof CORE_COMPONENT_TYPES];

/**
 * 無くした本体の部品と、代わりに使うもの。前の版のワールド・公開済みの mod には残るので、
 * 読む側は知らない部品と同じく扱って何も描かず、作る側（エディタ・CLI）で知らせて止める。
 */
export const RETIRED_CORE_COMPONENTS: ReadonlyMap<string, string> = new Map([
    ['core:media', '動画のファイルはビデオ（core:video）、YouTube などは動画プレイヤーの mod のスクリーンで流せます'],
]);
