import requests
import math
from datetime import datetime, timedelta
from typing import List, Dict, Any, Tuple
from concurrent.futures import ThreadPoolExecutor, as_completed
from django.conf import settings


# ============================================================
# 1. MAPBOX ROUTES (unchanged — already fast)
# ============================================================
def get_mapbox_routes(origin: str, destination: str) -> List[Dict[str, Any]]:
    url = f"https://api.mapbox.com/directions/v5/mapbox/driving/{origin};{destination}"
    params = {
        "alternatives": "true",
        "geometries": "geojson",
        "access_token": settings.MAPBOX_TOKEN,
        "steps": "false",
    }
    response = requests.get(url, params=params, timeout=15)
    response.raise_for_status()
    return response.json().get("routes", [])[:3]


# ============================================================
# 2. HAVERSINE DISTANCE (unchanged)
# ============================================================
def haversine_distance(coord1: List[float], coord2: List[float]) -> float:
    lon1, lat1 = math.radians(coord1[0]), math.radians(coord1[1])
    lon2, lat2 = math.radians(coord2[0]), math.radians(coord2[1])
    dlon, dlat = lon2 - lon1, lat2 - lat1
    a = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(a))


# ============================================================
# 3. GENERATE CHECKPOINTS (unchanged)
# ============================================================
def generate_checkpoints(
    route: Dict[str, Any], departure_time: datetime, interval_miles: int = 25
) -> List[Dict[str, Any]]:
    coords = route["geometry"]["coordinates"]
    total_distance_meters = route["distance"]
    total_duration_seconds = route["duration"]
    interval_meters = interval_miles * 1609.34

    checkpoints = [
        {
            "lat": coords[0][1],
            "lon": coords[0][0],
            "distance_miles": 0,
            "eta": departure_time.isoformat(),
        }
    ]
    next_checkpoint_dist = interval_meters
    cumulative_distance = 0.0

    for i in range(1, len(coords)):
        cumulative_distance += haversine_distance(coords[i - 1], coords[i])
        if cumulative_distance >= next_checkpoint_dist:
            time_elapsed = (cumulative_distance / total_distance_meters) * total_duration_seconds
            eta = departure_time + timedelta(seconds=time_elapsed)
            checkpoints.append(
                {
                    "lat": coords[i][1],
                    "lon": coords[i][0],
                    "distance_miles": round(cumulative_distance / 1609.34, 1),
                    "eta": eta.isoformat(),
                }
            )
            next_checkpoint_dist += interval_meters
    return checkpoints


# ============================================================
# 4. WEATHER FOR ONE CHECKPOINT (unchanged logic)
# ============================================================
def get_weather_at_checkpoint(lat: float, lon: float, eta_iso: str) -> Dict[str, Any]:
    dt = datetime.fromisoformat(eta_iso)
    url = f"https://weather.visualcrossing.com/VisualCrossingWebServices/rest/services/timeline/{lat},{lon}/{dt.strftime('%Y-%m-%d')}"
    params = {
        "unitGroup": "us",
        "include": "hours",
        "key": settings.WEATHER_API_KEY,
        "contentType": "json",
    }
    try:
        response = requests.get(url, params=params, timeout=8)
        response.raise_for_status()
        hours_data = response.json().get("days", [{}])[0].get("hours", {})
        hour_data = hours_data.get(f"{dt.strftime('%H')}:00:00", {})
        return {
            "windspeed": hour_data.get("windspeed", 0),
            "precip": hour_data.get("precip", 0),
            "snow": hour_data.get("snow", 0),
        }
    except Exception:
        return {"windspeed": 0, "precip": 0, "snow": 0}


# ============================================================
# 5. 🚀 NEW: PARALLEL WEATHER FETCH (10x faster)
# ============================================================
def get_weather_batch(
    checkpoints: List[Dict[str, Any]], max_workers: int = 10
) -> List[Dict[str, Any]]:
    """
    Fetch weather for ALL checkpoints in parallel using ThreadPoolExecutor.
    Returns list of weather dicts in SAME ORDER as checkpoints.
    """

    def _fetch_one(cp: Dict[str, Any]) -> Dict[str, Any]:
        return get_weather_at_checkpoint(cp["lat"], cp["lon"], cp["eta"])

    results: List[Dict[str, Any]] = [{}] * len(checkpoints)

    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        # Submit all tasks and remember their index
        future_to_index = {
            pool.submit(_fetch_one, cp): idx for idx, cp in enumerate(checkpoints)
        }
        for future in as_completed(future_to_index):
            idx = future_to_index[future]
            try:
                results[idx] = future.result()
            except Exception:
                results[idx] = {"windspeed": 0, "precip": 0, "snow": 0}

    return results


