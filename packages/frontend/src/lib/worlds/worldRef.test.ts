import { describe, expect, it } from 'vitest';
import {
    instanceWorldRef,
    localWorldPagePath,
    needsSharePathLookup,
    worldButtonTarget,
    worldCopyPath,
    worldEditTarget,
    worldPagePath,
} from './worldRef';

describe('instanceWorldRef', () => {
    it('外部ワールドは取得元の URL（id だけでは自サーバーで解決できない）', () => {
        const url = 'https://raw.githubusercontent.com/ieyoukan/ubichill-worlds/main/worlds/chillwa.yaml';
        expect(instanceWorldRef({ id: 'chillwa', source: { kind: 'url', url } })).toBe(url);
    });

    it('取得元が無ければ id', () => {
        expect(instanceWorldRef({ id: 'default' })).toBe('default');
    });
});

describe('localWorldPagePath', () => {
    it('正規 URL から共有ページのパス（/@handle/name）を作る（API とフロントのオリジンが違っても）', () => {
        expect(
            localWorldPagePath({ id: 'x7k2', url: 'http://localhost:3001/api/v1/authors/youkan/worlds/my-world.yaml' }),
        ).toBe('/@youkan/my-world');
    });

    it('作れなければ以前の形（/world/:id）', () => {
        expect(localWorldPagePath({ id: 'x7k2' })).toBe('/world/x7k2');
        expect(localWorldPagePath({ id: 'x7k2', url: 'https://h/api/v1/worlds/x7k2' })).toBe('/world/x7k2');
    });
});

describe('worldPagePath', () => {
    const pages = 'https://ieyoukan.github.io/ubichill-worlds/worlds/chillwa.yaml';

    it('部屋のワールドは source.url から作者と作品名の共有 URL を作る', () => {
        expect(
            worldPagePath({
                id: 'wrqy3ibj9ukwlvag7gg0y',
                source: { kind: 'local', url: 'https://ubichill.com/api/v1/authors/youkan/worlds/test.yaml' },
            }),
        ).toBe('/@youkan/test');
    });

    it('別サーバーの正規 URL を、このサーバーの作者のページに置き換えない', () => {
        const url = 'https://remote.example/api/v1/authors/youkan/worlds/test.yaml';
        expect(worldPagePath({ id: 'test', source: { kind: 'remote-instance', url } })).toBe(
            `/world?url=${encodeURIComponent(url)}`,
        );
    });

    it('作者が確かめられ登録された外部のワールドは短い共有ページ（/@handle/name）', () => {
        expect(
            worldPagePath({ id: 'chillwa', url: pages, source: { kind: 'github' }, sharePath: '/@youkan/chillwa' }),
        ).toBe('/@youkan/chillwa');
    });

    it('それ以外の外部のワールドは /world?url=（作者を確かめられていなくても開ける。URL は符号化する）', () => {
        expect(worldPagePath({ id: 'chillwa', url: `${pages}?a=1&b=2`, source: { kind: 'github' } })).toBe(
            `/world?url=${encodeURIComponent(`${pages}?a=1&b=2`)}`,
        );
    });

    it('本体のワールドは正規 URL から /@handle/name、取れなければ /world/:id', () => {
        expect(
            worldPagePath({
                id: 'x7k2',
                url: 'http://localhost:3001/api/v1/authors/youkan/worlds/my-world.yaml',
                source: { kind: 'local' },
            }),
        ).toBe('/@youkan/my-world');
        expect(worldPagePath({ id: 'x7k2', source: { kind: 'local' } })).toBe('/world/x7k2');
    });
});

describe('needsSharePathLookup', () => {
    const url = 'https://ieyoukan.github.io/ubichill-worlds/worlds/chillwa.yaml';
    const verified = { status: 'verified', author: 'youkan@ubichill.com' };

    it('作者を署名で確かめられた外部のワールドと、確認の結果を持たない一覧の項目は、短い共有パスを問い合わせる', () => {
        expect(needsSharePathLookup({ url, source: { kind: 'github' }, identity: verified })).toBe(true);
        expect(needsSharePathLookup({ url, source: { kind: 'github' } })).toBe(true);
    });

    it('知っている・本体のワールド・作者を確かめられない・URL が無いなら問い合わせない', () => {
        expect(
            needsSharePathLookup({
                url,
                source: { kind: 'github' },
                identity: verified,
                sharePath: '/@youkan/chillwa',
            }),
        ).toBe(false);
        expect(needsSharePathLookup({ url, source: { kind: 'local' }, identity: verified })).toBe(false);
        expect(needsSharePathLookup({ url, source: { kind: 'github' }, identity: { status: 'verified' } })).toBe(false);
        expect(needsSharePathLookup({ url, source: { kind: 'github' }, identity: { status: 'unsigned' } })).toBe(false);
        expect(needsSharePathLookup({ source: { kind: 'github' }, identity: verified })).toBe(false);
    });
});

describe('worldEditTarget', () => {
    it('このサーバーのワールド（由来が無い古いデータも）はそのまま編集する', () => {
        expect(worldEditTarget({ id: 'abc123' })).toEqual({ copy: false, path: '/world/abc123/edit' });
        expect(
            worldEditTarget({
                id: 'abc123',
                source: { kind: 'local', url: 'https://ubichill.com/api/v1/authors/me/worlds/w.yaml' },
            }),
        ).toEqual({ copy: false, path: '/world/abc123/edit' });
    });

    it('外部に公開したワールドは、リミックス元を渡して続きを選ぶ', () => {
        const url = 'https://ieyoukan.github.io/ubichill-worlds/worlds/chillwa.yaml';
        expect(worldEditTarget({ id: 'chillwa', displayName: 'ちるわ', source: { kind: 'github', url } })).toEqual({
            copy: true,
            source: { url, displayName: 'ちるわ' },
        });
    });

    it('リミックス元の URL の記号は道の中で崩さない', () => {
        const url = 'https://example.com/w/a.yaml?x=1&y=2#top';
        expect(new URL(worldCopyPath(url), 'https://host.test').searchParams.get('from')).toBe(url);
    });
});

describe('worldButtonTarget', () => {
    const world = {
        id: 'my-room',
        displayName: 'Home',
        authorId: 'owner',
        source: { kind: 'local' as const, url: 'https://home.test/room.yaml' },
    };
    it('自分の看板はリミックスを選ばせず同じワールドの編集に進む', () => {
        expect(worldButtonTarget(world, 'owner')).toEqual({ copy: false, path: '/world/my-room/edit' });
    });
    it('他人の作品・作者不明・外部の同一 ID は直接編集させない', () => {
        expect(worldButtonTarget(world, 'visitor')).toMatchObject({ copy: true });
        expect(worldButtonTarget({ ...world, authorId: '' }, null)).toMatchObject({ copy: true });
        expect(worldButtonTarget({ ...world, source: { ...world.source, kind: 'github' } }, 'owner')).toMatchObject({
            copy: true,
        });
        expect(worldButtonTarget({ ...world, source: undefined }, 'visitor')).toBeNull();
    });
});
