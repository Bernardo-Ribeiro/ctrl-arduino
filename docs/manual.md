# Manual do Sistema de Controle RC (Arduino Uno + nRF24L01+)

Este manual explica como o sistema de controle remoto funciona de ponta a ponta, como ligar e alimentar os componentes com segurança, como ajustar a configuração do firmware e como validar todos os botões e eixos usando a Bancada Visual.

## 1. Como o sistema funciona

O projeto divide o controle em duas placas Arduino Uno R3 que se comunicam em 2,4 GHz via módulos nRF24L01+ (compatível com a versão PA+LNA HW-237):

```text
[Joystick Shield + Uno (TX)] --(nRF24L01+ 2.4 GHz, Canal 76)--> [Uno (RX)]
   - 7 botões (A, B, C, D, E, F, K)                                - Ponte H L298N (tração)
   - Stick analógico X (A0) e Y (A1)                               - Servo SG90 em D10 (direção)
   - Telemetria USB (115200 baud)                                  - Telemetria USB (115200 baud)
```

### Fluxo no Transmissor (TX)

O firmware em `src/tx/main.cpp` lê continuamente os sete botões digitais da Joystick Shield (configurados com `INPUT_PULLUP`, onde nível `LOW` indica botão pressionado) e os dois potenciômetros analógicos (`A0` e `A1`, com faixa de `0` a `1023`).

Para evitar leituras falsas causadas por repique mecânico dos contatos, todos os botões passam por um filtro de debounce de `25 ms`. Quando qualquer botão muda de estado, quando o stick se move mais de `12` unidades no ADC ou quando o intervalo de envio vence, o TX monta e transmite um `ControlPacket`:

- **Em movimento** (qualquer botão pressionado ou stick fora da zona morta de `±40` ao redor de `512`): envia a cada `30 ms` (~33 pacotes/s).
- **Em repouso**: envia a cada `150 ms` (~6,6 pacotes/s) para manter o link ativo e impedir que o receptor entre em failsafe.

Se o módulo nRF24L01+ não responder na inicialização (`radio.begin()` retornar `false`), o TX não trava: ele avisa pela Serial e continua lendo os botões e o joystick em modo diagnóstico USB para que você consiga testar a shield na Bancada Visual mesmo sem o rádio encaixado.

### Protocolo de Rádio (`ControlPacket`)

Definido em `include/control_packet.h`, o pacote tem 9 bytes empacotados (`__attribute__((packed))`), abaixo do limite de 32 bytes do nRF24L01+:

| Campo | Tipo | Bytes | Descrição |
|---|---|---:|---|
| `sequence` | `uint32_t` | 4 | Contador incremental de pacotes enviados |
| `buttons` | `uint8_t` | 1 | Máscara de bits (`BTN_A` bit 0 até `BTN_K` bit 6) |
| `joyX` | `uint16_t` | 2 | Leitura bruta do eixo X (`A0`: `0` a `1023`) |
| `joyY` | `uint16_t` | 2 | Leitura bruta do eixo Y (`A1`: `0` a `1023`) |

Parâmetros de enlace configurados nos dois lados:
- Canal RF: `76` (2,476 GHz, configurável via `RF24_CHANNEL`)
- Taxa de dados: `RF24_250KBPS` (prioriza alcance e estabilidade)
- CRC de hardware: `RF24_CRC_16`
- Auto-ACK habilitado com até `15` retransmissões (`setRetries(15, 15)`)
- Potência: `RF24_PA_LOW`
- Endereço de pipe: `"RF240"`

### Fluxo no Receptor (RX)

O firmware em `src/rx/main.cpp` escuta o pipe `"RF240"` e converte cada pacote recebido em comandos físicos:

1. **Tração na Ponte H L298N:** segue uma ordem fixa de prioridade entre os botões de ação:
   - `BTN_A` (D2) -> `FRENTE` (`IN1=HIGH, IN2=LOW, IN3=HIGH, IN4=LOW`)
   - `BTN_C` (D4) -> `RÉ` (`IN1=LOW, IN2=HIGH, IN3=LOW, IN4=HIGH`)
   - `BTN_D` (D5) -> `ESQUERDA` (`IN1=LOW, IN2=HIGH, IN3=HIGH, IN4=LOW`)
   - `BTN_B` (D3) -> `DIREITA` (`IN1=HIGH, IN2=LOW, IN3=LOW, IN4=HIGH`)
   - Nenhum pressionado -> `PARADO` (`ENA/ENB` e todas as entradas em `LOW`)
