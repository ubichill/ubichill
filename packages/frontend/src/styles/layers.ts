/**
 * アプリケーション Host フレームの Z-index 階層定義。
 *
 * mod・エンティティの z-index は World YAML の transform.z で定義する。
 * ここでは React/DOM ツリーで直接指定が必要な Host フレームの固定 UI レイヤーのみ管理する。
 */
export const Z_INDEX = {
    /** 奥の層（ワールドの後ろ・画面いっぱい。背景の色・画像・動画と overlay: 'backdrop' の Entity） */
    WORLD_BACKDROP: 999,
    /** InstanceRenderer ラッパー（Mod レイヤー全体を包むコンテナ） */
    INSTANCE_FRAME: 1000,
    /** 画面固定オーバーレイエンティティ（config.overlay: true）のレイヤー。ワールドスクロールの影響を受けない。 */
    ENTITY_OVERLAY: 9990,
    /** 持っているエンティティ（カーソルに追従するレイヤー） */
    HELD_ENTITY: 9995,
    /** HUD 外枠（ツールバー等の常時表示コンテナ） */
    HUD: 10000,
    /** HUD 内パネル */
    HUD_PANEL: 10001,
    /** HUD 内オーバーレイ（モーダル等） */
    HUD_OVERLAY: 10002,
    /** バッジ・ツールチップ等の最前面要素 */
    TOP: 10003,
} as const;
