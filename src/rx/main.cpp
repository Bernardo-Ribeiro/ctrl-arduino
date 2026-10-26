#include <Arduino.h>
#include <RF24.h>
#include <printf.h>
#include <Servo.h>
#include "control_packet.h"

// Pino do Servo Motor SG90
const uint8_t PIN_SERVO = 10;
Servo steeringServo;
const bool INVERT_SERVO = false; // Se a direção ficar invertida, mude para true
int currentServoAngle = 90;
int lastReportedAngle = 90;

// Pinos de controle da Ponte H L298N
const uint8_t PIN_ENA = 7;
const uint8_t PIN_IN1 = 6;
const uint8_t PIN_IN2 = 5;
const uint8_t PIN_IN3 = 4;
const uint8_t PIN_IN4 = 3;
const uint8_t PIN_ENB = 2;

// Pinos do modulo NRF24 (Arduino Uno)
#ifndef RF24_CE_PIN
#define RF24_CE_PIN 9
#endif
#ifndef RF24_CSN_PIN
#define RF24_CSN_PIN 8
#endif

RF24 radio(RF24_CE_PIN, RF24_CSN_PIN);

const uint8_t RF_CHANNEL = 76;
const uint8_t ADDRESS[6] = "RF240";

uint8_t lastButtons = 0;
bool firstPacket = true;
uint32_t packetsReceived = 0;
uint32_t lastPacketTime = 0;
const uint32_t FAILSAFE_TIMEOUT_MS = 1000;

enum MotorState {
    MOTOR_STOP,
    MOTOR_FORWARD,
    MOTOR_BACKWARD,
    MOTOR_LEFT,
    MOTOR_RIGHT
};

MotorState currentMotorState = MOTOR_STOP;

void setMotors(MotorState state) {
    if (state == currentMotorState) return;
    currentMotorState = state;

    switch (state) {
        case MOTOR_FORWARD:
            Serial.println(F("[MOTOR] >>> FRENTE (Ativo) <<<"));
            digitalWrite(PIN_ENA, HIGH);
            digitalWrite(PIN_IN1, HIGH);
            digitalWrite(PIN_IN2, LOW);
            digitalWrite(PIN_ENB, HIGH);
            digitalWrite(PIN_IN3, HIGH);
            digitalWrite(PIN_IN4, LOW);
            break;

        case MOTOR_BACKWARD:
            Serial.println(F("[MOTOR] >>> TRAS / RE (Ativo) <<<"));
            digitalWrite(PIN_ENA, HIGH);
            digitalWrite(PIN_IN1, LOW);
            digitalWrite(PIN_IN2, HIGH);
            digitalWrite(PIN_ENB, HIGH);
            digitalWrite(PIN_IN3, LOW);
            digitalWrite(PIN_IN4, HIGH);
            break;

        case MOTOR_LEFT:
            Serial.println(F("[MOTOR] >>> ESQUERDA (Ativo) <<<"));
            digitalWrite(PIN_ENA, HIGH);
            digitalWrite(PIN_IN1, LOW);
            digitalWrite(PIN_IN2, HIGH);
            digitalWrite(PIN_ENB, HIGH);
            digitalWrite(PIN_IN3, HIGH);
            digitalWrite(PIN_IN4, LOW);
            break;

        case MOTOR_RIGHT:
            Serial.println(F("[MOTOR] >>> DIREITA (Ativo) <<<"));
            digitalWrite(PIN_ENA, HIGH);
            digitalWrite(PIN_IN1, HIGH);
            digitalWrite(PIN_IN2, LOW);
            digitalWrite(PIN_ENB, HIGH);
            digitalWrite(PIN_IN3, LOW);
            digitalWrite(PIN_IN4, HIGH);
            break;

        case MOTOR_STOP:
        default:
            Serial.println(F("[MOTOR] --- PARADO ---"));
            digitalWrite(PIN_ENA, LOW);
            digitalWrite(PIN_IN1, LOW);
            digitalWrite(PIN_IN2, LOW);
            digitalWrite(PIN_ENB, LOW);
            digitalWrite(PIN_IN3, LOW);
            digitalWrite(PIN_IN4, LOW);
            break;
    }
}

void updateMotors(uint8_t buttons) {
    if (buttons & BTN_A) {
        setMotors(MOTOR_FORWARD);
    } else if (buttons & BTN_C) {
        setMotors(MOTOR_BACKWARD);
    } else if (buttons & BTN_D) {
        setMotors(MOTOR_LEFT);
    } else if (buttons & BTN_B) {
        setMotors(MOTOR_RIGHT);
    } else {
        setMotors(MOTOR_STOP);
    }
}

