import type { StoredFile } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import {
    acceptedName,
    driveAssetRefOf,
    driveAssetUrlOf,
    fileInputAccept,
    pickableFiles,
    uploadedAssetProblem,
    worldAssetFileProblem,
} from './worldAssets';

const MB = 1024 * 1024;

describe('worldAssetFileProblem', () => {
    it('画像の欄: 画像で 10 MB までなら送る（ちょうどは通す）', () => {
        expect(worldAssetFileProblem({ type: 'image/png', size: 1024 })).toBeNull();
        expect(worldAssetFileProblem({ type: 'image/gif', size: 10 * MB }, 'image')).toBeNull();
        expect(worldAssetFileProblem({ type: 'application/pdf', size: 1024 })).toBe('画像のファイルを選んでください');
        expect(worldAssetFileProblem({ type: 'image/jpeg', size: 10 * MB + 1 })).toBe('画像は 10 MB までです');
        // 画像の欄に動画は入れない
        expect(worldAssetFileProblem({ type: 'video/mp4', size: 1024 }, 'image')).toBe(
            '画像のファイルを選んでください',
        );
    });

    it('動画の欄: MP4・WebM で 50 MB まで。MOV は書き出し直すよう伝え、種類の分からないファイルは送らない', () => {
        expect(worldAssetFileProblem({ type: 'video/mp4', size: 50 * MB }, 'video')).toBeNull();
        expect(worldAssetFileProblem({ type: 'video/webm', size: 1 }, 'video')).toBeNull();
        expect(worldAssetFileProblem({ type: 'video/mp4', size: 50 * MB + 1 }, 'video')).toBe('動画は 50 MB までです');
        expect(worldAssetFileProblem({ type: 'video/quicktime', size: 1 }, 'video')).toContain('MOV');
        expect(worldAssetFileProblem({ type: 'video/x-matroska', size: 1 }, 'video')).toBe(
            '動画のファイルを選んでください',
        );
        expect(worldAssetFileProblem({ type: '', size: 1 }, 'video')).toBe('動画のファイルを選んでください');
        expect(worldAssetFileProblem({ type: 'image/png', size: 1 }, 'video')).toBe('動画のファイルを選んでください');
    });

    it('両方の欄: 種類ごとの上限で確かめる（12 MB の動画は通し、12 MB の画像は断る）', () => {
        const both = ['image', 'video'] as const;
        expect(worldAssetFileProblem({ type: 'video/webm', size: 12 * MB }, both)).toBeNull();
        expect(worldAssetFileProblem({ type: 'image/webp', size: 12 * MB }, both)).toBe('画像は 10 MB までです');
        expect(worldAssetFileProblem({ type: 'text/plain', size: 1 }, both)).toBe(
            '画像か動画のファイルを選んでください',
        );
    });
});

describe('uploadedAssetProblem', () => {
    it('サーバーが中身から決めた種類が欄に合わなければ伝える（拡張子を変えた動画を画像の欄に上げた）', () => {
        expect(uploadedAssetProblem({ contentType: 'image/webp' }, 'image')).toBeNull();
        expect(uploadedAssetProblem({ contentType: 'video/webm' }, ['image', 'video'])).toBeNull();
        expect(uploadedAssetProblem({ contentType: 'video/mp4' }, 'image')).toContain('画像のファイルを選んでください');
        expect(uploadedAssetProblem({ contentType: 'image/webp' }, 'video')).toContain('動画');
    });
});

describe('fileInputAccept・acceptedName', () => {
    it('欄の種類から選ぶ画面の種類と呼び方を作る', () => {
        expect(fileInputAccept('image')).toBe('image/png,image/jpeg,image/webp,image/gif,image/avif');
        expect(fileInputAccept('video')).toBe('video/mp4,video/webm');
        expect(fileInputAccept(['image', 'video']).split(',')).toHaveLength(7);
        expect(acceptedName(['image', 'video'])).toBe('画像か動画');
    });
});

describe('pickableFiles', () => {
    const file = (kind: StoredFile['kind'], id: string): StoredFile => ({
        kind,
        id,
        url: `https://ubi.example/${id}`,
        bytes: 1,
        width: 1,
        height: 1,
        createdAt: '',
        usedBy: [],
    });
    const files = [file('world-image', 'a'), file('world-video', 'b'), file('world-animated-image', 'c')];

    it('画像の欄には止まった画像と動く画像、動画の欄には動画だけ（並びはそのまま）', () => {
        expect(pickableFiles(files, 'image').map((f) => f.id)).toEqual(['a', 'c']);
        expect(pickableFiles(files, 'video').map((f) => f.id)).toEqual(['b']);
        expect(pickableFiles(files, ['video', 'image']).map((f) => f.id)).toEqual(['a', 'b', 'c']);
        expect(pickableFiles([], 'image')).toEqual([]);
    });
});

describe('ワールドに含める参照', () => {
    const hash = `${'A'.repeat(42)}b`;

    it('上げた・選んだドライブの素材の URL は asset:<hash>.<拡張子> にする', () => {
        expect(driveAssetRefOf(`https://ubi.example/api/v1/assets/${hash}.webp`)).toBe(`asset:${hash}.webp`);
        expect(driveAssetRefOf(`/api/v1/assets/${hash}.mp4`)).toBe(`asset:${hash}.mp4`);
    });

    it('ドライブの形でない URL（外のサイト・知らない拡張子・短いハッシュ）はそのまま', () => {
        for (const url of [
            'https://cdn.example/a.webp',
            `https://ubi.example/api/v1/assets/${hash}.png`,
            'https://ubi.example/api/v1/assets/short.webp',
            `https://ubi.example/api/v1/assets/${hash}.webp?x=1`,
            `https://evil.example/files/api/v1/assets/${hash}.webp/extra`,
        ]) {
            expect(driveAssetRefOf(url), url).toBe(url);
        }
    });

    it('ドライブのファイル名のパスだけ、このサーバーの URL にする', () => {
        expect(driveAssetUrlOf(`${hash}.webm`, '')).toBe(`/api/v1/assets/${hash}.webm`);
        expect(driveAssetUrlOf(`${hash}.webm`, 'https://ubi.example')).toBe(
            `https://ubi.example/api/v1/assets/${hash}.webm`,
        );
        expect(driveAssetUrlOf('hill.svg', '')).toBeNull();
    });
});
