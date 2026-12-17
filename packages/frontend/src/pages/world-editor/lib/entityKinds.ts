import {
    CORE_COMPONENT_TYPES,
    FEED_NAMES,
    FEED_PART_MAX_ITEMS,
    IMAGE_FITS,
    IMAGE_MOTIONS,
    PORTAL_LABEL_MAX_LENGTH,
    SWITCH_MAX_TARGETS,
    TEXT_ALIGNS,
    TEXT_SIZE_RANGE,
    UI_BORDER_WIDTH_MAX,
    UI_RADIUS_MAX,
    VIDEO_FITS,
} from '@ubichill/core-components';
import { createDefaultColliderData } from '@ubichill/runtime';
import { type ComponentCategory, FEED_TEXT_FIELDS, isComponentCategory, type OverlayMode } from '@ubichill/shared';
import { type PreviewImageSource, previewImageSource } from '../../../lib/mods/previewImage';

/**
 * modの data フィールド宣言。インスペクタで「必ず表示する」フィールドの仕様。
 */
export type DataFieldSpec =
    | { type: 'string'; default?: string; multiline?: boolean; placeholder?: string; label?: string; help?: string }
    | {
          type: 'number';
          default?: number;
          min?: number;
          max?: number;
          step?: number;
          label?: string;
          help?: string;
      }
    | { type: 'boolean'; default?: boolean; label?: string; help?: string }
    | { type: 'color'; default?: string; label?: string; help?: string }
    | { type: 'url'; default?: string; placeholder?: string; label?: string; help?: string }
    // 画像の URL。このサーバーに画像を上げるボタンも出す（core:image）
    | { type: 'image'; default?: string; label?: string; help?: string }
    // 動画のファイルの URL。このサーバーに動画を上げるボタンも出す（core:video）
    | { type: 'video'; default?: string; label?: string; help?: string }
    // optionLabels: 選択肢に出す名前（無ければ値をそのまま出す）
    | {
          type: 'enum';
          default?: string;
          options: string[];
          optionLabels?: Readonly<Record<string, string>>;
          label?: string;
          help?: string;
      }
    | { type: 'json'; default?: unknown; label?: string; help?: string }
    // 配列: 各要素を item スキーマで編集する。エディタは「行リスト＋追加/削除」で描画する。
    | { type: 'array'; default?: unknown[]; item: DataFields; label?: string; help?: string }
    // 他 Entity（単体）への参照。値は entityId。Hierarchy からの D&D で指定する。
    // access: 'read'（既定）は読み取りのみ、'write' は参照先への更新も許可する。
    // component: 参照先が持つべき Component 型。required: 未設定をワールドの問題にする。
    | {
          type: 'entityRef';
          default?: string;
          access?: 'read' | 'write';
          component?: string;
          required?: boolean;
          label?: string;
          help?: string;
      }
    // 他 Entity（複数）への参照。値は entityId の配列。
    | {
          type: 'entityRefArray';
          default?: string[];
          access?: 'read' | 'write';
          component?: string;
          required?: boolean;
          label?: string;
          help?: string;
      };

export type DataFields = Record<string, DataFieldSpec>;

/**
 * modの manifest から取得できる、エディタで配置可能なエンティティ種別。
 */
export interface AvailableEntityKind {
    modName: string;
    kind: string; // "modName:entityKey"
    singleton?: boolean;
    canvasTargets?: string[];
    mediaTargets?: string[];
    /** デフォルトでサイズが必要そうかの推定（mediaTargets / canvasTargets を持つ場合は持たせる） */
    suggestSize: boolean;
    /** modが推奨する初期 transform（部分指定可） */
    defaultTransform?: Partial<{
        x: number;
        y: number;
        z: number;
        w: number;
        h: number;
        scale: number;
        rotation: number;
    }>;
    /** インスペクタで必ず表示する data フィールドの宣言 */
    dataFields?: DataFields;
    /**
     * Component を足したときの data。dataFields の default（data に無いときに描く値）より優先する。
     * 置いてすぐ見えるようにしたい値は、描く値を変えずにここで書く。
     */
    defaultData?: Record<string, unknown>;
    /** 見た目の画像（manifest の `thumbnail`。assetIntegrity で hash を固定したものだけ） */
    thumbnail?: PreviewImageSource;
    /** 表示名（manifest の `displayName`） */
    displayName?: string;
    /** 見た目の描画方式。manifest の canvasTargets / ui:render capability から自動判定。 */
    viewKind: 'jsx' | 'canvas' | 'logic';
    /** 部品の種類（一覧の分け方・ヒエラルキーの印）。mod は manifest の `category`、無ければ描き方から決める */
    category: ComponentCategory;
    /** 画面固定オーバーレイの既定値（基準の角。`true` は `top-left`）。 */
    overlay?: OverlayMode;
}

