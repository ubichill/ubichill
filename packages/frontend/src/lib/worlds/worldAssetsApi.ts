import type { WorldAsset } from '@ubichill/shared';
import { API_BASE } from '../api';
import { errorMessage } from '../apiError';
import { type AssetAccept, uploadedAssetProblem, worldAssetFileProblem } from './worldAssets';

/**
 * ワールドの素材を上げる。サーバーが作り直した画像・メタデータを消した動画（ハッシュ入りの URL）を返す。
 * accept は受け付ける種類（送る前と、サーバーが中身から決めた種類の両方で確かめる）。
 */
export async function uploadWorldAsset(file: File, accept: AssetAccept = 'image'): Promise<WorldAsset> {
    const problem = worldAssetFileProblem(file, accept);
    if (problem) throw new Error(problem);
    const res = await fetch(`${API_BASE}/api/v1/assets`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': file.type },
        body: file,
    });
    if (!res.ok) throw new Error(await errorMessage(res));
    const asset = (await res.json()) as WorldAsset;
    const mismatch = uploadedAssetProblem(asset, accept);
    if (mismatch) throw new Error(mismatch);
    return asset;
}
