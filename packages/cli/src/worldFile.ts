/**
 * 手元の world.yaml の定義の検証（書き換える前・公開する前）。素材の参照を足したのに `spec.assets` を書いていない・
 * 版が合わないのは `ubichill install <world.yaml>` で直るので、その案内を付ける。
 */
import { type WorldDefinition, WorldDefinitionSchema } from '@ubichill/shared';
import { HintedError } from '@ubichill/terminal';

interface WorldIssue {
    readonly path: readonly PropertyKey[];
    readonly message: string;
}

/** 検証の問題を 1 行にする */
export const formatWorldIssues = (issues: readonly WorldIssue[]): string =>
    issues.map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`).join(' / ');

/** `ubichill install` で直る問題（spec.assets に無い素材の参照・apiVersion）を含むか */
export const installFixes = (issues: readonly WorldIssue[]): boolean =>
    issues.some((issue) => issue.message.includes('spec.assets') || issue.path[0] === 'apiVersion');

/** 手元のワールドを検証する。通らなければ問題と、install で直るならその案内を付けて投げる */
export function parseLocalWorld(path: string, value: unknown): WorldDefinition {
    const parsed = WorldDefinitionSchema.safeParse(value);
    if (parsed.success) return parsed.data;
    const message = `${path} のワールドの定義が正しくありません: ${formatWorldIssues(parsed.error.issues)}`;
    if (!installFixes(parsed.error.issues)) throw new Error(message);
    throw new HintedError(
        message,
        `asset: の参照を書いたら、先に ubichill install ${path} で spec.assets と apiVersion を書いてください`,
    );
}
