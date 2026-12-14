from typing import Dict, Any

RISK_LEVELS = ["Low", "Moderate", "High", "Severe", "No Travel"]

def get_wind_risk(wind_mph: float) -> str:
    if wind_mph >= 55: return "No Travel"
    if wind_mph >= 45: return "Severe"
    if wind_mph >= 35: return "High"
    if wind_mph >= 25: return "Moderate"
    return "Low"

def get_rain_risk(rain_in_hr: float) -> str:
    if rain_in_hr > 1.00: return "No Travel"
    if rain_in_hr >= 0.50: return "Severe"
    if rain_in_hr >= 0.25: return "High"
    if rain_in_hr >= 0.10: return "Moderate"
    return "Low"

def get_snow_risk(snow_in_hr: float) -> str:
    if snow_in_hr > 3.0: return "No Travel"
    if snow_in_hr >= 2.0: return "Severe"
    if snow_in_hr >= 1.0: return "High"
    if snow_in_hr >= 0.5: return "Moderate"
    return "Low"

def apply_load_rules(base_risk: str, wind_mph: float, load_weight_lbs: int) -> str:
    if wind_mph >= 55: return "No Travel"
    if 45 <= wind_mph <= 54 and load_weight_lbs > 30000: return "No Travel"
    if 35 <= wind_mph <= 44 and load_weight_lbs > 40000:
        if base_risk != "No Travel": return "Severe"
    return base_risk

def calculate_checkpoint_risk(weather_data: Dict[str, Any], load_weight_lbs: int) -> Dict[str, Any]:
    wind = weather_data.get("windspeed", 0)
    rain = weather_data.get("precip", 0)
    snow = weather_data.get("snow", 0)
    
    risks = [get_wind_risk(wind), get_rain_risk(rain), get_snow_risk(snow)]
    base_risk = max(risks, key=lambda x: RISK_LEVELS.index(x))
    final_risk = apply_load_rules(base_risk, wind, load_weight_lbs)
    
    return {
        "base_risk": base_risk,
        "final_risk": final_risk,
        "weather_details": {"wind": wind, "rain": rain, "snow": snow}
    }