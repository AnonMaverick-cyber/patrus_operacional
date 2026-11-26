"""Verified Visão Logística adapter: Bahia search, all pages, entire SSA group."""
import re
import apisul_logistics_parser as apisul
from apisul_logistics_parser import norm
from apisul_fleet import safe_url

URL = 'https://novoapisullog.apisul.com.br/VisaoLogistica'
GRID = '#ctl00_MainContent_gridVeiculos_ctl00'
PAGER = GRID + '_Pager'
HEADERS = ['Progressão', 'Origem', 'Dist. Últ. Entrega', 'Localização',
           'Prev. Cheg. Últ. Ponto', 'Motorista', 'Placa', 'Placa Carreta',
           'Tempo Manutenção', 'Doc. Controle', 'Saída Origem', 'Próximo Ponto', 'Pagador']


def extract_pages(pages):
    """Validate contiguous server ranges and group membership before parsing SSA."""
    total = None
    consumed = 0
    seen = set()
    lines = ['Destino: ' + apisul.SSA]
    ssa_count = 0
    group = None
    for page in pages:
        if [norm(x).strip() for x in page['headers'][1:]] != [norm(x) for x in HEADERS]:
            raise ValueError('APISUL_COLUMNS_CHANGED')
        match = re.search(r'itens\s+(\d+)\s+ate\s+(\d+)\s+de\s+(\d+)', norm(page['pager']))
        if not match:
            raise ValueError('APISUL_PAGER_INVALID')
        first, last, count = map(int, match.groups())
        if total is None:
            total = count
        if count != total or first != consumed + 1 or not first <= last <= total <= 10000:
            raise ValueError('APISUL_GROUP_INCOMPLETE')
        data_count = 0
        for item in page['rows']:
            classes = item['cls'].split()
            cells = item['cells']
            if 'rgGroupHeader' in classes:
                label = ' '.join(cells).strip()
                gm = re.match(r'Destino:\s*([^\n(]+)', label, re.I)
                if not gm:
                    raise ValueError('APISUL_GROUP_UNKNOWN')
                group = gm[1].strip()
                continue
            if not {'rgRow', 'rgAltRow'}.intersection(classes):
                raise ValueError('APISUL_ROW_UNKNOWN')
            if len(cells) != 14 or group is None:
                raise ValueError('APISUL_COLUMNS_CHANGED')
            data_count += 1
            trip = cells[10].strip()
            if not apisul.TRIP.fullmatch(trip) or trip in seen:
                raise ValueError('APISUL_TRIP_INVALID_OR_DUPLICATE')
            seen.add(trip)
            if apisul.is_ssa(group):
                ssa_count += 1
                # Exclude UI indentation, maintenance and payer columns. Preserve
                # empty departure cells; the existing parser handles missing dates.
                values = [cells[i].strip().replace('\n', ' ') for i in (1,2,3,4,5,6,7,8,10,11,12)]
                lines.append('\t'.join(values))
        if data_count != last - first + 1:
            raise ValueError('APISUL_GROUP_INCOMPLETE')
        consumed += data_count
    if total is None or consumed != total:
        raise ValueError('APISUL_GROUP_INCOMPLETE')
    content = '\n'.join(lines)
    rows, summary = apisul.parse_text(content,allow_empty=True)
    if summary['blocked'] or len(rows) != ssa_count:
        raise ValueError('APISUL_GROUP_INCOMPLETE')
    return content, {'source_total': total, 'pages': len(pages), 'ssa_group': ssa_count,
                     'ssa_points': len(rows), 'excluded_points': summary['excluded_other_groups']}


def capture(page):
    """Use observed DOM controls; never infer completeness from a visible group."""
    page.goto(URL, wait_until='domcontentloaded', timeout=60000)
    if not safe_url(page.url) or '/login' in page.url.lower():
        raise ValueError('APISUL_MONITOR_NOT_AUTHENTICATED')
    page.locator('#rcbUFDestino_Arrow').click()
    dropdown = page.locator('#rcbUFDestino_DropDown')
    for label in dropdown.locator('li label').all():
        box = label.locator('input[type=checkbox]')
        box.set_checked(label.inner_text().strip() == 'BAHIA')
    page.locator('#rcbUFDestino_Arrow').click()
    page.locator('#ctl00_MainContent_btnPesquisar').click()
    page.locator(GRID + ' tr.rgRow, ' + GRID + ' tr.rgAltRow').first.wait_for(timeout=60000)
    pages = []
    for _ in range(500):
        current = {
            'pager': page.locator(PAGER).inner_text(),
            'headers': page.locator(GRID + '_Header th').all_inner_texts(),
            'rows': page.locator(GRID + ' > tbody > tr').evaluate_all(
                "els=>els.map(e=>({cls:e.className,cells:Array.from(e.cells).map(c=>c.innerText)}))"),
        }
        pages.append(current)
        match = re.search(r'itens\s+(\d+)\s+ate\s+(\d+)\s+de\s+(\d+)', norm(current['pager']))
        if not match:
            raise ValueError('APISUL_PAGER_INVALID')
        if match[2] == match[3]:
            break
        page.locator(PAGER + ' input.rgPageNext').click()
        page.wait_for_function('(arg)=>document.querySelector(arg.selector).innerText!==arg.old',
                               arg={'selector': PAGER, 'old': current['pager']}, timeout=60000)
    else:
        raise ValueError('APISUL_GROUP_INCOMPLETE')
    return extract_pages(pages)
