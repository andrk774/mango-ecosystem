#include "orbit.h"
#define W 160
#define H 120
#define C(r, g, b) (((r) >> 3) << 11 | ((g) >> 2) << 5 | ((b) >> 3))
static uint16_t fb[H * W];
static int state, score, lives, x, shield, old, streak;
static uint32_t timecode, seed;
typedef struct {
    int x, y, speed, bad;
} Drop;
static Drop drops[7];
static int best, gentle;
int mode(void) { return state; }
int points(void) { return score; }
int health(void) { return lives; }
static uint32_t rnd(void) {
    seed = 1664525u * seed + 1013904223u;
    return seed;
}
static void box(int a, int b, int w, int h, uint16_t color) {
    for (int j = b; j < b + h; j++)
        if ((unsigned)j < H)
            for (int i = a; i < a + w; i++)
                if ((unsigned)i < W)
                    fb[j * W + i] = color;
}
static void disk(int a, int b, int r, uint16_t c) {
    for (int j = -r; j <= r; j++)
        for (int i = -r; i <= r; i++)
            if (i * i + j * j <= r * r)
                box(a + i, b + j, 1, 1, c);
}
static const char font[] = "0123456789STAR PUEOVLINB+";
static const uint16_t glyph[] = {075557, 026227, 071747, 071717, 055711, 074717, 074757,
                                 071111, 075757, 075717, 074717, 072222, 025755, 065655,
                                 000000, 075744, 055557, 074747, 075557, 055552, 044447,
                                 072227, 057555, 065656, 002720};
