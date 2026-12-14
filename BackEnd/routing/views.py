import os
from django.http import JsonResponse
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status

from .serializers import RouteRequestSerializer
from .services import get_mapbox_routes, generate_checkpoints, get_weather_batch
from .risk_engine import calculate_checkpoint_risk, RISK_LEVELS


# 🟢 1. Health Check Endpoint (Vercel deployment test ke liye)
def health_check(request):
    return JsonResponse({
        "status": "OK",
        "message": "Backend is successfully running on Vercel!",
        "mapbox_configured": bool(os.getenv('MAPBOX_TOKEN')),
        "weather_configured": bool(os.getenv('WEATHER_API_KEY')),
    })


# 🚛 2. Main Route Evaluation View
class EvaluateRoutesView(APIView):
    def post(self, request):
        serializer = RouteRequestSerializer(data=request.data)
        
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        origin = serializer.validated_data["origin"]
        destination = serializer.validated_data["destination"]
        departure_time = serializer.validated_data["departure_time"]
        load_weight = serializer.validated_data["load_weight"]

        # Mapbox se routes fetch karo
        raw_routes = get_mapbox_routes(origin, destination)
        
        if not raw_routes:
            return Response({"error": "No routes found between these locations"}, status=status.HTTP_404_NOT_FOUND)

        evaluated_routes = []
        
        for idx, route in enumerate(raw_routes):
            # Checkpoints generate karo
            checkpoints = generate_checkpoints(route, departure_time)

            # 🚀 Parallel weather fetch (fast processing)
            weather_list = get_weather_batch(checkpoints, max_workers=10)

            # Har checkpoint ka risk calculate karo
            for cp, weather in zip(checkpoints, weather_list):
                risk_data = calculate_checkpoint_risk(weather, load_weight)
                cp.update(risk_data)

            # Route ka final score calculate karo
            score = self._calculate_route_score(checkpoints, route["duration"])
            
            evaluated_routes.append({
                "id": idx,
                "geometry": route["geometry"],
                "distance_miles": round(route["distance"] / 1609.34, 1),
                "duration_minutes": round(route["duration"] / 60, 1),
                "checkpoints": checkpoints,
                "score": score,
            })

        # Sabse best (lowest score) route ko recommend karo
        evaluated_routes.sort(key=lambda x: x["score"])
        
        return Response({
            "routes": evaluated_routes,
            "recommended_route_id": evaluated_routes[0]["id"],
        })

    def _calculate_route_score(self, checkpoints: list, duration_seconds: float) -> float:
        severe_miles, high_miles, total_risk_value = 0, 0, 0
        
        for cp in checkpoints:
            risk_val = RISK_LEVELS.index(cp["final_risk"])
            
            if cp["final_risk"] in ["Severe", "No Travel"]:
                severe_miles += 25
            elif cp["final_risk"] == "High":
                high_miles += 25
                
            total_risk_value += risk_val
            
        avg_risk = total_risk_value / max(len(checkpoints), 1)
        
        return round(
            (severe_miles * 100) + (high_miles * 20) + (avg_risk * 10) + ((duration_seconds / 3600) * 1),
            2,
        )