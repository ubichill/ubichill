import type { ComponentDataFieldSpec, ComponentInstance } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import {
    collectAncestorGameObjectIds,
    collectSubtreeGameObjectIds,
    computeDeclaredEntityRefTargets,
    isAccessible,
} from './entityScope';

function makeInstance(overrides: Partial<ComponentInstance> = {}): ComponentInstance {
    return {
        id: 'inst-0',
        type: 'test:test',
        entityId: 'e0',
        parentEntityId: undefined,
        ownerId: null,
        lockedBy: null,
        transform: { x: 0, y: 0, z: 0, w: 0, h: 0, scale: 1, rotation: 0 },
        data: {},
        ...overrides,
    };
}

describe('isAccessible', () => {
    it('scope 内の ComponentInstance へのアクセスは許可する', () => {
        const self = makeInstance({ id: 'a', entityId: 'root' });
        const child = makeInstance({ id: 'b', entityId: 'child', parentEntityId: 'root' });
        const scopedIds = collectSubtreeGameObjectIds([self, child], 'root');
        expect(isAccessible(child, 'subtree', 'root', scopedIds)).toBe(true);
    });

    it('親子関係に循環があっても探索を止め、ルートに繋がる子だけを返す', () => {
        const entities = [
            makeInstance({ id: 'a', entityId: 'root' }),
            makeInstance({ id: 'b', entityId: 'child', parentEntityId: 'root' }),
            makeInstance({ id: 'c', entityId: 'loop-a', parentEntityId: 'loop-b' }),
            makeInstance({ id: 'd', entityId: 'loop-b', parentEntityId: 'loop-a' }),
        ];
        expect(collectSubtreeGameObjectIds(entities, 'root')).toEqual(new Set(['root', 'child']));
    });

    it('scope 外の ComponentInstance へのアクセスは declaredTargets が無ければ拒否する', () => {
        const self = makeInstance({ id: 'a', entityId: 'root' });
        const other = makeInstance({ id: 'x', entityId: 'unrelated' });
        const scopedIds = collectSubtreeGameObjectIds([self, other], 'root');
        expect(isAccessible(other, 'subtree', 'root', scopedIds)).toBe(false);
    });

    it('scope 外でも declaredTargets（参照で許した相手）に含まれていれば許可する', () => {
        const self = makeInstance({ id: 'a', entityId: 'root' });
        const other = makeInstance({ id: 'x', entityId: 'unrelated' });
        const scopedIds = collectSubtreeGameObjectIds([self, other], 'root');
        const { read } = computeDeclaredEntityRefTargets({ target: { type: 'entityRef' } }, { target: 'unrelated' });
        expect(isAccessible(other, 'subtree', 'root', scopedIds, read)).toBe(true);
    });

    it('自分自身 (self-update) は scope="entity" でも常に許可される', () => {
        const self = makeInstance({ id: 'a', entityId: 'root' });
        expect(isAccessible(self, 'entity', 'root', null)).toBe(true);
    });

    it('world scope なら declaredTargets が無くても常に許可する', () => {
        const far = makeInstance({ id: 'b', entityId: 'far' });
        expect(isAccessible(far, 'world', 'root', null)).toBe(true);
    });

    it('parent scope: 祖先へのアクセスは許可し、祖先でも子孫でもない対象は拒否する', () => {
        const child = makeInstance({ id: 'c', entityId: 'child', parentEntityId: 'root' });
        const parent = makeInstance({ id: 'p', entityId: 'root' });
        const stranger = makeInstance({ id: 's', entityId: 'stranger' });
        const scopedIds = collectAncestorGameObjectIds([child, parent, stranger], 'child');
        expect(isAccessible(parent, 'parent', 'child', scopedIds)).toBe(true);
        expect(isAccessible(stranger, 'parent', 'child', scopedIds)).toBe(false);
    });

    // useModWorld.ts の onUpdateEntity/onDestroyEntity は componentInstanceId (Map key) で
    // 対象を解決してから isAccessible を呼ぶ。entityId (GameObject id) とは別の識別子空間なので、
    // 「id で検索する」実装に戻さないことをここで明示しておく（過去に混同してバグを埋め込んだため）。
    it('entityRef で明示配線された scope 外 Entity への書き込み相当の判定も許可する', () => {
        const spawner = makeInstance({ id: 'sp', entityId: 'spawner', type: 'danmaku:spawner' });
        const player = makeInstance({ id: 'pl', entityId: 'player', type: 'danmaku:player' });
        const scopedIds = collectSubtreeGameObjectIds([spawner, player], 'spawner');
        expect(isAccessible(player, 'entity', 'spawner', scopedIds)).toBe(false);
        const { write } = computeDeclaredEntityRefTargets(
            { target: { type: 'entityRef', access: 'write' } },
            { target: 'player' },
        );
        expect(isAccessible(player, 'entity', 'spawner', scopedIds, write)).toBe(true);
    });
});

