export type RiskLevel = 'Low' | 'Moderate' | 'High' | 'Severe' | 'No Travel';

export interface Checkpoint {
  lat: number;
  lon: number;
  distance_miles: number;
  eta: string;
  weather: { windspeed: number; precip: number; snow: number };
  weather_details: { wind: number; rain: number; snow: number };
  risk: RiskLevel;
  final_risk: RiskLevel;
  base_risk: RiskLevel;
}

export interface Route {
  id: number;
  geometry: string; // Mapbox polyline6 string
  distance_miles: number;
  duration_mins: number;
  checkpoints: Checkpoint[];
  metrics: {
    severe_miles: number;
    high_miles: number;
    no_travel_miles: number;
    avg_risk: number;
  };
  score: number;
}

export interface RouteResponse {
  routes: Route[];
  recommended_route_id: number;
}

export interface TripParams {
  origin: string;
  destination: string;
  departure_time: string;
  load_weight: number;
}