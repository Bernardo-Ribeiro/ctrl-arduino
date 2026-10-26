#pragma once

#include <stdint.h>

// Mapeamento dos botões da Joystick Shield para Arduino Uno
enum ButtonMask : uint8_t {
    BTN_A = 1 << 0, // D2 - Cima / Botão A
    BTN_B = 1 << 1, // D3 - Direita / Botão B
    BTN_C = 1 << 2, // D4 - Baixo / Botão C
    BTN_D = 1 << 3, // D5 - Esquerda / Botão D
    BTN_E = 1 << 4, // D6 - Botão E (Start / lateral)
    BTN_F = 1 << 5, // D7 - Botão F (Select / lateral)
    BTN_K = 1 << 6  // D8 - Clique do Joystick
};

struct __attribute__((packed)) ControlPacket {
    uint32_t sequence;
    uint8_t  buttons; // 1 = pressionado, 0 = solto
    uint16_t joyX;    // Eixo X analógico (A0: 0 - 1023)
    uint16_t joyY;    // Eixo Y analógico (A1: 0 - 1023)
};
