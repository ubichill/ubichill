import {
    type ModLock,
    PROTOCOL_VERSION,
    type WorldDefinition,
    withDriveAssets,
    withoutWorldLock,
    worldRequirementsFor,
} from '@ubichill/shared';
import yaml from 'yaml';
import { pinDependencies } from './modSelection';

/** 保存する YAML（lock は YAML に書かず別に送る）。未保存かもこの YAML で比べる */
export const definitionYaml = (definition: WorldDefinition): string => yaml.stringify(withoutWorldLock(definition));

/**
 * 読み込んだ定義を、エディタで持つ形（ドライブの素材と版を付け直したもの。編集のたびに同じ形にする）にし、
 * 未保存かを比べる YAML も同じ形から作る。読み込んだだけで未保存にすると、閉じたときに下書きを自動で保存し、
 * 何も変えない公開でも版が上がり、離れるときに確認が出る。
 */
export function loadedDefinition(definition: WorldDefinition): { definition: WorldDefinition; savedYaml: string } {
    const editable = withDriveAssets(definition);
    return { definition: editable, savedYaml: definitionYaml(editable) };
}

/** 最後に保存してから変えたか。保存していない（新しい・コピーした）ワールドは変えたものとする */
export const isUnsaved = (definition: WorldDefinition, savedYaml: string | null): boolean =>
    savedYaml === null || definitionYaml(definition) !== savedYaml;

/** 保存のたびにエディタが決める項目。作者は書かない。 */
export interface SavedFields {
    lock: ModLock;
    version: string;
}

/**
 * 保存する定義にエディタが決める項目を埋める。保存後に、保存を待つ間の編集を残したまま同じ項目だけを差し替えるのにも使う。
 * - 依存の版: 'latest' を lock が固定している版にする
 * - requires: ubichill の版（無ければ今の版で固定する。上げるのは作者が選んだとき）
 */
export function withSavedFields(
    definition: WorldDefinition,
    { lock, version }: SavedFields,
    hostProtocol: number = PROTOCOL_VERSION,
): WorldDefinition {
    const dependencies = definition.spec.dependencies;
    return {
        ...definition,
        metadata: { ...definition.metadata, version },
        spec: {
            ...definition.spec,
            ...(dependencies ? { dependencies: pinDependencies(dependencies, lock) } : {}),
            requires: worldRequirementsFor(definition.spec.requires, hostProtocol),
            lock,
        },
    };
}

/** 保存すると、利用者が触っていなくても中身が変わるか（latest や ubichill の版をまだ固定していない）。 */
export function savingChangesDefinition(definition: WorldDefinition): boolean {
    return (
        definition.spec.requires === undefined ||
        (definition.spec.dependencies ?? []).some((dep) => dep.source.version === 'latest')
    );
}

/** 再読み込み・タブを閉じる前にブラウザの確認を出すか。読み込み中・読み込めなかったときは読み込み直せるように出さない。 */
export function guardsUnload(state: { dirty: boolean; loading: boolean; loadError: string | null }): boolean {
    return state.dirty && !state.loading && !state.loadError;
}
