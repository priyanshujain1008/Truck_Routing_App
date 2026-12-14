from django.urls import path  # type: ignore[reportMissingModuleSource]
from . import views

urlpatterns = [
    # This creates the /api/evaluate-routes/ endpoint
    path('evaluate-routes/', views.get_routes, name='evaluate-routes'),
]