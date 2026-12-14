import { Language } from '../utils/i18n';

interface Props {
  language: Language;
  onClose?: () => void;
}

export default function RulesPanel({ language, onClose }: Props) {
  const isHi = language === 'hi';

  return (
    <div className="rules-popover">
      <div className="rules-popover-head">
        <span>📜 {isHi ? 'रूटिंग और जोखिम नियम' : 'Weather & Load Risk Rules'}</span>
        {onClose && (
          <button type="button" className="rules-close-btn" onClick={onClose} aria-label="Close rules">
            ✕
          </button>
        )}
      </div>

      <div className="rules-body">
        <div className="rules-section">
          <h4>🌬️ {isHi ? 'हवा की गति (mph)' : 'Wind Speed (mph)'}</h4>
          <div className="rule-row"><span className="dot" style={{ background: '#10b981' }} /> &lt; 25 → Low</div>
          <div className="rule-row"><span className="dot" style={{ background: '#f59e0b' }} /> 25–34 → Moderate</div>
          <div className="rule-row"><span className="dot" style={{ background: '#f97316' }} /> 35–44 → High</div>
          <div className="rule-row"><span className="dot" style={{ background: '#ef4444' }} /> 45–54 → Severe</div>
          <div className="rule-row"><span className="dot" style={{ background: '#e11d48' }} /> ≥ 55 → No Travel</div>
        </div>

        <div className="rules-section">
          <h4>🌧️ {isHi ? 'बारिश (in/hr)' : 'Rain (in/hr)'}</h4>
          <div className="rule-row"><span className="dot" style={{ background: '#10b981' }} /> &lt; 0.10 → Low</div>
          <div className="rule-row"><span className="dot" style={{ background: '#f59e0b' }} /> 0.10–0.25 → Moderate</div>
          <div className="rule-row"><span className="dot" style={{ background: '#f97316' }} /> 0.25–0.50 → High</div>
          <div className="rule-row"><span className="dot" style={{ background: '#ef4444' }} /> 0.50–1.00 → Severe</div>
          <div className="rule-row"><span className="dot" style={{ background: '#e11d48' }} /> &gt; 1.00 → No Travel</div>
        </div>

        <div className="rules-section">
          <h4>❄️ {isHi ? 'बर्फ़ (in/hr)' : 'Snow (in/hr)'}</h4>
          <div className="rule-row"><span className="dot" style={{ background: '#10b981' }} /> &lt; 0.5 → Low</div>
          <div className="rule-row"><span className="dot" style={{ background: '#f59e0b' }} /> 0.5–1.0 → Moderate</div>
          <div className="rule-row"><span className="dot" style={{ background: '#f97316' }} /> 1.0–2.0 → High</div>
          <div className="rule-row"><span className="dot" style={{ background: '#ef4444' }} /> 2.0–3.0 → Severe</div>
          <div className="rule-row"><span className="dot" style={{ background: '#e11d48' }} /> &gt; 3.0 → No Travel</div>
        </div>

        <div className="rules-section">
          <h4>⚖️ {isHi ? 'लोड नियम' : 'Load Overrides'}</h4>
          <div className="rule-row">≥ 55 mph → <b>No Travel</b> (any load)</div>
          <div className="rule-row">45–54 mph + &gt;30,000 lb → <b>No Travel</b></div>
          <div className="rule-row">35–44 mph + &gt;40,000 lb → <b>Severe</b></div>
        </div>
      </div>
    </div>
  );
}
