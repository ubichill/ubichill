/**
 * ワールド YAML に、実際に使う版と素材を書き込む。
 * - 依存: 'latest'（と省略）を lock が固定した版にする。'latest' は「いつ最新になるか」が分かりにくく、
 *   書いてあることと動きが食い違うので、エディタと同じく常に版を書く（版を変えるのは install・update を実行したときだけ）。
 * - ubichill の版（spec.requires.protocol）: 無ければ今の版で固定する。あれば変えない（上げるのは作者が決める）。
 * - 素材（spec.assets）と形式の版（apiVersion）: ファイルから決めたものに書き直す（{@link writeWorldAssetsYaml}）。
 * 人が書く YAML なので、書き換える所だけを元の文字列に差し込み、ほかの整形とコメントは変えない。
 * 差し込めない形（版の無い `source: {}` など）のときだけ、YAML として書き直す。
 */
import { lockedMods, type ModLock, PROTOCOL_VERSION } from '@ubichill/shared';
import yaml, { isMap, isScalar, isSeq, type Pair, type YAMLMap } from 'yaml';
import type { WorldAssetsUpdate } from './worldAssets.ts';

interface Edit {
    at: number;
    end: number;
    text: string;
}

/**
 * 書き換えた YAML。書き換える所が無ければ元の文字列をそのまま返す。
 * `versions` に書いた依存は、固定済みでもその版に書き換える（update で上げた版）。
 */
export function pinWorldYaml(
    raw: string,
    lock: ModLock,
    protocol: number = PROTOCOL_VERSION,
    versions: Readonly<Record<string, string>> = {},
): string {
    const doc = yaml.parseDocument(raw);
    const spec = doc.get('spec');
    if (!isMap(spec)) return raw;
    const entries = lockedMods(lock);
    const dependencies = spec.get('dependencies');
    const items = isSeq(dependencies) ? dependencies.items : [];

    const pins = items.flatMap((item, index) => {
        if (!isMap(item)) return [];
        const name = item.get('name');
        const node = item.getIn(['source', 'version'], true);
        const version = isScalar(node) ? node.value : undefined;
        const unpinned = version === undefined || version === 'latest';
        const pinned =
            typeof name !== 'string' ? undefined : (versions[name] ?? (unpinned ? entries[name]?.version : undefined));
        if (!pinned || pinned === version) return [];
        return [{ index, pinned, node: isScalar(node) && node.range ? node : undefined }];
    });
    const requiresEdit = spec.has('requires') ? null : insertRequires(raw, spec, protocol);
    const textEdits = pins.every((pin) => pin.node) && requiresEdit !== undefined;

    if (pins.length === 0 && requiresEdit === null) return raw;
    if (textEdits) {
        const edits: Edit[] = [
            ...pins.flatMap(({ node, pinned }) =>
                node?.range ? [{ at: node.range[0], end: node.range[1], text: pinned }] : [],
            ),
            ...(requiresEdit ? [requiresEdit] : []),
        ];
        return [...edits]
            .sort((a, b) => b.at - a.at)
            .reduce((text, e) => text.slice(0, e.at) + e.text + text.slice(e.end), raw);
    }
    for (const { index, pinned } of pins) doc.setIn(['spec', 'dependencies', index, 'source', 'version'], pinned);
    if (!spec.has('requires')) {
        const anchor = requiresAnchor(spec);
        const index = anchor ? spec.items.indexOf(anchor) + 1 : spec.items.length;
        spec.items.splice(index, 0, doc.createPair('requires', { protocol }) as (typeof spec.items)[number]);
    }
    return String(doc);
}

/** spec のキーのうち、最初に見つかったもの（このキーの後に足す） */
function anchorOf(spec: YAMLMap, keys: readonly string[]): Pair<unknown, unknown> | undefined {
    return keys
        .map((key) => spec.items.find((pair) => isScalar(pair.key) && pair.key.value === key))
        .find((pair): pair is Pair<unknown, unknown> => pair !== undefined);
}

/** requires を置く場所（このキーの後）。依存・定員・説明・表示名の順に探す。 */
const requiresAnchor = (spec: YAMLMap) => anchorOf(spec, ['dependencies', 'capacity', 'description', 'displayName']);

/** 読みやすい位置（依存の後など）に足す。null は足さなくてよい、undefined は差し込めない形。 */
function insertRequires(raw: string, spec: YAMLMap, protocol: number): Edit | null | undefined {
    const anchor = requiresAnchor(spec);
    const keyStart = isScalar(anchor?.key) ? anchor.key.range?.[0] : undefined;
    const valueEnd = (anchor?.value as { range?: [number, number, number] } | undefined)?.range?.[2];
    if (keyStart === undefined || valueEnd === undefined || spec.flow) return undefined;
    const indent = ' '.repeat(keyStart - lineStartOf(raw, keyStart));
    const block = `${indent}requires:\n${indent}  protocol: ${protocol}\n`;
    const at = lineEndOf(raw, valueEnd);
    return { at, end: at, text: raw[at - 1] === '\n' ? block : `\n${block}` };
}

