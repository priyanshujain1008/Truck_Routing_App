from rest_framework import serializers


class RouteRequestSerializer(serializers.Serializer):
    origin = serializers.CharField(max_length=256)
    destination = serializers.CharField(max_length=256)
    departure_time = serializers.CharField(max_length=64)
    load_weight = serializers.IntegerField(min_value=0, max_value=200000, default=0)
    sample_interval = serializers.ChoiceField(choices=[10, 25, 50], default=25, required=False)
