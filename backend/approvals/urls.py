from django.urls import path
from . import views

app_name = "approvals"

urlpatterns = [
    # Retrieve and create approval requests
    path("approvals/", views.approval_list, name="approval-list"),

    # Allow authorized reviewers and administrators to approve or reject an existing approval request.
    path("approvals/<int:approval_id>/", views.approval_detail, name="approval-detail",),
]