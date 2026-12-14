import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { translations, Language, TranslationKey } from '../utils/i18n';

interface Props {
  language: Language;
  origin: string;
  destination: string;
  originLabel: string;
  destLabel: string;
  error: string | null;
  onRetry: () => void;
  onEdit: () => void;
}

const parse = (s: string): [number, number] => {
  const [lon, lat] = s.split(',').map(Number);
  if (Number.isFinite(lon) && Number.isFinite(lat)) return [lon, lat];
  return [-98, 39];
};

const OSM_STYLE = {
  version: 8 as const,
  sources: {
    osm: {
      type: 'raster' as const,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [{ id: 'osm', type: 'raster' as const, source: 'osm' }],
};

export default function LoadingScreen({
  language,
  origin,
  destination,
  originLabel,
  destLabel,
  error,
  onRetry,
  onEdit,
}: Props) {
  const t = (key: TranslationKey) => translations[language][key];
  const mapDiv = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (error || !mapDiv.current) return;
    const start = parse(origin);
    const end = parse(destination);
    let pulse: ReturnType<typeof setInterval>;

    const map = new maplibregl.Map({
      container: mapDiv.current,
      style: OSM_STYLE as any,
      center: [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2],
      zoom: 4,
      pitch: 40,
    });

    map.on('load', () => {
      map.addSource('line', {
        type: 'geojson',
        data: {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: [start, end] },
        },
      });
      map.addLayer({
        id: 'dash',
        type: 'line',
        source: 'line',
        paint: {
          'line-color': '#f97316',
          'line-width': 4,
          'line-dasharray': [2, 3],
          'line-opacity': 0.85,
        },
      });

      let glow = false;
      pulse = setInterval(() => {
        glow = !glow;
        if (map.getLayer('dash')) map.setPaintProperty('dash', 'line-opacity', glow ? 1 : 0.35);
      }, 500);

      const b = new maplibregl.LngLatBounds();
      b.extend(start);
      b.extend(end);
      map.fitBounds(b, { padding: 120, pitch: 40, duration: 1200 });
    });

    return () => {
      clearInterval(pulse);
      map.remove();
    };
  }, [origin, destination, error]);

  if (error) {
    return (
      <div className="loading-screen error-state">
        <div className="error-card">
          <h3>{t('error')}</h3>
          <p>{error}</p>
          <div className="error-actions">
            <button onClick={onRetry} className="retry-btn">
              {t('retry')}
            </button>
            <button onClick={onEdit} className="secondary-btn">
              {t('editTrip')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="loading-screen">
      <div ref={mapDiv} className="map-container" />
      <div className="loading-overlay">
        <div className="loading-content">
          <div className="pulsing-line" />
          <p className="loading-text">{t('searching')}</p>
          <div className="coordinates-display">
            <span>Origin: {originLabel || origin}</span>
            <span>Destination: {destLabel || destination}</span>
          </div>
          <p className="loading-sub">
            Generating 3 route options, calculating ETA checkpoints, and loading 48h corridor weather...
          </p>
        </div>
      </div>
    </div>
  );
}
