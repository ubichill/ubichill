import type { ComponentCategory, InitialEntity } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import { withComponentAdded } from './addComponent';
import { CORE_ENTITY_KINDS } from './entityKinds';
import { findButtonlessScripts, withButtonFor, withScriptButton } from './scriptButton';

const categories = new Map<string, ComponentCategory>([
    ...CORE_ENTITY_KINDS.map((k) => [k.kind, k.category] as const),
    ['pen:pen', 'visual'],
]);
const categoryOf = (type: string) => categories.get(type);
const kindOf = (type: string) => CORE_ENTITY_KINDS.find((k) => k.kind === type);

const entity = (components: InitialEntity['components'] = [], extra: Partial<InitialEntity> = {}): InitialEntity => ({
    id: 'door',
    transform: { x: 0, y: 0, z: 0, w: 120, h: 200, scale: 1, rotation: 0 },
    tags: [],
    components,
    children: [],
    ...extra,
});

const add = (e: InitialEntity, type: string) => withComponentAdded(e, type, kindOf(type), categoryOf);

describe('ワープ・スイッチを足すと、押すボタンも用意する', () => {
    it('何も描かない Entity には、名前の入った四角のボタンを足し、その後ろにスクリプトを並べる', () => {
        const next = add(entity(), 'core:warp');
        expect(next.components.map((c) => c.type)).toEqual(['core:ui', 'core:warp']);
        expect(next.components[0]?.data).toMatchObject({ text: 'ワープ', button: true, fill: '#ffffff' });
        // 空の Entity なので、部品の既定の大きさ（ボタンの大きさ）にする
        expect(next.transform).toMatchObject({ w: 200, h: 56 });
    });

    it('リミックスのボタンの文字は、名前ではなくワールドの詳細と同じ「コピーして編集」', () => {
        const next = add(entity(), 'core:remix');
        expect(next.components.map((c) => c.type)).toEqual(['core:ui', 'core:remix']);
        expect(next.components[0]?.data).toMatchObject({ text: 'コピーして編集', button: true });
    });

    it('イメージ・テキストの Entity には塗りなしのボタンを重ねる（扉の絵を押すとワープ）', () => {
        for (const visual of ['core:image', 'core:text']) {
            const next = add(entity([{ id: 'art', type: visual, data: {} }]), 'core:switch');
            expect(next.components.map((c) => c.type)).toEqual([visual, 'core:ui', 'core:switch']);
            expect(next.components[1]?.data).toEqual({ button: true });
        }
    });

    it('動画・mod の見た目・種類の分からない mod があれば足さない（重ねると操作か見た目を奪う）。問題として知らせる', () => {
        for (const visual of ['core:video', 'pen:pen', 'unknown:thing']) {
            const next = add(
                entity([
                    { id: 'art', type: 'core:image', data: {} },
                    { id: 'x', type: visual, data: {} },
                ]),
                'core:warp',
            );
            expect(next.components.map((c) => c.type)).toEqual(['core:image', visual, 'core:warp']);
            expect(findButtonlessScripts([next])).toHaveLength(1);
        }
    });

    it('ポータルのある Entity には足さない（足すとポータルの丸い窓が名札に替わる）', () => {
        const next = add(entity([{ id: 'portal', type: 'core:portal', data: { world: 'x' } }]), 'core:warp');
        expect(next.components.map((c) => c.type)).toEqual(['core:portal', 'core:warp']);
    });

    it('スクリプト・データしか無い Entity は何も描かないので、名前の入ったボタン', () => {
        const next = add(entity([{ id: 'spawn', type: 'core:spawn', data: {} }]), 'core:switch');
        expect(next.components[1]?.data).toMatchObject({ text: 'スイッチ', button: true });
    });

    it('看板の UI があれば、新しく足さずにその UI を押せるようにする（ほかの項目は残す）', () => {
        const next = add(
            entity([
                { id: 'sign', type: 'core:ui', data: { text: '奥へ', fill: '#000000' } },
                { id: 'sign2', type: 'core:ui', data: { text: '別' } },
            ]),
            'core:warp',
        );
        expect(next.components.map((c) => c.type)).toEqual(['core:ui', 'core:ui', 'core:warp']);
        expect(next.components[0]?.data).toEqual({ text: '奥へ', fill: '#000000', button: true });
        expect(next.components[1]?.data).toEqual({ text: '別' });
    });

    it('もうボタンがあれば何も足さない（2 つ目のワープも同じボタンで動く）', () => {
        const once = add(entity(), 'core:warp');
        const twice = add(once, 'core:switch');
        expect(twice.components.map((c) => c.type)).toEqual(['core:ui', 'core:warp', 'core:switch']);
    });

    it('ボタンの id は、Entity の中のほかの部品と重ならない', () => {
        const next = add(entity([{ id: 'ui', type: 'core:spawn', data: {} }]), 'core:warp');
        expect(next.components.map((c) => c.id)).toEqual(['ui', 'ui-2', 'warp']);
    });

    it('ポータル・ほかの部品にはボタンを足さない（ポータルは自分の丸い窓を出す）', () => {
        for (const type of ['core:portal', 'core:image', 'core:feed']) {
            expect(withButtonFor(entity(), type, categoryOf)).toEqual(entity());
        }
    });
});

