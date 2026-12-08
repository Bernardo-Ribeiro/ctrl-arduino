#pragma once

#include <stdint.h>

#ifndef RF24_CHANNEL
#define RF24_CHANNEL 76
#endif

constexpr uint8_t RF_DEFAULT_CHANNEL = RF24_CHANNEL;
constexpr uint8_t RF_PIPE_ADDRESS[6] = "RF240";

// Bitmask dos botoes da Joystick Shield (INPUT_PULLUP: nivel LOW indica pressionado).
enum ButtonMask : uint8_t {
    BTN_A = 1 << 0, // D2 - Cima / Tracao frente
    BTN_B = 1 << 1, // D3 - Direita
    BTN_C = 1 << 2, // D4 - Baixo / Tracao re
    BTN_D = 1 << 3, // D5 - Esquerda
    BTN_E = 1 << 4, // D6 - Auxiliar E (Start)
    BTN_F = 1 << 5, // D7 - Auxiliar F (Select)
    BTN_K = 1 << 6  // D8 - Clique do joystick
};

struct __attribute__((packed)) ControlPacket {
    uint32_t sequence;
    uint8_t  buttons; // Bit 1 = pressionado, 0 = solto
    uint16_t joyX;    // A0 (0 a 1023)
    uint16_t joyY;    // A1 (0 a 1023)
};

static_assert(sizeof(ControlPacket) <= 32, "ControlPacket excede limite de 32 bytes do nRF24L01");
