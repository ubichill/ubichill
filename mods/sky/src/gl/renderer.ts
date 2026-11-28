/**
 * 星空を WebGL2 で描く。重い空（グラデーション・天の川）は大きさか色が変わったときだけテクスチャに焼き、
 * 毎フレームは焼いた空を貼って、星（静的なバッファ）と動くもの（少しのインスタンス）を重ねるだけにする。
 */
import { bokehCenter, generateBokeh } from '../bokeh';
import { buildLinks, type Link, litLinks } from '../constellation';
import { generateHills } from '../hills';
import { meteorsAt } from '../meteors';
import { type Palette, paletteAt, type Rgb } from '../palette';
import { generatePanels, panelPose } from '../panels';
import { approach, layerOffset, maxShift, ORIGIN, parallaxTarget, type Vec2 } from '../parallax';
import type { SkySettings } from '../settings';
import { generateStars, MILKY_WAY, type Star } from '../stars';
import {
    bindInterleaved,
    createProgram,
    createWriter,
    type FloatWriter,
    QUAD_CORNERS,
    SEGMENT_CORNERS,
} from './program';
import {
    BACKGROUND_FS,
    BAKE_FS,
    FULLSCREEN_VS,
    POLY_FS,
    POLY_VS,
    SEGMENT_FS,
    SEGMENT_VS,
    SPRITE_FS,
    SPRITE_VS,
} from './shaders';

export interface SkyFrame {
    /** 描画バッファの画素と、面の CSS px。 */
    readonly width: number;
    readonly height: number;
    readonly cssWidth: number;
    readonly cssHeight: number;
    readonly pixelRatio: number;
    readonly elapsedMs: number;
    readonly deltaMs: number;
    readonly pointer: { readonly x: number; readonly y: number } | null;
    /** 動きを減らす設定の止まった 1 枚。視差・星座の線・流れ星は描かない。 */
    readonly still: boolean;
    readonly settings: SkySettings;
    /** 夕暮れの重み（0〜1）。 */
    readonly paletteWeight: number;
}

/** 空の奥行き（焼いた空のずれ）。星よりさらに遠い。 */
const SKY_DEPTH = 0.05;
const METEOR_DEPTH = 0.2;
/** 地平線の高さ（面の高さに対する割合）。stars.ts の地平線の減り方と合わせる。 */
const HORIZON = 0.88;
const PARALLAX_TIME_MS = 900;
const LINE_FADE_MS = 350;
const SPRITE_FLOATS = 12;
/**
 * 毎フレーム描く数の上限。ぼやけた光（10）・板の角（板 × 4）・星座の星と線・流れ星。板は 4K の画面でも 100 枚に届かない。
 * 超えた分は描かない（バッファを毎フレーム確保し直さない）。
 */
const SPRITE_CAPACITY = 1024;
const SEGMENT_CAPACITY = 1024;
const GLASS_CAPACITY = 256;
const SEGMENT_FLOATS = 14;
const POLY_FLOATS = 7;

const SPRITE_ATTRIBUTES = [
    [1, 2],
    [2, 1],
    [3, 4],
    [4, 4],
    [5, 1],
] as const;
const SEGMENT_ATTRIBUTES = [
    [1, 2],
    [2, 2],
    [3, 1],
    [4, 1],
    [5, 4],
    [6, 4],
] as const;
const POLY_ATTRIBUTES = [
    [0, 2],
    [1, 4],
    [2, 1],
] as const;

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
];

function starColor(star: Star, palette: Palette): Rgb {
    return star.temperature >= 0
        ? mix(palette.starWhite, palette.starWarm, star.temperature)
        : mix(palette.starWhite, palette.starCool, -star.temperature);
}

interface Scene {
    readonly key: string;
    readonly cssWidth: number;
    readonly cssHeight: number;
    readonly shift: number;
    readonly stars: readonly Star[];
    /** 星座に使う星（`stars` の中の明るめの星）と、そのつなぎ方。 */
    readonly linkStars: readonly Star[];
    readonly links: readonly Link[];
    readonly panels: ReturnType<typeof generatePanels>;
    readonly bokeh: ReturnType<typeof generateBokeh>;
    readonly hills: ReturnType<typeof generateHills>;
    /** 焼いた空が覆う範囲（CSS px。視差でずれても端が見えないよう外側を含む）。 */
    readonly skyRect: readonly [number, number, number, number];
}

