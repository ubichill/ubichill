/** WebGL2 の小さな道具（シェーダーのリンク・インスタンスの属性の並び）。 */

export interface Program {
    readonly program: WebGLProgram;
    readonly uniforms: Readonly<Record<string, WebGLUniformLocation | null>>;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('シェーダーを作れませんでした');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(`シェーダーのコンパイルに失敗しました: ${gl.getShaderInfoLog(shader) ?? ''}`);
    }
    return shader;
}

export function createProgram(
    gl: WebGL2RenderingContext,
    vertex: string,
    fragment: string,
    uniformNames: readonly string[],
): Program {
    const program = gl.createProgram();
    if (!program) throw new Error('プログラムを作れませんでした');
    const vs = compile(gl, gl.VERTEX_SHADER, vertex);
    const fs = compile(gl, gl.FRAGMENT_SHADER, fragment);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
        throw new Error(`シェーダーのリンクに失敗しました: ${gl.getProgramInfoLog(program) ?? ''}`);
    }
    return {
        program,
        uniforms: Object.fromEntries(uniformNames.map((name) => [name, gl.getUniformLocation(program, name)])),
    };
}

/** 1 つの属性（location・float の数）。 */
export type Attribute = readonly [location: number, size: number];

/** 並べた属性を 1 つのバッファに詰めて読む設定にする（divisor 1 ならインスタンスごと）。 */
export function bindInterleaved(
    gl: WebGL2RenderingContext,
    buffer: WebGLBuffer,
    attributes: readonly Attribute[],
    divisor: number,
): number {
    const stride = attributes.reduce((sum, [, size]) => sum + size, 0) * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    attributes.reduce((offset, [location, size]) => {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
        gl.vertexAttribDivisor(location, divisor);
        return offset + size * 4;
    }, 0);
    return stride / 4;
}

/** 四角形の 4 隅（TRIANGLE_STRIP）。 */
export const QUAD_CORNERS = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
/** 線の 4 隅（始点からの位置 0〜1・横 -1〜1）。 */
export const SEGMENT_CORNERS = new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]);

/** 書き足していく Float32Array。毎フレーム作り直さない。 */
export interface FloatWriter {
    readonly data: Float32Array;
    /** 書いた float の数。 */
    length: number;
    push(...values: number[]): void;
    reset(): void;
}

export function createWriter(capacity: number): FloatWriter {
    const writer: FloatWriter = {
        data: new Float32Array(capacity),
        length: 0,
        push(...values) {
            if (writer.length + values.length > writer.data.length) return;
            writer.data.set(values, writer.length);
            writer.length += values.length;
        },
        reset() {
            writer.length = 0;
        },
    };
    return writer;
}
