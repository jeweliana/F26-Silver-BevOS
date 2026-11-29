// Store approval requests, deals, and eligible reviewers
// retrieved from the Django API.
let allApprovals = [];
let approvalDeals = [];
let approvalReviewers = [];

// Track the authenticated user and selected approval request.
let currentApprovalUser = null;
let selectedApprovalId = null;

// Convert database values into readable labels.
// Example: purchase_order becomes Purchase Order.
function formatApprovalLabel(value) {
    if (!value) return "—";

    return value
        .replace(/_/g, " ")
        .replace(/\b\w/g, char => char.toUpperCase());
}

// Convert database timestamps into the user's local date and time.
function formatApprovalDate(value) {
    if (!value) return "—";

    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? "—"
        : date.toLocaleString();
}

// Retrieve a user's display name using their account ID.
function getApprovalUserName(userId) {
    if (userId === null || userId === undefined) {
        return "—";
    }

    const user = approvalReviewers.find(
        reviewer => reviewer.id === userId
    );

    // Fall back to the username when a full name is unavailable.
    if (user) {
        return user.full_name || user.username;
    }

    // Preserve identification when the account is no longer active.
    return `User #${userId}`;
}

// Determine whether the current user can review an approval.
// The backend independently enforces these permissions.
function canReviewApproval(approval) {
    return Boolean(
        currentApprovalUser?.is_authenticated &&
        approval.status === "pending" &&
        (
            currentApprovalUser.is_admin ||
            approval.assigned_to === currentApprovalUser.id
        )
    );
}

// Populate the deal and reviewer dropdown menus.
function populateApprovalDropdowns() {
    const dealSelect = document.getElementById("approval-deal");
    const reviewerSelect = document.getElementById("approval-reviewer");

    // Clear existing options to prevent duplicate entries.
    dealSelect.replaceChildren(new Option("Select deal", ""));
    reviewerSelect.replaceChildren(new Option("Select reviewer", ""));

    // Display the deal number and name for easy identification.
    approvalDeals.forEach(deal => {
        const label = `${deal.deal_number} - ${deal.deal_name}`;

        dealSelect.appendChild(
            new Option(label, deal.id)
        );
    });

    // Display the reviewer's full name or username.
    approvalReviewers.forEach(reviewer => {
        const label = reviewer.full_name || reviewer.username;

        reviewerSelect.appendChild(
            new Option(label, reviewer.id)
        );
    });
}


// Retrieve the data required by the Approval Tracking page.
async function loadApprovalData() {
    const status = document.getElementById("approvals-status");

    status.textContent = "Loading approvals...";

    try {
        // Verify the current user's session before retrieving records.
        currentApprovalUser = await API.get("/auth/me/");

        if (!currentApprovalUser?.is_authenticated) {
            throw new Error("Authentication required.");
        }

        // Retrieve approval requests, deals, and reviewers concurrently.
        const [approvalData, dealData, reviewerData] =
            await Promise.all([
                API.get("/approvals/"),
                API.get("/deals/"),
                API.get("/approvals/reviewers/")
            ]);

        // Store the returned records for use throughout the page.
        allApprovals = approvalData.approvals ?? [];

        // Support the existing Deal Management response formats.
        approvalDeals = Array.isArray(dealData)
            ? dealData
            : dealData.results ?? [];

        approvalReviewers = reviewerData.reviewers ?? [];

        // Populate the creation form and display approval records.
        populateApprovalDropdowns();
        filterApprovals();

    } catch (error) {
        // Display API or connection errors to the user.
        status.textContent =
            "Unable to load approval data: " + error.message;

        displayApprovals([]);
    }
}

// Display approval requests in the approvals table.
function displayApprovals(approvals) {
    const tableBody = document.getElementById("approvals-table-body");

    // Clear existing rows before displaying updated records.
    tableBody.replaceChildren();

    // Display a message when no matching approvals exist.
    if (approvals.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 6;
        cell.textContent = "No approval requests found.";

        row.appendChild(cell);
        tableBody.appendChild(row);
        return;
    }

    approvals.forEach(approval => {
        const row = document.createElement("tr");

        // Prepare the values displayed in each table column.
        const values = [
            approval.deal_number,
            approval.title,
            formatApprovalLabel(approval.approval_type),
            getApprovalUserName(approval.assigned_to),
            formatApprovalLabel(approval.status)
        ];

        // Use textContent to safely display database values.
        values.forEach(value => {
            const cell = document.createElement("td");

            cell.textContent = value ?? "—";
            row.appendChild(cell);
        });

        // Create the button used to open approval details.
        const actionCell = document.createElement("td");
        const viewButton = document.createElement("button");

        viewButton.type = "button";
        viewButton.textContent = "View";
        viewButton.classList.add("view-approval-btn");
        viewButton.dataset.id = approval.id;

        // Open the selected approval when the button is clicked.
        viewButton.addEventListener("click", () => {
            showApprovalDetails(approval.id);
        });

        actionCell.appendChild(viewButton);
        row.appendChild(actionCell);
        tableBody.appendChild(row);
    });
}


