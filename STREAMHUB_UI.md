# StreamHub web client

Use Java 17 and Maven with MySQL and Redis running. Configure DB_URL, DB_USERNAME, DB_PASSWORD and JWT_SECRET in the environment. Use a private random JWT secret of at least 32 bytes. Set REDIS_HOST and REDIS_PORT if Redis is outside localhost:6379.

Run `mvn spring-boot:run` and open [the web client](http://localhost:8080/stream/index.html) on the same host and port. Spring serves the static files directly. No frontend build is required.

## Roles and behavior

- **Visitor** — Search by partial title or exact genre, sort, page through the catalog and open a film to fetch its details. The search endpoints return lists, so the browser sorts those lists locally.
- **Member** — Register and sign in, save favorites, log minutes from film details, review watch history and manage membership. The token stays in memory and clears on reload or sign-out.
- **Admin** — Sign in with an existing ROLE_ADMIN account. Open Admin to view totals, create films and edit or delete catalog entries. Registration only creates regular users. The server checks permissions independently of the UI. A linked favorite or watch record may prevent deleting a film.

The catalog starts empty without database records. Watch time is manually recorded. The API provides no media playback or payment processing. Subscription history shows stored records. Switching tiers updates the active record in place.

## Tests

- Run `mvn clean verify` to exercise the Spring controllers and security filters through MockMvc with an isolated H2 database and in-memory cache.
- For the browser test, install Python Playwright and Chromium with `python -m pip install playwright` and `python -m playwright install chromium`. Run `python tests/stream_ui.py` from the repository root. This test uses intercepted API responses at 375px and 1280px.
- For a live check, use a development database. Create a disposable film as an admin, change its title, check details and delete it before adding any linked records. On another film, sign in as a member, save a favorite, log minutes and verify both lists after signing in again. Select a plan, change it and confirm cancellation. Verify the canceled record and check dashboard totals as an admin.