function buildScene(cssWidth: number, cssHeight: number, settings: SkySettings, seed: number): Scene {
    const shift = maxShift(cssWidth, cssHeight);
    const starMargin = Math.ceil(shift * 0.6) + 4;
    const stars = generateStars({
        width: cssWidth,
        height: cssHeight,
        margin: starMargin,
        density: settings.density,
        seed,
    });
    const linkStars = stars.filter((s) => s.layer !== 'far' && s.brightness > 0.6);
    const skyMargin = Math.ceil(shift * SKY_DEPTH) + 2;
    return {
        key: sceneKey(cssWidth, cssHeight, settings),
        cssWidth,
        cssHeight,
        shift,
        stars,
        linkStars,
        links: buildLinks(linkStars, Math.max(70, Math.min(120, Math.min(cssWidth, cssHeight) * 0.11)), 2),
        panels: generatePanels(cssWidth, cssHeight, seed),
        bokeh: generateBokeh(cssWidth, cssHeight, seed),
        hills: generateHills(cssWidth, cssHeight, Math.ceil(shift) + 4, seed),
        skyRect: [-skyMargin, -skyMargin, cssWidth + skyMargin * 2, cssHeight + skyMargin * 2],
    };
}

const sceneKey = (cssWidth: number, cssHeight: number, settings: SkySettings): string =>
    `${Math.round(cssWidth)}x${Math.round(cssHeight)}:${settings.density}`;

/**
 * GPU の資源（プログラム・バッファ・テクスチャ）は消さない。1 つの面に 1 つだけ作り、Worker の終了か
 * コンテキストの喪失でまとめて消える。喪失から戻ったら、使う側が作り直す。
 */
export interface SkyRenderer {
    render(frame: SkyFrame): void;
}

