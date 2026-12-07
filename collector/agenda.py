"""Card SEMANA (decisão 22): lê as agendas em iCal (o endereço secreto do Google Calendar) e devolve os
compromissos das próximas semanas, no calendário de Brasília.

Só biblioteca padrão (decisão 8). Cobre o que o Google Calendar exporta: eventos com horário e de dia inteiro,
repetições (RRULE diária, semanal, mensal e anual), exceções (EXDATE), ocorrências alteradas ou canceladas
(RECURRENCE-ID) e eventos cancelados. Evento de dia inteiro vira prazo.
"""

import json
import re
import urllib.request
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

BRT = timezone(timedelta(hours=-3), "America/Sao_Paulo")
TIMEOUT_SECONDS = 30
WINDOW_DAYS = 21  # da segunda desta semana até três semanas depois: cobre a semana e o "próximo" da página
MAX_OCCURRENCES = 2000  # trava para uma repetição sem fim que começou há muito tempo
HEX_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")
KEY_RE = re.compile(r"^[a-z0-9_-]{1,32}$")
WEEKDAYS = {"MO": 0, "TU": 1, "WE": 2, "TH": 3, "FR": 4, "SA": 5, "SU": 6}
DURATION_RE = re.compile(r"^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$")


def load_config(path: str, root: Path) -> list[dict]:
    """As agendas (chave, nome, cor, destaque e URL do iCal), de um arquivo fora do repositório.

    A URL do iCal secreto dá acesso de leitura à agenda inteira: é credencial, nunca vai para o Git.
    """
    file = Path(path) if Path(path).is_absolute() else root / path
    agendas = json.loads(file.read_text(encoding="utf-8"))["agendas"]
    keys = set()
    for item in agendas:
        if not KEY_RE.match(item.get("chave") or "") or item["chave"] in keys:
            raise ValueError("cada agenda precisa de uma chave única (minúsculas, números, - e _)")
        if not item.get("nome") or not item.get("ics"):
            raise ValueError(f"agenda {item['chave']}: falta nome ou ics")
        if not HEX_RE.match(item.get("cor") or ""):
            raise ValueError(f"agenda {item['chave']}: cor precisa ser #RRGGBB")
        keys.add(item["chave"])
    return agendas


