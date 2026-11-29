import { describe, expect, it } from 'vitest';
import { trayLook } from './trayLook';

describe('trayLook', () => {
    it('blend は板を描かない（透明・枠なし）が、太さの点は見える', () => {
        const look = trayLook('blend');
        expect(look.panel.backgroundColor).toBe('transparent');
        expect(look.panel.border).toBe('none');
        expect(look.dot).not.toBe('transparent');
    });

    it('知らない値・壊れた値は今までの板にする（古いワールドの見た目を変えない）', () => {
        for (const value of [undefined, null, 'glass', 3, { look: 'blend' }]) {
            expect(trayLook(value)).toBe(trayLook('panel'));
        }
    });
});
