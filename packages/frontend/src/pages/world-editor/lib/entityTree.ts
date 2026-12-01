import { type DataFieldsLike, type InitialEntity, LIMITS, remapRefs } from '@ubichill/shared';
import { WORLD_NAME_MAX_LENGTH as ENTITY_ID_MAX_LENGTH, toWorldName } from '../../../lib/worlds/worldName';

/** Component 型 → その dataFields（参照フィールドを見分けるのに使う）。mod の取得前は undefined。 */
export type RefFieldsOf = (componentType: string) => DataFieldsLike | undefined;

/** ルートからの index 列で Entity を指す path 型。例: [0] / [0, 2] */
export type EntityPath = number[];

export function getEntityAt(entities: InitialEntity[], path: EntityPath): InitialEntity | null {
    if (path.length === 0) return null;
    const [head, ...rest] = path;
    const node = entities[head];
    if (!node) return null;
    if (rest.length === 0) return node;
    return getEntityAt(node.children ?? [], rest);
}

/** id の Entity の場所。子孫まで探し、無ければ null。 */
export function findEntityPath(entities: readonly InitialEntity[], id: string): EntityPath | null {
    return entities.reduce<EntityPath | null>((found, entity, index) => {
        if (found) return found;
        if (entity.id === id) return [index];
        const child = findEntityPath(entity.children, id);
        return child ? [index, ...child] : null;
    }, null);
}

export function updateEntityAt(
    entities: InitialEntity[],
    path: EntityPath,
    updater: (e: InitialEntity) => InitialEntity,
): InitialEntity[] {
    if (path.length === 0) return entities;
    const [head, ...rest] = path;
    return entities.map((e, i) => {
        if (i !== head) return e;
        if (rest.length === 0) return updater(e);
        return { ...e, children: updateEntityAt(e.children ?? [], rest, updater) };
    });
}

export function deleteEntityAt(entities: InitialEntity[], path: EntityPath): InitialEntity[] {
    if (path.length === 0) return entities;
    const [head, ...rest] = path;
    if (rest.length === 0) return entities.filter((_, i) => i !== head);
    return entities.map((e, i) => (i === head ? { ...e, children: deleteEntityAt(e.children ?? [], rest) } : e));
}

/** parentPath が null ならルート末尾に追加。指定があればその子の末尾に追加する。 */
export function insertEntity(
    entities: InitialEntity[],
    parentPath: EntityPath | null,
    newEntity: InitialEntity,
): InitialEntity[] {
    if (!parentPath) return [...entities, newEntity];
    return updateEntityAt(entities, parentPath, (p) => ({ ...p, children: [...(p.children ?? []), newEntity] }));
}

/**
 * 既存の entity (siblingPath) の直後に新 entity を挿入する。
 * 複製操作 (Cmd+D) で「自分のすぐ下に出現」する自然な挙動を実現するため。
 */
export function insertEntityAfter(
    entities: InitialEntity[],
    siblingPath: EntityPath,
    newEntity: InitialEntity,
): InitialEntity[] {
    if (siblingPath.length === 0) return [...entities, newEntity];
    if (siblingPath.length === 1) {
        const idx = siblingPath[0];
        return [...entities.slice(0, idx + 1), newEntity, ...entities.slice(idx + 1)];
    }
    const parentPath = siblingPath.slice(0, -1);
    const idx = siblingPath[siblingPath.length - 1];
    return updateEntityAt(entities, parentPath, (p) => {
        const kids = p.children ?? [];
        return { ...p, children: [...kids.slice(0, idx + 1), newEntity, ...kids.slice(idx + 1)] };
    });
}

