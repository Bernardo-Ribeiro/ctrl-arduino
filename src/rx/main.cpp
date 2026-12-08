#include <Arduino.h>
#include <RF24.h>
#include <printf.h>
#include <Servo.h>
#include "control_packet.h"

const uint8_t PIN_SERVO = 10;
Servo steeringServo;

#ifndef SERVO_INVERTED
#define SERVO_INVERTED 0
#endif
const bool INVERT_SERVO = (SERVO_INVERTED != 0);

int currentServoAngle = 90;
int lastReportedAngle = 90;

const uint8_t PIN_ENA = 7;
const uint8_t PIN_IN1 = 6;
const uint8_t PIN_IN2 = 5;
const uint8_t PIN_IN3 = 4;
const uint8_t PIN_IN4 = 3;
const uint8_t PIN_ENB = 2;

#ifndef RF24_CE_PIN
#define RF24_CE_PIN 9
#endif
#ifndef RF24_CSN_PIN
#define RF24_CSN_PIN 8
#endif

RF24 radio(RF24_CE_PIN, RF24_CSN_PIN);

uint8_t lastButtons = 0;
bool firstPacket = true;
bool failsafeActive = false;
uint32_t packetsReceived = 0;
uint32_t lastPacketTime = 0;
uint32_t lastTelemetryTime = 0;
uint32_t lastSequence = 0;
uint16_t lastJoyX = 512;
uint16_t lastJoyY = 512;

const uint32_t FAILSAFE_TIMEOUT_MS = 1000;
const uint32_t TELEMETRY_INTERVAL_MS = 50;
const uint32_t IDLE_HEARTBEAT_MS = 500;

enum MotorState {
    MOTOR_STOP,
    MOTOR_FORWARD,
    MOTOR_BACKWARD,
    MOTOR_LEFT,
    MOTOR_RIGHT
};

MotorState currentMotorState = MOTOR_STOP;

const __FlashStringHelper* motorStateCode(MotorState state) {
    switch (state) {
        case MOTOR_FORWARD:  return F("FWD");
        case MOTOR_BACKWARD: return F("REV");
        case MOTOR_LEFT:     return F("LEFT");
        case MOTOR_RIGHT:    return F("RIGHT");
        case MOTOR_STOP:
        default:             return F("STOP");
    }
}