void updateServo(uint16_t joyX) {
    // Mapeia 0..1023 para 0..180 graus
    int targetAngle = map(joyX, 0, 1023, 0, 180);
    targetAngle = constrain(targetAngle, 0, 180);

    if (INVERT_SERVO) {
        targetAngle = 180 - targetAngle;
    }

    // Só atualiza se mudar pelo menos 2 graus (filtro de tremor/ruído)
    if (abs(targetAngle - currentServoAngle) >= 2) {
        steeringServo.write(targetAngle);
        currentServoAngle = targetAngle;

        // Imprime no console se mudar significativamente (> 8 graus)
        if (abs(targetAngle - lastReportedAngle) >= 10) {
            Serial.print(F("[SERVO D10] Angulo: "));
            Serial.print(targetAngle);
            Serial.println(F(" graus"));
            lastReportedAngle = targetAngle;
        }
    }
}

void printButtonChanges(uint8_t current, uint8_t previous) {
    uint8_t pressed = current & (~previous);
    uint8_t released = (~current) & previous;

    if (pressed & BTN_A) Serial.println(F("[RX] >>> BOTAO A (CIMA) - TRACAO FRENTE"));
    if (pressed & BTN_C) Serial.println(F("[RX] >>> BOTAO C (BAIXO) - TRACAO RE"));
    if (pressed & BTN_B) Serial.println(F("[RX] >>> BOTAO B (DIREITA)"));
    if (pressed & BTN_D) Serial.println(F("[RX] >>> BOTAO D (ESQUERDA)"));
    if (pressed & BTN_K) Serial.println(F("[RX] >>> CLIQUE JOYSTICK"));

    if (released & BTN_A) Serial.println(F("[RX] --- Botao A Solto ---"));
    if (released & BTN_C) Serial.println(F("[RX] --- Botao C Solto ---"));
    if (released & BTN_B) Serial.println(F("[RX] --- Botao B Solto ---"));
    if (released & BTN_D) Serial.println(F("[RX] --- Botao D Solto ---"));
}

void setup() {
    Serial.begin(115200);
    while (!Serial) { ; }
    printf_begin();

    // Inicializa a Ponte H L298N
    pinMode(PIN_ENA, OUTPUT);
    pinMode(PIN_IN1, OUTPUT);
    pinMode(PIN_IN2, OUTPUT);
    pinMode(PIN_IN3, OUTPUT);
    pinMode(PIN_IN4, OUTPUT);
    pinMode(PIN_ENB, OUTPUT);
    setMotors(MOTOR_STOP);

    // Inicializa o Servo Motor SG90 no pino D10
    steeringServo.attach(PIN_SERVO);
    steeringServo.write(90); // Centraliza em 90 graus
    currentServoAngle = 90;
    lastReportedAngle = 90;

    Serial.println(F("========================================"));
    Serial.println(F(" RX: NRF24 + PONTE H L298N + SERVO SG90 "));
    Serial.println(F("========================================"));
    Serial.println(F("[RX] Servo conectado no pino D10 (Centralizado em 90 graus)."));
    Serial.println(F("[RX] Pinos L298N: ENA=7 IN1=6 IN2=5 IN3=4 IN4=3 ENB=2"));

    if (!radio.begin()) {
        Serial.println(F("[RX] ERRO: radio.begin() falhou!"));
        while (true) { delay(1000); }
    }

    radio.setChannel(RF_CHANNEL);
    radio.setDataRate(RF24_250KBPS);
    radio.setCRCLength(RF24_CRC_16);
    radio.setAutoAck(true);
    radio.setRetries(15, 15);
    radio.setPALevel(RF24_PA_LOW);
    radio.setPayloadSize(sizeof(ControlPacket));
    radio.openReadingPipe(1, ADDRESS);
    radio.startListening();

    Serial.println(F("[RX] Radio pronto."));
    Serial.println(F("[RX] Controle: Joystick X = Esterco Servo | Botoes A/C = Tracao N20"));
}

void loop() {
    while (radio.available()) {
        ControlPacket packet;
        radio.read(&packet, sizeof(packet));
        lastPacketTime = millis();
        ++packetsReceived;

        if (firstPacket) {
            lastButtons = packet.buttons;
            firstPacket = false;
            Serial.println(F("[RX] Conexao com controle estabelecida!"));
            continue;
        }

        if (packet.buttons != lastButtons) {
            printButtonChanges(packet.buttons, lastButtons);
            lastButtons = packet.buttons;
        }

        updateMotors(packet.buttons);
        updateServo(packet.joyX);
    }

    // Failsafe: se ficar mais de 1s sem receber pacote do controle
    if (lastPacketTime > 0 && (millis() - lastPacketTime > FAILSAFE_TIMEOUT_MS)) {
        if (currentMotorState != MOTOR_STOP) {
            Serial.println(F("[RX] AVISO: Perda de sinal! Cortando tracao."));
            setMotors(MOTOR_STOP);
        }
        if (currentServoAngle != 90) {
            steeringServo.write(90); // Volta o volante ao centro
            currentServoAngle = 90;
        }
    }
}
