# RepUp

Aplicação web mobile-first (PWA) construída com React, TypeScript e Next.js para organizar treinos entre amigos: montagem e compartilhamento de planilhas, registro de cargas e séries, acompanhamento de frequência diária (ofensiva de dias consecutivos), geração automática de fichas por objetivo/biometria e controle de acesso por papéis (RBAC).

O projeto nasceu para resolver uma necessidade prática do dia a dia: centralizar treinos de um grupo sem depender de planilhas soltas, separando perfis com segurança e rodando tanto em modo local para desenvolvimento quanto em produção com PostgreSQL (Supabase).

## Funcionalidades

- Autenticação por e-mail/`@usuário` + senha (`scrypt` + cookie `HttpOnly` assinado com HMAC-SHA256) e login com Google (OAuth2 PKCE via Supabase)
- Controle de acesso por papéis (RBAC) com três níveis: `ADMIN`, `PERSONAL` e `MEMBER`
- Montagem manual de planilhas multi-dias (Treino A/B/C...), edição e controle de visibilidade (privada, grupo inteiro ou perfis específicos)
- Atribuição direta de planilhas para outros perfis (disponível para `PERSONAL` e `ADMIN`) e cópia de fichas compartilhadas
- Gerador de planilhas por objetivo, altura, peso (classificação de IMC em 8 faixas da OMS), frequência semanal, nível e equipamento, integrado à API do Google Gemini com motor determinístico de fallback
- Modo de treino ativo com registro de peso/repetições por série, descanso com cronômetro e rascunho persistido localmente
- Contagem de ofensiva (dias consecutivos) com validação de fuso horário por perfil, virada de meia-noite e feed de atividades do grupo com reações e moderação
- Suporte a PWA com `manifest.json`, ícones PNG e Service Worker (`public/sw.js`)

## Tecnologias

- React 19 e TypeScript (`strict: true`)
- Next.js 15 (App Router e Route Handlers)
- SCSS semântico com tokens CSS (`_tokens.scss` e `globals.scss`)
- Zod para validação de payloads e respostas estruturadas
- Supabase (`@supabase/supabase-js`): PostgreSQL, Auth, OAuth2 Google e Row Level Security (RLS)
- Google Gemini API (`@google/genai`)
- Lucide Icons
- `node:test` + `assert/strict` (Node 22)
- pnpm

## Como executar

Pré-requisito: Node.js 22+ e pnpm (ou npm).

```bash
git clone https://github.com/maspoxajoao/RepUp.git
cd RepUp
pnpm install
pnpm dev
```

A aplicação sobe em `http://localhost:3000`.

### Modo local (sem variáveis externas)

Sem as variáveis do Supabase configuradas, o backend utiliza automaticamente o repositório local em `.data/db.json` e cria três perfis de exemplo (senha padrão `123456` para todos):

| Perfil | E-mail | Papel | Permissões |
|---|---|---|---|
| João Victor | `joao@repup.app` | `ADMIN` | Gerenciar papéis de acesso, atribuir planilhas e moderar registros públicos do feed |
| Ana Clara | `ana@repup.app` | `PERSONAL` | Montar, compartilhar e atribuir planilhas diretamente para outros perfis |
| Lucas Mendes | `lucas@repup.app` | `MEMBER` | Criar/editar próprias planilhas, copiar fichas compartilhadas, treinar e reagir no feed |

### Configuração em produção (Supabase + Google OAuth2 + Gemini + Vercel)

Copie `.env.example` para `.env.local` (ou configure as variáveis no painel da Vercel):

```text
AUTH_SECRET=chave-aleatoria-com-pelo-menos-32-caracteres
GEMINI_API_KEY=sua_chave_do_google_ai_studio
GEMINI_MODEL=gemini-2.5-flash
NEXT_PUBLIC_SUPABASE_URL=https://seu-projeto.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sua_anon_key
SUPABASE_SERVICE_ROLE_KEY=sua_service_role_key
NEXT_PUBLIC_APP_URL=https://seu-app.vercel.app
ADMIN_EMAILS=seu-email@exemplo.com
```

