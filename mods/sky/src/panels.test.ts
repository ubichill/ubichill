import { describe, expect, it } from 'vitest';
import { generatePanels, type PanelSpec, panelPose, rotate } from './panels';

const ORIGIN = { x: 0, y: 0 };

describe('generatePanels', () => {
    it('同じ種なら同じ板。大きい板・中くらい・小さい板がそろう', () => {
        const panels = generatePanels(1440, 900, 5);
        expect(generatePanels(1440, 900, 5)).toEqual(panels);
        const sizes = panels.map((p) => Math.max(p.width, p.height));
        expect(Math.max(...sizes)).toBeGreaterThan(140);
        expect(Math.min(...sizes)).toBeLessThan(60);
    });

    it('空の上の方に置く（地平線の丘に埋めない）', () => {
        for (const panel of generatePanels(1440, 900, 9)) {
            expect(panel.cy).toBeLessThanOrEqual(900 * 0.72);
            expect(panel.cx).toBeGreaterThanOrEqual(0);
            expect(panel.cx).toBeLessThanOrEqual(1440);
        }
    });

    it('大きさが無ければ置かない', () => {
        expect(generatePanels(0, 900, 1)).toEqual([]);
    });
});

describe('rotate', () => {
    it('長さを変えない', () => {
        const axis = [0.6, 0.8, 0] as const;
        const v = rotate([3, -4, 12], axis, 1.234);
        expect(Math.hypot(...v)).toBeCloseTo(13, 10);
    });
});

describe('panelPose', () => {
    const [panel] = generatePanels(1440, 900, 5);
    if (!panel) throw new Error('板がない');

    it('4 隅は数で、光の当たり具合は 0〜1', () => {
        for (const t of [0, 1, 37.5, 600, 86_400]) {
            const pose = panelPose(panel, t, ORIGIN);
            expect(pose.corners).toHaveLength(4);
            for (const [x, y] of pose.corners) {
                expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
            }
            expect(pose.glint).toBeGreaterThanOrEqual(0);
            expect(pose.glint).toBeLessThanOrEqual(1);
        }
    });

    it('漂っても元の場所の近くにいる（画面から出て行かない）', () => {
        const reach = Math.max(panel.width, panel.height) * 1.6 + panel.driftX + panel.driftY;
        for (const t of Array.from({ length: 50 }, (_, i) => i * 97)) {
            for (const [x, y] of panelPose(panel, t, ORIGIN).corners) {
                expect(Math.hypot(x - panel.cx, y - panel.cy)).toBeLessThan(reach);
            }
        }
    });

    it('焦点より手前に来るほど大きな板でも、裏返らず割れない', () => {
        const huge: PanelSpec = { ...panel, width: 5000, height: 5000, tilt: 1.5, angle: 0, spin: 0 };
        for (const [x, y] of panelPose(huge, 0, ORIGIN).corners) {
            expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
        }
    });

    it('視差のずれはそのまま足す', () => {
        const a = panelPose(panel, 3, ORIGIN);
        const b = panelPose(panel, 3, { x: 10, y: -5 });
        expect(b.corners[0]?.[0]).toBeCloseTo((a.corners[0]?.[0] ?? 0) + 10);
        expect(b.corners[2]?.[1]).toBeCloseTo((a.corners[2]?.[1] ?? 0) - 5);
    });
});