def fetch_ics(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": "painel-collector"})
    with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
        return response.read().decode("utf-8", errors="replace")


# --- Leitura do iCal --------------------------------------------------------------------------------------

def unfold(text: str) -> list[str]:
    """Junta as linhas dobradas (continuação começa com espaço ou tab), como manda a RFC 5545."""
    lines: list[str] = []
    for raw in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if raw[:1] in (" ", "\t") and lines:
            lines[-1] += raw[1:]
        elif raw:
            lines.append(raw)
    return lines


def parse_line(line: str) -> tuple[str, dict[str, str], str]:
    """`NOME;PARAM=valor:conteúdo` em (nome, parâmetros, conteúdo). Valor entre aspas pode ter ':' e ';'."""
    quoted = False
    split = len(line)
    for i, char in enumerate(line):
        if char == '"':
            quoted = not quoted
        elif char == ":" and not quoted:
            split = i
            break
    head, value = line[:split], line[split + 1:]
    parts = re.findall(r'(?:[^;"]|"[^"]*")+', head)
    params = {}
    for part in parts[1:]:
        if "=" in part:
            key, val = part.split("=", 1)
            params[key.upper()] = val.strip('"')
    return parts[0].upper() if parts else "", params, value


def unescape(value: str) -> str:
    return re.sub(r"\\([\\;,nN])", lambda m: "\n" if m[1] in "nN" else m[1], value).strip()


def zone(tzid: str | None):
    """O fuso do TZID. Na VPS (Linux) o Python tem a base de fusos; sem ela, vale Brasília (decisão 11)."""
    if not tzid:
        return BRT
    try:
        from zoneinfo import ZoneInfo
        return ZoneInfo(tzid)
    except Exception:  # noqa: BLE001 - sem base de fusos (Windows) ou TZID desconhecido
        return BRT


def parse_when(value: str, params: dict[str, str]) -> date | datetime:
    """Data (dia inteiro) ou data e hora já em Brasília, sem fuso (naive), para as contas da repetição."""
    value = value.strip()
    if params.get("VALUE") == "DATE" or re.fullmatch(r"\d{8}", value):
        return datetime.strptime(value[:8], "%Y%m%d").date()
    moment = datetime.strptime(value.rstrip("Z")[:15], "%Y%m%dT%H%M%S")
    moment = moment.replace(tzinfo=timezone.utc if value.endswith("Z") else zone(params.get("TZID")))
    return moment.astimezone(BRT).replace(tzinfo=None)


def parse_duration(value: str) -> timedelta:
    match = DURATION_RE.match(value.strip())
    if not match:
        raise ValueError(f"DURATION inválida: {value}")
    sign, weeks, days, hours, minutes, seconds = match.groups()
    delta = timedelta(weeks=int(weeks or 0), days=int(days or 0), hours=int(hours or 0),
                      minutes=int(minutes or 0), seconds=int(seconds or 0))
    return -delta if sign == "-" else delta


def parse_events(text: str) -> list[dict]:
    """Os VEVENT do arquivo, cada um com início, fim, título, local, UID, repetição e exceções."""
    events: list[dict] = []
    current: dict | None = None
    depth = 0  # VALARM e outros blocos dentro do evento
    for line in unfold(text):
        name, params, value = parse_line(line)
        if name == "BEGIN" and value.upper() == "VEVENT":
            current, depth = {"exdates": set()}, 0
        elif current is None:
            continue
        elif name == "BEGIN":
            depth += 1
        elif name == "END" and value.upper() != "VEVENT":
            depth -= 1
        elif name == "END":
            if "start" in current:
                events.append(current)
            current = None
        elif depth:
            continue
        elif name == "DTSTART":
            current["start"] = parse_when(value, params)
        elif name == "DTEND":
            current["end"] = parse_when(value, params)
        elif name == "DURATION":
            current["duration"] = parse_duration(value)
        elif name == "SUMMARY":
            current["title"] = unescape(value)
        elif name == "LOCATION":
            current["location"] = unescape(value)
        elif name == "UID":
            current["uid"] = value.strip()
        elif name == "STATUS":
            current["status"] = value.strip().upper()
        elif name == "RRULE":
            current["rrule"] = value.strip()
        elif name == "EXDATE":
            current["exdates"].update(parse_when(v, params) for v in value.split(",") if v.strip())
        elif name == "RECURRENCE-ID":
            current["recurrence_id"] = parse_when(value, params)
    return events


# --- Repetições -------------------------------------------------------------------------------------------

def nth_weekday(year: int, month: int, weekday: int, nth: int) -> date | None:
    """O n-ésimo dia da semana do mês (2TU = segunda terça; -1FR = última sexta)."""
    first = date(year, month, 1)
    last = (date(year + month // 12, month % 12 + 1, 1) - timedelta(days=1))
    if nth > 0:
        day = first + timedelta(days=(weekday - first.weekday()) % 7 + 7 * (nth - 1))
    else:
        day = last - timedelta(days=(last.weekday() - weekday) % 7 + 7 * (-nth - 1))
    return day if day.month == month else None


def occurrences(start: date | datetime, rule: str, until_window: datetime):
    """As datas de início da repetição, em ordem, a partir do DTSTART (que é a primeira).

    Cobre FREQ DAILY, WEEKLY (com BYDAY), MONTHLY (BYMONTHDAY ou BYDAY com posição, como 2TU) e YEARLY, com
    INTERVAL, COUNT e UNTIL. O resto (BYSETPOS, BYHOUR...) levanta erro, para não mostrar datas erradas.
    """
    parts = dict(item.split("=", 1) for item in rule.upper().split(";") if "=" in item)
    unsupported = set(parts) - {"FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "BYMONTHDAY", "BYMONTH", "WKST"}
    if unsupported:
        raise ValueError(f"RRULE com {', '.join(sorted(unsupported))} não é suportada")
    freq = parts.get("FREQ")
    interval = int(parts.get("INTERVAL", 1))
    count = int(parts["COUNT"]) if "COUNT" in parts else None
    all_day = not isinstance(start, datetime)
    clock = time() if all_day else start.time()
    first_day = start if all_day else start.date()
    until = None
    if "UNTIL" in parts:
        # Com Z vira Brasília; sem fuso, já está no horário do evento; só a data vale até o fim do dia
        until = parse_when(parts["UNTIL"], {})
        until = until if isinstance(until, datetime) else datetime.combine(until, time.max)
    byday = [(int(m[1] or 0), WEEKDAYS[m[2]]) for m in re.finditer(r"([+-]?\d*)(MO|TU|WE|TH|FR|SA|SU)", parts.get("BYDAY", ""))]

    def candidates():
        if freq == "DAILY":
            day = first_day
            while True:
                yield day
                day += timedelta(days=interval)
        elif freq == "WEEKLY":
            days = sorted({wd for _, wd in byday}) or [first_day.weekday()]
            monday = first_day - timedelta(days=first_day.weekday())
            while True:
                for wd in days:
                    yield monday + timedelta(days=wd)
                monday += timedelta(weeks=interval)
        elif freq == "MONTHLY":
            year, month = first_day.year, first_day.month
            while True:
                if byday:
                    found = [nth_weekday(year, month, wd, n or 1) for n, wd in byday]
                else:
                    monthdays = [int(d) for d in parts.get("BYMONTHDAY", str(first_day.day)).split(",")]
                    found = []
                    for d in monthdays:
                        try:
                            found.append(date(year, month, d))
                        except ValueError:
                            pass  # dia 31 em mês de 30: a RFC manda pular
                yield from sorted(d for d in found if d)
                month += interval
                year, month = year + (month - 1) // 12, (month - 1) % 12 + 1
        elif freq == "YEARLY":
            year = first_day.year
            while True:
                try:
                    yield date(year, first_day.month, first_day.day)
                except ValueError:
                    pass  # 29/02
                year += interval
        else:
            raise ValueError(f"FREQ {freq} não é suportada")

    produced = 0
    for day in candidates():
        if day < first_day:
            continue
        moment = datetime.combine(day, clock)
        if (until and moment > until) or moment > until_window or produced >= MAX_OCCURRENCES:
            return
        if count is not None and produced >= count:
            return
        produced += 1
        yield day if all_day else moment


# --- Montagem do card -------------------------------------------------------------------------------------

def expand(events: list[dict], window_start: date, window_end: date) -> tuple[list[tuple], list[tuple]]:
    """Os compromissos (início, fim, título, local) e os prazos (dia, título) dentro da janela."""
    overrides: dict[tuple, dict] = {}
    for event in events:
        if "recurrence_id" in event:
            overrides[(event.get("uid"), event["recurrence_id"])] = event
    end_limit = datetime.combine(window_end, time.max)
    timed: list[tuple] = []
    all_day: list[tuple] = []

    def add(event: dict, start: date | datetime):
        if event.get("status") == "CANCELLED":
            return
        if "end" in event:
            length = event["end"] - event["start"]
        elif "duration" in event:
            length = event["duration"]
        else:
            length = timedelta(days=1) if not isinstance(start, datetime) else timedelta(0)
        title = event.get("title") or "(sem título)"
        if isinstance(start, datetime):
            if window_start <= start.date() <= window_end:
                timed.append((start, start + length, title, event.get("location") or ""))
        else:
            # Dia inteiro: um prazo em cada dia que ele cobre (DTEND é exclusivo)
            days = max(1, length.days)
            for offset in range(days):
                day = start + timedelta(days=offset)
                if window_start <= day <= window_end:
                    all_day.append((day, title))

    for event in events:
        if "recurrence_id" in event:
            add(event, event["start"])  # a ocorrência alterada entra com o horário novo
            continue
        if "rrule" not in event:
            add(event, event["start"])
            continue
        for start in occurrences(event["start"], event["rrule"], end_limit):
            if start in event["exdates"] or (event.get("uid"), start) in overrides:
                continue
            add(event, start)
    return timed, all_day


def calendar_items(text: str, key: str, window_start: date, window_end: date) -> tuple[list[dict], list[dict]]:
    """Os compromissos e prazos de uma agenda, já no formato do JSON (horários em Brasília)."""
    timed, all_day = expand(parse_events(text), window_start, window_end)
    events = []
    for start, end, title, location in timed:
        item = {"agenda": key, "dia": start.date().isoformat(), "inicio": start.strftime("%H:%M"),
                "fim": end.strftime("%H:%M"), "titulo": title, "local": location}
        if end.date() != start.date():
            item["fim_dia"] = end.date().isoformat()  # passa da meia-noite
        events.append(item)
    deadlines = [{"agenda": key, "dia": day.isoformat(), "titulo": title} for day, title in all_day]
    return events, deadlines


def agenda_section(config_path: str, root: Path, today: date, previous: dict | None) -> tuple[dict, list[str]]:
    """O card SEMANA: as agendas e os compromissos de hoje até três semanas depois da segunda desta semana.

    Uma agenda que falha mantém o que veio dela na coleta anterior (decisão 10); as outras seguem.
    """
    agendas = load_config(config_path, root)
    window_start = today - timedelta(days=today.weekday())
    window_end = window_start + timedelta(days=WINDOW_DAYS - 1)
    previous = previous or {}
    events: list[dict] = []
    deadlines: list[dict] = []
    errors: list[str] = []
    for item in agendas:
        try:
            got_events, got_deadlines = calendar_items(fetch_ics(item["ics"]), item["chave"], window_start, window_end)
        except Exception as error:  # noqa: BLE001 - uma agenda não derruba as outras
            # Nunca a URL na mensagem: ela é credencial
            errors.append(f"{item['nome']}: {error.__class__.__name__}")
            got_events = [e for e in previous.get("eventos", []) if e.get("agenda") == item["chave"]]
            got_deadlines = [d for d in previous.get("prazos", []) if d.get("agenda") == item["chave"]]
        events.extend(got_events)
        deadlines.extend(got_deadlines)
    events.sort(key=lambda e: (e["dia"], e["inicio"], e["titulo"]))
    deadlines.sort(key=lambda d: (d["dia"], d["titulo"]))
    section = {
        "de": window_start.isoformat(),
        "ate": window_end.isoformat(),
        "agendas": [{"chave": a["chave"], "nome": a["nome"], "cor": a["cor"], "destaque": bool(a.get("destaque"))}
                    for a in agendas],
        "eventos": events,
        "prazos": deadlines,
    }
    return section, errors
