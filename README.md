# Controle RC Arduino (Joystick Shield + nRF24L01+)

Sistema de controle remoto sem fio entre dois Arduino Uno R3 com módulos nRF24L01+ (2,4 GHz), Joystick Shield no transmissor, Ponte H L298N e Servo SG90 no receptor, acompanhado de uma Bancada Visual local para testar em tempo real o reconhecimento dos botões e do joystick.

## Estrutura do repositório

```text
ctrl-arduino/
├── include/
│   └── control_packet.h   # Protocolo compartilhado (ControlPacket, máscara de botões, canal/pipe)
├── src/
│   ├── tx/main.cpp        # Firmware do transmissor (Joystick Shield + nRF24L01+ + telemetria Serial)
│   └── rx/main.cpp        # Firmware do receptor (nRF24L01+ + Ponte H L298N + Servo SG90 + failsafe)
├── tools/
│   └── tester/            # Bancada Visual web (Web Serial API + Modo Simulação)
│       ├── index.html
│       ├── styles.css
│       ├── app.js
│       └── serve.py
├── docs/
│   └── manual.md          # Manual completo de funcionamento, pinagem, configuração e testes
├── DESIGN.md              # Direção visual, paleta validada em WCAG AA e decisões de interface
└── platformio.ini         # Ambientes PlatformIO (tx e rx) e flags de configuração
```

## Início rápido

### 1. Compilar e gravar os firmwares

```bash
pio run -e tx
pio run -e rx

# Grave uma placa por vez (ajuste a porta conforme pio device list)
pio run -e tx -t upload --upload-port /dev/ttyACM0
pio run -e rx -t upload --upload-port /dev/ttyACM1
```

### 2. Abrir a Bancada Visual de teste de botões

```bash
python3 tools/tester/serve.py
```

Acesse `http://127.0.0.1:8080` no seu navegador (funciona em Zen Browser, Firefox, Chromium, Chrome e Edge). Pela própria interface você pode:

- Clicar em **Gravar Firmware** para subir o código do **Controle (TX)** ou do **Receptor (RX)** direto para a porta USB detectada.
- Clicar em **Conectar Arduino (USB)** (115200 baud) para testar visualmente todos os botões e o joystick em tempo real.
- Usar o **Modo Simulação** sem nenhuma placa conectada.

## Documentação

- [Manual completo de funcionamento e configuração](docs/manual.md)
- [Especificação de design da Bancada Visual](DESIGN.md)
- [Código da Bancada Visual](tools/tester/index.html)
