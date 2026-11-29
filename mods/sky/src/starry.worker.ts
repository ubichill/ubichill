/**
 * sky:starry — 奥行きのある星空の背景。Component の箱いっぱいに、Host が渡す描く面（Ubi.surface）へ WebGL2 で描く。
 *
 * - 星は 3 つの層に分かれ、カーソルを動かすと奥行きに応じてずれる（遠いほど小さく）。カーソルは Host の入力から読むので、
 *   ワールドの後ろに置いて面にポインタが来なくても反応する。
 * - ガラスの板が漂い、カーソルの近くの星が星座の線でつながり、ときどき流れ星が流れる。
 * - 色は夜・夕暮れ・auto（見ている人の時刻で混ぜる）。動きを減らす設定では止まった 1 枚を描く。
 *
 * 部屋で共有する状態は持たない（各自の画面に描くだけ）。設定は data を読むだけで書かない。
 */

import type { ComponentConfig, Surface, SurfaceFrame } from 'ubichill';
import { createSkyRenderer, type SkyRenderer } from './gl/renderer';
import { PALETTES, paletteWeight } from './palette';
import { DEFAULT_SETTINGS, readSkySettings, type SkySettings, sameSettings } from './settings';

export const config: ComponentConfig = {
    thumbnail: 'previews/starry.svg',
    description:
        '星空の背景。ワールドの後ろ（奥の層）に画面いっぱいに描く。カーソルで奥行きが動き、ガラスの板が漂い、カーソルの近くの星が星座の線でつながる。ときどき流れ星。',
    watchEntityTypes: ['sky:starry'],
    watchScope: 'entity',
    defaultTransform: { x: 0, y: 0, w: 1600, h: 900 },
    overlay: 'backdrop',
    capabilities: ['scene:read', 'surface:draw'],
    dataFields: {
        palette: {
            type: 'enum',
            default: 'auto',
            options: ['auto', 'night', 'dusk'],
            label: '色',
            help: 'auto は見ている人の時刻で決まる（16〜19 時は夕暮れ、ほかは夜。境目はゆっくり混ざる）',
        },
        density: { type: 'number', default: 1, min: 0.2, max: 2, step: 0.1, label: '星の多さ' },
        glass: { type: 'boolean', default: true, label: 'ガラスの板' },
        meteors: { type: 'boolean', default: true, label: '流れ星' },
        horizon: {
            type: 'boolean',
            default: true,
            label: '地平線の丘',
            help: '手前の景色を自分で置くときは外す',
        },
    },
};

const settings: { current: SkySettings } = { current: DEFAULT_SETTINGS };
const view: { surface: Surface | null } = { surface: null };

/** 同じワールドの同じ空は、だれが見ても同じ星の並びにする。 */
function seedOf(text: string): number {
    return Array.from(text).reduce(
        (hash, ch) => Math.imul(hash ^ (ch.codePointAt(0) ?? 0), 16777619) >>> 0,
        2166136261,
    );
}

const hourNow = (): number => {
    const now = new Date();
    return now.getHours() + now.getMinutes() / 60;
};

function applyData(data: unknown): void {
    const next = readSkySettings(data);
    if (sameSettings(next, settings.current)) return;
    settings.current = next;
    view.surface?.requestFrame();
}

/** WebGL2 の無い環境の代わり。動かないが、真っ黒にはしない。 */
function drawFallback(ctx: OffscreenCanvasRenderingContext2D, frame: SurfaceFrame): void {
    const sky = PALETTES.night.sky;
    const gradient = ctx.createLinearGradient(0, 0, 0, frame.height);
    sky.forEach(([r, g, b], i) => {
        gradient.addColorStop(i / (sky.length - 1), `rgb(${r * 255}, ${g * 255}, ${b * 255})`);
    });
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, frame.width, frame.height);
}

function startWebGl(surface: Surface, gl: WebGL2RenderingContext, seed: number): void {
    const renderer: { current: SkyRenderer | null; reported: boolean } = { current: null, reported: false };
    // 作る途中でコンテキストを失うと、シェーダーなどが作れずに例外になる。そのときは戻った知らせで作り直す
    const build = (): SkyRenderer | null => {
        if (gl.isContextLost()) return null;
        try {
            return createSkyRenderer(gl, seed);
        } catch (error) {
            if (!gl.isContextLost() && !renderer.reported) {
                renderer.reported = true;
                Ubi.log(`星空の描画を準備できませんでした: ${String(error)}`, 'error');
            }
            return null;
        }
    };
    // 作るより先に聞いておく（作っている間に失って戻っても取りこぼさない）
    surface.canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        renderer.current = null;
    });
    surface.canvas.addEventListener('webglcontextrestored', () => {
        renderer.current = build();
        surface.requestFrame();
    });
    renderer.current = build();
    surface.onFrame((frame) => {
        renderer.current?.render({
            ...frame,
            settings: settings.current,
            paletteWeight: paletteWeight(settings.current.palette, hourNow()),
        });
    });
}

async function start(): Promise<void> {
    // 古い Host（v7 以前）には Ubi.surface 自体が無い。描く場所が無いので何もしない（ワールドのほかの部分は動く）
    if (!(Ubi.runtime?.supports('surface') ?? false)) {
        Ubi.log('この Host は描く面（Ubi.surface）に対応していないので、星空を描きません', 'warn');
        return;
    }
    const self = Ubi.componentInstanceId;
    if (self) {
        const entity = await Ubi.entity.get(self).catch(() => null);
        applyData(entity?.data);
    }
    const surface = await Ubi.surface.open();
    view.surface = surface;
    const seed = seedOf(Ubi.entityId ?? self ?? 'sky');
    const gl = surface.canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        powerPreference: 'low-power',
    });
    if (gl) {
        startWebGl(surface, gl, seed);
    } else {
        Ubi.log('WebGL2 が使えないので、星空をグラデーションだけで描きます', 'warn');
        const ctx = surface.canvas.getContext('2d');
        if (ctx) surface.onFrame((frame) => drawFallback(ctx, frame));
    }
    // auto の色は時刻で変わる。止まった 1 枚（動きを減らす）も描き直す
    setInterval(() => {
        if (settings.current.palette === 'auto') surface.requestFrame();
    }, 60_000);
}

// 設定（data）がエディタで変わったら読み直す
Ubi.registerSystem((_entities, _deltaTime, events) => {
    for (const event of events) {
        if (event.type !== 'entity:sky:starry') continue;
        const entity = event.payload as { id?: string; data?: unknown } | undefined;
        if (entity && entity.id === Ubi.componentInstanceId) applyData(entity.data);
    }
});

start().catch((error: unknown) => {
    Ubi.log(`星空を描けませんでした: ${String(error)}`, 'error');
});
