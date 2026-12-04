from django.urls import path
from . import views

app_name = "analytics"

urlpatterns = [
    path("summary/", views.summary, name="summary"),
    path("deals-by-status/", views.deals_by_status_detail, name="deals-by-status"),
]