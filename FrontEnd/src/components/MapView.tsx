import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Route, RiskLevel, Checkpoint } from '../types';
import { dominantIcon, getChips } from '../utils/weather';

interface Props {
  route: Route;
  satellite: boolean;
  forecastHour: number;
  onArrive?: () => void;
  onProgress?: (pct: number) => void;
  onCheckpointChange?: (cp: Checkpoint | null, idx: number) => void;
}

const COLORS: Record<RiskLevel, string> = {
  'Low': '#10b981', 'Moderate': '#f59e0b', 'High': '#f97316',
  'Severe': '#ef4444', 'No Travel': '#dc2626',
};

function decodePolyline6(str: string): [number, number][] {
  let index = 0, lat = 0, lng = 0;
  const coordinates: [number, number][] = [];
  while (index < str.length) {
    let shift = 0, result = 0;
    while (true) {
      const b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift; shift += 5;
      if (b < 0x20) break;
    }
    lat += (result & 1) ? ~(result >> 1) : (result >> 1);

    shift = 0; result = 0;
    while (true) {
      const b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift; shift += 5;
      if (b < 0x20) break;
    }
    lng += (result & 1) ? ~(result >> 1) : (result >> 1);
    coordinates.push([lng / 1e6, lat / 1e6]);
  }
  return coordinates;
}

const getBearing = (a: [number, number], b: [number, number]) => {
  if (a[0] === b[0] && a[1] === b[1]) return 0;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b[0] - a[0])) * Math.cos(toRad(b[1]));
  const x = Math.cos(toRad(a[1])) * Math.sin(toRad(b[1])) - Math.sin(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.cos(toRad(b[0] - a[0]));
  return (Math.atan2(y, x) * 180) / Math.PI;
};