describe('computeDeclaredEntityRefTargets', () => {
    it('access 未指定 (既定 read) の entityRef は read のみに含む', () => {
        const fields: Record<string, ComponentDataFieldSpec> = {
            target: { type: 'entityRef', label: '狙う相手' },
        };
        const { read, write } = computeDeclaredEntityRefTargets(fields, { target: 'player' });
        expect(read.has('player')).toBe(true);
        expect(write.has('player')).toBe(false);
    });

    it("access: 'write' の entityRef は read にも write にも含む", () => {
        const fields: Record<string, ComponentDataFieldSpec> = {
            target: { type: 'entityRef', access: 'write', label: '操作対象' },
        };
        const { read, write } = computeDeclaredEntityRefTargets(fields, { target: 'door' });
        expect(read.has('door')).toBe(true);
        expect(write.has('door')).toBe(true);
    });

    it('entityRefArray は配列内の全 id を集める', () => {
        const fields: Record<string, ComponentDataFieldSpec> = {
            targets: { type: 'entityRefArray', access: 'write', label: '対象一覧' },
        };
        const { read, write } = computeDeclaredEntityRefTargets(fields, { targets: ['a', 'b'] });
        expect([...read.keys()].sort()).toEqual(['a', 'b']);
        expect([...write.keys()].sort()).toEqual(['a', 'b']);
    });

    it('dataFields/data が無ければ空集合を返す', () => {
        expect(computeDeclaredEntityRefTargets(undefined, {})).toEqual({ read: new Map(), write: new Map() });
    });

    it('entityRef 以外のフィールド (number 等) は無視する', () => {
        const fields: Record<string, ComponentDataFieldSpec> = { speed: { type: 'number', default: 1 } };
        const { read, write } = computeDeclaredEntityRefTargets(fields, { speed: 5 });
        expect(read.size).toBe(0);
        expect(write.size).toBe(0);
    });
});

describe('参照の component の宣言で許す Component を絞る', () => {
    const door = makeInstance({ id: 'door::lock', entityId: 'door', type: 'house:lock' });
    const doorBell = makeInstance({ id: 'door::bell', entityId: 'door', type: 'house:bell' });
    const fields: Record<string, ComponentDataFieldSpec> = {
        lock: { type: 'entityRef', access: 'write', component: 'house:lock' },
    };

    it("access: 'write' でも、宣言した型以外の Component には書けない", () => {
        const { write } = computeDeclaredEntityRefTargets(fields, { lock: 'door' });
        expect(isAccessible(door, 'entity', 'me', null, write)).toBe(true);
        expect(isAccessible(doorBell, 'entity', 'me', null, write)).toBe(false);
    });

    it('data の id を別の Entity に書き換えても、そこにある宣言外の型には届かない', () => {
        const victim = makeInstance({ id: 'bank::vault', entityId: 'bank', type: 'bank:vault' });
        const { read, write } = computeDeclaredEntityRefTargets(fields, { lock: 'bank' });
        expect(isAccessible(victim, 'entity', 'me', null, read)).toBe(false);
        expect(isAccessible(victim, 'entity', 'me', null, write)).toBe(false);
    });

    it('型を宣言しない参照と宣言した参照が同じ Entity を指すと、宣言の無い方で全 Component を許す', () => {
        const both: Record<string, ComponentDataFieldSpec> = {
            lock: { type: 'entityRef', component: 'house:lock' },
            any: { type: 'entityRef' },
        };
        const { read } = computeDeclaredEntityRefTargets(both, { lock: 'door', any: 'door' });
        expect(isAccessible(doorBell, 'entity', 'me', null, read)).toBe(true);
    });

    it('崩れた宣言（null）は無視する', () => {
        const { read } = computeDeclaredEntityRefTargets({ broken: null } as never, { broken: 'door' });
        expect(read.size).toBe(0);
    });

    it('entityId の無い Component（ランタイムに作られたもの）は参照で許さない', () => {
        const spawned = makeInstance({ id: 'x', entityId: undefined, type: 'house:lock' });
        const { write } = computeDeclaredEntityRefTargets(fields, { lock: 'x' });
        expect(isAccessible(spawned, 'entity', 'me', null, write)).toBe(false);
    });
});
