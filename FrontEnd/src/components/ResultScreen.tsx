import { useState, useRef, useEffect, useMemo, CSSProperties } from 'react';
import { RouteResponse, Checkpoint, RiskLevel } from '../types';
import { translations, Language, TranslationKey } from '../utils/i18n';
import { formatDuration, formatETA, getChips, RISK_COLORS, RISK_ORDER } from '../utils/weather';
import MapView from './MapView';
import RulesPanel from './RulesPanel';

interface Props {
  language: Language;
  onLanguageChange: (lang: Language) => void;
  data: RouteResponse;
  originLabel: string;
  destLabel: string;
  onClose: () => void;
}

const Chips = ({ cp }: { cp: Checkpoint }) => (
  <div className="wx-chips">
    {cp.weather_details.temp_f !== null && cp.weather_details.temp_f !== undefined && (
      <span className="wx-chip temp-chip">🌡️ {cp.weather_details.temp_f}°F</span>
    )}
    {getChips(cp).map(c => (
      <span
        key={c.label}
        className="wx-chip"
        style={{ borderColor: `${RISK_COLORS[c.level]}66`, color: RISK_COLORS[c.level] }}
      >
        {c.icon} {c.label} {c.value}
      </span>
    ))}
  </div>
);

export default function ResultScreen({
  language,
  onLanguageChange,
  data,
  originLabel,
  destLabel,
  onClose,
}: Props) {
  const t = (key: TranslationKey) => translations[language][key];

  const [satellite, setSatellite] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showRules, setShowRules] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(true);

  const [arrived, setArrived] = useState(false);
  const [progress, setProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [replayToken, setReplayToken] = useState(0);

  const [activeRouteId, setActiveRouteId] = useState(data.recommended_route_id);
  const [liveCp, setLiveCp] = useState<Checkpoint | null>(null);
  const [liveIdx, setLiveIdx] = useState(0);
  const [focusCheckpoint, setFocusCheckpoint] = useState<{ idx: number; token: number } | null>(null);

  const [forecastHour, setForecastHour] = useState(0);
  const [forecastPlaying, setForecastPlaying] = useState(false);

  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  const activeRoute = useMemo(
    () => data.routes.find(r => r.id === activeRouteId) || data.routes[0],
    [data.routes, activeRouteId]
  );

  const riskColor = liveCp ? RISK_COLORS[liveCp.final_risk] : '#10b981';

  // Auto-advance forecast timeline when forecastPlaying is enabled
  useEffect(() => {
    if (!forecastPlaying) return;
    const id = setInterval(() => {
      setForecastHour(h => (h >= 48 ? 0 : h + 1));
    }, 450);
    return () => clearInterval(id);
  }, [forecastPlaying]);

  // Keep active checkpoint scrolled into view during simulation
  useEffect(() => {
    if (arrived) return;
    itemRefs.current[liveIdx]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [liveIdx, arrived]);

  const handleSelectRoute = (routeId: number) => {
    setActiveRouteId(routeId);
    setArrived(false);
    setProgress(0);
    setLiveCp(null);
    setLiveIdx(0);
    setIsPlaying(true);
    setFocusCheckpoint(null);
  };

  const handleReplay = () => {
    setArrived(false);
    setProgress(0);
    setIsPlaying(true);
    setReplayToken(n => n + 1);
  };

  const cycleSpeed = () => {
    setSimSpeed(s => (s === 1 ? 2 : s === 2 ? 4 : 1));
  };

  // Compute corridor weather summary at the currently selected forecastHour
  const forecastSummary = useMemo(() => {
    const hms = activeRoute.heatmap_points || [];
    if (!hms.length) return null;
    let maxRiskIdx = 0;
    let maxWind = 0;
    let maxRain = 0;
    let maxSnow = 0;
    for (const pt of hms) {
      const tup = pt.hourly[Math.min(forecastHour, pt.hourly.length - 1)];
      if (!tup) continue;
      if (tup[0] > maxRiskIdx) maxRiskIdx = tup[0];
      if (tup[1] > maxWind) maxWind = tup[1];
      if (tup[2] > maxRain) maxRain = tup[2];
      if (tup[3] > maxSnow) maxSnow = tup[3];
    }
    const peakRisk: RiskLevel = RISK_ORDER[maxRiskIdx] || 'Low';
    const depBase = data.meta?.departure_time ? new Date(data.meta.departure_time) : new Date();
    const targetDt = new Date(depBase.getTime() + forecastHour * 3600 * 1000);
    const timeLabel = targetDt.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    return { peakRisk, maxWind, maxRain, maxSnow, timeLabel };
  }, [activeRoute, forecastHour, data.meta?.departure_time]);

  const shortPlace = (s: string) => s.split(',')[0].trim();

  return (
    <div className="result-dashboard">
      {/* LEFT DISPATCH SIDEBAR */}
      <aside className={`dispatch-sidebar ${drawerOpen ? 'open' : 'collapsed'}`}>
        <div className="sidebar-mobile-handle" onClick={() => setDrawerOpen(o => !o)}>
          <span className="handle-bar" />
          <span className="handle-label">
            {drawerOpen ? 'Hide Route Details ▾' : `Show Routes & Checkpoints (${data.routes.length}) ▴`}
          </span>
        </div>

        <div className="sidebar-top">
          <div className="sidebar-brand-row">
            <div className="brand-lockup compact">
              <span className="spotter-dots" aria-hidden="true">
                <i className="dot-red" />
                <i className="dot-teal" />
                <i className="dot-sky" />
              </span>
              <span className="brand-name">
                spotter<b>.ai</b>
              </span>
            </div>

            <div className="sidebar-top-actions">
              <select
                aria-label="Language"
                className="compact-lang-select"
                value={language}
                onChange={e => onLanguageChange(e.target.value as Language)}
              >
                <option value="en">EN</option>
                <option value="hi">HI</option>
                <option value="es">ES</option>
                <option value="fr">FR</option>
                <option value="de">DE</option>
              </select>
              <button type="button" onClick={onClose} className="edit-trip-btn">
                ← {t('editTrip')}
              </button>
            </div>
          </div>

          <div className="trip-meta-banner">
            <div className="trip-od">
              <span className="od-city">{shortPlace(originLabel)}</span>
              <span className="od-arrow">→</span>
              <span className="od-city">{shortPlace(destLabel)}</span>
            </div>
            <div className="trip-pills">
              <span>⚖️ {(data.meta?.load_weight ?? 0).toLocaleString()} lb</span>
              <span>📍 Every {data.meta?.sample_interval ?? 25} mi</span>
              {data.meta?.departure_time && <span>🕒 {formatETA(data.meta.departure_time)}</span>}
            </div>
          </div>
        </div>

        <div className="sidebar-scroll">
          {data.recommendation_reason && (
            <div className="rec-insight-box">
              <div className="rec-insight-title">⭐ {t('whyRecommended')}</div>
              <p>{data.recommendation_reason}</p>
            </div>
          )}

          <div className="section-heading">
            <span>All Route Options ({data.routes.length})</span>
            <small>Click card or map line</small>
          </div>

          <div className="route-cards-list">
            {data.routes.map((r, index) => {
              const isSelected = r.id === activeRoute.id;
              const isRec = r.id === data.recommended_route_id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleSelectRoute(r.id)}
                  className={`route-card-btn ${isSelected ? 'active' : ''}`}
                >
                  <div className="rc-head">
                    <div className="rc-title-wrap">
                      <span className="rc-num">
                        {r.name || `Route ${index + 1}`}
                      </span>
                      {isRec && <span className="rc-rec-badge">⭐ {t('recommended')}</span>}
                    </div>
                    <span className="rc-score">Risk {r.metrics.avg_risk.toFixed(2)}</span>
                  </div>

                  {r.summary && <div className="rc-summary">{r.summary}</div>}

                  <div className="rc-stats">
                    <span>📏 {r.distance_miles} mi</span>
                    <span>⏱️ {formatDuration(r.duration_mins)}</span>
                    <span>📌 {r.checkpoints.length} pts</span>
                  </div>

                  <div className="rc-risk-pills">
                    {r.metrics.no_travel_miles > 0 && (
                      <span className="rk-pill nt">No Travel: {r.metrics.no_travel_miles} mi</span>
                    )}
                    <span className={`rk-pill ${r.metrics.severe_miles > 0 ? 'sev' : 'ok'}`}>
                      Severe: {r.metrics.severe_miles} mi
                    </span>
                    <span className={`rk-pill ${r.metrics.high_miles > 0 ? 'high' : 'ok'}`}>
                      High: {r.metrics.high_miles} mi
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="section-heading">
            <span>
              {t('checkpoints')} ({activeRoute.checkpoints.length})
            </span>
            {liveCp && !arrived && <span className="cp-live-tag">● LIVE TRACK</span>}
          </div>

          <div className="checkpoints-timeline">
            {activeRoute.checkpoints.map((cp, idx) => {
              const isLive = idx === liveIdx && !arrived;
              const cpColor = RISK_COLORS[cp.final_risk];
              return (
                <div
                  key={`${activeRoute.id}-${idx}`}
                  ref={el => {
                    itemRefs.current[idx] = el;
                  }}
                  onClick={() =>
                    setFocusCheckpoint(prev => ({ idx, token: (prev?.token || 0) + 1 }))
                  }
                  className={`checkpoint-item clickable ${isLive ? 'cp-active' : ''}`}
                  style={isLive ? { borderColor: cpColor } : undefined}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setFocusCheckpoint(prev => ({ idx, token: (prev?.token || 0) + 1 }));
                    }
                  }}
                >
                  <div className="cp-top">
                    <div className="cp-mile-eta">
                      <b>Mile {cp.distance_miles}</b>
                      <span className="cp-eta-text">ETA {formatETA(cp.eta)}</span>
                    </div>
                    <span
                      className="risk-badge"
                      style={{
                        background: `${cpColor}26`,
                        color: cpColor,
                        border: `1px solid ${cpColor}55`,
                      }}
                    >
                      {cp.final_risk}
                    </span>
                  </div>

                  <Chips cp={cp} />

                  {cp.load_override && cp.override_reason && (
                    <div className="cp-override-tag">⚖️ {cp.override_reason}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </aside>

      {/* RIGHT INTERACTIVE MAP WORKSPACE */}
      <main className="map-workspace">
        <MapView
          routes={data.routes}
          activeRoute={activeRoute}
          mapboxToken={data.meta?.mapbox_token}
          satellite={satellite}
          showHeatmap={showHeatmap}
          forecastHour={forecastHour}
          isPlaying={isPlaying}
          simSpeed={simSpeed}
          replayToken={replayToken}
          focusCheckpoint={focusCheckpoint}
          onSelectRoute={handleSelectRoute}
          onArrive={() => setArrived(true)}
          onProgress={setProgress}
          onCheckpointChange={(cp, idx) => {
            setLiveCp(cp);
            setLiveIdx(idx);
          }}
        />

        {/* Top-left Map Controls */}
        <div className="map-toolbar">
          <button
            type="button"
            className={`map-tool-btn ${satellite ? 'active' : ''}`}
            onClick={() => setSatellite(s => !s)}
          >
            {satellite ? '🗺️ Street' : '🛰️ Satellite'}
          </button>
          <button
            type="button"
            className={`map-tool-btn ${showHeatmap ? 'active' : ''}`}
            onClick={() => setShowHeatmap(h => !h)}
          >
            🌦️ {t('heatmap')} {showHeatmap ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            className={`map-tool-btn ${showRules ? 'active' : ''}`}
            onClick={() => setShowRules(r => !r)}
          >
            📜 {t('rules')}
          </button>
        </div>

        {showRules && <RulesPanel language={language} onClose={() => setShowRules(false)} />}

        {/* Top-right Truck Simulation & Live Ahead Checkpoint HUD */}
        <div className="sim-hud">
          <div className="sim-controls-row">
            <button
              type="button"
              className="sim-icon-btn"
              onClick={() => {
                if (arrived) handleReplay();
                else setIsPlaying(p => !p);
              }}
              title={arrived ? 'Replay route' : isPlaying ? 'Pause truck' : 'Play truck'}
            >
              {arrived ? '↻' : isPlaying ? '⏸' : '▶'}
            </button>
            <button type="button" className="sim-speed-btn" onClick={cycleSpeed} title="Simulation speed">
              {simSpeed}x
            </button>
            <div className="pbar">
              <div
                className="pfill"
                style={{
                  width: `${progress}%`,
                  background: `linear-gradient(90deg, #0ea5e9, ${riskColor})`,
                }}
              />
            </div>
            <span className="sim-pct">{arrived ? '🏁 100%' : `${progress}%`}</span>
          </div>

          {liveCp && !arrived && (
            <div className="sim-ahead-row">
              <span className="live-dot" style={{ background: riskColor }} />
              <span>
                Ahead <b>Mile {liveCp.distance_miles}</b> ·{' '}
                <b style={{ color: riskColor }}>{liveCp.final_risk}</b> · 💨{' '}
                {liveCp.weather_details.wind} mph
              </span>
            </div>
          )}
        </div>

        {/* Bottom-center 0-48h Weather Heatmap Forecast Slider */}
        <div className="forecast-hud">
          <div className="fh-top">
            <div className="fh-title-group">
              <button
                type="button"
                className="fh-play-btn"
                onClick={() => setForecastPlaying(p => !p)}
                title={forecastPlaying ? 'Pause 48h forecast' : 'Animate 48h forecast'}
              >
                {forecastPlaying ? '⏸' : '▶'}
              </button>
              <div>
                <div className="fh-label">{t('forecastSlider')}</div>
                {forecastSummary && (
                  <div className="fh-sub">
                    {forecastSummary.timeLabel} · Peak Wind {forecastSummary.maxWind} mph
                    {forecastSummary.maxRain > 0 ? ` · Rain ${forecastSummary.maxRain} in/hr` : ''}
                    {forecastSummary.maxSnow > 0 ? ` · Snow ${forecastSummary.maxSnow} in/hr` : ''}
                  </div>
                )}
              </div>
            </div>
            <div className="fh-hour-badge">
              {forecastHour === 0 ? 'Departure (+0h)' : `+${forecastHour}h`}
            </div>
          </div>

          <input
            type="range"
            min={0}
            max={48}
            step={1}
            value={forecastHour}
            onChange={e => {
              setForecastPlaying(false);
              setForecastHour(Number(e.target.value));
            }}
            aria-label="0 to 48 hour weather forecast slider"
            className="forecast-slider"
            style={{ '--pct': `${(forecastHour / 48) * 100}%` } as CSSProperties}
          />

          <div className="fh-bottom">
            <div className="fs-ticks">
              <span>0h</span>
              <span>12h</span>
              <span>24h</span>
              <span>36h</span>
              <span>48h</span>
            </div>
            <div className="heatmap-legend" aria-label="Risk color legend">
              <span><i style={{ background: '#10b981' }} />Low</span>
              <span><i style={{ background: '#f59e0b' }} />Mod</span>
              <span><i style={{ background: '#f97316' }} />High</span>
              <span><i style={{ background: '#ef4444' }} />Severe</span>
              <span><i style={{ background: '#e11d48' }} />No Travel</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
