# DESIGN.md: Bancada Visual do Controle RC Arduino

## Design Read

Reading this as: bancada de diagnóstico de hardware para desenvolvedores e montadores de controle RC em Arduino Uno, em linguagem tátil de bancada eletrônica e serigrafia de placa PCB, dial `ENERGY 2 / RHYTHM 2 / MOTION 2`.

## Dials e Alavancas

- **ENERGY 2 (Equilibrado):** visual de instrumento de medição confiável, com contraste forte entre a placa física representada e o painel de bancada, sem ruído decorativo.
- **RHYTHM 2 (Consistente com quebras deliberadas):** palco principal assimétrico dedicado à Joystick Shield, acompanhado de uma coluna de verificação de hardware e atuadores; log serial em faixa horizontal dedicada abaixo.
- **MOTION 2 (Transições de precisão em GPU):** curvas customizadas (`--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`), feedback tátil `scale(0.97)` nos botões, entrada de modais com `@starting-style` (`scale(0.96)` -> `1`), stick analógico em `translate3d`, controle segmentado deslizante, barra de progresso em `scaleX` e avisos toast interrompíveis. Sem loops infinitos e respeitando `prefers-reduced-motion: reduce`.

Alavancas aplicadas:
1. **Um único ponto focal por tela:** a representação geométrica da Joystick Shield PCB (stick analógico + botão K à esquerda, diamante A/B/C/D à direita, botões E/F no centro inferior) domina o palco principal.
2. **Contraste hierárquico:** superfície de placa em verde máscara de solda destaca os comandos físicos sobre o papel técnico da bancada.
3. **Espaço em branco estrutural:** separação clara entre controle de conexão, palco físico da placa, conferência de atuadores e log serial.
4. **Um único acento deliberado:** laranja-vermelhão sinal (`#B83D14` no claro, `#F27441` no escuro) reservado exclusivamente para a ação principal ("Conectar Arduino") e o estado ativo de botão pressionado.
5. **Motivo de identidade:** coordenadas de pinagem em serigrafia (`D2` a `D8`, `A0`, `A1`), furos de montagem nos cantos da placa e leituras numéricas em largura tabular (`font-variant-numeric: tabular-nums`).

## Paleta de Cores (Validada em WCAG AA)

Limite de paleta (R-29): neutros de bancada + 2 cores estruturais (Verde PCB e Ardósia Técnica) + 1 acento sinal.

### Modo Claro (Padrão: Bancada de Papel Técnico)

| Token | Hex | Função | Contraste verificado |
|---|---|---|---|
| `--bg` | `#F4F1EA` | Fundo principal da bancada | Base |
| `--surface` | `#FFFFFF` | Painéis de checklist, atuadores e log | Base |
| `--ink` | `#1A1D1F` | Texto principal | 15.02:1 em `--bg`, 16.94:1 em `--surface` |
| `--muted` | `#4D555B` | Rótulos secundários e legendas | 6.73:1 em `--bg`, 7.59:1 em `--surface` |
| `--border` | `#767E84` | Contornos de controles e separadores | 3.66:1 em `--bg`, 3.91:1 em `--surface` (>= 3:1) |
| `--pcb` | `#1B5435` | Placa física da Joystick Shield | Base da placa |
| `--pcb-ink` | `#F8FAF8` | Serigrafia na placa PCB | 8.46:1 em `--pcb` |
| `--slate` | `#1E4A5C` | Indicador secundário (servo, eixos, foco) | 9.59:1 em `--surface`, 8.50:1 em `--bg` |
| `--accent` | `#B83D14` | Botão principal de conexão e destaque ativo | 5.65:1 com `#FFFFFF` |
| `--cap-active` | `#F27441` | Tampa de botão físico pressionado na PCB | 3.11:1 contra `--pcb`, 6.33:1 com `#131715` |
| `--ok-text` / `--ok-bg` | `#13472B` / `#DFF2E6` | Estado conectado ou item verificado | 9.16:1 |
| `--warn-text` / `--warn-bg` | `#6E3A00` / `#FDF0D5` | Modo simulação ou alerta de rádio/failsafe | 8.20:1 |
| `--err-text` / `--err-bg` | `#8C1D18` / `#FCE4E2` | Erro de porta serial ou falha de hardware | 7.52:1 |

### Modo Escuro (Alternável via botão no cabeçalho: Bancada Noturna)

