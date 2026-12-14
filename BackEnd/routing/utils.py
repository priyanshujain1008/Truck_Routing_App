import math

def decode_polyline6(polyline):
    """Decodes a polyline with precision 6 (used by Mapbox)."""
    index = 0
    lat = 0
    lng = 0
    coordinates = []
    
    while index < len(polyline):
        shift = 0
        result = 0
        while True:
            b = ord(polyline[index]) - 63
            index += 1
            result |= (b & 0x1f) << shift
            shift += 5
            if b < 0x20:
                break
        
        dlat = ~(result >> 1) if (result & 1) else (result >> 1)
        lat += dlat
        
        shift = 0
        result = 0
        while True:
            b = ord(polyline[index]) - 63
            index += 1
            result |= (b & 0x1f) << shift
            shift += 5
            if b < 0x20:
                break
                
        dlng = ~(result >> 1) if (result & 1) else (result >> 1)
        lng += dlng
        
        # Mapbox uses precision 6 (1e6)
        coordinates.append((lat / 1e6, lng / 1e6))
        
    return coordinates

def haversine_miles(lat1, lon1, lat2, lon2):
    """Calculates the great-circle distance in miles between two points."""
    R = 3958.8  # Earth radius in miles
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat1)) * \
        math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    
    return R * c