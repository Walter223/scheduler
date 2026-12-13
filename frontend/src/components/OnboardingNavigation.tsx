import { onboardingProgress, stepLabels } from './onboardingProgress'
import type { ProgressDraft, SetupStep } from './onboardingProgress'
import './onboarding-navigation.css'

type Props = {
  draft: ProgressDraft
  selected: SetupStep
  onSelect: (step: SetupStep) => void
  disabled?: boolean
}

export default function OnboardingNavigation({ draft, selected, onSelect, disabled }: Props) {
  const progress = onboardingProgress(draft)
  const resume = draft.state === 'provisioning_complete'
    ? 'Confirm your first shop'
    : draft.state === 'ready_to_publish' && progress.active === 'Review'
      ? 'Finish setup review'
      : stepLabels[progress.active]
  const checkpoint = selected === progress.active ? 'Next' : 'Resume at'
  const status = { complete: 'Completed', skipped: 'Skipped · no team planned', current: 'Next required', incomplete: 'Incomplete' }

  return <aside className="onboarding-navigation" aria-label="Your setup plan">
    <div className="onboarding-progress-heading">
      <span>{progress.finished ? 'Draft review complete' : 'Private draft'}</span>
      <strong>{progress.percent}%</strong>
    </div>
    <div role="progressbar" aria-label="Saved setup progress" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={progress.percent} aria-valuetext={`${progress.resolved} of 6 steps accounted for in your private draft`}
      className="onboarding-track"><span style={{ width: `${progress.percent}%` }} /></div>
    <p aria-live="polite" aria-atomic="true" className="onboarding-announcement">
      {progress.finished ? 'Setup review is saved. Your website is not published.' : `${checkpoint}: ${resume}`}
    </p>
    <nav aria-label="Setup steps"><ol>
      {progress.steps.map((step, index) => <li key={step.name} data-status={step.status}>
        <button type="button" aria-label={stepLabels[step.name]} aria-current={selected === step.name ? 'step' : undefined}
          disabled={disabled} onClick={() => onSelect(step.name)} aria-describedby={`setup-step-${step.name}`}>
          <span className="onboarding-step-icon" aria-hidden="true">{step.status === 'complete' ? '✓' : step.status === 'skipped' ? '−' : index + 1}</span>
          <span>{stepLabels[step.name]}<small id={`setup-step-${step.name}`}>{status[step.status]}</small></span>
        </button>
      </li>)}
    </ol></nav>
  </aside>
}
