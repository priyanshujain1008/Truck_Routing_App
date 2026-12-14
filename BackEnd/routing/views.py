import bisect
import json
import math
import traceback
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from django.conf import settings
from django.db import connections
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST
import requests
from .risk_engine import calculate_checkpoint_risk
from .utils import decode_polyline6, haversine_miles
from .services import get_weather_at_time

MAX_ROUTES = 3
MAX_CHECKPOINTS = 24
BASE_MILESTONES = [0, 10, 25, 50]


def fetch_mapbox_routes(origin, destination, extra_params=None, via=None):
    """origin/destination = 'lon,lat'. via = (lon, lat) optional."""
    points = origin
    if via:
        points += f";{via[0]},{via[1]}"
    points += f";{destination}"
    url = f"https://api.mapbox.com/directions/v5/mapbox/driving/{points}"
    params = {
        'alternatives': 'false' if via else 'true',
        'steps': 'false',
        'overview': 'full',          # poori accurate geometry (sadak ke mutabik)
        'geometries': 'polyline6',
        'access_token': settings.MAPBOX_TOKEN,
    }
    if extra_params:
        params.update(extra_params)
    resp = requests.get(url, params=params, timeout=15)
    resp.raise_for_status()
    return resp.json().get('routes', [])


def is_duplicate(candidate, existing):
    for r in existing:
        if r['geometry'] == candidate['geometry']:
            return True
        close_dist = abs(r['distance'] - candidate['distance']) < r['distance'] * 0.01
        close_dur = abs(r['duration'] - candidate['duration']) < r['duration'] * 0.01
        if close_dist and close_dur:
            return True
    return False


