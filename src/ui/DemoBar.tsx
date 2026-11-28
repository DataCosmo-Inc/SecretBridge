export interface DemoScenario {
  id: 'invoice' | 'meeting' | 'injection' | 'local';
  label: string;
  description: string;
  text: string;
  recommendedRoute: 'hybrid' | 'local-only';
}

interface DemoBarProps {
  scenarios: readonly DemoScenario[];
  activeScenarioId: string | null;
  disabled: boolean;
  onSelectScenario: (scenario: DemoScenario) => void;
}

export function DemoBar({
  scenarios,
  activeScenarioId,
  disabled,
  onSelectScenario,
}: DemoBarProps) {
  return (
    <section className="demo-bar" aria-labelledby="demo-bar-heading">
      <div className="demo-bar-header">
        <div>
          <h2 id="demo-bar-heading" className="demo-bar-title">
            Try a Demo
          </h2>
          <p className="demo-bar-caption">
            Synthetic fixtures only — no real confidential data. Explicit payload review and
            approval remain mandatory before any cloud call.
          </p>
        </div>
        <span className="badge badge-neutral">4 Synthetic Scenarios</span>
      </div>
      <div className="demo-grid" role="group" aria-label="Synthetic demo scenarios">
        {scenarios.map((scenario) => {
          const isSelected = activeScenarioId === scenario.id;
          return (
            <button
              key={scenario.id}
              type="button"
              className={`demo-card ${isSelected ? 'demo-card-active' : ''}`}
              disabled={disabled}
              aria-pressed={isSelected}
              onClick={() => onSelectScenario(scenario)}
            >
              <span className="demo-card-top">
                <span className="demo-card-label">{scenario.label}</span>
                <span
                  className={`badge ${
                    scenario.recommendedRoute === 'local-only' ? 'badge-local' : 'badge-cloud'
                  }`}
                >
                  {scenario.recommendedRoute === 'local-only' ? 'Local-Only' : 'Hybrid'}
                </span>
              </span>
              <span className="demo-card-desc">{scenario.description}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
