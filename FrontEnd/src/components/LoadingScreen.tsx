import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { translations, Language, TranslationKey } from '../utils/i18n';

interface Props {
  language: Language;
  origin: string;
  destination: string;
  error: string | null;
  onRetry: () => void;
}

const parse = (s: string): [number, number] => {
  const [lon, lat] = s.split(',').map(Number);
  return [lon || -98, lat || 39];
};

const OSM_STYLE = {
  version: 8 as const,
  sources: {
    osm: {
      type: 'raster' as const,
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256, maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [{ id: 'osm', type: 'raster' as const, source: 'osm' }],
};

export default function LoadingScreen({ language, origin, destination, error, onRetry }: Props) {
  const t = (key: TranslationKey) => translations[language][key];
  const mapDiv = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (error || !mapDiv.current) return;
    const start = parse(origin);
    const end = parse(destination);
    let radarTimer: ReturnType<typeof setTimeout>;

    const map = new maplibregl.Map({
      container: mapDiv.current,
      style: OSM_STYLE as any,
      center: start, zoom: 5, pitch: 50,
    });

    map.on('load', () => {
      map.addSource('line', {
        type: 'geojson',
        data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [start, end] } },
      });
      map.addLayer({
        id: 'dash', type: 'line', source: 'line',
        paint: { 'line-color': '#ef4444', 'line-width': 5, 'line-dasharray': [2, 3], 'line-opacity': 0.9 },
      });
      let glow = false;
      const pulse = setInterval(() => {
        glow = !glow;
        if (map.getLayer('dash')) map.setPaintProperty('dash', 'line-opacity', glow ? 1 : 0.35);
      }, 600);

      const mkPin = (emoji: string) => {
        const el = document.createElement('div');
        el.className = 'map-pin';
        el.textContent = emoji;
        return el;
      };
      new maplibregl.Marker({ element: mkPin('🚩') }).setLngLat(start).addTo(map);
      new maplibregl.Marker({ element: mkPin('🏁') }).setLngLat(end).addTo(map);

      // ✅ RADAR = MARKER → hamesha flag ke saath, kabhi beech mein nahi
      const radarEl = document.createElement('div');
      radarEl.className = 'radar-overlay';
      radarEl.innerHTML = `
        <div class="radar-circle"></div>
        <div class="radar-circle delay-1"></div>
        <div class="radar-circle delay-2"></div>`;
      const radar = new maplibregl.Marker({ element: radarEl, anchor: 'center' })
        .setLngLat(start).addTo(map);

      // 3 sec 🚩 pe scan → fade → 🏁 pe scan
      radarTimer = setTimeout(() => {
        radarEl.classList.add('radar-jump');          // fade out
        map.flyTo({ center: end, zoom: 6, pitch: 50, duration: 2500 });
        setTimeout(() => {
          radar.setLngLat(end);                       // teleport (no middle path)
          radarEl.classList.remove('radar-jump');     // fade in at 🏁
        }, 400);
      }, 3000);

      setTimeout(() => {
        const b = new maplibregl.LngLatBounds();
        b.extend(start); b.extend(end);
        map.fitBounds(b, { padding: { top: 140, bottom: 160, left: 80, right: 80 }, pitch: 45, duration: 2000 });
      }, 6000);

      return () => { clearInterval(pulse); clearTimeout(radarTimer); };
    });

    return () => { map.remove(); };
  }, [origin, destination, error]);

  if (error) {
    return (
      <div className="loading-screen error-state">
        <div className="error-card">
          <h3>{t('error')}</h3>
          <p>{error}</p>
          <button onClick={onRetry} className="retry-btn">{t('retry')}</button>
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
            <span>🚩 {origin}</span>
            <span>🏁 {destination}</span>
          </div>
        </div>
      </div>
      <div className="loading-truck-scene">
        <div className="loading-road">
          <div className="road-line" /><div className="road-line" /><div className="road-line" />
        </div>
        <div className="big-truck-3d">🚛</div>
      </div>
    </div>
  );
}