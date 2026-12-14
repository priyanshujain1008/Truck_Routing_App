export type RiskLevel = 'Low' | 'Moderate' | 'High' | 'Severe' | 'No Travel';

export type SampleInterval = 10 | 25 | 50;

export interface WeatherDetails {
  wind: number;
  rain: number;
  snow: number;
  wind_gust?: number;
  temp_f?: number | null;
}

export interface Checkpoint {
  lat: number;
  lon: number;
  distance_miles: number;
  eta: string;
  weather: {
    windspeed: number;
    windgust?: number;
    rain?: number;
    precip: number;
    snow: number;
    temp_f?: number | null;
  };
  weather_details: WeatherDetails;
  risk: RiskLevel;
  final_risk: RiskLevel;
  base_risk: RiskLevel;
  load_override?: boolean;
  override_reason?: string | null;
}

/** [riskLevelIndex (0..4), windMph, rainInHr, snowInHr] */
export type HourlyHeatmapTuple = [number, number, number, number];

export interface HeatmapPoint {
  lat: number;
  lon: number;
  distance_miles: number;
  hourly: HourlyHeatmapTuple[];
}

export interface RouteMetrics {
  low_miles?: number;
  moderate_miles?: number;
  high_miles: number;
  severe_miles: number;
  no_travel_miles: number;
  avg_risk: number;
}

export interface Route {
  id: number;
  name?: string;
  summary?: string;
  geometry: string; // Mapbox polyline6 string
  distance_miles: number;
  duration_mins: number;
  checkpoints: Checkpoint[];
  heatmap_points?: HeatmapPoint[];
  metrics: RouteMetrics;
  score: number;
}

export interface RouteResponseMeta {
  origin_label?: string;
  destination_label?: string;
  departure_time?: string;
  load_weight?: number;
  sample_interval?: SampleInterval;
  mapbox_token?: string;
}

export interface RouteResponse {
  routes: Route[];
  recommended_route_id: number;
  recommendation_reason?: string;
  meta?: RouteResponseMeta;
}

export interface TripParams {
  origin: string;
  destination: string;
  departure_time: string;
  load_weight: number;
  sample_interval?: SampleInterval;
}

export interface GeocodeResult {
  display_name: string;
  short_name: string;
  lon: number;
  lat: number;
}
