#pragma once
#include <stdint.h>
// Tick at 30 Hz. Bit 0 = left, bit 1 = right, bit 2 = start/pause.
void tick(int keys);
uint16_t *pixels(void);
int points(void);
int health(void);
int mode(void); // 0 ready, 1 playing, 2 paused, 3 over
