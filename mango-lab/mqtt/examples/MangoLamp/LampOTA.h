#pragma once
// Optional HTTPS pull. A UART operator must explicitly request the update.
#include <HTTPClient.h>
#include <esp_ota_ops.h>
#include <mbedtls/pk.h>
#include <mbedtls/sha256.h>
#if !CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE
#error "Mango Lamp OTA needs an A/B bootloader with rollback support"
#endif
extern "C" bool verifyRollbackLater() { return true; }

static bool pendingTest() {
  esp_ota_img_states_t state;
  return esp_ota_get_state_partition(esp_ota_get_running_partition(), &state)==ESP_OK &&
         state==ESP_OTA_IMG_PENDING_VERIFY;
}
static void testLamp(bool healthy) {
  static bool pending=pendingTest();
  if(!pending)return;
  if(healthy && millis()>10000 && esp_ota_mark_app_valid_cancel_rollback()==ESP_OK){
    pending=false;
    Serial.println("OTA confirmed");
  }else if(millis()>90000)esp_ota_mark_app_invalid_rollback_and_reboot();
}
static bool decodeHex(const String &hex,uint8_t *dst,size_t n){
  if(hex.length()!=2*n)return false;
  for(size_t i=0;i<n;i++){
    char a=hex[2*i],b=hex[2*i+1];
    if(!isxdigit(a)||!isxdigit(b))return false;
    char pair[]={a,b,0};dst[i]=strtoul(pair,nullptr,16);
  }
  return true;
}
static bool lampUpdate(){
  const esp_partition_t *next=esp_ota_get_next_update_partition(nullptr);
  if(pendingTest()||!next||!String(OTA_BASE).startsWith("https://"))return false;
  WiFiClientSecure tls;
  tls.setCACert(ROOT_CA);
  HTTPClient req;
  req.setTimeout(5000);
  if(!req.begin(tls,String(OTA_BASE)+"/lamp.txt")||req.GET()!=200||req.getSize()<1||req.getSize()>1024)return false;
  const int length=req.getSize();
  String file=req.getString();req.end();
  if(file.length()!=length)return false;
  const int split=file.indexOf('\n');
  if(split<1)return false;
  const String message=file.substring(0,split);
  String signature=file.substring(split+1);signature.trim();
  uint8_t sig[256],digest[32],expected[32];
  if(!decodeHex(signature,sig,sizeof(sig))||
      mbedtls_sha256((const uint8_t*)message.c_str(),message.length(),digest,0))return false;
  mbedtls_pk_context key;
  mbedtls_pk_init(&key);
  bool ok=mbedtls_pk_parse_public_key(&key,(const uint8_t*)OTA_PUBLIC_KEY,strlen(OTA_PUBLIC_KEY)+1)==0 &&
    mbedtls_pk_can_do(&key,MBEDTLS_PK_RSA)&&
    mbedtls_pk_verify(&key,MBEDTLS_MD_SHA256,digest,sizeof(digest),sig,sizeof(sig))==0;
  mbedtls_pk_free(&key);
  if(!ok)return false;
  unsigned long version,size;
  char hash[65],extra;
  if(sscanf(message.c_str(),"mango-lamp-esp32 %lu %lu %64s%c",&version,&size,hash,&extra)!=3||
     version<=OTA_BUILD||size<1024||size>next->size||!decodeHex(hash,expected,32))return false;
  if(!req.begin(tls,String(OTA_BASE)+"/lamp-"+String(version)+".bin")||
     req.GET()!=200||req.getSize()!=int(size))return false;
  esp_ota_handle_t handle;
  if(esp_ota_begin(next,size,&handle)!=ESP_OK)return false;
  mbedtls_sha256_context sha;
  mbedtls_sha256_init(&sha);
  ok=mbedtls_sha256_starts(&sha,0)==0;
  uint8_t data[1024];
  uint32_t start=millis();
  while(ok&&size&&millis()-start<180000){
    size_t n=req.getStream().readBytes(data,size>sizeof(data)?sizeof(data):size);
    ok=n>0 && !mbedtls_sha256_update(&sha,data,n) && esp_ota_write(handle,data,n)==ESP_OK;
    size-=n;
    delay(1);
  }
  ok=ok&&!size&&!mbedtls_sha256_finish(&sha,digest)&&!memcmp(digest,expected,32);
  mbedtls_sha256_free(&sha);req.end();
  if(!ok){esp_ota_abort(handle);return false;}
  return esp_ota_end(handle)==ESP_OK && esp_ota_set_boot_partition(next)==ESP_OK;
}
