import bisect
import json
import math
import traceback
from datetime import datetime, timedelta, timezone
from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST
import requests

from .risk_engine import (
    RISK_LEVELS,
    calculate_checkpoint_risk,
    compute_route_metrics,
)
from .serializers import RouteRequestSerializer
from .services import WeatherForecastCache, geocode_search, resolve_location
from .utils import decode_polyline6, haversine_miles

MAX_ROUTES = 3
HEATMAP_CORRIDOR_POINTS = 24
FORECAST_HORIZON_HOURS = 48


def fetch_mapbox_routes(origin, destination, extra_params=None, via=None):
    """origin/destination = 'lon,lat'. via = (lon, lat) optional."""
    points = origin
    if via:
        points += f";{via[0]},{via[1]}"
    points += f";{destination}"
    url = f"https://api.mapbox.com/directions/v5/mapbox/driving/{points}"
    params = {
        "alternatives": "false" if via else "true",
        "steps": "false",
        "overview": "full",
        "geometries": "polyline6",
        "access_token": settings.MAPBOX_TOKEN,
    }
    if extra_params:
        params.update(extra_params)
    resp = requests.get(url, params=params, timeout=15)
    resp.raise_for_status()
    return resp.json().get("routes", [])


def is_duplicate(candidate, existing):
    for r in existing:
        if r["geometry"] == candidate["geometry"]:
            return True
        close_dist = abs(r["distance"] - candidate["distance"]) < max(r["distance"], 1) * 0.01
        close_dur = abs(r["duration"] - candidate["duration"]) < max(r["duration"], 1) * 0.01
        if close_dist and close_dur:
            return True
    return False


