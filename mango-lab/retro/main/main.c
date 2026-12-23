#include "orbit.h"
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "esp_lcd_io_spi.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_panel_vendor.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "esp_attr.h"
#include "esp_timer.h"

#define LEFT 23
#define RIGHT 32
#define ACTION 46
#ifdef MANGO_BENCH_ROWS
#include "esp_heap_caps.h"
#include <stdio.h>
#define STRIP MANGO_BENCH_ROWS
#else
#define STRIP 16
#endif
static DMA_ATTR uint16_t strip[320 * STRIP];
static SemaphoreHandle_t done;
static bool sent(esp_lcd_panel_io_handle_t h, esp_lcd_panel_io_event_data_t *ev, void *ctx) {
    BaseType_t wake = pdFALSE;
    xSemaphoreGiveFromISR(done, &wake);
    return wake == pdTRUE;
}
void app_main(void) {
    done = xSemaphoreCreateBinary();
    assert(done);
    gpio_config_t keys = {.pin_bit_mask = (1ULL << LEFT) | (1ULL << RIGHT) | (1ULL << ACTION),
                          .mode = GPIO_MODE_INPUT,
                          .pull_up_en = GPIO_PULLUP_ENABLE};
    ESP_ERROR_CHECK(gpio_config(&keys));
    spi_bus_config_t bus = {.sclk_io_num = 2,
                            .mosi_io_num = 3,
                            .miso_io_num = -1,
                            .quadwp_io_num = -1,
                            .quadhd_io_num = -1,
                            .max_transfer_sz = sizeof strip};
    ESP_ERROR_CHECK(spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_CH_AUTO));
    esp_lcd_panel_io_spi_config_t io_cfg = {.cs_gpio_num = 26,
                                            .dc_gpio_num = 5,
                                            .spi_mode = 0,
                                            .pclk_hz = 20000000,
                                            .trans_queue_depth = 1,
                                            .lcd_cmd_bits = 8,
                                            .lcd_param_bits = 8,
                                            .on_color_trans_done = sent};
    esp_lcd_panel_io_handle_t io;
    ESP_ERROR_CHECK(esp_lcd_new_panel_io_spi(SPI2_HOST, &io_cfg, &io));
    esp_lcd_panel_dev_config_t panel_cfg = {
        .reset_gpio_num = 20, .rgb_ele_order = LCD_RGB_ELEMENT_ORDER_RGB, .bits_per_pixel = 16};
    esp_lcd_panel_handle_t panel;
    ESP_ERROR_CHECK(esp_lcd_new_panel_st7789(io, &panel_cfg, &panel));
    ESP_ERROR_CHECK(esp_lcd_panel_reset(panel));
    ESP_ERROR_CHECK(esp_lcd_panel_init(panel));
    ESP_ERROR_CHECK(esp_lcd_panel_swap_xy(panel, true));
    ESP_ERROR_CHECK(esp_lcd_panel_mirror(panel, true, false));
    ESP_ERROR_CHECK(esp_lcd_panel_invert_color(panel, true));
    ESP_ERROR_CHECK(esp_lcd_panel_disp_on_off(panel, true));
    int64_t next = esp_timer_get_time();
    for (;;) {
        int held = (!gpio_get_level(LEFT)) | ((!gpio_get_level(RIGHT)) << 1) |
                   ((!gpio_get_level(ACTION)) << 2);
        int64_t now = esp_timer_get_time();
        if (now - next > 150000)
            next = now;
        while (next <= now) {
            tick(held);
            next += 33333;
        }
#ifdef MANGO_BENCH_ROWS
        int64_t began = esp_timer_get_time();
#endif
        uint16_t *frame = pixels();
        for (int y = 0; y < 240; y += STRIP) {
            for (int i = 0; i < STRIP; i++)
                for (int x = 0; x < 160; x++) {
                    uint16_t v = __builtin_bswap16(frame[(y + i) / 2 * 160 + x]);
                    int k = i * 320 + 2 * x;
                    strip[k] = strip[k + 1] = v;
                }
            ESP_ERROR_CHECK(esp_lcd_panel_draw_bitmap(panel, 0, y, 320, y + STRIP, strip));
            if (xSemaphoreTake(done, pdMS_TO_TICKS(200)) != pdTRUE)
                ESP_ERROR_CHECK(ESP_ERR_TIMEOUT);
        }
#ifdef MANGO_BENCH_ROWS
        static unsigned samples;
        static int64_t total;
        total += esp_timer_get_time() - began;
        if (++samples == 60) {
            printf("RETRO rows=%u free=%u frame_us=%lld\n", (unsigned)STRIP,
                   (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
                   (long long)(total / samples));
            samples = 0;
            total = 0;
        }
#endif
        vTaskDelay(1);
    }
}
