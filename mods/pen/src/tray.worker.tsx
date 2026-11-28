/**
 * pen:tray Worker — ペン置き場 (= 置ける場所 + 戻し場所)。
 *
 * **責務:**
 *  - 背景パネルを描画してペンを「置ける場所」だと視覚的に伝える
 *  - tray の空き領域をクリックされたら「持ってるペンを離して**その位置に**置け」と通知
 *    → 各 pen.worker が自分が isMine なら release する
 *  - ペンの状態 (color / strokeWidth / 選択) は一切持たない
 */

import type { ComponentConfig, UiPointerActionDetail } from 'ubichill';
import { PenEvents } from './events';
import { dropPointInTray } from './trayDrop';
import { trayLook } from './trayLook';

export const config: ComponentConfig = {
    thumbnail: 'previews/tray.svg',
    defaultTransform: { x: 20, y: 20, z: 1000, w: 60, h: 240 },
    dataFields: {
        look: {
            type: 'enum',
            options: ['panel', 'blend'],
            default: 'panel',
            label: '見た目',
            help: 'panel は明るい置き場の板を描く。blend は板を描かず、下に置いた机などの絵をそのまま置き場にする（押せる範囲は同じ）',
        },
    },
    capabilities: ['event:emit', 'scene:read', 'ui:render'],
};

const THICKNESS_OPTIONS = [2, 4, 8, 12];

// 見た目は置いた人が決める設定なので読むだけ（sync にすると書く権限まで要る）
const tray = Ubi.state.define({ look: 'panel' });
if (Ubi.componentInstanceId) {
    void Ubi.entity.get(Ubi.componentInstanceId).then((self) => {
        const look = (self?.data as { look?: unknown } | undefined)?.look;
        if (typeof look === 'string') tray.local.look = look;
    });
}

/** クリックした場所にペンを置くための、トレイ内ローカル座標 (pointerdown で記録)。 */
let lastPressed: { x: number; y: number; width: number; height: number } | null = null;

export default function TrayView() {
    const look = trayLook(tray.local.look);
    return (
        <div style={{ position: 'absolute', inset: '0', pointerEvents: 'none' }}>
            <button
                type="button"
                onUbiClick={async () => {
                    if (!Ubi.componentInstanceId) return;
                    const tray = await Ubi.entity.get(Ubi.componentInstanceId);
                    if (!tray) return;
                    const pressed = lastPressed;
                    // トレイのどこを押したかは pointerdown で受け取ったローカル座標で分かる。
                    // 取れなかった場合だけトレイ原点にフォールバックする。
                    const drop = pressed
                        ? dropPointInTray(
                              {
                                  x: tray.transform.x,
                                  y: tray.transform.y,
                                  w: pressed.width || tray.transform.w,
                                  h: pressed.height || tray.transform.h,
                              },
                              pressed,
                          )
                        : { x: tray.transform.x, y: tray.transform.y };
                    // ローカルの pen.worker に対して「押した位置にペンを置け」と通知
                    PenEvents.emit('pen:tray:release', drop, { scope: 'world', targetType: 'pen:pen' });
                }}
                onUbiPointerDown={(detail: UiPointerActionDetail) => {
                    lastPressed = { x: detail.x, y: detail.y, width: detail.width, height: detail.height };
                }}
                style={{
                    ...look.panel,
                    position: 'absolute',
                    inset: '0',
                    padding: 0,
                    userSelect: 'none',
                    pointerEvents: 'auto',
                    cursor: 'pointer',
                }}
            />
            <div style={{ ...look.thicknessRow, position: 'absolute', display: 'flex', pointerEvents: 'none' }}>
                {THICKNESS_OPTIONS.map((thickness) => (
                    <button
                        type="button"
                        onUbiClick={() => {
                            PenEvents.emit(
                                'pen:tray:change_thickness',
                                { thickness },
                                { scope: 'world', targetType: 'pen:pen' },
                            );
                        }}
                        onUbiPointerDown={() => {}}
                        style={{
                            ...look.thicknessButton,
                            borderRadius: '50%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            pointerEvents: 'auto',
                        }}
                    >
                        <div
                            style={{
                                width: thickness,
                                height: thickness,
                                borderRadius: '50%',
                                backgroundColor: look.dot,
                            }}
                        />
                    </button>
                ))}
            </div>
        </div>
    );
}