2. **Direção no Servo SG90 (D10):** mapeia `joyX` (`0` a `1023`) linearmente para `0°` a `180°`. Se `SERVO_INVERTED=1`, inverte o ângulo (`180 - targetAngle`). Uma banda morta de `2°` evita tremor do servo causado por ruído normal do conversor analógico.
3. **Failsafe automático:** se o RX ficar mais de `1000 ms` sem receber nenhum pacote válido do TX, ele corta imediatamente a tração (`MOTOR_STOP`) e devolve o servo de direção para o centro (`90°`).

---

## 2. Pinagem e Ligação Elétrica

O barramento SPI no Arduino Uno é fixo nos dois lados: `SCK = D13`, `MOSI = D11` e `MISO = D12`.

### Transmissor (TX: Arduino Uno + Joystick Shield)

| Componente / Sinal | Pino Arduino Uno | Observação |
|---|---|---|
| Botão A (Cima / Frente) | `D2` | `INPUT_PULLUP` (ativo em `LOW`) |
| Botão B (Direita) | `D3` | `INPUT_PULLUP` (ativo em `LOW`) |
| Botão C (Baixo / Ré) | `D4` | `INPUT_PULLUP` (ativo em `LOW`) |
| Botão D (Esquerda) | `D5` | `INPUT_PULLUP` (ativo em `LOW`) |
| Botão E (Start / lateral) | `D6` | `INPUT_PULLUP` (ativo em `LOW`) |
| Botão F (Select / lateral) | `D7` | `INPUT_PULLUP` (ativo em `LOW`) |
| Botão K (Clique do Joystick) | `D8` | `INPUT_PULLUP` (ativo em `LOW`) |
| Joystick eixo X | `A0` | `0` a `1023` (centro ~`512`) |
| Joystick eixo Y | `A1` | `0` a `1023` (centro ~`512`) |
| nRF24 `CE` | `D9` | Padrão shields Funduino/Elecfreaks |
| nRF24 `CSN` | `D10` | Padrão shields Funduino/Elecfreaks |
| nRF24 `SCK / MOSI / MISO` | `D13 / D11 / D12` | SPI compartilhado |

Antes de energizar o rádio no soquete da shield, confirme no silkscreen ou por teste de continuidade se a revisão da sua Joystick Shield usa `CE=D9` e `CSN=D10` e se o soquete fornece `3,3 V` regulados.

### Receptor (RX: Arduino Uno + nRF24L01+ + L298N + SG90)

| Componente / Sinal | Pino Arduino Uno | Observação |
|---|---|---|
| L298N `ENB` | `D2` | Habilitação motor B |
| L298N `IN4` | `D3` | Direção motor B |
| L298N `IN3` | `D4` | Direção motor B |
| L298N `IN2` | `D5` | Direção motor A |
| L298N `IN1` | `D6` | Direção motor A |
| L298N `ENA` | `D7` | Habilitação motor A |
| nRF24 `CSN` | `D8` | Diferente do TX de propósito (libera `D10` para o servo) |
| nRF24 `CE` | `D9` | Habilitação do rádio |
| Servo SG90 (sinal PWM) | `D10` | Inicializa centralizado em `90°` |
| nRF24 `SCK / MOSI / MISO` | `D13 / D11 / D12` | SPI compartilhado |

### Cuidados críticos de alimentação

- **nRF24L01+ (especialmente PA+LNA HW-237):** nunca ligue `VCC` em `5 V`. Use um regulador dedicado de `3,3 V` com corrente suficiente para picos de transmissão (o regulador interno de `3,3 V` do Arduino Uno costuma derrubar a tensão ao transmitir). Coloque um capacitor eletrolítico de `10 uF` a `47 uF` em paralelo com um cerâmico de `100 nF` entre `VCC` e `GND` bem próximo ao módulo.
- **Motores e Servo:** alimente a Ponte H L298N e o servo SG90 com fonte/bateria adequada em vez de puxar corrente dos pinos do Arduino.
- **GND comum:** interligue o `GND` do Arduino, do regulador `3,3 V` do rádio, da Ponte H L298N e da fonte do servo.

---

## 3. Como configurar o sistema

