// Desenha o quadrinho a partir do activity.json gerado pelo coletor. Sem framework (decisão 8).
'use strict';

const MONTHS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const WEEKDAYS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
const SOURCE_NAMES = {
  github: 'GitHub', codeforces: 'Codeforces', grub: 'GRUB', workout: 'Treinos', teaching: 'Aulas', foryou: 'For you',
  aulas: 'Planejamento das aulas', agenda: 'Agendas',
};
// Atividades que pintam a célula, na ordem em que a dividem (decisões 3 e 4). A aula não pinta:
// vira um quadradinho discreto no meio da célula (decisão 16).
const ACTIVITIES = [
  { name: 'código', color: 'var(--code)', done: (c) => (c.github || 0) + (c.codeforces || 0) + (c.grub || 0) > 0 },
  { name: 'treino', color: 'var(--workout)', done: (c) => (c.workout || 0) > 0 },
];
const taught = (c) => (c.teaching || 0) > 0;
const WEEKS = 53; // últimos 12 meses em colunas completas (decisão 12)
const YEAR_END_WEEKS = 6; // faltando até 6 semanas para 31/12, o quadrinho termina em 31/12
const MIN_CELL = 14;
const DAY_MS = 86400000;

/**
 * Sempre 53 colunas, como no Codeforces (decisão 21). Perto do fim do ano, as semanas até 31/12 entram no
 * lugar das mais antigas. Os quadrados crescem para preencher a largura do card (mínimo de 14px; abaixo
 * disso, o quadrinho rola como antes).
 */
function weekSpan(today) {
  const scroll = document.getElementById('grid-scroll');
  const weekdays = document.querySelector('.weekdays');
  const style = getComputedStyle(scroll);
  const gap = parseFloat(getComputedStyle(document.getElementById('grid')).columnGap) || 4;
  const free = scroll.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    - (weekdays.offsetWidth + parseFloat(getComputedStyle(weekdays).marginLeft));
  const cell = Math.max(MIN_CELL, Math.floor(free / WEEKS) - gap);
  const lastDay = new Date(Date.UTC(today.getUTCFullYear(), 11, 31));
  const toYearEnd = Math.round((addDays(lastDay, -lastDay.getUTCDay()) - addDays(today, -today.getUTCDay())) / (7 * DAY_MS));
  const future = toYearEnd <= YEAR_END_WEEKS ? toYearEnd : 0;
  return { past: WEEKS - future, future, cell };
}

// As datas são dias do calendário (já em Brasília no JSON); em UTC as contas não sofrem com fuso.
const parseDay = (iso) => new Date(iso + 'T00:00:00Z');
const isoDay = (date) => date.toISOString().slice(0, 10);
const addDays = (date, n) => new Date(date.getTime() + n * DAY_MS);

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

function describe(counts) {
  const parts = [];
  if (counts.github) parts.push(plural(counts.github, 'contribuição', 'contribuições'));
  if (counts.codeforces) parts.push(plural(counts.codeforces, 'submissão', 'submissões'));
  if (counts.grub) parts.push(`${plural(counts.grub, 'AC', 'ACs')} no GRUB`);
  if (counts.workout) parts.push(plural(counts.workout, 'treino', 'treinos'));
  if (counts.teaching) parts.push(plural(counts.teaching, 'aula', 'aulas'));
  return parts.length ? parts.join(' · ') : 'descanso';
}

/**
 * A cor da célula: vazia, uma atividade inteira, ou faixas diagonais iguais, uma por atividade feita
 * (decisão 4). Ex.: código e treino = metade vermelha, metade âmbar.
 */
function fillOf(counts) {
  const colors = ACTIVITIES.filter((activity) => activity.done(counts)).map((activity) => activity.color);
  if (colors.length === 0) return 'var(--empty)';
  if (colors.length === 1) return colors[0];
  const step = 100 / colors.length;
  const stops = colors.map((color, i) => `${color} ${(i * step).toFixed(2)}% ${((i + 1) * step).toFixed(2)}%`);
  return `linear-gradient(135deg, ${stops.join(', ')})`;
}