/** spec.assets を置く場所（このキーの後）。スキーマの並び（表示名・説明・サムネイル・定員・環境）に合わせる */
const assetsAnchor = (spec: YAMLMap) =>
    anchorOf(spec, ['environment', 'capacity', 'thumbnail', 'description', 'displayName']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** 並びを問わず同じ素材か（`assets: {}` と、書いていないのは同じ） */
function sameAssets(current: unknown, next: Readonly<Record<string, string>>): boolean {
    const entries = isRecord(current) ? Object.entries(current) : current === undefined || current === null ? [] : null;
    if (entries === null) return false;
    return entries.length === Object.keys(next).length && entries.every(([path, value]) => next[path] === value);
}

const lineStartOf = (raw: string, pos: number): number => raw.lastIndexOf('\n', pos - 1) + 1;

/**
 * 値の終わり（node.range の 3 つ目）を含む行の、次の行の頭。値の終わりは次のキーの字下げの中を指すことがある
 * （値の末尾に深い字下げのコメントがあるとき）ので、そのときはその行の頭にする。
 */
function lineEndOf(raw: string, pos: number): number {
    const start = lineStartOf(raw, pos);
    if (raw.slice(start, pos).trim() === '') return start;
    const newline = raw.indexOf('\n', pos);
    return newline === -1 ? raw.length : newline + 1;
}

const valueEndOf = (pair: Pair<unknown, unknown>): number | undefined =>
    (pair.value as { range?: [number, number, number] } | null)?.range?.[2] ??
    (isScalar(pair.key) ? pair.key.range?.[2] : undefined);

/** `<字下げ>assets:` から始まる塊。中の字下げの幅は spec のキーの字下げにそろえる */
function renderAssets(assets: Readonly<Record<string, string>>, indent: string): string {
    const body = yaml.stringify({ assets: { ...assets } }, { indent: Math.max(1, indent.length), lineWidth: 0 });
    return body
        .trimEnd()
        .split('\n')
        .map((line) => `${indent}${line}`)
        .join('\n');
}

/** spec.assets の書き換え。null は書き換えなくてよい、undefined は差し込めない形 */
function assetsEdit(raw: string, spec: YAMLMap, assets: Readonly<Record<string, string>>): Edit | null | undefined {
    if (spec.flow) return undefined;
    const empty = Object.keys(assets).length === 0;
    const pair = spec.items.find((item) => isScalar(item.key) && item.key.value === 'assets');
    const target = pair ?? (empty ? undefined : assetsAnchor(spec));
    if (!target) return null;
    const keyStart = isScalar(target.key) ? target.key.range?.[0] : undefined;
    const valueEnd = valueEndOf(target);
    if (keyStart === undefined || valueEnd === undefined) return undefined;
    const start = lineStartOf(raw, keyStart);
    const indent = raw.slice(start, keyStart);
    if (indent.trim() !== '') return undefined;
    const end = lineEndOf(raw, valueEnd);
    const newline = raw[end - 1] === '\n';
    // 既にある spec.assets は、上のコメントを残して丸ごと書き直す（素材が無ければ消す）
    if (pair) return { at: start, end, text: empty ? '' : `${renderAssets(assets, indent)}${newline ? '\n' : ''}` };
    return { at: end, end, text: `${newline ? '' : '\n'}${renderAssets(assets, indent)}\n` };
}

/**
 * 素材のハッシュ（spec.assets）と形式の版（apiVersion）を書き込む。値が同じなら（並びが違っても）元の文字列を返す。
 * spec.assets は丸ごと書き直し（中のコメントは残らない）、上のコメントとほかの整形は残す。
 */
export function writeWorldAssetsYaml(raw: string, update: WorldAssetsUpdate): string {
    const doc = yaml.parseDocument(raw);
    const root = doc.contents;
    const spec = doc.get('spec');
    if (!isMap(root) || !isMap(spec)) return raw;
    const current = doc.toJS() as { apiVersion?: unknown; spec?: { assets?: unknown } };
    const apiChanged = update.apiVersion !== undefined && current.apiVersion !== update.apiVersion;
    const assetsChanged = !sameAssets(current.spec?.assets, update.assets);
    if (!apiChanged && !assetsChanged) return raw;

    const apiNode = root.get('apiVersion', true);
    const apiEdit =
        !apiChanged || update.apiVersion === undefined
            ? null
            : isScalar(apiNode) && apiNode.range
              ? { at: apiNode.range[0], end: apiNode.range[1], text: update.apiVersion }
              : undefined;
    const specEdit = assetsChanged ? assetsEdit(raw, spec, update.assets) : null;
    if (apiEdit !== undefined && specEdit !== undefined) {
        return [apiEdit, specEdit]
            .filter((edit): edit is Edit => edit !== null)
            .sort((a, b) => b.at - a.at)
            .reduce((text, e) => text.slice(0, e.at) + e.text + text.slice(e.end), raw);
    }
    // 差し込めない形（spec を { } で書いた・apiVersion が無いなど）は YAML として書き直す
    if (update.apiVersion !== undefined) doc.set('apiVersion', update.apiVersion);
    if (Object.keys(update.assets).length === 0) spec.delete('assets');
    else if (spec.has('assets')) spec.set('assets', doc.createNode({ ...update.assets }));
    else {
        const anchor = assetsAnchor(spec);
        const index = anchor ? spec.items.indexOf(anchor) + 1 : spec.items.length;
        spec.items.splice(index, 0, doc.createPair('assets', { ...update.assets }) as (typeof spec.items)[number]);
    }
    return String(doc);
}
