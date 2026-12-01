/**
 * ヒエラルキーの行に出す、その Entity が何か（純粋）。見た目の部品があれば実際の見た目（画像・文字・UI の四角）を、
 * 無ければスクリプト・データの部品の絵を出す。部品の種類は {@link AvailableEntityKind.category}。
 */
import {
    CORE_COMPONENT_TYPES,
    ImageDataSchema,
    readCoreData,
    TextDataSchema,
    UiDataSchema,
} from '@ubichill/core-components';
import type { ComponentCategory, InitialEntity } from '@ubichill/shared';
import type { PreviewImageSource } from '@/lib/mods/previewImage';
import type { AvailableEntityKind } from './entityKinds';

/** 型から部品の宣言を引く（読み込めていない mod の部品は undefined） */
export type KindLookup = (
    type: string,
) => Pick<AvailableEntityKind, 'category' | 'thumbnail' | 'displayName'> | undefined;

/** 欄の値（URL か asset: の参照）を、エディタで描ける画像の URL にする。描けなければ null */
export type ImageResolver = (value: string) => string | null;

/** 見た目の絵の一辺（px）。UI の四角はこの中に縦横比を保って収める */
export const ENTITY_LOOK_SIZE = 20;
/** UI の四角の短い辺の下限（細長いボタンも四角に見えるように） */
const BOX_MIN_SIDE = 8;
/** 画像の箱の長い辺が短い辺のこの倍を超えたら、真ん中を切り出す */
const IMAGE_CROP_RATIO = 3;

/** 箱が細長くて、全体を縮めると線にしか見えないか */
export function isElongated(width: number, height: number): boolean {
    if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) return false;
    return Math.max(width, height) / Math.min(width, height) > IMAGE_CROP_RATIO;
}

export type EntityLook =
    /**
     * 画像（描けない画像は src が null で、画像の部品の絵を出す）。crop は箱がとても細長いとき（山の遠景など）で、
     * 全体を縮めると線にしか見えないので、真ん中を切り出して出す
     */
    | { kind: 'image'; src: string | null; crop: boolean }
    /** 文字（最初の 1 文字を文字の色で）。明るい色の文字は暗い地に置く */
    | { kind: 'text'; glyph: string; color: string; onDark: boolean }
    /** UI の四角（塗り・枠線・角丸。大きさは {@link ENTITY_LOOK_SIZE} に縮めたもの） */
    | { kind: 'box'; fill: string | null; border: string | null; width: number; height: number; radius: number }
    /** 部品の絵（mod の画像があれば画像） */
    | { kind: 'part'; type: string; category: ComponentCategory | null; thumbnail?: PreviewImageSource }
    /** 部品が無く、子だけを持つ（まとめるための Entity） */
    | { kind: 'group' }
    /** 部品も子も無い */
    | { kind: 'empty' };

export interface EntitySummary {
    look: EntityLook;
    /** 一番目立つ種類（見た目があれば見た目、無ければスクリプト、無ければデータ）。部品が無い・分からなければ null */
    category: ComponentCategory | null;
    /** 部品の名前の並び（行の説明に使う） */
    parts: string[];
}

const NONE = 'transparent';
const orNull = (color: string): string | null => (color === NONE ? null : color);

/** 文の最初の見える 1 文字。差し込み（`{worldName}` など）は値が決まっていないので飛ばす */
export function firstGlyph(text: string): string | null {
    const [glyph] = Array.from(text.replace(/\{[A-Za-z]+\}/g, '').replace(/\s+/g, ''));
    return glyph ?? null;
}

