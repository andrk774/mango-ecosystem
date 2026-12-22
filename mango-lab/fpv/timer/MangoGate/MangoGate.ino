// Mango Gate 1. ESP32 DevKit. 3.3 V active-low beam break contact on GPIO27.
// Optional analog RSSI: adjust BOTH thresholds for your receiver before enabling.
#include <Arduino.h>

constexpr int BEAM = 27;
constexpr int RSSI = 34;
constexpr bool ANALOG_GATE = false;
constexpr int HIGH_LEVEL = 2700;
constexpr int LOW_LEVEL = 2200;
constexpr uint32_t REFRACTORY_MS = 800;
uint32_t count = 0, last = 0, changed = 0;
bool previous = false, ready = false, rssiBlocked = false;
static bool triggered() {
  if (!ANALOG_GATE) return digitalRead(BEAM)==LOW;
  int sample=analogRead(RSSI);
  if (sample>=HIGH_LEVEL) rssiBlocked=true;
  else if(sample<=LOW_LEVEL) rssiBlocked=false;
  return rssiBlocked;
}
void setup(){
  Serial.begin(115200);
  pinMode(BEAM,INPUT_PULLUP);
  if(ANALOG_GATE)pinMode(RSSI,INPUT);
  Serial.println("MANGO-GATE 1");
}
void loop(){
  uint32_t now=millis();
  bool blocked=triggered();
  if(blocked!=previous){changed=now;previous=blocked;}
  if(!blocked&&now-changed>=70)ready=true;
  if(blocked&&ready&&now-changed>=5){
    ready=false;
    if(!count||changed-last>=REFRACTORY_MS){
      Serial.printf("GATE,%lu,%lu\n",(unsigned long)++count,(unsigned long)changed);
      last=changed;
    }
  }
  delay(1);
}
