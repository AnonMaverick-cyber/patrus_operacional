"""Visão Frota controls verified on the authorized site on 25/11/2026.

Search only plates belonging to the SSA logistics capture. This adapter never
calls an inferred API and never treats the collection time as a GPS fix time.
"""
import math
import json
import os
import re
import time
import unicodedata
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

URL = 'https://novoapisullog.apisul.com.br/VisaoFrota'
GRID = '#ctl00_MainContent_gridListVeiculos_ctl00'
PAGER = GRID + '_Pager'
BAHIA = ZoneInfo('America/Bahia')


def normalized(value):
    return ''.join(c for c in unicodedata.normalize('NFD', str(value))
                   if unicodedata.category(c) != 'Mn').strip().upper()


def plate(value):
    value = re.sub(r'[-\s]', '', str(value or '').upper())
    return value if re.fullmatch(r'[A-Z]{3}\d[A-Z0-9]\d{2}', value) else None


def gps_date(value):
    try:
        value = datetime.strptime(str(value).strip(), '%d/%m/%Y %H:%M:%S').replace(tzinfo=BAHIA)
        if value.year < 2000 or value > datetime.now(BAHIA) + timedelta(minutes=1):
            return None
        return value.isoformat()
    except (TypeError, ValueError):
        return None


def safe_url(value: str) -> bool:
    try:
        parsed = urlsplit(value)
        return (parsed.scheme == 'https' and parsed.hostname == 'novoapisullog.apisul.com.br'
                and parsed.port in (None, 443) and not parsed.username
                and not parsed.password and not parsed.fragment)
    except ValueError:
        return False


def parse_position(headers: list[str], cells: list[str], expected: str) -> dict[str, Any] | None:
    labels = [normalized(h) for h in headers]
    required = ['PLACA', 'LATITUDE', 'LONGITUDE', 'ULT. POS.', 'LOCALIZACAO']
    if any(labels.count(h) != 1 for h in required) or len(cells) != len(headers):
        raise ValueError('APISUL_FLEET_COLUMNS_CHANGED')
    data = {h: str(cells[labels.index(h)]).strip() for h in required}
    if plate(data['PLACA']) != expected:
        raise ValueError('APISUL_FLEET_WRONG_PLATE')
    observed = gps_date(data['ULT. POS.'])
    try:
        lat, lon = [float(data[k].replace(',', '.')) for k in ('LATITUDE', 'LONGITUDE')]
    except ValueError:
        return None
    if not (observed and math.isfinite(lat) and math.isfinite(lon)
            and -90 <= lat <= 90 and -180 <= lon <= 180) or (lat == 0 and lon == 0):
        return None
    return {'gpsPlate': expected, 'gpsSource': 'VisaoFrota', 'latitude': lat,
            'longitude': lon, 'observedAt': observed, 'location': data['LOCALIZACAO']}


def select_position(pages: list[dict[str, Any]], expected: str) -> dict[str, Any] | None:
    consumed = 0
    total: int | None = None
    positions: list[dict[str, Any]] = []
    for current in pages:
        text = normalized(current['pager'])
        match = re.search(r'ITENS\s+(\d+)\s+ATE\s+(\d+)\s+DE\s+(\d+)', text)
        if len(pages) == 1 and not current['rows'] and current.get('empty'):
            if match and int(match[3]) != 0:
                raise ValueError('APISUL_FLEET_INCOMPLETE')
            return None
        if not match:
            raise ValueError('APISUL_FLEET_PAGER_INVALID')
        first, last, count = map(int, match.groups())
        if total is None:
            total = count
        if total != count or first != consumed + 1 or last - first + 1 != len(current['rows']):
            raise ValueError('APISUL_FLEET_INCOMPLETE')
        for cells in current['rows']:
            value = parse_position(current['headers'], cells, expected)
            if value:
                positions.append(value)
        consumed += len(current['rows'])
    if total is None or consumed != total:
        raise ValueError('APISUL_FLEET_INCOMPLETE')
    positions.sort(key=lambda p: p['observedAt'], reverse=True)
    if not positions:
        return None
    latest = positions[0]
    if any(p['observedAt'] == latest['observedAt'] and
           (p['latitude'], p['longitude']) != (latest['latitude'], latest['longitude'])
           for p in positions):
        raise ValueError('APISUL_FLEET_CONFLICT')
    return latest