1. **Banco de dados (Supabase):** execute `supabase/schema.sql` no SQL Editor do projeto para criar as 5 tabelas, a view pública, as funções `SECURITY DEFINER`, as restrições de coluna e as políticas de RLS.
2. **Login com Google (OAuth2):** ative o provedor Google em **Authentication → Providers → Google** no Supabase usando o `Client ID` e `Client Secret` do Google Cloud Console, e adicione `http://localhost:3000/api/auth/google/callback` e `https://seu-app.vercel.app/api/auth/google/callback` nas **Redirect URLs**.
3. **Gemini API:** se `GEMINI_API_KEY` ficar vazia ou atingir cota, o endpoint alterna automaticamente para o gerador determinístico integrado sem interromper o uso.

## Endpoints

Todas as rotas mutáveis validam a origem da requisição (Same-Origin CSRF) e devolvem JSON padronizado.

| Método | Rota | Acesso | Descrição | Resposta |
|---|---|---|---|---|
| `POST` | `/api/auth/register` | Público | Cria conta (`MEMBER`, ou `ADMIN` no bootstrap) e abre sessão | `201 Created` |
| `POST` | `/api/auth/login` | Público | Autentica por e-mail ou `@usuário` | `200 OK` |
| `GET` | `/api/auth/google` | Público | Inicia fluxo OAuth2 PKCE com conta Google | `302 Redirect` |
| `GET` | `/api/auth/google/callback` | Público | Valida callback OAuth2, provisiona perfil e abre sessão | `302 Redirect` |
| `POST` | `/api/auth/logout` | Autenticado | Encerra a sessão atual | `200 OK` |
| `GET` / `PATCH` | `/api/auth/me` | Autenticado | Consulta ou atualiza dados do próprio perfil | `200 OK` |
| `GET` | `/api/profiles` | Autenticado | Lista perfis e ofensivas do grupo (sem biometria privada) | `200 OK` |
| `PATCH` | `/api/admin/users/{id}/role` | `ADMIN` | Altera o papel (`ADMIN`, `PERSONAL`, `MEMBER`) de um perfil | `200 OK` |
| `GET` / `POST` | `/api/plans` | Autenticado | Lista planilhas próprias/compartilhadas ou cria nova ficha | `200 OK` / `201 Created` |
| `PATCH` / `DELETE` | `/api/plans/{id}` | Dono | Edita ficha/visibilidade ou exclui a planilha | `200 OK` |
| `POST` | `/api/plans/{id}/clone` | Autenticado | Clona uma planilha visível para o próprio perfil | `201 Created` |
| `POST` | `/api/plans/{id}/assign` | `PERSONAL` / `ADMIN` | Atribui uma cópia privada da planilha para outro perfil | `201 Created` |
| `POST` | `/api/workouts/generate` | Autenticado | Gera sugestão de planilha por objetivo + biometria | `200 OK` |
| `GET` / `POST` | `/api/workouts/logs` | Autenticado | Lista histórico/ofensiva/feed ou registra treino concluído | `200 OK` / `201 Created` |
| `DELETE` | `/api/workouts/logs/{id}` | Dono ou `ADMIN` (feed) | Exclui próprio treino ou modera registro público do feed | `200 OK` |
| `POST` | `/api/workouts/logs/{id}/kudos` | Autenticado | Alterna reação em um treino público do feed | `200 OK` |

### Erros

| Situação | Resposta |
|---|---|
| Campos inválidos, JSON malformado ou data fora da janela permitida | `400 Bad Request` com `{ erro, campos }` |
| Sessão ausente/expirada, credenciais inválidas ou bloqueio CSRF | `401 Unauthorized` |
| Usuário autenticado sem o papel exigido pela operação (RBAC) | `403 Forbidden` |
| Recurso inexistente ou inacessível ao perfil atual | `404 Not Found` |
| E-mail/`@usuário` já cadastrado ou tentativa de rebaixar o último `ADMIN` | `409 Conflict` |
| Limite de requisições atingido em auth ou geração de treinos | `429 Too Many Requests` |