describe('withScriptButton（前の版のボタンの無いワープ・スイッチを直す）', () => {
    it('前の版で出ていたボタンと同じく、スクリプトの label を文字にする。無ければ名前', () => {
        const labeled = withScriptButton(
            entity([{ type: 'core:warp', data: { target: 'a', label: ' 最初に戻る ' } }]),
            categoryOf,
        );
        expect(labeled.components[1]).toMatchObject({ type: 'core:ui', data: { text: '最初に戻る', button: true } });
        const plain = withScriptButton(entity([{ type: 'core:switch', data: { targets: [] } }]), categoryOf);
        expect(plain.components[1]?.data).toMatchObject({ text: 'スイッチ', button: true });
        expect(findButtonlessScripts([labeled, plain])).toEqual([]);
    });

    it('ボタンがある・スクリプトが無い・足せない（mod の見た目がある）ときは同じものを返す', () => {
        const hasButton = entity([
            { type: 'core:ui', data: { button: true } },
            { type: 'core:warp', data: { target: 'a' } },
        ]);
        const noScript = entity([{ type: 'core:image', data: {} }]);
        const modVisual = entity([
            { type: 'pen:pen', data: {} },
            { type: 'core:warp', data: { target: 'a' } },
        ]);
        for (const e of [hasButton, noScript, modVisual]) expect(withScriptButton(e, categoryOf)).toBe(e);
    });
});

describe('findButtonlessScripts', () => {
    it('ボタンにした UI の無いワープ・スイッチを、子の奥まで Entity ごとに 1 つ挙げる', () => {
        const world = [
            entity([
                { type: 'core:warp', data: { target: 'a' } },
                { type: 'core:switch', data: {} },
                { type: 'core:warp', data: { target: 'b' } },
            ]),
            entity([], {
                id: 'room',
                children: [entity([{ type: 'core:switch', data: {} }], { id: 'lamp' })],
            }),
        ];
        expect(findButtonlessScripts(world)).toEqual([
            { entityId: 'door', message: expect.stringContaining('ワープ・スイッチを押すボタンがありません') },
            { entityId: 'lamp', message: expect.stringContaining('スイッチを押すボタンがありません') },
        ]);
    });

    it('ボタンの無いリミックスも、名前で知らせる', () => {
        expect(findButtonlessScripts([entity([{ id: 'remix', type: 'core:remix', data: {} }])])).toEqual([
            {
                entityId: 'door',
                message: 'リミックスを押すボタンがありません。UI を足して「ボタンにする」をオンにしてください',
            },
        ]);
    });

    it('ボタンにした UI があれば問題なし。ボタンにしていない UI・読めない UI はボタンではない', () => {
        const warp = { type: 'core:warp', data: { target: 'a' } };
        expect(findButtonlessScripts([entity([{ type: 'core:ui', data: { button: true } }, warp])])).toEqual([]);
        expect(findButtonlessScripts([entity([{ type: 'core:ui', data: { text: '看板' } }, warp])])).toHaveLength(1);
        expect(findButtonlessScripts([entity([{ type: 'core:ui', data: { button: 'yes' } }, warp])])).toHaveLength(1);
    });

    it('ポータルは自分の丸い窓で押せるので、ボタンが無くても問題にしない', () => {
        expect(findButtonlessScripts([entity([{ type: 'core:portal', data: { world: 'x' } }])])).toEqual([]);
    });
});