/** フィードの部品を指す欄（UI・テキスト・イメージ・ポータル）。指した件が無ければ描かない */
const FEED_SOURCE_FIELDS = {
    source: {
        type: 'entityRef',
        default: '',
        component: CORE_COMPONENT_TYPES.feed,
        label: 'データ',
        help: 'フィードの部品を持つ Entity をヒエラルキーからドラッグして選ぶと、その何件目かを見せます。件が無いときは描きません（エディタでは見本を薄く出します）。',
    },
    item: {
        type: 'number',
        default: 1,
        min: 1,
        max: FEED_PART_MAX_ITEMS,
        step: 1,
        label: '何件目',
    },
} satisfies DataFields;

/** 文に差し込める名前の説明（フィードの部品を指したときの文） */
const FEED_TEXT_HELP = `データを選ぶと、文の ${FEED_TEXT_FIELDS['instances.lively'].map((field) => `{${field.key}}`).join('・')} を、その件の値（${FEED_TEXT_FIELDS['instances.lively'].map((field) => field.label).join('・')}）に置き換えます。`;

/** ワープ・スイッチを押すもの。自分では描かず、同じ Entity のボタンにした UI で動く */
const PRESSED_BY_UI_HELP = '押すのは、同じ Entity の「ボタンにする」をオンにした UI です。';

