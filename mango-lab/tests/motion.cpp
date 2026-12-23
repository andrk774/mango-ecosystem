#include "../rc/RC/Safety.h"
#include "../robot/Robot/Lesson.h"
#include <cassert>
#include <cstdio>
int main() {
    Lesson robot;
    assert(robot.step(100,true,true,false)=='S'); // held during power-up
    assert(!robot.load("RRFZ") && !robot.load("FFFFFFFFFFFFFFFFF") && !robot.load(""));
    assert(robot.load("RWFL"));
    robot.step(101,false,true,false);
    assert(robot.step(102,true,true,false)=='R');
    assert(robot.step(501,true,true,false)=='R');
    assert(robot.step(502,true,true,false)=='S');
    assert(robot.step(750,true,true,false)=='S');
    assert(robot.step(1302,true,true,false)=='F');
    assert(robot.step(1303,true,false,false)=='S'); // bumper wire opens
    assert(robot.step(1304,true,true,false)=='S');
    robot.step(1500,false,true,false);
    assert(robot.step(1501,true,true,false)=='R');
    assert(robot.step(1502,true,true,true)=='S'); // serial cancel
    assert(robot.step(1503,true,true,false)=='S');
    robot.step(2000,false,true,false);
    assert(robot.step(2001,true,true,false)=='R');
    assert(robot.step(4401,true,true,false)=='S');
    assert(robot.step(5000,true,true,false)=='S');
    Safety rc;
    assert(!rc.command('F',500));
    assert(rc.command('A',600)&&rc.command('L',700));
    assert(rc.check(1099,true)=='L');
    assert(rc.check(1100,true)=='S');
    assert(!rc.command('F',1200)); // explicit new arm required
    assert(rc.command('A',2000)&&rc.command('B',2100));
    assert(rc.check(2101,false)=='S'&&!rc.active);
    assert(rc.command('A',3000));
    for(int t=3100;t<11000;t+=100)assert(rc.command('R',t));
    assert(rc.check(11000,true)=='S');
    assert(rc.command('A',UINT32_MAX-70)&&rc.command('F',UINT32_MAX-1));
    assert(rc.check(80,true)=='F'&&rc.check(399,true)=='S');
    assert(rc.command('A',600)&&!rc.command('X',605)&&!rc.active);
    // Sample every millisecond of a pulse, including a clock wrap.
    for (uint32_t elapsed = 0; elapsed < 400; elapsed++) {
        const uint32_t start = UINT32_MAX - 180;
        Lesson moving;
        moving.step(start-1,false,true,false);
        assert(moving.step(start,true,true,false)=='F');
        assert(moving.step(start+elapsed,true,true,false)=='F');
        Lesson bumper=moving;
        assert(bumper.step(start+elapsed,true,false,false)=='S');
        assert(bumper.step(start+elapsed+1,true,true,false)=='S');
        assert(moving.step(start+elapsed,false,true,false)=='S');
        // Cold start with the button still pressed must not re-arm.
        moving=Lesson{};
        assert(moving.step(0,true,true,false)=='S');
        Safety link;
        assert(link.command('A',start)&&link.command('F',start));
        assert(link.check(start+elapsed,false)=='S');
        assert(!link.command('F',start+elapsed+1));
        link=Safety{};
        assert(!link.command('F',0)&&link.check(1,true)=='S');
    }
    puts("Robot + RC safety logic OK · 400 release, bumper, link and cold-start offsets");
}
