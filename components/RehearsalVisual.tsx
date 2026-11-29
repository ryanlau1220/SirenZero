import { Check, Circle, Droplets, MapPinned, UsersRound } from 'lucide-react';
import type { DisasterState, HouseholdProfile, RehearsalReport } from '@/lib/geospatial/types';

type Props = {
  phase: 'setup' | 'active' | 'report';
  step: number;
  disaster: DisasterState;
  profile: HouseholdProfile;
  report: RehearsalReport | null;
};

export default function RehearsalVisual({ phase, step, disaster, profile, report }: Props) {
  const active = phase === 'setup' ? 0 : phase === 'report' ? 4 : Math.max(1, Math.min(step, 3));
  const stages = ['Setup', '01', '02', '03', 'Debrief'];
  return (
    <section className="rehearsal-visual" aria-label="Rehearsal progress and simulated conditions">
      <div className="rehearsal-visual__header"><span>YOUR REHEARSAL</span><span>{phase === 'report' ? 'COMPLETE' : `0${active} / 04`}</span></div>
      <ol className="rehearsal-timeline" aria-label="Rehearsal progress">
        {stages.map((label, index) => (
          <li key={label} className={index === active ? 'is-active' : index < active ? 'is-complete' : ''} aria-current={index === active ? 'step' : undefined}>
            <span className="rehearsal-timeline__dot">{index < active ? <Check size={11} /> : <Circle size={7} fill="currentColor" />}</span>
            <span>{label}</span>
          </li>
        ))}
      </ol>
      {phase !== 'setup' && <div className="rehearsal-visual__metrics">
        <div><Droplets size={15} /><span>SIMULATED WATER<strong>{disaster.floodDepth.toFixed(2)} m</strong></span></div>
        <div><MapPinned size={15} /><span>ROAD DISRUPTIONS<strong>{disaster.blockages.length}</strong></span></div>
        <div><UsersRound size={15} /><span>HOUSEHOLD<strong>{profile.householdSize} {profile.householdSize === 1 ? 'person' : 'people'}</strong></span></div>
      </div>}
      {phase !== 'setup' && <p className="rehearsal-visual__note">Illustrative scenario conditions, not live measurements.</p>}
      {phase === 'report' && report && report.gaps.length > 0 && <div className="rehearsal-priorities" aria-label="Reported preparedness gaps by priority">
        <span className="rehearsal-priorities__title">GAPS TO REVIEW</span>
        <div>{(['High', 'Medium', 'Low'] as const).map((level) => <span key={level}><strong>{report.gaps.filter((gap) => gap.severity === level).length}</strong> {level.toLowerCase()} priority</span>)}</div>
      </div>}
    </section>
  );
}
