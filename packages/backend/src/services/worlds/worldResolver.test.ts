import { generateKeyPairSync, sign } from 'node:crypto';
import {
    definitionToResolved,
    signWorld,
    toRawGitHubUrl,
    WorldDefinitionSchema,
    type WorldSigningKey,
    WorldSourceKind,
    worldIdOf,
} from '@ubichill/shared';
import { describe, expect, it, vi } from 'vitest';
import yaml from 'yaml';
import { nodeWorldCrypto } from './worldCrypto';
import {
    confirmedAuthorName,
    identifyWorld,
    lockUrlFor,
    normalizeWorldUrl,
    resolveWorld,
    resolveWorldFromYaml,
    sendsRegistryToken,
    sigUrlFor,
    worldRefOf,
} from './worldResolver';

const fetched = vi.hoisted(() => ({ files: new Map<string, string>(), urls: [] as string[] }));
vi.mock('../../lib/safeFetch', () => ({
    safeFetch: async (url: string) => {
        fetched.urls.push(url);
        const text = fetched.files.get(url);
        return text === undefined ? new Response('not found', { status: 404 }) : new Response(text, { status: 200 });
    },
}));

const VALID_YAML = `
apiVersion: ubichill.com/v1alpha1
kind: World
metadata:
  name: test-world
  version: 1.2.3
  author:
    name: Alice
spec:
  displayName: テストワールド
  description: 説明
  capacity:
    default: 8
    max: 16
  initialEntities: []
`;

describe('sendsRegistryToken', () => {
    it('GitHub 本体のホストにだけトークンを送る', () => {
        expect(sendsRegistryToken('https://raw.githubusercontent.com/o/r/main/w.yaml')).toBe(true);
        expect(sendsRegistryToken('https://api.github.com/repos/o/r/contents/w.yaml')).toBe(true);
    });

    it('名前に github を含むだけのホストやパスには送らない', () => {
        for (const url of [
            'https://attacker.example/github.yaml',
            'https://github.attacker.example/w.yaml',
            'https://raw.githubusercontent.com.attacker.example/w.yaml',
            'https://attacker.example/?u=raw.githubusercontent.com',
            'https://raw.githubusercontent.com@attacker.example/w.yaml',
            'http://raw.githubusercontent.com/o/r/main/w.yaml',
            'not a url',
        ]) {
            expect(sendsRegistryToken(url), url).toBe(false);
        }
    });
});

describe('resolveWorld（GitHub の blob の URL）', () => {
    it('YAML は raw の URL から読み、素材も raw の URL の隣を指す。ワールドの URL は貼られたまま', async () => {
        const blob = 'https://github.com/o/r/blob/main/worlds/w.yaml';
        const raw = 'https://raw.githubusercontent.com/o/r/main/worlds/w.yaml';
        const integrity = 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=';
        fetched.files.set(
            raw,
            yaml.stringify({
                apiVersion: 'ubichill.com/v1alpha2',
                kind: 'World',
                metadata: { name: 'w', version: '1.0.0' },
                spec: { displayName: 'W', thumbnail: 'asset:thumbnail.png', assets: { 'thumbnail.png': integrity } },
            }),
        );
        const { resolved } = await resolveWorld(blob, { kind: WorldSourceKind.GitHub, url: blob });
        expect(fetched.urls).toContain(raw);
        expect(fetched.urls).not.toContain(blob);
        expect(resolved.url).toBe(blob);
        expect(resolved.thumbnail).toBe(
            'https://raw.githubusercontent.com/o/r/main/worlds/w.assets/thumbnail.png?v=47DEQpj8HBSa-_TI',
        );
    });
});

describe('normalizeWorldUrl', () => {
    it('共有 URL（/@handle/name）を、配信している YAML の URL にする（DB なしで、ほかのサーバーでもたどれる）', () => {
        const yamlUrl = 'https://h.example/api/v1/authors/youkan/worlds/my-world.yaml';
        expect(normalizeWorldUrl('https://h.example/@youkan/my-world')).toBe(yamlUrl);
        expect(normalizeWorldUrl('https://h.example/@youkan/my-world/')).toBe(yamlUrl);
        expect(normalizeWorldUrl('https://h.example/api/v1/authors/youkan/worlds/my-world')).toBe(yamlUrl);
        expect(normalizeWorldUrl(yamlUrl)).toBe(yamlUrl);
    });
    it('以前の内部 ID の形は /api/v1/worlds/:id にそろえる（自ホストなら ID で解決する）', () => {
        for (const old of [
            'https://h.example/world/abc',
            'https://h.example/api/v1/worlds/abc',
            'https://h.example/api/v1/worlds/abc/yaml',
            'https://h.example/api/v1/worlds/abc.yaml',
        ]) {
            expect(normalizeWorldUrl(old)).toBe('https://h.example/api/v1/worlds/abc');
        }
    });
    it('単一ワールドでない URL・ubichill 以外の URL・読めない形はそのまま', () => {
        expect(normalizeWorldUrl('https://h.example/api/v1/worlds')).toBe('https://h.example/api/v1/worlds');
        const raw = 'https://raw.githubusercontent.com/o/r/main/worlds/x.yaml';
        expect(normalizeWorldUrl(raw)).toBe(raw);
        expect(normalizeWorldUrl('https://h.example/world?url=x')).toBe('https://h.example/world?url=x');
        expect(normalizeWorldUrl('https://h.example/@Youkan/My_World')).toBe('https://h.example/@Youkan/My_World');
        expect(normalizeWorldUrl('not a url')).toBe('not a url');
    });
});

