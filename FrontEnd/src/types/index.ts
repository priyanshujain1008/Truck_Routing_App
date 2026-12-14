export type RiskLevel = 'Low' | 'Moderate' | 'High' | 'Severe' | 'No Travel';

export interface Checkpoint {
  lat: number;
  lon: number;
  distance_miles: number;
  eta: string;
  base_risk: RiskLevel;
  final_risk: RiskLevel;
  weather_details: {
    wind: number;
    rain: number;
    snow: number;
  };
}

export interface Route {
  id: number;
  geometry: {
    type: string;
    coordinates: [number, number][];
  };
  distance_miles: number;
  duration_minutes: number;
  checkpoints: Checkpoint[];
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