function render(data) {
  drawGrid(data);
  // Ao mudar a largura da janela, redesenha se o número de semanas que cabem mudou
  let span = JSON.stringify(weekSpan(parseDay(data.to)));
  let pending = null;
  window.addEventListener('resize', () => {
    clearTimeout(pending);
    pending = setTimeout(() => {
      const now = JSON.stringify(weekSpan(parseDay(data.to)));
      if (now !== span) {
        span = now;
        drawGrid(data);
      }
    }, 150);
  });
  renderForYou(data);
  renderGrub(data);
  renderAulas(data);
  setInterval(() => renderAulas(data), 60000); // a aula de hoje sai do card quando acaba
  renderSemana(data);
  setInterval(() => renderSemana(data), 60000); // o marcador "agora" e o próximo compromisso andam com o relógio
  renderFooter(data);
}

function drawGrid(data) {
  const grid = document.getElementById('grid');
  grid.querySelectorAll('.week').forEach((week) => week.remove());
  const today = parseDay(data.to);
  const { past, future, cell } = weekSpan(today);
  grid.style.setProperty('--cell', `${cell}px`);
  // Começa num domingo, past - 1 semanas antes do domingo desta semana
  const start = addDays(today, -today.getUTCDay() - (past - 1) * 7);
  let selected = null;

  function select(cell, day) {
    if (selected) selected.classList.remove('selected');
    selected = cell;
    cell.classList.add('selected');
    document.getElementById('sel-date').textContent =
      `${String(day.date.getUTCDate()).padStart(2, '0')} ${MONTHS[day.date.getUTCMonth()]}`;
    document.getElementById('sel-weekday').textContent =
      `${WEEKDAYS[day.date.getUTCDay()]} · ${day.date.getUTCFullYear()}`;
    document.getElementById('sel-text').textContent = day.future ? 'ainda não jogado' : describe(day.counts);
  }

  let todayCell = null;
  let todayDay = null;
  for (let w = 0; w < past + future; w++) {
    const week = document.createElement('div');
    week.className = 'week';
    const sunday = addDays(start, w * 7);
    const month = document.createElement('span');
    month.className = 'month';
    month.setAttribute('aria-hidden', 'true');
    if (sunday.getUTCDate() <= 7) month.textContent = MONTHS[sunday.getUTCMonth()];
    week.append(month);

    for (let r = 0; r < 7; r++) {
      const date = addDays(sunday, r);
      const iso = isoDay(date);
      const future = date > today;
      const counts = data.days[iso] || {};
      const day = { date, future, counts };
      const label = `${String(date.getUTCDate()).padStart(2, '0')} ${MONTHS[date.getUTCMonth()]}`;

      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cell';
      if (future) cell.dataset.kind = 'future';
      else {
        cell.style.background = fillOf(counts);
        if (taught(counts)) cell.classList.add('taught');
      }
      cell.setAttribute('aria-label', `${label} — ${future ? 'ainda não jogado' : describe(counts)}`);
      cell.title = cell.getAttribute('aria-label');
      cell.addEventListener('mouseenter', () => select(cell, day));
      cell.addEventListener('focus', () => select(cell, day));
      if (iso === data.to) {
        cell.classList.add('today');
        todayCell = cell;
        todayDay = day;
      }
      week.append(cell);
    }
    grid.append(week);
  }

  if (todayCell) select(todayCell, todayDay);
  // Em telas estreitas, mostra o fim (hoje) primeiro
  const scroll = document.getElementById('grid-scroll');
  scroll.scrollLeft = scroll.scrollWidth;
}

function sinceText(days) {
  if (days === null) return 'sem registro';
  if (days === 0) return 'hoje';
  if (days === 1) return 'ontem';
  return `${days} dias`;
}