// Filter approval requests by search text and selected status.
function filterApprovals() {
    const search = document.getElementById("approval-search")
        .value.toLowerCase().trim();

    const selectedStatus = document.getElementById(
        "approval-status-filter"
    ).value;

    const filteredApprovals = allApprovals.filter(approval => {

        // Combine searchable fields into a single string.
        const searchableText = [
            approval.deal_number,
            approval.title,
            approval.description,
            formatApprovalLabel(approval.approval_type),
            formatApprovalLabel(approval.status),
            getApprovalUserName(approval.assigned_to),
            getApprovalUserName(approval.requested_by)
        ]
            .filter(value => value != null)
            .join(" ")
            .toLowerCase();

        // Check whether the approval matches the search text.
        const matchesSearch = searchableText.includes(search);

        // An empty status filter includes all approval statuses.
        const matchesStatus =
            selectedStatus === "" ||
            approval.status === selectedStatus;

        // Both conditions must be satisfied.
        return matchesSearch && matchesStatus;
    });

    // Display only the matching approval requests.
    displayApprovals(filteredApprovals);

    // Update the number of visible records.
    document.getElementById("approvals-status").textContent =
        `${filteredApprovals.length} of ${allApprovals.length} approval requests`;
}

// Open the form for creating a new approval request.
function openApprovalForm() {
    const panel = document.getElementById("new-approval-panel");
    const form = document.getElementById("new-approval-form");
    const message = document.getElementById("approval-form-message");

    // Reset the form and clear previous messages.
    form.reset();
    message.textContent = "";

    // Hide the details panel to avoid displaying both forms.
    document.getElementById("approval-details-panel").hidden = true;
    selectedApprovalId = null;

    // Display the creation form.
    panel.hidden = false;
    panel.scrollIntoView({ behavior: "smooth" });
}


// Close the approval creation form.
function closeApprovalForm() {
    document.getElementById("new-approval-panel").hidden = true;
    document.getElementById("new-approval-form").reset();
    document.getElementById("approval-form-message").textContent = "";
}


// Submit a new approval request to the Django backend.
async function createApprovalRequest(event) {
    // Prevent the browser from reloading the page.
    event.preventDefault();

    const form = document.getElementById("new-approval-form");
    const message = document.getElementById("approval-form-message");
    const submitButton = form.querySelector('button[type="submit"]');

    // Retrieve the values entered by the user.
    const formData = new FormData(form);

    // Construct the JSON payload expected by the backend.
    const payload = {
        deal_id: Number(formData.get("deal_id")),
        assigned_to: Number(formData.get("assigned_to")),
        title: formData.get("title").trim(),
        approval_type: formData.get("approval_type"),
        description: formData.get("description").trim()
    };

    // Validate required fields before submitting the request.
    if (
        !payload.deal_id ||
        !payload.assigned_to ||
        !payload.title ||
        !payload.approval_type
    ) {
        message.textContent = "Please complete all required fields.";
        return;
    }

    // Prevent duplicate submissions while the request is processing.
    submitButton.disabled = true;
    message.textContent = "Submitting approval request...";

    try {
        // Send the approval request to the Django API.
        await API.post("/approvals/", payload);

    } catch (error) {
        // Preserve form values so the user can correct any errors.
        message.textContent =
            "Unable to create approval request: " + error.message;

        return;

    } finally {
        // Re-enable the button after the request finishes.
        submitButton.disabled = false;
    }

    // Reset the form after successful creation.
    form.reset();

    // Refresh the approval table with the latest records.
    await loadApprovalData();

    // Confirm that the approval request was successfully created.
    message.textContent = "Approval request created successfully.";
}

// Display the details of a selected approval request.
function showApprovalDetails(approvalId) {

    // Locate the selected approval in the retrieved records.
    const approval = allApprovals.find(
        item => item.id === approvalId
    );

    if (!approval) {
        return;
    }

    // Track the selected approval for future review actions.
    selectedApprovalId = approvalId;

    const panel = document.getElementById("approval-details-panel");
    const content = document.getElementById("approval-details-content");
    const reviewForm = document.getElementById("approval-review-form");

    // Close the creation form and clear previous details.
    closeApprovalForm();
    content.replaceChildren();

    // Define the information displayed in the details panel.
    const details = [
        ["Approval ID", approval.id],
        ["Deal Number", approval.deal_number],
        ["Title", approval.title],
        ["Approval Type", formatApprovalLabel(approval.approval_type)],
        ["Status", formatApprovalLabel(approval.status)],
        ["Description", approval.description],
        ["Requested By", getApprovalUserName(approval.requested_by)],
        ["Assigned Reviewer", getApprovalUserName(approval.assigned_to)],
        ["Created At", formatApprovalDate(approval.created_at)],
        ["Last Updated", formatApprovalDate(approval.updated_at)],
        ["Reviewed By", approval.reviewed_by],
        ["Reviewed At", formatApprovalDate(approval.reviewed_at)],
        ["Reviewer Comments", approval.reviewer_comments]
    ];

    // Create a readable label and value for each detail.
    details.forEach(([label, value]) => {
        const paragraph = document.createElement("p");
        const heading = document.createElement("strong");
        const valueText = document.createElement("span");

        heading.textContent = `${label}: `;

        // Display a placeholder when information is unavailable.
        valueText.textContent =
            value === null || value === undefined || value === ""
                ? "—"
                : String(value);

        // Preserve line breaks in descriptions and comments.
        valueText.style.whiteSpace = "pre-wrap";

        paragraph.appendChild(heading);
        paragraph.appendChild(valueText);
        content.appendChild(paragraph);
    });

    // Clear comments and messages from previously viewed approvals.
    reviewForm.reset();
    document.getElementById("review-form-message").textContent = "";

    // Only authorized users can see review controls for pending requests.
    reviewForm.hidden = !canReviewApproval(approval);

    // Display the selected approval's details.
    panel.hidden = false;
    panel.scrollIntoView({ behavior: "smooth" });
}


