"""Offline UI contract smoke test. Run with Python and Playwright Chromium."""
import os
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright, expect

STATIC = Path(__file__).resolve().parents[1] / "src/main/resources/static/stream"


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 800})
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda error: errors.append(error))
    film = dict(id=1, title="Arrival", genre="Sci-fi", releaseYear=2016, rating=8)
    plans, history, favorites, changes = [], [], [], []
    role = "ROLE_USER"

    def api(route):
        request = route.request
        url = urlsplit(request.url)
        path = url.path[5:]
        data = request.post_data_json if request.post_data else {}
        method = request.method
        if path.startswith(("admin/", "user/", "subscriptions")) or (
            path.startswith("content") and method != "GET"
        ):
            assert request.headers["authorization"] == "Bearer test"
        if path == "content" and method == "GET":
            args = parse_qs(url.query)
            assert args["sort"][0] in ("title,asc", "rating,asc", "rating,desc")
            return route.fulfill(json=dict(content=[film], totalPages=2))
        if path == "content/search":
            assert parse_qs(url.query)["keyword"] == ["Arrival"]
            return route.fulfill(json=[film])
        if path == "content/genre/Sci-fi":
            return route.fulfill(json=[film])
        if path in ("content", "content/1"):
            if method != "GET":
                changes.append((method, data.get("title")))
            if method == "DELETE":
                return route.fulfill(status=200, body="")
            return route.fulfill(json=film)
        if path == "subscriptions":
            if method == "POST":
                plans[:] = [dict(id=1, status="ACTIVE", tier=data["tier"])]
            if method == "DELETE":
                plans[0]["status"] = "CANCELED"
            return route.fulfill(json=plans if method == "GET" else {})
        if path.startswith("user/") and method == "POST":
            assert data["contentId"] == 1
            if path == "user/favorites":
                favorites.append(dict(content=film))
            else:
                history.append(dict(content=film, watchedMinutes=data["watchedMinutes"]))
            return route.fulfill(json={})
        route.fulfill(json={
            "auth/login": dict(token="test", role=role),
            "auth/register": {},
            "user/favorites": favorites,
            "user/watch-history": history,
            "admin/dashboard": dict(users=42, contentItems=1, subscriptions=1, watchEvents=3),
        }[path])

    def click(name):
        page.get_by_role("button", name=name, exact=True).first.click()

    def credentials():
        page.fill("[name=email]", "test@example.org")
        page.fill("[name=password]", "demo-password")
        page.click("dialog .primary")

    page.route("**/api/**", api)
    page.route("**/stream/*", lambda r: r.fulfill(path=STATIC / r.request.url.split("/")[-1]))
    page.goto("http://localhost/stream/index.html")
    click("Next")
    page.get_by_text("2 / 2").wait_for()
    with page.expect_response("**/content?*sort=rating,asc"):
        page.select_option("#sort", "rating")
    with page.expect_response("**/content?*sort=rating,desc"):
        page.select_option("#direction", "desc")
    page.select_option("#mode", "genre")
    page.fill("[type=search]", "Sci-fi")
    with page.expect_response("**/genre/Sci-fi"):
        click("Search")
    click("Clear search")
    page.select_option("#mode", "title")
    page.fill("[type=search]", "Arrival")
    with page.expect_response("**/search?keyword=Arrival"):
        click("Search")
    click("View details")
    click("Add to favorites")
    click("Create account")
    page.fill("[name=name]", "Demo")
    credentials()
    page.get_by_text("Account created.", exact=False).wait_for()
    credentials()
    click("Add to favorites")
    page.get_by_text("Your favorites").wait_for()
    expect(page.locator("#admin")).to_be_hidden()
    click("View details")
    click("Log watch time")
    page.fill("dialog input", "35")
    click("Save time")
    page.get_by_text("35 min", exact=False).wait_for()
    click("Membership")
    click("Select plan")
    click("Confirm")
    page.get_by_text("Current plan · BASIC").wait_for()
    click("Select plan")
    click("Confirm")
    page.get_by_text("Current plan · STANDARD").wait_for()
    click("Cancel membership")
    click("Confirm")
    page.get_by_text("STANDARD · CANCELED", exact=False).wait_for()
    click("Sign out")
    role = "ROLE_ADMIN"
    click("Sign in")
    credentials()
    click("Admin")
    page.get_by_text("42", exact=True).wait_for()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    click("Add film")
    page.fill("[name=title]", "Solaris")
    page.fill("[name=genre]", "Drama")
    click("Save film")
    click("Edit")
    page.fill("[name=title]", "New title")
    click("Save film")
    click("Delete")
    click("Delete film")
    expect(page.locator("dialog")).to_be_hidden()
    page.get_by_text("42", exact=True).wait_for()
    assert changes == [("POST", "Solaris"), ("PUT", "New title"), ("DELETE", None)]
    click("Sign out")
    expect(page.locator("#admin")).to_be_hidden()
    page.get_by_text("Film collection").wait_for()
    assert not errors, errors
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (375, 1280):
            check(browser, width)
            print(f"Passed at {width}px")
        browser.close()