/**
 * "For you": o treino feito há mais tempo em destaque e a lista inteira embaixo, já na ordem do coletor
 * (decisão 17). Sem arquivo de definições no coletor, a seção fica escondida.
 */
function renderForYou(data) {
  const foryou = data.foryou;
  if (!foryou || !foryou.treinos || foryou.treinos.length === 0) return;
  const [next] = foryou.treinos;
  document.getElementById('foryou-name').textContent = next.nome.toUpperCase();
  document.getElementById('foryou-why').textContent = next.dias === null
    ? `sem registro nos últimos ${foryou.janela_dias} dias`
    : next.dias <= 1 ? `feito ${sinceText(next.dias)}` : `feito há ${sinceText(next.dias)}`;
  document.getElementById('foryou-src').textContent = `${foryou.janela_dias} DIAS · API TREINOS`;

  const list = document.getElementById('foryou-list');
  for (const item of foryou.treinos) {
    const row = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'foryou-name';
    name.textContent = item.nome;
    const since = document.createElement('span');
    since.className = item.dias === null ? 'foryou-since muted' : 'foryou-since';
    since.textContent = sinceText(item.dias);
    const when = document.createElement('span');
    when.className = 'foryou-when muted';
    if (item.ultimo) {
      const date = parseDay(item.ultimo);
      when.textContent = `${String(date.getUTCDate()).padStart(2, '0')} ${MONTHS[date.getUTCMonth()]}`;
    }
    row.append(name, since, when);
    list.append(row);
  }
  document.getElementById('rec-treino').hidden = false;
  document.getElementById('foryou').hidden = false;
}

function renderFooter(data) {
  const footer = document.getElementById('footer');
  const updated = new Date(data.generated_at).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo',
  });
  const failed = Object.entries(data.sources || {}).filter(([, status]) => !status.ok);
  footer.textContent = `Atualizado em ${updated}. Passe o mouse ou use Tab nos dias para ver o detalhe.`;
  for (const [source, status] of failed) {
    const line = document.createElement('div');
    line.className = 'error';
    line.textContent = `${SOURCE_NAMES[source] || source}: falhou na última coleta (${status.error}); mostrando os dados anteriores.`;
    footer.append(line);
  }
}

// Card GRUB (decisão 19): o problema do dia ao vivo, pelo proxy do nginx só para as rotas públicas
// (/grub/api/v1/daily...). Horários em Brasília, como no site do GRUB.
const GRUB = '/grub/api/v1/daily';
const GRUB_VISIBLE = 5; // ranking: top 5 quando o dono não resolveu; senão top 3 e a vizinhança dele
const timeBR = (iso) => new Date(iso).toLocaleTimeString('pt-BR', {
  hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo',
});

