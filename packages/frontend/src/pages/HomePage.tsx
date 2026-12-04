import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { signOutAndReset } from '@/components/hud/tabs/settings/signOut';
import {
    canAutoHome,
    homeInstanceEntry,
    readHomeEntryState,
    readHomeFailures,
    recordEntryOutcome,
} from '@/lib/home/home';
import { ensureHomeInstance } from '@/lib/home/homeApi';
import { useSession } from '@/lib/session';
import { css, cva } from '@/styled-system/css';
import { InstanceLoadingScreen } from '@/world/InstanceLoadingScreen';

const PREPARING_STAGES = [{ id: 'auth' as const, label: 'ホームを用意しています', status: 'active' as const }];

const STOPPED_MESSAGE = '続けて入れなかったので止めました';

function initialAttempt(state: unknown): {
    attempt: { useDefault: boolean } | null;
    error: string | null;
    retryPath?: string;
} {
    const { homeFailed, useDefault, retryPath } = readHomeEntryState(state);
    if (homeFailed) return { attempt: null, error: null, retryPath };
    if (!canAutoHome(readHomeFailures(sessionStorage), useDefault))
        return { attempt: null, error: STOPPED_MESSAGE, retryPath };
    return { attempt: { useDefault: useDefault === true }, error: null, retryPath };
}

/**
 * `/`。ロビーは無く、ログインしたらホームの部屋を新しく作ってそのまま移る（部屋を出て戻ってきたときも作り直す）。
 * ホームのワールドの部屋に入れなかったら既定のワールドで作り直し、それも駄目なとき・続けて入れなかったときだけ止まる。
 */
export function HomePage() {
    const navigate = useNavigate();
    const location = useLocation();
    const { forgetSession } = useSession();
    const [initial] = useState(() => initialAttempt(location.state));
    const { retryPath } = initial;
    // null は止まっている（もう一度試すのを待つ）
    const [attempt, setAttempt] = useState(initial.attempt);
    const [error, setError] = useState(initial.error);

    useEffect(() => {
        if (!attempt) return;
        const ctrl = { cancelled: false };
        setError(null);
        ensureHomeInstance(attempt)
            .then((response) => {
                if (ctrl.cancelled) return;
                navigate(`/instance/${response.instance.id}`, {
                    replace: true,
                    state: homeInstanceEntry(response, { useDefault: attempt.useDefault, retryPath }),
                });
            })
            .catch((e: unknown) => {
                if (ctrl.cancelled) return;
                recordEntryOutcome(sessionStorage, 'autoHomeFailed');
                setError(e instanceof Error ? e.message : 'ホームを用意できません');
                setAttempt(null);
            });
        return () => {
            ctrl.cancelled = true;
        };
    }, [attempt, navigate, retryPath]);

    const handleLogout = useCallback(async () => {
        try {
            await signOutAndReset(forgetSession);
            navigate('/', { replace: true });
        } catch (error) {
            setError(error instanceof Error ? error.message : 'ログアウトに失敗しました');
        }
    }, [forgetSession, navigate]);

    if (attempt) {
        return (
            <InstanceLoadingScreen
                progress={5}
                stages={PREPARING_STAGES}
                fadingOut={false}
                failed={false}
                failureMessage={null}
                recoveryLabel=""
                onRecover={() => undefined}
            />
        );
    }

    return (
        <main className={screen}>
            <h1 className={css({ fontSize: '22px', fontWeight: 'bold', textAlign: 'center' })}>
                ホームに入れませんでした
            </h1>
            {error && (
                <p className={css({ color: 'hudTextMuted', fontSize: '14px', textAlign: 'center', maxW: '420px' })}>
                    {error}
                </p>
            )}
            <div className={css({ display: 'flex', flexWrap: 'wrap', gap: '3', justifyContent: 'center' })}>
                <button
                    type="button"
                    className={action({ tone: 'primary' })}
                    onClick={() => setAttempt({ useDefault: false })}
                >
                    もう一度試す
                </button>
                {retryPath && (
                    <button type="button" className={action()} onClick={() => navigate(retryPath, { replace: true })}>
                        元のインスタンスをもう一度試す
                    </button>
                )}
                <button type="button" className={action({ tone: 'quiet' })} onClick={() => void handleLogout()}>
                    ログアウト
                </button>
            </div>
        </main>
    );
}

const screen = css({
    position: 'fixed',
    inset: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '5',
    p: '6',
    bg: 'primary',
    color: 'hudText',
});

const action = cva({
    base: {
        px: '5',
        py: '3',
        borderRadius: '12px',
        border: '1px solid',
        borderColor: 'hudBorder',
        fontSize: '14px',
        fontWeight: '700',
        cursor: 'pointer',
        bg: 'hudActionHover',
        color: 'hudText',
        _hover: { bg: 'hudBg' },
    },
    variants: {
        tone: {
            primary: { bg: 'surface', color: 'text', borderColor: 'surface', _hover: { bg: 'surfaceHover' } },
            default: {},
            quiet: { bg: 'transparent', color: 'hudTextMuted' },
        },
    },
    defaultVariants: { tone: 'default' },
});
