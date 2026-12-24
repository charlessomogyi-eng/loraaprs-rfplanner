#!/usr/bin/env python3
"""Use the live planner the way a visitor does, in a real browser, and fail loudly when something does not work.

Runs on GitHub every hour and a few minutes after each change (.github/workflows/watch.yml). A failed step is tried again after 90 s.

  python3 test/live/live_check.py      checks https://loraaprs.io/rfplanner/  (SITE= and COMMIT= are optional)

The run uses downtown Denver, a public place with mountains to the west, and the answer has to match a known one: a
planner that still draws a picture but a wrong one is caught too. DISCORD_ALERTS_WEBHOOK, when set, gets one message
with what failed. The address is never printed.
"""
import json
import os
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

SITE = os.environ.get("SITE", "https://loraaprs.io/rfplanner/")
COMMIT = os.environ.get("COMMIT", "")
RUN = ("?lat=39.7392&lon=-104.9903&name=Check&tx_power=0.1&tx_freq=433.775&tx_height=8&tx_gain=7&rx_sensitivity=-137"
       "&rx_height=1.5&rx_loss=1.5&max_range=30&high_res=0&run=1")
AREA_KM2 = float(os.environ.get("AREA_KM2", "1790.9"))  # measured 2026-12-23 with the engine that passes the golden tests; 0: only report
TOLERANCE = 0.03
UA = {"User-Agent": "loraaprs-rfplanner-watch"}


def prediction(browser):
    ctx = browser.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, service_workers="block")
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)[:200]))
    try:
        t = time.time()
        page.goto(SITE + RUN, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector("#map canvas", state="attached", timeout=20000)
        opened = time.time() - t
        page.wait_for_function("document.querySelector('.mt-site-stats') || document.querySelector('#runSimulation')?.textContent.includes('Try again')", timeout=150000)
        if not page.locator(".mt-site-stats").count():
            raise AssertionError("the run failed: " + " ".join(page.locator("[role=alert]").all_text_contents())[:200])
        area = float(page.locator(".mt-site-stats").first.get_attribute("data-area"))
        print(f"      opened in {opened:.1f} s, answer after {time.time() - t:.1f} s, area {area:.1f} km2")
        page.wait_for_timeout(4000)
        page.screenshot(path="live-check.png")
        assert area > 1, "the prediction is empty"
        assert "No terrain data" not in page.locator("aside").text_content(), "the terrain data was missing"
        if AREA_KM2:
            assert abs(area - AREA_KM2) <= AREA_KM2 * TOLERANCE, f"the prediction changed: {area:.0f} km2, expected about {AREA_KM2:.0f}"
        assert not errors, "script error: " + "; ".join(errors[:3])
    finally:
        ctx.close()


def newest_version(_):
    """After a push: the version Cloudflare serves is the one that was pushed."""
    if not COMMIT:
        return
    import re
    html = fetch(SITE + f"?t={time.time():.0f}")
    script = re.search(r'src="\./(assets/index-[^"]+\.js)"', html).group(1)
    assert COMMIT[:7] in fetch(SITE + script), "Cloudflare is not serving the newest version yet (did its build fail?)"


def repeaters(browser):
    """After a push: the repeater finder on real terrain, New Brunswick to Asbury Park (two public town centers)."""
    if not COMMIT:
        return
    ctx = browser.new_context(viewport={"width": 1280, "height": 900}, service_workers="block")
    page = ctx.new_page()
    try:
        page.goto(SITE + "?lat=40.4862&lon=-74.4518&tx_power=0.1&tx_height=8&tx_gain=7", wait_until="domcontentloaded", timeout=30000)
        page.wait_for_selector("#map canvas", state="attached", timeout=20000)
        page.wait_for_timeout(3000)
        page.get_by_role("dialog").get_by_role("button", name="Close").last.click()
        page.get_by_role("button", name="Find repeater spots").first.click()
        page.get_by_role("button", name="Pick the other end on map").click()
        page.mouse.click(500, 600)
        for box, value in (("#tgt_lat", "40.2204"), ("#tgt_lon", "-74.0121")):
            page.locator(box).fill(value)
            page.locator(box).blur()
        page.wait_for_timeout(1500)
        t = time.time()
        page.get_by_role("button", name="Find repeater spots").last.click()
        page.wait_for_function("document.querySelector('aside')?.innerText.match(/Next option|No path with|already reach|Shaded ground|who owns the land/)", timeout=280000)
        print(f"      repeater finder answered after {time.time() - t:.0f} s:", " | ".join(page.locator("aside .rounded-lg.p-3").last.inner_text().split("\n"))[:400])
        page.wait_for_timeout(3000)
        page.screenshot(path="live-check.png")
    finally:
        ctx.close()


def fetch(url, limit=None):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20) as r:
        return r.read(limit).decode("utf-8", "replace")


def place_search(_):
    """The status page of the free place search. The backup is asked only when the first one is down."""
    try:
        assert "OK" in fetch("https://nominatim.openstreetmap.org/status", 200)
    except (OSError, AssertionError):
        assert '"features"' in fetch("https://photon.komoot.io/api/?limit=1&q=Denver", 2000), "both place searches are down"


STEPS = [("Planner opens and predicts coverage", prediction), ("Newest version is live", newest_version), ("Place search", place_search), ("Repeater finder", repeaters)]


def run(steps):
    failed = []
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for name, fn in steps:
            try:
                fn(browser)
                print("ok   ", name, flush=True)
            except Exception as e:
                msg = str(e).splitlines()[0][:300] if str(e) else type(e).__name__
                print("FAIL ", name, "-", msg, flush=True)
                failed.append((name, fn, msg))
        browser.close()
    return failed


def main():
    failed = run(STEPS)
    if failed:
        time.sleep(float(os.environ.get("RETRY_S", "90")))
        failed = run([(n, f) for n, f, _ in failed])
    if not failed:
        print("LIVE CHECK OK")
        return
    text = "\n".join(f"- {n}: {m}" for n, _, m in failed)
    print("LIVE CHECK FAILED\n" + text)
    hook = os.environ.get("DISCORD_ALERTS_WEBHOOK", "").strip()
    if hook:
        body = {"embeds": [{"title": "Outside check: the RF planner has a problem", "description": text[:3500], "color": 0xD9534F}], "allowed_mentions": {"parse": []}}
        try:
            urllib.request.urlopen(urllib.request.Request(hook, data=json.dumps(body).encode(), headers={
                "Content-Type": "application/json", **UA}), timeout=15).close()
        except OSError as e:
            print("discord:", type(e).__name__)
    sys.exit(1)


if __name__ == "__main__":
    main()
