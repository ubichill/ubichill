import { describe, expect, it } from 'vitest';
import { WorldDefinitionSchema, WorldSourceKind } from '../schemas/world.schema';
import { resolveWorldAssetUrls } from './assetUrls';
import { definitionToResolved, validateWorldDefinition } from './resolve';

const WORLD_URL = 'https://a.example/api/v1/authors/ubichill/worlds/default.yaml';

const definition = (spec: Record<string, unknown>) =>
    WorldDefinitionSchema.parse({
        apiVersion: 'ubichill.com/v1alpha1',
        kind: 'World',
        metadata: { name: 'home', version: '1.0.0' },
        spec: { displayName: 'Home', initialEntities: [], ...spec },
    });

const image = (id: string, src: string, children: unknown[] = []) => ({
    id,
    transform: { x: 0, y: 0 },
    components: [{ type: 'core:image', data: { src, fit: 'contain' } }],
    children,
});

describe('resolveWorldAssetUrls', () => {
    it('サムネイル・背景の画像と動画・入れ子の Entity の画像を、ワールドの URL を基準に解決する', () => {
        const resolved = resolveWorldAssetUrls(
            definition({
                thumbnail: '/world-thumbnails/home.png',
                environment: { backgroundImage: './sky.webp', backgroundVideo: '/bg/rain.mp4' },
                initialEntities: [image('sign', '/world-assets/home/signpost.svg', [image('icon', '../icon.svg')])],
            }),
            WORLD_URL,
        );
        expect(resolved.spec.thumbnail).toBe('https://a.example/world-thumbnails/home.png');
        expect(resolved.spec.environment?.backgroundImage).toBe(
            'https://a.example/api/v1/authors/ubichill/worlds/sky.webp',
        );
        expect(resolved.spec.environment?.backgroundVideo).toBe('https://a.example/bg/rain.mp4');
        const [sign] = resolved.spec.initialEntities;
        expect(sign?.components[0]?.data.src).toBe('https://a.example/world-assets/home/signpost.svg');
        expect(sign?.children[0]?.components[0]?.data.src).toBe('https://a.example/api/v1/authors/ubichill/icon.svg');
    });

    it('http(s) の URL と、ほかの項目はそのまま残す', () => {
        const written = definition({
            thumbnail: 'https://cdn.example/t.png',
            environment: {
                backgroundColor: '#112233',
                backgroundImageFit: 'tile',
                backgroundImage: 'https://cdn.example/a.webp',
            },
            initialEntities: [image('a', 'https://cdn.example/b.webp')],
        });
        expect(resolveWorldAssetUrls(written, WORLD_URL)).toEqual(written);
    });

    it('mod の data は、src という名前でも触らない（mod の約束は mod が決める）', () => {
        const written = definition({
            initialEntities: [
                { id: 'm', transform: { x: 0, y: 0 }, components: [{ type: 'pen:pen', data: { src: '/x.png' } }] },
            ],
        });
        expect(resolveWorldAssetUrls(written, WORLD_URL).spec.initialEntities[0]?.components[0]?.data.src).toBe(
            '/x.png',
        );
    });

    it('基準が http(s) でない（CLI が手元のファイルから作る）ときは相対のまま', () => {
        const written = definition({ initialEntities: [image('a', './hill.svg')] });
        expect(
            resolveWorldAssetUrls(written, 'file:///home/me/world.yaml').spec.initialEntities[0]?.components[0]?.data
                .src,
        ).toBe('./hill.svg');
    });
});

describe('相対 URL のワールドを読む', () => {
    it('読んだ URL を基準にするので、同じ定義でもサーバーごとに自分の素材を指す', () => {
        const written = {
            apiVersion: 'ubichill.com/v1alpha1',
            kind: 'World',
            metadata: { name: 'home', version: '1.0.0' },
            spec: {
                displayName: 'Home',
                thumbnail: '/world-thumbnails/home.png',
                initialEntities: [image('hill', '/world-assets/home/hill.svg')],
            },
        };
        const on = (url: string) => definitionToResolved(written, url, { kind: WorldSourceKind.Url, url });
        const a = on('https://a.example/api/v1/authors/ubichill/worlds/home.yaml');
        const b = on('https://b.example/api/v1/authors/ubichill/worlds/home.yaml');
        expect(a.thumbnail).toBe('https://a.example/world-thumbnails/home.png');
        expect(b.initialEntities[0]?.components[0]?.data.src).toBe('https://b.example/world-assets/home/hill.svg');
    });

    it('別のサーバーへ抜ける相対 URL・裸の名前は、定義の検証で断る', () => {
        const invalid = (spec: Record<string, unknown>) => () =>
            validateWorldDefinition(
                {
                    apiVersion: 'ubichill.com/v1alpha1',
                    kind: 'World',
                    metadata: { name: 'home', version: '1.0.0' },
                    spec: { displayName: 'Home', initialEntities: [], ...spec },
                },
                WORLD_URL,
            );
        expect(invalid({ environment: { backgroundImage: '//evil.example/a.webp' } })).toThrow();
        expect(invalid({ environment: { backgroundVideo: 'rain.mp4' } })).toThrow();
        expect(invalid({ thumbnail: '/\\evil.example/t.png' })).toThrow();
        expect(invalid({ initialEntities: [image('a', '//evil.example/a.png')] })).toThrow();
        expect(invalid({ thumbnail: '/world-thumbnails/home.png' })).not.toThrow();
    });
});
