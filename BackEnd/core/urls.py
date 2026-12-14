from django.contrib import admin
from django.urls import path, include

urlpatterns = [
    path('admin/', admin.site.urls),
    
    # Route all API requests to the 'routing' app
    path('api/', include('routing.urls')), 
]