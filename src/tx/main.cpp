#include <Arduino.h>
#include <RF24.h>
#include <printf.h>
#include "control_packet.h"

#ifndef RF24_CE_PIN
#define RF24_CE_PIN 9
#endif
#ifndef RF24_CSN_PIN
#define RF24_CSN_PIN 10
#endif

const uint8_t PIN_BTN_A = 2;
const uint8_t PIN_BTN_B = 3;
const uint8_t PIN_BTN_C = 4;
const uint8_t PIN_BTN_D = 5;
const uint8_t PIN_BTN_E = 6;
const uint8_t PIN_BTN_F = 7;
const uint8_t PIN_BTN_K = 8;
const uint8_t PIN_JOY_X = A0;
const uint8_t PIN_JOY_Y = A1;

RF24 radio(RF24_CE_PIN, RF24_CSN_PIN);

bool radioReady = false;
uint32_t sequenceNumber = 0;
uint8_t lastButtonState = 0;
uint32_t lastSendTime = 0;
uint16_t lastSentJoyX = 512;
uint16_t lastSentJoyY = 512;

uint8_t debouncedButtons = 0;
uint8_t lastRawButtons = 0;
uint32_t lastDebounceTime = 0;
const uint32_t DEBOUNCE_DELAY_MS = 25;

uint8_t readButtonsRaw() {
    uint8_t mask = 0;
    if (digitalRead(PIN_BTN_A) == LOW) mask |= BTN_A;
    if (digitalRead(PIN_BTN_B) == LOW) mask |= BTN_B;
    if (digitalRead(PIN_BTN_C) == LOW) mask |= BTN_C;
    if (digitalRead(PIN_BTN_D) == LOW) mask |= BTN_D;
    if (digitalRead(PIN_BTN_E) == LOW) mask |= BTN_E;
    if (digitalRead(PIN_BTN_F) == LOW) mask |= BTN_F;
    if (digitalRead(PIN_BTN_K) == LOW) mask |= BTN_K;
    return mask;
}

uint8_t getDebouncedButtons() {
    uint8_t raw = readButtonsRaw();
    if (raw != lastRawButtons) {
        lastDebounceTime = millis();
        lastRawButtons = raw;
    }
    if ((millis() - lastDebounceTime) >= DEBOUNCE_DELAY_MS) {
        debouncedButtons = raw;
    }
    return debouncedButtons;
}

void printButtonEvents(uint8_t current, uint8_t previous) {
    uint8_t pressed = current & (~previous);
    uint8_t released = (~current) & previous;

    if (pressed & BTN_A) Serial.println(F("[TX] Botao A (D2) -> TRACAO FRENTE"));
    if (pressed & BTN_B) Serial.println(F("[TX] Botao B (D3) -> DIREITA"));
    if (pressed & BTN_C) Serial.println(F("[TX] Botao C (D4) -> TRACAO RE"));
    if (pressed & BTN_D) Serial.println(F("[TX] Botao D (D5) -> ESQUERDA"));
    if (pressed & BTN_E) Serial.println(F("[TX] Botao E (D6) PRESSIONADO"));
    if (pressed & BTN_F) Serial.println(F("[TX] Botao F (D7) PRESSIONADO"));
    if (pressed & BTN_K) Serial.println(F("[TX] Clique Joystick K (D8) PRESSIONADO"));

    if (released & BTN_A) Serial.println(F("[TX] Botao A (D2) LIBERADO"));
    if (released & BTN_B) Serial.println(F("[TX] Botao B (D3) LIBERADO"));
    if (released & BTN_C) Serial.println(F("[TX] Botao C (D4) LIBERADO"));
    if (released & BTN_D) Serial.println(F("[TX] Botao D (D5) LIBERADO"));
    if (released & BTN_E) Serial.println(F("[TX] Botao E (D6) LIBERADO"));
    if (released & BTN_F) Serial.println(F("[TX] Botao F (D7) LIBERADO"));
    if (released & BTN_K) Serial.println(F("[TX] Clique Joystick K (D8) LIBERADO"));
}