## Modelo de dados

Schema PostgreSQL em `supabase/schema.sql` com RLS ativada em todas as tabelas:

| Tabela / View | Papel no sistema |
|---|---|
| `profiles` | Dados do usuário, papel (`ADMIN`, `PERSONAL`, `MEMBER`), objetivo, fuso horário e biometria privada |
| `public_profiles` | View sem e-mail, peso ou altura usada para listar o grupo e o ranking de consistência |
| `workout_plans` | Planilhas com dias/exercícios em `jsonb`, origem (`manual`, `gemini`, `smart_engine`, `cloned`) e visibilidade |
| `plan_shares` | Vínculos de compartilhamento quando a visibilidade é `selected` |
| `workout_logs` | Histórico de sessões concluídas com `performed_date` (`date`), volume total, séries e flag `shared_to_feed` |
| `workout_kudos` | Reações em treinos públicos (unicidade por `log_id`, `user_id` e reação) |

## Regras de negócio

- **RBAC (controle por papéis):** o primeiro cadastro em uma base vazia (ou e-mails listados em `ADMIN_EMAILS`) recebe `ADMIN`; todo auto-cadastro comum nasce sempre como `MEMBER`. Alteração de papel só ocorre via `PATCH /api/admin/users/{id}/role`, não sendo possível rebaixar o último administrador do sistema (`409`). No Supabase, o `UPDATE` direto em `profiles.role` é revogado no nível de coluna para impedir auto-promoção via PostgREST. `ADMIN` pode moderar registros públicos do feed, mas nunca acessar ou excluir treinos privados de terceiros.
- **Ofensiva e fuso horário:** datas são tratadas como `YYYY-MM-DD` com validação real de calendário (incluindo anos bissextos). A data de referência do cliente só é aceita dentro da janela `UTC±1` em relação ao servidor; fora disso, cai no fuso IANA do perfil. Registros de treino só são aceitos para hoje ou ontem (cobrindo sessões iniciadas antes da meia-noite), impedindo forjamento de sequência retroativa ou futura. Múltiplos treinos no mesmo dia contam apenas uma vez na ofensiva.
- **IMC e segurança na prescrição:** a altura e o peso aceitam formatação decimal com vírgula ou ponto, respeitando limites (`100–250 cm` e `30–300 kg`) e as 8 faixas oficiais da OMS. Para perfis com IMC >= 35, o motor ajusta o condicionamento para alternativas de baixo impacto.
- **Resiliência na geração com Gemini:** a integração usa `gemini-2.5-flash` com fallback para `gemini-2.5-flash-lite`, timeout explícito, sanitização da entrada do usuário contra prompt injection e validação estrita do JSON retornado via Zod. Em caso de timeout, erro `429` ou resposta fora do formato esperado, o sistema gera a planilha pelo motor determinístico local sem expor erros brutos da API externa.

## Estrutura

```text
src/
├── domain/                 # Tipos, contratos e constantes de negócio
├── exceptions/             # Exceções de domínio (400/401/403/404/409/429) e handler HTTP global
├── services/               # AuthGuard (RBAC), ImcService, StreakService, GeminiPlanService e RateLimiter
├── infrastructure/
│   ├── security/           # SessionManager (scrypt assíncrono + HMAC-SHA256 + cookie HttpOnly)
│   └── repositories/       # IRepUpRepository, LocalFileRepository e SupabaseRepository
├── hooks/                  # Hooks de UX mobile (scroll lock, Escape e virada de meia-noite)
├── styles/                 # _tokens.scss e globals.scss (SCSS semântico, sem utilitários inline)
├── components/             # Telas, modais e componentes React + TypeScript
└── app/
    ├── layout.tsx          # Metadata PWA, fontes e viewport
    ├── page.tsx            # Ponto de entrada autenticado
    └── api/                # Route Handlers finos delegando para serviços e repositórios
supabase/
└── schema.sql              # Tabelas, views, funções auxiliares e políticas RLS
tests/
├── register-loader.mjs     # Loader ESM/TypeScript para node:test
└── repup.test.ts           # Suíte automatizada de regras de negócio e segurança
```

