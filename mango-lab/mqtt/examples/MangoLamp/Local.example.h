#pragma once
// Copy to Local.h, fill locally, do not commit or share.
constexpr char WIFI_NAME[]="";
constexpr char WIFI_PASSWORD[]="";
constexpr char BROKER_DNS[]="mqtt.example.org";
constexpr char DEVICE_PASSWORD[]="";
constexpr char ROOT_CA[]=R"PEM(
)PEM";

// Optional signed OTA. Use a private HTTPS service on an isolated network.
// #define MANGO_LAMP_OTA
constexpr unsigned long OTA_BUILD=1;
constexpr char OTA_BASE[]="https://updates.example.org/private";
constexpr char OTA_PUBLIC_KEY[]=R"PEM()PEM";