# ============================================================
# 6. RISK CALCULATION (unchanged logic)
# ============================================================
def calculate_risk(
    wind: float, snow: float, rain: float, load_weight: float
) -> Tuple[str, str]:
    """Returns (base_risk, final_risk)"""
    # Base risk from weather
    if wind > 50 or snow > 12:
        base_risk = "No Travel"
    elif wind > 45 or snow > 8:
        base_risk = "Severe"
    elif wind > 35 or snow > 6 or rain > 2:
        base_risk = "High"
    elif wind > 25 or snow > 2 or rain > 1:
        base_risk = "Moderate"
    else:
        base_risk = "Low"

    # Load multiplier
    if load_weight > 40000:
        multiplier = 1.6
    elif load_weight > 25000:
        multiplier = 1.3
    elif load_weight > 10000:
        multiplier = 1.1
    else:
        multiplier = 1.0

    # Escalate risk based on load
    risk_order = ["Low", "Moderate", "High", "Severe", "No Travel"]
    base_idx = risk_order.index(base_risk)
    escalated_idx = min(len(risk_order) - 1, base_idx + (1 if multiplier > 1.3 else 0))
    final_risk = risk_order[escalated_idx]

    return base_risk, final_risk


# ============================================================
# 7. 🎯 MAIN: EVALUATE ROUTES (the function your view calls)
# ============================================================
def evaluate_routes(
    origin: str,
    destination: str,
    departure_time: datetime,
    load_weight: float,
) -> Dict[str, Any]:
    """
    Main entry point. Returns:
    {
        "routes": [...],
        "recommended_route_id": int
    }
    """
    # Step 1: Get routes from Mapbox
    raw_routes = get_mapbox_routes(origin, destination)
    if not raw_routes:
        raise ValueError("No routes found between origin and destination")

    processed_routes = []

    for idx, raw_route in enumerate(raw_routes):
        # Step 2: Generate checkpoints along the route
        checkpoints = generate_checkpoints(raw_route, departure_time)

        # Step 3: 🚀 Fetch weather for ALL checkpoints in PARALLEL
        weather_list = get_weather_batch(checkpoints, max_workers=10)

        # Step 4: Calculate risk for each checkpoint
        enriched_checkpoints = []
        total_risk_score = 0.0
        risk_weight = {"Low": 1, "Moderate": 2, "High": 3, "Severe": 4, "No Travel": 5}

        for cp, weather in zip(checkpoints, weather_list):
            base_risk, final_risk = calculate_risk(
                wind=weather.get("windspeed", 0),
                snow=weather.get("snow", 0),
                rain=weather.get("precip", 0),
                load_weight=load_weight,
            )
            total_risk_score += risk_weight[final_risk]

            enriched_checkpoints.append(
                {
                    "lat": cp["lat"],
                    "lon": cp["lon"],
                    "distance_miles": cp["distance_miles"],
                    "eta": cp["eta"],
                    "base_risk": base_risk,
                    "final_risk": final_risk,
                    "weather_details": {
                        "wind": weather.get("windspeed", 0),
                        "rain": weather.get("precip", 0),
                        "snow": weather.get("snow", 0),
                    },
                }
            )

        # Step 5: Build route object
        processed_routes.append(
            {
                "id": idx,
                "geometry": raw_route["geometry"],
                "distance_miles": round(raw_route["distance"] / 1609.34, 1),
                "duration_minutes": round(raw_route["duration"] / 60, 1),
                "checkpoints": enriched_checkpoints,
                "score": round(total_risk_score / max(len(enriched_checkpoints), 1), 2),
            }
        )

    # Step 6: Recommend route with LOWEST risk score
    recommended_id = min(
        range(len(processed_routes)),
        key=lambda i: processed_routes[i]["score"],
    )

    return {
        "routes": processed_routes,
        "recommended_route_id": recommended_id,
    }