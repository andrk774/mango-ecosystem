import * as T from "three";
import { visual, gentle } from "./worlds.mjs";
import { note } from "./ui.mjs";
export function filter(renderer, canvas) {
  const target = new T.WebGLRenderTarget(1, 1, { depthBuffer: true }),
    scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  target.texture.colorSpace = T.SRGBColorSpace;
  const uniforms = {
    frame: { value: target.texture },
    clock: { value: 0 },
    strength: { value: 0 },
    bend: { value: 0 },
    rain: { value: 0 },
    analog: { value: 0 },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 vUv;
 void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
 varying vec2 vUv;
 uniform sampler2D frame;
 uniform float clock,strength,bend,rain,analog;
 float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
 void main(){
  vec2 p=2.*vUv-1.;
  vec2 uv=.5+.5*p*(1.+bend*dot(p,p))/(1.+bend);
  float tick=floor(clock*24.);
  float noise=hash(floor(uv*vec2(1024.,620.))+tick);
  if(rain>.0){
    vec2 tile=uv*vec2(19.,11.);
    tile.y+=clock*.62;
    vec2 cell=floor(tile);
    vec2 droplet=fract(tile)-.5;
    float drop=(1.-smoothstep(.03,.16,length(droplet)))*step(.67,hash(cell));
    uv-=droplet*drop*.033;
  }
  float shift=hash(vec2(floor(uv.y*330.),tick))-.5;
  if(analog>.5)uv.x+=strength*shift*.019;
  else if(hash(floor(uv*vec2(23.,14.))+tick)<.13*strength)uv=floor(uv*53.)/53.;
  vec3 color=texture2D(frame,uv).rgb;
  if(analog>.5){
   color.r=texture2D(frame,uv+vec2(.004*strength,0.)).r;
   color+=strength*((noise-.5)*.24+.042*sin(uv.y*1100.));
  }
  if(any(greaterThan(abs(uv-.5),vec2(.5))))color=vec3(0.);
  gl_FragColor=vec4(color,1.);
  #include <colorspace_fragment>
 }`,
  });
  scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), material));
  const stereo = new T.StereoCamera();
  stereo.aspect = 0.5;
  stereo.eyeSep = 0.064;
  function render(scene3D, camera, fpv, time) {
    if (renderer.xr.isPresenting || !fpv)
      return renderer.render(scene3D, camera);
    const rain = ["rain", "storm"].includes(visual.weather);
    if (visual.stereo) {
      camera.updateMatrixWorld();
      stereo.update(camera);
      const { width: w, height: h } = renderer.getSize(new T.Vector2());
      renderer.setScissorTest(true);
      for (const [i, eye] of [stereo.cameraL, stereo.cameraR].entries()) {
        renderer.setViewport(w * 0.5 * i, 0, w * 0.5, h);
        renderer.setScissor(w * 0.5 * i, 0, w * 0.5, h);
        renderer.render(scene3D, eye);
      }
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, w, h);
      return;
    }
    if (gentle() || (!rain && !visual.warp && visual.signal === "clean"))
      return renderer.render(scene3D, camera);
    target.setSize(canvas.width, canvas.height);
    renderer.setRenderTarget(target);
    renderer.render(scene3D, camera);
    renderer.setRenderTarget(null);
    uniforms.rain.value = rain ? 1 : 0;
    uniforms.strength.value =
      visual.signal === "clean" ? 0 : visual.noise * 0.01;
    uniforms.analog.value = visual.signal === "analog" ? 1 : 0;
    uniforms.bend.value = visual.warp * 0.01;
    uniforms.clock.value = time;
    renderer.render(scene, cam);
  }
  render.dispose = () => {
    target.dispose();
    scene.children[0].geometry.dispose();
    material.dispose();
  };
  return render;
}
// WebGPU is an optional output/contrast pass. The scene itself stays in WebGL2.
export function gpuOutput(canvas) {
  let destination,
    device,
    render,
    busy = false,
    error = false;
  async function setup() {
    busy = true;
    try {
      const adapter = await navigator.gpu.requestAdapter();
      device = await adapter.requestDevice();
      if (error) {
        device.destroy();
        return;
      }
      destination = document.createElement("canvas");
      destination.id = "gpu";
      canvas.after(destination);
      const ctx = destination.getContext("webgpu"),
        format = navigator.gpu.getPreferredCanvasFormat();
      ctx.configure({ device, format, alphaMode: "opaque" });
      const module = device.createShaderModule({
        code: `
   @vertex fn vs(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
    let p=array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3));return vec4f(p[i],0,1);
   }
   @group(0) @binding(0) var frame:texture_2d<f32>;
   @fragment fn fs(@builtin(position) p:vec4f)->@location(0) vec4f{
    let rgb=textureLoad(frame,vec2i(p.xy),0).rgb;
    return vec4f((rgb-.5)*1.045+.5,1);
   }`,
      });
      const pipe = await device.createRenderPipelineAsync({
        layout: "auto",
        vertex: { module, entryPoint: "vs" },
        fragment: { module, entryPoint: "fs", targets: [{ format }] },
      });
      let tex, bind;
      render = () => {
        if (
          !tex ||
          canvas.width !== destination.width ||
          canvas.height !== destination.height
        ) {
          tex?.destroy();
          destination.width = canvas.width;
          destination.height = canvas.height;
          tex = device.createTexture({
            size: [canvas.width, canvas.height],
            format: "rgba8unorm",
            usage:
              GPUTextureUsage.TEXTURE_BINDING |
              GPUTextureUsage.COPY_DST |
              GPUTextureUsage.RENDER_ATTACHMENT,
          });
          bind = device.createBindGroup({
            layout: pipe.getBindGroupLayout(0),
            entries: [{ binding: 0, resource: tex.createView() }],
          });
        }
        device.queue.copyExternalImageToTexture(
          { source: canvas },
          { texture: tex },
          [canvas.width, canvas.height],
        );
        const encoder = device.createCommandEncoder(),
          pass = encoder.beginRenderPass({
            colorAttachments: [
              {
                view: ctx.getCurrentTexture().createView(),
                loadOp: "clear",
                storeOp: "store",
                clearValue: [0, 0, 0, 1],
              },
            ],
          });
        pass.setPipeline(pipe);
        pass.setBindGroup(0, bind);
        pass.draw(3);
        pass.end();
        device.queue.submit([encoder.finish()]);
      };
      device.lost.then(fail);
      device.onuncapturederror = fail;
    } catch {
      fail();
    } finally {
      busy = false;
    }
  }
  function fail() {
    if (error) return;
    error = true;
    destination?.remove();
    note("WebGPU недоступен. Продолжаем в WebGL 2");
  }
  const present = () => {
    if (error) return;
    if (destination) destination.hidden = !visual.gpu || !render;
    if (!visual.gpu || busy) return;
    try {
      if (render) render();
      else setup();
    } catch {
      fail();
    }
  };
  present.dispose = () => {
    error = true;
    destination?.remove();
    device?.destroy();
  };
  return present;
}
export function atmosphere(
  root,
  scene,
  sun,
  hemi,
  sky,
  place,
  renderer,
  hour,
  eco = false,
) {
  const { weather, quality, clock } = visual;
  const mode =
    clock === "auto"
      ? [3, 4, 18].includes(place)
        ? "night"
        : [2, 6, 11].includes(place)
          ? "sunset"
          : "day"
      : clock;
  const precip = ["rain", "snow", "storm"].includes(weather),
    snow = weather === "snow";
  const vec = new T.Vector3(),
    mid = new T.Color(),
    warm = new T.Color(0xff9251);
  const make = (n, span, size, color) => {
    const coords = new Float32Array(n * 3);
    for (let i = 0; i < coords.length; i++)
      coords[i] = (Math.random() - 0.5) * span;
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.BufferAttribute(coords, 3));
    const points = new T.Points(
      geo,
      new T.PointsMaterial({
        size,
        color,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
    root.add(points);
    return points;
  };
  const dust = make(115, 2, 0.075, 0xffdfba),
    rain =
      precip &&
      make(quality === "eco" ? 660 : 2800, 72, snow ? 0.19 : 0.09, 0xedf8ff);
  const color0 = sky.zen.value.clone(),
    color1 = sky.mid.value.clone(),
    color2 = sky.low.value.clone(),
    blue = new T.Color(0x071331),
    dark = new T.Color(0x384773);
  const light =
    !eco && (quality === "high" || (quality === "auto" && innerWidth >= 900));
  renderer.shadowMap.enabled = light;
  sun.castShadow = light;
  if (light) {
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.bias = -0.0005;
    Object.assign(sun.shadow.camera, {
      left: -79,
      right: 79,
      top: 79,
      bottom: -79,
      far: 310,
    });
    sun.shadow.camera.updateProjectionMatrix();
  }
  let prev = 0,
    avg = 1;
  return (time, s, home) => {
    const dt = Math.max(0, Math.min(0.12, time - prev));
    prev = time;
    const phase =
      hour != null
        ? ((hour - 6) * Math.PI) / 12
        : mode === "cycle"
          ? (time * Math.PI) / 90
          : ({ night: 4.5, day: 1.4, dawn: 0.06, sunset: 3.07 }[mode] ?? 1.4);
    const elevation = Math.sin(phase),
      night = T.MathUtils.clamp((0.14 - elevation) * 1.6, 0, 1),
      sunset = (1 - Math.min(1, Math.abs(elevation) * 2.2)) * (1 - night);
    const flash =
      !gentle() && weather === "storm" && time % 11.3 < 0.18 ? 1 : 0;
    sky.zen.value.copy(color0).lerp(blue, night);
    sky.mid.value.copy(color1).lerp(warm, sunset).lerp(blue, night);
    sky.low.value
      .copy(color2)
      .lerp(warm, sunset * 0.85)
      .lerp(dark, night);
    sky.sunPos.value.set(Math.cos(phase), elevation * 0.52, -0.95).normalize();
    sky.glow.value = 1 - night;
    sun.position.set(Math.cos(phase) * 90, Math.max(18, elevation * 97), 55);
    sun.intensity = 2.02 * (1 - night * 0.93) + flash * 3;
    sun.color.setHex(0xffefd6).lerp(warm, sunset * 0.6);
    hemi.intensity = 1.61 - night * 1.04 + flash;
    scene.fog.color.copy(sky.low.value);
    scene.fog.density =
      weather === "fog"
        ? 0.021 + Math.sin(time * 0.19) * 0.004
        : precip
          ? 0.008
          : 0.00385;
    avg += (1 + night * 0.49 - flash * 0.25 - avg) * Math.min(1, dt * 2);
    renderer.toneMappingExposure = visual.exposure ? avg : 1;
    dust.visible = !home && s[1] < 1.4;
    dust.position.set(s[0], 0.1, s[2]);
    dust.rotation.y = time * 2.7;
    dust.scale.set(2, 0.6, 2);
    if (rain) {
      const pos = rain.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - dt * (snow ? 4 : 25);
        if (y < -36) y += 72;
        pos.setY(i, y);
        if (snow) {
          let x = pos.getX(i) + dt * 5;
          pos.setX(i, x > 36 ? x - 72 : x);
        }
      }
      pos.needsUpdate = true;
      rain.position.set(s[0], home ? 45 : s[1], s[2]);
    }
    return night;
  };
}
