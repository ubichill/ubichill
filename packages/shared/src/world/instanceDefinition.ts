/**
 * ワールドから Go のインスタンスサーバーに渡す定義（`InstanceDefinition`）を作る純粋な変換。
 * backend（インスタンスの作成）・CLI（`ubichill world build`）・dev サーバーが同じ関数で作るので、
 * どこで動かしても Go が受け取る初期状態は同じになる。
 */
import {
    type AvailableComponent,
    type ComponentInstance,
    EMPTY_ENTITY_TYPE,
    type EntityTransform,
    type WorldEnvironmentData,
} from '../mod/entities';
import type { ModLock } from '../schemas/modLock.schema';
import type { EntityComponentDef, InitialEntity, ResolvedWorld } from '../schemas/world.schema';

/**
 * ワールドスナップショットペイロード（flat ComponentInstance 単位）。
 *
 * GameObject に複数 Component が載っている場合、各 Component を 1 つの flat ComponentInstance に展開して配信する。
 */
export interface WorldSnapshotPayload {
    entities: ComponentInstance[];
    availableComponents: AvailableComponent[];
    /** アクティブなmodIDのリスト */
    activeMods: string[];
    environment: WorldEnvironmentData;
    /** ワールドに焼かれた mod 完全性ロック（あれば）。ロード時の hash 照合に使う。 */
    lock?: ModLock;
    /** ワールドの provenance kind（local/github/...）。表示用。 */
    sourceKind?: string;
    /** 見えない Entity（GameObject）の ID。子も見えない。`core:switch` でインスタンスが切り替える */
    hiddenEntities?: string[];
}

/** Go の `PUT /realtime/v1/instances/{id}` と `--world` が受け取る定義（protocol/instance/openapi.json の InstanceDefinition）。 */
export interface InstanceDefinition {
    id: string;
    name: string;
    maxUsers: number;
    snapshot: WorldSnapshotPayload;
}

/**
 * Entity の transform を親の原点で絶対化し、省略を埋める。w/h の省略は 0（大きさを中身に任せる）。
 * 実行時（flattenGameObject）とエディタの描画・範囲計算が同じ値を使うように 1 か所にする。
 */
export function absoluteEntityTransform(
    t: InitialEntity['transform'],
    parentOrigin: { x: number; y: number; z: number },
): EntityTransform {
    return {
        x: parentOrigin.x + t.x,
        y: parentOrigin.y + t.y,
        z: parentOrigin.z + (t.z ?? 0),
        w: t.w ?? 0,
        h: t.h ?? 0,
        scale: t.scale ?? 1,
        rotation: t.rotation ?? 0,
    };
}

/** Component の transform 上書きを Entity の絶対 transform に当てる。x/y も相対ではなく絶対値で上書きする。 */
export function componentTransformOf(
    entity: EntityTransform,
    override: EntityComponentDef['transform'],
): EntityTransform {
    if (!override) return entity;
    return {
        x: override.x ?? entity.x,
        y: override.y ?? entity.y,
        z: override.z ?? entity.z,
        w: override.w ?? entity.w,
        h: override.h ?? entity.h,
        scale: override.scale ?? entity.scale,
        rotation: override.rotation ?? entity.rotation,
    };
}

/**
 * GameObject ツリーを 1 Component = 1 ComponentInstance に展開する純関数。
 * 子 Entity の transform.x/y は親基準の相対座標 → 親 origin を加算して絶対化する。
 * w/h は未指定 (undefined) なら 0 を入れて「サイズ未指定 = 自然サイズ尊重」を表す。
 *
 * Component を1つも持たない GameObject（座標だけのマーカー等）も、
 * `EMPTY_ENTITY_TYPE` を type に持つ ComponentInstance を1件発行することで
 * `Ubi.entity.query`/`get`・entityRef から参照できるようにする。
 */
export function flattenGameObject(
    gameObject: InitialEntity,
    parentOrigin: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 },
    parentEntityId?: string,
): ComponentInstance[] {
    const transform = absoluteEntityTransform(gameObject.transform, parentOrigin);
    const components = gameObject.components ?? [];
    const own: ComponentInstance[] =
        components.length === 0
            ? [
                  {
                      id: `${gameObject.id}::0`,
                      type: EMPTY_ENTITY_TYPE,
                      entityId: gameObject.id,
                      parentEntityId,
                      ownerId: null,
                      lockedBy: null,
                      transform,
                      data: {},
                  },
              ]
            : components.map((c, i) => ({
                  // 永続 id (c.id) があればそれを使い、並べ替え・挿入・削除をしても他
                  // Component の flat id が変わらないようにする。省略時 (旧データ) は
                  // 従来通り index フォールバックにする。
                  id: `${gameObject.id}::${c.id ?? i}`,
                  type: c.type,
                  entityId: gameObject.id,
                  parentEntityId,
                  ownerId: null,
                  lockedBy: null,
                  overlay: c.overlay,
                  ...(c.parallax !== undefined ? { parallax: c.parallax } : {}),
                  transform: componentTransformOf(transform, c.transform),
                  data: c.data ?? {},
              }));
    const fromChildren = (gameObject.children ?? []).flatMap((child) =>
        flattenGameObject(child, transform, gameObject.id),
    );
    return [...own, ...fromChildren];
}

/** 最初から見えない Entity（`visible: false`）の ID。子の分はクライアントが親から辿る。 */
export function initiallyHiddenEntities(entities: readonly InitialEntity[]): string[] {
    return entities.flatMap((entity) => [
        ...(entity.visible === false ? [entity.id] : []),
        ...initiallyHiddenEntities(entity.children ?? []),
    ]);
}

/** 定義を作るのに要るワールドの部分（ResolvedWorld から取る）。 */
export type InstanceWorld = Pick<
    ResolvedWorld,
    'displayName' | 'initialEntities' | 'dependencies' | 'environment' | 'lock' | 'source'
>;

/**
 * ワールドから Go に渡す定義を作る。`id`・`maxUsers` は呼び出し側が決める
 * （backend は DB のインスタンス、CLI は引数。上限の検査は Go が行う）。
 */
export function toInstanceDefinition(
    world: InstanceWorld,
    options: { id: string; maxUsers: number },
): InstanceDefinition {
    const hidden = initiallyHiddenEntities(world.initialEntities);
    return {
        id: options.id,
        name: world.displayName,
        maxUsers: options.maxUsers,
        snapshot: {
            entities: world.initialEntities.flatMap((entity) => flattenGameObject(entity)),
            availableComponents: [],
            activeMods: world.dependencies?.map((dependency) => dependency.name) ?? [],
            environment: world.environment,
            lock: world.lock,
            sourceKind: world.source.kind,
            // 無ければ書かない（見えない Entity の無いワールドの定義を変えない）
            ...(hidden.length > 0 ? { hiddenEntities: hidden } : {}),
        },
    };
}