/** modのインストール有無に関係なく、Hostが必ず提供する組み込みComponent。 */
export const CORE_ENTITY_KINDS: AvailableEntityKind[] = [
    {
        modName: 'core',
        kind: CORE_COMPONENT_TYPES.collider,
        category: 'data',
        displayName: 'コライダー',
        suggestSize: true,
        defaultData: { ...createDefaultColliderData() },
        viewKind: 'logic',
    },
    {
        modName: 'core',
        kind: CORE_COMPONENT_TYPES.video,
        category: 'visual',
        displayName: 'ビデオ',
        suggestSize: true,
        defaultTransform: { w: 640, h: 360 },
        dataFields: {
            src: {
                type: 'video',
                default: '',
                label: '動画',
                help: '動画（MP4・WebM）を選んで上げるか、動画のファイルの URL を入れる。YouTube は流せないので、動画プレイヤー（mod）を使う。',
            },
            fit: {
                type: 'enum',
                options: [...VIDEO_FITS],
                optionLabels: { contain: '全体を見せる', cover: '枠を埋める' },
                default: 'contain',
                label: '収め方',
                help: '枠を埋めると端が切れる。',
            },
            loop: { type: 'boolean', default: true, label: 'くり返す' },
            sound: {
                type: 'boolean',
                default: false,
                label: '音を出す',
                help: '見る人がページを操作するまでは音なしで流れる。見る人ごとに流れ、部屋の全員で位置はそろわない。',
            },
        },
        viewKind: 'jsx',
    },
    {
        modName: 'core',
        kind: CORE_COMPONENT_TYPES.ui,
        category: 'visual',
        displayName: 'UI',
        suggestSize: true,
        defaultTransform: { w: 200, h: 80 },
        // 置いたときは白い角丸の四角にテキストが入る。data に無い項目は描かない（YAML で書いた UI と同じ）
        defaultData: { text: 'テキスト', size: 20, fill: '#ffffff', border: '#1b2a44', radius: 12 },
        dataFields: {
            text: { type: 'string', multiline: true, default: '', label: 'テキスト', help: FEED_TEXT_HELP },
            size: {
                type: 'number',
                default: 24,
                min: TEXT_SIZE_RANGE.min,
                max: TEXT_SIZE_RANGE.max,
                step: 1,
                label: '文字の大きさ（px）',
            },
            color: { type: 'color', default: '#1b2a44', label: '文字の色' },
            align: {
                type: 'enum',
                options: [...TEXT_ALIGNS],
                optionLabels: { left: '左', center: '中央', right: '右' },
                default: 'center',
                label: '揃え',
            },
            bold: { type: 'boolean', default: false, label: '太字' },
            fill: {
                type: 'string',
                default: 'transparent',
                label: '塗りの色',
                help: '#RRGGBB か transparent（塗りなし）。',
            },
            border: {
                type: 'string',
                default: 'transparent',
                label: '枠線の色',
                help: '#RRGGBB か transparent（枠線なし）。',
            },
            borderWidth: {
                type: 'number',
                default: 2,
                min: 0,
                max: UI_BORDER_WIDTH_MAX,
                step: 1,
                label: '枠線の太さ（px）',
            },
            radius: {
                type: 'number',
                default: 0,
                min: 0,
                max: UI_RADIUS_MAX,
                step: 1,
                label: '角丸（px）',
                help: '大きくすると丸くなります。',
            },
            button: {
                type: 'boolean',
                default: false,
                label: 'ボタンにする',
                help: '押せるようにして、押したときに同じ Entity のスクリプト（ワープ・スイッチ・ポータル・リミックス）を動かします。',
            },
            markup: {
                type: 'string',
                multiline: true,
                label: 'HTML（上級者向け）',
                help: 'テキストの代わりに、看板・説明・リンクなどを HTML 風に書けます。使えるタグ・属性は mod の UI と同じ（script やイベント属性は動かない）。リンクは新しいタブで開く。ボタンにした UI では見た目だけで、リンクは押せない。',
            },
            ...FEED_SOURCE_FIELDS,
        },
        viewKind: 'jsx',
    },
    {
        modName: 'core',
        kind: CORE_COMPONENT_TYPES.image,
        category: 'visual',
        displayName: 'イメージ',
        suggestSize: true,
        defaultTransform: { w: 320, h: 240 },
        dataFields: {
            src: {
                type: 'image',
                default: '',
                label: '画像',
                help: '画像を選んで上げるか、http(s) の URL を入れる。',
            },
            fit: {
                type: 'enum',
                options: [...IMAGE_FITS],
                default: 'contain',
                label: '収め方',
                help: 'contain は全体を見せる、cover は枠を埋める（端が切れる）、fill は枠に合わせて伸ばす。',
            },
            alt: { type: 'string', default: '', label: '説明', help: '読み上げや、読み込めないときに出す。' },
            motion: {
                type: 'enum',
                options: [...IMAGE_MOTIONS],
                optionLabels: { none: 'なし', sway: 'ゆれる', float: 'ふわふわ', breathe: '呼吸', flicker: 'ゆらめき' },
                default: 'none',
                label: '動き',
                help: '木や草はゆれる、灯りや火はゆらめき。設定の「動きを減らす」を選んだ人には止まって見える。',
            },
            ...FEED_SOURCE_FIELDS,
        },
        viewKind: 'jsx',
    },
    {
        modName: 'core',
        kind: CORE_COMPONENT_TYPES.text,
        category: 'visual',
        displayName: 'テキスト',
        suggestSize: true,
        defaultTransform: { w: 320, h: 80 },
        defaultData: { text: 'ようこそ' },
        dataFields: {
            text: { type: 'string', multiline: true, default: '', label: '文字', help: FEED_TEXT_HELP },
            size: {
                type: 'number',
                default: 24,
                min: TEXT_SIZE_RANGE.min,
                max: TEXT_SIZE_RANGE.max,
                step: 1,
                label: '大きさ（px）',
            },
            color: { type: 'color', default: '#1b2a44', label: '文字の色' },
            background: {
                type: 'string',
                default: 'transparent',
                label: '背景の色',
                help: '#RRGGBB か transparent（背景なし）。',
            },
            align: { type: 'enum', options: [...TEXT_ALIGNS], default: 'left', label: '揃え' },
            bold: { type: 'boolean', default: false, label: '太字' },
            ...FEED_SOURCE_FIELDS,
        },
        viewKind: 'jsx',
    },
    {
        modName: 'core',
        kind: CORE_COMPONENT_TYPES.portal,
        category: 'script',
        displayName: 'ポータル',
        suggestSize: true,
        // 行き先のサムネイルの丸い窓（幅いっぱい）と、その上の名前
        defaultTransform: { w: 180, h: 228 },
        dataFields: {
            world: {
                type: 'string',
                default: '',
                placeholder: '@ID/名前',
                label: '行き先のワールド',
                help: 'ワールドのページの @ID/名前、このサーバーのワールドの ID、ワールドの URL のどれか。データを選んだときは、その件が無いときの行き先（空なら押せない）。',
            },
            label: {
                type: 'string',
                default: '',
                placeholder: '行き先のワールドの名前',
                label: `名前（${PORTAL_LABEL_MAX_LENGTH} 文字まで）`,
                help: '空なら、行き先のワールドの名前を出します。同じ Entity の UI を「ボタンにする」と、丸い窓の代わりにその UI を押したときに動きます。',
            },
            ...FEED_SOURCE_FIELDS,
        },
        viewKind: 'jsx',
    },
    {
        modName: 'core',
        kind: CORE_COMPONENT_TYPES.warp,
        category: 'script',
        displayName: 'ワープ',
        suggestSize: true,
        defaultTransform: { w: 200, h: 56 },
        dataFields: {
            target: {
                type: 'entityRef',
                default: '',
                label: '行き先',
                help: `押すと、この Entity が画面の中心に来ます。ヒエラルキーから Entity をドラッグして選びます。${PRESSED_BY_UI_HELP}`,
            },
        },
        viewKind: 'jsx',
    },
    {
        modName: 'core',
        kind: CORE_COMPONENT_TYPES.switch,
        category: 'script',
        displayName: 'スイッチ',
        suggestSize: true,
        defaultTransform: { w: 200, h: 56 },
        dataFields: {
            targets: {
                type: 'entityRefArray',
                default: [],
                label: `見え隠れさせる Entity（${SWITCH_MAX_TARGETS} 個まで）`,
                help: `押すと、インスタンスの全員の画面で、選んだ Entity（とその子）の見える・見えないが切り替わります。最初から隠すものは、ヒエラルキーの目で隠します。${PRESSED_BY_UI_HELP}`,
            },
        },
        viewKind: 'jsx',
    },
    {
        modName: 'core',
        kind: CORE_COMPONENT_TYPES.remix,
        category: 'script',
        displayName: 'リミックス',
        suggestSize: true,
        defaultTransform: { w: 220, h: 56 },
        // 項目は無い。いつも置いたワールドのコピーを開き、置くことがコピーを勧める印になる
        dataFields: {},
        viewKind: 'jsx',
    },
    {
        modName: 'core',
        kind: CORE_COMPONENT_TYPES.spawn,
        category: 'data',
        displayName: 'スポーン',
        suggestSize: true,
        defaultTransform: { w: 160, h: 48 },
        dataFields: {},
        viewKind: 'jsx',
    },
    {
        modName: 'core',
        kind: CORE_COMPONENT_TYPES.feed,
        category: 'data',
        displayName: 'フィード',
        suggestSize: true,
        // データの部品は描かない。エディタでだけ名札を出すので小さく置く
        defaultTransform: { w: 120, h: 40 },
        dataFields: {
            feed: {
                type: 'enum',
                options: [...FEED_NAMES],
                default: 'instances.lively',
                optionLabels: { 'instances.lively': 'にぎわっているインスタンス' },
                label: 'フィード',
                help: 'にぎわっているインスタンス: このサーバーの、だれでもそのまま入れるインスタンスのうち 2 人以上いるものを人数の多い順に。UI・テキスト・イメージ・ポータルの「データ」でこの Entity を選ぶと、その何件目かを見せます。',
            },
            limit: {
                type: 'number',
                default: 5,
                min: 1,
                max: FEED_PART_MAX_ITEMS,
                step: 1,
                label: '読む件数',
            },
            excludeHere: {
                type: 'boolean',
                default: true,
                label: '今いるインスタンスを除く',
            },
        },
        viewKind: 'logic',
    },
];

