// Tiny Linux-user shim for the ESP compiler under qemu-riscv32.
// Only stdout and process exit are needed by the generated frame test.
#include <stdarg.h>
#include <stdio.h>

static void syscall3(long id, long a, const void *buf, long len) {
    register long a7 asm("a7") = id;
    register long a0 asm("a0") = a;
    register const void *a1 asm("a1") = buf;
    register long a2 asm("a2") = len;
    asm volatile("ecall" : "+r"(a0) : "r"(a7), "r"(a1), "r"(a2) : "memory");
}

int printf(const char *fmt, ...) {
    va_list args;
    va_start(args, fmt);
    char line[80];
    unsigned n = 0;
    while (*fmt && n < sizeof line - 12) {
        if (*fmt != '%') {
            line[n++] = *fmt++;
            continue;
        }
        ++fmt;
        if (*fmt == 'c') line[n++] = va_arg(args, int);
        else {
            unsigned value;
            if (*fmt == 'l') {
                ++fmt;
                value = va_arg(args, unsigned long);
            } else value = va_arg(args, unsigned);
            if (*fmt != 'u') syscall3(93, 2, NULL, 0);
            char digits[10];
            int i = 0;
            do { digits[i++] = '0' + value % 10; } while ((value /= 10));
            while (i) line[n++] = digits[--i];
        }
        ++fmt;
    }
    va_end(args);
    syscall3(64, 1, line, n);
    return n;
}
int main(void);
void _start(void) {
    syscall3(93, main(), NULL, 0);
}
