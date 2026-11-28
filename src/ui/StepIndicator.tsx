export type StepStatus = 'pending' | 'active' | 'done' | 'warning' | 'blocked';

export interface StepMeta {
  number: 1 | 2 | 3;
  title: string;
  subtitle: string;
  anchor: string;
  status: StepStatus;
  zone: 'local' | 'boundary' | 'cloud';
}

interface StepIndicatorProps {
  steps: readonly StepMeta[];
}

function statusSymbol(status: StepStatus): { icon: string; label: string } {
  switch (status) {
    case 'done':
      return { icon: '✓', label: 'Complete' };
    case 'active':
      return { icon: '●', label: 'Ready' };
    case 'warning':
      return { icon: '⚠', label: 'Review Needed' };
    case 'blocked':
      return { icon: '✕', label: 'Blocked' };
    case 'pending':
      return { icon: '○', label: 'Waiting' };
  }
}

export function StepIndicator({ steps }: StepIndicatorProps) {
  return (
    <nav className="step-rail" aria-label="SecretBridge workflow steps">
      {steps.map((step) => {
        const indicator = statusSymbol(step.status);
        return (
          <a
            key={step.number}
            href={`#${step.anchor}`}
            className={`step-pill step-zone-${step.zone} step-status-${step.status}`}
            aria-current={step.status === 'active' ? 'step' : undefined}
          >
            <span className="step-pill-top">
              <span className="step-num">STEP {step.number}</span>
              <span className="step-state-tag">
                <span aria-hidden="true">{indicator.icon}</span> {indicator.label}
              </span>
            </span>
            <span className="step-title">{step.title}</span>
            <span className="step-subtitle">{step.subtitle}</span>
          </a>
        );
      })}
    </nav>
  );
}
