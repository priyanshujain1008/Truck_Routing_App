import { RouteResponse, TripParams } from '../types';

const API_BASE =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL ||
  'http://127.0.0.1:8000/api';

export async function evaluateRoutes(params: TripParams): Promise<RouteResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 120000); // 2 min timeout

  try {
    const response = await fetch(`${API_BASE}/evaluate-routes/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `API Error: ${response.status}`);
    }

    const data: RouteResponse = await response.json();

    // Normalize checkpoint fields so frontend can rely on `final_risk` and `weather_details`
    data.routes = data.routes.map(route => ({
      ...route,
      checkpoints: route.checkpoints.map(cp => ({
        ...cp,
        final_risk: cp.risk || cp.final_risk,
        weather_details: cp.weather_details || {
          wind: cp.weather?.windspeed ?? 0,
          rain: cp.weather?.precip ?? 0,
          snow: cp.weather?.snow ?? 0,
        },
      })),
    }));

    return data;
  } catch (error: any) {
    if (error.name === 'AbortError') {
      throw new Error('Request timeout. The server took too long to respond.');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}