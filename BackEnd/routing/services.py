from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import math
from typing import Any, Dict, List, Optional, Tuple
import requests
from django.conf import settings


DEFAULT_WEATHER = {
    "windspeed": 0.0,
    "windgust": 0.0,
    "rain": 0.0,
    "precip": 0.0,
    "snow": 0.0,
    "temp_f": None,
}


def parse_lon_lat(text: str) -> Optional[Tuple[float, float]]:
    """Return (lon, lat) if `text` is formatted as 'lon,lat', else None."""
    if not text or "," not in text:
        return None
    parts = [p.strip() for p in text.split(",")]
    if len(parts) != 2:
        return None
    try:
        lon, lat = float(parts[0]), float(parts[1])
        if -180 <= lon <= 180 and -90 <= lat <= 90:
            return lon, lat
    except ValueError:
        return None
    return None


def geocode_search(query: str, limit: int = 5) -> List[Dict[str, Any]]:
    """Search places via Mapbox Geocoding API with OpenStreetMap Nominatim fallback."""
    q = (query or "").strip()
    if len(q) < 2:
        return []

    token = getattr(settings, "MAPBOX_TOKEN", None)
    if token:
        try:
            resp = requests.get(
                f"https://api.mapbox.com/geocoding/v5/mapbox.places/{requests.utils.quote(q)}.json",
                params={
                    "access_token": token,
                    "limit": limit,
                    "types": "place,locality,postcode,address,poi,region",
                    "country": "us,ca,mx",
                },
                timeout=6,
            )
            if resp.ok:
                features = resp.json().get("features", [])
                if not features:
                    # Retry worldwide without country filter if nothing matched North America
                    resp = requests.get(
                        f"https://api.mapbox.com/geocoding/v5/mapbox.places/{requests.utils.quote(q)}.json",
                        params={"access_token": token, "limit": limit},
                        timeout=6,
                    )
                    if resp.ok:
                        features = resp.json().get("features", [])
                results = []
                for f in features:
                    center = f.get("center") or []
                    if len(center) == 2:
                        results.append({
                            "display_name": f.get("place_name") or f.get("text") or q,
                            "short_name": f.get("text") or f.get("place_name") or q,
                            "lon": round(float(center[0]), 6),
                            "lat": round(float(center[1]), 6),
                        })
                if results:
                    return results
        except Exception as exc:
            print(f"Mapbox geocode error: {exc}")

    # Fallback to Nominatim
    try:
        resp = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"format": "json", "q": q, "limit": limit, "addressdetails": 1},
            headers={"User-Agent": "SpotterTruckRouting/1.0"},
            timeout=6,
        )
        if resp.ok:
            return [
                {
                    "display_name": item.get("display_name", q),
                    "short_name": item.get("name") or item.get("display_name", q).split(",")[0],
                    "lon": round(float(item["lon"]), 6),
                    "lat": round(float(item["lat"]), 6),
                }
                for item in resp.json()
                if "lon" in item and "lat" in item
            ]
    except Exception as exc:
        print(f"Nominatim geocode error: {exc}")

    return []


def resolve_location(raw: str) -> Tuple[str, str]:
    """
    Accepts either 'lon,lat' or a place name (e.g. 'Chicago, IL').
    Returns ('lon,lat', display_label).
    """
    coords = parse_lon_lat(raw)
    if coords is not None:
        return f"{coords[0]},{coords[1]}", raw

    matches = geocode_search(raw, limit=1)
    if not matches:
        raise ValueError(f"Could not find location: '{raw}'")
    top = matches[0]
    return f"{top['lon']},{top['lat']}", top["display_name"]


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _fetch_open_meteo_chunk(
    coords: List[Tuple[float, float]],
    past_days: int,
    forecast_days: int,
) -> List[Optional[Dict[str, Any]]]:
    lats = ",".join(f"{c[0]:.4f}" for c in coords)
    lons = ",".join(f"{c[1]:.4f}" for c in coords)
    resp = requests.get(
        "https://api.open-meteo.com/v1/forecast",
        params={
            "latitude": lats,
            "longitude": lons,
            "hourly": "wind_speed_10m,wind_gusts_10m,rain,snowfall,temperature_2m",
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "temperature_unit": "fahrenheit",
            "timezone": "UTC",
            "past_days": past_days,
            "forecast_days": forecast_days,
        },
        timeout=12,
    )
    resp.raise_for_status()
    payload = resp.json()
    items = payload if isinstance(payload, list) else [payload]

    parsed: List[Optional[Dict[str, Any]]] = []
    for item in items:
        hourly = item.get("hourly") or {}
        times = hourly.get("time") or []
        if not times:
            parsed.append(None)
            continue
        epochs = []
        for ts in times:
            # Open-Meteo UTC timestamps are 'YYYY-MM-DDTHH:MM'
            dt = datetime.fromisoformat(ts).replace(tzinfo=timezone.utc)
            epochs.append(int(dt.timestamp()))
        parsed.append({
            "epochs": epochs,
            "wind": hourly.get("wind_speed_10m") or [],
            "gust": hourly.get("wind_gusts_10m") or [],
            "rain": hourly.get("rain") or [],
            "snow": hourly.get("snowfall") or [],
            "temp": hourly.get("temperature_2m") or [],
        })
    return parsed


