import { useState, useRef, useEffect, CSSProperties } from 'react';
import { RouteResponse, Checkpoint, RiskLevel } from '../types';
import { translations, Language, TranslationKey } from '../utils/i18n';
import { getChips } from '../utils/weather';
import MapView from './MapView';

interface Props { language: Language; data: RouteResponse; onClose: () => void; }

const RISK_COLORS: Record<RiskLevel, string> = {
  'Low': '#10b981', 'Moderate': '#f59e0b', 'High': '#f97316', 'Severe': '#ef4444', 'No Travel': '#dc2626'
};

const RISK_MSG: Record<RiskLevel, string> = {
  'Low': '✅ Clear skies — cruising safely', 'Moderate': '⚠️ Mild weather — drive with care',
  'High': '🌧️ Heavy conditions — reduce speed', 'Severe': '🚨 SEVERE — extreme caution!',
  'No Travel': '⛔ NO TRAVEL — turn back advised'
};

const Chips = ({ cp }: { cp: Checkpoint }) => (
  <div className="wx-chips">
    {getChips(cp).map(c => (
      <span key={c.label} className="wx-chip" style={{ borderColor: RISK_COLORS[c.level], color: RISK_COLORS[c.level] }}>
        {c.icon} {c.label} {c.value}
      </span>
    ))}
  </div>
);

export default function ResultScreen({ language, data, onClose }: Props) {
  const t = (key: TranslationKey) => translations[language][key];
  const [satellite, setSatellite] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [progress, setProgress] = useState(0);
  const [activeRouteId, setActiveRouteId] = useState(data.recommended_route_id);
  const [liveCp, setLiveCp] = useState<Checkpoint | null>(null);
  const [liveIdx, setLiveIdx] = useState(0);
  const [forecastHour, setForecastHour] = useState(0);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  const activeRoute = data.routes.find(r => r.id === activeRouteId) || data.routes[0];
  const riskColor = liveCp ? RISK_COLORS[liveCp.final_risk] : '#f97316';

  // Live checkpoint list mein dikhta rahe
  useEffect(() => {
    if (arrived) return;
    itemRefs.current[liveIdx]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [liveIdx, arrived]);

  return (
    <div className="result-screen">
      <MapView
        route={activeRoute}
        satellite={satellite}
        forecastHour={forecastHour}
        onArrive={() => setArrived(true)}
        onProgress={setProgress}
        onCheckpointChange={(cp, idx) => { setLiveCp(cp); setLiveIdx(idx); }}
      />

      <div className="map-top-controls">
        <div className="brand-badge">🌩️ <b>spotter<span>.ai</span></b></div>
        <button className="map-toggle" onClick={() => setSatellite(s => !s)}>
          {satellite ? '🌙 Street' : '🛰️ Satellite'}
        </button>
        <div className="progress-pill">
          <span>🚛</span>
          <div className="pbar"><div className="pfill" style={{ width: `${progress}%`, background: `linear-gradient(90deg,#f97316,${riskColor})` }} /></div>
          <span>{arrived ? '🏁' : `${progress}%`}</span>
        </div>
      </div>

      <div className="glass-panel forecast-slider-panel">
        <div className="fs-head">
          <span>🌦️ Forecast</span>
          <b>{forecastHour === 0 ? 'Now' : `+${forecastHour}h`}</b>
        </div>
        <input
          type="range"
          min={0}
          max={48}
          step={1}
          value={forecastHour}
          onChange={(e) => setForecastHour(Number(e.target.value))}
          className="forecast-slider"
          style={{ '--pct': `${(forecastHour / 48) * 100}%` } as CSSProperties}
        />
        <div className="fs-ticks"><span>0h</span><span>12h</span><span>24h</span><span>36h</span><span>48h</span></div>
      </div>

      {liveCp && !arrived && (
        <div className="live-banner" style={{ borderColor: riskColor, boxShadow: `0 0 24px ${riskColor}55` }}>
          <span className="live-dot" style={{ background: riskColor }} />
          <div className="live-body">
            <b style={{ color: riskColor }}>Ahead: Mile {liveCp.distance_miles} · {liveCp.final_risk}</b>
            <span className="live-msg">{RISK_MSG[liveCp.final_risk]}</span>
            <Chips cp={liveCp} />
          </div>
        </div>
      )}

      <div className="glass-panel route-selector">
        <h4>{language === 'hi' ? 'रूट चुनें' : 'Choose Route'}</h4>
        {data.routes.map(r => (
          <button key={r.id} className={`route-opt ${r.id === activeRouteId ? 'active' : ''}`}
            onClick={() => { setActiveRouteId(r.id); setArrived(false); setProgress(0); setLiveCp(null); setLiveIdx(0); }}>
            <span>Route {r.id + 1}</span>
            <span className="ro-score">Risk: {r.score}</span>
            {r.id === data.recommended_route_id && <span className="ro-star">⭐</span>}
          </button>
        ))}
      </div>

      <div className={`result-card ${arrived ? 'arrived' : ''}`}>
        <h2>{t('route')} {activeRouteId + 1}
          {activeRouteId === data.recommended_route_id && <span className="rec-tag">⭐ {t('recommended')}</span>}
          {arrived && ' 🏁'}
        </h2>
        <div className="result-stats">
          <div className="stat-item"><span className="stat-label">{t('distance')}</span><span className="stat-value">{activeRoute.distance_miles} {t('miles')}</span></div>
          <div className="stat-item"><span className="stat-label">{t('duration')}</span><span className="stat-value">{(activeRoute.duration_mins / 60).toFixed(1)} {t('hours')}</span></div>
          <div className="stat-item"><span className="stat-label">{t('riskScore')}</span><span className="stat-value">{activeRoute.score}</span></div>
        </div>
        <div className="checkpoints-list">
          <h3>Checkpoints ({activeRoute.checkpoints.length}) {liveCp && !arrived && <span className="cp-live-tag">● LIVE</span>}</h3>
          {activeRoute.checkpoints.map((cp, idx) => (
            <div key={idx}
              ref={el => { itemRefs.current[idx] = el; }}
              className={`checkpoint-item ${idx === liveIdx && !arrived ? 'cp-active' : ''}`}
              style={idx === liveIdx && !arrived ? { borderColor: RISK_COLORS[cp.final_risk] } : {}}>
              <div className="cp-top">
                <span>Mile {cp.distance_miles}</span>
                <span className={`risk-badge risk-${cp.final_risk.toLowerCase().replace(' ', '')}`}>{cp.final_risk}</span>
              </div>
              <Chips cp={cp} />
            </div>
          ))}
        </div>
        <button onClick={onClose} className="close-btn">Close</button>
      </div>
    </div>
  );
}