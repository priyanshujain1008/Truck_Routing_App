import { useState } from 'react';
import { SampleInterval } from '../types';
import { translations, Language, TranslationKey } from '../utils/i18n';
import { IconCrosshair, IconWeight } from './Icons';
import SearchInput from './SearchInput';

interface Props {
  language: Language;
  onSearch: (
    origin: string,
    destination: string,
    originLabel: string,
    destLabel: string,
    time: string,
    weight: number,
    sampleInterval: SampleInterval
  ) => void;
  isLoading: boolean;
}

const getDefaultDeparture = () => {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const ROUTE_PRESETS = [
  {
    name: 'Chicago → Denver',
    origin: '-87.6298,41.8781',
    originLabel: 'Chicago, Illinois, United States',
    dest: '-104.9903,39.7392',
    destLabel: 'Denver, Colorado, United States',
  },
  {
    name: 'Seattle → Salt Lake',
    origin: '-122.3321,47.6062',
    originLabel: 'Seattle, Washington, United States',
    dest: '-111.8910,40.7608',
    destLabel: 'Salt Lake City, Utah, United States',
  },
  {
    name: 'Dallas → Atlanta',
    origin: '-96.7970,32.7767',
    originLabel: 'Dallas, Texas, United States',
    dest: '-84.3880,33.7490',
    destLabel: 'Atlanta, Georgia, United States',
  },
];

const WEIGHT_PRESETS = [20000, 35000, 45000, 65000];
const INTERVALS: SampleInterval[] = [10, 25, 50];

export default function TripInput({ language, onSearch, isLoading }: Props) {
  const t = (key: TranslationKey) => translations[language][key];

  const [origin, setOrigin] = useState('-87.6298,41.8781');
  const [originLabel, setOriginLabel] = useState('Chicago, Illinois, United States');
  const [destination, setDestination] = useState('-104.9903,39.7392');
  const [destLabel, setDestLabel] = useState('Denver, Colorado, United States');
  const [time, setTime] = useState(getDefaultDeparture);
  const [weight, setWeight] = useState(45000);
  const [sampleInterval, setSampleInterval] = useState<SampleInterval>(25);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const isoTime = time ? new Date(time).toISOString() : new Date().toISOString();
    onSearch(origin, destination, originLabel, destLabel, isoTime, weight, sampleInterval);
  };

  const handleSwap = () => {
    setOrigin(destination);
    setOriginLabel(destLabel);
    setDestination(origin);
    setDestLabel(originLabel);
  };

  const handleGPS = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      p => {
        const coords = `${p.coords.longitude.toFixed(5)},${p.coords.latitude.toFixed(5)}`;
        setOrigin(coords);
        setOriginLabel(`Current GPS (${p.coords.latitude.toFixed(3)}, ${p.coords.longitude.toFixed(3)})`);
      },
      err => console.error('GPS Error:', err)
    );
  };

  const loadRuleNotice =
    weight > 40000
      ? 'Heavy Load (>40,000 lb): 35–44 mph wind → Severe · 45–54 mph → No Travel'
      : weight > 30000
      ? 'Mid-Heavy Load (>30,000 lb): 45–54 mph wind → No Travel'
      : 'Standard Load (≤30,000 lb): ≥55 mph wind → No Travel';

  return (
    <div className="dispatch-landing">
      <header className="landing-header">
        <div className="brand-lockup">
          <span className="spotter-dots" aria-hidden="true">
            <i className="dot-red" />
            <i className="dot-teal" />
            <i className="dot-sky" />
          </span>
          <span className="brand-name">
            spotter<b>.ai</b>
          </span>
          <span className="brand-tag">Weather-Aware Freight Routing</span>
        </div>
      </header>

      <main className="landing-grid">
        {/* Left: Dispatch Form */}
        <section className="dispatch-card">
          <div className="card-head">
            <h1>{t('appTitle')}</h1>
            <p>
              Compare 3 live driving routes with ETA-synced weather checkpoints, load-weight risk overrides, and a 48-hour corridor forecast heatmap.
            </p>
          </div>

          <div className="preset-bar">
            <span className="preset-label">Quick Routes:</span>
            {ROUTE_PRESETS.map(p => (
              <button
                key={p.name}
                type="button"
                className={`preset-chip ${origin === p.origin && destination === p.dest ? 'active' : ''}`}
                onClick={() => {
                  setOrigin(p.origin);
                  setOriginLabel(p.originLabel);
                  setDestination(p.dest);
                  setDestLabel(p.destLabel);
                }}
              >
                {p.name}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="dispatch-form">
            <div className="route-inputs-wrap">
              <SearchInput
                label={t('startPlace')}
                value={origin}
                displayValue={originLabel}
                onChange={(v, lbl) => {
                  setOrigin(v);
                  setOriginLabel(lbl);
                }}
                placeholder="City, state, or address..."
                rightAction={
                  <button type="button" onClick={handleGPS} className="inline-action-btn">
                    <IconCrosshair size={12} />
                    <span>{t('useCurrentLocation')}</span>
                  </button>
                }
              />

              <button
                type="button"
                onClick={handleSwap}
                className="swap-route-btn"
                title="Swap origin and destination"
                aria-label="Swap origin and destination"
              >
                ⇅
              </button>

              <SearchInput
                label={t('endPlace')}
                value={destination}
                displayValue={destLabel}
                onChange={(v, lbl) => {
                  setDestination(v);
                  setDestLabel(lbl);
                }}
                placeholder="City, state, or address..."
              />
            </div>

            <div className="input-row">
              <div className="input-group">
                <label className="input-label">{t('departureTime')}</label>
                <input
                  type="datetime-local"
                  value={time}
                  onChange={e => setTime(e.target.value)}
                  className="input-field"
                  required
                />
              </div>

              <div className="input-group">
                <label className="input-label">{t('loadWeight')}</label>
                <input
                  type="number"
                  min={0}
                  max={160000}
                  step={500}
                  value={weight}
                  onChange={e => setWeight(Math.max(0, Number(e.target.value)))}
                  className="input-field"
                  required
                />
                <div className="chip-row">
                  {WEIGHT_PRESETS.map(w => (
                    <button
                      key={w}
                      type="button"
                      className={`mini-chip ${weight === w ? 'active' : ''}`}
                      onClick={() => setWeight(w)}
                    >
                      {(w / 1000).toFixed(0)}k lb
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="input-group">
              <div className="input-label-row">
                <label className="input-label">{t('sampleInterval')}</label>
                <span className="label-hint">ETA-synced checkpoints</span>
              </div>
              <div className="segmented-control" role="group" aria-label="Checkpoint Sampling Interval">
                {INTERVALS.map(iv => (
                  <button
                    key={iv}
                    type="button"
                    className={`seg-btn ${sampleInterval === iv ? 'active' : ''}`}
                    onClick={() => setSampleInterval(iv)}
                  >
                    Every {iv} miles
                  </button>
                ))}
              </div>
            </div>

            <div className={`load-notice ${weight > 30000 ? 'elevated' : ''}`}>
              <IconWeight size={15} />
              <span>{loadRuleNotice}</span>
            </div>

            <button type="submit" disabled={isLoading} className="find-route-btn">
              {isLoading ? t('searching') : t('findRoute')}
            </button>
          </form>
        </section>

        {/* Right: Capabilities & Exact PDF Risk Matrix */}
        <aside className="info-column">
          <div className="feature-strip">
            <div className="feature-pill">
              <b>3 Routes</b>
              <span>Compared simultaneously on map</span>
            </div>
            <div className="feature-pill">
              <b>10 / 25 / 50 mi</b>
              <span>ETA-matched weather sampling</span>
            </div>
            <div className="feature-pill">
              <b>0–48h Heatmap</b>
              <span>Interactive corridor forecast</span>
            </div>
          </div>

          <div className="rules-matrix-card">
            <h3>Weather Risk Thresholds</h3>
            <div className="matrix-table-wrap">
              <table className="matrix-table">
                <thead>
                  <tr>
                    <th>Condition</th>
                    <th className="th-low">Low</th>
                    <th className="th-mod">Mod</th>
                    <th className="th-high">High</th>
                    <th className="th-sev">Severe</th>
                    <th className="th-no">No Travel</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Wind (mph)</td>
                    <td>&lt;25</td>
                    <td>25–34</td>
                    <td>35–44</td>
                    <td>45–54</td>
                    <td>≥55</td>
                  </tr>
                  <tr>
                    <td>Rain (in/hr)</td>
                    <td>&lt;0.10</td>
                    <td>0.10–0.25</td>
                    <td>0.25–0.50</td>
                    <td>0.50–1.00</td>
                    <td>&gt;1.00</td>
                  </tr>
                  <tr>
                    <td>Snow (in/hr)</td>
                    <td>&lt;0.5</td>
                    <td>0.5–1.0</td>
                    <td>1.0–2.0</td>
                    <td>2.0–3.0</td>
                    <td>&gt;3.0</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="load-rules-list">
              <h4>Load-Weight Overrides</h4>
              <ul>
                <li><span className="lr-tag nt">No Travel</span> Wind ≥ 55 mph (any load)</li>
                <li><span className="lr-tag nt">No Travel</span> Wind 45–54 mph + &gt;30,000 lb load</li>
                <li><span className="lr-tag sev">Severe</span> Wind 35–44 mph + &gt;40,000 lb load</li>
              </ul>
            </div>

            <div className="ranking-order-box">
              <h4>Route Recommendation Priority</h4>
              <p>1. Fewest Severe mi → 2. Fewest High mi → 3. Lowest avg risk → 4. Shortest travel time</p>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
