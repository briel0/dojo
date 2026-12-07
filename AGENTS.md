# AGENTS.md

Instruções para agentes de IA (Claude Code, Codex, Antigravity etc.) trabalhando neste repositório.

## O que é

**Dojo** (*DOJO's Obviously Just Overkill*, acrônimo recursivo): painel pessoal, uma página com informações do ecossistema pessoal (ALICE, Treinos, Planner e o que vier). Começa por
um **quadrinho de frequência**, como o do GitHub, juntando várias fontes num só: cada dia ganha uma cor
conforme a combinação de atividades feitas.

> Status: **no ar na VPS** (coleta de hora em hora; instalação e operação em `deploy/README.md`). Falta
> decidir as estatísticas do topo.
>
> Ver no PC: rode o coletor (o JSON vai para `web/activity.json`, ignorado pelo Git) e
> `python -m http.server 8090 --bind 127.0.0.1 -d web`, depois abra `http://localhost:8090`.
>
> Rodar no PC: `.env` na raiz (ver `.env.example`) e `GITHUB_TOKEN="$(gh auth token)" python collector/collect.py`.
> Para os treinos, abrir antes o túnel da API (`ssh -N -L 8781:127.0.0.1:5265 alice-vm`) e usar
> `TREINOS_API_URL=http://localhost:8781`.

## Repositório público, dados fora dele (regra principal)

O repositório é público e tem só código e exemplos. Os dados (o JSON gerado), os tokens e o usuário do
Codeforces ficam na VPS, fora do Git.

- Nunca coloque dados pessoais no código, nos docs, nos exemplos ou nas mensagens de commit.
- Nunca commite `.env`, tokens nem arquivos de `data/`.

## Decisões

Mesma regra dos outros projetos: ao implementar algo que dependa de uma decisão, relembre o dono qual caminho
foi escolhido, quais eram as alternativas e os prós e contras. Se outro caminho parecer melhor, proponha antes
de seguir.

| # | Decisão | Escolha | Alternativas descartadas |
|---|---|---|---|
| 1 | Onde fica | VPS, servido pelo nginx só em `127.0.0.1:8082`, acesso por túnel SSH (como o Planner) | GitHub Pages (tudo público), domínio com login (exposto), Cloudflare Tunnel; Tailscale está no backlog da ALICE |
| 2 | Como os dados chegam à página | um coletor roda por timer (de hora em hora) e grava um JSON; a página só lê o arquivo | API própria (processo sempre ligado; GitHub e Codeforces precisariam de cache por causa do limite de chamadas), tabelas no Postgres (ainda precisaria de algo para servir) |
| 3 | Atividades do quadrinho | três: **codar** (contribuições do GitHub, inclusive privadas, ou submissões do Codeforces), **treinar** (qualquer treino no Treinos, inclusive cardio) e **dar aula** (aulas ao vivo dos demonstrativos de repasse) | uma atividade por fonte; peso, tarefas e gastos ficam para outras partes do painel |
| 4 | Cores | cada atividade tem a sua cor: código vermelho `#FF3B4E`, treino âmbar `#FFB000`, aula azul `#3D7BFF`; um dia com mais de uma é a célula dividida em faixas diagonais iguais, na ordem código, treino, aula; nada `#23232D`. Antes a aula era verde `#1FC79A` e o código azul (paleta Okabe-Ito, segura para daltônicos), mas no tema escuro verde e azul ficavam parecidos demais | uma cor por combinação (com três atividades seriam 7 cores para decorar); um quadrinho por atividade |
| 5 | Intensidade | a cor não mostra quantidade; passar o mouse mostra o detalhe do dia | tons por quantidade, como no GitHub |
| 6 | Dia | calendário de Brasília (`America/Sao_Paulo`) para todas as fontes | UTC |
| 7 | Formato do JSON | contagens por fonte e por dia (`{"github": 3, "codeforces": 2, "workout": 1}`); a cor é regra da página | só a combinação do dia (perderia o detalhe e prenderia a regra das cores) |
| 8 | Coletor | Python só com a biblioteca padrão (`urllib`, `json`), roda com o `python3` do sistema na VPS (3.12) | `httpx` e um ambiente do `uv` (dependência e venv para poucas chamadas HTTP) |
| 9 | O que conta como codar no Codeforces | qualquer submissão, com qualquer veredito | só as aceitas (tentar e errar também é codar) |
| 10 | Fonte que falha | mantém as contagens da execução anterior e registra o erro em `sources` no JSON; as outras seguem | falhar tudo (uma API fora do ar apagaria o quadrinho) |
| 11 | Fuso de Brasília no código | deslocamento fixo de -03:00, sem a base de fusos (o Python no Windows não a traz). Não há horário de verão desde 2019 | `zoneinfo` + pacote `tzdata` (dependência só para isso) |
| 12 | Período do quadrinho | os últimos 12 meses (53 semanas), terminando hoje (atualizada pela decisão 21) | a temporada (janeiro a dezembro), como no mockup: em janeiro o quadrinho estaria quase vazio |
| 13 | Visual | segue o mockup "Dojo · placar" (só local, em `refs/`): tema escuro, Big Shoulders Display e Martian Mono do Google Fonts, cantos retos e cortes diagonais. Reproduzido em HTML, CSS e JavaScript puro, sem o React do mockup | — |
| 14 | Fonte das aulas | demonstrativos mensais de repasse em PDF, lidos no PC por `collector/import_aulas.py` (`pdftotext`). Só entram aulas ao vivo (vídeos gravados ficam de fora); guarda só dia e horário, nunca valores nem turmas. O JSON vai para `/var/lib/dojo/aulas.json` na VPS | digitar os dias à mão; guardar o demonstrativo inteiro |
| 15 | Favicon | SVG com quatro células do quadrinho (código, treino, um dia só com aula e um dia com as três) | letra ou logotipo (a fonte do título não carrega num SVG de favicon) |
| 16 | Peso da aula no quadrinho | aula é trabalho com horário marcado e enchia o quadrinho; não pinta a célula, vira um quadradinho azul de 4px no meio dela. Só código e treino dividem a célula em faixas | seletor na legenda para ligar e desligar atividades; tirar as aulas do quadrinho e mostrar só um número |
| 17 | "For you": próximo treino | card abaixo da FREQUÊNCIA com uma caixinha por recomendação (borda de cima na cor da atividade; o "em breve" do resto da linha saiu na decisão 20). A primeira é TREINO, que destaca o treino definido feito há mais tempo e lista todos, com dias e data. As definições (nome e grupos musculares do Treinos) ficam num arquivo fora do repositório (`TREINOS_PLANO_PATH`; modelo em `collector/treinos.example.json`); sem ele, a seção não aparece. Calculado no coletor, de hora em hora, olhando só os últimos 20 dias. Um treino definido conta num treino registrado se os grupos dele somarem pelo menos 1/3 das séries válidas (só grupo principal, sem aquecimento, série falhada conta), para o acessório solto não marcar outro treino. Treinos sem exercícios (GymRats) não contam. "Sem registro" vem antes de tudo; empate segue a ordem do arquivo | Gemini escrevendo a recomendação (gasta cota e muda a cada carga); lógica na página com proxy do nginx até o Treinos; reconhecer por exercícios (quebra ao trocar um) ou por marcação manual; contar qualquer grupo presente; palavras-chave nos títulos do GymRats; a ALICE disparar o coletor a cada treino |
| 18 | ACs do GRUB no quadrinho | fonte `grub`: problemas diferentes com AC por dia no grubufabc.com, pela rota pública do perfil (`GET /api/v1/users/{id}/stats`, já no calendário de Brasília), contando como **código**. Só AC, porque é o que a rota pública devolve (no Codeforces conta qualquer submissão, decisão 9). A rota cobre 27 semanas; os dias mais antigos vêm da coleta anterior. Id do perfil em `GRUB_USER_ID` | atividade própria no quadrinho (o GRUB é codar); sessão do site para ver as submissões (o token expira e é credencial) |
| 19 | Card GRUB no "For you" | o problema do dia **ao vivo**: a página busca pelo nginx, que repassa só as rotas públicas `GET /api/v1/daily`, `/daily/days/{data}` e `/daily/month`, sem cookies. Destaque: EM ABERTO (contagem regressiva e "sequência em risco", que vem do ranking do mês), RESOLVIDO · posição, FECHADO ou FORA DO AR. Ranking do dia: top 5 se o dono não resolveu; senão top 3 e a vizinhança dele. O id chega à página pelo `activity.json`. As caixinhas vão por urgência: GRUB aberto e não resolvido vem antes do TREINO | coletor de hora em hora (o dia abre às 13h30 e o ranking ficaria até uma hora atrasado); timer só do GRUB a cada 10 min (processos na VM de 512 MB); ranking do mês em destaque; ordem fixa |
| 20 | Card AULA no "For you" | terceira caixinha, sempre em terceiro: a **próxima aula** a partir de agora (a de hoje fica até o horário de fim), com todas as turmas daquele dia, cada uma com horário e tema; sem entrada na data, "tema não definido" em destaque. Fonte: um repositório privado de planejamento das aulas, clonado na VPS com deploy key só de leitura e atualizado com `git pull` antes de cada coleta (`AULAS_PLANO_REPO`). Um `grade.json` na raiz dele define dias e horários (a grade manda; uma entrada "sem aula" na data é exceção) e o arquivo de cada disciplina dá os temas em `- DD/MM → tema`, só acima da seção de vídeos. As datas não têm ano: a lista é cronológica, então, de baixo para cima, cada vez que a data volta desce um ano; uma disciplina fora de ordem fica de fora com erro em `sources`. O coletor manda as aulas das próximas 8 semanas e a página escolhe pelo relógio. Visual: cada caixinha com a identidade da sua marca. A AULA copia a tela de agendamentos do sistema da escola (fundo claro, card branco por turma, selo de horário, Nunito Sans); o GRUB, o grubufabc.com (grafite, amarelo, sombra dura, Bricolage Grotesque e JetBrains Mono). O TREINO segue o dojo. A caixinha "mais recomendações em breve" saiu | só as aulas de hoje; a semana inteira; script no PC gerando um JSON mandado por `scp`; API do GitHub com o token do coletor; arquivo de grade solto na VPS; datas com ano (`DD/MM/AAAA`) daqui para frente; só os acentos da marca na estrutura do dojo; ordem por urgência |
| 21 | Quadrinho até o fim do ano | sempre 53 colunas (371 quadrados), como no Codeforces. Faltando até 6 semanas para 31/12, as semanas até 31/12 entram (com contorno, "ainda não jogado") no lugar das mais antigas; no resto do ano termina na semana atual. Os quadrados crescem para preencher a largura do card (mínimo de 14px; abaixo disso, rola), e o quadrinho é redesenhado ao mudar a largura | últimos 12 meses mais o resto do ano (quase 2 anos de largura em janeiro); ano corrente de janeiro a dezembro (em janeiro, quase tudo futuro); semanas futuras e passadas a mais até preencher a largura (434 quadrados, diferente do CF); centralizar o quadrinho no card |
| 22 | Card SEMANA e caixinhas de agenda | a agenda mora no **Google Calendar** (repetição, notificação e edição pelo celular já vêm prontas) e o Dojo só lê: o coletor baixa o endereço secreto em iCal de cada agenda, de hora em hora, e grava três semanas a partir da segunda desta semana (`agenda` no JSON, horários em Brasília). As agendas (chave, nome, cor `#RRGGBB`, `destaque` e URL) ficam num arquivo fora do repositório (`AGENDA_PATH`; modelo em `collector/agenda.example.json`), porque a URL secreta é credencial e nunca aparece nas mensagens de erro. O leitor de iCal é próprio, só com a biblioteca padrão (decisão 8): RRULE diária, semanal, mensal (inclusive "2ª terça") e anual, EXDATE, ocorrência alterada ou cancelada; regra fora disso dá erro em vez de data errada. Na VPS o `TZID` usa a base de fusos do sistema; sem ela, vale Brasília (decisão 11). **Evento de dia inteiro é prazo.** Visual: tabela com os dias de segunda a domingo nas colunas e PRAZOS, MANHÃ (até 12h), TARDE (até 18h) e NOITE nas linhas; cada compromisso cai no período em que começa, com hora e nome e a borda na cor da agenda. Hoje tem a coluna destacada e um marcador AGORA; o que passou fica apagado. Abaixo de 720px vira um bloco por dia, de hoje até domingo, sem os períodos vazios. Sem caixinhas de agenda no "For you": repetiam o SEMANA logo acima. Uma agenda que falha mantém o que veio dela na coleta anterior (decisão 10) | agenda própria (na ALICE ou no Planner: repetição, exceções e notificação para implementar); grade de horas como a do Google (alta demais); faixas horizontais por dia com o detalhe numa barra (confuso); colunas soltas sem linhas de período; API do Google com OAuth (o iCal secreto basta para ler; escrever fica com a ALICE) |
| 23 | Caixinhas "EM BREVE" | saíram do fim da página (PESO, TAREFAS, GASTOS, PLANNER): o Dojo já tem conteúdo de verdade e os marcadores só ocupavam espaço. Uma seção nova entra quando existir, não antes | manter os marcadores como lembrete do que falta |

Adiado: as estatísticas do topo do mockup (sequência atual, recorde, dias completos). Falta decidir o que conta
para cada uma.

Limite conhecido: o GitHub já entrega o total por dia, no calendário dele, e não dá para reagrupar no fuso de
Brasília. Uma contribuição perto da meia-noite pode cair num dia diferente das outras fontes.

Ao tomar uma decisão nova, acrescente-a nesta tabela.

## Estrutura

```
dojo/
├── collector/   # coletor: busca as fontes e grava o JSON
├── web/         # página estática (HTML, CSS e JavaScript, sem framework)
├── deploy/      # timer do systemd e site do nginx (a criar)
├── docs/        # design.md: identidade visual decidida (a criar)
└── refs/        # referências visuais, só local (ignorada pelo Git)
```

## Fontes

- **GitHub**: calendário de contribuições pela API GraphQL, com token (as contribuições privadas exigem).
- **Codeforces**: submissões pela API pública (`user.status`), sem token.
- **Treinos**: treinos por período pela API (`GET /api/workouts?since=&until=`), dentro da VPS; o "For you"
  também lê os grupos musculares dos exercícios (`GET /api/exercises`).
- **Planejamento das aulas**: clone de um repositório privado (`grade.json` e um arquivo por disciplina), lido
  pelo coletor para o card AULA.
- **GRUB** (grubufabc.com): ACs por dia pela rota pública do perfil (coletor) e o problema do dia ao vivo pelo
  proxy do nginx (página). Sem token.
- **Google Calendar**: o endereço secreto em iCal de cada agenda (`collector/agenda.py`), para o card SEMANA.

## Configuração

Variáveis de ambiente, nunca no código (exemplo em `.env.example`). Na VPS, ficam num arquivo lido pelo
serviço do systemd, fora do repositório.

## Backlog

1. Outras partes do painel: peso corporal, tarefas concluídas, cartões do Planner, gastos. Dados ao vivo podem
   passar pelo nginx até as APIs que já existem, sem serviço novo.
2. Guardar o histórico no Postgres, se as fontes externas começarem a perder dados antigos.
3. Seletor no quadrinho de frequência: clicar numa atividade da legenda liga ou desliga ela no quadrinho, e o
   navegador lembra a escolha. Foi a alternativa A da decisão 16 (a aula ficou como quadradinho, alternativa B).

## Convenções

- Código e comentários em português, como nos outros projetos.
- Commits em inglês, no padrão Conventional Commits.
- Nunca commitar sem aprovação explícita do dono do projeto.
- Dependências novas: conferir a licença antes (preferir MIT/Apache/BSD).
