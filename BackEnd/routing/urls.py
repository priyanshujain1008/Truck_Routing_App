from django.urls import path
from .views import EvaluateRoutesView, health_check

urlpatterns = [
    # Backend live check karne ke liye
    path('health/', health_check, name='health-check'),
    
    # Main route evaluation ke liye
    path('evaluate-routes/', EvaluateRoutesView.as_view(), name='evaluate-routes'),
]