import { createModLock, type ModLockEntry } from '@ubichill/shared';
import { describe, expect, it } from 'vitest';
import yaml from 'yaml';
import { pinWorldYaml, writeWorldAssetsYaml } from './worldPins.ts';

const entry = (id: string, version: string): ModLockEntry => ({
    id,
    version,
    manifestIntegrity: `sha256-${'A'.repeat(43)}=`,
    components: {},
});

const lock = createModLock({ pen: entry('pen', '2.1.0'), danmaku: entry('danmaku', '1.0.2') });

const world = (spec: string) => `apiVersion: ubichill.com/v1alpha1
kind: World
metadata:
  name: room
  version: 1.0.0
spec:
  displayName: Room
${spec}`;

describe('pinWorldYaml', () => {
    it('latest と省略した版を lock の版にし、ubichill の版を依存の後に足す', () => {
        const raw = world(`  dependencies:
    - name: pen
      source:
        version: latest
    - name: danmaku
      source: {}
  initialEntities: []
`);
        const pinned = yaml.parse(pinWorldYaml(raw, lock, 7));
        expect(pinned.spec.dependencies.map((d: { source: { version: string } }) => d.source.version)).toEqual([
            '2.1.0',
            '1.0.2',
        ]);
        expect(pinned.spec.requires).toEqual({ protocol: 7 });
        expect(Object.keys(pinned.spec)).toEqual(['displayName', 'dependencies', 'requires', 'initialEntities']);
    });

    it('固定した版は lock と違っても変えない（版を変えるのは作者が選んだときだけ）', () => {
        const raw = world(`  dependencies:
    - name: pen
      source:
        version: 2.0.0
  requires:
    protocol: 5
  initialEntities: []
`);
        expect(pinWorldYaml(raw, lock, 7)).toBe(raw);
    });

    it('書かれている ubichill の版は上げない', () => {
        const raw = world(`  requires:
    protocol: 5
  initialEntities: []
`);
        expect(pinWorldYaml(raw, lock, 7)).toBe(raw);
    });

    it('lock に無い依存は latest のまま残す（取れていない版を推測で書かない）', () => {
        const raw = world(`  dependencies:
    - name: other
      source:
        version: latest
  requires:
    protocol: 7
  initialEntities: []
`);
        expect(pinWorldYaml(raw, lock, 7)).toBe(raw);
    });

    it('コメントを残す', () => {
        const raw = world(`  # ペンを使う
  dependencies:
    - name: pen # 公式
      source:
        version: latest
  initialEntities: []
`);
        const pinned = pinWorldYaml(raw, lock, 7);
        expect(pinned).toContain('# ペンを使う');
        expect(pinned).toContain('# 公式');
    });

    it('依存の無いワールドは表示名などの後に ubichill の版を足す', () => {
        const pinned = yaml.parse(pinWorldYaml(world('  initialEntities: []\n'), lock, 7));
        expect(Object.keys(pinned.spec)).toEqual(['displayName', 'requires', 'initialEntities']);
    });

    it('書き換える所のほかは、整形を元のまま残す', () => {
        const raw = world(`  dependencies:
    - name: pen
      source:
        version: 'latest'
  initialEntities:
    - id: a
      tags: []
      children: []
      transform: { x: 0, y: 0 }
      components:
        - type: core:collider
          data:
            mask: [wall]
`);
        const pinned = pinWorldYaml(raw, lock, 7);
        expect(pinned).toBe(
            raw
                .replace("version: 'latest'", 'version: 2.1.0')
                .replace('  initialEntities:', '  requires:\n    protocol: 7\n  initialEntities:'),
        );
    });

    it('改行で終わらない YAML の末尾にも足せる', () => {
        const raw =
            'apiVersion: ubichill.com/v1alpha1\nkind: World\nmetadata:\n  name: room\n  version: 1.0.0\nspec:\n  initialEntities: []\n  displayName: Room';
        const pinned = pinWorldYaml(raw, lock, 7);
        expect(pinned).toBe(`${raw}\n  requires:\n    protocol: 7\n`);
        expect(yaml.parse(pinned).spec.requires).toEqual({ protocol: 7 });
    });

    it('版を書く所の無い source: {} は、YAML として書き直して固定する', () => {
        const raw = world(`  dependencies:
    - name: pen
      source: {}
  initialEntities: []
`);
        const pinned = yaml.parse(pinWorldYaml(raw, lock, 7));
        expect(pinned.spec.dependencies[0].source.version).toBe('2.1.0');
        expect(pinned.spec.requires).toEqual({ protocol: 7 });
    });

    it('依存の末尾に深い字下げのコメントがあっても、次のキーの途中に差し込まない', () => {
        const raw = world(`  dependencies:
    - name: pen
      source:
        version: 2.0.0
      # 末尾のコメント
  initialEntities:
    - id: a
      transform: { x: 0, y: 0 }
`);
        const pinned = pinWorldYaml(raw, lock, 7);
        expect(yaml.parse(pinned).spec.initialEntities).toEqual([{ id: 'a', transform: { x: 0, y: 0 } }]);
        expect(pinned).toContain('      # 末尾のコメント\n  requires:\n    protocol: 7\n  initialEntities:\n');
    });
});

