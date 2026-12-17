import { CORE_COMPONENT_TYPES, isCoreComponentNamespace } from '@ubichill/core-components';
import { useHold, useSocket, useWorld, WorkerModHost } from '@ubichill/react';
import {
    type ComponentInstance,
    EMPTY_ENTITY_TYPE,
    OVERLAY_BACKDROP,
    OVERLAY_FILL,
    RoomPortalDataSchema,
    resolveOverlayMode,
} from '@ubichill/shared';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { useReducedMotion } from '@/lib/settings/motionSetting';
import { css } from '@/styled-system/css';
import { Z_INDEX } from '@/styles/layers';
import { CoreImageSurface } from './CoreImageSurface';
import { CorePortal } from './CorePortal';
import { CoreRoomPortal } from './CoreRoomPortal';
import { CoreSpawnMarker } from './CoreSpawnMarker';
import { CoreTextSign } from './CoreTextSign';
import { CoreUiPanel } from './CoreUiPanel';
import { CoreVideoSurface } from './CoreVideoSurface';
import { useEditorPreview } from './editorPreview';
import { HeldEntityPositionRegistry } from './HeldEntityPositionRegistry';
import { readHeldOffset } from './heldOffset';
import { useModRegistry } from './ModRegistryContext';
import { parallaxShift } from './parallax';
import { FeedIcon, RemixIcon, SwitchIcon, WarpIcon } from './partIcons';
import { ScriptBadge } from './ScriptBadge';

interface EntityRendererProps {
    entityId: string;
}

/** 見えない Entity の描き方。部屋では隠し（mod の Worker は止めない）、エディタでは薄く描く。 */
type Concealment = 'hide' | 'dim' | null;

/** 本体の部品の描画。この版が知らない core:* は描かない。 */
function corePart(entity: ComponentInstance): React.ReactNode {
    switch (entity.type) {
        case CORE_COMPONENT_TYPES.video:
            return <CoreVideoSurface entity={entity} />;
        case CORE_COMPONENT_TYPES.ui:
            return <CoreUiPanel entity={entity} />;
        case CORE_COMPONENT_TYPES.image:
            return <CoreImageSurface entity={entity} />;
        case CORE_COMPONENT_TYPES.text:
            return <CoreTextSign entity={entity} />;
        case CORE_COMPONENT_TYPES.portal: {
            // 部屋で利用者が置いたもの（インスタンスが作る。行き先は部屋）と、ワールドに置いたもの（行き先はワールド）
            const room = RoomPortalDataSchema.safeParse(entity.data);
            return room.success ? <CoreRoomPortal entity={entity} data={room.data} /> : <CorePortal entity={entity} />;
        }
        // ワープ・スイッチは自分では描かず、同じ Entity のボタンにした UI で動く。エディタでだけ名札を出す
        case CORE_COMPONENT_TYPES.warp:
            return <ScriptBadge entity={entity} label="ワープ" icon={<WarpIcon size={12} />} />;
        case CORE_COMPONENT_TYPES.switch:
            return <ScriptBadge entity={entity} label="スイッチ" icon={<SwitchIcon size={12} />} />;
        case CORE_COMPONENT_TYPES.remix:
            return <ScriptBadge entity={entity} label="リミックス" icon={<RemixIcon size={12} />} />;
        case CORE_COMPONENT_TYPES.spawn:
            return <CoreSpawnMarker entity={entity} />;
        case CORE_COMPONENT_TYPES.feed:
            // データの部品は描かない。エディタでだけ、どの Entity に付いているかの名札を出す
            return <ScriptBadge entity={entity} label="フィード" icon={<FeedIcon size={12} />} />;
        default:
            return null;
    }
}

/** ワールドのスクロール量。overlay(画面座標) と world 座標の変換に使う。 */
function readWorldScroll(): { x: number; y: number } {
    const el = document.querySelector('[data-scroll-world]') as HTMLElement | null;
    return { x: el?.scrollLeft ?? 0, y: el?.scrollTop ?? 0 };
}

/**
 * Worker mod エンティティ用ホスト。
 *
 * 通常: useSocket を購読しないことでカーソル移動などの再レンダーを避ける。
 *
 * 「持っている」状態のとき:
 *  - 自分が持っている: pointermove を直接 listen して div.style を更新（React 再レンダーなし）
 *  - 他ユーザーが持っている: HeldEntityPositionRegistry から通知を受けて div.style を更新
 *
 * いずれも既存の WorkerModHost (= Worker プロセス) はそのまま使うため、
 * 新しい Worker は起動しない。DOM ノードの position を変えるだけ。
 */
