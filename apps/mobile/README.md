# BeVans | Aplicativo Mobile (Frontend)

[![React Native](https://img.shields.io/badge/React_Native-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://reactnative.dev/)
[![Expo](https://img.shields.io/badge/Expo-000020?style=for-the-badge&logo=expo&logoColor=white)](https://expo.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Firebase](https://img.shields.io/badge/Firebase-039BE5?style=for-the-badge&logo=Firebase&logoColor=white)](https://firebase.google.com/)
[![Mapbox](https://img.shields.io/badge/Mapbox-000000?style=for-the-badge&logo=Mapbox&logoColor=white)](https://www.mapbox.com/)


Aplicativo mobile do ecossistema **BeVans**, voltado à organização do transporte escolar e universitário. Oferece experiências específicas para **motoristas** e **passageiros**, com turmas, confirmação de presença, mapas, acompanhamento de viagens e notificações.

**Repositório:** [pethersonzada/bevans-frontend](https://github.com/pethersonzada/bevans-frontend)  
**Demais componentes:** [Backend](https://github.com/pethersonzada/bevans-backend) · [WebApp](https://github.com/pethersonzada/bevans-frontend/tree/main/apps/web) · [Agente de suporte](https://github.com/pethersonzada/bevans-agente)

## Tecnologias

- **React Native 0.86.3**, **React 19.2.3** e **TypeScript 6**.
- **Expo SDK 57** e **Expo Router**, com roteamento baseado em arquivos (`src/app`).
- **Firebase Authentication** para autenticação e integração com a API própria.
- **Mapbox** (`@rnmapbox/maps`) para mapas e navegação; `expo-location` para localização.
- **Expo Notifications**, **Expo Secure Store**, **AsyncStorage** e **NetInfo**.

> O Mapbox utiliza código nativo. Para testar os mapas, use um *development build*. O **Expo Go não oferece suporte a `@rnmapbox/maps`**.

## Funcionalidades e fluxos

### Passageiros

- Cadastro, login, recuperação de senha por e-mail e restauração de sessão Firebase sem armazenar senhas.
- Entrada em turmas por código, acompanhamento da aprovação e confirmação de presença (ida, volta, ambos ou ausência).
- Escolha de endereços de ida e volta e pontos de embarque conforme a modalidade da turma.
- Acompanhamento autorizado da van em viagem ativa e confirmação do próprio embarque/desembarque.
- Catálogo de rotas públicas, solicitações de embarque, favoritos e fluxos de excursões/convites.

### Motoristas

- Cadastro e edição guiada de turmas, com revisão do trajeto e salvamento final.
- Gestão de vínculos, vagas, solicitações e confirmações de presença por sentido.
- Coleta privada porta a porta ou por pontos definidos; planejamento de rotas públicas fixas e flexíveis.
- Início da viagem, consumo do roteiro operacional oficial, mapa Mapbox com navegação por manobras, seta orientada, GPS, velocímetro, zoom, recentralização, distância e chegada estimada.
- Recálculo da geometria ao sair da rota, preservando os pontos pendentes e a sequência oficial.
- Confirmação de embarque e desembarque, detalhes por parada, acesso ao controle de passageiros e encerramento auditado. Na ida privada, o encerramento coletivo exige confirmação; na volta, o desembarque é individual.
- Organização de excursões, convites, inscrições, roteiros e execuções.

### Experiência compartilhada

- Tema claro, escuro e automático conforme o sistema, com mapas e controles adaptados à aparência.
- Campos de senha com mostrar/ocultar, ajuste ao teclado e navegação entre campos.
- Central de notificações com avisos e solicitações, contador de não lidas, leitura individual/coletiva, atualização silenciosa e confirmação de limpeza do histórico.
- Push operacional com registro/revogação de dispositivos e preferências; tocar em aviso abre a central, sem redirecionar automaticamente para controle de viagem.
- Tratamento de falhas de rede, estados de carregamento/erro, retomada de sessão e sincronização autorizada.

**Compatibilidade:** a limpeza de avisos requer a versão do backend com `DELETE /notificacoes` e migração 025, aplicada na VM em 30/11/2026 e versionada no repositório do backend; reconfirmar o ambiente implantado. A leitura coletiva usa o contrato já versionado.

A disponibilidade de cada fluxo depende da versão do app, dos contratos do backend e da configuração do ambiente. Consulte `docs/` para escopo, validações e limitações das entregas.

## Arquitetura e integração

```text
Telas e navegação (src/app)
          |
Componentes, hooks, contextos e serviços
          |
   src/config/api.ts
          |  Firebase ID token (Bearer)
          v
       API REST BeVans
          |
  PostgreSQL / serviços do backend
```

A função `apiFetch` centraliza chamadas autenticadas, obtém o token do Firebase, tenta renová-lo após HTTP 401 e diferencia erros de rede, timeout, sessão e resposta inválida. A API precisa estar acessível pelo dispositivo físico ou emulador usado nos testes.

## Instalação e execução

### Requisitos

- Node.js 22 e npm compatíveis com as dependências do projeto.
- Android Studio/emulador Android ou aparelho configurado para um build nativo; para iOS, macOS/Xcode.
- Projeto Firebase e token Mapbox para os recursos correspondentes.

```bash
git clone https://github.com/pethersonzada/bevans-frontend.git
cd bevans-frontend/apps/mobile
npm ci
npm run start
```

Para desenvolvimento com módulos nativos:

```bash
npm run android
# ou, em ambiente macOS configurado:
npm run ios
```

O script `npm run web` inicia apenas a opção Web do Expo; o WebApp oficial Next.js está em [apps/web](../web/README.md).

## Variáveis de ambiente

Crie `.env` local e ajuste a configuração efetivamente utilizada em `src/config/config` e `src/config/firebase`:

```dotenv
EXPO_PUBLIC_APP_ENV=development
EXPO_PUBLIC_API_URL_DEVELOPMENT=http://SEU_HOST:8080
EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN=SEU_TOKEN_PUBLICO_MAPBOX
EXPO_PUBLIC_FIREBASE_API_KEY=SUA_CHAVE_PUBLICA_FIREBASE
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=SEU_DOMINIO
EXPO_PUBLIC_FIREBASE_PROJECT_ID=SEU_PROJETO
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=SEU_BUCKET
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=SEU_SENDER_ID
EXPO_PUBLIC_FIREBASE_APP_ID=SEU_APP_ID
```

`app.config.js` também considera `EXPO_PUBLIC_APP_ENV` e, quando fornecido, `GOOGLE_SERVICES_JSON` para o arquivo de serviços Android. Variáveis `EXPO_PUBLIC_*` são incorporadas à aplicação cliente: **nunca coloque nelas segredos de servidor ou credenciais administrativas**.

## Comandos do projeto

| Comando | Finalidade |
| --- | --- |
| `npm run start` | Inicia o servidor de desenvolvimento Expo. |
| `npm run android` | Executa build nativo para Android. |
| `npm run ios` | Executa build nativo para iOS. |
| `npm run web` | Inicia a versão web do Expo. |
| `npm run architecture` | Valida regras arquiteturais do repositório. |
| `npm run typecheck` | Gera tipos de rotas e executa `tsc --noEmit`. |
| `npm test` | Executa testes com `node --test`. |
| `npm run check` | Executa arquitetura, tipos e testes. |
| `npm run bundle:android` | Exporta bundle Android para verificação. |

Antes de abrir um PR, rode:

```bash
npm run check
```

## APK de homologação

Use um ambiente de homologação separado, com API, PostgreSQL e projeto Firebase próprios, e confira os valores de ambiente antes de gerar o build. Veja [ambientes mobile](docs/ambientes-mobile.md).

```bash
npm ci
npm run check
npm run bundle:android
```

O bundle JavaScript e o development build não comprovam atualização sobre a instalação real. A distribuição assinada usa o fluxo Gradle local e privado descrito no [runbook oficial](../../docs/runbook-atualizacoes.md); não disparar EAS cloud, o preview legado ou publicação por conta própria. Homologar primeiro em aparelho exclusivo de teste, com identidade original e backend isolado.

Checklist mínimo:

- Login, recuperação, cadastro, reabertura do app e logout; trocar de conta sem restaurar dados da anterior.
- Criar turma, aprovar passageiro, confirmar presença e completar ida/volta nas modalidades privadas.
- Verificar posição simultaneamente no celular do motorista e do passageiro, recálculo, GPS desligado, perda e retorno da rede.
- Confirmar embarques/desembarques, encerramento coletivo, cancelamento e histórico.
- Conferir contador, leitura coletiva, limpeza e recebimento de push em primeiro e segundo plano.
- Trocar o tema durante uma viagem, validar teclado, legibilidade dos mapas e controles em telas pequenas.
- Validar rotas públicas e excursões separadamente antes de disponibilizá-las.

O GitHub Actions executa arquitetura, TypeScript, testes e exportação Android sem credenciais. A aprovação da CI não substitui a homologação em dispositivos reais.

## Organização relevante

```text
src/
  app/                # telas e roteamento com Expo Router
  components/         # componentes reutilizáveis
  contexts/           # estado/contextos da aplicação
  hooks/              # hooks compartilhados
  services/           # lógica de integração e operações
  config/
    api.ts            # cliente HTTP autenticado
assets/                # ícones, logos e imagens
tests/                 # testes automatizados
scripts/               # verificações e geração de tipos
docs/                  # relatórios e documentação técnica
app.config.js          # configuração Expo e plugins
package.json
```

## Segurança e limites

- Regras de autorização devem ser aplicadas pelo **backend**, não apenas por telas ocultas no aplicativo.
- Use HTTPS em ambientes publicados e restrinja acesso a tokens e serviços externos.
- Funcionalidades de mapa dependem de GPS, permissões, rede e estado da viagem; atualização em tempo real não significa frequência garantida.
- Nunca publique arquivos privados de Firebase Admin, tokens secretos ou `.env` com credenciais.

## Documentação relacionada

- [Aparência mobile](docs/aparencia-mobile.md), [roteiro operacional](docs/roteiro-operacional-mapa.md), [navegação veicular e diagnóstico](docs/navegacao-veicular.md) e [conclusão de paradas](docs/conclusao-paradas-motorista.md)
- [CI e validação](docs/ci-frontend.md), [validação frontend](docs/validacao-frontend.md) e [MVP de excursões](docs/validacao-mvp-excursoes.md)
- [Documentação existente do frontend](https://github.com/pethersonzada/bevans-frontend/tree/main/docs)
- [API e contratos do backend](https://github.com/pethersonzada/bevans-backend/tree/main/docs)

**Estado da documentação:** revisada em 30/11/2026 conforme o código versionado. Os fluxos descritos não representam certificação de produção. Capturas do aplicativo serão adicionadas após disponibilização dos arquivos.

