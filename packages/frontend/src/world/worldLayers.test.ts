import { describe, expect, it } from 'vitest';
import { splitByLayer } from './worldLayers';

describe('splitByLayer', () => {
    it('backdrop は奥、角・fill・true は HUD、無い・false はワールド', () => {
        const layers = splitByLayer([
            ['sky', { overlay: 'backdrop' }],
            ['tray', { overlay: 'top-left' }],
            ['pad', { overlay: 'fill' }],
            ['legacy', { overlay: true }],
            ['tree', {}],
            ['off', { overlay: false }],
        ]);
        expect(layers).toEqual({
            worldEntityIds: ['tree', 'off'],
            overlayEntityIds: ['tray', 'pad', 'legacy'],
            backdropEntityIds: ['sky'],
        });
    });

    it('並びを保つ（同じ z の重なり順を変えない）', () => {
        const layers = splitByLayer([
            ['b', { overlay: 'backdrop' }],
            ['a', { overlay: 'backdrop' }],
        ]);
        expect(layers.backdropEntityIds).toEqual(['b', 'a']);
    });
});