describe('lockUrlFor（mod ロックの兄弟 URL 導出）', () => {
    it('ubichill 本体も外部と同じ: .../worlds/:name.yaml → .../:name.lock.json', () => {
        expect(lockUrlFor('https://h.example/api/v1/authors/youkan/worlds/abc.yaml')).toBe(
            'https://h.example/api/v1/authors/youkan/worlds/abc.lock.json',
        );
    });
    it('YAML の URL でなければ兄弟は無い（以前の API 形の /lock は使わない。配り方は 1 つ）', () => {
        expect(lockUrlFor('https://h.example/api/v1/worlds/abc')).toBeNull();
    });
    it('直 YAML URL は拡張子を .lock.json に置換（GitHub raw 等）', () => {
        expect(lockUrlFor('https://raw.githubusercontent.com/o/r/main/worlds/x.yaml')).toBe(
            'https://raw.githubusercontent.com/o/r/main/worlds/x.lock.json',
        );
        expect(lockUrlFor('https://cdn.example/foo.yml')).toBe('https://cdn.example/foo.lock.json');
    });
    it('GitHub blob URL は raw 化してから兄弟 lock を解決できる', () => {
        const blob = 'https://github.com/o/r/blob/main/worlds/x.yaml';
        expect(lockUrlFor(toRawGitHubUrl(blob))).toBe('https://raw.githubusercontent.com/o/r/main/worlds/x.lock.json');
    });
    it('ワールド一覧や兄弟を導出できない URL は null（埋め込みフォールバックに委ねる）', () => {
        expect(lockUrlFor('https://h.example/api/v1/worlds')).toBeNull();
        expect(lockUrlFor('https://example.com/some/page')).toBeNull();
        expect(lockUrlFor('not a url')).toBeNull();
    });
});