/** path 中で `oldIndex` 番目の Entity が削除されたとき、削除後の path を返す (関連しないなら null)。 */
export function adjustPathAfterDelete(targetPath: EntityPath | null, deletedPath: EntityPath): EntityPath | null {
    if (!targetPath) return null;
    // 削除 path が target の祖先 or 同一なら null
    if (deletedPath.length <= targetPath.length) {
        const ancestor = targetPath.slice(0, deletedPath.length - 1);
        const head = deletedPath.slice(0, -1);
        if (ancestor.every((v, i) => v === head[i])) {
            const lastDeleted = deletedPath[deletedPath.length - 1];
            const targetAtSameLevel = targetPath[deletedPath.length - 1];
            if (targetAtSameLevel === lastDeleted) return null;
            if (targetAtSameLevel > lastDeleted) {
                return [
                    ...targetPath.slice(0, deletedPath.length - 1),
                    targetAtSameLevel - 1,
                    ...targetPath.slice(deletedPath.length),
                ];
            }
        }
    }
    return targetPath;
}

/** ルート Entity の最大 z 値 + 1。 */
export function nextRootZ(entities: InitialEntity[]): number {
    return entities.reduce((m, e) => Math.max(m, e.transform.z ?? 0), 0) + 1;
}

/** kebab-case 衝突を避けて新 entity id を採番する。 */
export function buildUniqueEntityId(seed: string, taken: Iterable<string>): string {
    const base = seed.replace(/[^a-z0-9-]/gi, '-').toLowerCase() || 'entity';
    const used = new Set<string>(taken);
    if (!used.has(base)) return base;
    let n = 2;
    while (used.has(`${base}-${n}`)) n += 1;
    return `${base}-${n}`;
}

/**
 * 改名の入力を Entity の id（kebab-case・50 文字まで）にそろえ、重なれば末尾の数字を進める。
 *   "Player"   → "player"
 *   "hoge"     + ["hoge"]         → "hoge2"
 *   "hoge2"    + ["hoge2"]        → "hoge3"
 *   "hoge"     + ["hoge","hoge2"] → "hoge3"
 * 使える文字が残らなければ null（改名しない）。
 *
 * `buildUniqueEntityId` (`hoge-2` 形式) は新しく作る Entity の採番向けで、ユーザーの改名とは別。
 */
export function toRenamedEntityId(input: string, taken: Iterable<string>): string | null {
    const desired = toWorldName(input).replace(/^-+|-+$/g, '');
    if (!desired) return null;
    const used = new Set<string>(taken);
    if (!used.has(desired)) return desired;
    // 長い数字列を Number にすると指数表記になるので、進める数字は末尾 6 桁まで
    const m = desired.match(/^(.+?)(\d{1,6})$/);
    const base = m ? m[1] : desired;
    const withSuffix = (n: number) => `${base.slice(0, ENTITY_ID_MAX_LENGTH - String(n).length)}${n}`;
    const pick = (n: number): string => (used.has(withSuffix(n)) ? pick(n + 1) : withSuffix(n));
    return pick(m ? Number(m[2]) + 1 : 2);
}

/**
 * ツリーの全 Component の参照フィールドを `renames`（古い id → 新しい id）で付け替える。
 * `fieldsOf` が知らない型（mod の取得前）の Component は、どれが参照か分からないので触らない。
 */
export function remapEntityRefs(
    entities: InitialEntity[],
    renames: ReadonlyMap<string, string>,
    fieldsOf: RefFieldsOf,
): InitialEntity[] {
    if (renames.size === 0) return entities;
    return entities.map((e) => ({
        ...e,
        components: e.components.map((c) => {
            const data = remapRefs(fieldsOf(c.type), c.data, renames);
            return data === c.data ? c : { ...c, data: { ...data } };
        }),
        ...(e.prefab
            ? {
                  prefab: {
                      ...e.prefab,
                      entityIds: Object.fromEntries(
                          Object.entries(e.prefab.entityIds).map(([local, global]) => [
                              local,
                              renames.get(global) ?? global,
                          ]),
                      ),
                  },
              }
            : {}),
        children: remapEntityRefs(e.children ?? [], renames, fieldsOf),
    }));
}

/**
 * path の Entity の id を変え、ツリー中のその Entity への参照も新しい id に付け替える。
 * `newId` は呼び出し側で一意にしておく。
 */
