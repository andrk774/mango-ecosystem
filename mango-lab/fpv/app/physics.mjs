import {
  response,
  windAt,
  landing,
  margin,
  dragFactor,
  speeds,
} from "./dynamics.mjs";
import R from "@dimforge/rapier3d-compat";
import { Euler, Quaternion, Vector3 } from "three";
import { clamp, start, crosses, gates } from "./course.mjs";
import { vehicle, controllers, materials } from "./vehicle.mjs";
export const stepSize = 1 / 120;
export const loadPhysics = () => R.init();

function restingCell(soc, ion) {
  const knee = ion ? 3.42 : 3.6;
  const empty = ion ? 2.9 : 3.2;
  if (soc < 0.12) return empty + ((knee - empty) * soc) / 0.12;
  const middle = (soc - 0.12) / 0.88;
  return knee + (4.2 - knee) * (0.55 * middle + 0.45 * middle ** 4);
}

export class Flight {
  constructor(course, config, mode = "assist", wind = 0, hoverLesson = false) {
    this.mode = mode;
    this.wind = wind;
    this.spec = vehicle(config);
    const s = this.spec;
    this.config = s.config;
    const c = this.config;
    this.obstacles = course.objects || [];
    this.hoverLesson = hoverLesson;
    this.gates = hoverLesson ? [] : gates(course);
    this.index = 0;
    this.t = 0;
    this.hold = 0;
    this.battery = c.charge / 100;
    this.wear = c.wear;
    this.batteryTemp = c.airTemp;
    this.ion = c.chemistry === "Li-ion";
    this.cell = restingCell(this.battery, this.ion);
    this.sag = this.current = this.usedMah = this.watts = 0;
    this.cellVoltages = Array(c.cells).fill(this.cell);
    this.averageCurrent = s.hoverWatts / (c.cells * this.cell);
    this.wash = this.ground = 0;
    this.brownout = 0;
    this.splits = [];
    this.world = new R.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = stepSize;
    this.body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(...start)
        .setAngularDamping(0.13)
        .setCcdEnabled(true)
        .setCanSleep(false),
    );
    this.contacts = [];
    const frameRadius = Math.min(0.25, s.arm * 0.72);
    this.core = this.world.createCollider(
      R.ColliderDesc.ball(frameRadius)
        .setMassProperties(
          s.kg,
          { x: 0, y: 0, z: -s.cg / 1000 },
          s.inertia,
          new Quaternion(),
        )
        .setRestitution(0.05),
      this.body,
    );
    // A small landing skid keeps the original 25 cm ground clearance.
    const skid = this.world.createCollider(
      R.ColliderDesc.ball(0.04).setTranslation(0, -0.21, 0).setDensity(0),
      this.body,
    );
    this.parts = [
      [this.core, "Корпус"],
      [skid, "Опора"],
    ];
    for (const [i, { x, z }] of s.layout.entries()) {
      const arm = this.world.createCollider(
        R.ColliderDesc.cuboid(0.012, 0.012, s.arm / 2)
          .setTranslation((s.arm * x) / 2, 0, (s.arm * z) / 2)
          .setRotation(
            new Quaternion().setFromAxisAngle(
              new Vector3(0, 1, 0),
              Math.atan2(x, z),
            ),
          )
          .setDensity(0),
        this.body,
      );
      this.parts.push([arm, "Луч " + (i + 1)]);
      const prop = this.world.createCollider(
        R.ColliderDesc.cylinder(
          0.012,
          c.diameter * 0.0127 * (c.guard ? 1.12 : 1),
        )
          .setTranslation(s.arm * x, 0.01, s.arm * z)
          .setDensity(0),
        this.body,
      );
      this.parts.push([prop, "Винт " + (i + 1)]);
    }
    this.world.createCollider(
      R.ColliderDesc.cuboid(100, 0.3, 100)
        .setTranslation(0, -0.3, 0)
        .setFriction(c.friction)
        .setFrictionCombineRule(R.CoefficientCombineRule.Multiply),
    );
    for (const g of this.gates.slice(0, course.lapLength)) {
      for (const i of [-1, 1]) {
        const c = R.ColliderDesc.cuboid(
          0.145,
          (g.y + g.size) / 2,
          0.145,
        ).setTranslation(
          g.x - g.dz * i * g.size,
          (g.y + g.size) / 2,
          g.z + g.dx * i * g.size,
        );
        this.world.createCollider(c);
      }
      for (const i of [-1, 1]) {
        const y = g.y + i * g.size;
        if (y > 0.15)
          this.world.createCollider(
            R.ColliderDesc.cuboid(g.size, 0.145, 0.145)
              .setTranslation(g.x, y, g.z)
              .setRotation(
                new Quaternion().setFromAxisAngle(
                  new Vector3(0, 1, 0),
                  g.angle,
                ),
              ),
          );
      }
    }

