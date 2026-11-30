/**
 * capability カタログ — mod権限の単一の真実の源 (single source of truth)。
 *
 * 1 つの capability につき「危険度・許可コマンド・ユーザー向けの見える化情報 (label/description)」を
 * 1 箇所にまとめる。危険度マップとコマンドマップを別々に持つと同期漏れが起きるため、
 * 派生ビュー (CAPABILITY_COMMANDS / CAPABILITY_RISK) はここから機械的に生成する。
 *
 * - コマンド名は CommandType カタログを参照する (文字列の散在防止)。
 *
 * ここは Worker/DOM に非依存の純粋な「共有知識」なので shared に置く。
 * 実行時の enforcement (capabilityGate) は host 側 (@ubichill/sandbox) が担う。
 */
import { CommandType } from './protocol';

/**
 * capability の危険度ティア。
 * - safe      : ワールド内で完結し外部副作用・情報流出が無い。常に自動許可。
 * - sensitive : ワールド状態を書き換えるが外部へは出ない。既定許可（ユーザー設定で要承認に変更可）。
 * - dangerous : 外部通信など情報流出/外部API操作のリスク。既定で明示承認を要求。
 */
export type CapabilityRisk = 'safe' | 'sensitive' | 'dangerous';

/** 1 つの capability の仕様。 */
export interface CapabilitySpec {
    /** 危険度ティア。 */
    readonly risk: CapabilityRisk;
    /** この capability が許可する Worker コマンド。 */
    readonly commands: readonly string[];
    /** UI 表示用の短いラベル（見える化）。 */
    readonly label: string;
    /** ユーザーに「何ができる権限か」を伝える 1 文（見える化）。 */
    readonly description: string;
}

/**
 * 全 capability のカタログ。ここが権限定義の唯一の出所。
 * 新しい capability を足すときは risk / commands / label / description を必ず揃える。
 */
