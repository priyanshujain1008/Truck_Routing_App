import { Checkpoint, RiskLevel } from '../types';

export const RISK_ORDER: RiskLevel[] = ['Low', 'Moderate', 'High', 'Severe', 'No Travel'];

export const RISK_COLORS: Record<RiskLevel, string> = {
  Low: '#10b981',
  Moderate: '#f59e0b',
  High: '#f97316',
  Severe: '#ef4444',
  'No Travel': '#e11d48',
};

export const RISK_BG: Record<RiskLevel, string> = {
  Low: 'rgba(16, 185, 129, 0.16)',
  Moderate: 'rgba(245, 158, 11, 0.16)',
  High: 'rgba(249, 115, 22, 0.18)',
  Severe: 'rgba(239, 68, 68, 0.2)',
  'No Travel': 'rgba(225, 29, 72, 0.25)',
};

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
  if (snow <= 0 && rain <= 0) chips.push({ icon: '☀️', label: 'Clear', value: '0 in/hr', level: 'Low' });
  chips.push({ icon: '💨', label: 'Wind', value: `${wind} mph`, level: windLevel(wind) });
  return chips;
};

export const dominantIcon = (cp: Checkpoint): string => {
  const { wind, rain, snow } = cp.weather_details;
  const cands = [
    { icon: '❄️', lvl: RISK_ORDER.indexOf(snowLevel(snow)), has: snow > 0 },
    { icon: '🌧️', lvl: RISK_ORDER.indexOf(rainLevel(rain)), has: rain > 0 },
    { icon: '💨', lvl: RISK_ORDER.indexOf(windLevel(wind)), has: wind >= 15 },
  ].filter(c => c.has);
  if (!cands.length) return '☀️';
  return cands.sort((a, b) => b.lvl - a.lvl)[0].icon;
};

export const formatDuration = (mins: number): string => {
  const totalMins = Math.round(mins);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};

export const formatETA = (isoStr: string): string => {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};
