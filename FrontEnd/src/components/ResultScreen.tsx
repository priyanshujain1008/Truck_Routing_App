import { useState, useRef, useEffect, useMemo, CSSProperties } from 'react';
import { RouteResponse, Checkpoint, RiskLevel } from '../types';
import { translations, Language, TranslationKey } from '../utils/i18n';
import {
  formatDuration,
  formatETA,
  getChips,
  RISK_COLORS,
  RISK_ORDER,
} from '../utils/weather';
import {
  IconClock,
  IconCrosshair,
  IconLayers,
  IconPin,
  IconRadar,
  IconRain,
  IconShield,
  IconSnow,
  IconStar,
  IconSun,
  IconThermometer,
  IconWeight,
  IconWind,
} from './Icons';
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

const formatPlace = (raw: string): string => {
  const s = (raw || '').trim();
  const coordMatch = s.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (coordMatch) {
    const lon = Number(coordMatch[1]);
    const lat = Number(coordMatch[2]);
    const ns = lat >= 0 ? 'N' : 'S';
    const ew = lon >= 0 ? 'E' : 'W';
    return `${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(lon).toFixed(2)}°${ew}`;
  }
  return s.split(',')[0].trim() || s;
};

const ChipIcon = ({ label }: { label: string }) => {
  if (label === 'Snow') return <IconSnow size={12} />;
  if (label === 'Rain') return <IconRain size={12} />;
  if (label === 'Wind') return <IconWind size={12} />;
  return <IconSun size={12} />;
};

