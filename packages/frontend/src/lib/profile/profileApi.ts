import type {
    ProfileImageKind,
    ProfileUpdateInput,
    RemixSource,
    UserProfile,
    WorldIdentity,
    WorldVisibility,
} from '@ubichill/shared';
import { setMyDisplayName } from '@/lib/account/me';
import { API_BASE } from '@/lib/api';
import { errorMessage } from '@/lib/apiError';
import type { ProfileSaveApi } from './saveProfileDraft';

async function profileFrom(res: Response): Promise<UserProfile> {
    if (!res.ok) throw new Error(await errorMessage(res));
    return (await res.json()) as UserProfile;
}

/** プロフィール・設定のワールド一覧の 1 件。 */
export interface OwnedWorld {
    id: string;
    displayName: string;
    description: string | null;
    thumbnail: string | null;
    version: string;
    capacity: { default: number; max: number };
    updatedAt?: string;
    /** ワールドの定義に書かれた直前のリミックス元。記録のない既存のワールドは省略。 */
    remixOf?: RemixSource;
    /** 本人の一覧のみ。公開中の名前と違う場合の下書きの表示名。 */
    draftName?: string;
    /** 本人の一覧のみ。署名なしは非公開なので「署名して公開」を出す。 */
    identity?: WorldIdentity;
    /**
     * repository: リポジトリ（worlds/）で管理している公式ワールド。画面からは編集・削除できない（変更は PR で行う）。
     * external: 外部（GitHub Pages など）に置いたワールド。`url` で入る。
     */
    managedBy?: 'repository' | 'external';
    /** ワールドの正規 URL（開くとき・入るときに使う）。 */
    url?: string;
    /** 作者と作品名による共有ページ。 */
    sharePath?: string;
    /** 本人の一覧のみ。配信できない理由（署名が内容と一致しないなど）。編集して公開し直すと直る。 */
    problem?: string;
    /**
     * 本人の一覧のみ。署名を検証できなかった理由。`malformed` は署名の形式が古い（版 1）など、中身は変わっていないので
     * そのまま署名し直せば直る。
     */
    problemCode?: string;
    /** 本人の一覧のみ。作者の決めた公開範囲（公開するまでは、これにかかわらずプライベート） */
    visibility?: WorldVisibility;
}

/** 自分の編集用一覧。別の端末で保存した直後でも続きから開けるようにする。 */
export async function fetchMyWorlds(signal: AbortSignal): Promise<{ worlds: OwnedWorld[]; remaining: number }> {
    const res = await fetch(`${API_BASE}/api/v1/users/me/worlds`, {
        credentials: 'include',
        cache: 'no-store',
        signal,
    });
    if (!res.ok) throw new Error('自分のワールドを読み込めませんでした');
    return res.json();
}

/** その人が作ったワールド（`GET /api/v1/users/:id/worlds`）。 */
export async function fetchUserWorlds(userId: string): Promise<OwnedWorld[]> {
    const res = await fetch(`${API_BASE}/api/v1/users/${encodeURIComponent(userId)}/worlds`, {
        credentials: 'include',
    });
    if (!res.ok) throw new Error(`ワールド取得失敗 (${res.status})`);
    return ((await res.json()) as { worlds: OwnedWorld[] }).worlds;
}

/** ひとこと・自己紹介・リンク・言語を置き換える。 */
export async function saveMyProfile(fields: ProfileUpdateInput): Promise<UserProfile> {
    return profileFrom(
        await fetch(`${API_BASE}/api/v1/users/me/profile`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify(fields),
        }),
    );
}

/** 画像を送る（サーバーが作り直して置き換える）。 */
export async function uploadMyProfileImage(kind: ProfileImageKind, file: Blob): Promise<UserProfile> {
    return profileFrom(
        await fetch(`${API_BASE}/api/v1/users/me/images/${kind}`, {
            method: 'PUT',
            headers: { 'Content-Type': file.type || 'application/octet-stream' },
            credentials: 'include',
            body: file,
        }),
    );
}

export async function deleteMyProfileImage(kind: ProfileImageKind): Promise<UserProfile> {
    return profileFrom(
        await fetch(`${API_BASE}/api/v1/users/me/images/${kind}`, { method: 'DELETE', credentials: 'include' }),
    );
}

export const profileSaveApi: ProfileSaveApi = {
    setDisplayName: setMyDisplayName,
    saveProfile: saveMyProfile,
    uploadImage: uploadMyProfileImage,
    deleteImage: deleteMyProfileImage,
};