async function grubJSON(path) {
  const response = await fetch(GRUB + path, { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function untilText(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`;
}

/** As linhas do ranking: top 3 + vizinhos do dono (se ele resolveu) ou o top 5, com "…" nos saltos. */
function rankingRows(ranking, meIndex) {
  const keep = new Set();
  if (meIndex < 0) ranking.slice(0, GRUB_VISIBLE).forEach((_, i) => keep.add(i));
  else {
    for (let i = 0; i < Math.min(3, ranking.length); i++) keep.add(i);
    for (let i = meIndex - 1; i <= meIndex + 1; i++) if (i >= 0 && i < ranking.length) keep.add(i);
  }
  const rows = [];
  let last = -1;
  for (const i of [...keep].sort((a, b) => a - b)) {
    if (last >= 0 && i > last + 1) rows.push(null);
    rows.push(ranking[i]);
    last = i;
  }
  return rows;
}

function renderGrubRanking(ranking, userId) {
  const list = document.getElementById('grub-list');
  list.replaceChildren();
  const meIndex = ranking.findIndex((entry) => entry.user_id === userId);
  for (const entry of rankingRows(ranking, meIndex)) {
    const row = document.createElement('li');
    if (!entry) {
      row.className = 'gap';
      row.textContent = '…';
      list.append(row);
      continue;
    }
    if (entry.user_id === userId) row.className = 'is-me';
    const name = document.createElement('span');
    name.className = 'foryou-name';
    name.textContent = `${entry.rank}º ${entry.user_id === userId ? 'você' : entry.name}`;
    const penalty = document.createElement('span');
    penalty.className = 'foryou-since';
    penalty.textContent = `${entry.penalty} min`;
    const streak = document.createElement('span');
    streak.className = 'foryou-when muted';
    streak.textContent = entry.streak ? `seq. ${entry.streak}` : '';
    row.append(name, penalty, streak);
    list.append(row);
  }
  return meIndex >= 0 ? ranking[meIndex] : null;
}

let grubTimer = null;

async function renderGrub(data) {
  if (!data.grub || !data.grub.user_id) return;
  const box = document.getElementById('rec-grub');
  const userId = data.grub.user_id;
  const state = document.getElementById('grub-state');
  const title = document.getElementById('grub-title');
  const why = document.getElementById('grub-why');
  const foot = document.getElementById('grub-foot');
  box.hidden = false;
  document.getElementById('foryou').hidden = false;
  clearInterval(grubTimer);
  try {
    const daily = await grubJSON('');
    if (daily.state === 'none' || !daily.day) {
      box.classList.remove('urgent');
      state.textContent = 'FECHADO';
      title.textContent = '';
      why.textContent = daily.next_opens_at ? `o próximo abre às ${timeBR(daily.next_opens_at)}` : 'nenhum problema do dia ainda';
      document.getElementById('grub-list').replaceChildren();
      foot.textContent = '';
      return;
    }
    const day = await grubJSON(`/days/${daily.day.date}`);
    title.textContent = daily.day.problem.title;
    const mine = renderGrubRanking(day.ranking, userId);
    foot.textContent = `${plural(day.solvers, 'pessoa resolveu', 'pessoas resolveram')}`;
    const open = daily.state === 'open';
    box.classList.toggle('urgent', open && !mine);

    if (mine) {
      state.textContent = `RESOLVIDO · ${mine.rank}º`;
      why.textContent = `penalidade de ${mine.penalty} min${mine.streak ? ` · sequência de ${mine.streak}` : ''}`;
    } else if (open) {
      state.textContent = 'EM ABERTO';
      // A sequência só aparece no ranking do mês enquanto o dono não resolveu o dia
      let streak = 0;
      try {
        const month = await grubJSON(`/month?m=${daily.day.date.slice(0, 7)}`);
        streak = (month.ranking.find((entry) => entry.user_id === userId) || {}).streak || 0;
      } catch { /* sem a sequência, o card segue */ }
      const tick = () => {
        const left = new Date(daily.day.closes_at) - Date.now();
        if (left <= 0) {
          clearInterval(grubTimer);
          renderGrub(data);
          return;
        }
        why.textContent = `fecha em ${untilText(left)}${streak ? ` · sequência de ${streak} em risco` : ''}`;
      };
      tick();
      grubTimer = setInterval(tick, 30000);
    } else {
      state.textContent = 'FECHADO';
      why.textContent = `ranking final · o próximo abre às ${timeBR(daily.next_opens_at)}`;
    }
  } catch (error) {
    box.classList.remove('urgent');
    state.textContent = 'FORA DO AR';
    title.textContent = '';
    why.textContent = `não consegui falar com o GRUB (${error.message})`;
    foot.textContent = '';
  }
}

/**
 * Card AULA (decisão 20): o coletor manda as aulas das próximas semanas pela grade; a página fica com as que
 * ainda não acabaram e mostra todas as do primeiro dia, com o tema ou "tema não definido".
 */
const todayBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

function aulaWhen(day, first) {
  const days = Math.round((parseDay(day) - parseDay(todayBR())) / DAY_MS);
  if (days === 0) {
    const left = new Date(`${day}T${first}:00-03:00`) - Date.now();
    return { tag: `HOJE · ${first}`, why: left > 0 ? `começa em ${untilText(left)}` : 'acontecendo agora' };
  }
  const date = parseDay(day);
  const label = `${WEEKDAYS[date.getUTCDay()]} ${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  return { tag: days === 1 ? `AMANHÃ · ${first}` : label, why: days === 1 ? label.toLowerCase() : `em ${days} dias` };
}

function renderAulas(data) {
  const box = document.getElementById('rec-aula');
  const upcoming = (data.aulas || []).filter((item) => new Date(`${item.dia}T${item.fim}:00-03:00`) > Date.now());
  if (upcoming.length === 0) {
    box.hidden = true;
    return;
  }
  const day = upcoming[0].dia;
  const classes = upcoming.filter((item) => item.dia === day);
  const when = aulaWhen(day, classes[0].inicio);
  const missing = classes.filter((item) => !item.tema).length;
  document.getElementById('aula-when').textContent = when.tag;
  document.getElementById('aula-why').textContent =
    `${when.why} · ${plural(classes.length, 'turma', 'turmas')}${missing ? ` · ${missing} sem tema` : ''}`;
  box.classList.toggle('missing', missing > 0);

  const list = document.getElementById('aula-list');
  list.replaceChildren();
  for (const item of classes) {
    const row = document.createElement('li');
    const time = document.createElement('span');
    time.className = 'aula-time';
    time.textContent = item.inicio;
    const name = document.createElement('span');
    name.className = 'aula-name';
    name.textContent = item.disciplina;
    const theme = document.createElement('span');
    theme.className = item.tema ? 'aula-theme' : 'aula-theme aula-missing';
    theme.textContent = item.tema || '⚠ TEMA NÃO DEFINIDO';
    time.textContent = `${item.inicio}-${item.fim}`; // como o selo do sistema: nome e, ao lado, o horário
    row.append(name, time, theme);
    list.append(row);
  }
  box.hidden = false;
  document.getElementById('foryou').hidden = false;
}

/**
 * SEMANA (decisão 22): a semana de segunda a domingo numa tabela, com os dias nas colunas e PRAZOS (eventos
 * de dia inteiro), MANHÃ (até 12h), TARDE (até 18h) e NOITE nas linhas. Cada compromisso cai no período em
 * que começa. Hoje tem a coluna destacada e um marcador "agora"; o que já passou fica apagado. Tudo pelo
 * relógio de Brasília, redesenhado a cada minuto.
 */
const PERIODS = [['MANHÃ', 0, 12 * 60], ['TARDE', 12 * 60, 18 * 60], ['NOITE', 18 * 60, 24 * 60]];
const SEM_DAYS = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB', 'DOM'];
const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const nowMinutesBR = () => {
  const [h, m] = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).split(':');
  return Number(h) * 60 + Number(m);
};
const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const startOf = (item) => new Date(`${item.dia}T${item.inicio}:00-03:00`);
const endOf = (item) => new Date(`${item.fim_dia || item.dia}T${item.fim}:00-03:00`);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function agendaColors(agenda) {
  return Object.fromEntries(agenda.agendas.map((item) => [item.chave, item.cor]));
}

function semItem(item, color, done) {
  const node = el('div', done ? 'sem-it done' : 'sem-it');
  node.style.setProperty('--c', color || 'var(--muted)');
  // O início em destaque (é o que se procura na semana); o fim menor, ao lado
  const when = el('time');
  when.append(el('strong', '', item.inicio), `–${item.fim}`);
  node.append(when, el('b', '', item.titulo));
  if (item.local) node.title = item.local;
  return node;
}

function semDeadline(item, color) {
  const node = el('div', 'sem-it deadline');
  node.style.setProperty('--c', color || 'var(--muted)');
  node.append(el('b', '', item.titulo));
  return node;
}

function renderSemana(data) {
  const agenda = data.agenda;
  const card = document.getElementById('semana');
  if (!agenda || !agenda.agendas || agenda.agendas.length === 0) return;
  const colors = agendaColors(agenda);
  const today = todayBR();
  const todayDate = parseDay(today);
  const monday = addDays(todayDate, -((todayDate.getUTCDay() + 6) % 7));
  const now = nowMinutesBR();
  const days = SEM_DAYS.map((name, i) => {
    const iso = isoDay(addDays(monday, i));
    return { name, iso, kind: iso === today ? 'today' : iso < today ? 'past' : '' };
  });

  const legend = document.getElementById('semana-legend');
  legend.replaceChildren();
  for (const item of agenda.agendas) {
    const li = el('li');
    const swatch = el('span', 'swatch');
    swatch.style.background = item.cor;
    li.append(swatch, item.nome.toLowerCase());
    legend.append(li);
  }
  const prazo = el('li');
  const diamond = el('span', 'swatch deadline');
  diamond.style.setProperty('--c', 'var(--muted)');
  prazo.append(diamond, 'prazo');
  legend.append(prazo);

  const head = (day) => {
    const node = el('div', `sem-day ${day.kind}`);
    node.append(el('span', '', day.kind === 'today' ? 'HOJE' : day.name), el('small', '', ddmm(day.iso)));
    return node;
  };
  const deadlines = (day) => (agenda.prazos || []).filter((item) => item.dia === day.iso)
    .map((item) => semDeadline(item, colors[item.agenda]));
  const period = (day, p) => {
    const [, from, to] = PERIODS[p];
    const events = (agenda.eventos || []).filter((item) => item.dia === day.iso
      && minutesOf(item.inicio) >= from && minutesOf(item.inicio) < to);
    const nodes = [];
    let marked = !(day.kind === 'today' && now >= from && now < to);
    for (const item of events) {
      if (!marked && minutesOf(item.inicio) > now) {
        nodes.push(el('div', 'sem-now', 'AGORA'));
        marked = true;
      }
      const done = day.kind === 'past' || endOf(item) <= Date.now();
      nodes.push(semItem(item, colors[item.agenda], done));
    }
    if (!marked) nodes.push(el('div', 'sem-now', 'AGORA'));
    return nodes;
  };

  // Tabela (tela larga). A linha PRAZOS só aparece se houver prazo na semana
  const table = document.getElementById('semana-tbl');
  table.replaceChildren(el('div'));
  days.forEach((day) => table.append(head(day)));
  const rows = [];
  if (days.some((day) => deadlines(day).length)) rows.push(['PRAZOS', deadlines]);
  PERIODS.forEach(([name], p) => rows.push([name, (day) => period(day, p)]));
  for (const [name, cells] of rows) {
    table.append(el('div', 'sem-row', name));
    for (const day of days) {
      const cell = el('div', `sem-cell ${day.kind}`);
      cell.append(...cells(day));
      table.append(cell);
    }
  }

  // Celular: um bloco por dia, de hoje até domingo
  const mobile = document.getElementById('semana-mob');
  mobile.replaceChildren();
  for (const day of days.filter((d) => d.kind !== 'past')) {
    const block = el('div', 'sem-mday');
    block.append(head(day));
    const parts = [['PRAZOS', deadlines(day)], ...PERIODS.map(([name], p) => [name, period(day, p)])]
      .filter(([, nodes]) => nodes.length);
    if (parts.length === 0) parts.push(['', [el('span', 'sem-free', 'livre')]]);
    for (const [name, nodes] of parts) {
      const row = el('div', 'sem-mrow');
      const list = el('div', 'sem-list');
      list.append(...nodes);
      row.append(el('div', 'sem-row', name), list);
      block.append(row);
    }
    mobile.append(block);
  }
  card.hidden = false;
  renderAgendaBoxes(data);
}

function whenLabel(iso) {
  const date = parseDay(iso);
  return `${WEEKDAYS[date.getUTCDay()]} ${ddmm(iso)}`;
}

function untilLong(target) {
  const ms = target - Date.now();
  if (ms < DAY_MS) return `em ${untilText(ms)}`;
  const days = Math.round(ms / DAY_MS);
  return `em ${plural(days, 'dia', 'dias')}`;
}

function agendaRows(list, items, colors) {
  list.replaceChildren();
  for (const item of items) {
    const row = el('li');
    const name = el('span', 'foryou-name');
    const dot = el('span', 'dot');
    dot.style.setProperty('--c', colors[item.agenda] || 'var(--muted)');
    name.append(dot, item.titulo);
    row.append(name, el('span', 'foryou-when muted', `${whenLabel(item.dia)} · ${item.inicio}`));
    list.append(row);
  }
}

/** As caixinhas do "For you": o próximo compromisso de qualquer agenda e a agenda marcada como destaque. */
function renderAgendaBoxes(data) {
  const agenda = data.agenda;
  const colors = agendaColors(agenda);
  const names = Object.fromEntries(agenda.agendas.map((item) => [item.chave, item.nome]));
  const upcoming = (agenda.eventos || []).filter((item) => startOf(item) > Date.now());

  const box = document.getElementById('rec-agenda');
  if (upcoming.length) {
    const [next] = upcoming;
    const today = todayBR();
    document.getElementById('agenda-when').textContent =
      `${next.dia === today ? 'HOJE' : SEM_DAYS[(parseDay(next.dia).getUTCDay() + 6) % 7]} ${next.inicio}`;
    document.getElementById('agenda-title').textContent = next.titulo;
    document.getElementById('agenda-why').textContent =
      [untilLong(startOf(next)), next.local, names[next.agenda]].filter(Boolean).join(' · ');
    agendaRows(document.getElementById('agenda-list'), upcoming.slice(1, 4), colors);
    box.hidden = false;
  } else box.hidden = true;

  const featured = agenda.agendas.find((item) => item.destaque);
  const focus = document.getElementById('rec-destaque');
  if (!featured) {
    focus.hidden = true;
  } else {
    focus.style.setProperty('--rec-color', featured.cor);
    document.getElementById('rec-destaque-title').textContent = featured.nome.toUpperCase();
    document.getElementById('destaque-src').textContent = `AGENDA ${featured.nome.toUpperCase()}`;
    const today = todayBR();
    const deadline = (agenda.prazos || []).find((item) => item.agenda === featured.chave && item.dia >= today);
    if (deadline) {
      document.getElementById('destaque-when').textContent = whenLabel(deadline.dia);
      document.getElementById('destaque-title').textContent = deadline.titulo;
      document.getElementById('destaque-why').textContent = deadline.dia === today
        ? 'hoje, até 23:59' : `${untilLong(new Date(`${deadline.dia}T23:59:00-03:00`))} · até 23:59`;
    } else {
      document.getElementById('destaque-when').textContent = 'SEM PRAZO';
      document.getElementById('destaque-title').textContent = '';
      document.getElementById('destaque-why').textContent = 'nenhum prazo nas próximas semanas';
    }
    agendaRows(document.getElementById('destaque-list'),
      upcoming.filter((item) => item.agenda === featured.chave).slice(0, 3), colors);
    focus.hidden = false;
  }
  if (!box.hidden || !focus.hidden) document.getElementById('foryou').hidden = false;
}

fetch('activity.json', { cache: 'no-store' })
  .then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  })
  .then(render)
  .catch((error) => {
    document.getElementById('sel-text').textContent = `não consegui carregar os dados (${error.message})`;
  });
