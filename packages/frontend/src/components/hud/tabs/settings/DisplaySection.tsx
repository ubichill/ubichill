import { ChoiceGroup } from '@/components/ui/ChoiceGroup';
import { type MotionSetting, useMotionSetting } from '@/lib/settings/motionSetting';
import { settingsGroup, settingsHeading } from './settingsStyles';

const MOTION_CHOICES = [
    { value: 'system', label: '端末の設定に合わせる', description: 'OS の「視差効果を減らす」に従います。' },
    {
        value: 'reduce',
        label: '動きを減らす',
        description: '背景の動画・置いた絵の動き・奥行きの動き・mod が描く動きを止めます。',
    },
    { value: 'full', label: '動かす', description: null },
] as const satisfies ReadonlyArray<{ value: MotionSetting; label: string; description: string | null }>;

/** 設定の「表示」: ワールドの動き（この端末だけ。選んだらすぐ反映する）。 */
export function DisplaySection() {
    const [setting, setSetting] = useMotionSetting();
    return (
        <section className={settingsGroup}>
            <h3 className={settingsHeading}>ワールドの動き</h3>
            <ChoiceGroup
                label="ワールドの動き"
                choices={MOTION_CHOICES}
                value={setting}
                description={MOTION_CHOICES.find((choice) => choice.value === setting)?.description}
                onChange={setSetting}
            />
        </section>
    );
}