const milesBetween = (a: [number, number], b: [number, number]) => {
  const R = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

// Mercator distance: line-gradient ka 'line-progress' isi space mein naapta hai
const merc = (c: [number, number]): [number, number] => {
  const lat = (Math.max(-85, Math.min(85, c[1])) * Math.PI) / 180;
  return [(c[0] * Math.PI) / 180, Math.log(Math.tan(Math.PI / 4 + lat / 2))];
};

// frac tak colour, uske aage transparent
const gradient = (color: string, frac: number): any =>
  ['step', ['line-progress'], color, frac >= 0.9999 ? 2 : Math.max(frac, 1e-6), 'rgba(0,0,0,0)'];

const buildRiskZones = (coords: [number, number][], cum: number[], cps: Checkpoint[]) => {
  if (!cps.length || coords.length < 2) return [];
  const step = Math.max(1, Math.floor(coords.length / 200));
  const features: any[] = [];
  for (let i = 0; i < coords.length; i += step) {
    let best = cps[0];
    let bestDiff = Infinity;
    for (const cp of cps) {
      const diff = Math.abs(cp.distance_miles - cum[i]);
      if (diff < bestDiff) { bestDiff = diff; best = cp; }
    }
    features.push({
      type: 'Feature',
      properties: { color: COLORS[best.final_risk] || COLORS['Low'] },
      geometry: { type: 'Point', coordinates: coords[i] },
    });
  }
  return features;
};

const zoneRadius = (hour: number): any => {
  const m = 1 + (hour / 48) * 1.0;
  return ['interpolate', ['exponential', 2], ['zoom'], 3, 8 * m, 8, 40 * m, 12, 120 * m];
};
const zoneOpacity = (hour: number) => 0.4 + (hour / 48) * 0.35;

const easeInOutSine = (p: number) => 0.5 - 0.5 * Math.cos(Math.PI * p);

const popupHTML = (cp: Checkpoint) => {
  const chips = getChips(cp).map(c => `<div class="pp-row"><span>${c.icon} ${c.label}</span><b>${c.value}</b></div>`).join('');
  const eta = new Date(cp.eta).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return `<div class="cp-popup">
    <div class="pp-title" style="color:${COLORS[cp.final_risk]}">Mile ${cp.distance_miles} · ${cp.final_risk}</div>
    <div class="pp-eta">🕒 ${eta}</div>${chips}</div>`;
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

const TruckSVG = (c: string) => `<svg viewBox="0 0 64 64" width="56" height="56"> <rect x="16" y="8" width="32" height="48" rx="6" fill="${c}" stroke="#fff" stroke-width="3"/> <rect x="20" y="10" width="24" height="13" rx="4" fill="rgba(0,0,0,0.3)"/> <rect x="22" y="12" width="20" height="6" rx="2" fill="#e0f2fe"/> <rect x="11" y="15" width="6" height="10" rx="3" fill="#1e293b"/> <rect x="47" y="15" width="6" height="10" rx="3" fill="#1e293b"/> <rect x="11" y="40" width="6" height="10" rx="3" fill="#1e293b"/> <rect x="47" y="40" width="6" height="10" rx="3" fill="#1e293b"/> </svg>`;

export default function MapView({ route, satellite, forecastHour, onArrive, onProgress, onCheckpointChange }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const forecastRef = useRef(forecastHour);
  forecastRef.current = forecastHour;

  useEffect(() => {
    if (!containerRef.current) return;

    const coords = typeof route.geometry === 'string' ? decodePolyline6(route.geometry) : route.geometry.coordinates;
    const cps = route.checkpoints || [];

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    // Miles aur mercator cumulative distance
    const cum: number[] = [0];
    const cumM: number[] = [0];
    for (let i = 1; i < coords.length; i++) {
      cum.push(cum[i - 1] + milesBetween(coords[i - 1], coords[i]));
      const a = merc(coords[i - 1]), b = merc(coords[i]);
      cumM.push(cumM[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const totalMiles = cum[cum.length - 1] || 1;
    const totalM = cumM[cumM.length - 1] || 1;

    const posAt = (d: number): { pt: [number, number]; seg: number; t: number } => {
      const last = Math.max(0, coords.length - 2);
      if (coords.length < 2 || d <= 0) return { pt: coords[0], seg: 0, t: 0 };
      if (d >= totalMiles) return { pt: coords[coords.length - 1], seg: last, t: 1 };
      let lo = 0, hi = cum.length - 1;
      while (lo < hi - 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= d) lo = mid; else hi = mid;
      }
      const span = cum[hi] - cum[lo] || 1;
      const t = (d - cum[lo]) / span;
      return {
        pt: [coords[lo][0] + (coords[hi][0] - coords[lo][0]) * t, coords[lo][1] + (coords[hi][1] - coords[lo][1]) * t],
        seg: lo,
        t,
      };
    };

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: (satellite ? SAT : OSM) as any,
      center: coords[0] || [-98, 39],
      zoom: 5, pitch: 50,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl(), 'bottom-right');

    let cancelled = false;
    let rafId = 0;

    map.on('load', () => {
      if (cancelled || mapRef.current !== map) return;

      // 1. Weather risk zones
      if (cps.length > 0) {
        map.addSource('heatmap-data', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: buildRiskZones(coords, cum, cps) },
        });
        map.addLayer({
          id: 'weather-heatmap',
          type: 'circle',
          source: 'heatmap-data',
          paint: {
            'circle-radius': zoneRadius(forecastRef.current),
            'circle-color': ['get', 'color'],
            'circle-blur': 1,
            'circle-opacity': zoneOpacity(forecastRef.current),
          },
        });
      }

      // 2. Route: poora raasta dashed grey (aage ka) + blue line (jitna truck chal chuka)
      if (coords.length > 1) {
        map.addSource('route', {
          type: 'geojson',
          lineMetrics: true, // line-gradient ke liye zaroori
          data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } },
        });
        map.addLayer({
          id: 'route-base', type: 'line', source: 'route',
          layout: { 'line-join': 'round' },
          paint: { 'line-color': '#64748b', 'line-width': 4, 'line-opacity': 0.8, 'line-dasharray': [2, 2] },
        });
        map.addLayer({
          id: 'route-glow', type: 'line', source: 'route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-gradient': gradient('#1a73e8', 0), 'line-width': 24, 'line-opacity': 0.3, 'line-blur': 6 } as any,
        });
        map.addLayer({
          id: 'route-casing', type: 'line', source: 'route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-gradient': gradient('#0b57d0', 0), 'line-width': 16, 'line-opacity': 1 } as any,
        });
        map.addLayer({
          id: 'route-line', type: 'line', source: 'route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-gradient': gradient('#4285f4', 0), 'line-width': 10, 'line-opacity': 1 } as any,
        });
      }

      const applyProgress = (f: number) => {
        try {
          map.setPaintProperty('route-glow', 'line-gradient', gradient('#1a73e8', f));
          map.setPaintProperty('route-casing', 'line-gradient', gradient('#0b57d0', f));
          map.setPaintProperty('route-line', 'line-gradient', gradient('#4285f4', f));
        } catch (e) { /* ignore */ }
      };

      // 3. Active checkpoint ring + weather markers
      if (cps.length > 0) {
        map.addSource('active-cp', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'active-cp', type: 'circle', source: 'active-cp', paint: { 'circle-radius': 22, 'circle-color': 'rgba(66,133,244,0.25)', 'circle-stroke-color': '#4285f4', 'circle-stroke-width': 3 } });

        cps.forEach(cp => {
          const el = document.createElement('div');
          el.className = 'cp-marker';
          el.style.borderColor = COLORS[cp.final_risk] || COLORS['Low'];
          el.textContent = dominantIcon(cp);
          new maplibregl.Marker({ element: el })
            .setLngLat([cp.lon, cp.lat])
            .setPopup(new maplibregl.Popup({ offset: 22, closeButton: false }).setHTML(popupHTML(cp)))
            .addTo(map);
        });
      }

      // Pins & Truck
      if (coords.length > 0) {
        const mkPin = (e: string) => { const el = document.createElement('div'); el.className = 'map-pin'; el.textContent = e; return el; };
        new maplibregl.Marker({ element: mkPin('🚩') }).setLngLat(coords[0]).addTo(map);
        new maplibregl.Marker({ element: mkPin('🏁') }).setLngLat(coords[coords.length - 1]).addTo(map);

        const isMobile = window.innerWidth < 768;
        const bounds = new maplibregl.LngLatBounds();
        coords.forEach((c: [number, number]) => bounds.extend(c));
        map.fitBounds(bounds, { padding: { top: 140, bottom: isMobile ? 220 : 300, left: 80, right: 80 }, pitch: 50, duration: 1500 });

        const truckEl = document.createElement('div');
        truckEl.className = 'custom-truck-marker moving';
        truckEl.innerHTML = TruckSVG(COLORS[cps[0]?.final_risk || 'Low']);
        const truck = new maplibregl.Marker({ element: truckEl, rotationAlignment: 'map', pitchAlignment: 'map', anchor: 'center' })
          .setLngLat(coords[0]).addTo(map);

        const duration = Math.min(25000, Math.max(10000, totalMiles * 15));
        const lookAhead = Math.max(0.15, totalMiles * 0.003);
        const START_DELAY = 1600;
        let startTs: number | null = null;
        let rot = getBearing(coords[0], coords[1] || coords[0]);
        let lastCp = -1;
        let lastPct = -1;
        let lastFrac = -1;

        const tick = (now: number) => {
          if (cancelled || mapRef.current !== map) return;
          if (!startTs) startTs = now;
          const elapsed = now - startTs - START_DELAY;
          const p = Math.min(Math.max(elapsed / duration, 0), 1);
          const d = easeInOutSine(p) * totalMiles;

          const { pt, seg, t } = posAt(d);
          truck.setLngLat(pt);

          // Blue line: truck ki position tak (sirf paint property badalti hai, bahut halka)
          const segEnd = Math.min(seg + 1, cumM.length - 1);
          const frac = (cumM[seg] + (cumM[segEnd] - cumM[seg]) * t) / totalM;
          if (Math.abs(frac - lastFrac) > 0.0002 || p >= 1) {
            lastFrac = frac;
            applyProgress(frac);
          }

          // Smooth rotation
          const ahead = posAt(Math.min(d + lookAhead, totalMiles)).pt;
          const target = getBearing(pt, ahead);
          const diff = ((target - rot + 540) % 360) - 180;
          rot += diff * 0.12;
          truck.setRotation(rot);

          // Truck ke aage wala agla checkpoint
          if (cps.length > 0) {
            let cpIdx = cps.findIndex(c => c.distance_miles > d + 0.05);
            if (cpIdx === -1) cpIdx = cps.length - 1;
            if (cpIdx !== lastCp) {
              lastCp = cpIdx;
              const cp = cps[cpIdx];
              truckEl.innerHTML = TruckSVG(COLORS[cp.final_risk] || COLORS['Low']);
              const src = map.getSource('active-cp') as maplibregl.GeoJSONSource | undefined;
              src?.setData({
                type: 'FeatureCollection',
                features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [cp.lon, cp.lat] } }],
              });
              onCheckpointChange?.(cp, cpIdx);
            }
          }

          const pct = Math.round(p * 100);
          if (pct !== lastPct) { lastPct = pct; onProgress?.(pct); }

          if (p < 1) rafId = requestAnimationFrame(tick);
          else { truckEl.classList.remove('moving'); onArrive?.(); }
        };
        rafId = requestAnimationFrame(tick);
      }
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (mapRef.current === map) {
        map.remove();
        mapRef.current = null;
      }
    };
  }, [route, satellite]);

  // Forecast slider: zones ka size + opacity
  useEffect(() => {
    const map = mapRef.current;
    if (map && map.getLayer('weather-heatmap')) {
      try {
        map.setPaintProperty('weather-heatmap', 'circle-radius', zoneRadius(forecastHour));
        map.setPaintProperty('weather-heatmap', 'circle-opacity', zoneOpacity(forecastHour));
      } catch (e) { /* ignore */ }
    }
  }, [forecastHour]);

  return <div ref={containerRef} className="map-container" />;
}