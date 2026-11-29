import { describe, expect, it } from 'vitest';
import { toRawGitHubUrl } from './fetchUrl';

describe('toRawGitHubUrl', () => {
    it('GitHub blob URL を raw へ変換する', () => {
        expect(toRawGitHubUrl('https://github.com/o/r/blob/main/worlds/a.yaml')).toBe(
            'https://raw.githubusercontent.com/o/r/main/worlds/a.yaml',
        );
    });

    it('blob 以外の URL はそのまま返す', () => {
        const url = 'https://example.com/world.yaml';
        expect(toRawGitHubUrl(url)).toBe(url);
        expect(toRawGitHubUrl('https://github.com/o/r/tree/main/worlds')).toBe(
            'https://github.com/o/r/tree/main/worlds',
        );
    });
});
