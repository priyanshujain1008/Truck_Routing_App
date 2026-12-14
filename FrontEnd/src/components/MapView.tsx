import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Checkpoint, RiskLevel, Route } from '../types';
import { dominantIcon, formatETA, getChips, RISK_COLORS, RISK_ORDER } from '../utils/weather';

interface Props {
  routes: Route[];
  activeRoute: Route;
  mapboxToken?: string;
  satellite: boolean;
  showHeatmap: boolean;
  forecastHour: number;
  isPlaying: boolean;
  simSpeed: number;
  replayToken: number;
  fitRouteToken?: number;
  focusCheckpoint: { idx: number; token: number } | null;
  onSelectRoute?: (routeId: number) => void;
  onArrive?: () => void;
  onProgress?: (pct: number) => void;
  onCheckpointChange?: (cp: Checkpoint | null, idx: number) => void;
}

export function decodePolyline6(str: string): [number, number][] {
  let index = 0;
  let lat = 0;
  let lng = 0;
  const coordinates: [number, number][] = [];
  while (index < str.length) {
    let shift = 0;
    let result = 0;
    while (true) {
      const b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
      if (b < 0x20) break;
    }
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    while (true) {
      const b = str.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
      if (b < 0x20) break;
    }
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    coordinates.push([lng / 1e6, lat / 1e6]);
  }
  return coordinates;
}

const getBearing = (a: [number, number], b: [number, number]) => {
  if (a[0] === b[0] && a[1] === b[1]) return 0;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b[0] - a[0])) * Math.cos(toRad(b[1]));
  const x =
    Math.cos(toRad(a[1])) * Math.sin(toRad(b[1])) -
    Math.sin(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.cos(toRad(b[0] - a[0]));
  return (Math.atan2(y, x) * 180) / Math.PI;
};

