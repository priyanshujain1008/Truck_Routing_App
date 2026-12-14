import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { Route, RiskLevel, Checkpoint } from '../types';

maplibregl.setWorkerUrl(workerUrl);

interface Props {
  route: Route;
  satellite: boolean;
  onArrive?: () => void;
  onProgress?: (pct: number) => void;
  onCheckpointChange?: (cp: Checkpoint | null, idx: number) => void;
}

const COLORS: Record<RiskLevel, string> = {
  'Low': '#10b981', 'Moderate': '#f59e0b', 'High': '#f97316',
  'Severe': '#ef4444', 'No Travel': '#dc2626',
};

const getBearing = (a: [number, number], b: [number, number]) => {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b[0] - a[0])) * Math.cos(toRad(b[1]));
  const x = Math.cos(toRad(a[1])) * Math.sin(toRad(b[1])) -
    Math.sin(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.cos(toRad(b[0] - a[0]));
  return (Math.atan2(y, x) * 180) / Math.PI;
};

const OSM = {
  version: 8 as const,
  sources: { osm: { type: 'raster' as const, tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap' } },
  layers: [{ id: 'osm', type: 'raster' as const, source: 'osm' }],
};
const SAT = {
  version: 8 as const,
  sources: { sat: { type: 'raster' as const, tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256 } },
  layers: [
    { id: 'bg', type: 'background' as const, paint: { 'background-color': '#0f172a' } },
    { id: 'sat', type: 'raster' as const, source: 'sat' },
  ],
};

const TruckSVG = (c: string) => `<svg viewBox="0 0 64 64" width="56" height="56">
  <rect x="16" y="8" width="32" height="48" rx="6" fill="${c}" stroke="#fff" stroke-width="3"/>
  <rect x="20" y="10" width="24" height="13" rx="4" fill="rgba(0,0,0,0.3)"/>
  <rect x="22" y="12" width="20" height="6" rx="2" fill="#e0f2fe"/>
  <rect x="11" y="15" width="6" height="10" rx="3" fill="#1e293b"/>
  <rect x="47" y="15" width="6" height="10" rx="3" fill="#1e293b"/>
  <rect x="11" y="40" width="6" height="10" rx="3" fill="#1e293b"/>
  <rect x="47" y="40" width="6" height="10" rx="3" fill="#1e293b"/>
</svg>`;

export default function MapView({ route, satellite, onArrive, onProgress, onCheckpointChange }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const coords = route.geometry.coordinates;
    const cps = route.checkpoints;
    mapRef.current?.remove();

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: (satellite ? SAT : OSM) as any,
      center: coords[0], zoom: 5, pitch: 50,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl(), 'bottom-right');

    map.on('load', () => {
      ['route-glow', 'route-casing', 'route-line', 'cp-dots', 'active-cp'].forEach(id => {
        if (map.getLayer(id)) map.removeLayer(id);
      });
      ['route', 'checkpoints', 'active-cp'].forEach(id => {
        if (map.getSource(id)) map.removeSource(id);
      });

      map.addSource('route', {
        type: 'geojson',
        data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } },
      });

      // ✅ BLUE LINE: glow → casing → core
      map.addLayer({
        id: 'route-glow', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#1a73e8', 'line-width': 24, 'line-opacity': 0.3, 'line-blur': 6 },
      });
      map.addLayer({
        id: 'route-casing', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0b57d0', 'line-width': 16, 'line-opacity': 1 },
      });
      map.addLayer({
        id: 'route-line', type: 'line', source: 'route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#4285f4', 'line-width': 10, 'line-opacity': 1 },
      });

      map.addSource('checkpoints', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: cps.map(cp => ({
            type: 'Feature' as const,
            properties: { color: COLORS[cp.final_risk] },
            geometry: { type: 'Point' as const, coordinates: [cp.lon, cp.lat] },
          })),
        },
      });
      map.addLayer({
        id: 'cp-dots', type: 'circle', source: 'checkpoints',
        paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
      });

      map.addSource('active-cp', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'active-cp', type: 'circle', source: 'active-cp',
        paint: { 'circle-radius': 18, 'circle-color': 'rgba(66,133,244,0.3)', 'circle-stroke-color': '#4285f4', 'circle-stroke-width': 3 },
      });

      // ✅ BUG FIX: bina second argument ke = layer TOP pe (raster ke UPAR)
      ['route-glow', 'route-casing', 'route-line', 'cp-dots', 'active-cp'].forEach(id => map.moveLayer(id));

      const mkPin = (e: string) => { const el = document.createElement('div'); el.className = 'map-pin'; el.textContent = e; return el; };
      new maplibregl.Marker({ element: mkPin('🚩') }).setLngLat(coords[0]).addTo(map);
      new maplibregl.Marker({ element: mkPin('🏁') }).setLngLat(coords[coords.length - 1]).addTo(map);

      const isMobile = window.innerWidth < 768;
      const bounds = new maplibregl.LngLatBounds();
      coords.forEach(c => bounds.extend(c));
      map.fitBounds(bounds, { padding: { top: 100, bottom: isMobile ? 220 : 300, left: 80, right: 80 }, pitch: 50, duration: 1500 });

      const truckEl = document.createElement('div');
      truckEl.className = 'custom-truck-marker moving';
      truckEl.innerHTML = TruckSVG(COLORS[cps[0]?.final_risk || 'Low']);
      const truck = new maplibregl.Marker({ element: truckEl, rotationAlignment: 'map', pitchAlignment: 'map', anchor: 'center' })
        .setLngLat(coords[0]).addTo(map);

      let startTs: number | null = null;
      let rot = getBearing(coords[0], coords[1]);
      let lastCp = -1;
      const duration = 10000;
      const total = coords.length;

      const tick = (now: number) => {
        if (!startTs) startTs = now;
        const p = Math.min((now - startTs) / duration, 1);
        const f = p * (total - 1);
        const i = Math.floor(f);
        const n = Math.min(i + 1, total - 1);
        const t = f - i;
        const lon = coords[i][0] + (coords[n][0] - coords[i][0]) * t;
        const lat = coords[i][1] + (coords[n][1] - coords[i][1]) * t;

        truck.setLngLat([lon, lat]);

        const target = getBearing(coords[i], coords[n]);
        let diff = ((target - rot + 540) % 360) - 180;
        rot += diff * 0.18;
        truck.setRotation(rot);

        const cpIdx = Math.min(Math.round(p * (cps.length - 1)), cps.length - 1);
        if (cpIdx !== lastCp) {
          lastCp = cpIdx;
          const cp = cps[cpIdx];
          truckEl.innerHTML = TruckSVG(COLORS[cp.final_risk]);
          (map.getSource('active-cp') as maplibregl.GeoJSONSource).setData({
            type: 'FeatureCollection',
            features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [cp.lon, cp.lat] } }],
          });
          onCheckpointChange?.(cp, cpIdx);
        }

        onProgress?.(Math.round(p * 100));
        if (p < 1) requestAnimationFrame(tick);
        else { truckEl.classList.remove('moving'); onArrive?.(); }
      };
      requestAnimationFrame(tick);
    });

    return () => { map.remove(); };
  }, [route, satellite]);

  return <div ref={containerRef} className="map-container" />;
}