## Testes

```bash
pnpm test
pnpm typecheck
pnpm build
```

A suíte `tests/repup.test.ts` cobre:
- Cálculo de ofensiva, virada de ano, ano bissexto, múltiplos treinos no mesmo dia, rejeição de datas impossíveis/futuras e diferença entre UTC e `America/Sao_Paulo`
- Classificação de IMC nas 8 faixas da OMS e normalização numérica brasileira
- Hash `scrypt`, validação/expiração/adulteração de tokens HMAC, isolamento de perfis e provisionamento idempotente de perfil OAuth
- Regras de RBAC: bootstrap do primeiro `ADMIN`, bloqueio `403` em `requireRole`, proteção contra remoção do último administrador (`409`), atribuição direta de planilhas (`PERSONAL`) e moderação restrita a registros públicos do feed
- Integração com Gemini (parsing de JSON, coerção e truncamento), fallback em erro `429`/timeout/JSON quebrado e validação das 225 combinações do motor determinístico sem exercícios duplicados

## Desafios resolvidos e decisões técnicas

**1. Ofensiva consistente entre servidor UTC e cliente no Brasil.** Em servidores em UTC, um treino concluído às 22h no horário de Brasília já cai no dia seguinte em UTC. Resolvi validando a data informada pelo cliente dentro de `UTC±1` com fallback no fuso IANA salvo no perfil, além de bloquear datas futuras ou retroativas além de ontem.

**2. Interface única de repositório para desenvolvimento local e produção.** Separar `IRepUpRepository` em `LocalFileRepository` e `SupabaseRepository` permitiu desenvolver, rodar a suíte de testes e testar troca de perfis/papéis sem depender de banco externo, mantendo o mesmo contrato em produção.

**3. Proteção de papéis em camadas.** A checagem de RBAC não fica apenas nos botões da interface: cada rota valida o papel via `requireRole`, o repositório reforça a regra de integridade (como não deixar o sistema sem `ADMIN`) e o schema do Supabase bloqueia alteração direta da coluna `role` no banco.

**4. Previsibilidade na integração com LLM.** Modelos generativos podem devolver cercas Markdown, campos nulos ou quantidades incorretas de dias. O parser normaliza o retorno com Zod e aciona o gerador determinístico caso a resposta falhe, garantindo que a tela nunca quebre para o usuário.

## Limitações conhecidas e próximos passos

- [x] Autenticação por senha (`scrypt` + cookie `HttpOnly`) e login com Google (OAuth2 PKCE)
- [x] Controle de acesso por papéis (`ADMIN`, `PERSONAL`, `MEMBER`) no backend, SQL e interface
- [x] Montagem manual, edição, compartilhamento seletivo, clonagem e atribuição direta de planilhas
- [x] Ofensiva diária com proteção de fuso horário e virada de meia-noite
- [x] Gerador com Gemini API + fallback determinístico e classificação IMC (OMS)
- [x] PWA instalável e suíte automatizada de testes de domínio e segurança
- [ ] Testes de integração end-to-end cobrindo os Route Handlers HTTP completos
- [ ] Dia de descanso programável na ofensiva sem quebrar a sequência semanal
- [ ] Separação em grupos independentes por código de convite
- [ ] Rate limiting distribuído (Redis) para ambientes com múltiplas instâncias serverless
- [ ] Gráficos históricos de progressão de carga por exercício

## Autor

**João Victor** · [LinkedIn](https://www.linkedin.com/in/joaovictorbragasoares/)