const milesBetween = (a: [number, number], b: [number, number]) => {
  const R = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const merc = (c: [number, number]): [number, number] => {
  const lat = (Math.max(-85, Math.min(85, c[1])) * Math.PI) / 180;
  return [(c[0] * Math.PI) / 180, Math.log(Math.tan(Math.PI / 4 + lat / 2))];
};

const gradient = (color: string, frac: number): any => [
  'step',
  ['line-progress'],
  color,
  frac >= 0.9999 ? 2 : Math.max(frac, 1e-6),
  'rgba(0,0,0,0)',
];

const easeInOutSine = (p: number) => 0.5 - 0.5 * Math.cos(Math.PI * p);

const popupHTML = (cp: Checkpoint) => {
  const chips = getChips(cp)
    .map(c => `<div class="pp-row"><span>${c.icon} ${c.label}</span><b>${c.value}</b></div>`)
    .join('');
  const tempRow =
    cp.weather_details.temp_f !== null && cp.weather_details.temp_f !== undefined
      ? `<div class="pp-row"><span>🌡️ Temp</span><b>${cp.weather_details.temp_f}°F</b></div>`
      : '';
  const overrideNote = cp.override_reason
    ? `<div class="pp-override">⚖️ ${cp.override_reason}</div>`
    : '';
  return `<div class="cp-popup">
    <div class="pp-title" style="color:${RISK_COLORS[cp.final_risk]}">Mile ${cp.distance_miles} · ${cp.final_risk}</div>
    <div class="pp-eta">🕒 ETA: ${formatETA(cp.eta)}</div>
    ${tempRow}
    ${chips}
    ${overrideNote}
  </div>`;
};

const TruckSVG = (c: string) =>
  `<svg viewBox="0 0 64 64" width="48" height="48">
    <rect x="16" y="8" width="32" height="48" rx="7" fill="${c}" stroke="#ffffff" stroke-width="3"/>
    <rect x="20" y="10" width="24" height="14" rx="4" fill="rgba(15,23,42,0.45)"/>
    <rect x="22" y="12" width="20" height="6" rx="2" fill="#e0f2fe"/>
    <rect x="11" y="15" width="5" height="10" rx="2.5" fill="#0f172a"/>
    <rect x="48" y="15" width="5" height="10" rx="2.5" fill="#0f172a"/>
    <rect x="11" y="40" width="5" height="10" rx="2.5" fill="#0f172a"/>
    <rect x="48" y="40" width="5" height="10" rx="2.5" fill="#0f172a"/>
  </svg>`;

function buildHeatmapFeatures(route: Route, hour: number): GeoJSON.FeatureCollection {
  const hIdx = Math.max(0, Math.min(48, Math.round(hour)));
  const hmPoints = route.heatmap_points || [];

  if (hmPoints.length > 0) {
    return {
      type: 'FeatureCollection',
      features: hmPoints.map(pt => {
        const tuple = pt.hourly[Math.min(hIdx, pt.hourly.length - 1)] || [0, 0, 0, 0];
        const [riskIdx, wind, rain, snow] = tuple;
        const riskName: RiskLevel = RISK_ORDER[riskIdx] || 'Low';
        // Continuous weight 0.16..1.0 driven by risk tier + weather intensity
        const windMod = Math.min(wind / 60, 1) * 0.14;
        const precipMod = Math.min(rain / 1.2 + snow / 3.2, 1) * 0.14;
        const baseWeight = [0.16, 0.42, 0.66, 0.86, 1.0][riskIdx] ?? 0.16;
        const weight = Math.min(1.0, baseWeight + windMod + precipMod);

        return {
          type: 'Feature',
          properties: {
            weight,
            risk: riskName,
            color: RISK_COLORS[riskName],
            wind,
            rain,
            snow,
            mile: pt.distance_miles,
          },
          geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] },
        };
      }),
    };
  }

  // Fallback to checkpoints if heatmap_points absent
  return {
    type: 'FeatureCollection',
    features: (route.checkpoints || []).map(cp => {
      const riskIdx = Math.max(0, RISK_ORDER.indexOf(cp.final_risk));
      const baseWeight = [0.16, 0.42, 0.66, 0.86, 1.0][riskIdx] ?? 0.16;
      return {
        type: 'Feature',
        properties: {
          weight: baseWeight,
          risk: cp.final_risk,
          color: RISK_COLORS[cp.final_risk],
        },
        geometry: { type: 'Point', coordinates: [cp.lon, cp.lat] },
      };
    }),
  };
}

function buildRiskSegmentFeatures(
  coords: [number, number][],
  cumMiles: number[],
  cps: Checkpoint[]
): GeoJSON.FeatureCollection {
  if (coords.length < 2) return { type: 'FeatureCollection', features: [] };
  if (!cps.length) {
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { color: '#10b981' },
          geometry: { type: 'LineString', coordinates: coords },
        },
      ],
    };
  }

  // Group consecutive coordinates by nearest checkpoint risk to keep feature count tiny
  const features: GeoJSON.Feature[] = [];
  let curColor = RISK_COLORS[cps[0].final_risk];
  let segCoords: [number, number][] = [coords[0]];
  let cpCursor = 0;

  for (let i = 1; i < coords.length; i++) {
    const d = cumMiles[i];
    while (
      cpCursor + 1 < cps.length &&
      Math.abs(cps[cpCursor + 1].distance_miles - d) <= Math.abs(cps[cpCursor].distance_miles - d)
    ) {
      cpCursor++;
    }
    const nextColor = RISK_COLORS[cps[cpCursor].final_risk];
    segCoords.push(coords[i]);
    if (nextColor !== curColor) {
      features.push({
        type: 'Feature',
        properties: { color: curColor },
        geometry: { type: 'LineString', coordinates: segCoords },
      });
      curColor = nextColor;
      segCoords = [coords[i]];
    }
  }
  if (segCoords.length >= 2) {
    features.push({
      type: 'Feature',
      properties: { color: curColor },
      geometry: { type: 'LineString', coordinates: segCoords },
    });
  }
  return { type: 'FeatureCollection', features };
}

const FALLBACK_OSM_TILES = ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'];
const FALLBACK_SAT_TILES = [
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',
];

