import { HintedError } from '@ubichill/terminal';
import { describe, expect, it } from 'vitest';
import { parseLocalWorld } from './worldFile';

const world = (spec: Record<string, unknown>, apiVersion = 'ubichill.com/v1alpha1') => ({
    apiVersion,
    kind: 'World',
    metadata: { name: 'room', version: '1.0.0' },
    spec: { displayName: 'Room', initialEntities: [], ...spec },
});

describe('parseLocalWorld', () => {
    it('通る定義はそのまま返す', () => {
        expect(parseLocalWorld('world.yaml', world({})).spec.displayName).toBe('Room');
    });

    it('素材の参照を書いただけ（spec.assets・版がまだ）なら、install で直せると案内する', () => {
        const error = (() => {
            try {
                parseLocalWorld('w/world.yaml', world({ thumbnail: 'asset:thumbnail.png' }));
            } catch (e) {
                return e;
            }
        })();
        expect(error).toBeInstanceOf(HintedError);
        expect((error as HintedError).message).toContain(
            'spec.thumbnail: 素材 thumbnail.png が spec.assets にありません',
        );
        expect((error as HintedError).hint).toContain('ubichill install w/world.yaml');
        const version = world(
            { assets: { 'a.svg': 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=' } },
            'ubichill.com/v1alpha1',
        );
        expect(() => parseLocalWorld('world.yaml', version)).toThrow(HintedError);
    });

    it('install で直らない誤りには案内を付けない', () => {
        const error = (() => {
            try {
                parseLocalWorld('world.yaml', world({ displayName: 123 }));
            } catch (e) {
                return e;
            }
        })();
        expect(error).toBeInstanceOf(Error);
        expect(error).not.toBeInstanceOf(HintedError);
    });
});
