/**
 * 星空のシェーダー（GLSL ES 3.0）。座標はすべて面の CSS px（左上が原点）で渡し、頂点シェーダーで画面に直す。
 * 光るもの（星・線・ぼやけた光）は足し算で重ね（出力の alpha を 0 にする。合成は premultiplied）、
 * 丘とガラスの面だけ不透明度で重ねる。
 */

const CLIP = /* glsl */ `
uniform vec2 uCss;
vec4 toClip(vec2 p) {
    return vec4(p.x / uCss.x * 2.0 - 1.0, 1.0 - p.y / uCss.y * 2.0, 0.0, 1.0);
}`;

const NOISE = /* glsl */ `
float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}
float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 6; i++) {
        v += a * noise(p);
        p = m * p;
        a *= 0.5;
    }
    return v;
}`;

/** 画面全体を 1 枚の三角形で覆う。 */
export const FULLSCREEN_VS = /* glsl */ `#version 300 es
${CLIP}
out vec2 vCss;
void main() {
    vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
    vCss = vec2((p.x * 0.5 + 0.5) * uCss.x, (0.5 - p.y * 0.5) * uCss.y);
    gl_Position = vec4(p, 0.0, 1.0);
}`;

/**
 * 空（グラデーション・地平線の明かり・天の川・星雲）を 1 回だけテクスチャに焼く。
 * 毎フレーム計算すると 4K の面で GPU を食うので、変わる（大きさ・色）ときだけ焼き直す。
 */
export const BAKE_FS = /* glsl */ `#version 300 es
precision highp float;
uniform vec2 uCss;
uniform vec2 uBakeSize;
uniform vec4 uSkyRect;
uniform float uHorizon;
uniform vec3 uSky0;
uniform vec3 uSky1;
uniform vec3 uSky2;
uniform vec3 uSky3;
uniform vec3 uGlow;
uniform vec3 uMilky;
uniform vec3 uMilkyCore;
uniform float uMilkyStrength;
uniform vec3 uNebulaA;
uniform vec3 uNebulaB;
uniform vec4 uBand;
uniform float uSeed;
out vec4 outColor;
${NOISE}
void main() {
    vec2 uv = gl_FragCoord.xy / uBakeSize;
    vec2 pos = uSkyRect.xy + vec2(uv.x, 1.0 - uv.y) * uSkyRect.zw;
    float s = max(uCss.x, uCss.y);
    float t = clamp(pos.y / uHorizon, 0.0, 1.0);

    vec3 c = mix(uSky0, uSky1, smoothstep(0.0, 0.5, t));
    c = mix(c, uSky2, smoothstep(0.35, 0.82, t));
    c = mix(c, uSky3, smoothstep(0.72, 1.0, t));

    // 地平線の向こうの明かり。片側を強くして、空に向きを付ける
    float gy = max(uHorizon - pos.y, 0.0) / (uCss.y * 0.16);
    float glow = exp(-gy * gy * 1.4) + 0.25 * exp(-gy * 0.9);
    float side = exp(-pow((pos.x - uCss.x * 0.32) / (uCss.x * 0.6), 2.0));
    c += uGlow * glow * (0.2 + 0.5 * side) * 0.55;

    // 天の川: 帯に沿った雲・細かい粒・中央の暗い筋
    vec2 q = (pos - vec2(uCss.x * uBand.x, uCss.y * uBand.y)) / s;
    float ang = radians(uBand.z);
    vec2 r = vec2(cos(ang) * q.x + sin(ang) * q.y, -sin(ang) * q.x + cos(ang) * q.y);
    float warp = (fbm(r * 3.0 + uSeed) - 0.5) * 0.07;
    float across = r.y + warp + 0.025 * sin(r.x * 4.0 + uSeed);
    float band = exp(-pow(across / uBand.w, 2.0));
    float clouds = fbm(vec2(r.x * 5.0, across * 12.0) + uSeed * 1.7);
    float grain = fbm(pos / s * 42.0 + uSeed * 3.1);
    float lane = exp(-pow((across - 0.01 * sin(r.x * 6.0 + uSeed)) / (uBand.w * 0.18), 2.0));
    float dust = lane * smoothstep(0.35, 0.75, fbm(vec2(r.x * 9.0, across * 26.0) + uSeed * 2.3));
    float core = exp(-pow((r.x + 0.1) / 0.32, 2.0));
    float milky = band * (0.3 + 1.2 * clouds * clouds) * (0.6 + 0.8 * grain * grain);
    milky *= 1.0 - 0.55 * dust;
    milky *= 1.0 - smoothstep(0.62, 1.0, t);
    c += mix(uMilky, uMilkyCore, core * 0.85) * milky * uMilkyStrength;

    // 淡い星雲の色むら
    float n1 = exp(-pow(length((pos - vec2(uCss.x * 0.2, uCss.y * 0.22)) / (s * 0.28)), 2.0));
    float n2 = exp(-pow(length((pos - vec2(uCss.x * 0.86, uCss.y * 0.5)) / (s * 0.24)), 2.0));
    c += uNebulaA * n1 * fbm(pos / s * 3.5 + uSeed + 7.0) * 0.22;
    c += uNebulaB * n2 * fbm(pos / s * 4.0 + uSeed + 13.0) * 0.18;

    vec2 sv = pos / uCss - 0.5;
    c *= 1.0 - 0.28 * dot(sv, sv) * 1.6;
    outColor = vec4(c, 1.0);
}`;