export function createSkyRenderer(gl: WebGL2RenderingContext, seed: number): SkyRenderer {
    const bake = createProgram(gl, FULLSCREEN_VS, BAKE_FS, [
        'uCss',
        'uBakeSize',
        'uSkyRect',
        'uHorizon',
        'uSky0',
        'uSky1',
        'uSky2',
        'uSky3',
        'uGlow',
        'uMilky',
        'uMilkyCore',
        'uMilkyStrength',
        'uNebulaA',
        'uNebulaB',
        'uBand',
        'uSeed',
    ]);
    const background = createProgram(gl, FULLSCREEN_VS, BACKGROUND_FS, ['uCss', 'uSky', 'uSkyRect', 'uOffset']);
    const sprite = createProgram(gl, SPRITE_VS, SPRITE_FS, ['uCss', 'uPixelRatio', 'uTime', 'uParallax']);
    const segment = createProgram(gl, SEGMENT_VS, SEGMENT_FS, ['uCss', 'uPixelRatio']);
    const poly = createProgram(gl, POLY_VS, POLY_FS, ['uCss', 'uOffset', 'uRim']);

    const buffer = (): WebGLBuffer => {
        const b = gl.createBuffer();
        if (!b) throw new Error('バッファを作れませんでした');
        return b;
    };
    const vertexArray = (): WebGLVertexArrayObject => {
        const v = gl.createVertexArray();
        if (!v) throw new Error('頂点配列を作れませんでした');
        return v;
    };

    const quadBuffer = buffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, QUAD_CORNERS, gl.STATIC_DRAW);
    const segmentCornerBuffer = buffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, segmentCornerBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, SEGMENT_CORNERS, gl.STATIC_DRAW);

    /** 毎フレーム書くバッファは、上限の大きさで 1 回だけ確保し、以後は bufferSubData で書く。 */
    const reserve = (data: WebGLBuffer, floats: number): void => {
        gl.bindBuffer(gl.ARRAY_BUFFER, data);
        gl.bufferData(gl.ARRAY_BUFFER, floats * 4, gl.DYNAMIC_DRAW);
    };
    const instanced = (corners: WebGLBuffer, attributes: Parameters<typeof bindInterleaved>[2], capacity = 0) => {
        const vao = vertexArray();
        const data = buffer();
        if (capacity > 0) reserve(data, capacity);
        gl.bindVertexArray(vao);
        bindInterleaved(gl, corners, [[0, 2]], 0);
        bindInterleaved(gl, data, attributes, 1);
        gl.bindVertexArray(null);
        return { vao, data };
    };
    const plain = (capacity = 0) => {
        const vao = vertexArray();
        const data = buffer();
        if (capacity > 0) reserve(data, capacity);
        gl.bindVertexArray(vao);
        bindInterleaved(gl, data, POLY_ATTRIBUTES, 0);
        gl.bindVertexArray(null);
        return { vao, data };
    };

    const sprites = createWriter(SPRITE_CAPACITY * SPRITE_FLOATS);
    const segments = createWriter(SEGMENT_CAPACITY * SEGMENT_FLOATS);
    const glass = createWriter(GLASS_CAPACITY * 6 * POLY_FLOATS);

    const starsDraw = instanced(quadBuffer, SPRITE_ATTRIBUTES);
    const spritesDraw = instanced(quadBuffer, SPRITE_ATTRIBUTES, sprites.data.length);
    const segmentsDraw = instanced(segmentCornerBuffer, SEGMENT_ATTRIBUTES, segments.data.length);
    const hillsDraw = plain();
    const glassDraw = plain(glass.data.length);
    const emptyVao = vertexArray();

    const skyTexture = gl.createTexture();
    const skyFramebuffer = gl.createFramebuffer();
    if (!skyTexture || !skyFramebuffer) throw new Error('空のテクスチャを作れませんでした');
    const maxTexture = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);

    const state: {
        scene: Scene | null;
        starCount: number;
        starsPaletteWeight: number;
        hillRanges: { start: number; count: number; depth: number }[];
        bakedKey: string;
        parallax: Vec2;
        lineStrength: number;
    } = {
        scene: null,
        starCount: 0,
        starsPaletteWeight: Number.NaN,
        hillRanges: [],
        bakedKey: '',
        parallax: ORIGIN,
        lineStrength: 0,
    };

    const uploadStars = (scene: Scene, palette: Palette): void => {
        const data = new Float32Array(scene.stars.length * SPRITE_FLOATS);
        scene.stars.forEach((star, i) => {
            const [r, g, b] = starColor(star, palette);
            data.set(
                [
                    star.x,
                    star.y,
                    star.radius,
                    r,
                    g,
                    b,
                    // 暗い星ほど、明るい空に埋もれて見えなくなる
                    star.brightness * palette.starVisibility ** (2 - Math.min(1, star.brightness)),
                    star.depth,
                    star.twinkleSpeed,
                    star.twinklePhase,
                    star.twinkle,
                    star.spikes ? 1 : 0,
                ],
                i * SPRITE_FLOATS,
            );
        });
        gl.bindBuffer(gl.ARRAY_BUFFER, starsDraw.data);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        state.starCount = scene.stars.length;
    };

    const uploadHills = (scene: Scene, palette: Palette): void => {
        const bottom = scene.cssHeight + scene.shift + 8;
        const colors = [
            // 遠い丘は空の色に少し溶かす（空気で霞む）
            [mix(palette.hillFar[0], palette.sky[3], 0.2), palette.hillFar[1]],
            [palette.hillNear[0], palette.hillNear[1]],
        ] as const;
        const layers = scene.hills.map((hill, index) => {
            const [top, base] = colors[index] ?? colors[1];
            return hill.xs.flatMap((x, i) => {
                const y = hill.tops[i] ?? bottom;
                return [
                    x,
                    y - 1.5,
                    top[0],
                    top[1],
                    top[2],
                    1,
                    -1.5,
                    x,
                    bottom,
                    base[0],
                    base[1],
                    base[2],
                    1,
                    bottom - y,
                ];
            });
        });
        gl.bindBuffer(gl.ARRAY_BUFFER, hillsDraw.data);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(layers.flat()), gl.STATIC_DRAW);
        // 層ごとに頂点が 2 × 点の数ずつ並んでいる
        state.hillRanges = scene.hills.map((hill, index) => ({
            start: scene.hills.slice(0, index).reduce((sum, h) => sum + h.xs.length * 2, 0),
            count: hill.xs.length * 2,
            depth: hill.depth,
        }));
    };

    const bakeSky = (scene: Scene, palette: Palette, frame: SkyFrame): void => {
        const [, , skyWidth, skyHeight] = scene.skyRect;
        // 空はなめらかなので CSS px の 6 割で焼いて引き伸ばす（4K の面でも 1 回の仕事は小さい）
        const scale = Math.min(1, frame.pixelRatio) * 0.6;
        const bakeWidth = Math.max(1, Math.min(maxTexture, Math.round(skyWidth * scale)));
        const bakeHeight = Math.max(1, Math.min(maxTexture, Math.round(skyHeight * scale)));
        gl.bindTexture(gl.TEXTURE_2D, skyTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, bakeWidth, bakeHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, skyFramebuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, skyTexture, 0);
        gl.viewport(0, 0, bakeWidth, bakeHeight);
        gl.disable(gl.BLEND);
        gl.useProgram(bake.program);
        const u = bake.uniforms;
        gl.uniform2f(u.uCss ?? null, scene.cssWidth, scene.cssHeight);
        gl.uniform2f(u.uBakeSize ?? null, bakeWidth, bakeHeight);
        gl.uniform4f(u.uSkyRect ?? null, ...scene.skyRect);
        gl.uniform1f(u.uHorizon ?? null, scene.cssHeight * HORIZON);
        gl.uniform3f(u.uSky0 ?? null, ...palette.sky[0]);
        gl.uniform3f(u.uSky1 ?? null, ...palette.sky[1]);
        gl.uniform3f(u.uSky2 ?? null, ...palette.sky[2]);
        gl.uniform3f(u.uSky3 ?? null, ...palette.sky[3]);
        gl.uniform3f(u.uGlow ?? null, ...palette.horizonGlow);
        gl.uniform3f(u.uMilky ?? null, ...palette.milkyWay);
        gl.uniform3f(u.uMilkyCore ?? null, ...palette.milkyWayCore);
        gl.uniform1f(u.uMilkyStrength ?? null, palette.milkyWayStrength);
        gl.uniform3f(u.uNebulaA ?? null, ...palette.nebula[0]);
        gl.uniform3f(u.uNebulaB ?? null, ...palette.nebula[1]);
        gl.uniform4f(u.uBand ?? null, MILKY_WAY.centerX, MILKY_WAY.centerY, MILKY_WAY.angleDeg, MILKY_WAY.width);
        gl.uniform1f(u.uSeed ?? null, (seed % 997) / 97);
        gl.bindVertexArray(emptyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    };

    const ensureScene = (frame: SkyFrame, palette: Palette): Scene => {
        const key = sceneKey(frame.cssWidth, frame.cssHeight, frame.settings);
        const scene =
            state.scene && state.scene.key === key
                ? state.scene
                : buildScene(frame.cssWidth, frame.cssHeight, frame.settings, seed);
        const sceneChanged = scene !== state.scene;
        if (sceneChanged || state.starsPaletteWeight !== frame.paletteWeight) {
            uploadStars(scene, palette);
            uploadHills(scene, palette);
            state.starsPaletteWeight = frame.paletteWeight;
        }
        const bakedKey = `${key}:${frame.paletteWeight}:${Math.min(1, frame.pixelRatio)}`;
        if (bakedKey !== state.bakedKey) {
            bakeSky(scene, palette, frame);
            state.bakedKey = bakedKey;
        }
        state.scene = scene;
        return scene;
    };

    /** 動くもの（ぼやけた光・板・星座・流れ星）を、今のフレームのインスタンスに詰める。 */
    const fillDynamic = (scene: Scene, palette: Palette, frame: SkyFrame, elapsedSec: number): void => {
        sprites.reset();
        segments.reset();
        glass.reset();
        const offsetAt = (depth: number) => layerOffset(state.parallax, depth, scene.shift);

        for (const spec of scene.bokeh) {
            const center = bokehCenter(spec, elapsedSec);
            const offset = offsetAt(spec.depth);
            const [r, g, b] = palette.bokeh[spec.tone];
            sprites.push(
                center.x + offset.x,
                center.y + offset.y,
                spec.radius,
                r,
                g,
                b,
                spec.brightness,
                0,
                0,
                0,
                0,
                2,
            );
        }

        if (frame.settings.glass) {
            const [er, eg, eb] = palette.glassEdge;
            const [fr, fg, fb] = palette.glassFill;
            for (const spec of scene.panels) {
                const pose = panelPose(spec, elapsedSec, offsetAt(spec.depth));
                const big = Math.min(1, Math.max(0, (pose.size - 16) / 180));
                const light = 0.75 + 0.8 * pose.glint;
                const edge = (0.5 + 0.4 * big) * light;
                const corners = pose.corners;
                corners.forEach(([ax, ay], i) => {
                    const [bx, by] = corners[(i + 1) % 4] ?? [ax, ay];
                    segments.push(ax, ay, bx, by, 0.75 + 0.55 * big, 1 + 1.6 * big, er, eg, eb, edge, er, eg, eb, edge);
                    sprites.push(ax, ay, 1 + 0.6 * big, er, eg, eb, 0.9 * light, 0, 0, 0, 0, 3);
                });
                const fill = (0.03 + 0.08 * pose.glint) * (0.55 + 0.45 * big);
                // 左上から右下へ、光が抜けるように濃さを変える
                const sheen = [1.8, 1, 0.45, 1] as const;
                const vertex = (i: number) => {
                    const [x, y] = corners[i] ?? [0, 0];
                    const a = fill * (sheen[i] ?? 1);
                    glass.push(x, y, fr * a, fg * a, fb * a, a * 0.35, 1e4);
                };
                for (const i of [0, 1, 2, 0, 2, 3]) vertex(i);
            }
        }

        const pointer = frame.pointer;
        if (pointer && state.lineStrength > 0.01) {
            const radius = Math.max(110, Math.min(230, Math.min(scene.cssWidth, scene.cssHeight) * 0.17));
            const shifted = scene.linkStars.map((star) => {
                const offset = offsetAt(star.depth);
                return { x: star.x + offset.x, y: star.y + offset.y };
            });
            const lit = litLinks(shifted, scene.links, pointer, radius, ORIGIN);
            const [lr, lg, lb] = palette.line;
            const nodes = new Map<number, number>();
            for (const link of lit) {
                const a = shifted[link.a];
                const b = shifted[link.b];
                if (!a || !b) continue;
                const strength = link.strength * state.lineStrength;
                segments.push(a.x, a.y, b.x, b.y, 0.6, 1.2, lr, lg, lb, 0.42 * strength, lr, lg, lb, 0.42 * strength);
                nodes.set(link.a, Math.max(nodes.get(link.a) ?? 0, strength));
                nodes.set(link.b, Math.max(nodes.get(link.b) ?? 0, strength));
            }
            for (const [index, strength] of nodes) {
                const p = shifted[index];
                if (p) sprites.push(p.x, p.y, 1.4, lr, lg, lb, 1.3 * strength, 0, 0, 0, 0, 3);
            }
        }

        if (frame.settings.meteors && !frame.still) {
            const [mr, mg, mb] = palette.meteor;
            const offset = offsetAt(METEOR_DEPTH);
            for (const meteor of meteorsAt(elapsedSec, scene.cssWidth, scene.cssHeight, seed)) {
                const [hx, hy] = [meteor.head[0] + offset.x, meteor.head[1] + offset.y];
                const [tx, ty] = [meteor.tail[0] + offset.x, meteor.tail[1] + offset.y];
                segments.push(tx, ty, hx, hy, 1.4, 2.2, mr, mg, mb, 0, mr, mg, mb, 0.95 * meteor.alpha);
                sprites.push(hx, hy, 1.3, mr, mg, mb, 1.4 * meteor.alpha, 0, 0, 0, 0, 0);
            }
        }
    };

    const upload = (target: WebGLBuffer, writer: FloatWriter): void => {
        gl.bindBuffer(gl.ARRAY_BUFFER, target);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, writer.data, 0, writer.length);
    };

    return {
        render(frame) {
            if (gl.isContextLost() || !(frame.cssWidth > 0 && frame.cssHeight > 0)) return;
            const palette = paletteAt(frame.paletteWeight);
            const scene = ensureScene(frame, palette);
            const elapsedSec = frame.elapsedMs / 1000;

            // 止まった 1 枚は、カーソル・時間で動くもの（視差・星座の線）を真ん中・無しにする
            state.parallax = frame.still
                ? ORIGIN
                : approach(
                      state.parallax,
                      parallaxTarget(frame.pointer, { width: frame.cssWidth, height: frame.cssHeight }, elapsedSec),
                      frame.deltaMs,
                      PARALLAX_TIME_MS,
                  );
            const lineTarget = !frame.still && frame.pointer ? 1 : 0;
            state.lineStrength = frame.still
                ? 0
                : state.lineStrength +
                  (lineTarget - state.lineStrength) * (1 - Math.exp(-Math.max(0, frame.deltaMs) / LINE_FADE_MS));

            fillDynamic(scene, palette, frame, elapsedSec);

            gl.viewport(0, 0, frame.width, frame.height);
            gl.disable(gl.BLEND);
            gl.bindVertexArray(emptyVao);
            gl.useProgram(background.program);
            const skyOffset = layerOffset(state.parallax, SKY_DEPTH, scene.shift);
            gl.uniform2f(background.uniforms.uCss ?? null, frame.cssWidth, frame.cssHeight);
            gl.uniform4f(background.uniforms.uSkyRect ?? null, ...scene.skyRect);
            gl.uniform2f(background.uniforms.uOffset ?? null, skyOffset.x, skyOffset.y);
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, skyTexture);
            gl.uniform1i(background.uniforms.uSky ?? null, 0);
            gl.drawArrays(gl.TRIANGLES, 0, 3);

            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

            gl.useProgram(sprite.program);
            gl.uniform2f(sprite.uniforms.uCss ?? null, frame.cssWidth, frame.cssHeight);
            gl.uniform1f(sprite.uniforms.uPixelRatio ?? null, frame.pixelRatio);
            gl.uniform1f(sprite.uniforms.uTime ?? null, elapsedSec);
            const starOffset = layerOffset(state.parallax, 1, scene.shift);
            gl.uniform2f(sprite.uniforms.uParallax ?? null, starOffset.x, starOffset.y);
            gl.bindVertexArray(starsDraw.vao);
            gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, state.starCount);

            if (glass.length > 0) {
                upload(glassDraw.data, glass);
                gl.useProgram(poly.program);
                gl.uniform2f(poly.uniforms.uCss ?? null, frame.cssWidth, frame.cssHeight);
                gl.uniform2f(poly.uniforms.uOffset ?? null, 0, 0);
                gl.uniform4f(poly.uniforms.uRim ?? null, 0, 0, 0, 0);
                gl.bindVertexArray(glassDraw.vao);
                gl.drawArrays(gl.TRIANGLES, 0, glass.length / POLY_FLOATS);
            }

            if (sprites.length > 0) {
                upload(spritesDraw.data, sprites);
                gl.useProgram(sprite.program);
                gl.uniform2f(sprite.uniforms.uParallax ?? null, 0, 0);
                gl.bindVertexArray(spritesDraw.vao);
                gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sprites.length / SPRITE_FLOATS);
            }

            if (segments.length > 0) {
                upload(segmentsDraw.data, segments);
                gl.useProgram(segment.program);
                gl.uniform2f(segment.uniforms.uCss ?? null, frame.cssWidth, frame.cssHeight);
                gl.uniform1f(segment.uniforms.uPixelRatio ?? null, frame.pixelRatio);
                gl.bindVertexArray(segmentsDraw.vao);
                gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, segments.length / SEGMENT_FLOATS);
            }

            if (frame.settings.horizon && state.hillRanges.length > 0) {
                gl.useProgram(poly.program);
                gl.uniform2f(poly.uniforms.uCss ?? null, frame.cssWidth, frame.cssHeight);
                gl.bindVertexArray(hillsDraw.vao);
                const [gr, gg, gb] = palette.horizonGlow;
                for (const [index, range] of state.hillRanges.entries()) {
                    const offset = layerOffset(state.parallax, range.depth, scene.shift);
                    gl.uniform2f(poly.uniforms.uOffset ?? null, offset.x, offset.y);
                    gl.uniform4f(poly.uniforms.uRim ?? null, gr, gg, gb, index === 0 ? 0.35 : 0.12);
                    gl.drawArrays(gl.TRIANGLE_STRIP, range.start, range.count);
                }
            }
            gl.bindVertexArray(null);
        },
    };
}