static void label(int a, int b, const char *s, int scale, uint16_t color) {
    for (; *s; s++, a += 4 * scale) {
        int i = 0;
        while (font[i] && font[i] != *s)
            i++;
        if (!font[i])
            continue;
        for (int j = 0; j < 15; j++)
            if (glyph[i] & (1 << (14 - j)))
                box(a + j % 3 * scale, b + j / 3 * scale, scale, scale, color);
    }
}
static void num(int a, int b, int n) {
    char v[6] = "00000";
    for (int i = 4; i >= 0; i--) {
        v[i] += n % 10;
        n /= 10;
    }
    label(a, b, v, 1, 0xffff);
}
static void spawn(Drop *d, int y) {
    d->x = 7 + (int)(rnd() >> 9) % 146;
    d->y = y;
    d->speed = 5 + (int)(rnd() >> 12) % 3 + (score > 300 ? 5 : score / 60);
    d->bad = (rnd() >> 20) % 4 == 0;
}
static void reset(void) {
    lives = 3;
    score = shield = streak = 0;
    x = 80;
    seed = 1001;
    state = 1;
    for (int i = 0; i < 7; i++)
        spawn(&drops[i], -10 - i * 93);
}
void tick(int keys) {
    gentle = keys & 8;
    keys &= 7;
    if (!lives && !state) {
        reset();
        state = 0;
    }
    if ((keys & 4) && !(old & 4)) {
        if (state == 0 || state == 3)
            reset();
        else
            state = 3 - state;
    }
    old = keys;
    if (state != 1)
        return;
    timecode++;
    if (shield)
        shield--;
    x += (((keys >> 1) & 1) - (keys & 1)) * 4;
    if (x < 10)
        x = 10;
    if (x > 149)
        x = 149;
    for (int i = 0; i < 7; i++) {
        Drop *d = &drops[i];
        d->y += d->speed;
        int py = d->y / 4;
        if (py > 94 && py < 108 && d->x >= x - 11 && d->x <= x + 11) {
            if (d->bad) {
                if (!shield) {
                    lives--;
                    shield = 34;
                    streak = 0;
                }
            } else {
                if (streak < 5)
                    streak++;
                if (score < 99990)
                    score += streak;
                if (score > best)
                    best = score;
            }
            spawn(d, -(int)(rnd() >> 24) - 30);
        } else if (py > 118) {
            if (!d->bad)
                streak = 0;
            spawn(d, -(int)(rnd() >> 24) - 10);
        }
        if (!lives) {
            state = 3;
            break;
        }
    }
}
static int peak(int a, int p) {
    int z = a % (p * 2);
    return z > p ? 2 * p - z : z;
}
uint16_t *pixels(void) {
    for (int y = 0; y < H; y++)
        box(0, y, W, 1, C(18 + y * 2, 19 + y / 2, 65 + y / 2));
    for (int j = 0; j < 41; j++)
        box((j * 71) % 160, (j * 13 + timecode / 8) % 82, 1, 1, 0xd79f);
    disk(113, 58, 23, C(255, 171, 80));
    disk(113, 55, 20, C(255, 220, 106));
    for (int y = 53; y < 80; y += 5)
        box(90, y, 47, 1, C(255, 128, 76));
    for (int i = 0; i < W; i++) {
        int p = 64 + peak(i + timecode / 14, 23) / 2 + peak(i, 10) / 2;
        box(i, p, 1, H - p, C(97, 39, 109));
        p = 74 + peak(i + 19 + timecode / 8, 31) / 2;
        box(i, p, 1, H - p, C(44, 28, 83));
        p = 91 + peak(i + timecode / 3, 16) / 2;
        box(i, p, 1, H - p, C(21, 23, 55));
    }
    for (int j = 0; j < 5; j++)
        box(0, 105 + j * j, W, 1, C(64, 50, 98));
    for (int j = -5; j <= 5; j++)
        for (int y = 0; y < 15; y++)
            box(80 + j * (13 + y), 105 + y, 1, 1, C(64, 50, 98));
    for (int i = 0; i < 7; i++) {
        Drop d = drops[i];
        int a = d.x, b = d.y / 4;
        if (b < 12)
            continue;
        if (d.bad) {
            box(a - 1, b - 6, 3, 13, 0xf986);
            box(a - 6, b - 1, 13, 3, 0xf986);
            disk(a, b, 5, 0xf986);
            disk(a, b, 3, 0x284a);
            box(a - 2, b - 1, 5, 1, 0xffff);
            box(a, b - 2, 1, 4, 0xffff);
        } else {
            disk(a, b, 4, C(246, 106, 37));
            disk(a - 1, b - 1, 3, C(255, 194, 45));
            box(a - 2, b - 2, 2, 1, 0xffff);
            box(a + 1, b - 5, 3, 2, C(76, 245, 166));
            box(a + 3, b - 6, 2, 1, 0x7ff0);
        }
    }
    // Anti-gravity skiff
    if (gentle || !(shield % 4 >= 2)) {
        box(x - 6, 108, 3, 3 + (gentle ? 1 : timecode % 3), 0xfc08);
        box(x + 4, 108, 3, 3 + (gentle ? 1 : timecode % 3), 0xfc08);
        box(x - 4, 99, 9, 6, 0xcfff);
        box(x - 3, 100, 7, 4, 0x08ac);
        box(x - 10, 102, 21, 4, 0x4f7b);
        box(x - 8, 106, 17, 3, 0x2c3b);
        box(x - 10, 101, 5, 2, 0xffff);
        box(x + 6, 101, 5, 2, 0xffff);
        box(x - 2, 105, 5, 2, 0xffff);
    }
    num(6, 5, score);
    for (int j = 0; j < lives; j++) {
        disk(136 + j * 8, 7, 2, 0xfcad);
        box(135 + j * 8, 9, 3, 1, 0xfcad);
    }
    if (state != 1) {
        box(29, 34, 104, 41, 0x282c);
        box(28, 32, 104, 41, C(10, 22, 56));
        box(28, 32, 104, 2, 0x5ff8);
        if (state == 0)
            label(51, 41, "START", 3, 0xffff);
        if (state == 2)
            label(51, 41, "PAUSE", 3, 0xffff);
        if (state == 3)
            label(57, 41, "OVER", 3, 0xfcc9);
        label(57, 62, "BEST", 1, 0x5ff8);
        num(79, 62, best);
    }
    return fb;
}
