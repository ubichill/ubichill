import { describe, expect, it } from 'vitest';
import {
    CommandType,
    HostEventType,
    InputEventType,
    MIN_COMPATIBLE_PROTOCOL_VERSION,
    PROTOCOL_VERSION,
} from './protocol';
import { PROTOCOL_CONTRACTS, protocolContractProblems } from './protocol.contract';

const current = {
    version: PROTOCOL_VERSION,
    minCompatible: MIN_COMPATIBLE_PROTOCOL_VERSION,
    commands: Object.values(CommandType),
    events: Object.values(HostEventType),
    inputEvents: Object.values(InputEventType),
};

describe('Host ⇔ Worker のプロトコルの契約', () => {
    it('今の定義は、契約の最新の版と一致する（変えたら PROTOCOL_VERSION を上げて契約に版を足す）', () => {
        expect(protocolContractProblems(current, PROTOCOL_CONTRACTS)).toEqual([]);
    });

    it('v9 は v8 に FEED_READ と PORTAL_TRAVEL を足しただけ（消した名前・増えたイベントは無い）', () => {
        const v8 = PROTOCOL_CONTRACTS.find((c) => c.version === 8);
        const v9 = PROTOCOL_CONTRACTS.find((c) => c.version === 9);
        if (!v8 || !v9) throw new Error('v8・v9 の契約がありません');
        expect(v9.commands.filter((c) => !v8.commands.includes(c)).sort()).toEqual(['FEED_READ', 'PORTAL_TRAVEL']);
        expect(v8.commands.filter((c) => !v9.commands.includes(c))).toEqual([]);
        expect(v9.events).toEqual(v8.events);
        expect(v9.inputEvents).toEqual(v8.inputEvents);
    });
});

describe('protocolContractProblems', () => {
    const v5 = PROTOCOL_CONTRACTS[0];
    if (!v5) throw new Error('契約がありません');
    // 今の版に左右されないよう、v5 の時点の定義から組み立てる
    const atV5 = {
        ...current,
        version: v5.version,
        commands: v5.commands,
        events: v5.events,
        inputEvents: v5.inputEvents,
    };

    it('コマンドを足したのに版を上げていなければ問題', () => {
        const problems = protocolContractProblems({ ...atV5, commands: [...v5.commands, 'NEW_CMD'] }, [v5]);
        expect(problems).toEqual([expect.stringContaining('足した: NEW_CMD')]);
    });

    it('版を上げたのに契約に足していなければ問題', () => {
        expect(protocolContractProblems({ ...atV5, version: 6 }, [v5])).toEqual([
            expect.stringContaining('契約の一覧に新しい版を足して'),
        ]);
    });

    it('版を上げて足せば良い', () => {
        const v6 = { ...v5, version: 6, commands: [...v5.commands, 'NEW_CMD'] };
        expect(protocolContractProblems({ ...atV5, version: 6, commands: v6.commands }, [v5, v6])).toEqual([]);
    });

    it('消したら、互換の最小の版を上げていなければ問題（破壊的変更を黙って出さない）', () => {
        const v6 = { ...v5, version: 6, commands: v5.commands.filter((c) => c !== 'CMD_GRIP') };
        const next = { ...atV5, version: 6, commands: v6.commands };
        expect(protocolContractProblems(next, [v5, v6])).toEqual([expect.stringContaining('CMD_GRIP を消しています')]);
        expect(protocolContractProblems({ ...next, minCompatible: 6 }, [v5, v6])).toEqual([]);
    });

    it('契約の版は増えていく', () => {
        expect(protocolContractProblems(atV5, [v5, { ...v5 }])).toEqual([
            expect.stringContaining('版が増えていません'),
        ]);
    });

    it('同じ一覧のまま版だけ上げる（ペイロードに任意の項目を足した）のは問題ない', () => {
        const v6 = { ...v5, version: 6 };
        expect(protocolContractProblems({ ...atV5, version: 6 }, [v5, v6])).toEqual([]);
    });
});