def get_three_routes(origin, destination):
    routes = fetch_mapbox_routes(origin, destination)[:MAX_ROUTES]
    if not routes:
        return routes

    for extra in ({'exclude': 'motorway'}, {'exclude': 'toll'}):
        if len(routes) >= MAX_ROUTES:
            break
        try:
            for cand in fetch_mapbox_routes(origin, destination, extra_params={**extra, 'alternatives': 'false'}):
                if not is_duplicate(cand, routes) and len(routes) < MAX_ROUTES:
                    routes.append(cand)
        except Exception:
            pass

    if len(routes) < MAX_ROUTES:
        try:
            pts = decode_polyline6(routes[0]['geometry'])  # (lat, lon)
            mid = pts[len(pts) // 2]
            dy = pts[-1][0] - pts[0][0]
            dx = pts[-1][1] - pts[0][1]
            length = math.hypot(dx, dy) or 1
            px, py = -dy / length, dx / length
            offset = length * 0.12
            for sign in (1, -1):
                if len(routes) >= MAX_ROUTES:
                    break
                via = (mid[1] + sign * px * offset, mid[0] + sign * py * offset)
                try:
                    for cand in fetch_mapbox_routes(origin, destination, via=via):
                        if not is_duplicate(cand, routes) and len(routes) < MAX_ROUTES:
                            routes.append(cand)
                except Exception:
                    pass
        except Exception:
            pass

    return routes[:MAX_ROUTES]


def build_milestones(total_miles):
    """0, 10, 25, 50 ke baad poore route par barabar doori par (max MAX_CHECKPOINTS)."""
    ms = [m for m in BASE_MILESTONES if m < total_miles * 0.95]
    if total_miles > 50:
        slots = max(MAX_CHECKPOINTS - len(ms) - 1, 1)   # last slot destination ka
        step = max(50, math.ceil((total_miles - 50) / slots))
        m = 50 + step
        while m < total_miles * 0.95:
            ms.append(m)
            m += step
    return ms


def safe_weather(lat, lon, eta):
    try:
        return get_weather_at_time(lat, lon, eta)
    except Exception:
        traceback.print_exc()
        return {'windspeed': 0, 'precip': 0, 'snow': 0}
    finally:
        connections.close_all()  # worker thread ke DB connections band


@csrf_exempt
@require_POST
def get_routes(request):
    try:
        data = json.loads(request.body)
        origin = data.get('origin')
        destination = data.get('destination')
        departure_time_str = data.get('departure_time')
        load_weight = int(data.get('load_weight', 0))

        departure_time = datetime.fromisoformat(departure_time_str)

        routes = get_three_routes(origin, destination)
        processed_routes = []

        for idx, route in enumerate(routes):
            distance_miles = route['distance'] / 1609.34
            duration_secs = route['duration']

            coords = decode_polyline6(route['geometry'])  # (lat, lon)

            route_points = [{'lat': coords[0][0], 'lon': coords[0][1], 'dist': 0}]
            current_dist = 0
            for i in range(1, len(coords)):
                d = haversine_miles(coords[i-1][0], coords[i-1][1], coords[i][0], coords[i][1])
                current_dist += d
                route_points.append({'lat': coords[i][0], 'lon': coords[i][1], 'dist': current_dist})

            poly_total = route_points[-1]['dist'] or 0.001
            dists = [p['dist'] for p in route_points]

            def point_at(m):
                i = bisect.bisect_left(dists, m)
                if i <= 0:
                    return route_points[0]
                if i >= len(route_points):
                    return route_points[-1]
                a, b = route_points[i-1], route_points[i]
                span = (b['dist'] - a['dist']) or 1
                t = (m - a['dist']) / span
                return {
                    'lat': a['lat'] + (b['lat'] - a['lat']) * t,
                    'lon': a['lon'] + (b['lon'] - a['lon']) * t,
                    'dist': m,
                }

            # Sample points: milestones + destination
            samples = [point_at(m) for m in build_milestones(poly_total)]
            samples.append(route_points[-1])
            for s in samples:
                s['eta'] = departure_time + timedelta(seconds=duration_secs * (s['dist'] / poly_total))

            # Weather parallel mein
            with ThreadPoolExecutor(max_workers=8) as pool:
                weathers = list(pool.map(lambda s: safe_weather(s['lat'], s['lon'], s['eta']), samples))

            checkpoints = []
            for s, weather in zip(samples, weathers):
                risk_data = calculate_checkpoint_risk(weather, load_weight)
                checkpoints.append({
                    'lat': s['lat'],
                    'lon': s['lon'],
                    'distance_miles': round(s['dist'], 2),
                    'eta': s['eta'].isoformat(),
                    'weather': weather,
                    'weather_details': risk_data['weather_details'],
                    'risk': risk_data['final_risk'],
                    'final_risk': risk_data['final_risk'],
                    'base_risk': risk_data['base_risk']
                })

            # Route metrics
            severe_miles = 0
            high_miles = 0
            no_travel_miles = 0
            total_risk_score = 0
            risk_levels = {"Low": 1, "Moderate": 2, "High": 3, "Severe": 4, "No Travel": 5}

            for i in range(len(checkpoints)):
                cp = checkpoints[i]
                next_dist = checkpoints[i+1]['distance_miles'] if i+1 < len(checkpoints) else poly_total
                segment_dist = max(next_dist - cp['distance_miles'], 0)

                if cp['risk'] == 'Severe': severe_miles += segment_dist
                elif cp['risk'] == 'High': high_miles += segment_dist
                elif cp['risk'] == 'No Travel': no_travel_miles += segment_dist

                total_risk_score += risk_levels.get(cp['risk'], 1) * segment_dist

            avg_risk = total_risk_score / poly_total if poly_total > 0 else 0

            processed_routes.append({
                'id': idx,
                'distance_miles': round(distance_miles, 2),
                'duration_mins': round(duration_secs / 60, 2),
                'geometry': route['geometry'],
                'checkpoints': checkpoints,
                'metrics': {
                    'severe_miles': round(severe_miles, 2),
                    'high_miles': round(high_miles, 2),
                    'no_travel_miles': round(no_travel_miles, 2),
                    'avg_risk': round(avg_risk, 2)
                },
                'score': round(avg_risk, 2)
            })

        def route_sort_key(r):
            return (
                r['metrics']['no_travel_miles'],
                r['metrics']['severe_miles'],
                r['metrics']['high_miles'],
                r['metrics']['avg_risk'],
                r['duration_mins']
            )

        processed_routes.sort(key=route_sort_key)
        recommended_id = processed_routes[0]['id'] if processed_routes else None

        return JsonResponse({
            'routes': processed_routes,
            'recommended_route_id': recommended_id
        })
    except Exception as e:
        traceback.print_exc()
        return JsonResponse({'error': str(e)}, status=500)