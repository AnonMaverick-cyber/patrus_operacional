"""Parse the SSA rows copied from the authorized Visão Logística grid."""
import re
import unicodedata
from datetime import datetime
from zoneinfo import ZoneInfo

def norm(v):
    normalized = unicodedata.normalize('NFKD', str(v or '').strip().lower())
    return ''.join(char for char in normalized if not unicodedata.combining(char))

def text(v):
    if v is None:
        return ''
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()

def number(v):
    if v in (None, ''):
        return None
    if isinstance(v, (float, int)):
        return float(v)
    s = str(v).replace('R$', '').replace(' ', '')
    if ',' in s:
        s = s.replace('.', '').replace(',', '.')
    try:
        n = float(s)
        return n if abs(n) < 1e16 else None
    except (ValueError, OverflowError):
        return None

SSA = 'SALVADOR - SSA'
TRIP = re.compile(r'(?<!\d)(\d{4}\s*/\s*\d+\s*-\s*\d+)(?!\d)')
DATE = re.compile(r'\b\d{2}/\d{2}/\d{4}\s+\d{2}:\d{2}(?::\d{2})?\b')
KM = re.compile(r'(?<![\d(])\b(\d[\d.,]*)\s*Km\b', re.I)
PLATE = re.compile(r'^[A-Z]{3}\d[A-Z0-9]\d{2}$')

def plate(value):
    return re.sub(r'[^A-Z0-9]', '', text(value).upper())


def is_ssa(value):
    label = re.sub(r'\s+', ' ', norm(value)).replace('–', '-').replace('—', '-').strip()
    return label in ('salvador', 'ssa') or bool(re.fullmatch(r'salvador\s*-\s*ssa', label))

def distance(value):
    label = text(value)
    if re.fullmatch(r'[1-9]\d{0,2}(?:\.\d{3})+', label):
        label = label.replace('.', '')
    return number(label)

def stamp(value):
    if value in ('', None):
        return None
    if isinstance(value, datetime):
        dt = value
    else:
        label = text(value)
        for fmt in ('%d/%m/%Y %H:%M', '%d/%m/%Y %H:%M:%S', '%Y-%m-%d %H:%M:%S', '%Y-%m-%dT%H:%M:%S'):
            try:
                dt = datetime.strptime(label, fmt)
                break
            except ValueError:
                continue
        else:
            try:
                dt = datetime.fromisoformat(label.replace('Z', '+00:00'))
            except ValueError as error:
                raise ValueError('Data/hora APISUL inválida.') from error
    if dt.year < 2000:
        raise ValueError('Data APISUL fora da faixa operacional.')
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=ZoneInfo('America/Bahia'))
    return dt.isoformat()

def validate_row(row):
    match = TRIP.fullmatch(text(row.get('trip')))
    if not match:
        raise ValueError('Documento de controle/viagem ausente ou inválido.')
    row['trip'] = re.sub(r'\s+', '', match[1])
    row['destination_group'] = SSA
    row['horse'] = plate(row.get('horse'))
    row['trailer'] = plate(row.get('trailer'))
    if not PLATE.fullmatch(row['horse']):
        raise ValueError('Placa do cavalo ausente ou inválida.')
    if row['trailer'] and not PLATE.fullmatch(row['trailer']):
        raise ValueError('Placa da carreta inválida.')
    row['progress'] = number(row.get('progress'))
    row['distance_km'] = distance(row.get('distance_km'))
    if row['progress'] is not None and not 0 <= row['progress'] <= 100:
        raise ValueError('Progressão deve estar entre 0 e 100%.')
    if row['distance_km'] is not None and not 0 <= row['distance_km'] <= 50000:
        raise ValueError('Distância APISUL inválida.')
    row['eta'] = stamp(row.get('eta'))
    row['started_at'] = stamp(row.get('started_at'))
    for field in ('origin', 'location', 'driver', 'point'):
        row[field] = text(row.get(field))
    for field, limit in [('trip', 80), ('origin', 500), ('location', 1500), ('driver', 200), ('point', 500)]:
        if len(row[field]) > limit:
            raise ValueError('Campo APISUL excessivamente longo. Confira a seleção copiada.')
    if not row['location']:
        raise ValueError('Localização ausente na linha copiada.')
    return row

