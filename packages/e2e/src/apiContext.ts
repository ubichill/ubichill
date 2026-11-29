import type { SmokeAccount } from './account.ts';
import type { Fetch, Session } from './http.ts';
import type { InstanceSocket } from './instanceSocket.ts';
import type { SmokeTarget } from './target.ts';
import type { DriveAsset } from './worldAssets.ts';

/** API の段が呼ぶ先（段の組ごとに受け取る。fetch を差し替えて試せるように） */
export interface ApiDeps {
    readonly fetchFn: Fetch;
    readonly target: SmokeTarget;
}

export interface Participant {
    readonly account: SmokeAccount;
    readonly session?: Session;
    readonly socket?: InstanceSocket;
    readonly userId?: string;
}

/** 保存したワールド（後片付けで消す） */
export interface SavedWorld {
    readonly id: string;
    readonly name: string;
    /** ワールドの YAML の URL（`.../authors/<ID>/worlds/<名前>.yaml`） */
    readonly url: string;
}

/** API の段が前の段から受け取る文脈 */
export interface ApiSmokeContext {
    readonly commitHash?: string;
    readonly alice: Participant;
    readonly bob: Participant;
    readonly instanceId?: string;
    readonly driveImage?: DriveAsset;
    readonly driveVideo?: DriveAsset;
    readonly savedWorld?: SavedWorld;
}

export function need<T>(value: T | undefined, what: string): T {
    if (value === undefined) throw new Error(`${what} がありません（前の段が終わっていません）`);
    return value;
}