def get_three_routes(origin, destination):
    routes = fetch_mapbox_routes(origin, destination)[:MAX_ROUTES]
    if not routes:
        return routes

    for extra in ({"exclude": "motorway"}, {"exclude": "toll"}):
        if len(routes) >= MAX_ROUTES:
            break
        try:
            for cand in fetch_mapbox_routes(
                origin, destination, extra_params={**extra, "alternatives": "false"}
            ):
                if not is_duplicate(cand, routes) and len(routes) < MAX_ROUTES:
                    routes.append(cand)
        except Exception:
            pass

    if len(routes) < MAX_ROUTES:
        try:
            pts = decode_polyline6(routes[0]["geometry"])  # (lat, lon)
            mid = pts[len(pts) // 2]
            dy = pts[-1][0] - pts[0][0]
            dx = pts[-1][1] - pts[0][1]
            length = math.hypot(dx, dy) or 1
            px, py = -dy / length, dx / length
            for scale in (0.12, 0.22):
                for sign in (1, -1):
                    if len(routes) >= MAX_ROUTES:
                        break
                    offset = length * scale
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


def build_milestones(total_miles: float, interval_miles: int) -> list[float]:
    """Generate sampling distances every `interval_miles` (10, 25, or 50) from 0 up to destination."""
    step = interval_miles if interval_miles in (10, 25, 50) else 25
    ms = [0.0]
    m = float(step)
    while m < total_miles * 0.985:
        ms.append(m)
        m += step
    return ms


def _extract_route_summary(route: dict, index: int) -> str:
    legs = route.get("legs") or []
    summaries = [leg.get("summary", "").strip() for leg in legs if leg.get("summary")]
    combined = " / ".join(s for s in summaries if s)
    if combined:
        return f"Via {combined}"
    return f"Corridor Option {index + 1}"


def _build_recommendation_reason(best: dict, others: list[dict]) -> str:
    m = best["metrics"]
    hrs = int(best["duration_mins"] // 60)
    mins = int(round(best["duration_mins"] % 60))
    time_str = f"{hrs}h {mins}m" if hrs else f"{mins}m"

    if m["no_travel_miles"] > 0:
        return (
            f"All routes have No-Travel segments; Option {best['id'] + 1} minimizes "
            f"No-Travel exposure ({m['no_travel_miles']} mi) and Severe weather ({m['severe_miles']} mi)."
        )

    parts = [
        f"{m['severe_miles']} Severe mi",
        f"{m['high_miles']} High-risk mi",
        f"avg risk {m['avg_risk']:.2f}/5",
        f"ETA {time_str}",
    ]
    if others:
        max_sev = max(o["metrics"]["severe_miles"] for o in others)
        max_high = max(o["metrics"]["high_miles"] for o in others)
        if max_sev > m["severe_miles"]:
            parts[0] = f"fewest Severe miles ({m['severe_miles']} vs {max_sev} mi)"
        elif max_high > m["high_miles"]:
            parts[1] = f"fewest High-risk miles ({m['high_miles']} vs {max_high} mi)"
    return "Best balance of safety & time: " + ", ".join(parts) + "."


@require_GET
def geocode(request):
    q = request.GET.get("q", "").strip()
    if len(q) < 2:
        return JsonResponse({"results": []})
    results = geocode_search(q, limit=5)
    return JsonResponse({"results": results})


@require_GET
def map_config(request):
    return JsonResponse({"mapbox_token": getattr(settings, "MAPBOX_TOKEN", "") or ""})


@csrf_exempt
@require_POST
def get_routes(request):
    try:
        raw_body = json.loads(request.body or "{}")
        serializer = RouteRequestSerializer(data=raw_body)
        if not serializer.is_valid():
            return JsonResponse({"error": "Invalid input parameters", "details": serializer.errors}, status=400)

        validated = serializer.validated_data
        origin_raw = validated["origin"]
        destination_raw = validated["destination"]
        departure_time_str = validated["departure_time"]
        load_weight = int(validated["load_weight"])
        sample_interval = int(validated.get("sample_interval", 25))

        try:
            departure_time = datetime.fromisoformat(departure_time_str.replace("Z", "+00:00"))
        except ValueError:
            return JsonResponse({"error": "Invalid departure_time format. Expected ISO 8601."}, status=400)

        if departure_time.tzinfo is None:
            departure_time = departure_time.replace(tzinfo=timezone.utc)
        else:
            departure_time = departure_time.astimezone(timezone.utc)

        origin_coords, origin_label = resolve_location(origin_raw)
        dest_coords, dest_label = resolve_location(destination_raw)

        routes = get_three_routes(origin_coords, dest_coords)
        if not routes:
            return JsonResponse({"error": "No driving routes found between these locations."}, status=404)

        # First pass: build route geometry, checkpoint coordinates/ETAs, and heatmap sample points
        prepared_routes = []
        all_weather_coords = []
        max_eta = departure_time + timedelta(hours=FORECAST_HORIZON_HOURS)

        for idx, route in enumerate(routes):
            distance_miles = route["distance"] / 1609.34
            duration_secs = route["duration"]
            coords = decode_polyline6(route["geometry"])  # (lat, lon)

            route_points = [{"lat": coords[0][0], "lon": coords[0][1], "dist": 0.0}]
            current_dist = 0.0
            for i in range(1, len(coords)):
                d = haversine_miles(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1])
                current_dist += d
                route_points.append({"lat": coords[i][0], "lon": coords[i][1], "dist": current_dist})

            poly_total = route_points[-1]["dist"] or 0.001
            dists = [p["dist"] for p in route_points]

            def point_at(m: float, _rp=route_points, _dists=dists):
                i = bisect.bisect_left(_dists, m)
                if i <= 0:
                    return dict(_rp[0])
                if i >= len(_rp):
                    return dict(_rp[-1])
                a, b = _rp[i - 1], _rp[i]
                span = (b["dist"] - a["dist"]) or 1.0
                t = (m - a["dist"]) / span
                return {
                    "lat": a["lat"] + (b["lat"] - a["lat"]) * t,
                    "lon": a["lon"] + (b["lon"] - a["lon"]) * t,
                    "dist": m,
                }

            milestones = build_milestones(distance_miles, sample_interval)
            scale = poly_total / distance_miles if distance_miles > 0 else 1.0
            samples = [point_at(m * scale) for m in milestones]
            samples.append(dict(route_points[-1]))
            for idx_s, m in enumerate(milestones):
                samples[idx_s]["dist"] = m
            samples[-1]["dist"] = distance_miles

            for s in samples:
                eta = departure_time + timedelta(seconds=duration_secs * (s["dist"] / max(distance_miles, 0.001)))
                s["eta"] = eta
                if eta > max_eta:
                    max_eta = eta
                all_weather_coords.append((s["lat"], s["lon"]))

            # Evenly spaced corridor points for the 0-48h weather heatmap
            hm_count = min(HEATMAP_CORRIDOR_POINTS, max(8, len(samples)))
            hm_points = []
            for k in range(hm_count):
                dist_k = distance_miles * (k / max(hm_count - 1, 1))
                pt_k = point_at(dist_k * scale)
                pt_k["dist"] = dist_k
                hm_points.append(pt_k)
                all_weather_coords.append((pt_k["lat"], pt_k["lon"]))

            prepared_routes.append({
                "idx": idx,
                "route": route,
                "summary": _extract_route_summary(route, idx),
                "distance_miles": distance_miles,
                "duration_secs": duration_secs,
                "poly_total": poly_total,
                "samples": samples,
                "hm_points": hm_points,
            })

        # Single batched weather fetch across all 3 routes' checkpoints + 0-48h corridor points
        weather_cache = WeatherForecastCache(all_weather_coords, departure_time, max_eta)

        processed_routes = []
        for pr in prepared_routes:
            checkpoints = []
            for s in pr["samples"]:
                wx = weather_cache.get_weather_at(s["lat"], s["lon"], s["eta"])
                risk_data = calculate_checkpoint_risk(wx, load_weight)
                checkpoints.append({
                    "lat": round(s["lat"], 5),
                    "lon": round(s["lon"], 5),
                    "distance_miles": round(s["dist"], 1),
                    "eta": s["eta"].isoformat(),
                    "weather": wx,
                    "weather_details": risk_data["weather_details"],
                    "risk": risk_data["final_risk"],
                    "final_risk": risk_data["final_risk"],
                    "base_risk": risk_data["base_risk"],
                    "load_override": risk_data["load_override"],
                    "override_reason": risk_data["override_reason"],
                })

            metrics = compute_route_metrics(checkpoints, pr["distance_miles"])

            # Build 0-48h hourly forecast matrix for corridor heatmap
            heatmap_points = []
            for pt in pr["hm_points"]:
                hourly_tuples = []
                for h in range(FORECAST_HORIZON_HOURS + 1):
                    t_h = departure_time + timedelta(hours=h)
                    wx_h = weather_cache.get_weather_at(pt["lat"], pt["lon"], t_h)
                    rk_h = calculate_checkpoint_risk(wx_h, load_weight)
                    rk_idx = RISK_LEVELS.index(rk_h["final_risk"])
                    hourly_tuples.append([
                        rk_idx,
                        rk_h["weather_details"]["wind"],
                        rk_h["weather_details"]["rain"],
                        rk_h["weather_details"]["snow"],
                    ])
                heatmap_points.append({
                    "lat": round(pt["lat"], 5),
                    "lon": round(pt["lon"], 5),
                    "distance_miles": round(pt["dist"], 1),
                    "hourly": hourly_tuples,
                })

            processed_routes.append({
                "id": pr["idx"],
                "name": f"Route {pr['idx'] + 1}",
                "summary": pr["summary"],
                "distance_miles": round(pr["distance_miles"], 1),
                "duration_mins": round(pr["duration_secs"] / 60.0, 1),
                "geometry": pr["route"]["geometry"],
                "checkpoints": checkpoints,
                "heatmap_points": heatmap_points,
                "metrics": metrics,
                "score": metrics["avg_risk"],
            })

        def route_sort_key(r):
            return (
                r["metrics"]["no_travel_miles"],
                r["metrics"]["severe_miles"],
                r["metrics"]["high_miles"],
                r["metrics"]["avg_risk"],
                r["duration_mins"],
            )

        processed_routes.sort(key=route_sort_key)
        recommended = processed_routes[0]
        recommended_id = recommended["id"]
        recommendation_reason = _build_recommendation_reason(recommended, processed_routes[1:])

        return JsonResponse({
            "routes": processed_routes,
            "recommended_route_id": recommended_id,
            "recommendation_reason": recommendation_reason,
            "meta": {
                "origin_label": origin_label,
                "destination_label": dest_label,
                "departure_time": departure_time.isoformat(),
                "load_weight": load_weight,
                "sample_interval": sample_interval,
                "mapbox_token": getattr(settings, "MAPBOX_TOKEN", "") or "",
            },
        })
    except ValueError as ve:
        return JsonResponse({"error": str(ve)}, status=400)
    except Exception as exc:
        traceback.print_exc()
        return JsonResponse({"error": str(exc)}, status=500)
