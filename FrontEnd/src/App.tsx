import { useState } from 'react';
import TripInput from './components/TripInput';
import LoadingScreen from './components/LoadingScreen';
import ResultScreen from './components/ResultScreen';
import { evaluateRoutes } from './services/api';
import { RouteResponse, SampleInterval, TripParams } from './types';
import { Language } from './utils/i18n';
import './App.css';

const isRawCoords = (s?: string) =>
  Boolean(s && /^\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*$/.test(s));

export default function App() {
  const [language, setLanguage] = useState<Language>('en');
  const [screen, setScreen] = useState<'input' | 'loading' | 'result'>('input');
  const [data, setData] = useState<RouteResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastParams, setLastParams] = useState<TripParams | null>(null);
  const [labels, setLabels] = useState({ origin: '', destination: '' });

  const runSearch = async (params: TripParams) => {
    setScreen('loading');
    setError(null);
    setLastParams(params);

    try {
      const result = await evaluateRoutes(params);
      setData(result);
      setScreen('result');
    } catch (err: any) {
      setError(err.message || 'Unknown error occurred while evaluating routes.');
    }
  };

  const handleSearch = (
    origin: string,
    destination: string,
    originLabel: string,
    destLabel: string,
    time: string,
    weight: number,
    sampleInterval: SampleInterval
  ) => {
    setLabels({ origin: originLabel, destination: destLabel });
    runSearch({
      origin,
      destination,
      departure_time: time,
      load_weight: weight,
      sample_interval: sampleInterval,
    });
  };

  const handleRetry = () => {
    if (lastParams) {
      runSearch(lastParams);
    } else {
      setScreen('input');
    }
  };

  const handleClose = () => {
    setData(null);
    setError(null);
    setScreen('input');
  };

  return (
    <div className="app-container">
      {screen === 'input' && (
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
      )}

      {screen === 'input' && (
        <TripInput language={language} onSearch={handleSearch} isLoading={screen === 'loading'} />
      )}

      {screen === 'loading' && (
        <LoadingScreen
          language={language}
          origin={lastParams?.origin || ''}
          destination={lastParams?.destination || ''}
          originLabel={labels.origin}
          destLabel={labels.destination}
          error={error}
          onRetry={handleRetry}
          onEdit={handleClose}
        />
      )}

      {screen === 'result' && data && (
        <ResultScreen
          language={language}
          onLanguageChange={setLanguage}
          data={data}
          originLabel={
            !isRawCoords(data.meta?.origin_label) && data.meta?.origin_label
              ? data.meta.origin_label
              : labels.origin || data.meta?.origin_label || ''
          }
          destLabel={
            !isRawCoords(data.meta?.destination_label) && data.meta?.destination_label
              ? data.meta.destination_label
              : labels.destination || data.meta?.destination_label || ''
          }
          onClose={handleClose}
        />
      )}
    </div>
  );
}
