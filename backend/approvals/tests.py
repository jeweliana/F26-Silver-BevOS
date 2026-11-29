import json

from django.contrib.auth import get_user_model
from django.test import Client as TestClient, TestCase
from django.urls import reverse

from core.models import Client, Status
from deals.models import Deal
from .models import ApprovalRequest


class ApprovalRequestTests(TestCase):

    def setUp(self):
        # Create users with different approval permissions.
        # Each user must have a unique email address.
        User = get_user_model()

        self.requester = User.objects.create_user(
            username="approval-requester",
            email="requester@example.com",
        )

        self.reviewer = User.objects.create_user(
            username="approval-reviewer",
            email="reviewer@example.com",
        )

        self.other_user = User.objects.create_user(
            username="approval-other-user",
            email="other@example.com",
        )

        self.admin = User.objects.create_user(
            username="approval-admin",
            email="admin@example.com",
            is_staff=True,
            is_superuser=True,
        )

        # Create a customer, deal status, and deal for testing.
        customer = Client.objects.create(
            client_name="Test Customer"
        )

        status = Status.objects.create(
            status_name="Draft",
            category="deal",
        )

        self.deal = Deal.objects.create(
            deal_number="TEST-APPROVAL-1",
            deal_name="Test Approval Deal",
            client=customer,
            status=status,
        )

        # Create a pending approval request for testing decisions.
        self.approval = ApprovalRequest.objects.create(
            deal=self.deal,
            title="Test Artwork Approval",
            description="Test approval description",
            approval_type="artwork",
            requested_by=self.requester,
            assigned_to=self.reviewer,
        )

        # Resolve the approval API endpoints.
        self.list_url = reverse("approvals:approval-list")

        self.detail_url = reverse(
            "approvals:approval-detail",
            args=[self.approval.pk],
        )

    def patch(self, data, url=None):
        # Helper method for submitting JSON approval decisions.
        return self.client.patch(
            url or self.detail_url,
            json.dumps(data),
            content_type="application/json",
        )

    def test_create_approval_request(self):
        # Verify an authenticated user can create an approval.
        self.client.force_login(self.requester)

        response = self.client.post(
            self.list_url,
            json.dumps({
                "deal_id": self.deal.pk,
                "assigned_to": self.reviewer.pk,
                "title": "Production Approval",
                "description": "Review production requirements",
                "approval_type": "production",
            }),
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201)

        record = ApprovalRequest.objects.get(
            pk=response.json()["id"]
        )

        self.assertEqual(record.deal, self.deal)
        self.assertEqual(record.requested_by, self.requester)
        self.assertEqual(record.assigned_to, self.reviewer)
        self.assertEqual(record.status, "pending")
        self.assertEqual(record.approval_type, "production")
        self.assertIsNone(record.reviewed_by)
        self.assertIsNone(record.reviewed_at)

    def test_invalid_creation_input(self):
        # Invalid approval details must not create new records.
        self.client.force_login(self.requester)

        initial_count = ApprovalRequest.objects.count()

        response = self.client.post(
            self.list_url,
            json.dumps({
                "deal_id": self.deal.pk,
                "assigned_to": self.reviewer.pk,
                "title": "",
                "approval_type": "invalid",
            }),
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            ApprovalRequest.objects.count(),
            initial_count,
        )

    def test_approval_visibility(self):
        # Requesters, assigned reviewers, and administrators
        # can view the approval. Unrelated users cannot.
        cases = [
            (self.requester, True),
            (self.reviewer, True),
            (self.admin, True),
            (self.other_user, False),
        ]

        for user, expected in cases:
            with self.subTest(user=user.username):
                self.client.force_login(user)

                response = self.client.get(self.list_url)

                self.assertEqual(response.status_code, 200)

                ids = [
                    record["id"]
                    for record in response.json()["approvals"]
                ]

                self.assertEqual(
                    self.approval.pk in ids,
                    expected,
                )

    def test_pending_approval_response(self):
        # Verify pending approvals contain the expected fields.
        self.client.force_login(self.reviewer)

        response = self.client.get(self.list_url)

        self.assertEqual(response.status_code, 200)

        record = response.json()["approvals"][0]

        self.assertEqual(record["status"], "pending")
        self.assertEqual(
            record["description"],
            "Test approval description",
        )
        self.assertEqual(record["reviewer_comments"], "")
        self.assertIsNone(record["reviewed_by"])
        self.assertIsNone(record["reviewed_at"])
        self.assertIsNotNone(record["created_at"])
        self.assertIsNotNone(record["updated_at"])

    def test_assigned_reviewer_can_approve(self):
        # Verify the assigned reviewer can approve a request.
        self.client.force_login(self.reviewer)

        response = self.patch({
            "status": "approved",
            "reviewer_comments": "Artwork approved.",
        })

        self.assertEqual(response.status_code, 200)

        self.approval.refresh_from_db()

        self.assertEqual(self.approval.status, "approved")
        self.assertEqual(
            self.approval.reviewed_by,
            self.reviewer,
        )
        self.assertEqual(
            self.approval.reviewer_comments,
            "Artwork approved.",
        )
        self.assertIsNotNone(self.approval.reviewed_at)

        # Verify the completed decision appears in the GET response.
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 200)

        record = response.json()["approvals"][0]

        self.assertEqual(record["status"], "approved")
        self.assertEqual(
            record["reviewed_by"],
            self.reviewer.username,
        )
        self.assertEqual(
            record["reviewer_comments"],
            "Artwork approved.",
        )
        self.assertIsNotNone(record["reviewed_at"])

    def test_assigned_reviewer_can_reject(self):
        # Verify the assigned reviewer can reject a request.
        self.client.force_login(self.reviewer)

        response = self.patch({
            "status": "rejected",
            "reviewer_comments": "Artwork requires revision.",
        })

        self.assertEqual(response.status_code, 200)

        self.approval.refresh_from_db()

        self.assertEqual(self.approval.status, "rejected")
        self.assertEqual(
            self.approval.reviewed_by,
            self.reviewer,
        )

    def test_administrator_can_review(self):
        # Administrators can review approvals assigned to others.
        self.client.force_login(self.admin)

        response = self.patch({
            "status": "rejected",
            "reviewer_comments": "Administrator decision.",
        })

        self.assertEqual(response.status_code, 200)

        self.approval.refresh_from_db()

        self.assertEqual(self.approval.status, "rejected")
        self.assertEqual(
            self.approval.assigned_to,
            self.reviewer,
        )
        self.assertEqual(
            self.approval.reviewed_by,
            self.admin,
        )

    def test_unauthorized_users_cannot_review(self):
        # Requesters and unrelated users cannot make decisions
        # unless they are also the assigned reviewer.
        for user in (self.requester, self.other_user):
            with self.subTest(user=user.username):
                self.client.force_login(user)

                response = self.patch({
                    "status": "approved",
                })

                self.assertEqual(response.status_code, 403)
                self.assert_pending_unchanged()

    def test_completed_approval_cannot_be_changed(self):
        # Completed decisions cannot be overwritten, even by admins.
        self.client.force_login(self.reviewer)

        response = self.patch({
            "status": "approved",
            "reviewer_comments": "Original decision.",
        })

        self.assertEqual(response.status_code, 200)

        self.approval.refresh_from_db()
        original_timestamp = self.approval.reviewed_at

        for user in (self.reviewer, self.admin):
            with self.subTest(user=user.username):
                self.client.force_login(user)

                response = self.patch({
                    "status": "rejected",
                    "reviewer_comments": "Changed decision.",
                })

                self.assertEqual(response.status_code, 409)

                self.approval.refresh_from_db()

                self.assertEqual(
                    self.approval.status,
                    "approved",
                )
                self.assertEqual(
                    self.approval.reviewed_by,
                    self.reviewer,
                )
                self.assertEqual(
                    self.approval.reviewed_at,
                    original_timestamp,
                )
                self.assertEqual(
                    self.approval.reviewer_comments,
                    "Original decision.",
                )

    def test_invalid_decision_input(self):
        # Invalid decisions must not modify the database.
        self.client.force_login(self.reviewer)

        cases = [
            {"status": "completed"},
            {"status": "pending"},
            {"status": "approved", "reviewer_comments": 12345},
            {"reviewer_comments": "Missing status"},
            {},
            [],
            None,
        ]

        for data in cases:
            with self.subTest(data=data):
                response = self.patch(data)

                self.assertEqual(response.status_code, 400)
                self.assert_pending_unchanged()

    def test_malformed_json(self):
        # Malformed JSON must return HTTP 400.
        self.client.force_login(self.reviewer)

        response = self.client.patch(
            self.detail_url,
            "invalid json",
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assert_pending_unchanged()

    def test_missing_approval(self):
        # Requests for nonexistent approvals must return HTTP 404.
        self.client.force_login(self.reviewer)

        missing_url = reverse(
            "approvals:approval-detail",
            args=[999999],
        )

        response = self.patch(
            {"status": "approved"},
            url=missing_url,
        )

        self.assertEqual(response.status_code, 404)

    def test_unsupported_http_method(self):
        # The approval decision endpoint only supports PATCH.
        self.client.force_login(self.reviewer)

        response = self.client.post(
            self.detail_url,
            json.dumps({"status": "approved"}),
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 405)
        self.assert_pending_unchanged()

    def test_authentication_required(self):
        # Anonymous users cannot retrieve or modify approvals.
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 302)

        response = self.patch({"status": "approved"})
        self.assertEqual(response.status_code, 302)

        self.assert_pending_unchanged()

    def test_csrf_protection(self):
        # Explicitly enable CSRF checks in Django's test client.
        client = TestClient(enforce_csrf_checks=True)

        client.force_login(self.reviewer)

        # A request without a CSRF token must be rejected.
        response = client.patch(
            self.detail_url,
            json.dumps({"status": "approved"}),
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)
        self.assert_pending_unchanged()

        # Retrieve a valid CSRF token from the authentication API.
        client.get("/api/auth/me/")
        token = client.cookies["csrftoken"].value

        # A legitimate request with a valid token must succeed.
        response = client.patch(
            self.detail_url,
            json.dumps({"status": "approved"}),
            content_type="application/json",
            HTTP_X_CSRFTOKEN=token,
        )

        self.assertEqual(response.status_code, 200)

        self.approval.refresh_from_db()
        self.assertEqual(self.approval.status, "approved")

    def assert_pending_unchanged(self):
        # Helper method to verify rejected requests do not
        # modify the original pending approval record.
        self.approval.refresh_from_db()

        self.assertEqual(self.approval.status, "pending")
        self.assertIsNone(self.approval.reviewed_by)
        self.assertIsNone(self.approval.reviewed_at)
        self.assertEqual(self.approval.reviewer_comments, "")

    def test_reviewer_list_excludes_inactive_users(self):
        # Create an inactive account in the temporary test database.
        inactive_user = get_user_model().objects.create_user(
            username="inactive-reviewer",
            email="inactive@example.com",
            is_active=False,
        )

        # Request the reviewer list as a regular authenticated user.
        self.client.force_login(self.requester)
        response = self.client.get(
            reverse("approvals:approval-reviewers")
        )

        self.assertEqual(response.status_code, 200)

        reviewers = response.json()["reviewers"]
        reviewer_ids = [reviewer["id"] for reviewer in reviewers]

        # Verify active users are included and inactive users are excluded.
        self.assertIn(self.reviewer.pk, reviewer_ids)
        self.assertNotIn(inactive_user.pk, reviewer_ids)

        # Verify that only the intended user information is exposed.
        for reviewer in reviewers:
            self.assertEqual(
                set(reviewer.keys()),
                {"id", "username", "full_name"},
            )