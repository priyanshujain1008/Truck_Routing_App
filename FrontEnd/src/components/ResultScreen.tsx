import { useState } from 'react';
import { RouteResponse, Checkpoint, RiskLevel } from '../types';
import { translations, Language, TranslationKey } from '../utils/i18n';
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

export default function ResultScreen({ language, data, onClose }: Props) {
  const t = (key: TranslationKey) => translations[language][key];
  const [satellite, setSatellite] = useState(false);
  const [arrived, setArrived] = useState(false);
  const [progress, setProgress] = useState(0);
  const [activeRouteId, setActiveRouteId] = useState(data.recommended_route_id);
  const [liveCp, setLiveCp] = useState<Checkpoint | null>(null);
  const [liveIdx, setLiveIdx] = useState(0);

  const activeRoute = data.routes.find(r => r.id === activeRouteId) || data.routes[0];
  const riskColor = liveCp ? RISK_COLORS[liveCp.final_risk] : '#f97316';

  return (
    <div className="result-screen">
      <MapView route={activeRoute} satellite={satellite}
        onArrive={() => setArrived(true)} onProgress={setProgress}
        onCheckpointChange={(cp, idx) => { setLiveCp(cp); setLiveIdx(idx); }} />

      <div className="map-top-controls">
        <button className="map-toggle" onClick={() => setSatellite(s => !s)}>
          {satellite ? '🌙 Street' : '🛰️ Satellite'}
        </button>
        <div className="progress-pill">
          <span>🚛</span>
          <div className="pbar"><div className="pfill" style={{ width: `${progress}%`, background: `linear-gradient(90deg,#f97316,${riskColor})` }} /></div>
          <span>{arrived ? '🏁' : `${progress}%`}</span>
        </div>
      </div>

      {/* 🚦 LIVE CONDITION BANNER — truck ki current state */}
      {liveCp && !arrived && (
        <div className="live-banner" style={{ borderColor: riskColor, boxShadow: `0 0 24px ${riskColor}55` }}>
          <span className="live-dot" style={{ background: riskColor }} />
          <div>
            <b style={{ color: riskColor }}>Mile {liveCp.distance_miles} · {liveCp.final_risk}</b>
            <span className="live-msg">{RISK_MSG[liveCp.final_risk]}</span>
          </div>
          <span className="live-wind">💨 {liveCp.weather_details.wind} mph</span>
        </div>
      )}

      <div className="glass-panel route-selector">
        <h4>{language === 'hi' ? 'रूट चुनें' : 'Choose Route'}</h4>
        {data.routes.map(r => (
          <button key={r.id} className={`route-opt ${r.id === activeRouteId ? 'active' : ''}`}
            onClick={() => { setActiveRouteId(r.id); setArrived(false); setProgress(0); setLiveCp(null); }}>
            <span>Route {r.id + 1}</span>
            <span className="ro-score">{r.score}</span>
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
          <div className="stat-item"><span className="stat-label">{t('duration')}</span><span className="stat-value">{(activeRoute.duration_minutes / 60).toFixed(1)} {t('hours')}</span></div>
          <div className="stat-item"><span className="stat-label">{t('riskScore')}</span><span className="stat-value">{activeRoute.score}</span></div>
        </div>
        <div className="checkpoints-list">
          <h3>Checkpoints {liveCp && !arrived && <span className="cp-live-tag">● LIVE</span>}</h3>
          {activeRoute.checkpoints.slice(0, 8).map((cp, idx) => (
            <div key={idx} className={`checkpoint-item ${idx === liveIdx && !arrived ? 'cp-active' : ''}`}
              style={idx === liveIdx && !arrived ? { borderColor: RISK_COLORS[cp.final_risk] } : {}}>
              <span>Mile {cp.distance_miles}</span>
              <span className="cp-wind">💨 {cp.weather_details.wind} mph</span>
              <span className={`risk-badge risk-${cp.final_risk.toLowerCase().replace(' ', '')}`}>{cp.final_risk}</span>
            </div>
          ))}
        </div>
        <button onClick={onClose} className="close-btn">Close</button>
      </div>
    </div>
  );
}