export function renameEntity(
    entities: InitialEntity[],
    path: EntityPath,
    newId: string,
    fieldsOf: RefFieldsOf,
): InitialEntity[] {
    const self = getEntityAt(entities, path);
    if (!self || self.id === newId) return entities;
    const renamed = updateEntityAt(entities, path, (e) => ({ ...e, id: newId }));
    return remapEntityRefs(renamed, new Map([[self.id, newId]]), fieldsOf);
}

/** id の Entity の id を変える（使われていれば番号を付け、参照も付け替える）。その id の Entity が無ければ変えない。 */
export function renameEntityById(
    entities: InitialEntity[],
    id: string,
    input: string,
    fieldsOf: RefFieldsOf,
): InitialEntity[] {
    const path = findEntityPath(entities, id);
    const newId = toRenamedEntityId(
        input,
        collectEntityIds(entities).filter((taken) => taken !== id),
    );
    return path && newId ? renameEntity(entities, path, newId, fieldsOf) : entities;
}

/** id の Entity の表示名を変える（空なら外して id を出す）。その id の Entity が無ければ変えない。 */
export function setEntityName(entities: InitialEntity[], id: string, input: string): InitialEntity[] {
    const path = findEntityPath(entities, id);
    const name = input.trim().slice(0, LIMITS.MAX_ENTITY_NAME_LENGTH);
    return path
        ? updateEntityAt(entities, path, ({ name: _old, ...rest }) => (name ? { ...rest, name } : rest))
        : entities;
}

/** 隠す・見せるを切り替える。見せるときは visible を書かない（YAML に既定値を増やさない）。 */
export const toggledVisibility = ({ visible, ...rest }: InitialEntity): InitialEntity =>
    visible === false ? rest : { ...rest, visible: false };

/**
 * Entity subtree をディープコピーし、自分と子孫全ての id を `taken` と衝突しないよう採番する。
 * children を含む全 entity が新 id を持つ (= 永続化したときに id 競合しない)。
 *
 * 採番は `${base}-copy` を seed にして `buildUniqueEntityId` で kebab-uniqueness を取る。
 * これで「再帰」中の中間 id も taken に積み増しながら一意性を保証する。
 *
 * subtree の中を指す参照はコピーの中の新しい id に付け替える（コピーの部品どうしで配線が閉じる）。
 * subtree の外を指す参照はそのまま元の Entity を指す。
 */
export function cloneEntitySubtree(
    entity: InitialEntity,
    taken: Iterable<string>,
    fieldsOf: RefFieldsOf = () => undefined,
): InitialEntity {
    const used = new Set<string>(taken);
    const renames = new Map<string, string>();
    const cloneRecursive = (e: InitialEntity): InitialEntity => {
        const newId = buildUniqueEntityId(`${e.id}-copy`, used);
        used.add(newId);
        renames.set(e.id, newId);
        return {
            id: newId,
            transform: { ...e.transform },
            // id・overlay も残す。Component の id は Entity の中で一意であればよいので、複製先でもそのまま使える
            components: e.components.map((c) => ({
                ...c,
                data: structuredClone(c.data) as Record<string, unknown>,
                ...(c.transform ? { transform: { ...c.transform } } : {}),
            })),
            tags: [...e.tags],
            children: (e.children ?? []).map(cloneRecursive),
        };
    };
    const cloned = cloneRecursive(entity);
    return remapEntityRefs([cloned], renames, fieldsOf)[0] ?? cloned;
}

/** ツリー内の全 entity id を再帰収集する。 */
export function collectEntityIds(entities: InitialEntity[]): string[] {
    const out: string[] = [];
    const walk = (es: InitialEntity[]) => {
        for (const e of es) {
            out.push(e.id);
            if (e.children?.length) walk(e.children);
        }
    };
    walk(entities);
    return out;
}

export const pathKey = (p: EntityPath): string => p.join('-');