const Chips = ({ cp }: { cp: Checkpoint }) => (
  <div className="wx-chips">
    {cp.weather_details.temp_f !== null && cp.weather_details.temp_f !== undefined && (
      <span className="wx-chip temp-chip">
        <IconThermometer size={12} />
        <span>{cp.weather_details.temp_f}°F</span>
      </span>
    )}
    {getChips(cp).map(c => (
      <span
        key={c.label}
        className="wx-chip"
        style={{ borderColor: `${RISK_COLORS[c.level]}55`, color: RISK_COLORS[c.level] }}
      >
        <ChipIcon label={c.label} />
        <span>
          {c.label} {c.value}
        </span>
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
  const [onlyElevated, setOnlyElevated] = useState(false);

  const [arrived, setArrived] = useState(false);
  const [progress, setProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [replayToken, setReplayToken] = useState(0);
  const [fitRouteToken, setFitRouteToken] = useState(0);

  const [activeRouteId, setActiveRouteId] = useState(data.recommended_route_id);
  const [liveCp, setLiveCp] = useState<Checkpoint | null>(null);
  const [liveIdx, setLiveIdx] = useState(0);
  const [focusCheckpoint, setFocusCheckpoint] = useState<{ idx: number; token: number } | null>(null);

  const [forecastHour, setForecastHour] = useState(0);
  const [forecastPlaying, setForecastPlaying] = useState(false);

  const itemRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const activeRoute = useMemo(
    () => data.routes.find(r => r.id === activeRouteId) || data.routes[0],
    [data.routes, activeRouteId]
  );

  const riskColor = liveCp ? RISK_COLORS[liveCp.final_risk] : '#10b981';

  useEffect(() => {
    if (!forecastPlaying) return;
    const id = setInterval(() => {
      setForecastHour(h => (h >= 48 ? 0 : h + 1));
    }, 450);
    return () => clearInterval(id);
  }, [forecastPlaying]);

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
    setOnlyElevated(false);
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

  const elevatedCount = useMemo(
    () => activeRoute.checkpoints.filter(c => c.final_risk !== 'Low').length,
    [activeRoute.checkpoints]
  );

  const visibleCheckpoints = useMemo(() => {
    const mapped = activeRoute.checkpoints.map((cp, idx) => ({ cp, idx }));
    return onlyElevated ? mapped.filter(x => x.cp.final_risk !== 'Low') : mapped;
  }, [activeRoute.checkpoints, onlyElevated]);

  const riskBreakdown = useMemo(() => {
    const total = Math.max(activeRoute.distance_miles, 1);
    const m = activeRoute.metrics;
    const low = m.low_miles ?? Math.max(0, total - (m.moderate_miles || 0) - m.high_miles - m.severe_miles - m.no_travel_miles);
    const mod = m.moderate_miles ?? 0;
    return [
      { key: 'Low', val: low, color: RISK_COLORS.Low },
      { key: 'Moderate', val: mod, color: RISK_COLORS.Moderate },
      { key: 'High', val: m.high_miles, color: RISK_COLORS.High },
      { key: 'Severe', val: m.severe_miles, color: RISK_COLORS.Severe },
      { key: 'No Travel', val: m.no_travel_miles, color: RISK_COLORS['No Travel'] },
    ].map(s => ({ ...s, pct: (s.val / total) * 100 }));
  }, [activeRoute]);

  const isActiveRec = activeRoute.id === data.recommended_route_id;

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

        {/* Fixed Top Header */}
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
              <span className="od-city" title={originLabel}>
                {formatPlace(originLabel)}
              </span>
              <span className="od-arrow" aria-hidden="true">→</span>
              <span className="od-city" title={destLabel}>
                {formatPlace(destLabel)}
              </span>
            </div>
            <div className="trip-pills">
              <span>
                <IconWeight size={12} />
                {(data.meta?.load_weight ?? 0).toLocaleString()} lb
              </span>
              <span>
                <IconPin size={12} />
                Every {data.meta?.sample_interval ?? 25} mi
              </span>
              {data.meta?.departure_time && (
                <span>
                  <IconClock size={12} />
                  {formatETA(data.meta.departure_time)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Pinned Route Comparison Dock (always visible while scrolling checkpoints) */}
        <div className="route-switcher-dock">
          <div className="route-tabs-grid" role="tablist" aria-label="Route Options">
            {data.routes.map((r, index) => {
              const isSelected = r.id === activeRoute.id;
              const isRec = r.id === data.recommended_route_id;
              const tabRiskColor =
                r.metrics.no_travel_miles > 0
                  ? RISK_COLORS['No Travel']
                  : r.metrics.severe_miles > 0
                  ? RISK_COLORS.Severe
                  : r.metrics.high_miles > 0
                  ? RISK_COLORS.High
                  : RISK_COLORS.Low;

              return (
                <button
                  key={r.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleSelectRoute(r.id)}
                  className={`route-tab-pill ${isSelected ? 'active' : ''}`}
                >
                  <div className="rt-top">
                    <span className="rt-name">
                      <i className="rt-dot" style={{ background: tabRiskColor }} />
                      {r.name || `Route ${index + 1}`}
                    </span>
                    {isRec && (
                      <span className="rt-star" title={t('recommended')}>
                        <IconStar size={11} />
                      </span>
                    )}
                  </div>
                  <div className="rt-metrics">
                    <span>{r.distance_miles} mi</span>
                    <span>·</span>
                    <span>{formatDuration(r.duration_mins)}</span>
                  </div>
                  <div className="rt-risk-line">
                    Risk {r.metrics.avg_risk.toFixed(2)}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="active-route-card">
            <div className="arc-head">
              <div className="arc-title-group">
                <span className="arc-name">{activeRoute.name || 'Selected Route'}</span>
                {isActiveRec && (
                  <span className="rc-rec-badge">
                    <IconStar size={10} /> {t('recommended')}
                  </span>
                )}
              </div>
              <span className="arc-score">Avg Risk {activeRoute.metrics.avg_risk.toFixed(2)}/5</span>
            </div>

            {activeRoute.summary && <div className="arc-summary">{activeRoute.summary}</div>}

            <div className="risk-spectrum-bar" title="Corridor risk distribution by mileage">
              {riskBreakdown.map(seg =>
                seg.pct > 0 ? (
                  <div
                    key={seg.key}
                    className="risk-spectrum-seg"
                    style={{ width: `${seg.pct}%`, background: seg.color }}
                    title={`${seg.key}: ${seg.val.toFixed(1)} mi (${seg.pct.toFixed(0)}%)`}
                  />
                ) : null
              )}
            </div>

            <div className="rc-risk-pills">
              {activeRoute.metrics.no_travel_miles > 0 && (
                <span className="rk-pill nt">No Travel: {activeRoute.metrics.no_travel_miles} mi</span>
              )}
              <span className={`rk-pill ${activeRoute.metrics.severe_miles > 0 ? 'sev' : 'ok'}`}>
                Severe: {activeRoute.metrics.severe_miles} mi
              </span>
              <span className={`rk-pill ${activeRoute.metrics.high_miles > 0 ? 'high' : 'ok'}`}>
                High: {activeRoute.metrics.high_miles} mi
              </span>
              <span className="rk-pill neutral">{activeRoute.checkpoints.length} checkpoints</span>
            </div>

            {isActiveRec && data.recommendation_reason && (
              <div className="rec-insight-inline">
                <span className="rec-tag">{t('whyRecommended')}:</span> {data.recommendation_reason}
              </div>
            )}
          </div>
        </div>

        {/* Independently Scrollable Checkpoints Rail */}
        <div className="checkpoints-scroll">
          <div className="section-heading sticky-cp-head">
            <div className="sh-left">
              <span>
                {t('checkpoints')} ({visibleCheckpoints.length})
              </span>
              {liveCp && !arrived && <span className="cp-live-tag">● LIVE</span>}
            </div>

            {elevatedCount > 0 && (
              <button
                type="button"
                className={`cp-filter-btn ${onlyElevated ? 'active' : ''}`}
                onClick={() => setOnlyElevated(v => !v)}
              >
                {onlyElevated ? 'Show All' : `Alerts (${elevatedCount})`}
              </button>
            )}
          </div>

          <div className="checkpoints-timeline">
            {visibleCheckpoints.map(({ cp, idx }) => {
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
                  <span
                    className="cp-rail-node"
                    style={{
                      background: isLive ? cpColor : '#11151e',
                      borderColor: cpColor,
                      boxShadow: isLive ? `0 0 10px ${cpColor}` : undefined,
                    }}
                  />
                  <div className="cp-top">
                    <div className="cp-mile-eta">
                      <b>Mile {cp.distance_miles}</b>
                      <span className="cp-eta-text">ETA {formatETA(cp.eta)}</span>
                    </div>
                    <span
                      className="risk-badge"
                      style={{
                        background: `${cpColor}1f`,
                        color: cpColor,
                        border: `1px solid ${cpColor}4d`,
                      }}
                    >
                      {cp.final_risk}
                    </span>
                  </div>

                  <Chips cp={cp} />

                  {cp.load_override && cp.override_reason && (
                    <div className="cp-override-tag">{cp.override_reason}</div>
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
          fitRouteToken={fitRouteToken}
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
            <IconLayers size={14} />
            <span>{satellite ? 'Street' : 'Satellite'}</span>
          </button>
          <button
            type="button"
            className={`map-tool-btn ${showHeatmap ? 'active' : ''}`}
            onClick={() => setShowHeatmap(h => !h)}
          >
            <IconRadar size={14} />
            <span>
              {t('heatmap')} {showHeatmap ? 'On' : 'Off'}
            </span>
          </button>
          <button
            type="button"
            className={`map-tool-btn ${showRules ? 'active' : ''}`}
            onClick={() => setShowRules(r => !r)}
          >
            <IconShield size={14} />
            <span>{t('rules')}</span>
          </button>
          <button
            type="button"
            className="map-tool-btn"
            onClick={() => setFitRouteToken(n => n + 1)}
            title="Fit full route corridor"
          >
            <IconCrosshair size={14} />
            <span>Fit Route</span>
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
                  background: `linear-gradient(90deg, #22d3ee, ${riskColor})`,
                }}
              />
            </div>
            <span className="sim-pct">{arrived ? '100%' : `${progress}%`}</span>
          </div>

          {liveCp && !arrived && (
            <div className="sim-ahead-row">
              <span className="live-dot" style={{ background: riskColor }} />
              <span>
                Ahead <b>Mile {liveCp.distance_miles}</b> ·{' '}
                <b style={{ color: riskColor }}>{liveCp.final_risk}</b> ·{' '}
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
