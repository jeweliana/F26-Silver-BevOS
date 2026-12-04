function wirePasswordChangeForm() {
    const form = document.getElementById("password-change-form");
    const error = document.getElementById("login-error");
    const message = document.getElementById("auth-message");

    if (!form) return;

    form.addEventListener("submit", async (event) => {
        event.preventDefault();

        error.hidden = true;
        message.hidden = true;

        const formData = Object.fromEntries(
            new FormData(form).entries()
        );

        const {
            current_password,
            new_password,
            confirm_new_password
        } = formData;

        if (new_password !== confirm_new_password) {
            error.textContent = "New passwords do not match.";
            error.hidden = false;
            return;
        }

        message.hidden = false;
        message.textContent = "Changing password...";

        try {
            const response = await API.post(
                "/auth/password/change/",
                {
                    current_password,
                    new_password,
                    confirm_new_password
                }
            );

            message.textContent =
                response.detail || "Password changed successfully.";

            form.reset();

        } catch (err) {
            message.hidden = true;
            error.textContent =
                err.message || "Unable to change password.";
            error.hidden = false;
        }
    });
}

document.addEventListener("DOMContentLoaded", wirePasswordChangeForm);