describe('writeWorldAssetsYaml', () => {
    const A = `sha256-${'A'.repeat(43)}=`;
    const B = `sha256-${'B'.repeat(43)}=`;
    const v2 = 'ubichill.com/v1alpha2' as const;

    it('spec.assets を環境の後に足し、apiVersion をその場で書き換える（ほかの整形とコメントは元のまま）', () => {
        const raw = world(`  # 背景
  environment:
    backgroundColor: "#000000" # 夜
  initialEntities:
    - id: hill
      transform: { x: 0, y: 0 }
      components:
        - type: core:image
          data: { src: asset:hill.svg }
`);
        const written = writeWorldAssetsYaml(raw, { assets: { 'hill.svg': A, 'a/b.png': B }, apiVersion: v2 });
        expect(written).toBe(
            raw
                .replace('ubichill.com/v1alpha1', v2)
                .replace('  initialEntities:', `  assets:\n    hill.svg: ${A}\n    a/b.png: ${B}\n  initialEntities:`),
        );
    });

    it('既にある spec.assets は上のコメントを残して丸ごと書き直し、素材が無くなれば消す', () => {
        const raw = `apiVersion: ubichill.com/v1alpha2
kind: World
spec:
  displayName: Room
  # 素材（install が書き直す）
  assets:
    old.svg: ${A} # 古い
    # 中のコメント
  initialEntities: []
`;
        expect(writeWorldAssetsYaml(raw, { assets: { 'new.svg': B }, apiVersion: v2 })).toBe(
            raw.replace(`    old.svg: ${A} # 古い\n    # 中のコメント\n`, `    new.svg: ${B}\n`),
        );
        const removed = writeWorldAssetsYaml(raw, { assets: {}, apiVersion: 'ubichill.com/v1alpha1' });
        expect(removed).toBe(
            raw
                .replace('ubichill.com/v1alpha2', 'ubichill.com/v1alpha1')
                .replace(`  assets:\n    old.svg: ${A} # 古い\n    # 中のコメント\n`, ''),
        );
        expect(removed).toContain('# 素材（install が書き直す）');
    });

    it('同じ素材と版なら、並びが違っても書き換えない（assets: {} と書いていないのも同じ）', () => {
        const raw = `apiVersion: ubichill.com/v1alpha2
kind: World
spec:
  displayName: Room
  assets: { b.svg: ${B}, a.svg: ${A} }
  initialEntities: []
`;
        expect(writeWorldAssetsYaml(raw, { assets: { 'a.svg': A, 'b.svg': B }, apiVersion: v2 })).toBe(raw);
        const empty = world('  assets: {}\n  initialEntities: []\n');
        expect(writeWorldAssetsYaml(empty, { assets: {}, apiVersion: 'ubichill.com/v1alpha1' })).toBe(empty);
    });

    it('版を決められない（知らない版）ときは apiVersion を触らない', () => {
        const raw = world('  initialEntities: []\n').replace('ubichill.com/v1alpha1', 'ubichill.com/v9');
        const written = writeWorldAssetsYaml(raw, { assets: { 'a.svg': A }, apiVersion: undefined });
        expect(yaml.parse(written)).toMatchObject({ apiVersion: 'ubichill.com/v9', spec: { assets: { 'a.svg': A } } });
    });

    it('YAML の記号で始まるパスは引用して書く（読み直して同じパスになる）', () => {
        const assets = { '!tag.png': A, '&anchor.svg': B, '-dash.svg': A, '日本/絵.webp': B };
        const written = writeWorldAssetsYaml(world('  initialEntities: []\n'), { assets, apiVersion: v2 });
        expect(yaml.parse(written).spec.assets).toEqual(assets);
    });

    it('字下げが 4 つの YAML は 4 つでそろえる。改行で終わらない末尾にも足せる', () => {
        const raw =
            'apiVersion: ubichill.com/v1alpha1\nkind: World\nspec:\n    initialEntities: []\n    displayName: Room';
        const written = writeWorldAssetsYaml(raw, { assets: { 'a.svg': A }, apiVersion: v2 });
        expect(written).toBe(`${raw.replace('v1alpha1', 'v1alpha2')}\n    assets:\n        a.svg: ${A}\n`);
    });

    it('差し込めない形（spec を { } で書いた・apiVersion が無い）は YAML として書き直す', () => {
        const flow =
            'apiVersion: ubichill.com/v1alpha1\nkind: World\nspec: { displayName: Room, initialEntities: [] }\n';
        expect(yaml.parse(writeWorldAssetsYaml(flow, { assets: { 'a.svg': A }, apiVersion: v2 }))).toMatchObject({
            apiVersion: v2,
            spec: { displayName: 'Room', assets: { 'a.svg': A } },
        });
        const noVersion = 'kind: World\nspec:\n  displayName: Room\n  initialEntities: []\n';
        expect(yaml.parse(writeWorldAssetsYaml(noVersion, { assets: {}, apiVersion: v2 })).apiVersion).toBe(v2);
    });
});