export const EntityRenderer: React.FC<EntityRendererProps> = ({ entityId }) => {
    const { entities, hiddenEntities } = useWorld();
    const { modMap, loadMod } = useModRegistry();
    const editing = useEditorPreview();
    const reduced = useReducedMotion();

    const entity = entities.get(entityId);
    const entityType = entity?.type;
    const mod = entityType ? modMap.get(entityType) : undefined;

    // avoid starting network loads during render — schedule via effect
    useEffect(() => {
        // EMPTY_ENTITY_TYPE と core:*（この版が知らないものも）は Worker を持たないので mod として読み込まない。
        if (entityType && entityType !== EMPTY_ENTITY_TYPE && !isCoreComponentNamespace(entityType) && !mod)
            loadMod(entityType);
    }, [mod, entityType, loadMod]);

    if (!entity) return null;
    const concealment: Concealment =
        entity.entityId && hiddenEntities.has(entity.entityId) ? (editing ? 'dim' : 'hide') : null;
    // 視差はワールドの Entity だけ。エディタで編集中は消す（選択の枠と見た目をそろえる）
    const shift =
        resolveOverlayMode(entity.overlay) === null ? parallaxShift(entity.parallax, reduced || editing) : null;
    if (isCoreComponentNamespace(entity.type)) {
        if (concealment === 'hide') return null;
        const part = corePart(entity);
        const shown = concealment === 'dim' ? <div className={dimmed}>{part}</div> : part;
        // 部品は自分で位置を決めるので、ワールドと同じ大きさの箱ごとずらす。transform が重なりの文脈を作るので z を箱に移す
        return shift ? (
            <div className={parallaxClip}>
                <div className={parallaxBox} style={{ transform: shift, zIndex: entity.transform.z || undefined }}>
                    {shown}
                </div>
            </div>
        ) : (
            shown
        );
    }
    if (!mod) return null;
    // singleton は WorldStage 側で起動するためここではスキップ
    if (mod.singleton) return null;

    return <EntityRendererInner entityId={entityId} concealment={concealment} shift={shift} />;
};

const dimmed = css({ opacity: 0.35 });
const parallaxBox = css({ position: 'absolute', inset: 0, pointerEvents: 'none' });
/**
 * 視差でずらした箱を、ワールドの大きさで切る（ずらさない箱）。切らないと、ずらした分がスクロールできる範囲に数えられ、
 * スクロールするほど範囲が伸びる（視差 0 なら際限なく）。clip は重なりの文脈を作らないので、中の z はワールドの中で効く。
 */
const parallaxClip = css({ position: 'absolute', inset: 0, overflow: 'clip', pointerEvents: 'none' });

/**
 * Inner コンポーネント: エンティティが存在することが確定してから
 * held 状態のフックを呼ぶ（Rules of Hooks 対応）。
 */
