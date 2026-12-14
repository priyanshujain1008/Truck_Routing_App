import { Checkpoint, RiskLevel } from '../types';

const ORDER: RiskLevel[] = ['Low', 'Moderate', 'High', 'Severe', 'No Travel'];

export const windLevel = (w: number): RiskLevel =>
  w >= 55 ? 'No Travel' : w >= 45 ? 'Severe' : w >= 35 ? 'High' : w >= 25 ? 'Moderate' : 'Low';
export const rainLevel = (r: number): RiskLevel =>
  r > 1 ? 'No Travel' : r >= 0.5 ? 'Severe' : r >= 0.25 ? 'High' : r >= 0.1 ? 'Moderate' : 'Low';
export const snowLevel = (s: number): RiskLevel =>
  s > 3 ? 'No Travel' : s >= 2 ? 'Severe' : s >= 1 ? 'High' : s >= 0.5 ? 'Moderate' : 'Low';

export interface WeatherChip {
  icon: string;
  label: string;
  value: string;
  level: RiskLevel;
}

export const getChips = (cp: Checkpoint): WeatherChip[] => {
  const { wind, rain, snow } = cp.weather_details;
  const chips: WeatherChip[] = [];
  if (snow > 0) chips.push({ icon: '❄️', label: 'Snow', value: `${snow} in/hr`, level: snowLevel(snow) });
  if (rain > 0) chips.push({ icon: '🌧️', label: 'Rain', value: `${rain} in/hr`, level: rainLevel(rain) });
  if (snow <= 0 && rain <= 0) chips.push({ icon: '☀️', label: 'No rain/snow', value: '', level: 'Low' });
  chips.push({ icon: '💨', label: 'Wind', value: `${wind} mph`, level: windLevel(wind) });
  return chips;
};

export const dominantIcon = (cp: Checkpoint): string => {
  const { wind, rain, snow } = cp.weather_details;
  const cands = [
    { icon: '❄️', lvl: ORDER.indexOf(snowLevel(snow)), has: snow > 0 },
    { icon: '🌧️', lvl: ORDER.indexOf(rainLevel(rain)), has: rain > 0 },
    { icon: '💨', lvl: ORDER.indexOf(windLevel(wind)), has: wind >= 15 },
  ].filter(c => c.has);
  if (!cands.length) return '☀️';
  return cands.sort((a, b) => b.lvl - a.lvl)[0].icon;
};

export const describeCheckpoint = (cp: Checkpoint): string => {
  const { wind, rain, snow } = cp.weather_details;
  const parts: string[] = [];
  if (snow > 0) parts.push(`Snow ${snow} in/hr`);
  if (rain > 0) parts.push(`Rain ${rain} in/hr`);
  parts.push(`Wind ${wind} mph`);
  return parts.join(' · ');
};