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

// Pinos da Joystick Shield (Arduino Uno)
const uint8_t PIN_BTN_A = 2; // Cima / Azul
const uint8_t PIN_BTN_B = 3; // Direita / Vermelho
const uint8_t PIN_BTN_C = 4; // Baixo / Amarelo
const uint8_t PIN_BTN_D = 5; // Esquerda / Verde
const uint8_t PIN_BTN_E = 6; // Botao E
const uint8_t PIN_BTN_F = 7; // Botao F
const uint8_t PIN_BTN_K = 8; // Clique do Joystick
const uint8_t PIN_JOY_X = A0;
const uint8_t PIN_JOY_Y = A1;

RF24 radio(RF24_CE_PIN, RF24_CSN_PIN);

const uint8_t RF_CHANNEL = 76;
const uint8_t ADDRESS[6] = "RF240";

uint32_t sequenceNumber = 0;
uint8_t lastButtonState = 0;
uint32_t lastSendTime = 0;
uint16_t lastSentJoyX = 512;

// Filtro de Debounce para os botoes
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
    if (pressed & BTN_C) Serial.println(F("[TX] Botao C (D4) -> TRACAO RE"));
    if (pressed & BTN_B) Serial.println(F("[TX] Botao B (D3) PRESSIONADO"));
    if (pressed & BTN_D) Serial.println(F("[TX] Botao D (D5) PRESSIONADO"));
    if (pressed & BTN_K) Serial.println(F("[TX] Clique Joystick (D8) PRESSIONADO"));

    if (released & BTN_A) Serial.println(F("[TX] Botao A (D2) -> PARAR"));
    if (released & BTN_C) Serial.println(F("[TX] Botao C (D4) -> PARAR"));
    if (released & BTN_B) Serial.println(F("[TX] Botao B (D3) LIBERADO"));
    if (released & BTN_D) Serial.println(F("[TX] Botao D (D5) LIBERADO"));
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

    Serial.println(F("========================================"));
    Serial.println(F(" TX: CONTROLE RC (JOYSTICK X + BOTOES)  "));
    Serial.println(F("========================================"));

    if (!radio.begin()) {
        Serial.println(F("[TX] ERRO: radio.begin() falhou!"));
        while (true) { delay(1000); }
    }

    radio.setChannel(RF_CHANNEL);
    radio.setDataRate(RF24_250KBPS);
    radio.setCRCLength(RF24_CRC_16);
    radio.setAutoAck(true);
    radio.setRetries(15, 15);
    radio.setPALevel(RF24_PA_LOW);
    radio.setPayloadSize(sizeof(ControlPacket));
    radio.openWritingPipe(ADDRESS);
    radio.stopListening();

    lastRawButtons = readButtonsRaw();
    debouncedButtons = lastRawButtons;
    lastButtonState = debouncedButtons;
    lastSentJoyX = analogRead(PIN_JOY_X);

    Serial.println(F("[TX] Radio pronto. Mova o Joystick X para estercar o Servo!"));
}

void loop() {
    uint8_t currentButtons = getDebouncedButtons();
    uint16_t currentJoyX = analogRead(PIN_JOY_X);
    uint16_t currentJoyY = analogRead(PIN_JOY_Y);
    uint32_t now = millis();

    bool buttonsChanged = (currentButtons != lastButtonState);
    bool joyMoved = (abs((int)currentJoyX - (int)lastSentJoyX) > 12);
    
    // Intervalo de envio:
    // Se estiver acelerando ou movendo a direção: 30ms (~33 pacotes/segundo) para máxima fluidez
    // Se estiver parado: 150ms apenas para manter o link vivo
    bool isMoving = (currentButtons != 0) || (abs((int)currentJoyX - 512) > 40);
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

        radio.write(&packet, sizeof(packet));
        lastSendTime = now;
        lastSentJoyX = currentJoyX;
    }

    delay(5);
}