/** 焼いた空を、視差でずらして貼る。8 bit の暗いグラデーションの段を、ゆらぎ（ディザ）で消す。 */
export const BACKGROUND_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uSky;
uniform vec4 uSkyRect;
uniform vec2 uOffset;
in vec2 vCss;
out vec4 outColor;
float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
void main() {
    vec2 uv = (vCss - uOffset - uSkyRect.xy) / uSkyRect.zw;
    vec3 c = texture(uSky, vec2(uv.x, 1.0 - uv.y)).rgb;
    c += (hash(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);
    outColor = vec4(c, 1.0);
}`;

/**
 * 星・ぼやけた光・小さな光の点。1 つを 1 枚の四角に描く（インスタンス）。
 * kind: 0 星 / 1 光の筋のある星 / 2 ぼやけた光 / 3 光の点（板の角・星座の星）。
 */
export const SPRITE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aCenter;
layout(location = 2) in float aRadius;
layout(location = 3) in vec4 aColor;
layout(location = 4) in vec4 aParams;
layout(location = 5) in float aKind;
${CLIP}
uniform float uPixelRatio;
uniform float uTime;
uniform vec2 uParallax;
out vec2 vLocal;
out vec3 vColor;
out float vKind;
out float vExtent;
void main() {
    // 1 画素より小さい星はちらつくので、大きさを 0.75 画素まで上げ、その分だけ暗くする（光の量は同じ）
    float minRadius = 0.75 / uPixelRatio;
    float radius = max(aRadius, minRadius);
    float energy = aRadius / radius;
    float wave = 0.5 + 0.5 * sin(uTime * aParams.y + aParams.z);
    float flicker = 0.5 + 0.5 * sin(uTime * aParams.y * 2.7 + aParams.z * 1.3);
    float brightness = aColor.a * (1.0 - aParams.w + aParams.w * (0.65 * wave + 0.35 * flicker));
    float extent = aKind < 0.5 ? 5.0 : aKind < 1.5 ? 10.0 : aKind < 2.5 ? 1.06 : 4.0;
    vec2 center = aCenter + uParallax * aParams.x;
    vLocal = aCorner * extent;
    vColor = aColor.rgb * brightness * energy;
    vKind = aKind;
    vExtent = extent;
    gl_Position = toClip(center + aCorner * radius * extent);
}`;

export const SPRITE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vLocal;
in vec3 vColor;
in float vKind;
in float vExtent;
out vec4 outColor;
void main() {
    float r = length(vLocal);
    float i;
    if (vKind > 1.5 && vKind < 2.5) {
        // ぼやけた光: 中ほどが明るく、縁へ柔らかく消える（シャボン玉に見えないよう、輪郭は付けない）
        i = (exp(-r * r * 3.2) + 0.35 * exp(-r * r * 12.0)) * (1.0 - smoothstep(0.8, 1.0, r));
    } else {
        float core = exp(-r * r * 2.2);
        float halo = exp(-r * 1.25) * (vKind > 2.5 ? 0.3 : 0.14);
        i = core + halo;
        if (vKind > 0.5 && vKind < 1.5) {
            vec2 a = abs(vLocal);
            i += (exp(-a.y * 4.0) * exp(-a.x * 0.45) + exp(-a.x * 4.0) * exp(-a.y * 0.45)) * 0.32;
        }
        i *= 1.0 - smoothstep(vExtent * 0.65, vExtent, r);
    }
    outColor = vec4(vColor * i, 0.0);
}`;

/** 太さのある線（星座の線・板の輪郭・流れ星）。両端で色と濃さを変えられ、まわりに淡い光をまとう。 */
export const SEGMENT_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aA;
layout(location = 2) in vec2 aB;
layout(location = 3) in float aWidth;
layout(location = 4) in float aGlow;
layout(location = 5) in vec4 aColorA;
layout(location = 6) in vec4 aColorB;
${CLIP}
uniform float uPixelRatio;
out vec2 vP;
flat out vec2 vA;
flat out vec2 vB;
flat out float vHalfWidth;
flat out float vGlow;
flat out vec4 vColorA;
flat out vec4 vColorB;
void main() {
    vec2 d = aB - aA;
    float len = length(d);
    vec2 dir = len > 1e-4 ? d / len : vec2(1.0, 0.0);
    vec2 n = vec2(-dir.y, dir.x);
    // 1 画素より細い線は 1 画素で描き、その分だけ薄くする
    float halfWidth = max(aWidth * 0.5, 0.5 / uPixelRatio);
    float thin = min(1.0, aWidth * 0.5 / halfWidth);
    float extent = halfWidth + aGlow * 2.5 + 1.0 / uPixelRatio;
    vec2 p = mix(aA, aB, aCorner.x) + dir * (aCorner.x * 2.0 - 1.0) * extent + n * aCorner.y * extent;
    vP = p;
    vA = aA;
    vB = aB;
    vHalfWidth = halfWidth;
    vGlow = aGlow;
    vColorA = vec4(aColorA.rgb, aColorA.a * thin);
    vColorB = vec4(aColorB.rgb, aColorB.a * thin);
    gl_Position = toClip(p);
}`;

export const SEGMENT_FS = /* glsl */ `#version 300 es
precision highp float;
uniform float uPixelRatio;
in vec2 vP;
flat in vec2 vA;
flat in vec2 vB;
flat in float vHalfWidth;
flat in float vGlow;
flat in vec4 vColorA;
flat in vec4 vColorB;
out vec4 outColor;
void main() {
    vec2 pa = vP - vA;
    vec2 ba = vB - vA;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    float d = length(pa - ba * h);
    float aa = 0.5 / uPixelRatio;
    float coverage = 1.0 - smoothstep(vHalfWidth - aa, vHalfWidth + aa, d);
    float glow = vGlow > 0.0 ? exp(-(d * d) / (vGlow * vGlow)) * 0.4 : 0.0;
    vec4 c = mix(vColorA, vColorB, h);
    outColor = vec4(c.rgb * c.a * (coverage + glow), 0.0);
}`;

/** 色付きの多角形（丘・ガラスの面）。aEdge は縁からの距離（CSS px、外が負）で、縁を 1 画素ぼかす。 */
export const POLY_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aColor;
layout(location = 2) in float aEdge;
${CLIP}
uniform vec2 uOffset;
out vec4 vColor;
out float vEdge;
void main() {
    vColor = aColor;
    vEdge = aEdge;
    gl_Position = toClip(aPos + uOffset);
}`;

export const POLY_FS = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 uRim;
in vec4 vColor;
in float vEdge;
out vec4 outColor;
void main() {
    float w = max(fwidth(vEdge), 1e-4);
    float coverage = clamp(vEdge / w + 0.5, 0.0, 1.0);
    // 縁に空の明かりが回り込む（丘の稜線を細く光らせる）
    vec3 rim = uRim.rgb * uRim.a * exp(-max(vEdge, 0.0) / 1.6);
    outColor = vec4(vColor.rgb + rim * vColor.a, vColor.a) * coverage;
}`;
