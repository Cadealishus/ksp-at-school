// Kerbin from far away: the ground the game drew, cloud shadows, clouds, the blue air
// and the northern lights, all in one go and at full sharpness. The formulas are the
// usual ones for light in air (Rayleigh, Mie, Schüler's Chapman approximation).
in vec2 ndc;
out vec4 outputColor;

// Everything is in metres from the planet's centre, and turns with the clouds.
uniform vec3 eye, rayX, rayY, rayZ, sun, pole;
uniform float radius, pixelAngle, time, unit, clouds, aurora, auroraByDay, shade;
uniform vec4 projection;
uniform sampler2D picture;                    // what the game has painted so far
uniform samplerCube planetTexture;
uniform sampler3D weatherTexture, shapeTexture;

const float AIR_TOP = 46000.0, AIR_HEIGHT = 4900.0, DUST_HEIGHT = 1800.0, CLOUD_HEIGHT = 5200.0;
const vec3 AIR = vec3(5.4e-6, 15.0e-6, 43.0e-6);
const float DUST = 5.0e-6, SUN = 12.0, EXPOSURE = 1.0;
const float RING = 0.46; // how far from the pole the lights are
const float LIGHTS_FROM = 46000.0, LIGHTS_TO = 116000.0;

vec2 hitSphere(vec3 ray, float size) {
  float r = length(eye), b = dot(eye, ray), d = b * b - (r - size) * (r + size);
  if (d < 0.0) return vec2(-1.0);
  d = sqrt(d);
  return vec2(-b - d, -b + d);
}

// How much air there is between a point and the sun, compared to straight up.
float chapman(float X, float h, float c) {
  float s = sqrt(X + h);
  if (c >= 0.0) return s / (s * c + 1.0) * exp(-h);
  float x0 = sqrt(1.0 - c * c) * (X + h);
  return 2.0 * sqrt(x0) * exp(min(X - x0, 30.0)) - s / (1.0 - s * c) * exp(-h);
}
vec3 sunThrough(float height, float mu) {
  float air = chapman(radius / AIR_HEIGHT, height / AIR_HEIGHT, mu) * AIR_HEIGHT, dust = chapman(radius / DUST_HEIGHT, height / DUST_HEIGHT, mu) * DUST_HEIGHT;
  return exp(-min(AIR * air + DUST * 1.1 * dust, vec3(60.0)));
}

// --- clouds, as a height map wrapped around the planet
float cloudField(vec3 up, float lod) {
  vec3 metres = up * radius;
  // Every size is turned another way, so the repeats never line up.
  const mat3 TURN = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60);
  vec3 p = TURN * metres, q = TURN * p;
  vec3 bend = textureLod(weatherTexture, metres / 830000.0, 0.0).xyz - 0.5;
  vec4 region = textureLod(planetTexture, normalize(up + bend * 0.05), max(lod - 5.0, 0.0));
  float big = textureLod(shapeTexture, metres / 720000.0 + bend * 0.06 + 0.3, max(lod - 5.0, 0.0)).r;
  float middle = textureLod(shapeTexture, p / 213000.0 + bend * 0.10, max(lod - 3.3, 0.0)).r;
  float small = textureLod(shapeTexture, q / 61000.0, max(lod - 1.5, 0.0)).r;
  float wet = region.x * 0.42 + region.y * 0.55 + region.a * 0.25;
  return wet * 0.62 + (big - 0.5) * 1.0 + (middle - 0.5) * 1.05 + (small - 0.5) * 0.60;
}
const float EDGE = 0.90;
float cover(float field) { return smoothstep(EDGE, EDGE + 0.16, field); }

vec3 cloudLight(vec3 up, float field, float lod) {
  float mu = dot(up, sun);
  vec3 aside = normalize(sun - up * mu + 1e-5);
  // Higher cloud towards the sun throws a shadow. It reaches further when the sun is low.
  float reach = clamp(1.0 / max(mu, 0.10), 1.0, 7.0), shade = 0.0;
  for (int i = 1; i <= 3; ++i) shade += max(0.0, cloudField(normalize(up + aside * float(i * i) * 0.0022 * (0.6 + 0.25 * reach)), lod) - field) * (1.25 - 0.25 * float(i));
  float lit = exp(-shade * 5.5) * (0.35 + 0.65 * smoothstep(EDGE, EDGE + 0.45, field));
  vec3 direct = SUN * pow(sunThrough(CLOUD_HEIGHT, mu), vec3(1.5)) * (0.45 + 0.55 * clamp(mu, 0.0, 1.0)) * smoothstep(-0.08, 0.10, mu);
  vec3 sky = vec3(0.35, 0.60, 1.0) * 1.1 * smoothstep(-0.15, 0.5, mu) + vec3(0.0018, 0.0022, 0.0034) * 4.0;
  return (direct * lit * 0.115 + sky * 0.22);
}