Os parâmetros principais ficam centralizados em `platformio.ini` e `include/control_packet.h`, evitando edições duplicadas nos arquivos `.cpp`.

### Trocar pinos CE/CSN, canal RF ou inversão do servo

Edite os blocos `[env:tx]` e `[env:rx]` em `platformio.ini`:

```ini
[env:tx]
build_src_filter = -<*> +<tx/main.cpp>
build_flags =
    -DRF24_CE_PIN=9
    -DRF24_CSN_PIN=10
    -DRF24_CHANNEL=76

[env:rx]
build_src_filter = -<*> +<rx/main.cpp>
lib_deps =
    ${env.lib_deps}
    arduino-libraries/Servo
build_flags =
    -DRF24_CE_PIN=9
    -DRF24_CSN_PIN=8
    -DRF24_CHANNEL=76
    -DSERVO_INVERTED=0
```

- **Canal RF (`RF24_CHANNEL`):** escolha um valor entre `0` e `125` e mantenha o mesmo número no `tx` e no `rx`. Se houver interferência forte de Wi-Fi no ambiente, canais acima de `100` (por exemplo `108`) costumam ficar fora das faixas padrão de Wi-Fi.
- **Direção do servo invertida:** troque `-DSERVO_INVERTED=0` para `-DSERVO_INVERTED=1` em `[env:rx]` e regrave o RX.
- **Pinos do rádio na shield TX:** se a sua Joystick Shield usar `CE` ou `CSN` em pinos diferentes, altere apenas `RF24_CE_PIN` e `RF24_CSN_PIN` dentro de `[env:tx]`.

### Ajustes avançados no código

- **Endereço do pipe:** `RF_PIPE_ADDRESS` em `include/control_packet.h` (deve ser uma string de 5 caracteres igual nos dois lados).
- **Potência do rádio:** `radio.setPALevel(RF24_PA_LOW)` em `src/tx/main.cpp` e `src/rx/main.cpp`. Mantenha `RF24_PA_LOW` ou `RF24_PA_MIN` em testes de bancada com as placas próximas; aumente apenas após confirmar estabilidade elétrica da fonte `3,3 V`.
- **Debounce dos botões:** `DEBOUNCE_DELAY_MS` em `src/tx/main.cpp` (padrão `25 ms`).
- **Tempo de failsafe:** `FAILSAFE_TIMEOUT_MS` em `src/rx/main.cpp` (padrão `1000 ms`).

---

## 4. Compilação e gravação (PlatformIO)

Com o PlatformIO Core (`pio`) instalado, conecte uma placa Arduino Uno por vez na porta USB.

### Compilar os dois firmwares

```bash
pio run -e tx
pio run -e rx
```

### Descobrir a porta USB da placa

```bash
pio device list
```

No Linux, o Arduino Uno geralmente aparece como `/dev/ttyACM0` ou `/dev/ttyUSB0`. Se ocorrer erro de permissão ao abrir a porta serial no Linux, adicione seu usuário ao grupo `dialout` (Debian/Ubuntu) ou `uucp` (Arch) e reinicie a sessão:

```bash
sudo usermod -aG dialout "$USER"
```

### Gravar TX e RX

```bash
pio run -e tx -t upload --upload-port /dev/ttyACM0
pio run -e rx -t upload --upload-port /dev/ttyACM1
```

Feche qualquer monitor serial ou aba da Bancada Visual conectada à porta antes de rodar o upload.

### Monitor serial pelo terminal (opcional)

```bash
pio device monitor -p /dev/ttyACM0 -b 115200
```

---

## 5. Como testar visualmente os botões (Bancada Visual)

A pasta `tools/tester/` contém uma interface web local para verificar visualmente em tempo real se cada botão (A, B, C, D, E, F, K) e os eixos X/Y do joystick estão sendo reconhecidos.

### Passo a passo para abrir a Bancada Visual e gravar o firmware

1. Inicie o servidor local com ponte serial e gravação integrada:

```bash
python3 tools/tester/serve.py
```

2. Abra `http://127.0.0.1:8080` em **qualquer navegador** (Zen Browser, Firefox, Chromium, Chrome ou Edge).
3. Conecte o Arduino Uno (TX ou RX) por cabo USB e selecione a porta detectada (ex.: `/dev/ttyACM0`).
4. Se o firmware ainda não estiver gravado na placa, clique em **Gravar Firmware**, escolha **Gravar no Controle (TX)** ou **Gravar no Receptor (RX)** e acompanhe o progresso em tempo real. Com a opção de reconexão automática marcada, a bancada abre a leitura serial logo após o envio.
5. Caso o firmware já esteja gravado, clique direto em **Conectar Arduino (USB)**.

