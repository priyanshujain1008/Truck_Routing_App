from django.urls import path  # type: ignore[reportMissingModuleSource]
from . import views

urlpatterns = [
    path('evaluate-routes/', views.get_routes, name='evaluate-routes'),
    path('geocode/', views.geocode, name='geocode'),
    path('map-config/', views.map_config, name='map-config'),
]
