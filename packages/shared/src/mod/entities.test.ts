import { describe, expect, it } from 'vitest';
import { ModVersionedManifestSchema } from '../schemas/mod.schema';
import { isComponentCategory, OVERLAY_ANCHORS, OVERLAY_FILL, OVERLAY_MODES, resolveOverlayMode } from './entities';

describe('resolveOverlayMode', () => {
    it('未指定 / false は画面固定しない', () => {
        expect(resolveOverlayMode(undefined)).toBeNull();
        expect(resolveOverlayMode(false)).toBeNull();
    });

    // 真偽値だけだった頃の world.yaml / manifest がそのまま動く必要がある。
    it('true は top-left として扱う（旧 boolean 指定の互換）', () => {
        expect(resolveOverlayMode(true)).toBe('top-left');
    });

    it('角の指定はそのまま返す', () => {
        for (const anchor of OVERLAY_ANCHORS) {
            expect(resolveOverlayMode(anchor)).toBe(anchor);
        }
    });

    it("'fill' はそのまま返す（画面全体レイヤー）", () => {
        expect(resolveOverlayMode(OVERLAY_FILL)).toBe('fill');
    });

    it('OVERLAY_MODES は角 4 種 + fill + backdrop を網羅する', () => {
        expect([...OVERLAY_MODES]).toEqual([
            'top-left',
            'top-right',
            'bottom-left',
            'bottom-right',
            'fill',
            'backdrop',
        ]);
    });

    it('backdrop はそのまま返す（画面に固定する層の 1 つ）', () => {
        expect(resolveOverlayMode('backdrop')).toBe('backdrop');
    });
});

describe('部品の種類（category）', () => {
    it('見た目・スクリプト・データだけを種類として読む（大文字・空・文字列でない値は種類でない）', () => {
        expect(['visual', 'script', 'data'].every(isComponentCategory)).toBe(true);
        for (const value of ['Visual', '', 'sound', null, undefined, 1, ['data']]) {
            expect(isComponentCategory(value)).toBe(false);
        }
    });

    it('manifest は知らない種類でも読み込む（新しい種類を足しても、古い Host が mod ごと断らない）', () => {
        const manifest = ModVersionedManifestSchema.parse({
            id: 'demo',
            version: '1.0.0',
            components: { 'demo:a': { category: 'sound' }, 'demo:b': { category: 'data' } },
        });
        expect(manifest.components['demo:a']?.category).toBe('sound');
        expect(manifest.components['demo:b']?.category).toBe('data');
    });
});