export const CAPABILITY_CATALOG = {
    'scene:read': {
        risk: 'safe',
        commands: [CommandType.SCENE_GET_ENTITY, CommandType.SCENE_QUERY_ENTITIES],
        label: 'シーンの読み取り',
        description: 'ワールド内のオブジェクト情報を読み取る',
    },
    'ui:toast': {
        risk: 'safe',
        commands: [CommandType.UI_SHOW_TOAST],
        label: '通知の表示',
        description: '画面に一時的な通知（トースト）を表示する',
    },
    'ui:render': {
        risk: 'safe',
        commands: [CommandType.UI_RENDER],
        label: 'UI の描画',
        description: '自身の UI をワールド内に描画する',
    },
    'surface:draw': {
        // 描くのは自分の箱の中だけで、外へは何も出ない（ui:render と同じ）。大きさ・止める時は Host が決める。
        // WebGL から GPU の名前を読む拡張は Worker の封鎖が塞ぐ。OffscreenCanvas は面が無くても Worker で作れるので、
        // 端末を見分けられる情報はこの権限で増えない。
        risk: 'safe',
        commands: [CommandType.SURFACE_OPEN],
        label: '描く面',
        // 止める合図と大きさから mod に分かること（指紋になりうる）も書く
        description:
            '自分の枠の中に、2D・WebGL で絵を描く。mod には、動きを減らす設定か・画面の倍率（2 まで）・タブが見えているかが分かる',
    },
    'asset:read': {
        // 自分の配布物（lock で固定した manifest の integrity と一致するもの）だけを読む。外部には出ない。
        risk: 'safe',
        commands: [CommandType.ASSET_LOAD],
        label: '同梱アセットの読み込み',
        description: 'mod に同梱された WASM・データファイルを読み込む',
    },
    'feed:read': {
        // 読めるのは公開のフィード（だれに見せてもよい情報）だけ。個人のフィードは Host が断る（docs/design/feeds.md）。
        risk: 'safe',
        commands: [CommandType.FEED_READ],
        label: 'フィードの読み取り',
        description: '本体が配る公開の情報（にぎわっているインスタンスなど）を読む',
    },
    'portal:travel': {
        // 移るのは、本体が出す確かめる画面で見る人が選んだときだけ。行き先はこのサーバーのインスタンスに限る。
        risk: 'safe',
        commands: [CommandType.PORTAL_TRAVEL],
        label: 'ほかのインスタンスへの案内',
        description: 'ほかのインスタンスへ移るかを尋ねる（移るのは、本体の確かめる画面であなたが選んだときだけ）',
    },
    'event:emit': {
        risk: 'safe',
        commands: [CommandType.EVENT_EMIT],
        label: 'ワールド内イベント送信',
        description: '同じワールド内の他コンポーネントへイベントを送る',
    },
    'scene:update': {
        risk: 'sensitive',
        commands: [
            CommandType.SCENE_CREATE_ENTITY,
            CommandType.SCENE_UPDATE_ENTITY,
            CommandType.SCENE_DESTROY_ENTITY,
            CommandType.SCENE_SUBSCRIBE_ENTITY,
            CommandType.SCENE_UNSUBSCRIBE_ENTITY,
        ],
        label: 'シーンの変更',
        description: 'ワールド内のオブジェクトを作成・変更・削除する',
    },
    'event:broadcast': {
        risk: 'sensitive',
        commands: [CommandType.NETWORK_BROADCAST],
        label: 'ブロードキャスト',
        description: 'ワールド内の全参加者へメッセージを一斉送信する',
    },
    'canvas:draw': {
        risk: 'sensitive',
        commands: [CommandType.CANVAS_FRAME, CommandType.CANVAS_COMMIT_STROKE, CommandType.CANVAS_REPLACE_STROKES],
        label: 'キャンバス描画',
        description: '共有キャンバスに線・図形を描く',
    },
    'media:control': {
        risk: 'sensitive',
        commands: [
            CommandType.MEDIA_LOAD,
            CommandType.MEDIA_PLAY,
            CommandType.MEDIA_PAUSE,
            CommandType.MEDIA_SEEK,
            CommandType.MEDIA_SET_VOLUME,
            CommandType.MEDIA_DESTROY,
            CommandType.MEDIA_SET_VISIBLE,
            CommandType.MEDIA_SET_DEVICE_CONTROL,
        ],
        label: 'メディア再生の制御',
        description: '動画・音声を操作する（外部URLの読み込みには共通のドメイン許可も必要）',
    },
    'avatar:set': {
        risk: 'sensitive',
        commands: ['AVATAR_SET'],
        label: 'アバターの変更',
        description: 'あなたのアバター表示を変更する',
    },
    'host:message': {
        // アプリ本体（ホスト）への片道通知（タブ内ローカル）。外部通信ではないため sensitive。
        // 例: modが自分のプレイヤー状態（アバター・ペン色など）の更新をホストに依頼する。
        risk: 'sensitive',
        commands: [CommandType.NETWORK_SEND_TO_HOST],
        label: 'ホストへの通知',
        description: 'アプリ本体にプレイヤー状態（アバター等）の更新を依頼する',
    },
    'identity:token': {
        // サービスごとの仮名でも、そのサービスはあなたを継続して識別できるようになる。
        risk: 'dangerous',
        commands: [CommandType.IDENTITY_TOKEN],
        label: '外部サービスへの身元証明',
        description: '許可したドメインのサービスに、ログイン中であることの証明とそのサービス専用の匿名 ID を渡す',
    },
    'net:fetch': {
        risk: 'dangerous',
        commands: [CommandType.NETWORK_FETCH],
        label: '外部通信 (fetch)',
        description: '外部サーバーへ HTTP 通信する（許可したドメインのみ）',
    },
} as const satisfies Record<string, CapabilitySpec>;

/** カタログに定義済みの capability 名。 */
export type Capability = keyof typeof CAPABILITY_CATALOG;

// ============================================================
// capability 自動検出（静的解析）
// ============================================================

/**
 * バンドル済み Worker コードから使用中の Ubi API を静的検出し、capability を推定する。
 *
 * これは **情報表示（マニフェスト）用の over-approximate な推定**であり、セキュリティ境界
 * ではない。実際の enforcement は実行時ゲート + ユーザー承認（ModHostManager）で行われ、
 * 検出漏れ（動的アクセス・完全な分割代入など）は実行時に必ず拾われる。よって過剰申告寄り。
 *
 * ここを CAPABILITY_CATALOG と同じファイルに置くのは、検出テーブルとカタログが別リポジトリ
 * （build スクリプト側）に分散すると capability の追加・改名時に同期漏れが起きるため。
 * `cap` は必ず CAPABILITY_CATALOG のキーでなければならない（capability.test.ts の
 * drift-guard テストが検証する）。
 */
