# StreamHub web client

Start the configured Spring Boot service and open [/stream/index.html](http://localhost:8080/stream/index.html) on the same host and port. The browser loads static HTML, CSS and JavaScript directly from Spring. No separate build or dev server is required.

The catalog uses existing database records. If empty, add content through the admin API. Sign in again after reloading the page because the token stays in memory. Membership changes update the existing subscription API immediately after confirmation. No payments are collected.

## Smoke test

1. Browse anonymously, search for a title, open details and clear the search.
2. Create a test account and sign in. Save a film and check Favorites.
3. Select Basic, change to Premium and verify the active tier after each confirmation.
4. Close the cancellation dialog without confirming and verify that Premium remains active. Then confirm cancellation and verify that no plan is active.
5. Sign out and verify that Favorites and Membership require sign-in again.