def parse_block(block, progress):
    trip = TRIP.search(block)
    if not trip:
        raise ValueError('Documento de controle ausente na linha copiada.')
    before = block[:trip.start()]
    after = block[trip.end():]
    km = KM.search(before)
    if not km:
        raise ValueError('Distância em km ausente na linha copiada.')
    eta = DATE.search(before[km.end():])
    if not eta:
        raise ValueError('Previsão do último ponto ausente na linha copiada.')
    eta_start = km.end() + eta.start()
    eta_end = km.end() + eta.end()
    tail = [v.strip() for v in re.split(r'[\t\r\n]+', before[eta_end:]) if v.strip()]
    # Standard copied rows provide driver/horse/trailer as separate cells.
    plates = [(i, plate(v)) for i, v in enumerate(tail) if PLATE.fullmatch(plate(v))]
    if not plates:
        flat = before[eta_end:].strip()
        match = re.search(r'\b([A-Z]{3}-?\d[A-Z0-9]\d{2})\b(?:\s+([A-Z]{3}-?\d[A-Z0-9]\d{2})\b)?', flat, re.I)
        if not match:
            raise ValueError('Cavalo não identificado na linha copiada.')
        driver = flat[:match.start()].strip()
        horse = plate(match[1])
        trailer = plate(match[2]) if match[2] else ''
    else:
        driver = ' '.join(tail[:plates[0][0]])
        horse = plates[0][1]
        trailer = plates[1][1] if len(plates) > 1 else ''
    start = DATE.search(after)
    return validate_row({
        'trip': trip[1], 'progress': progress, 'origin': before[:km.start()].strip(),
        'distance_km': km[1], 'location': before[km.end():eta_start].strip(), 'eta': eta[0],
        'driver': driver, 'horse': horse, 'trailer': trailer,
        'started_at': start[0] if start else None,
        'point': after[start.end():].strip() if start else after.strip(),
    })

def parse_text(content, allow_empty=False):
    groups = list(re.finditer(r'(?im)^\s*Destino\s*:\s*([^\r\n\t]+)', content))
    sections = []
    for i, match in enumerate(groups):
        end = groups[i + 1].start() if i + 1 < len(groups) else len(content)
        sections.append((match[1].strip(), content[match.end():end]))
    if not groups:
        sections.append((SSA, content))
    rows = []
    errors = []
    excluded = 0
    truncated = False
    seen = set()
    for group, body in sections:
        label = group.split('(', 1)[0].strip()
        starts = list(re.finditer(r'(?m)^\s*(\d+(?:[.,]\d+)?)\s*%[ \t]*', body))
        if not is_ssa(label):
            excluded += len(starts)
            continue
        if re.search(r'mostrando\s+\d+\s+de\s+\d+|agrupamento continua', norm(group + ' ' + body)):
            truncated = True
        for i, match in enumerate(starts):
            if len(rows) + len(errors) >= 10000:
                raise ValueError('Limite de 10 mil posições APISUL por cópia.')
            end = starts[i + 1].start() if i + 1 < len(starts) else len(body)
            try:
                row = parse_block(body[match.end():end], number(match[1]))
                if row['trip'] in seen:
                    raise ValueError('Documento de controle repetido no grupo SSA.')
                seen.add(row['trip'])
                rows.append(row)
            except ValueError as error:
                errors.append({'row': len(rows) + len(errors) + 1, 'error': str(error)})
    if not rows and not (allow_empty and groups and not errors and not truncated):
        raise ValueError('Não foram encontradas posições SSA válidas.')
    return rows, {'excluded_other_groups': excluded, 'blocked': bool(errors) or truncated}

