import { useState } from 'react';
import TripInput from './components/TripInput';
import LoadingScreen from './components/LoadingScreen';
import ResultScreen from './components/ResultScreen';
import { evaluateRoutes } from './services/api';
import { RouteResponse } from './types';
import { Language } from './utils/i18n';
import './App.css';

export default function App() {
  const [language, setLanguage] = useState<Language>('en');
  const [screen, setScreen] = useState<'input' | 'loading' | 'result'>('input');
  const [data, setData] = useState<RouteResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');

  const handleSearch = async (o: string, d: string, time: string, weight: number) => {
    setScreen('loading');
    setError(null);
    setOrigin(o);
    setDestination(d);
    
    try {
      const result = await evaluateRoutes({
        origin: o,
        destination: d,
        departure_time: time,
        load_weight: weight,
      });
      setData(result);
      setScreen('result');
    } catch (err: any) {
      setError(err.message || 'Unknown error');
    }
  };

  const handleRetry = () => {
    setError(null);
    setScreen('loading');
  };

  const handleClose = () => {
    setData(null);
    setScreen('input');
  };

  return (
    <div className="app-container">
      {/* ✅ UNIFIED LANGUAGE SLIDER */}
      <div className="unified-lang-slider">
        {(['en', 'hi', 'es', 'fr', 'de'] as Language[]).map(lang => (
          <button
            key={lang}
            className={`lang-slide-btn ${language === lang ? 'active' : ''}`}
            onClick={() => setLanguage(lang)}
          >
            {lang.toUpperCase()}
          </button>
        ))}
      </div>

      {screen === 'input' && (
        <TripInput
          language={language}
          onSearch={handleSearch}
          isLoading={false}
        />
      )}

      {screen === 'loading' && (
        <LoadingScreen
          language={language}
          origin={origin}
          destination={destination}
          error={error}
          onRetry={handleRetry}
        />
      )}

      {screen === 'result' && data && (
        <ResultScreen language={language} data={data} onClose={handleClose} />
      )}
    </div>
  );
}