export interface CapabilityDetector {
    /** 検出対象の capability。CAPABILITY_CATALOG のキーである必要がある。 */
    readonly cap: string;
    /** どの Ubi API を使うとこの capability が付くかの人間向けヒント（ドキュメント生成が参照）。 */
    readonly api: string;
    readonly test: (code: string) => boolean;
}

export const CAPABILITY_DETECTORS: readonly CapabilityDetector[] = [
    { cap: 'net:fetch', api: 'Ubi.fetch', test: (c) => /\bUbi\.fetch\b/.test(c) },
    { cap: 'asset:read', api: 'Ubi.asset.*', test: (c) => /\bUbi\.asset\b/.test(c) },
    { cap: 'identity:token', api: 'Ubi.identity.token', test: (c) => /\bUbi\.identity\b/.test(c) },
    // `export default` は sandbox.worker.ts が自動で Ubi.ui.render() する対象（明示呼び出し不要）。
    {
        cap: 'ui:render',
        api: 'Ubi.ui.render / export default',
        test: (c) => /\bUbi\.ui\b/.test(c) || /\bexport\s+default\b/.test(c),
    },
    { cap: 'ui:toast', api: 'Ubi.ui.showToast', test: (c) => /\.showToast\s*\(/.test(c) },
    // scene:read は entity/state を触れば付くベースライン。
    {
        cap: 'scene:read',
        api: 'Ubi.entity.get / query, Ubi.state 読み取り',
        test: (c) => /\bUbi\.(entity|state)\b/.test(c),
    },
    // scene:update は書き込み系 API（update/spawn/destroy/state.sync）を使うときだけ付く。
    // 読み取り専用 mod に update 権限を過剰申告しないための絞り込み（依然 over-approx 寄り）。
    {
        cap: 'scene:update',
        api: 'Ubi.entity().update/spawn/destroy, Ubi.state.sync 書き込み',
        test: (c) => /\.(update|spawn|destroy|sync)\s*\(/.test(c),
    },
    { cap: 'event:emit', api: 'Ubi.event.emit', test: (c) => /\bUbi\.event\b/.test(c) },
    { cap: 'event:broadcast', api: 'Ubi.event.broadcast', test: (c) => /\.broadcast\s*\(/.test(c) },
    { cap: 'host:message', api: 'Ubi.event.sendToHost', test: (c) => /\.sendToHost\s*\(/.test(c) },
    { cap: 'canvas:draw', api: 'Ubi.canvas.*', test: (c) => /\bUbi\.canvas\b/.test(c) },
    { cap: 'surface:draw', api: 'Ubi.surface.*', test: (c) => /\bUbi\.surface\b/.test(c) },
    { cap: 'feed:read', api: 'Ubi.feed.read', test: (c) => /\bUbi\.feed\b/.test(c) },
    { cap: 'portal:travel', api: 'Ubi.portal.open', test: (c) => /\bUbi\.portal\b/.test(c) },
    { cap: 'media:control', api: 'Ubi.media.*', test: (c) => /\bUbi\.media\b/.test(c) },
];

/** バンドル済みコードから capability 一覧を検出する（ソート済み・重複なし）。 */
export function detectCapabilities(code: string): string[] {
    return CAPABILITY_DETECTORS.filter((d) => d.test(code))
        .map((d) => d.cap)
        .sort();
}

/**
 * 派生ビューは prototype を持たない辞書にする。`capabilities: ["constructor"]` のような名前で
 * `Object.prototype` の関数を引いてしまうと、allowlist の構築が例外になり権限名の検査も崩れる。
 */
const dictionaryOf = <T>(entries: Iterable<readonly [string, T]>): Readonly<Record<string, T>> =>
    Object.assign(Object.create(null) as Record<string, T>, Object.fromEntries(entries));

/** capability → 許可コマンド一覧（カタログ由来の派生ビュー）。 */
export const CAPABILITY_COMMANDS: Readonly<Record<string, readonly string[]>> = dictionaryOf(
    Object.entries(CAPABILITY_CATALOG).map(([cap, spec]) => [cap, spec.commands] as const),
);

/** capability → 危険度（カタログ由来の派生ビュー）。 */
export const CAPABILITY_RISK: Readonly<Record<string, CapabilityRisk>> = dictionaryOf(
    Object.entries(CAPABILITY_CATALOG).map(([cap, spec]) => [cap, spec.risk] as const),
);

/**
 * コマンド → それを許可する capability の逆引き（カタログ由来の派生ビュー）。
 * on-demand 認可ゲートが「このコマンドはどの権限に属するか」を引くのに使う。
 */
export const COMMAND_TO_CAPABILITY: Readonly<Record<string, string>> = dictionaryOf(
    Object.entries(CAPABILITY_CATALOG).flatMap(([cap, spec]) => spec.commands.map((cmd) => [cmd, cap] as const)),
);

/** カタログに自前のキーとして定義された capability だけを返す（`constructor` などの継承された名前は未知）。 */
const specOf = (capability: string): CapabilitySpec | undefined =>
    Object.hasOwn(CAPABILITY_CATALOG, capability)
        ? (CAPABILITY_CATALOG as Record<string, CapabilitySpec>)[capability]
        : undefined;

/**
 * capability の危険度を返す。未知の capability は最も危険な dangerous として扱い、
 * 「知らない権限は既定で承認を要求する」フェイルセーフを保証する。
 */
export function getCapabilityRisk(capability: string): CapabilityRisk {
    return specOf(capability)?.risk ?? 'dangerous';
}

/** capability を人間に説明するための情報（見える化）。 */
export interface CapabilityInfo {
    readonly capability: string;
    readonly risk: CapabilityRisk;
    readonly label: string;
    readonly description: string;
    /** カタログに定義がある既知の capability か。未知なら false。 */
    readonly known: boolean;
}

/**
 * capability を UI/診断で表示するための説明を返す。
 * 未知の capability も安全側 (dangerous) の説明として必ず値を返す。
 */
export function describeCapability(capability: string): CapabilityInfo {
    const spec = specOf(capability);
    if (spec) {
        return { capability, risk: spec.risk, label: spec.label, description: spec.description, known: true };
    }
    return {
        capability,
        risk: 'dangerous',
        label: capability,
        description: '不明な権限（安全のため既定で承認が必要）',
        known: false,
    };
}

/** カタログ全 capability の説明一覧（設定画面などの見える化用）。 */
export function listCapabilities(): CapabilityInfo[] {
    return Object.keys(CAPABILITY_CATALOG).map(describeCapability);
}

/**
 * capability 宣言の有無に関わらず常に許可するコアコマンド。
 * - CMD_LOG      : デバッグログ（制限すると開発体験が著しく悪化）
 * - CMD_ABORT    : 自分の実行中リクエストの取り消し（権限を広げない）
 * - CMD_READY    : Worker の初期化通知（必須）
 * - CMD_GRIP     : SDK コアの「掴む」機能（pen.worker 等が普通に使う）
 * - CMD_RIDE     : SDK コアの「乗る」機能（乗り物 mod が普通に使う）
 * - EDITOR_SCHEMA: エディタ用スキーマ通知
 */
export const ALWAYS_ALLOWED_COMMANDS: readonly string[] = [
    'CMD_LOG',
    'CMD_ABORT',
    'CMD_READY',
    'CMD_GRIP',
    'CMD_RIDE',
    'EDITOR_SCHEMA',
];

/**
 * 宣言された capability から、許可する Worker コマンドの allowlist を構築する。
 *
 * - `capabilities` が undefined でもコアコマンドのみの default-deny になる（全許可はしない）。
 * - 未知の capability は対応コマンドを持たないため単に無視される（コマンドは増えない）。
 *
 * これが唯一の allowlist 生成経路であり、ModHostManager の capability ゲートはこの結果に従う。
 */
export function buildAllowedCommands(capabilities: readonly string[] | undefined): Set<string> {
    const allowed = new Set<string>(ALWAYS_ALLOWED_COMMANDS);
    for (const cap of capabilities ?? []) {
        for (const cmd of CAPABILITY_COMMANDS[cap] ?? []) {
            allowed.add(cmd);
        }
    }
    return allowed;
}