/** `ENTITY_DRAG_MIME` が運ぶ pathKey から、ドロップされた Entity の id を解決する。 */
export function resolveEntityIdByPathKey(entities: InitialEntity[], key: string): string | null {
    const path = key.split('-').map(Number);
    return getEntityAt(entities, path)?.id ?? null;
}

/** path が target または target の子孫であるか。 */
export function isDescendantOrSelf(path: EntityPath, target: EntityPath): boolean {
    if (path.length < target.length) return false;
    return target.every((v, i) => v === path[i]);
}

/** Entity を path から取り外し、newParentPath の末尾子として挿入。null なら root 末尾。 */
export function moveEntity(entities: InitialEntity[], from: EntityPath, to: EntityPath | null): InitialEntity[] {
    if (from.length === 0) return entities;
    if (to && isDescendantOrSelf(to, from)) return entities; // 自分の子孫には移動できない
    const node = getEntityAt(entities, from);
    if (!node) return entities;
    const removed = deleteEntityAt(entities, from);
    // from 削除によって to が指す位置が変わる可能性 → from の祖先・兄弟ケースを補正
    const adjustedTo = adjustPathAfterRemove(to, from);
    return insertEntity(removed, adjustedTo, node);
}

/** Stage 用 flat 表示エントリ: path + 絶対座標 + Entity 参照。 */
export interface FlatEntityNode {
    path: EntityPath;
    entity: InitialEntity;
    /** 親 origin を加算した絶対座標 */
    absX: number;
    absY: number;
    absZ: number;
}

/** ツリーを Stage 表示用に flatten する純関数。親基準の transform.x/y を絶対化する。 */
export function flattenForStage(entities: readonly InitialEntity[]): FlatEntityNode[] {
    const out: FlatEntityNode[] = [];
    const walk = (entity: InitialEntity, path: EntityPath, origin: { x: number; y: number; z: number }) => {
        const t = entity.transform;
        const absX = origin.x + t.x;
        const absY = origin.y + t.y;
        const absZ = origin.z + (t.z ?? 0);
        out.push({ path, entity, absX, absY, absZ });
        entity.children?.forEach((child, ci) => {
            walk(child, [...path, ci], { x: absX, y: absY, z: absZ });
        });
    };
    entities.forEach((e, i) => {
        walk(e, [i], { x: 0, y: 0, z: 0 });
    });
    return out;
}

/** 自分か祖先が隠れている（visible: false）Entity の path のキー。nodes は {@link flattenForStage} の並び（親が先）。 */
export function concealedPathKeys(nodes: readonly FlatEntityNode[]): Set<string> {
    return nodes.reduce((keys, { path, entity }) => {
        const parentHidden = path.length > 1 && keys.has(pathKey(path.slice(0, -1)));
        return entity.visible === false || parentHidden ? keys.add(pathKey(path)) : keys;
    }, new Set<string>());
}

/**
 * 自分か祖先が隠れている（visible: false）Entity の ID。木を直接たどるので、部品の無い Entity（プレハブの根・フォルダ）を挟んでも子孫まで隠す。
 */
export function concealedEntityIds(entities: readonly InitialEntity[], parentHidden = false): string[] {
    return entities.flatMap((entity) => {
        const hidden = parentHidden || entity.visible === false;
        return [...(hidden ? [entity.id] : []), ...concealedEntityIds(entity.children ?? [], hidden)];
    });
}

/** target path が from 削除後どう変わるかを計算する純関数。null なら影響なし。 */
function adjustPathAfterRemove(target: EntityPath | null, from: EntityPath): EntityPath | null {
    if (!target) return target;
    if (target.length < from.length) return target;
    const sameHead = from.slice(0, -1).every((v, i) => v === target[i]);
    if (!sameHead) return target;
    const sibIdx = from[from.length - 1];
    const targetAtLevel = target[from.length - 1];
    if (targetAtLevel < sibIdx) return target;
    if (targetAtLevel === sibIdx) return target; // target が from と同じ位置 (= from の子孫を移動先にできない、上で弾く)
    return [...target.slice(0, from.length - 1), targetAtLevel - 1, ...target.slice(from.length)];
}