// Smooth random values around a circle, without a seam.
float around(float turn, float count) {
  float x = (turn / 6.2831853 + 0.5) * count, i = floor(x), f = x - i;
  vec2 r = fract(sin(mod(vec2(i, i + 1.0), count) * 127.1 + count) * 43758.5453);
  return mix(r.x, r.y, f * f * (3.0 - 2.0 * f));
}

// --- northern lights: a curtain that stands on a wavy ring around the pole
vec3 curtain(vec3 ray, float from, float limit, float root) {
  vec3 side = normalize(cross(pole, vec3(0.31, 0.2, 0.93))), other = cross(pole, side);
  float angle = RING, t = -1.0, turn = 0.0;
  for (int i = 0; i < 3; ++i) {
    float k = cos(angle) * cos(angle), A = dot(ray, pole), B = dot(eye, pole), a = A * A - k, b = A * B - k * dot(eye, ray), c = B * B - k * dot(eye, eye), d = b * b - a * c;
    if (d < 0.0) return vec3(0.0);
    t = (-b + root * sqrt(d)) / a;
    vec3 p = eye + ray * t;
    if (dot(p, pole) < 0.0) return vec3(0.0);
    turn = atan(dot(p, other), dot(p, side));
    angle = RING + 0.030 * sin(turn * 3.0 + time * 0.011) + 0.014 * sin(turn * 11.0 - time * 0.023) + 0.006 * sin(turn * 29.0 + time * 0.05);
  }
  if (t < from || t > limit) return vec3(0.0);
  vec3 p = eye + ray * t;
  float r = length(p), h = (r - radius - LIGHTS_FROM) / (LIGHTS_TO - LIGHTS_FROM);
  if (h < 0.0 || h > 1.0) return vec3(0.0);
  float drift = turn + 0.02 * sin(time * 0.05 + turn * 5.0), rays = around(drift, 62.0), thin = around(drift + time * 0.0006, 260.0);
  float bright = (0.16 + smoothstep(0.25, 0.90, around(turn - time * 0.001, 17.0) * 0.45 + rays * 0.70)) * (0.35 + 0.65 * thin) * (0.65 + 0.35 * around(drift, 900.0));
  float tall = mix(0.45, 1.3, smoothstep(0.2, 0.9, rays));
  float green = smoothstep(0.0, 0.06, h) * (1.0 - smoothstep(0.22 * tall, 0.55 * tall, h)), red = smoothstep(0.35, 0.60, h) * (1.0 - smoothstep(0.65, 1.0, h)) * smoothstep(0.62, 0.95, around(drift + 0.4, 47.0)) * thin;
  // Where the curtain bends away from us it would stop like a cut. Let it fade instead.
  bright *= smoothstep(0.02, 0.30, abs(dot(ray, normalize(pole * dot(p, pole) - cos(angle) * cos(angle) * p))));
  float night = mix(auroraByDay, 1.0, smoothstep(0.32, -0.12, dot(p / r, sun)));
  return (vec3(0.10, 0.62, 0.06) * green + vec3(0.60, 0.03, 0.13) * red * 0.6) * bright * night;
}

float toDepth(float along) {
  float z = max(along, 1.0) / length(vec3(ndc.x * projection.z, ndc.y * projection.w, 1.0)) / unit;
  return clamp((projection.x * -z + projection.y) / z * 0.5 + 0.5, 0.0, 1.0);
}

