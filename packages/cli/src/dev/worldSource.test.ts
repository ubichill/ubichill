import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mapToResolved, validateWorldDefinition, WorldSourceKind } from '@ubichill/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorldError } from './pipeline.ts';
import { matchRoute } from './routes.ts';
import { readWorldSource } from './worldSource.ts';

const sri = (text: string) => `sha256-${createHash('sha256').update(text).digest('base64')}`;

// install を実行する前の、作者が手で書いたままの YAML（spec.assets も新しい版も無い）
const WORLD = `apiVersion: ubichill.com/v1alpha1
kind: World
metadata:
  name: hill
  version: 1.0.0
spec:
  displayName: 丘
  environment:
    backgroundImage: asset:sky.webp
  initialEntities:
    - id: hill
      transform: { x: 0, y: 0, w: 10, h: 10 }
      components:
        - type: core:image
          data: { src: asset:art/丘.svg }
`;

describe('readWorldSource（dev で動かす world.yaml）', () => {
    const dir = { path: '' };
    const worldPath = () => join(dir.path, 'my world.yaml');
    beforeEach(() => {
        dir.path = mkdtempSync(join(tmpdir(), 'ubichill-dev-world-'));
        writeFileSync(worldPath(), WORLD);
        mkdirSync(join(dir.path, 'my world.assets', 'art'), { recursive: true });
        writeFileSync(join(dir.path, 'my world.assets', 'sky.webp'), 'WEBP');
        writeFileSync(join(dir.path, 'my world.assets', 'art', '丘.svg'), '<svg/>');
    });
    afterEach(() => rmSync(dir.path, { recursive: true, force: true }));

    it('install の前でも spec.assets を手元のファイルで埋めて検証に通し、素材の URL が dev サーバーの素材の置き場所になる', () => {
        const { source, drift } = readWorldSource(worldPath(), 'http://localhost:3333');
        const definition = validateWorldDefinition(source.raw, source.url);
        expect(definition.spec.assets).toEqual({ 'art/丘.svg': sri('<svg/>'), 'sky.webp': sri('WEBP') });
        expect(definition.apiVersion).toBe('ubichill.com/v1alpha2');
        expect(source.url).toMatch(/^http:\/\/localhost:3333\/__ubichill\/world\/[A-Za-z0-9_-]{12}\/my%20world\.yaml$/);
        // pipeline と同じ写像で、ブラウザが取りに来る URL を作り、dev サーバーがその素材だと解釈できる
        const resolved = mapToResolved(definition, source.url, { kind: WorldSourceKind.Local, url: source.url });
        const image = resolved.initialEntities[0]?.components[0]?.data.src;
        const background = resolved.environment.backgroundImage;
        expect(typeof image === 'string' && image.startsWith('http://localhost:3333/')).toBe(true);
        expect(matchRoute('GET', new URL(String(image)).pathname)).toEqual({
            kind: 'world-asset',
            dir: 'my world.assets',
            file: 'art/丘.svg',
        });
        expect(matchRoute('GET', new URL(String(background)).pathname)).toMatchObject({ file: 'sky.webp' });
        // YAML は書き換えないので、公開の前に install が要ることを知らせる
        expect(drift).toEqual([
            'spec.assets に無い素材: art/丘.svg, sky.webp',
            'apiVersion: ubichill.com/v1alpha1 → ubichill.com/v1alpha2',
        ]);
    });

    it('素材の中身が変わるとワールドの URL も変わる（ブラウザが前の絵を使い続けない）', () => {
        const before = readWorldSource(worldPath(), 'http://localhost:3333').source.url;
        expect(readWorldSource(worldPath(), 'http://localhost:3333').source.url).toBe(before);
        writeFileSync(join(dir.path, 'my world.assets', 'sky.webp'), 'WEBP2');
        expect(readWorldSource(worldPath(), 'http://localhost:3333').source.url).not.toBe(before);
    });

    it('素材のファイルが無ければ、置き場所を示すワールドの失敗にする', () => {
        rmSync(join(dir.path, 'my world.assets', 'sky.webp'));
        const read = () => readWorldSource(worldPath(), 'http://localhost:3333');
        expect(read).toThrow(WorldError);
        expect(read).toThrow(`素材のファイルがありません: ${join(dir.path, 'my world.assets', 'sky.webp')}`);
    });

    it('横の lock を読み、壊れていればワールドの失敗にする', () => {
        writeFileSync(join(dir.path, 'my world.lock.json'), JSON.stringify({ lockVersion: 1, mods: {} }));
        expect(readWorldSource(worldPath(), 'http://localhost:3333').source.lock).toEqual({ lockVersion: 1, mods: {} });
        writeFileSync(join(dir.path, 'my world.lock.json'), '{');
        expect(() => readWorldSource(worldPath(), 'http://localhost:3333')).toThrow(
            /my world\.lock\.json が読めません/,
        );
    });
});