/** `#RRGGBB` の明るさ（0〜1、WCAG の相対輝度）。読めなければ 0 */
export function luminance(hex: string): number {
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
    if (!match) return 0;
    const [r, g, b] = match.slice(1).map((part) => {
        const c = Number.parseInt(part, 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 明るい文字（白に近い色）は、明るい地の上では読めないので暗い地に置く */
const LIGHT_TEXT = 0.45;

const textLook = (text: string, color: string): EntityLook | null => {
    const glyph = firstGlyph(text);
    return glyph ? { kind: 'text', glyph, color, onDark: luminance(color) > LIGHT_TEXT } : null;
};

/** 縦横比を保って一辺 {@link ENTITY_LOOK_SIZE} に収め、短い辺は {@link BOX_MIN_SIDE} より細くしない */
export function fitBox(width: number, height: number): { width: number; height: number; scale: number } {
    const w = width > 0 && Number.isFinite(width) ? width : 1;
    const h = height > 0 && Number.isFinite(height) ? height : 1;
    const scale = ENTITY_LOOK_SIZE / Math.max(w, h);
    return {
        width: Math.max(BOX_MIN_SIDE, Math.round(w * scale)),
        height: Math.max(BOX_MIN_SIDE, Math.round(h * scale)),
        scale,
    };
}

type Component = InitialEntity['components'][number];

/** 部品の箱の大きさ（Component の transform が Entity の transform を上書きする） */
const sizeOf = (entity: InitialEntity, component: Component) => ({
    width: component.transform?.w ?? entity.transform.w ?? 0,
    height: component.transform?.h ?? entity.transform.h ?? 0,
});

/** 見た目の部品から、実際の見た目を作る。作れない（崩れた data・描く物が無い）ときは null（部品の絵にする） */
function visualLook(entity: InitialEntity, component: Component, resolveImage: ImageResolver): EntityLook | null {
    switch (component.type) {
        case CORE_COMPONENT_TYPES.image: {
            const parsed = readCoreData(ImageDataSchema, component.data);
            // フィードの画像（ほかのワールドのサムネイル）は、エディタでは決まっていないので画像の絵にする
            if (!parsed.success || parsed.data.source !== '') return null;
            const size = sizeOf(entity, component);
            return {
                kind: 'image',
                src: parsed.data.src === '' ? null : resolveImage(parsed.data.src),
                crop: isElongated(size.width, size.height),
            };
        }
        case CORE_COMPONENT_TYPES.text: {
            const parsed = readCoreData(TextDataSchema, component.data);
            return parsed.success ? textLook(parsed.data.text, parsed.data.color) : null;
        }
        case CORE_COMPONENT_TYPES.ui: {
            const parsed = readCoreData(UiDataSchema, component.data);
            if (!parsed.success) return null;
            const { fill, border, borderWidth, radius, text, color } = parsed.data;
            const drawnBorder = borderWidth > 0 ? orNull(border) : null;
            if (orNull(fill) || drawnBorder) {
                const size = sizeOf(entity, component);
                const box = fitBox(size.width, size.height);
                return {
                    kind: 'box',
                    fill: orNull(fill),
                    border: drawnBorder,
                    width: box.width,
                    height: box.height,
                    radius: Math.min(Math.round(radius * box.scale), Math.floor(Math.min(box.width, box.height) / 2)),
                };
            }
            // 塗りも枠線も無い UI は文字だけが見える
            return textLook(text, color);
        }
        default:
            return null;
    }
}

const CATEGORY_ORDER: readonly ComponentCategory[] = ['visual', 'script', 'data'];

/**
 * Entity が何かを決める。見た目の部品（並びの最初のもの）があれば実際の見た目、無ければスクリプト・データの順に
 * 最初の部品の絵。種類の分からない部品（読み込めない mod）しか無ければ、その最初の部品の絵（種類なし）。
 */
export function summarizeEntity(entity: InitialEntity, lookup: KindLookup, resolveImage: ImageResolver): EntitySummary {
    const components = entity.components;
    const parts = components.map((c) => lookup(c.type)?.displayName ?? c.type);
    if (components.length === 0) {
        return { look: { kind: entity.children.length > 0 ? 'group' : 'empty' }, category: null, parts };
    }
    const categoryOf = (c: Component) => lookup(c.type)?.category ?? null;
    const category = CATEGORY_ORDER.find((cat) => components.some((c) => categoryOf(c) === cat)) ?? null;
    const lead = components.find((c) => categoryOf(c) === category) ?? components[0];
    const partLook = (c: Component): EntityLook => ({
        kind: 'part',
        type: c.type,
        category: categoryOf(c),
        thumbnail: lookup(c.type)?.thumbnail,
    });
    if (!lead) return { look: { kind: 'empty' }, category, parts };
    const look = (category === 'visual' && visualLook(entity, lead, resolveImage)) || partLook(lead);
    return { look, category, parts };
}

/** 行の説明（読み上げ・ホバーで出す）。プレハブか・部品の並び */
export function describeEntity(summary: EntitySummary, prefab: boolean): string {
    const what =
        summary.look.kind === 'group'
            ? '子の Entity をまとめる'
            : summary.look.kind === 'empty'
              ? '部品なし'
              : summary.parts.join('・');
    return prefab ? `プレハブ・${what}` : what;
}
