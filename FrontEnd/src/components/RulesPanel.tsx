import { useState } from 'react';
import { Language, translations, TranslationKey } from '../utils/i18n';

interface Props { language: Language }

export default function RulesPanel({ language }: Props) {
  const t = (key: TranslationKey) => (translations[language] as any)[key] || key;
  const [open, setOpen] = useState(true);

  return (
    <div className="glass-panel rules-card">
      <button className="rules-toggle" onClick={() => setOpen(!open)}>
        <span>📜 {language === 'hi' ? 'रूटिंग नियम' : 'Routing Rules'}</span>
        <span className={`arrow ${open ? 'open' : ''}`}>▾</span>
      </button>
      {open && (
        <div className="rules-body">
          <div className="rules-section">
            <h4>🌬️ {language === 'hi' ? 'हवा की गति' : 'Wind Speed (mph)'}</h4>
            <div className="rule-row"><span className="dot" style={{background:'#10b981'}}/> &lt; 25 → Low</div>
            <div className="rule-row"><span className="dot" style={{background:'#f59e0b'}}/> 25–35 → Moderate</div>
            <div className="rule-row"><span className="dot" style={{background:'#f97316'}}/> 35–45 → High</div>
            <div className="rule-row"><span className="dot" style={{background:'#ef4444'}}/> 45–50 → Severe</div>
            <div className="rule-row"><span className="dot" style={{background:'#000'}}/> &gt; 50 → No Travel</div>
          </div>
          <div className="rules-section">
            <h4>❄️ {language === 'hi' ? 'बर्फ़' : 'Snowfall (in)'}</h4>
            <div className="rule-row"><span className="dot" style={{background:'#10b981'}}/> &lt; 2 → Low</div>
            <div className="rule-row"><span className="dot" style={{background:'#f59e0b'}}/> 2–6 → Moderate</div>
            <div className="rule-row"><span className="dot" style={{background:'#f97316'}}/> 6–12 → High</div>
            <div className="rule-row"><span className="dot" style={{background:'#ef4444'}}/> &gt; 12 → Severe</div>
          </div>
          <div className="rules-section">
            <h4>⚖️ {language === 'hi' ? 'लोड वजन' : 'Load Multiplier'}</h4>
            <div className="rule-row">≤ 10k lbs → ×1.0</div>
            <div className="rule-row">10k–25k → ×1.1</div>
            <div className="rule-row">25k–40k → ×1.3</div>
            <div className="rule-row">&gt; 40k → ×1.6</div>
          </div>
        </div>
      )}
    </div>
  );
}