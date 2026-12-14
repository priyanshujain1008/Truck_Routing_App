import { useState, useEffect } from 'react';
import { translations, Language, TranslationKey } from '../utils/i18n';
import SearchInput from './SearchInput';

interface Props {
  language: Language;
  onSearch: (origin: string, destination: string, time: string, weight: number) => void;
  isLoading: boolean;
}

const SLOGANS: Record<Language, string[]> = {
  en: ['Drive Smart. Drive Safe.', 'Weather Doesn\'t Wait. Neither Should You.', 'Every Mile Calculated. Every Risk Predicted.', 'Beat the Storm Before It Beats You.', 'Your Family Is Waiting. Arrive Safe.'],
  hi: ['समझदारी से चलाओ, सुरक्षित रहो।', 'मौसम नहीं रुकता, तुम्हें भी नहीं रुकना चाहिए।', 'हर मील गिना हुआ, हर खतरा पहले से पता।', 'तूफ़ान से पहले, तूफ़ान की खबर।', 'घर पर कोई इंतज़ार कर रहा है, सुरक्षित पहुँचो।'],
  es: ['Conduce Inteligente. Conduce Seguro.', 'El Clima No Espera. Tú Tampoco Deberías.', 'Cada Milla Calculada. Cada Riesgo Predicho.', 'Gánale a la Tormenta.', 'Tu Familia Te Espera. Llega Seguro.'],
  fr: ['Conduisez Intelligent. Conduisez Sûr.', 'La Météo N\'attend Pas. Vous Non Plus.', 'Chaque Mile Calculé. Chaque Risque Prédit.', 'Devancez la Tempête.', 'Votre Famille Vous Attend. Arrivez en Sécurité.'],
  de: ['Fahre Klug. Fahre Sicher.', 'Das Wetter Wartet Nicht. Du Auch Nicht.', 'Jede Meile Berechnet. Jedes Risiko Vorhergesagt.', 'Sei Schneller als der Sturm.', 'Deine Familie Wartet. Komm Sicher An.'],
};

export default function TripInput({ language, onSearch, isLoading }: Props) {
  const t = (key: TranslationKey) => translations[language][key];
  const [origin, setOrigin] = useState('-87.6298,41.8781');
  const [destination, setDestination] = useState('-104.9903,39.7392');
  const [time, setTime] = useState('2026-12-14T08:00');
  const [weight, setWeight] = useState(45000);
  const [sloganIdx, setSloganIdx] = useState(0);
  const slogans = SLOGANS[language];

  useEffect(() => {
    const id = setInterval(() => setSloganIdx(i => (i + 1) % slogans.length), 3000);
    return () => clearInterval(id);
  }, [slogans.length]);

  const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); onSearch(origin, destination, time, weight); };

  const handleGPS = () => {
    if (navigator.geolocation) navigator.geolocation.getCurrentPosition(
      p => setOrigin(`${p.coords.longitude},${p.coords.latitude}`),
      err => console.error(err));
  };

  return (
    <div className="hero-page">
      <div className="hero">
        <h1 className="hero-title">STORM<span>NAV</span></h1>
        <p className="hero-slogan" key={sloganIdx}>{slogans[sloganIdx]}</p>

        <div className="hero-highway" aria-hidden="true">
          <span className="hw-cloud">⛈️</span>
          <span className="hw-truck">🚛</span>
          <div className="hw-road" />
        </div>

        <div className="hero-features">
          <div className="feat"><span>🛰️</span><b>Live Weather</b><small>25-mile checkpoints</small></div>
          <div className="feat"><span>🗺️</span><b>3 Routes</b><small>compared & ranked</small></div>
          <div className="feat"><span>🚛</span><b>3D Journey</b><small>real-time tracking</small></div>
          <div className="feat"><span>📜</span><b>Risk Rules</b><small>wind · snow · load</small></div>
        </div>
      </div>

      <div className="slogan-marquee" aria-hidden="true">
        <div className="marquee-track">
          {[...slogans, ...slogans].map((s, i) => <span key={i}>⚡ {s}</span>)}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="trip-input-form">
        <h2 className="form-title">{t('appTitle')}</h2>
        <SearchInput label={t('startPlace')} value={origin} onChange={setOrigin} placeholder="e.g. Chicago, IL" />
        <button type="button" onClick={handleGPS} className="gps-btn">📍 {t('useCurrentLocation')}</button>
        <SearchInput label={t('endPlace')} value={destination} onChange={setDestination} placeholder="e.g. Denver, CO" />

        <div className="input-row">
          <div className="input-group">
            <label className="input-label">{t('departureTime')}</label>
            <input type="datetime-local" value={time} onChange={e => setTime(e.target.value)} className="input-field" required />
          </div>
          <div className="input-group">
            <label className="input-label">{t('loadWeight')}</label>
            <input type="number" value={weight} onChange={e => setWeight(Number(e.target.value))} className="input-field" required />
          </div>
        </div>

        <div className="rules-inline">
          <h4>📜 {language === 'hi' ? 'रूटिंग नियम' : 'How Risk Is Calculated'}</h4>
          <div className="rules-grid">
            <div><b>🌬️ Wind:</b> &lt;25 Low · 25-35 Mod · 35-45 High · 45-50 Severe · &gt;50 No Travel</div>
            <div><b>❄️ Snow:</b> &lt;2 Low · 2-6 Mod · 6-12 High · &gt;12 Severe</div>
            <div><b>⚖️ Load:</b> &gt;40k = ×1.6 · 25-40k = ×1.3 · 10-25k = ×1.1</div>
          </div>
        </div>

        <button type="submit" disabled={isLoading} className="find-route-btn">
          {isLoading ? t('searching') : '⚡ ' + t('findRoute')}
        </button>
      </form>

      <div className="stats-ticker">
        <div className="stat-item-ticker"><b>10,000+</b><small>Routes Analyzed</small></div>
        <div className="stat-item-ticker"><b>99.9%</b><small>Safety Score</small></div>
        <div className="stat-item-ticker"><b>50+</b><small>Countries Covered</small></div>
      </div>
    </div>
  );
}