def _fetch_visual_crossing(lat: float, lon: float, start_dt: datetime, end_dt: datetime) -> Optional[Dict[str, Any]]:
    api_key = getattr(settings, "WEATHER_API_KEY", None)
    if not api_key:
        return None
    s_str = _to_utc(start_dt).strftime("%Y-%m-%d")
    e_str = (_to_utc(end_dt) + timedelta(days=1)).strftime("%Y-%m-%d")
    url = f"https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timeline/{lat:.4f},{lon:.4f}/{s_str}/{e_str}"
    try:
        resp = requests.get(
            url,
            params={
                "key": api_key,
                "unitGroup": "us",
                "include": "hours",
                "elements": "datetimeEpoch,windspeed,windgust,precip,snow,preciptype,temp",
            },
            timeout=10,
        )
        resp.raise_for_status()
        data = resp.json()
        epochs, wind, gust, rain, snow, temp = [], [], [], [], [], []
        for day in data.get("days", []):
            for hr in day.get("hours", []):
                epochs.append(int(hr["datetimeEpoch"]))
                w = float(hr.get("windspeed") or 0)
                g = float(hr.get("windgust") or w)
                p = float(hr.get("precip") or 0)
                sn = float(hr.get("snow") or 0)
                ptypes = hr.get("preciptype") or []
                # Visual Crossing `precip` is total liquid equivalent; only count as rain if rain is in preciptype (or snow == 0)
                rn = p if ("rain" in ptypes or (sn == 0 and p > 0)) else 0.0
                wind.append(w)
                gust.append(g)
                rain.append(rn)
                snow.append(sn)
                temp.append(hr.get("temp"))
        if not epochs:
            return None
        return {"epochs": epochs, "wind": wind, "gust": gust, "rain": rain, "snow": snow, "temp": temp}
    except Exception as exc:
        print(f"Visual Crossing fallback error: {exc}")
        return None


class WeatherForecastCache:
    """
    Batch-fetches hourly weather forecasts for all unique spatial coordinates
    across checkpoints and 0-48h corridor heatmap points, and answers
    O(1)/O(log N) lookups for any (lat, lon, target_dt).
    """

    def __init__(self, coords: List[Tuple[float, float]], min_dt: datetime, max_dt: datetime):
        self._series: Dict[Tuple[float, float], Dict[str, Any]] = {}
        min_utc = _to_utc(min_dt)
        max_utc = _to_utc(max_dt)
        now_utc = datetime.now(timezone.utc)

        # Deduplicate to ~0.04 deg (~2.8 mi) grid so shared segments fetch once
        unique_keys = list({(round(lat, 2), round(lon, 2)) for lat, lon in coords})
        if not unique_keys:
            return

        days_past = max(0, math.ceil((now_utc - min_utc).total_seconds() / 86400) + 1)
        days_ahead = max(3, math.ceil((max_utc - now_utc).total_seconds() / 86400) + 2)

        use_open_meteo = days_past <= 7 and days_ahead <= 16
        if use_open_meteo:
            chunk_size = 50
            chunks = [unique_keys[i : i + chunk_size] for i in range(0, len(unique_keys), chunk_size)]
            try:
                with ThreadPoolExecutor(max_workers=6) as pool:
                    results = list(
                        pool.map(lambda c: _fetch_open_meteo_chunk(c, min(days_past, 7), min(days_ahead, 16)), chunks)
                    )
                for chunk, res_list in zip(chunks, results):
                    for key, series in zip(chunk, res_list):
                        if series:
                            self._series[key] = series
            except Exception as exc:
                print(f"Open-Meteo batch error, falling back to Visual Crossing: {exc}")

        # Fallback for any missing keys or out-of-range dates
        missing = [k for k in unique_keys if k not in self._series]
        if missing:
            with ThreadPoolExecutor(max_workers=6) as pool:
                vc_results = list(pool.map(lambda k: _fetch_visual_crossing(k[0], k[1], min_utc, max_utc), missing))
            for k, series in zip(missing, vc_results):
                if series:
                    self._series[k] = series

    def get_weather_at(self, lat: float, lon: float, target_dt: datetime) -> Dict[str, Any]:
        key = (round(lat, 2), round(lon, 2))
        series = self._series.get(key)
        if not series or not series["epochs"]:
            return dict(DEFAULT_WEATHER)

        target_epoch = int(_to_utc(target_dt).timestamp())
        epochs = series["epochs"]

        # Binary search closest hour
        lo, hi = 0, len(epochs) - 1
        while lo < hi:
            mid = (lo + hi) >> 1
            if epochs[mid] < target_epoch:
                lo = mid + 1
            else:
                hi = mid
        idx = lo
        if idx > 0 and abs(epochs[idx - 1] - target_epoch) < abs(epochs[idx] - target_epoch):
            idx -= 1

        wind = float(series["wind"][idx] or 0) if idx < len(series["wind"]) else 0.0
        gust = float(series["gust"][idx] or wind) if idx < len(series["gust"]) else wind
        rain = float(series["rain"][idx] or 0) if idx < len(series["rain"]) else 0.0
        snow = float(series["snow"][idx] or 0) if idx < len(series["snow"]) else 0.0
        temp = series["temp"][idx] if idx < len(series["temp"]) else None

        return {
            "windspeed": round(wind, 1),
            "windgust": round(gust, 1),
            "rain": round(rain, 2),
            "precip": round(rain, 2),
            "snow": round(snow, 2),
            "temp_f": round(float(temp), 1) if temp is not None else None,
        }


def get_weather_at_time(lat: float, lon: float, target_time: datetime) -> Dict[str, Any]:
    """Single-point helper kept for compatibility."""
    cache = WeatherForecastCache([(lat, lon)], target_time, target_time + timedelta(hours=1))
    return cache.get_weather_at(lat, lon, target_time)
