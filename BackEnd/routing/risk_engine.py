from typing import Any, Dict, List, Optional

RISK_LEVELS = ["Low", "Moderate", "High", "Severe", "No Travel"]
RISK_SCORE_MAP = {
    "Low": 1,
    "Moderate": 2,
    "High": 3,
    "Severe": 4,
    "No Travel": 5,
}


def get_wind_risk(wind_mph: float) -> str:
    if wind_mph >= 55:
        return "No Travel"
    if wind_mph >= 45:
        return "Severe"
    if wind_mph >= 35:
        return "High"
    if wind_mph >= 25:
        return "Moderate"
    return "Low"


def get_rain_risk(rain_in_hr: float) -> str:
    if rain_in_hr > 1.00:
        return "No Travel"
    if rain_in_hr >= 0.50:
        return "Severe"
    if rain_in_hr >= 0.25:
        return "High"
    if rain_in_hr >= 0.10:
        return "Moderate"
    return "Low"


def get_snow_risk(snow_in_hr: float) -> str:
    if snow_in_hr > 3.0:
        return "No Travel"
    if snow_in_hr >= 2.0:
        return "Severe"
    if snow_in_hr >= 1.0:
        return "High"
    if snow_in_hr >= 0.5:
        return "Moderate"
    return "Low"


def apply_load_rules(base_risk: str, wind_mph: float, load_weight_lbs: int) -> tuple[str, Optional[str]]:
    """
    Apply truck load-weight overrides based on wind speed.
    Returns (final_risk, override_reason_or_none).
    """
    if wind_mph >= 55:
        return "No Travel", "Wind ≥ 55 mph: No Travel for any load"
    if 45 <= wind_mph < 55 and load_weight_lbs > 30000:
        if base_risk != "No Travel":
            return "No Travel", "Wind 45–54 mph + >30,000 lb load → No Travel"
        return "No Travel", None
    if 35 <= wind_mph < 45 and load_weight_lbs > 40000:
        if base_risk == "No Travel":
            return "No Travel", None
        if RISK_LEVELS.index(base_risk) < RISK_LEVELS.index("Severe"):
            return "Severe", "Wind 35–44 mph + >40,000 lb load → Severe"
    return base_risk, None


def calculate_checkpoint_risk(weather_data: Dict[str, Any], load_weight_lbs: int) -> Dict[str, Any]:
    wind = round(float(weather_data.get("windspeed", 0) or 0), 1)
    rain = round(float(weather_data.get("rain", weather_data.get("precip", 0)) or 0), 2)
    snow = round(float(weather_data.get("snow", 0) or 0), 2)

    risks = [get_wind_risk(wind), get_rain_risk(rain), get_snow_risk(snow)]
    base_risk = max(risks, key=lambda x: RISK_LEVELS.index(x))
    final_risk, override_reason = apply_load_rules(base_risk, wind, load_weight_lbs)

    return {
        "base_risk": base_risk,
        "final_risk": final_risk,
        "load_override": override_reason is not None,
        "override_reason": override_reason,
        "weather_details": {
            "wind": wind,
            "rain": rain,
            "snow": snow,
            "wind_gust": round(float(weather_data.get("windgust", wind) or wind), 1),
            "temp_f": round(float(weather_data.get("temp_f", 0) or 0), 1) if weather_data.get("temp_f") is not None else None,
        },
    }


def compute_route_metrics(checkpoints: List[Dict[str, Any]], total_miles: float) -> Dict[str, float]:
    """
    Compute route-level risk mileages and distance-weighted average risk using
    midpoint Voronoi intervals so every checkpoint (including origin & destination)
    contributes proportionally.
    """
    if not checkpoints or total_miles <= 0:
        return {
            "low_miles": round(max(total_miles, 0), 2),
            "moderate_miles": 0.0,
            "high_miles": 0.0,
            "severe_miles": 0.0,
            "no_travel_miles": 0.0,
            "avg_risk": 1.0,
        }

    counts = {lvl: 0.0 for lvl in RISK_LEVELS}
    weighted_score = 0.0
    n = len(checkpoints)

    for i, cp in enumerate(checkpoints):
        d_cur = float(cp["distance_miles"])
        start = 0.0 if i == 0 else (float(checkpoints[i - 1]["distance_miles"]) + d_cur) / 2.0
        end = total_miles if i == n - 1 else (d_cur + float(checkpoints[i + 1]["distance_miles"])) / 2.0
        seg = max(end - start, 0.0)
        risk = cp.get("final_risk") or cp.get("risk") or "Low"
        counts[risk] = counts.get(risk, 0.0) + seg
        weighted_score += RISK_SCORE_MAP.get(risk, 1) * seg

    avg_risk = weighted_score / total_miles if total_miles > 0 else 1.0
    return {
        "low_miles": round(counts["Low"], 2),
        "moderate_miles": round(counts["Moderate"], 2),
        "high_miles": round(counts["High"], 2),
        "severe_miles": round(counts["Severe"], 2),
        "no_travel_miles": round(counts["No Travel"], 2),
        "avg_risk": round(avg_risk, 2),
    }