// Formato lido pelo testador visual: TELEM,TX,<seq>,<mask_hex>,<joyX>,<joyY>,<radio_ready>,<ack_ok>
void emitTelemetry(const ControlPacket& packet, bool ackOk) {
    Serial.print(F("TELEM,TX,"));
    Serial.print(packet.sequence);
    Serial.print(',');
    if (packet.buttons < 0x10) {
        Serial.print('0');
    }
    Serial.print(packet.buttons, HEX);
    Serial.print(',');
    Serial.print(packet.joyX);
    Serial.print(',');
    Serial.print(packet.joyY);
    Serial.print(',');
    Serial.print(radioReady ? 1 : 0);
    Serial.print(',');
    Serial.println(ackOk ? 1 : 0);
}

void setup() {
    Serial.begin(115200);
    while (!Serial) { ; }
    printf_begin();

    pinMode(PIN_BTN_A, INPUT_PULLUP);
    pinMode(PIN_BTN_B, INPUT_PULLUP);
    pinMode(PIN_BTN_C, INPUT_PULLUP);
    pinMode(PIN_BTN_D, INPUT_PULLUP);
    pinMode(PIN_BTN_E, INPUT_PULLUP);
    pinMode(PIN_BTN_F, INPUT_PULLUP);
    pinMode(PIN_BTN_K, INPUT_PULLUP);

    Serial.println(F("[TX] Controle RC (Joystick Shield + nRF24L01+)"));

    // Se o modulo RF estiver desconectado, mantem a leitura dos botoes via Serial para diagnostico.
    radioReady = radio.begin();
    if (!radioReady) {
        Serial.println(F("[TX] AVISO: radio.begin() falhou. Operando em modo diagnostico Serial (sem RF)."));
    } else {
        radio.setChannel(RF_DEFAULT_CHANNEL);
        radio.setDataRate(RF24_250KBPS);
        radio.setCRCLength(RF24_CRC_16);
        radio.setAutoAck(true);
        radio.setRetries(15, 15);
        radio.setPALevel(RF24_PA_LOW);
        radio.setPayloadSize(sizeof(ControlPacket));
        radio.openWritingPipe(RF_PIPE_ADDRESS);
        radio.stopListening();
        Serial.println(F("[TX] Radio pronto. Canal 76, 250 kbps, PA_LOW."));
    }

    lastRawButtons = readButtonsRaw();
    debouncedButtons = lastRawButtons;
    lastButtonState = debouncedButtons;
    lastSentJoyX = analogRead(PIN_JOY_X);
    lastSentJoyY = analogRead(PIN_JOY_Y);
}

void loop() {
    uint8_t currentButtons = getDebouncedButtons();
    uint16_t currentJoyX = analogRead(PIN_JOY_X);
    uint16_t currentJoyY = analogRead(PIN_JOY_Y);
    uint32_t now = millis();

    bool buttonsChanged = (currentButtons != lastButtonState);
    bool joyMoved = (abs((int)currentJoyX - (int)lastSentJoyX) > 12) ||
                    (abs((int)currentJoyY - (int)lastSentJoyY) > 12);

    // 30 ms em movimento para resposta fluida; 150 ms em repouso como heartbeat do link.
    bool isMoving = (currentButtons != 0) ||
                    (abs((int)currentJoyX - 512) > 40) ||
                    (abs((int)currentJoyY - 512) > 40);
    uint32_t sendInterval = isMoving ? 30 : 150;
    bool sendDue = (now - lastSendTime >= sendInterval);

    if (buttonsChanged || joyMoved || sendDue) {
        if (buttonsChanged) {
            printButtonEvents(currentButtons, lastButtonState);
            lastButtonState = currentButtons;
        }

        ControlPacket packet;
        packet.sequence = ++sequenceNumber;
        packet.buttons = currentButtons;
        packet.joyX = currentJoyX;
        packet.joyY = currentJoyY;

        bool ackOk = false;
        if (radioReady) {
            ackOk = radio.write(&packet, sizeof(packet));
        }

        emitTelemetry(packet, ackOk);
        lastSendTime = now;
        lastSentJoyX = currentJoyX;
        lastSentJoyY = currentJoyY;
    }

    delay(5);
}