const EntityRendererInner: React.FC<EntityRendererProps & { concealment: Concealment; shift: string | null }> = ({
    entityId,
    concealment,
    shift,
}) => {
    const { entities } = useWorld();
    const { modMap } = useModRegistry();
    const { held, heldRef } = useHold();
    const { currentUser, users } = useSocket();
    const divRef = useRef<HTMLDivElement>(null);

    // hook の呼び出し順序を Rules of Hooks に揃えるため、null guard は最後に行う。
    // 途中の値は entity/mod が無くてもデフォルトを保つように書く。
    const entity = entities.get(entityId);
    const mod = entity ? modMap.get(entity.type) : null;
    // overlay Entity は transform が画面座標。掴み追従の座標変換で分岐に使う。
    const isOverlayEntity = resolveOverlayMode(entity?.overlay) !== null;

    // 自分が持っているか
    const isHeldByMe = !!entity && held?.entityId === entityId;
    // 他ユーザーが持っているか（lockedBy が自分以外 + data.isHeld が true）
    const isHeldByOther =
        !!entity &&
        !isHeldByMe &&
        entity.lockedBy !== null &&
        entity.lockedBy !== currentUser?.id &&
        (entity.data as Record<string, unknown>).isHeld === true;

    const holderId = isHeldByOther && entity ? entity.lockedBy : null;

    // ── 自分が持っているとき: pointermove で CSS 変数のみ更新 (zIndex などは wrapperStyle 経由で React 管理) ──
    // biome-ignore lint/correctness/useExhaustiveDependencies: entity の transform.x/y のみ追跡したい (entity 全体を入れると毎更新で再 subscribe)
    useEffect(() => {
        if (!isHeldByMe || !entity) return;
        const div = divRef.current;
        if (!div) return;
        const baseX = entity.transform.x;
        const baseY = entity.transform.y;

        const onMove = (e: PointerEvent) => {
            const h = heldRef.current;
            if (!h || h.entityId !== entityId) return;

            // overlay Entity の transform は画面座標なので、ワールド座標へ変換する
            // スクロール量を足してはいけない（足すとスクロール分ずれて指から離れる）。
            const scroll = isOverlayEntity ? { x: 0, y: 0 } : readWorldScroll();
            const targetX = e.clientX + scroll.x + h.offsetX;
            const targetY = e.clientY + scroll.y + h.offsetY;

            div.style.setProperty('--held-dx', `${targetX - baseX}px`);
            div.style.setProperty('--held-dy', `${targetY - baseY}px`);
        };

        // 初期位置を現在のマウス位置で即時セット
        const initOffsetX = held?.offsetX ?? -24;
        const initOffsetY = held?.offsetY ?? 0;
        const w = window as Window & { _lastMouseX?: number; _lastMouseY?: number };
        const initScroll = isOverlayEntity ? { x: 0, y: 0 } : readWorldScroll();
        const initialX = (w._lastMouseX ?? 0) + initScroll.x + initOffsetX;
        const initialY = (w._lastMouseY ?? 0) + initScroll.y + initOffsetY;

        div.style.setProperty('--held-dx', `${initialX - baseX}px`);
        div.style.setProperty('--held-dy', `${initialY - baseY}px`);

        window.addEventListener('pointermove', onMove);
        return () => {
            window.removeEventListener('pointermove', onMove);
            // CSS 変数だけクリア。zIndex / pointerEvents は wrapperStyle が React 経由で復元する
            div.style.removeProperty('--held-dx');
            div.style.removeProperty('--held-dy');
        };
    }, [
        isHeldByMe,
        entityId,
        held?.offsetX,
        held?.offsetY,
        heldRef,
        entity?.transform.x,
        entity?.transform.y,
        isOverlayEntity,
    ]);

    // ── 他ユーザーが持っているとき: HeldEntityPositionRegistry で CSS 変数のみ更新 ──
    // biome-ignore lint/correctness/useExhaustiveDependencies: users / entity 全体は初期参照だけ。subscribe 後は registry が逐次更新するので deps では transform.x/y のみ追跡する
    useEffect(() => {
        if (!isHeldByOther || !holderId || !entity) return;
        const div = divRef.current;
        if (!div) return;
        const baseX = entity.transform.x;
        const baseY = entity.transform.y;

        // 初期位置: 既知のユーザー座標 + entity.data.heldOffset (grip 固有のオフセット) から計算。
        // CursorLayer の notify と同じ共通ヘルパ readHeldOffset で読み、リモート表示のズレを防ぐ。
        const holderUser = users.get(holderId);
        if (holderUser) {
            const offset = readHeldOffset(entity);
            const targetX = holderUser.position.x + offset.x;
            const targetY = holderUser.position.y + offset.y;
            div.style.setProperty('--held-dx', `${targetX - baseX}px`);
            div.style.setProperty('--held-dy', `${targetY - baseY}px`);
        }

        // Registry に登録: cursor:moved で座標が更新されるたびに呼ばれる。
        // 座標はワールド系で届くため、overlay Entity では自分のスクロール量を引いて画面座標へ直す
        // (相手のビューポート/スクロールは分からないので、あくまで自分の画面での近似表示)。
        const unsub = HeldEntityPositionRegistry.subscribe(entityId, (worldX, worldY) => {
            const scroll = isOverlayEntity ? readWorldScroll() : { x: 0, y: 0 };
            div.style.setProperty('--held-dx', `${worldX - scroll.x - baseX}px`);
            div.style.setProperty('--held-dy', `${worldY - scroll.y - baseY}px`);
        });

        return () => {
            unsub();
            // CSS 変数だけクリア。zIndex / opacity / transition は wrapperStyle が React 経由で復元する
            div.style.removeProperty('--held-dx');
            div.style.removeProperty('--held-dy');
        };
    }, [isHeldByOther, holderId, entityId, entity?.transform.x, entity?.transform.y, isOverlayEntity]); // users は意図的に除外（初期値のみ使用）

    // null guard はすべての hook 呼び出しの後
    if (!entity || !mod) return null;

    // ── スタイル計算 ──────────────────────────────────────────────────────
    const isCanvas = (mod.canvasTargets?.length ?? 0) > 0;
    const { x, y, z, w, h, scale, rotation } = entity.transform;

    // hold 状態を wrapperStyle に直接反映する。命令的に div.style.zIndex を書き換えると、
    // React が「前回 render と同じ値だから何もしない」と判断してリリース時に元の値が
    // 復元されないバグ (zIndex が style から消える) が出るため、すべて React 管理下に置く。
    // CSS 変数 (--held-dx/dy) のみ pointermove で imperative に更新する (60fps の都合)。
    const heldZ = isHeldByMe || isHeldByOther ? Z_INDEX.HELD_ENTITY : (z ?? 0) || undefined;
    // overlay Entity は x/y を「基準の角からの距離」として解釈する。画面サイズを前提にした
    // 絶対座標にしないことで、縦/横/タブレットいずれのビューポートでも画面内に収まる。
    const overlayMode = resolveOverlayMode(entity.overlay);
    // overlay: 'fill' は画面全体を覆う HUD レイヤー。1つの Component で「左下にスティック・
    // 右下にボタン」のように画面の複数箇所へ配置できる（mod 側が自前の絶対配置で置く）。
    // transform の x/y/w/h は使わない（Component の w/h は Entity 側を継承してしまうため、
    // サイズの有無から暗黙に判定するのではなく明示指定にしている）。
    const isFullScreenOverlay = overlayMode === OVERLAY_FILL || overlayMode === OVERLAY_BACKDROP;
    const overlayAnchor = isFullScreenOverlay ? null : overlayMode;
    const anchorX = overlayAnchor?.endsWith('right') ? { right: x } : { left: x };
    const anchorY = overlayAnchor?.startsWith('bottom') ? { bottom: y } : { top: y };
    const wrapperStyle: React.CSSProperties = isCanvas
        ? { position: 'absolute', inset: 0, zIndex: heldZ, pointerEvents: 'none' }
        : isFullScreenOverlay
          ? { position: 'absolute', inset: 0, zIndex: heldZ, pointerEvents: 'none' }
          : {
                position: 'absolute',
                ...anchorX,
                ...anchorY,
                zIndex: heldZ,
                width: w > 0 ? w : undefined,
                height: h > 0 ? h : undefined,
                // Entity の transform は配置・基準サイズであって描画のマスクではない。
                // clip が必要な Panel / ScrollView 等の mod は JSX 側でその要素自身に
                // overflow: 'hidden' / 'auto' を指定する。
                pointerEvents: 'none',
                opacity: concealment === 'dim' ? 0.35 : isHeldByOther ? 0.85 : undefined,
                transition: isHeldByOther ? 'transform 80ms linear' : undefined,
                // 持っている間は指の位置に合わせるので、視差でずらさない
                transform: `${(!isHeldByMe && !isHeldByOther && shift) || ''} translate(var(--held-dx, 0px), var(--held-dy, 0px)) scale(${scale ?? 1}) rotate(${rotation ?? 0}deg)`,
                transformOrigin: '0 0',
            };

    const box = (
        // 見えない間も Worker は動かし続ける（隠すだけ。visibility: hidden の中は押せない）
        <div ref={divRef} style={concealment === 'hide' ? { ...wrapperStyle, visibility: 'hidden' } : wrapperStyle}>
            {/* key に component 型を含める: エディタの entityId は位置ベース (`edit-0-0-c0`) で、
                編集・並べ替えで同じ id の type が screen ⇄ controls と入れ替わることがある。
                key を型に紐付けないと WorkerModHost が再利用され、前の worker が描画した
                UI (vnodes) が残って「screen なのに controls の UI」になる。型が変われば
                remount して worker と UI 状態をクリーンに作り直す。 */}
            <WorkerModHost key={mod.id} entityId={entityId} entity={entity} definition={mod} />
        </div>
    );
    // 視差でずらすワールドの Entity は、ずらした分でスクロールの範囲を伸ばさないようにワールドの大きさで切る
    const parallaxed = shift !== null && !isCanvas && overlayMode === null;
    return parallaxed ? <div className={parallaxClip}>{box}</div> : box;
};
