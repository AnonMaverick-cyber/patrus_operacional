"""Read the authorized Apisul grids for the local portal."""
import json
import os
import sys
from datetime import datetime, timezone

from apisul_fleet import enrich, safe_url
from apisul_logistics import URL, capture
from apisul_logistics_parser import parse_text


def snapshot():
    username = os.getenv('APISUL_USERNAME', '').strip()
    password = os.getenv('APISUL_PASSWORD', '')
    base_url = os.getenv('APISUL_BASE_URL') or URL
    if (os.getenv('APISUL_TI_AUTHORIZED', '').lower() != 'true' or not username
            or not password or not safe_url(base_url)):
        raise ValueError("config")
    from playwright.sync_api import Error as BrowserError, sync_playwright

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        try:
            page = browser.new_page(viewport={'width':1920,'height':1080})
            page.goto(base_url, wait_until="domcontentloaded", timeout=45000)
            if not safe_url(page.url):
                raise ValueError("login")
            try:
                page.locator("#txtUsuario").fill(username)
                page.locator("#txtSenha").fill(password)
                page.locator("#btnLogin").click()
                page.wait_for_url(lambda url: safe_url(url) and "/login" not in url.lower(),
                                  wait_until="domcontentloaded", timeout=45000)
                page.locator('a[href="SairSistema"]').wait_for(state="attached")
            except BrowserError as error:
                raise ValueError('login') from error
            if page.locator("#txtSenha").is_visible():
                raise ValueError("login")
            try:
                previous_content, previous_receipt = capture(page)
                content, receipt = capture(page)
                previous_rows, previous_summary = parse_text(previous_content, allow_empty=True)
                rows, summary = parse_text(content, allow_empty=True)
            except (BrowserError, ValueError) as error:
                if str(error) == 'APISUL_MONITOR_NOT_AUTHENTICATED':
                    raise ValueError('login') from error
                raise ValueError('incomplete') from error
            if (summary['blocked'] or previous_summary['blocked']
                    or len(rows) != receipt['ssa_group'] or len(previous_rows) != previous_receipt['ssa_group']):
                raise ValueError('incomplete')
            identity = lambda row: (row.get('trip'), row.get('horse'), row.get('trailer'), row.get('destination_group'))
            if {identity(row) for row in rows} != {identity(row) for row in previous_rows}:
                raise ValueError('changing')
            if os.getenv('APISUL_FLEET_ENABLED', 'true').lower() != 'false' and rows:
                try:
                    rows, receipt['fleet'] = enrich(page, rows)
                except (BrowserError, ValueError):
                    # A valid logistics capture remains publishable if the GPS view fails.
                    plates = {row[key] for row in rows for key in ('horse', 'trailer') if row[key]}
                    receipt['fleet'] = {'tripsWithGps': 0, 'failed': len(plates)}
                    for row in rows:
                        row['gpsStatus'] = 'error'
            captured_at = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
        finally:
            browser.close()
    return {"capturedAt": captured_at, "receipt": receipt,
            "rows": rows}


if __name__ == "__main__":
    try:
        print(json.dumps(snapshot(), ensure_ascii=True, allow_nan=False))
    except Exception as exc:
        # Browser exceptions may contain session URLs or field values.
        message = str(exc) if isinstance(exc, ValueError) else ""
        print(message if message in {"config", "login", "changing", "incomplete"} else "collection",
              file=sys.stderr)
        sys.exit(1)