describe('definitionToResolved / resolveWorldFromYaml', () => {
    const url = 'https://example.com/w.yaml';
    const source = { kind: WorldSourceKind.Url, url } as const;

    it('YAML を url/source 付きの ResolvedWorld に写像する', () => {
        const resolved = resolveWorldFromYaml(VALID_YAML, url, source);
        expect(resolved.url).toBe(url);
        expect(resolved.source).toEqual(source);
        expect(resolved.id).toBe('test-world');
        expect(resolved.version).toBe('1.2.3');
        expect(resolved.displayName).toBe('テストワールド');
        expect(resolved.authorName).toBe('Alice');
        expect(resolved.capacity).toEqual({ default: 8, max: 16 });
    });

    it('背景色だけ指定したenvironmentへ既定worldSizeを補完してsnapshot用データにする', () => {
        const yaml = VALID_YAML.replace('  capacity:', '  environment:\n    backgroundColor: "#123456"\n  capacity:');
        const resolved = resolveWorldFromYaml(yaml, url, source);
        expect(resolved.environment).toEqual({
            backgroundColor: '#123456',
            worldSize: { width: 2000, height: 1500 },
        });
    });

    it('extra.authorId を反映する', () => {
        const resolved = resolveWorldFromYaml(VALID_YAML, url, source, { authorId: 'user-1' });
        expect(resolved.authorId).toBe('user-1');
    });

    it('不正な定義は例外を投げる', () => {
        expect(() => definitionToResolved({ kind: 'World' }, url, source)).toThrow();
    });

    it('initialEntities の component 型と dependencies から mods を重複なく算出する', () => {
        const yaml = `
apiVersion: ubichill.com/v1alpha1
kind: World
metadata: { name: mod-world, version: 1.0.0 }
spec:
  displayName: mod
  dependencies:
    - { name: avatar, source: { type: url, url: "https://x/avatar" } }
  initialEntities:
    - id: a
      transform: { x: 0, y: 0 }
      components:
        - { type: "pen:tray" }
        - { type: "pen:pen" }
      children:
        - id: b
          transform: { x: 0, y: 0 }
          components:
            - { type: "video-player:screen" }
`;
        const resolved = resolveWorldFromYaml(yaml, url, source);
        expect(
            resolved.mods
                .map((m) => m.id)
                .slice()
                .sort(),
        ).toEqual(['avatar', 'pen', 'video-player']);
        // dependency 由来の avatar は version 宣言が無いので既定の 'latest'（常に最新を追う）になる
        expect(resolved.mods.find((m) => m.id === 'avatar')?.version).toBe('latest');
    });

    // 正規化(normalizeEntity)がフィールドを列挙して組み直していると、スキーマに増えた
    // Component の項目を黙って落としてしまう。実際に overlay がここで消え、YAML に書いても
    // HUD が画面固定にならないバグが出たので、代表的な省略可能フィールドを回帰テストで守る。
    it('Component の省略可能フィールド(id / transform 上書き / overlay)を正規化で落とさない', () => {
        const yaml = `
apiVersion: ubichill.com/v1alpha1
kind: World
metadata: { name: overlay-world, version: 1.0.0 }
spec:
  displayName: overlay
  initialEntities:
    - id: ship
      transform: { x: 0, y: 0 }
      components:
        - id: pad
          type: "mobile-controller:controller"
          overlay: bottom-left
          transform: { x: 24, y: 24, w: 240, h: 140 }
        - { type: "pen:tray", overlay: true }
        - { type: "video-player:screen", overlay: fill }
        - { type: "danmaku:wall" }
      children:
        - id: child
          transform: { x: 0, y: 0 }
          components:
            - { type: "pen:pen", overlay: top-right }
`;
        const [ship] = resolveWorldFromYaml(yaml, url, source).initialEntities;
        expect(ship.components[0].id).toBe('pad');
        expect(ship.components[0].overlay).toBe('bottom-left');
        expect(ship.components[0].transform).toMatchObject({ x: 24, y: 24, w: 240, h: 140 });
        expect(ship.components[1].overlay).toBe(true);
        expect(ship.components[2].overlay).toBe('fill');
        expect(ship.components[3].overlay).toBeUndefined();
        // 子 Entity も同じ正規化を再帰的に通るので、そこでも落ちないこと
        expect(ship.children[0].components[0].overlay).toBe('top-right');
    });
});

describe('sigUrlFor（署名の兄弟 URL 導出）', () => {
    it('lock と同じ規則で .sig.json / /sig を導出する', () => {
        expect(sigUrlFor('https://h.example/api/v1/worlds/abc.yaml')).toBe(
            'https://h.example/api/v1/worlds/abc.sig.json',
        );
        expect(sigUrlFor('https://raw.githubusercontent.com/o/r/main/worlds/x.yaml')).toBe(
            'https://raw.githubusercontent.com/o/r/main/worlds/x.sig.json',
        );
        expect(sigUrlFor('https://example.com/some/page')).toBeNull();
    });
});

function newSigningKey(): WorldSigningKey {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519');
    return {
        publicKey: publicKey.export({ format: 'jwk' }).x as string,
        sign: async (message) => sign(null, Buffer.from(message, 'utf8'), privateKey).toString('base64url'),
    };
}

describe('identifyWorld（配信経路を通した署名検証）', () => {
    const key = newSigningKey();

    /** 本体の配信を模す: definition は YAML、lock は JSON で送られ、受信側は生値をパースする。 */
    const overTheWire = (definition: unknown, lock: unknown) => ({
        definition: yaml.parse(yaml.stringify(definition)) as unknown,
        lock: lock === undefined ? null : (JSON.parse(JSON.stringify(lock)) as unknown),
    });

    it('スキーマ適用済み definition（undefined の任意項目を含む）でも YAML 往復後に verified', async () => {
        const def = WorldDefinitionSchema.parse(yaml.parse(VALID_YAML));
        const withUndefined = { ...def, spec: { ...def.spec, thumbnail: undefined } };
        const lock = { lockVersion: 1, mods: {} };
        const sig = await signWorld({ definition: withUndefined, lock }, key, nodeWorldCrypto, {
            author: 'alice@example.com',
        });
        const identity = await identifyWorld(overTheWire(withUndefined, lock), sig, 'https://h.example/x');
        expect(identity).toMatchObject({ status: 'verified', worldId: worldIdOf(key.publicKey, 'test-world') });
    });

    it('lock 無しワールドは 404（null）同士で一致する', async () => {
        const def = yaml.parse(VALID_YAML) as unknown;
        const sig = await signWorld({ definition: def, lock: null }, key, nodeWorldCrypto, {
            author: 'alice@example.com',
        });
        await expect(identifyWorld(overTheWire(def, undefined), sig, 'u')).resolves.toMatchObject({
            status: 'verified',
        });
    });

    it('配信元が lock を差し替えたら throw（解決を拒否する）', async () => {
        const def = yaml.parse(VALID_YAML) as unknown;
        const sig = await signWorld({ definition: def, lock: null }, key, nodeWorldCrypto, {
            author: 'alice@example.com',
        });
        const evilLock = { lockVersion: 1, mods: { pen: { id: 'pen', version: '9.9.9' } } };
        await expect(identifyWorld(overTheWire(def, evilLock), sig, 'u')).rejects.toThrow(/content-mismatch/);
    });

    it('署名が取れなければ unsigned で通す', async () => {
        const def = yaml.parse(VALID_YAML) as unknown;
        await expect(identifyWorld({ definition: def, lock: null }, undefined, 'u')).resolves.toMatchObject({
            status: 'unsigned',
        });
    });
});

