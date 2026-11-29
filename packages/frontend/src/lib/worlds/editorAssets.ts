import { assetRefPath } from '@ubichill/core-components';
import { API_BASE } from '../api';
import { driveAssetUrlOf } from './worldAssets';

/** エディタで描くときの、ワールドに含めた素材の URL（このサーバーのドライブのもの）。描けなければ null */
export const editorAssetUrl = (path: string): string | null => driveAssetUrlOf(path, API_BASE);

/** 欄の値（URL か asset: の参照。前後の空白は除いて読む）を、エディタで描ける URL にする。描けない参照はそのまま返す */
export function editorAssetValue(value: string): string {
    const path = assetRefPath(value.trim());
    return path === null ? value : (editorAssetUrl(path) ?? value);
}