| Token | Hex | Função | Contraste verificado |
|---|---|---|---|
| `--bg` | `#131715` | Fundo principal escuro | Base |
| `--surface` | `#1C221F` | Painéis internos | Base |
| `--ink` | `#EEF2EF` | Texto principal | 16.00:1 em `--bg`, 14.32:1 em `--surface` |
| `--muted` | `#A3B0A8` | Rótulos secundários | 8.04:1 em `--bg`, 7.19:1 em `--surface` |
| `--border` | `#6D7B73` | Contornos de controles | 3.64:1 em `--surface` (>= 3:1) |
| `--pcb` | `#17452C` | Placa física da Joystick Shield | Base da placa |
| `--pcb-ink` | `#F4F8F5` | Serigrafia na placa PCB | 10.18:1 em `--pcb` |
| `--slate` | `#7DC1DB` | Indicador secundário e anel de foco | 8.11:1 em `--surface` |
| `--accent` | `#F27441` | Botão principal de conexão (texto `#131715`) | 6.33:1 |
| `--ok-text` / `--ok-bg` | `#9BE5B8` / `#153624` | Estado conectado ou item verificado | 9.02:1 |
| `--warn-text` / `--warn-bg` | `#FFD080` / `#3D2908` | Modo simulação ou alerta | 9.60:1 |
| `--err-text` / `--err-bg` | `#FFB0AA` / `#471715` | Erro de conexão ou rádio | 8.59:1 |

## Tipografia

- **Interface e títulos:** `'IBM Plex Sans', 'Segoe UI', 'Ubuntu', system-ui, sans-serif`. Escolhida pela legibilidade de manuais técnicos industriais sem depender do conjunto padrão genérico de IA e sem bloquear renderização offline na bancada.
- **Leituras de telemetria e pinagem:** `'IBM Plex Mono', 'Ubuntu Mono', ui-monospace, monospace` com `font-variant-numeric: tabular-nums`. Usada apenas para valores que mudam em alta frequência (ADC `0..1023`, máscara hex `0x00`, ângulo `90°`, pinos `D2..D8`, log serial) para evitar saltos horizontais durante o teste.
- **Escala fluida:** `clamp()` nos títulos e espaçamentos para manter proporção limpa em telas móveis, tablets e monitores largos.

## Estrutura de Layout e Responsividade

Construída em torno da única decisão que o usuário toma na tela: confirmar rapidamente se cada botão físico (A, B, C, D, E, F, K) e os dois eixos do joystick (X, Y) respondem ao comando.

Três estados reais de largura:
1. **Desktop (`>= 1040px`):** cabeçalho compacto de ações (Conectar/Desconectar, Simulação, Pinagem, Tema), grade principal assimétrica (`1.45fr 1fr`) com o palco da Joystick Shield à esquerda e a coluna de checklist + atuadores (Ponte H L298N e Servo SG90) à direita; painel de monitor serial abaixo em largura total.
2. **Tablet / Notebook compacto (`680px` a `1039px`):** palco da Joystick Shield em largura total no topo; checklist de verificação e painel de atuadores lado a lado em duas colunas abaixo; monitor serial na base.
3. **Mobile (`< 680px`):** coluna única empilhada, ações de cabeçalho com quebra limpa sem rolagem horizontal, alvos táteis com mínimo de `44x44px` e espaçamento entre botões.

## Estados Obrigatórios da Interface

- **Estado vazio (Desconectado):** exibe instrução direta de como conectar o Arduino Uno (TX ou RX) por cabo USB e iniciar a leitura a 115200 baud, com opção clara de testar o painel no Modo Simulação (identificado explicitamente como simulado).
- **Estado de carregamento (Conectando):** desabilita o botão de conexão, muda o texto para "Conectando porta serial..." e informa que aguarda resposta da placa a 115200 baud.
- **Estado de erro:** mostra mensagem específica da causa (navegador sem Web Serial, permissão negada, placa desconectada no meio do teste ou rádio nRF24 ausente no firmware) com a ação concreta de recuperação.
- **Estado ativo (TX ou RX):** identifica automaticamente qual firmware está conectado (`TX` ou `RX`), mostra a taxa real de pacotes recebidos, alerta de failsafe no RX e status de ACK no TX.

## Decisões de Design (R-31)

- **Cor:** verde PCB (`#1B5435`) remete diretamente à placa física da Joystick Shield; laranja sinal (`#B83D14`/`#F27441`) destaca imediatamente qual botão está pressionado no instante do clique.
- **Layout:** palco da placa em destaque ao lado do checklist de verificação porque o usuário olha primeiro para o botão apertado e em seguida confirma se todos os 7 botões passaram no teste.
- **Tipografia:** sans-serif industrial para leitura rápida na bancada e monospace tabular restrita a pinos e números em tempo real para impedir tremor visual nos dígitos.
- **Espaçamento:** respiro maior entre blocos funcionais (palco vs. log serial) e agrupamento compacto dentro dos controles da placa para refletir a geometria física da shield.
- **Bordas e raio:** cantos de `4px` a `8px` em painéis técnicos e botões circulares apenas nas tampas táteis da shield, preservando a distinção entre controles de interface e componentes físicos.
- **Ícones e sinais:** nenhuma decoração genérica; toda forma geométrica na placa corresponde a um componente real (stick analógico, botão tátil, parafuso de fixação, arco do servo).
- **Tema:** claro por padrão para uso em bancada iluminada com alternância completa para escuro com todas as razões de contraste validadas.