/**
 * manifest の dataFields から、エディタが読める形の宣言だけを残す。manifest は読み込み時に検証しないので、
 * `null` などの崩れた宣言が 1 つあるだけで Inspector・参照の検査が落ちないようにする。
 */
export function usableDataFields(raw: unknown): DataFields | undefined {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
    return Object.fromEntries(
        Object.entries(raw).filter(
            (entry): entry is [string, DataFieldSpec] =>
                typeof entry[1] === 'object' &&
                entry[1] !== null &&
                typeof (entry[1] as { type?: unknown }).type === 'string',
        ),
    );
}

export interface VersionedManifestComponent {
    singleton?: boolean;
    canvasTargets?: string[];
    mediaTargets?: string[];
    capabilities?: string[];
    defaultTransform?: AvailableEntityKind['defaultTransform'];
    dataFields?: unknown;
    thumbnail?: string;
    displayName?: string;
    overlay?: OverlayMode;
    /** Worker を持たないデータ専用 Component。設定欄（dataFields）が無ければ mod が spawn するだけで、エディタでは置かない */
    dataOnly?: boolean;
    /** 部品の種類。manifest は検証せずに読むので、知らない値も入りうる */
    category?: unknown;
}

/**
 * エディタで置ける Component か。データ専用でも設定欄を持つもの（例: 弾幕の敵。範囲の Worker が読む）は
 * ワールドの作者が置いて設定する部品なので並べる。設定欄の無いもの（例: pen:stroke）は mod が spawn するだけ。
 */