void setMotors(MotorState state) {
    if (state == currentMotorState) return;
    currentMotorState = state;

    switch (state) {
        case MOTOR_FORWARD:
            Serial.println(F("[MOTOR] FRENTE"));
            digitalWrite(PIN_ENA, HIGH);
            digitalWrite(PIN_IN1, HIGH);
            digitalWrite(PIN_IN2, LOW);
            digitalWrite(PIN_ENB, HIGH);
            digitalWrite(PIN_IN3, HIGH);
            digitalWrite(PIN_IN4, LOW);
            break;

        case MOTOR_BACKWARD:
            Serial.println(F("[MOTOR] RE"));
            digitalWrite(PIN_ENA, HIGH);
            digitalWrite(PIN_IN1, LOW);
            digitalWrite(PIN_IN2, HIGH);
            digitalWrite(PIN_ENB, HIGH);
            digitalWrite(PIN_IN3, LOW);
            digitalWrite(PIN_IN4, HIGH);
            break;

        case MOTOR_LEFT:
            Serial.println(F("[MOTOR] ESQUERDA"));
            digitalWrite(PIN_ENA, HIGH);
            digitalWrite(PIN_IN1, LOW);
            digitalWrite(PIN_IN2, HIGH);
            digitalWrite(PIN_ENB, HIGH);
            digitalWrite(PIN_IN3, HIGH);
            digitalWrite(PIN_IN4, LOW);
            break;

        case MOTOR_RIGHT:
            Serial.println(F("[MOTOR] DIREITA"));
            digitalWrite(PIN_ENA, HIGH);
            digitalWrite(PIN_IN1, HIGH);
            digitalWrite(PIN_IN2, LOW);
            digitalWrite(PIN_ENB, HIGH);
            digitalWrite(PIN_IN3, LOW);
            digitalWrite(PIN_IN4, HIGH);
            break;

        case MOTOR_STOP:
        default:
            Serial.println(F("[MOTOR] PARADO"));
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
    int targetAngle = map(joyX, 0, 1023, 0, 180);
    targetAngle = constrain(targetAngle, 0, 180);

    if (INVERT_SERVO) {
        targetAngle = 180 - targetAngle;
    }

    // Banda morta de 2 graus para evitar tremor no SG90 por ruido do ADC.
    if (abs(targetAngle - currentServoAngle) >= 2) {
        steeringServo.write(targetAngle);
        currentServoAngle = targetAngle;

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

    if (pressed & BTN_A) Serial.println(F("[RX] Botao A (Cima) -> TRACAO FRENTE"));
    if (pressed & BTN_B) Serial.println(F("[RX] Botao B (Direita)"));
    if (pressed & BTN_C) Serial.println(F("[RX] Botao C (Baixo) -> TRACAO RE"));
    if (pressed & BTN_D) Serial.println(F("[RX] Botao D (Esquerda)"));
    if (pressed & BTN_E) Serial.println(F("[RX] Botao E PRESSIONADO"));
    if (pressed & BTN_F) Serial.println(F("[RX] Botao F PRESSIONADO"));
    if (pressed & BTN_K) Serial.println(F("[RX] Clique Joystick K PRESSIONADO"));

    if (released & BTN_A) Serial.println(F("[RX] Botao A LIBERADO"));
    if (released & BTN_B) Serial.println(F("[RX] Botao B LIBERADO"));
    if (released & BTN_C) Serial.println(F("[RX] Botao C LIBERADO"));
    if (released & BTN_D) Serial.println(F("[RX] Botao D LIBERADO"));
    if (released & BTN_E) Serial.println(F("[RX] Botao E LIBERADO"));
    if (released & BTN_F) Serial.println(F("[RX] Botao F LIBERADO"));
    if (released & BTN_K) Serial.println(F("[RX] Clique Joystick K LIBERADO"));
}

// Formato lido pelo testador visual: TELEM,RX,<seq>,<mask_hex>,<joyX>,<joyY>,<motor>,<servo_deg>,<failsafe>
void emitTelemetry(uint32_t seq, uint8_t buttons, uint16_t joyX, uint16_t joyY, bool inFailsafe) {
    Serial.print(F("TELEM,RX,"));
    Serial.print(seq);
    Serial.print(',');
    if (buttons < 0x10) {
        Serial.print('0');
    }
    Serial.print(buttons, HEX);
    Serial.print(',');
    Serial.print(joyX);
    Serial.print(',');
    Serial.print(joyY);
    Serial.print(',');
    Serial.print(motorStateCode(currentMotorState));
    Serial.print(',');
    Serial.print(currentServoAngle);
    Serial.print(',');
    Serial.println(inFailsafe ? 1 : 0);
}

void setup() {
    Serial.begin(115200);
    while (!Serial) { ; }
    printf_begin();

    pinMode(PIN_ENA, OUTPUT);
    pinMode(PIN_IN1, OUTPUT);
    pinMode(PIN_IN2, OUTPUT);
    pinMode(PIN_IN3, OUTPUT);
    pinMode(PIN_IN4, OUTPUT);
    pinMode(PIN_ENB, OUTPUT);
    setMotors(MOTOR_STOP);

    steeringServo.attach(PIN_SERVO);
    steeringServo.write(90);
    currentServoAngle = 90;
    lastReportedAngle = 90;

    Serial.println(F("[RX] Receptor RC (nRF24L01+ + Ponte H L298N + Servo SG90)"));
    Serial.println(F("[RX] Servo: D10 (90 graus) | L298N: ENA=7 IN1=6 IN2=5 IN3=4 IN4=3 ENB=2"));

    if (!radio.begin()) {
        Serial.println(F("[RX] ERRO: radio.begin() falhou. Verifique CE/CSN, SPI e alimentacao 3,3 V."));
        while (true) {
            Serial.println(F("TELEM,RX,ERR,NO_RADIO"));
            delay(1000);
        }
    }

    radio.setChannel(RF_DEFAULT_CHANNEL);
    radio.setDataRate(RF24_250KBPS);
    radio.setCRCLength(RF24_CRC_16);
    radio.setAutoAck(true);
    radio.setRetries(15, 15);
    radio.setPALevel(RF24_PA_LOW);
    radio.setPayloadSize(sizeof(ControlPacket));
    radio.openReadingPipe(1, RF_PIPE_ADDRESS);
    radio.startListening();

    Serial.println(F("[RX] Radio pronto. Aguardando pacotes do TX no canal 76."));
}

void loop() {
    uint32_t now = millis();

    while (radio.available()) {
        ControlPacket packet;
        radio.read(&packet, sizeof(packet));
        lastPacketTime = now;
        lastSequence = packet.sequence;
        lastJoyX = packet.joyX;
        lastJoyY = packet.joyY;
        failsafeActive = false;
        ++packetsReceived;

        bool buttonsChanged = (packet.buttons != lastButtons);
        if (firstPacket) {
            lastButtons = packet.buttons;
            firstPacket = false;
            Serial.println(F("[RX] Conexao com controle estabelecida."));
            updateMotors(packet.buttons);
            updateServo(packet.joyX);
            emitTelemetry(packet.sequence, packet.buttons, packet.joyX, packet.joyY, false);
            lastTelemetryTime = now;
            continue;
        }

        if (buttonsChanged) {
            printButtonChanges(packet.buttons, lastButtons);
            lastButtons = packet.buttons;
        }

        updateMotors(packet.buttons);
        updateServo(packet.joyX);

        if (buttonsChanged || (now - lastTelemetryTime >= TELEMETRY_INTERVAL_MS)) {
            emitTelemetry(packet.sequence, packet.buttons, packet.joyX, packet.joyY, false);
            lastTelemetryTime = now;
        }
    }

    if (lastPacketTime > 0 && (now - lastPacketTime > FAILSAFE_TIMEOUT_MS)) {
        if (!failsafeActive) {
            failsafeActive = true;
            lastButtons = 0;
            Serial.println(F("[RX] AVISO: perda de sinal acima de 1000 ms. Acionando failsafe."));
            setMotors(MOTOR_STOP);
            if (currentServoAngle != 90) {
                steeringServo.write(90);
                currentServoAngle = 90;
            }
            emitTelemetry(lastSequence, 0, 512, 512, true);
            lastTelemetryTime = now;
        } else if (now - lastTelemetryTime >= IDLE_HEARTBEAT_MS) {
            emitTelemetry(lastSequence, 0, 512, 512, true);
            lastTelemetryTime = now;
        }
    } else if (firstPacket && (now - lastTelemetryTime >= IDLE_HEARTBEAT_MS)) {
        emitTelemetry(0, 0, 512, 512, true);
        lastTelemetryTime = now;
    }
}
