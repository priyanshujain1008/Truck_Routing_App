from django.test import SimpleTestCase
from routing.risk_engine import (
    calculate_checkpoint_risk,
    compute_route_metrics,
    get_rain_risk,
    get_snow_risk,
    get_wind_risk,
)
from routing.views import build_milestones


class RiskEngineTests(SimpleTestCase):
    def test_wind_thresholds(self):
        self.assertEqual(get_wind_risk(24.9), "Low")
        self.assertEqual(get_wind_risk(25.0), "Moderate")
        self.assertEqual(get_wind_risk(34.9), "Moderate")
        self.assertEqual(get_wind_risk(35.0), "High")
        self.assertEqual(get_wind_risk(44.9), "High")
        self.assertEqual(get_wind_risk(45.0), "Severe")
        self.assertEqual(get_wind_risk(54.9), "Severe")
        self.assertEqual(get_wind_risk(55.0), "No Travel")

    def test_rain_thresholds(self):
        self.assertEqual(get_rain_risk(0.09), "Low")
        self.assertEqual(get_rain_risk(0.10), "Moderate")
        self.assertEqual(get_rain_risk(0.24), "Moderate")
        self.assertEqual(get_rain_risk(0.25), "High")
        self.assertEqual(get_rain_risk(0.49), "High")
        self.assertEqual(get_rain_risk(0.50), "Severe")
        self.assertEqual(get_rain_risk(1.00), "Severe")
        self.assertEqual(get_rain_risk(1.01), "No Travel")

    def test_snow_thresholds(self):
        self.assertEqual(get_snow_risk(0.49), "Low")
        self.assertEqual(get_snow_risk(0.50), "Moderate")
        self.assertEqual(get_snow_risk(0.99), "Moderate")
        self.assertEqual(get_snow_risk(1.00), "High")
        self.assertEqual(get_snow_risk(1.99), "High")
        self.assertEqual(get_snow_risk(2.00), "Severe")
        self.assertEqual(get_snow_risk(3.00), "Severe")
        self.assertEqual(get_snow_risk(3.01), "No Travel")

    def test_load_rules_including_float_boundaries(self):
        # >=55 mph -> No Travel for any load (even 0 lbs)
        res = calculate_checkpoint_risk({"windspeed": 55.0, "rain": 0, "snow": 0}, 0)
        self.assertEqual(res["final_risk"], "No Travel")

        # 45-54.9 mph + >30,000 lb -> No Travel
        res_light = calculate_checkpoint_risk({"windspeed": 54.6, "rain": 0, "snow": 0}, 30000)
        self.assertEqual(res_light["final_risk"], "Severe")
        res_heavy = calculate_checkpoint_risk({"windspeed": 54.6, "rain": 0, "snow": 0}, 30001)
        self.assertEqual(res_heavy["final_risk"], "No Travel")
        self.assertTrue(res_heavy["load_override"])

        # 35-44.9 mph + >40,000 lb -> Severe
        res_med = calculate_checkpoint_risk({"windspeed": 44.8, "rain": 0, "snow": 0}, 40000)
        self.assertEqual(res_med["final_risk"], "High")
        res_over = calculate_checkpoint_risk({"windspeed": 44.8, "rain": 0, "snow": 0}, 40001)
        self.assertEqual(res_over["final_risk"], "Severe")
        self.assertTrue(res_over["load_override"])

        # Base risk No Travel from snow should NOT be downgraded by load rule
        res_blizzard = calculate_checkpoint_risk({"windspeed": 38.0, "rain": 0, "snow": 3.5}, 45000)
        self.assertEqual(res_blizzard["final_risk"], "No Travel")

    def test_milestones_10_25_50(self):
        self.assertEqual(build_milestones(60.0, 10), [0.0, 10.0, 20.0, 30.0, 40.0, 50.0])
        self.assertEqual(build_milestones(80.0, 25), [0.0, 25.0, 50.0, 75.0])
        self.assertEqual(build_milestones(130.0, 50), [0.0, 50.0, 100.0])

    def test_route_metrics_includes_destination_weight(self):
        cps = [
            {"distance_miles": 0.0, "final_risk": "Low"},
            {"distance_miles": 50.0, "final_risk": "High"},
            {"distance_miles": 100.0, "final_risk": "Severe"},
        ]
        metrics = compute_route_metrics(cps, 100.0)
        # Intervals: [0, 25] Low (25), [25, 75] High (50), [75, 100] Severe (25)
        self.assertEqual(metrics["low_miles"], 25.0)
        self.assertEqual(metrics["high_miles"], 50.0)
        self.assertEqual(metrics["severe_miles"], 25.0)
        self.assertEqual(metrics["avg_risk"], 2.75)