function isPlaceable(meta: VersionedManifestComponent): boolean {
    if (meta.dataOnly !== true) return true;
    return Object.keys(usableDataFields(meta.dataFields) ?? {}).length > 0;
}

/** 自分の箱に描く Component か（Host の canvas に描く canvasTargets と、自分で描く面の surface:draw）。 */
const drawsInBox = (meta: VersionedManifestComponent): boolean =>
    !!meta.canvasTargets?.length || !!meta.capabilities?.includes('surface:draw');

/**
 * 見た目の描画方式を manifest の実体（canvasTargets / surface:draw / ui:render capability）から自動判定する。
 * 明示的な renderKind 宣言は持たず、「何を使っているか」で決める。
 *  - canvasTargets か surface:draw があれば Canvas（2D・WebGL）
 *  - ui:render capability（`export default` / Ubi.ui.render）があれば jsx（VNode）
 *  - どちらも無ければロジックのみ（見た目なし）
 */
function deriveViewKind(meta: VersionedManifestComponent): 'jsx' | 'canvas' | 'logic' {
    if (drawsInBox(meta)) return 'canvas';
    if (meta.capabilities?.includes('ui:render')) return 'jsx';
    return 'logic';
}

/**
 * 部品の種類。manifest に書いた種類を使い、無い・知らない値なら描き方から決める
 * （データ専用はデータ、描くものは見た目、描かないものはスクリプト）。
 */
function deriveCategory(meta: VersionedManifestComponent): ComponentCategory {
    if (isComponentCategory(meta.category)) return meta.category;
    if (meta.dataOnly === true) return 'data';
    return deriveViewKind(meta) === 'logic' ? 'script' : 'visual';
}

/**
 * 1 つの mod の manifest から、エディタで配置できる entity kind を作る（純粋）。
 * 設定欄の無いデータ専用 Component（例: pen:stroke）は mod が実行中に spawn するものなので並べない。
 */
export function entityKindsFromManifest(
    modName: string,
    components: Record<string, VersionedManifestComponent>,
    versionedBase: string,
    assetIntegrity?: Readonly<Record<string, string>>,
): AvailableEntityKind[] {
    return Object.entries(components)
        .filter(([, meta]) => isPlaceable(meta))
        .map(([kind, meta]) => ({
            modName,
            kind,
            singleton: meta.singleton,
            canvasTargets: meta.canvasTargets,
            mediaTargets: meta.mediaTargets,
            suggestSize: drawsInBox(meta) || !!meta.mediaTargets?.length,
            defaultTransform: meta.defaultTransform,
            dataFields: usableDataFields(meta.dataFields),
            thumbnail: previewImageSource({ assetIntegrity }, versionedBase, meta.thumbnail),
            displayName: meta.displayName,
            viewKind: deriveViewKind(meta),
            category: deriveCategory(meta),
            overlay: meta.overlay,
        }));
}

/**
 * WorldDefinition の dependencies に登録された各modの manifest を読み、
 * 配置可能な entity kind 一覧を返す。
 */
