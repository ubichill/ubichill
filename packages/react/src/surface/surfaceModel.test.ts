import { describe, expect, it } from 'vitest';
import { type SurfaceObservation, surfaceStateChanged, surfaceStateOf } from './surfaceModel';

const observation: SurfaceObservation = {
    cssWidth: 400,
    cssHeight: 300,
    devicePixelRatio: 2,
    rect: { x: 10, y: 20, width: 400, height: 300 },
    pageVisible: true,
    intersecting: true,
    reducedMotion: false,
};

describe('surfaceStateOf', () => {
    it('大きさ・位置・動かすかをまとめる', () => {
        expect(surfaceStateOf('s', observation)).toEqual({
            surfaceId: 's',
            width: 800,
            height: 600,
            cssWidth: 400,
            cssHeight: 300,
            rect: { x: 10, y: 20, width: 400, height: 300 },
            activity: 'running',
        });
    });

    it('大きさの無い面は、画面に入っていると言われても止める', () => {
        expect(surfaceStateOf('s', { ...observation, cssWidth: 0 }).activity).toBe('paused');
    });

    it('位置が壊れていても数を返す', () => {
        const state = surfaceStateOf('s', {
            ...observation,
            rect: { x: Number.NaN, y: Number.POSITIVE_INFINITY, width: 1, height: 1 },
        });
        expect(state.rect).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    });
});

describe('surfaceStateChanged', () => {
    const state = surfaceStateOf('s', observation);

    it('初めては送る。同じなら送らない', () => {
        expect(surfaceStateChanged(null, state)).toBe(true);
        expect(surfaceStateChanged(state, { ...state })).toBe(false);
    });

    it('位置の小数の揺れでは送らず、揺れが積もっても前に送った値と比べる', () => {
        const nudged = { ...state, rect: { ...state.rect, x: state.rect.x + 0.3 } };
        expect(surfaceStateChanged(state, nudged)).toBe(false);
        const further = { ...state, rect: { ...state.rect, x: state.rect.x + 0.6 } };
        expect(surfaceStateChanged(state, further)).toBe(true);
    });

    it('大きさ・止める合図のどれかが変われば送る', () => {
        expect(surfaceStateChanged(state, { ...state, width: 801 })).toBe(true);
        expect(surfaceStateChanged(state, { ...state, cssHeight: 299 })).toBe(true);
        expect(surfaceStateChanged(state, { ...state, activity: 'still' })).toBe(true);
    });
});