// Close the approval details panel.
function closeApprovalDetails() {
    document.getElementById("approval-details-panel").hidden = true;
    document.getElementById("approval-review-form").hidden = true;
    document.getElementById("approval-review-form").reset();
    document.getElementById("review-form-message").textContent = "";

    // Clear the selected approval.
    selectedApprovalId = null;
}

// Submit an approval or rejection decision to the backend.
async function submitApprovalDecision(decision) {

    // Locate the currently selected approval request.
    const approval = allApprovals.find(
        item => item.id === selectedApprovalId
    );

    const message = document.getElementById("review-form-message");
    const form = document.getElementById("approval-review-form");
    const approveButton = document.getElementById("approve-request-btn");
    const rejectButton = document.getElementById("reject-request-btn");

    // Verify that the current user can review this request.
    if (!approval || !canReviewApproval(approval)) {
        message.textContent =
            "You do not have permission to review this request.";
        return;
    }

    // Validate the requested decision.
    if (!["approved", "rejected"].includes(decision)) {
        message.textContent = "Invalid approval decision.";
        return;
    }

    // Confirm the decision because completed approvals cannot be changed.
    const action = decision === "approved" ? "approve" : "reject";

    if (!window.confirm(
        `Are you sure you want to ${action} this request? ` +
        "This decision cannot be changed."
    )) {
        return;
    }

    // Retrieve the reviewer's comments.
    const formData = new FormData(form);

    const payload = {
        status: decision,
        reviewer_comments: formData.get("reviewer_comments").trim()
    };

    // Preserve the approval ID while refreshing the records.
    const approvalId = approval.id;

    // Disable both buttons to prevent duplicate decisions.
    approveButton.disabled = true;
    rejectButton.disabled = true;

    message.textContent = "Submitting approval decision...";

    try {
        // Send the decision to the approval detail endpoint.
        await API.patch(`/approvals/${approvalId}/`, payload);

    } catch (error) {
        // Display the error and preserve the reviewer's comments.
        message.textContent =
            "Unable to submit decision: " + error.message;

        return;

    } finally {
        // Restore the buttons after the API request completes.
        approveButton.disabled = false;
        rejectButton.disabled = false;
    }

    // Refresh the approval records with the latest status.
    await loadApprovalData();

    // Display updated details if the same approval is still selected.
    if (selectedApprovalId === approvalId) {
        showApprovalDetails(approvalId);
    }

    // Display confirmation outside the now-hidden review form.
    const status = document.getElementById("approvals-status");

    status.textContent +=
        ` — Approval request successfully ${decision}.`;
}

// Initialize the Approval Tracking page after the HTML has loaded.
document.addEventListener("DOMContentLoaded", () => {

    // Connect the search field to the filtering function.
    document.getElementById("approval-search")
        .addEventListener("input", filterApprovals);

    // Filter approval requests when the selected status changes.
    document.getElementById("approval-status-filter")
        .addEventListener("change", filterApprovals);

    // Open the approval creation form.
    document.getElementById("new-approval-btn")
        .addEventListener("click", openApprovalForm);

    // Close the approval creation form.
    document.getElementById("cancel-new-approval")
        .addEventListener("click", closeApprovalForm);

    // Submit a new approval request.
    document.getElementById("new-approval-form")
        .addEventListener("submit", createApprovalRequest);

    // Close the approval details panel.
    document.getElementById("close-approval-details")
        .addEventListener("click", closeApprovalDetails);

    // Submit an approval decision.
    document.getElementById("approve-request-btn")
        .addEventListener("click", () => {
            submitApprovalDecision("approved");
        });

    // Submit a rejection decision.
    document.getElementById("reject-request-btn")
        .addEventListener("click", () => {
            submitApprovalDecision("rejected");
        });

    // Retrieve the initial approval records and dropdown options.
    loadApprovalData();
});