describe('confirmedAuthorName（外部ワールドの作者名）', () => {
    const HASH = `sha256-${'A'.repeat(43)}=`;
    const names = async (author: string) => (author === 'youkan@ubichill.com' ? 'ようかん' : undefined);

    it('作者アカウントを確認できたら、そのアカウントの表示名', async () => {
        const identity = {
            status: 'verified' as const,
            worldId: 'acct:youkan@ubichill.com/w',
            publicKey: 'A'.repeat(43),
            contentHash: HASH,
            author: 'youkan@ubichill.com',
        };
        expect(await confirmedAuthorName(identity, names)).toBe('ようかん');
    });

    it('鍵だけの署名・署名なし・引けない・失敗は作者名を出さない（自己申告に戻さない）', async () => {
        const keyOnly = { status: 'verified' as const, worldId: 'w', publicKey: 'A'.repeat(43), contentHash: HASH };
        expect(await confirmedAuthorName(keyOnly, names)).toBeUndefined();
        expect(await confirmedAuthorName({ status: 'unsigned', contentHash: HASH }, names)).toBeUndefined();
        const unknown = { ...keyOnly, author: 'nobody@ubichill.com' };
        expect(await confirmedAuthorName(unknown, names)).toBeUndefined();
        expect(await confirmedAuthorName(unknown, () => Promise.reject(new Error('down')))).toBeUndefined();
    });
});

describe('worldRefOf（貼り付けられた共有の文字列）', () => {
    const pages = 'https://ieyoukan.github.io/ubichill-worlds/worlds/chillwa.yaml';

    it('共有ページ /world?url= からは中のワールドの URL を取り出す（どのサーバーの共有ページでも）', () => {
        expect(worldRefOf(`https://ubichill.com/world?url=${encodeURIComponent(pages)}`)).toBe(pages);
        expect(worldRefOf(`https://other.example/world/?url=${encodeURIComponent(pages)}`)).toBe(pages);
        // 共有ページが共有ページを包んでいても、中までたどる
        const twice = `https://a.example/world?url=${encodeURIComponent(`https://ubichill.com/world?url=${encodeURIComponent(pages)}`)}`;
        expect(worldRefOf(twice)).toBe(pages);
    });

    it('@handle/name は前後の空白・先頭の / があっても読む（大文字は小文字に）', () => {
        expect(worldRefOf('  @youkan/chillwa ')).toBe('@youkan/chillwa');
        expect(worldRefOf('/@Youkan/chillwa/')).toBe('@youkan/chillwa');
    });

    it('https:// を省いた URL は補い、/@handle/name の URL はそのまま（normalizeWorldUrl が読む）', () => {
        expect(worldRefOf('ubichill.com/@youkan/chillwa')).toBe('https://ubichill.com/@youkan/chillwa');
        expect(normalizeWorldUrl(worldRefOf('ubichill.com/@youkan/chillwa'))).toBe(
            'https://ubichill.com/api/v1/authors/youkan/worlds/chillwa.yaml',
        );
    });

    it('それ以外（ワールドの URL・内部 ID・url の無い /world）は変えない', () => {
        expect(worldRefOf(pages)).toBe(pages);
        expect(worldRefOf('default')).toBe('default');
        expect(worldRefOf('https://ubichill.com/world?x=1')).toBe('https://ubichill.com/world?x=1');
        expect(worldRefOf('@youkan')).toBe('@youkan');
    });
});