Se você abrir a página sem `pyserial`, navegadores baseados em Chromium (Chrome, Edge, Brave) ainda podem conectar direto pela Web Serial API (a gravação pela interface requer o `serve.py` e o PlatformIO instalados localmente).

### Dois modos de teste com hardware real

- **Testar a Joystick Shield diretamente (TX na USB):** confirme todos os 7 botões (`A` a `F`, `K`) e os extremos do stick (`X` e `Y`). Funciona mesmo sem o módulo nRF24L01+ encaixado; nesse caso a bancada mostra o aviso "TX conectado em modo diagnóstico Serial (sem nRF24)".
- **Testar o sistema completo pelo rádio (RX na USB, TX ligado):** valide que cada comando apertado na shield atravessa o link 2,4 GHz e aciona a saída real da Ponte H L298N e o ângulo real do Servo SG90.

### Checklist de verificação e Modo Simulação

- O painel **Verificação de Entradas** marca automaticamente como `OK` cada um dos 7 botões e os 4 extremos do joystick (`< 200` e `> 820`) conforme são acionados, totalizando `11` entradas. Use **Reiniciar teste** para validar outra placa ou repetição.
- O **Modo Simulação** permite testar o layout, o checklist e o comportamento da Ponte H e do Servo sem nenhuma placa plugada, usando o mouse na placa virtual ou as teclas `W` (A), `D` (B), `S` (C), `A` (D), `E`, `F`, `K` e as setas direcionais.

### Formato de telemetria serial (115200 baud)

Os firmwares emitem linhas de texto legível para eventos (`[TX] ...`, `[RX] ...`) e linhas estruturadas prefixadas com `TELEM,` consumidas pela Bancada Visual:

- TX: `TELEM,TX,<seq>,<mask_hex>,<joyX>,<joyY>,<radio_ready>,<ack_ok>`
- RX ativo ou em failsafe: `TELEM,RX,<seq>,<mask_hex>,<joyX>,<joyY>,<motor>,<servo_deg>,<failsafe>`
- RX sem rádio detectado: `TELEM,RX,ERR,NO_RADIO`

---

## 6. Solução de problemas

| Sintoma | Causa provável | Ação recomendada |
|---|---|---|
| Botão não acende na Bancada Visual | Shield mal encaixada, botão com mau contato ou firmware antigo sem `TELEM` | Regrave `pio run -e tx -t upload`, verifique o encaixe nos pinos `D2` a `D8` e olhe o Monitor Serial filtrando por "Tudo (inclui TELEM)" |
| Um botão aparece sempre `ATIVO` | Curto para `GND` na shield ou pino em conflito | Desconecte o rádio temporariamente e verifique continuidade do pino correspondente (`D2..D8`) até o `GND` |
| `radio.begin() falhou` no TX ou RX | Fiação SPI invertida, `CE/CSN` incorreto ou falta de `3,3 V` estável | Confira `D11/D12/D13`, `CE/CSN` (`TX: 9/10`, `RX: 9/8`), `GND` comum e tensão `3,3 V` com capacitores |
| TX conectado, mas indica `Sem ACK do RX` | RX desligado, canal diferente, pipe diferente ou queda de tensão na transmissão | Confirme que TX e RX usam o mesmo `RF24_CHANNEL`, aproxime as placas para o primeiro teste e revise a fonte `3,3 V` |
| Servo gira para o lado oposto | Montagem mecânica invertida no chassi | Ajuste `-DSERVO_INVERTED=1` em `[env:rx]` no `platformio.ini` e regrave o RX |
| Navegador diz "Conexão indisponível" | Página aberta sem `serve.py` em navegador sem Web Serial | Execute `python3 tools/tester/serve.py` e acesse `http://127.0.0.1:8080` (a ponte serial local funciona no Zen, Firefox, Chrome e Edge) |
| Erro ao abrir porta serial no navegador | Monitor do PlatformIO ainda aberto ou falta de permissão no Linux | Feche o `pio device monitor` e verifique se o usuário pertence ao grupo `dialout` |