void main() {
  vec3 ray = normalize(rayX * ndc.x + rayY * ndc.y + rayZ);
  vec2 shell = hitSphere(ray, radius + LIGHTS_TO), ground = hitSphere(ray, radius), deck = hitSphere(ray, radius + CLOUD_HEIGHT), air = hitSphere(ray, radius + AIR_TOP);
  if (shell.y < 0.0) discard;
  // Just in front of the planet, so whatever floats closer stays in front.
  gl_FragDepth = toDepth(max(shell.x, 1.0) * 0.999);

  vec3 before = texelFetch(picture, ivec2(gl_FragCoord.xy), 0).rgb, linear = pow(before, vec3(2.2));
  bool planet = ground.x > 0.0;
  vec3 light = planet ? -log(1.0 - min(linear, 0.985)) / EXPOSURE : vec3(0.0);
  float end = planet ? ground.x : shell.y, clouded = 0.0;
  if (planet) {
    vec3 up = (eye + ray * ground.x) / radius;
    float mu = dot(up, sun);
    // The game lights the ground without air. Real sunlight turns red, then runs out.
    light *= mix(0.15, 1.0, smoothstep(0.02, 0.40, -dot(up, ray))); // the game draws its own rim
    light *= 0.58 * sunThrough(0.0, mu) / max(sunThrough(0.0, 1.0).g, 0.1) + 0.010;
    if (clouds > 0.0) {
      float lod = max(0.0, log2(pixelAngle * ground.x / 150.0));
      vec3 above = normalize(up + (sun - up * mu) * CLOUD_HEIGHT / radius / max(mu, 0.16));
      light *= 1.0 - 0.62 * clouds * cover(cloudField(above, lod + 0.7)) * smoothstep(-0.05, 0.15, mu);
    }
  }
  if (clouds > 0.0 && deck.x > 0.0) {
    vec3 up = normalize(eye + ray * deck.x);
    float slant = max(-dot(up, ray), 0.04), lod = max(0.0, log2(pixelAngle * deck.x / 150.0) + 0.5);
    float field = cloudField(up, lod), alpha = 1.0 - pow(1.0 - 0.96 * cover(field), clamp(0.45 / slant, 1.0, 3.0));
    alpha *= clouds * smoothstep(0.03, 0.13, slant);
    if (alpha > 0.003) {
      light = mix(light, cloudLight(up, field, lod), alpha);
      clouded = alpha;
      end = mix(end, deck.x, alpha);
    }
  }

  // The air between us and that.
  float from = max(air.x, 0.0), to = planet ? end : (air.y > 0.0 ? air.y : 0.0);
  vec3 through = vec3(1.0), glow = vec3(0.0);
  if (to > from) {
    const int STEPS = 16;
    float size = (to - from) / float(STEPS), c = dot(ray, sun), g = 0.78;
    float phaseAir = 0.0596831 * (1.0 + c * c), phaseDust = 0.1193662 * (1.0 - g * g) * (1.0 + c * c) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5));
    vec3 depth = vec3(0.0);
    for (int i = 0; i < STEPS; ++i) {
      // Most of the air is low, so look there more often.
      vec3 p = eye + ray * (from + (float(i) + 0.5) * size);
      float r = length(p), h = r - radius, mu = dot(p / r, sun), thick = exp(-h / AIR_HEIGHT) * size, dusty = exp(-h / DUST_HEIGHT) * size;
      vec3 step_ = AIR * thick + DUST * 1.1 * dusty;
      vec3 sunny = sunThrough(max(h, 0.0), mu) * exp(-(depth + 0.5 * step_));
      float again = 0.025 * smoothstep(-0.12, 0.5, mu); // light that bounced around before
      glow += sunny * (AIR * thick * phaseAir + DUST * dusty * phaseDust) + AIR * thick * again * exp(-(depth + 0.5 * step_)) * 0.6;
      depth += step_;
    }
    through = exp(-depth);
    glow *= SUN;
  }
  light = light * through + glow;

  if (aurora > 0.0) {
    float limit = planet ? ground.x : 1e9;
    light += aurora * (curtain(ray, shell.x, limit, 1.0) + curtain(ray, shell.x, limit, -1.0)) * 0.9;
  }
  // Deep shadows, like a photo that is exposed for the bright side.
  float luma = dot(light, vec3(0.25, 0.55, 0.20));
  light *= (luma + 0.004) / (luma + 0.055);
  light = max(mix(vec3(dot(light, vec3(0.25, 0.55, 0.20))), light, 1.18), 0.0);
  vec3 color = pow(1.0 - exp(-light * EXPOSURE * 1.12), vec3(1.0 / 2.2));
  // A soft shadow where the menus lie over the planet, or nobody can read them.
  float beside = (ndc.x * projection.z / projection.w + 0.46) / 0.80;
  color *= 1.0 - shade * exp(-beside * beside * beside * beside);
  if (!planet) color = 1.0 - (1.0 - color) * (1.0 - before * through * (1.0 - clouded)); // the stars behind it
  outputColor = vec4(color + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0, 1.0);
}
