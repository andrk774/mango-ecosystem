#define MANGO_LEASE_TEST
#include "../common/Camera.h"
#include "../mqtt/examples/MangoLamp/Commands.h"
#include <cassert>
#include <cstdio>
#include <string>

int main() {
    InputLease lease;
    assert(!lease.accept(0,0,1));
    assert(!lease.claim(-1,0,15) && !lease.claim(0,0,86400));
    const uint32_t start=UINT32_MAX-700;
    assert(lease.claim(0,start,15));
    assert(!lease.claim(1,start,60));
    assert(!lease.accept(1,start,1));
    assert(lease.accept(0,start,1));
    assert(!lease.accept(0,start,1));
    assert(lease.accept(0,start+14999,2));
    assert(!lease.accept(0,start+15000,3));
    lease.revoke(start+15000);
    assert(!lease.claim(1,start+15449,60));
    assert(lease.claim(1,start+15450,60));
    assert(!lease.accept(0,start+15451,4));
    assert(lease.accept(1,start+15451,1));
    LampCommands commands;
    char id[25];
    bool apply=false;
    auto run=[&](std::string s, int64_t now) {
        return commands.receive((const uint8_t *)s.data(),s.size(),now,id,apply);
    };
    std::string cmd="v1 0123456789abcdef01234567 1800000005 ";
    assert(!run("on",1800000001) && !apply);
    assert(!strcmp(run(cmd+"on",1800000001),"on") && apply);
    assert(!strcmp(run(cmd+"on",1800000002),"on") && !apply);
    assert(!strcmp(run(cmd+"off",1800000002),"conflict") && !apply);
    assert(!strcmp(run(cmd+"on",1800000005),"expired") && !apply);
    assert(!strcmp(run(cmd+"ping",0),"clock") && !apply);
    for(int i=0;i<33;i++){
        char text[100];
        snprintf(text,sizeof text,"v1 %024x 1800000010 off",i);
        assert(!strcmp(run(text,1800000007),i<32?"off":"busy") && apply==(i<32));
    }
    puts("RC / KVM sole owner, expiry, neutral handoff, wraparound and lamp replay OK");
}