def search(page: Any, expected: str) -> dict[str, Any] | None:
    if not safe_url(page.url) or '/login' in page.url.lower():
        raise ValueError('login')
    field = page.locator('#txtPlacaFiltro')
    if not field.is_visible():
        page.locator('.text-filtro-vl').filter(has_text='Pesquisar').click()
    field.fill(expected)
    # The legacy Telerik button is a span covered by the split-pane layout.
    # Dispatch its regular click handler, which submits the site's own filter.
    with page.expect_response(lambda r: '/VisaoFrota' in r.url and r.request.method == 'POST', timeout=15000) as response:
        page.locator('#ctl00_MainContent_btnPesquisar').dispatch_event('click')
    if response.value.status >= 400:
        raise ValueError('APISUL_FLEET_CONNECTION')
    page.wait_for_function('''() => !window.Sys || !Sys.WebForms ||
        !Sys.WebForms.PageRequestManager.getInstance().get_isInAsyncPostBack()''', timeout=15000)
    if not safe_url(page.url) or '/login' in page.url.lower() or page.locator('#txtSenha').is_visible():
        raise ValueError('login')
    page.wait_for_function('''a => {
      const rows=[...document.querySelectorAll(a.grid+' tr.rgRow,'+a.grid+' tr.rgAltRow')];
      return document.querySelector(a.grid+' .rgNoRecords') || rows.length>0 && rows.every(r=>
        r.cells[3]?.textContent.replace(/[-\\s]/g,'').toUpperCase()===a.plate);
    }''',arg={'grid':GRID,'plate':expected},timeout=15000)
    pages = []
    for _ in range(20):
        current = {'headers': page.locator(GRID + '_Header th').all_inner_texts(),
                   'rows': page.locator(GRID + ' tr.rgRow,' + GRID + ' tr.rgAltRow').evaluate_all(
                       'rows=>rows.map(r=>Array.from(r.cells).map(c=>c.innerText))'),
                   'pager': page.locator(PAGER).inner_text(),
                   'empty': page.locator(GRID + ' .rgNoRecords').count() > 0}
        pages.append(current)
        match = re.search(r'ITENS\s+(\d+)\s+ATE\s+(\d+)\s+DE\s+(\d+)', normalized(current['pager']))
        if not match or match[2] == match[3]:
            break
        old = current['pager']
        page.locator(PAGER + ' input.rgPageNext').click()
        page.wait_for_function('(a)=>document.querySelector(a.selector).innerText!==a.old',
                               arg={'selector': PAGER, 'old': old}, timeout=15000)
    return select_position(pages, expected)


def enrich(page: Any, rows: list[dict[str, Any]], budget_seconds: int = 100):
    """A failed plate never removes another vehicle or its previous valid GPS."""
    requested = list(dict.fromkeys(p for row in rows for p in
                                  (plate(row.get('trailer')), plate(row.get('horse'))) if p))
    queue_file = Path(os.environ['APISUL_FLEET_QUEUE_FILE']) if os.environ.get('APISUL_FLEET_QUEUE_FILE') else None
    queue = {}
    if queue_file and queue_file.is_file():
        try:
            queue = json.loads(queue_file.read_text(encoding='utf-8'))
            if not isinstance(queue, dict):
                queue = {}
        except (OSError, ValueError):
            queue = {}
    requested.sort(key=lambda p:queue.get(p,0))
    positions, issues = {}, {}
    begin = time.monotonic()
    page.goto(URL, wait_until='domcontentloaded', timeout=30000)
    if not safe_url(page.url) or '/login' in page.url.lower():
        raise ValueError('login')
    page.wait_for_function('''g=>document.querySelector(g+' tr.rgRow,'+g+' tr.rgAltRow,'+g+' .rgNoRecords')!==null''',arg=GRID,timeout=20000)
    page.wait_for_function('''() => !window.Sys || !Sys.WebForms ||
        !Sys.WebForms.PageRequestManager.getInstance().get_isInAsyncPostBack()''', timeout=15000)
    for p in requested:
        if time.monotonic() - begin >= budget_seconds:
            issues[p] = 'budget'
            continue
        try:
            value = search(page, p)
            if value:
                positions[p] = value
            else:
                issues[p] = 'not_found'
        except Exception as exc:
            if isinstance(exc, ValueError) and str(exc) == 'login':
                raise
            issues[p] = 'conflict' if str(exc) == 'APISUL_FLEET_CONFLICT' else 'error'
        queue[p] = time.time()
        # Sequential queries respect the existing portal's controls and avoid
        # a burst of parallel searches against the provider.
    checked = datetime.now(timezone.utc).isoformat(timespec='milliseconds')
    if queue_file:
        queue = {p:at for p,at in queue.items() if p in requested}
        temporary = queue_file.with_suffix('.tmp')
        temporary.write_text(json.dumps(queue), encoding='utf-8')
        os.replace(temporary, queue_file)
    enriched = []
    for row in rows:
        choices = [positions[p] for p in (plate(row.get('trailer')), plate(row.get('horse'))) if p in positions]
        selected = choices[0] if choices else None
        enriched.append({**row, **(selected or {}), 'gpsStatus': 'ok' if selected else
                         issues.get(plate(row.get('trailer')), issues.get(plate(row.get('horse')), 'not_found')),
                         'gpsCheckedAt': checked})
    return enriched, {'requested': len(requested), 'located': len(positions), 'failed': len(issues),
                      'tripsWithGps': sum(1 for r in enriched if r['gpsStatus'] == 'ok')}
