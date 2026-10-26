# Teste RF24 entre dois Arduino Uno

Projeto de teste de enlace entre dois Arduino Uno R3 com módulos nRF24L01+ PA+LNA HW-237. O firmware TX envia um pacote a cada segundo; o firmware RX valida o checksum e monitora a sequência. O joystick, os botões, o display Nokia 5110 e quaisquer atuadores não são usados.

## Ambientes PlatformIO

O projeto possui dois ambientes independentes, ambos com `atmelavr`, `uno`, framework Arduino, biblioteca `nrf24/RF24` e monitor serial em 115200 baud:

- `tx`: código em `src/tx/main.cpp`.
- `rx`: código em `src/rx/main.cpp`.

O `src/main.cpp` original permanece no projeto, mas os filtros de cada ambiente compilam somente o firmware correspondente.

## Pinos

SPI no Arduino Uno é compartilhado: SCK=D13, MOSI=D11 e MISO=D12.

| Sinal | TX: soquete da shield | RX: fios jumper |
|---|---:|---:|
| CE | D9* | D9 |
| CSN | D10* | D8 |
| SCK | D13 | D13 |
| MOSI | D11 | D11 |
| MISO | D12 | D12 |
| IRQ | — | Não conectado |
| GND | GND | GND |
| VCC | Conferir a alimentação do soquete | 3,3 V regulados |

**Atenção à shield:** D9/CE e D10/CSN são os sinais indicados na documentação de shields compatíveis com o layout Funduino/Elecfreaks (por exemplo, [documentação da Elecrow](https://elecrow.com/wiki/joystick-shield.html)). A marca e a revisão da shield deste projeto não foram identificadas, portanto essa pinagem ainda precisa ser confirmada no silk, esquema ou continuidade elétrica da placa antes do teste. O ambiente `tx` usa esses valores iniciais. Se o exemplar tiver outros pinos CE/CSN, ajuste `build_flags` de `env:tx` em `platformio.ini`. Não altere a ligação do RX para igualar CSN ao TX: o RX está configurado para CE=D9 e CSN=D8.

## Alimentação do rádio

- **Nunca ligue VCC do HW-237 diretamente a 5 V.**
- Use uma fonte/regulador de 3,3 V estável com capacidade de corrente compatível com o módulo PA+LNA. O regulador de 3,3 V da placa Uno ou da shield pode não suportar os picos do transmissor; confirme o circuito da shield antes de alimentar o módulo pelo soquete.
- Una o GND da fonte externa ao GND do Arduino correspondente.
- Instale desacoplamento próximo ao módulo, entre VCC e GND (por exemplo, capacitor eletrolítico de 10–47 µF em paralelo com 100 nF cerâmico), respeitando polaridade e tensão nominal.

## Compilar e gravar

Instale o PlatformIO Core (`pio`) e conecte uma placa por vez. No diretório do projeto:

```bash
pio run -e tx
pio run -e rx
pio run -e tx -t upload
pio run -e rx -t upload
```

Se houver mais de uma placa conectada, selecione a porta explicitamente:

```bash
pio run -e tx -t upload --upload-port /dev/ttyACM0
pio run -e rx -t upload --upload-port /dev/ttyACM1
```

No Linux, liste as portas detectadas com:

```bash
pio device list
```

Em muitas distribuições, os Uno aparecem como `/dev/ttyACM*` ou `/dev/ttyUSB*`. A porta depende da conexão e do conversor USB-serial; confirme pela lista em vez de presumir o nome. Se necessário, conceda acesso serial ao usuário conforme a configuração da distribuição (grupo `dialout` em várias distribuições Debian/Ubuntu).

Abra um monitor para cada placa em terminais separados:

```bash
pio device monitor -p /dev/ttyACM0 -b 115200
pio device monitor -p /dev/ttyACM1 -b 115200
```

Substitua os caminhos pelas portas da TX e RX. Feche o monitor antes de gravar uma placa pela mesma porta.

## Configuração e interpretação

Os dois lados usam canal 76, taxa `RF24_250KBPS`, CRC de rádio de 16 bits, auto-acknowledgment habilitado, até 15 retransmissões com intervalo configurado, potência `RF24_PA_LOW`, payload fixo de 12 bytes e o mesmo endereço de pipe (`RF240`). A confirmação é o ACK automático do Enhanced ShockBurst do nRF24L01. Não existe resposta manual de aplicação neste teste.

O TX envia número sequencial, timestamp local de `micros()` e checksum. `ACK recebido` indica que `radio.write()` recebeu a confirmação automática. A duração reportada mede a chamada `radio.write()` (incluindo ACK/retransmissões), não é uma medição isolada do tempo de ida do pacote. Sucesso/falha e percentual são acumulados desde o início; o resumo aparece a cada dez tentativas.

O RX registra pacotes válidos, checksum inválido, diferenças na sequência e avisos se ficar cinco segundos sem receber. Uma lacuna é registrada como possível perda ou chegada fora de ordem; não prova que um pacote foi definitivamente perdido. O CRC de rádio pode descartar quadros corrompidos antes que o firmware RX os leia. O checksum da aplicação é uma verificação adicional dos campos recebidos.

`radio.begin()` falho interrompe o firmware após uma mensagem de diagnóstico. Ambos imprimem também os detalhes de configuração do rádio no início. Compare os valores mostrados nos dois monitores se o enlace não funcionar.

## Solução de problemas

1. Confirme primeiro a pinagem CE/CSN real da shield TX e confira continuidade de SCK/MOSI/MISO/GND. No RX, mantenha CSN em D8 conforme a ligação direta descrita.
2. Verifique a orientação do módulo e a alimentação de 3,3 V no próprio conector do rádio durante transmissão. Não use 5 V no VCC do módulo.
3. Use fonte com corrente suficiente, GND comum e capacitores próximos ao HW-237. Cabos de alimentação longos ou finos podem causar quedas de tensão.
4. Confirme que ambas as placas estão executando os ambientes corretos, no canal 76, e que cada monitor está em 115200 baud.
5. Se `radio.begin()` falhar, revise CE, CSN, SPI e alimentação. Se o rádio inicializar mas o TX não receber ACK, revise o endereço, canal, taxa de dados, alimentação e pinagem dos dois lados.
6. Para diagnóstico inicial, aproxime os rádios e mantenha antenas corretamente instaladas; depois teste a distância pretendida. Evite alterar potência enquanto valida primeiro a instalação elétrica.

## Limites da validação

A compilação confirma compatibilidade do firmware com a configuração PlatformIO, mas não comprova comunicação sem fio nem valida a pinagem física, a alimentação ou a revisão da shield. O teste final exige os dois Arduinos e rádios reais conectados.