    this.motor = s.hover;
    this.rot = new Quaternion();
    this.inv = new Quaternion();
    this.vel = new Vector3();
    this.pos = new Vector3(...start);
    this.w = new Vector3();
    this.integral = new Vector3();
    this.derivative = new Vector3();
    this.torque = new Vector3();
    this.target = new Vector3();
    this.euler = new Euler(0, 0, 0, "YXZ");
    this.f = new Vector3();
    this.up = new Vector3();
    this.impact = 0;
    this.heading = 0;
    this.rotors = s.layout.map(({ x, z, spin }, i) => {
      const balance = 1 - (2 * z * s.cg) / (1000 * s.arm);
      return {
        x,
        z,
        spin,
        balance,
        level: clamp(s.hover * Math.sqrt(Math.max(0, balance)), 0, 1),
        temp: c.airTemp,
        esc: c.airTemp,
        damage: c.damage[i],
        thrust: 0,
      };
    });
    this.spool =
      1 -
      Math.exp(
        -stepSize / (0.014 + 0.006 * c.diameter * Math.sqrt(s.propLoad)),
      );
  }
  addObstacles(props = []) {
    for (const [kind, x, z, w, d, h, y, , angle = 0] of props) {
      if (kind !== "road")
        this.world.createCollider(
          R.ColliderDesc.cuboid(w / 2, h / 2, d / 2)
            .setRotation(
              new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle),
            )
            .setTranslation(x, y + h / 2, z),
        );
    }
  }
  pose() {
    return [
      ...this.pos.toArray(),
      ...this.rot.toArray(),
      this.vel.length(),
      this.battery,
      this.index,
    ];
  }
  service() {
    return {
      charge: this.battery * 100,
      wear: this.wear,
      damage: this.rotors.map((r) => r.damage),
    };
  }
  telemetry() {
    const motorTemp = Math.max(...this.rotors.map((r) => r.temp));
    const escTemp = Math.max(...this.rotors.map((r) => r.esc));
    const service = this.service();
    const alerts = [];
    if (this.battery <= 0.2 || this.cellVoltages[0] < (this.ion ? 3.04 : 3.36))
      alerts.push("Мало заряда");
    if (this.batteryTemp > 56) alerts.push("Перегрев батареи");
    if (motorTemp > 85) alerts.push("Перегрев мотора");
    if (escTemp > 78) alerts.push("Перегрев ESC");
    if (service.damage.some((d) => d > 0)) alerts.push("Повреждение винта");
    if (this.wash > 0.5) alerts.push("Вихревой след");
    return {
      ...service,
      ...speeds(
        this.vel,
        windAt(this.config, this.wind, this.t, this.pos, this.obstacles),
      ),
      saturation: this.saturation || 0,
      motorTemp,
      escTemp,
      batteryTemp: this.batteryTemp,
      cell: this.cell,
      cellVoltages: [...this.cellVoltages],
      voltage: this.cell * this.config.cells,
      sag: this.sag,
      current: this.current,
      watts: this.watts,
      seconds: (3.6 * this.spec.usableMah * this.battery) / this.averageCurrent,
      rpm: this.rotors.map((r) => Math.round(r.level * this.spec.rpm)),
      usedMah: this.usedMah,
      warning: alerts.join(" · "),
      wash: this.wash,
      ground: this.ground,
      margin: margin(this),
      deformation: this.depth || 0,
      contact: this.contact,
      thrust: this.rotors.map((r) => r.thrust),
    };
  }
  power(watts, cooling) {
    const c = this.config,
      s = this.spec;
    const ocv = restingCell(this.battery, this.ion) * c.cells;
    const resistance =
      ((c.cells * (this.ion ? 0.022 : 0.009) * 1000) / c.capacity) *
      (1 + this.wear * 0.012 + Math.max(0, 20 - this.batteryTemp) * 0.027);
    // Solve P = I * (Voc - I * R) on the stable branch of the discharge curve.
    this.current =
      (2 * watts) /
      (ocv + Math.sqrt(Math.max(0, ocv * ocv - 4 * resistance * watts)));
    this.current = Math.min(this.current, ocv / (2 * resistance));
    this.sag = resistance * this.current;
    this.cell = (ocv - this.sag) / c.cells;
    // Aged packs develop unequal resistances. Split the load drop symmetrically
    // so that individual cell readings still sum to the terminal voltage.
    const spread = (this.sag / c.cells) * (0.04 + this.wear * 0.002);
    for (let i = 0; i < c.cells; i++)
      this.cellVoltages[i] =
        this.cell + (spread * (2 * i + 1 - c.cells)) / c.cells;
    this.watts = this.current * (ocv - this.sag);
    this.averageCurrent +=
      (this.current - this.averageCurrent) * (1 - Math.exp(-stepSize / 5));
    const consumed = (this.current * stepSize) / 3.6;
    this.usedMah += consumed;
    this.battery = Math.max(0, this.battery - consumed / s.usableMah);
    this.batteryTemp +=
      stepSize *
      ((this.current ** 2 * resistance) / s.batteryMass -
        (this.batteryTemp - c.airTemp) * cooling * 0.019);
    const stress =
      1 +
      Math.max(0, this.batteryTemp - 40) * 0.09 +
      0.0005 * ((this.current * 1000) / c.capacity) ** 2;
    this.wear = Math.min(
      100,
      this.wear + (consumed / c.capacity) * 0.24 * stress,
    );
    this.brownout =
      this.cellVoltages[0] < (this.ion ? 2.68 : 2.95)
        ? this.brownout + stepSize
        : 0;
    if (this.brownout > 0.5) this.end = "Просадка напряжения";
  }
  // Rate PID in local axes. Differentiate the measured rate to avoid setpoint kick.
  control(target) {
    const c = this.config;
    const rate = this.f.copy(this.body.angvel()).applyQuaternion(this.inv);
    for (const axis of ["x", "y", "z"]) {
      const error = target[axis] - rate[axis];
      this.integral[axis] = clamp(
        this.integral[axis] + error * stepSize,
        -0.7,
        0.7,
      );
      const slope = (rate[axis] - this.w[axis]) / stepSize;
      this.derivative[axis] += 0.3 * (slope - this.derivative[axis]);
      const accel =
        c.pidP * controllers[c.fc].response * error +
        c.pidI * this.integral[axis] -
        c.pidD * this.derivative[axis];
      if (Math.abs(accel) > 180) this.saturation |= { x: 1, y: 2, z: 4 }[axis];
      this.torque[axis] = this.spec.inertia[axis] * clamp(accel, -180, 180);
    }
    this.w.copy(rate);
  }
  motors(collective) {
    const s = this.spec,
      c = this.config;
    const v = this.vel;
    const cooling = 1 + 0.075 * v.length();
    const groundDistance = Math.max(0, this.pos.y - 0.25);
    this.ground =
      0.19 *
      Math.exp(-groundDistance / (c.diameter * 0.047)) *
      Math.max(0, this.up.y);
    this.wash =
      clamp((-v.y - 1.7) / 3, 0, 1) * Math.exp(-0.25 * (v.x ** 2 + v.z ** 2));
    const yawArm = s.arm * 0.14;
    const pitch = (2 * this.torque.x) / s.arm,
      roll = (2 * this.torque.z) / s.arm,
      yaw = this.torque.y / yawArm;
    this.torque.set(0, 0, 0);
    let lift = 0,
      watts = s.idleWatts,
      speed = 0;
    for (let i = 0; i < this.rotors.length; i++) {
      const r = this.rotors[i];
      // Inverse mixer for equally spaced rotors. Motors carry speed across ticks.
      const demand =
        collective * r.balance - r.z * pitch + r.x * roll + r.spin * yaw;
      const thermal = Math.max(
        0,
        r.temp - 85,
        r.esc - 78,
        this.batteryTemp - 56,
      );
      const limit = (this.cell / 4.2) * Math.max(0.5, 1 - thermal * 0.012);
      if (
        demand < 0 ||
        demand > s.thrust * response(c.curve, limit) * (1 - r.damage / 100)
      )
        this.saturation |= 16 << i;
      const target = Math.min(
        limit,
        response(c.curve, Math.max(0, demand / s.thrust), true),
      );
      r.level += (target - r.level) * this.spool;
      speed += r.level;
      const nominal = (response(c.curve, r.level) * s.thrust) / c.rotors;
      const ripple = Math.sin(this.t * 34 + 2.7 * i);
      const flow = 1 + this.ground - this.wash * (0.15 + 0.11 * ripple);
      r.thrust = nominal * flow * (1 - r.damage / 100);
      lift += r.thrust;
      this.torque.x -= (r.z * s.arm + s.cg / 1000) * r.thrust;
      this.torque.y += yawArm * r.spin * r.thrust;
      this.torque.z += r.x * s.arm * r.thrust;
      const draw = s.powerFactor * nominal ** 1.5 * (1 + r.damage * 0.002);
      watts += draw;
      const heat = draw / Math.max(0.3, c.diameter ** 1.6);
      r.temp +=
        stepSize * (heat * 0.69 - (r.temp - c.airTemp) * cooling * 0.076);
      r.esc +=
        stepSize *
        (heat * (0.32 + 0.33 * r.level) -
          (r.esc - c.airTemp) * cooling * 0.095);
    }
    this.motor = speed / c.rotors;
    this.power(watts, cooling);
    return lift;
  }
  collide(after) {
    // Subtract free-flight acceleration before attributing a speed change to
    // contact. This keeps high thrust or sudden braking from damaging props.
    const predicted = this.f
      .multiplyScalar(stepSize / this.spec.kg)
      .add(this.vel);
    predicted.y -= stepSize * 9.81;
    this.impact = predicted.distanceTo(after);
    const c = this.config;
    const severity = this.impact / materials[c.material].strength;
    if (severity > 1.15) {
      // The rotor on the leading edge takes most of the impact.
      const hit = this.f.sub(after).applyQuaternion(this.inv).normalize();
      let closest = this.rotors[0];
      const alignment = (r) => r.x * hit.x + r.z * hit.z;
      for (const r of this.rotors)
        if (alignment(r) > alignment(closest)) closest = r;
      closest.damage = Math.min(
        100,
        closest.damage + (severity - 1.15) * (c.guard ? 4 : 14),
      );
    }
    if (severity > (c.guard ? 3.1 : 2.35)) this.end = "Удар о препятствие";
  }
  step([yaw, throttle, roll, pitch]) {
    if (this.end) return;
    const dt = stepSize,
      q = this.rot,
      v = this.vel,
      s = this.spec,
      body = this.body,
      prev = this.pos.toArray();
    const assisted = this.mode === "assist",
      acro = this.mode === "acro";
    this.euler.setFromQuaternion(q, "YXZ");
    this.inv.copy(q).invert();
    const level = assisted ? 0.4 : 0.83,
      rate = acro ? 4.6 : 3.1;
    const target = this.target.set(
      acro
        ? -pitch * rate
        : clamp((-pitch * level - this.euler.x) * 6, -rate, rate),
      -yaw * (assisted ? 1.7 : rate),
      acro
        ? -roll * rate
        : clamp((-roll * level - this.euler.z) * 6, -rate, rate),
    );
    if (!acro) {
      // Hold heading while banking. Convert YXZ Euler rates to body rates.
      this.heading += target.y * dt;
      const error = this.heading - this.euler.y;
      const y = target.y + 3 * Math.atan2(Math.sin(error), Math.cos(error));
      const bank = this.euler.z,
        nose = this.euler.x;
      target.set(
        target.x * Math.cos(bank) + y * Math.cos(nose) * Math.sin(bank),
        y * Math.cos(nose) * Math.cos(bank) - target.x * Math.sin(bank),
        target.z - y * Math.sin(nose),
      );
    }
    this.saturation = 0;
    this.control(target);
    const up = this.up.set(0, 1, 0).applyQuaternion(q);
    // Centered virtual throttle keeps the nominal hover point while the
    // top of its range falls with voltage. Acro has no attitude compensation.
    const ceiling = this.cell / 4.2;
    const mid = Math.min(ceiling, s.hover);
    const command = mid + throttle * (throttle > 0 ? ceiling - mid : mid);
    const collective = acro
      ? response(this.config.curve, command) * s.thrust
      : (s.kg * (9.81 + (throttle * (assisted ? 4 : 7) - v.y) * 4.2)) /
        Math.max(0.35, up.y);
    if (collective < 0 || collective > s.thrust) this.saturation |= 8;
    const lift = this.motors(clamp(collective, 0, s.thrust));
    const force = this.f.copy(up).multiplyScalar(lift);
    const [wx, wz] = windAt(
      this.config,
      this.wind,
      this.t,
      this.pos,
      this.obstacles,
    );
    const windX = v.x - wx,
      windZ = v.z - wz;
    const [depth, support, damping] = landing(this.config, this.pos, v);
    this.depth = depth;
    force.y += support * s.kg;
    force.x -= damping * v.x * s.kg;
    force.z -= damping * v.z * s.kg;

    const brake = assisted ? 1.05 : 0.18;
    force.x -=
      s.kg * brake * v.x + dragFactor(s, up.x) * windX * Math.abs(windX);
    force.z -=
      s.kg * brake * v.z + dragFactor(s, up.z) * windZ * Math.abs(windZ);
    force.y -= dragFactor(s, up.y) * v.y * Math.abs(v.y);
    body.resetForces(true);
    body.resetTorques(true);
    body.addForce(force, true);
    body.addTorque(this.torque.applyQuaternion(q), true);
    this.world.step();
    this.t += dt;
    this.pos.copy(body.translation());
    q.copy(body.rotation());
    const after = body.linvel();
    this.collide(after);
    let touch = this.depth > 0 ? "Опора" : "";
    for (const [collider, name] of this.parts)
      this.world.contactPairsWith(collider, (other) => {
        this.world.contactPair(collider, other, (m) => {
          if (m.numSolverContacts()) touch = name;
        });
      });
    if (touch && !this.contact) this.contacts.push(+this.t.toFixed(5));
    this.contact = touch;
    v.copy(after);
    const now = this.pos.toArray();
    if (Math.max(Math.abs(now[0]), Math.abs(now[2])) > 56 || now[1] > 36)
      this.end = "Вы вышли за границу площадки";
    if (this.battery <= 0) this.end = "Батарея разряжена";
    if (this.t > 300) this.end = "Время полёта истекло";
    if (!this.end && this.gates.length) {
      if (crosses(this.gates[this.index], prev, now)) {
        this.index++;
        this.splits.push(this.t);
        if (this.index === this.gates.length) this.end = "finish";
      }
    } else if (!this.end && this.hoverLesson) {
      this.hold =
        now[1] >= 5 &&
        now[1] < 12 &&
        Math.hypot(now[0], now[2] - start[2]) <= 6 &&
        Math.abs(v.y) < 0.6
          ? this.hold + dt
          : 0;
      if (this.hold >= 3) this.end = "finish";
    }
  }
  dispose() {
    this.world.free();
  }
}