function buildMapStyle(mapboxToken?: string) {
  const token = (mapboxToken || '').trim();
  const osmTiles = token
    ? [`https://api.mapbox.com/styles/v1/mapbox/dark-v11/tiles/256/{z}/{x}/{y}?access_token=${token}`]
    : ['https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png'];
  const satTiles = token
    ? [
        `https://api.mapbox.com/styles/v1/mapbox/satellite-streets-v12/tiles/256/{z}/{x}/{y}?access_token=${token}`,
      ]
    : FALLBACK_SAT_TILES;

  return {
    version: 8 as const,
    sources: {
      osm: {
        type: 'raster' as const,
        tiles: osmTiles,
        tileSize: token ? 256 : 512,
        maxzoom: 19,
        attribution: token ? '© Mapbox © OpenStreetMap' : '© OpenStreetMap © CARTO',
      },
      sat: {
        type: 'raster' as const,
        tiles: satTiles,
        tileSize: 256,
        maxzoom: token ? 19 : 14,
        attribution: token ? '© Mapbox © Maxar' : '© Sentinel-2 cloudless by EOX',
      },
    },
    layers: [
      { id: 'bg', type: 'background' as const, paint: { 'background-color': '#090c12' } },
      { id: 'osm-layer', type: 'raster' as const, source: 'osm' },
      {
        id: 'sat-layer',
        type: 'raster' as const,
        source: 'sat',
        layout: { visibility: 'none' as const },
      },
    ],
  };
}

