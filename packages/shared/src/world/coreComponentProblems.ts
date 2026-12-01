import {
    coreComponentValueProblems,
    isCoreComponentNamespace,
    isCoreComponentType,
    RETIRED_CORE_COMPONENTS,
    unknownCoreComponentKeys,
} from '@ubichill/core-components';

/**
 * 本体の部品の、書く側（エディタ・CLI）が作者に知らせる問題。読む側は断らずに残して使わない。
 * この版が知らない部品・項目（新しい ubichill で作られたワールド・書き間違い・無くなった部品）と、読めるが流せない値。
 */
export type CoreComponentProblem =
    | { entityId: string; componentType: string; kind: 'unknown-type' }
    | { entityId: string; componentType: string; kind: 'unknown-keys'; keys: string[] }
    /** 読めるが流せない・描けない値（YouTube のページを指したビデオなど） */
    | { entityId: string; componentType: string; kind: 'bad-value'; message: string };

/** 調べるのに要る Entity の形（ワールドの Entity も、CLI が読んだままのものも渡せる）。 */
export interface CoreCheckEntity {
    id: string;
    components: readonly { type: string; data?: unknown }[];
    children: readonly CoreCheckEntity[];
}

export function findCoreComponentProblems(entities: readonly CoreCheckEntity[]): CoreComponentProblem[] {
    return entities.flatMap((entity) => [
        ...entity.components.flatMap((component): CoreComponentProblem[] => {
            if (!isCoreComponentNamespace(component.type)) return [];
            const base = { entityId: entity.id, componentType: component.type };
            if (!isCoreComponentType(component.type)) return [{ ...base, kind: 'unknown-type' }];
            const keys = unknownCoreComponentKeys(component.type, component.data ?? {});
            return [
                ...(keys.length > 0 ? [{ ...base, kind: 'unknown-keys' as const, keys }] : []),
                ...coreComponentValueProblems(component.type, component.data ?? {}).map((message) => ({
                    ...base,
                    kind: 'bad-value' as const,
                    message,
                })),
            ];
        }),
        ...findCoreComponentProblems(entity.children),
    ]);
}

export function describeCoreComponentProblem(problem: CoreComponentProblem): string {
    if (problem.kind === 'bad-value') return `${problem.componentType}: ${problem.message}`;
    if (problem.kind === 'unknown-keys')
        return `${problem.componentType} の ${problem.keys.join('・')} はこの ubichill に無い項目です。インスタンスでは使われません`;
    const instead = RETIRED_CORE_COMPONENTS.get(problem.componentType);
    return instead
        ? `${problem.componentType} は無くなった部品で、何も描かれません。消してください（${instead}）`
        : `${problem.componentType} はこの ubichill に無い部品です。インスタンスでは使われません（新しい ubichill で作られたか、書き間違い）`;
}

/** 部屋に知らせる、この版が知らない本体の部品の型（重ならない）。 */
export function unknownCoreComponentTypes(types: Iterable<string>): string[] {
    return [...new Set([...types].filter((type) => isCoreComponentNamespace(type) && !isCoreComponentType(type)))];
}

export function unknownCoreComponentsMessage(types: readonly string[]): string {
    return `このワールドには、このサーバーの ubichill に無い部品（${types.join('・')}）があり、その部分は表示されません。`;
}
