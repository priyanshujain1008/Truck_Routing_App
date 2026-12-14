import requests
from django.conf import settings

def get_weather_at_time(lat, lon, target_time):
    """
    Fetches weather for a specific location and time.
    Uses OpenWeatherMap One Call API.
    """
    api_key = settings.WEATHER_API_KEY
    if not api_key:
        return {"windspeed": 0, "precip": 0, "snow": 0}  # Fallback for missing keys
        
    url = "https://api.openweathermap.org/data/3.0/onecall"
    params = {
        'lat': lat,
        'lon': lon,
        'appid': api_key,
        'units': 'imperial'  # Returns mph, in/hr
    }
    
    try:
        response = requests.get(url, params=params, timeout=5)
        response.raise_for_status()
        data = response.json()
        
        # Find the closest hourly forecast to the truck's ETA
        target_ts = int(target_time.timestamp())
        hourly = data.get('hourly', [])
        if not hourly:
            return {"windspeed": 0, "precip": 0, "snow": 0}
            
        closest_hour = min(hourly, key=lambda x: abs(x['dt'] - target_ts))
        return {
            "windspeed": closest_hour.get('wind_speed', 0),
            "precip": closest_hour.get('rain', {}).get('1h', 0) if 'rain' in closest_hour else 0,
            "snow": closest_hour.get('snow', {}).get('1h', 0) if 'snow' in closest_hour else 0
        }
    except Exception as e:
        print(f"Weather API error: {e}")
        return {"windspeed": 0, "precip": 0, "snow": 0}