export default function MapView({
  routes,
  activeRoute,
  mapboxToken,
  satellite,
  showHeatmap,
  forecastHour,
  isPlaying,
  simSpeed,
  replayToken,
  fitRouteToken = 0,
  focusCheckpoint,
  onSelectRoute,
  onArrive,
  onProgress,
  onCheckpointChange,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapLoadedRef = useRef(false);

  const forecastRef = useRef(forecastHour);
  forecastRef.current = forecastHour;
  const satelliteRef = useRef(satellite);
  satelliteRef.current = satellite;
  const showHeatmapRef = useRef(showHeatmap);
  showHeatmapRef.current = showHeatmap;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const simSpeedRef = useRef(simSpeed);
  simSpeedRef.current = simSpeed;
  const onSelectRouteRef = useRef(onSelectRoute);
  onSelectRouteRef.current = onSelectRoute;

  const markersRef = useRef<maplibregl.Marker[]>([]);
  const cpMarkersMapRef = useRef<Map<number, maplibregl.Marker>>(new Map());
  const truckMarkerRef = useRef<maplibregl.Marker | null>(null);
  const rafRef = useRef<number>(0);

  // Initialize MapLibre instance once per search results
  useEffect(() => {
    if (!containerRef.current || !routes.length) return;

    mapLoadedRef.current = false;
    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const allCoords: [number, number][] = [];
    routes.forEach(r => {
      decodePolyline6(r.geometry).forEach(c => allCoords.push(c));
    });

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildMapStyle(mapboxToken) as any,
      center: allCoords[0] || [-98, 39],
      zoom: 4.5,
      pitch: 42,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl(), 'bottom-right');

    let satFallbackApplied = false;
    let osmFallbackApplied = false;
    map.on('error', (ev: any) => {
      const sid = ev?.sourceId;
      if (sid === 'sat' && !satFallbackApplied) {
        satFallbackApplied = true;
        const satSrc = map.getSource('sat') as maplibregl.RasterTileSource | undefined;
        satSrc?.setTiles(FALLBACK_SAT_TILES);
      } else if (sid === 'osm' && !osmFallbackApplied) {
        osmFallbackApplied = true;
        const osmSrc = map.getSource('osm') as maplibregl.RasterTileSource | undefined;
        osmSrc?.setTiles(FALLBACK_OSM_TILES);
      }
    });

    map.on('load', () => {
      if (mapRef.current !== map) return;
      mapLoadedRef.current = true;

      map.setLayoutProperty('sat-layer', 'visibility', satelliteRef.current ? 'visible' : 'none');

      // 1. Inactive alternative routes (clickable)
      map.addSource('alt-routes', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'alt-routes-casing',
        type: 'line',
        source: 'alt-routes',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#0f172a',
          'line-width': 8,
          'line-opacity': 0.7,
        },
      });
      map.addLayer({
        id: 'alt-routes-line',
        type: 'line',
        source: 'alt-routes',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#64748b',
          'line-width': 4,
          'line-dasharray': [2, 1.5],
          'line-opacity': 0.85,
        },
      });
      map.addLayer({
        id: 'alt-routes-hit',
        type: 'line',
        source: 'alt-routes',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#000000', 'line-width': 20, 'line-opacity': 0 },
      });

      map.on('mouseenter', 'alt-routes-hit', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'alt-routes-hit', () => {
        map.getCanvas().style.cursor = '';
      });
      map.on('click', 'alt-routes-hit', e => {
        const rid = e.features?.[0]?.properties?.routeId;
        if (typeof rid === 'number') {
          onSelectRouteRef.current?.(rid);
        }
      });

      // 2. 0-48h Weather Heatmap along active corridor
      map.addSource('heatmap-data', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'weather-heatmap-glow',
        type: 'heatmap',
        source: 'heatmap-data',
        layout: { visibility: showHeatmapRef.current ? 'visible' : 'none' },
        paint: {
          'heatmap-weight': ['get', 'weight'],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 2, 0.9, 6, 1.35, 10, 1.8],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 2, 26, 6, 48, 10, 82],
          'heatmap-opacity': 0.78,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0,
            'rgba(16, 185, 129, 0)',
            0.14,
            'rgba(16, 185, 129, 0.38)',
            0.36,
            'rgba(245, 158, 11, 0.58)',
            0.6,
            'rgba(249, 115, 22, 0.75)',
            0.82,
            'rgba(239, 68, 68, 0.88)',
            1,
            'rgba(225, 29, 72, 0.95)',
          ],
        },
      });
      map.addLayer({
        id: 'weather-heatmap-zones',
        type: 'circle',
        source: 'heatmap-data',
        layout: { visibility: showHeatmapRef.current ? 'visible' : 'none' },
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 14, 7, 26, 11, 44],
          'circle-color': ['get', 'color'],
          'circle-blur': 0.9,
          'circle-opacity': 0.28,
        },
      });

      // 3. Active Route (Risk-colored segments + Truck Progress Trail)
      map.addSource('active-route-segments', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'active-route-casing',
        type: 'line',
        source: 'active-route-segments',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0b1220', 'line-width': 11, 'line-opacity': 0.9 },
      });
      map.addLayer({
        id: 'active-route-risk',
        type: 'line',
        source: 'active-route-segments',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 6, 'line-opacity': 0.92 },
      });

      map.addSource('active-route-progress', {
        type: 'geojson',
        lineMetrics: true,
        data: {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: allCoords.slice(0, 2) },
        },
      });
      map.addLayer({
        id: 'active-route-trail',
        type: 'line',
        source: 'active-route-progress',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-gradient': gradient('#38bdf8', 0),
          'line-width': 3.5,
          'line-opacity': 0.95,
        } as any,
      });

      // 4. All Checkpoints dots layer (handles dense 10-mi sampling at 60fps)
      map.addSource('all-checkpoints', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'cp-dots',
        type: 'circle',
        source: 'all-checkpoints',
        paint: {
          'circle-radius': 6,
          'circle-color': ['get', 'color'],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#0f172a',
        },
      });

      // 5. Active Ahead Checkpoint Pulse Ring
      map.addSource('active-cp', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'active-cp',
        type: 'circle',
        source: 'active-cp',
        paint: {
          'circle-radius': 20,
          'circle-color': 'rgba(56, 189, 248, 0.22)',
          'circle-stroke-color': '#38bdf8',
          'circle-stroke-width': 2.5,
        },
      });

      // Fit bounds across all 3 routes initially
      if (allCoords.length > 0) {
        const bounds = new maplibregl.LngLatBounds();
        allCoords.forEach(c => bounds.extend(c));
        const isMobile = window.innerWidth < 900;
        map.fitBounds(bounds, {
          padding: { top: 90, bottom: isMobile ? 220 : 120, left: 60, right: 60 },
          pitch: 42,
          duration: 1100,
        });
      }
    });

    return () => {
      cancelAnimationFrame(rafRef.current);
      markersRef.current.forEach(m => m.remove());
      markersRef.current = [];
      cpMarkersMapRef.current.clear();
      truckMarkerRef.current?.remove();
      truckMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      mapLoadedRef.current = false;
    };
  }, [routes, mapboxToken]);

  // Sync active route, alternative routes, markers, and truck animation
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    let cancelled = false;

    const setupActiveRoute = () => {
      if (cancelled || mapRef.current !== map || !mapLoadedRef.current) return;

      const coords = decodePolyline6(activeRoute.geometry);
      const cps = activeRoute.checkpoints || [];

      // Clear previous DOM markers & animation
      cancelAnimationFrame(rafRef.current);
      markersRef.current.forEach(m => m.remove());
      markersRef.current = [];
      cpMarkersMapRef.current.clear();
      truckMarkerRef.current?.remove();
      truckMarkerRef.current = null;

      // Cumulative miles & Mercator distances
      const cum: number[] = [0];
      const cumM: number[] = [0];
      for (let i = 1; i < coords.length; i++) {
        cum.push(cum[i - 1] + milesBetween(coords[i - 1], coords[i]));
        const a = merc(coords[i - 1]);
        const b = merc(coords[i]);
        cumM.push(cumM[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
      }
      const totalMiles = cum[cum.length - 1] || 1;
      const totalM = cumM[cumM.length - 1] || 1;

      const posAt = (d: number): { pt: [number, number]; seg: number; t: number } => {
        const last = Math.max(0, coords.length - 2);
        if (coords.length < 2 || d <= 0) return { pt: coords[0], seg: 0, t: 0 };
        if (d >= totalMiles) return { pt: coords[coords.length - 1], seg: last, t: 1 };
        let lo = 0;
        let hi = cum.length - 1;
        while (lo < hi - 1) {
          const mid = (lo + hi) >> 1;
          if (cum[mid] <= d) lo = mid;
          else hi = mid;
        }
        const span = cum[hi] - cum[lo] || 1;
        const t = (d - cum[lo]) / span;
        return {
          pt: [
            coords[lo][0] + (coords[hi][0] - coords[lo][0]) * t,
            coords[lo][1] + (coords[hi][1] - coords[lo][1]) * t,
          ],
          seg: lo,
          t,
        };
      };

      // Update alt routes source
      const altFeatures: GeoJSON.Feature[] = routes
        .filter(r => r.id !== activeRoute.id)
        .map(r => ({
          type: 'Feature',
          properties: { routeId: r.id },
          geometry: { type: 'LineString', coordinates: decodePolyline6(r.geometry) },
        }));
      (map.getSource('alt-routes') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: altFeatures,
      });

      // Update active route risk segments & progress line
      (map.getSource('active-route-segments') as maplibregl.GeoJSONSource | undefined)?.setData(
        buildRiskSegmentFeatures(coords, cum, cps)
      );
      if (coords.length >= 2) {
        (map.getSource('active-route-progress') as maplibregl.GeoJSONSource | undefined)?.setData({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: coords },
        });
      }

      // Update heatmap for active route + current forecast hour
      (map.getSource('heatmap-data') as maplibregl.GeoJSONSource | undefined)?.setData(
        buildHeatmapFeatures(activeRoute, forecastRef.current)
      );

      // Update all-checkpoints WebGL dots
      (map.getSource('all-checkpoints') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: cps.map(cp => ({
          type: 'Feature',
          properties: { color: RISK_COLORS[cp.final_risk] },
          geometry: { type: 'Point', coordinates: [cp.lon, cp.lat] },
        })),
      });

      // Render DOM weather markers (thinned cleanly for 10-mi routes while keeping all severe/high + endpoints)
      const stride = cps.length > 36 ? Math.ceil(cps.length / 26) : 1;
      cps.forEach((cp, idx) => {
        const isElevated =
          cp.final_risk === 'High' || cp.final_risk === 'Severe' || cp.final_risk === 'No Travel';
        const isEnd = idx === 0 || idx === cps.length - 1;
        if (!isEnd && !isElevated && idx % stride !== 0) return;

        const el = document.createElement('div');
        el.className = `cp-marker ${isElevated ? 'cp-marker-elevated' : cp.final_risk === 'Moderate' ? 'cp-marker-mod' : 'cp-marker-low'}`;
        el.style.borderColor = RISK_COLORS[cp.final_risk] || RISK_COLORS.Low;
        el.textContent = dominantIcon(cp);
        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([cp.lon, cp.lat])
          .setPopup(new maplibregl.Popup({ offset: 20, closeButton: false }).setHTML(popupHTML(cp)))
          .addTo(map);
        markersRef.current.push(marker);
        cpMarkersMapRef.current.set(idx, marker);
      });

      // Origin & Destination pins (offset cleanly above endpoint & truck icon)
      if (coords.length > 0) {
        const mkPin = (label: string, cls: string) => {
          const el = document.createElement('div');
          el.className = `route-endpoint-pin ${cls}`;
          el.textContent = label;
          return el;
        };
        markersRef.current.push(
          new maplibregl.Marker({
            element: mkPin('ORIGIN', 'origin-pin'),
            anchor: 'bottom',
            offset: [0, -28],
          })
            .setLngLat(coords[0])
            .addTo(map)
        );
        markersRef.current.push(
          new maplibregl.Marker({
            element: mkPin('DEST', 'dest-pin'),
            anchor: 'bottom',
            offset: [0, -28],
          })
            .setLngLat(coords[coords.length - 1])
            .addTo(map)
        );
      }

      // Truck Marker + Delta-Time Controlled Animation
      if (coords.length > 1) {
        const truckEl = document.createElement('div');
        truckEl.className = 'custom-truck-marker moving';
        truckEl.innerHTML = TruckSVG(RISK_COLORS[cps[0]?.final_risk || 'Low']);
        const truck = new maplibregl.Marker({
          element: truckEl,
          rotationAlignment: 'map',
          pitchAlignment: 'map',
          anchor: 'center',
        })
          .setLngLat(coords[0])
          .addTo(map);
        truckMarkerRef.current = truck;

        const baseDuration = Math.min(24000, Math.max(10000, totalMiles * 14));
        const lookAhead = Math.max(0.15, totalMiles * 0.003);
        let simElapsed = 0;
        let lastFrameTime = performance.now();
        let rot = getBearing(coords[0], coords[1] || coords[0]);
        let lastCp = -1;
        let lastPct = -1;
        let lastFrac = -1;

        const applyProgress = (f: number) => {
          try {
            map.setPaintProperty('active-route-trail', 'line-gradient', gradient('#22d3ee', f));
          } catch {
            /* ignore */
          }
        };

        const tick = (now: number) => {
          if (cancelled || mapRef.current !== map) return;
          const dt = Math.min(now - lastFrameTime, 100);
          lastFrameTime = now;

          if (isPlayingRef.current && simElapsed < baseDuration) {
            simElapsed = Math.min(baseDuration, simElapsed + dt * simSpeedRef.current);
          }

          const p = Math.min(Math.max(simElapsed / baseDuration, 0), 1);
          const d = easeInOutSine(p) * totalMiles;
          const { pt, seg, t } = posAt(d);
          truck.setLngLat(pt);

          const segEnd = Math.min(seg + 1, cumM.length - 1);
          const frac = (cumM[seg] + (cumM[segEnd] - cumM[seg]) * t) / totalM;
          if (Math.abs(frac - lastFrac) > 0.0002 || p >= 1) {
            lastFrac = frac;
            applyProgress(frac);
          }

          const ahead = posAt(Math.min(d + lookAhead, totalMiles)).pt;
          const target = getBearing(pt, ahead);
          const diff = ((target - rot + 540) % 360) - 180;
          rot += diff * 0.14;
          truck.setRotation(rot);

          if (cps.length > 0) {
            let cpIdx = cps.findIndex(c => c.distance_miles > d + 0.05);
            if (cpIdx === -1) cpIdx = cps.length - 1;
            if (cpIdx !== lastCp) {
              lastCp = cpIdx;
              const cp = cps[cpIdx];
              truckEl.innerHTML = TruckSVG(RISK_COLORS[cp.final_risk] || RISK_COLORS.Low);
              const src = map.getSource('active-cp') as maplibregl.GeoJSONSource | undefined;
              src?.setData({
                type: 'FeatureCollection',
                features: [
                  {
                    type: 'Feature',
                    properties: {},
                    geometry: { type: 'Point', coordinates: [cp.lon, cp.lat] },
                  },
                ],
              });
              onCheckpointChange?.(cp, cpIdx);
            }
          }

          const pct = Math.round(p * 100);
          if (pct !== lastPct) {
            lastPct = pct;
            onProgress?.(pct);
          }

          if (p < 1) {
            truckEl.classList.toggle('moving', isPlayingRef.current);
          } else {
            truckEl.classList.remove('moving');
            onArrive?.();
          }

          rafRef.current = requestAnimationFrame(tick);
        };

        rafRef.current = requestAnimationFrame(tick);
      }
    };

    if (mapLoadedRef.current) {
      setupActiveRoute();
    } else {
      map.once('load', setupActiveRoute);
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
    };
  }, [activeRoute, routes, replayToken]);

  // Toggle Satellite layer cleanly without resetting map or truck
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;
    try {
      map.setLayoutProperty('sat-layer', 'visibility', satellite ? 'visible' : 'none');
    } catch {
      /* ignore */
    }
  }, [satellite]);

  // Toggle Heatmap visibility cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;
    const vis = showHeatmap ? 'visible' : 'none';
    try {
      map.setLayoutProperty('weather-heatmap-glow', 'visibility', vis);
      map.setLayoutProperty('weather-heatmap-zones', 'visibility', vis);
    } catch {
      /* ignore */
    }
  }, [showHeatmap]);

  // Update 0-48h Weather Heatmap data smoothly as forecast slider moves
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;
    const src = map.getSource('heatmap-data') as maplibregl.GeoJSONSource | undefined;
    src?.setData(buildHeatmapFeatures(activeRoute, forecastHour));
  }, [forecastHour, activeRoute]);

  // Re-fit full route corridor on user click
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current || fitRouteToken === 0) return;
    const coords = decodePolyline6(activeRoute.geometry);
    if (!coords.length) return;
    const bounds = new maplibregl.LngLatBounds();
    coords.forEach(c => bounds.extend(c));
    const isMobile = window.innerWidth < 900;
    map.fitBounds(bounds, {
      padding: { top: 90, bottom: isMobile ? 220 : 120, left: 60, right: 60 },
      pitch: 42,
      duration: 850,
    });
  }, [fitRouteToken, activeRoute.geometry]);

  // Focus & open popup when user clicks a checkpoint in the sidebar
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current || !focusCheckpoint) return;
    const cp = activeRoute.checkpoints[focusCheckpoint.idx];
    if (!cp) return;
    map.easeTo({ center: [cp.lon, cp.lat], zoom: Math.max(map.getZoom(), 7.5), duration: 700 });

    const existingMarker = cpMarkersMapRef.current.get(focusCheckpoint.idx);
    if (existingMarker) {
      const popup = existingMarker.getPopup();
      if (popup && !popup.isOpen()) {
        existingMarker.togglePopup();
      }
    } else {
      new maplibregl.Popup({ offset: 14, closeButton: true })
        .setLngLat([cp.lon, cp.lat])
        .setHTML(popupHTML(cp))
        .addTo(map);
    }
  }, [focusCheckpoint, activeRoute]);

  return <div ref={containerRef} className="map-container" />;
}
