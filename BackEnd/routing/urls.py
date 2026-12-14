from django.urls import path
from .views import EvaluateRoutesView

urlpatterns = [
    path('evaluate-routes/', EvaluateRoutesView.as_view(), name='evaluate-routes'),
]