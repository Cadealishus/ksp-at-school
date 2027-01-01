// Walks along each view ray through the cloud layers. The density, the layers and
// the light inside the clouds are ported from @takram/three-clouds (MIT, Shota
// Matsuda). The planet map, the sun and sky colours and the step sizes are made
// for KSP, whose planets are ten times smaller than ours.
in vec2 ndc;
layout(location = 0) out vec4 outputColor;  // light, and how much it covers
layout(location = 1) out float outputDepth; // distance to the cloud, in metres

// Everything is in metres from the planet's centre, and turns with the clouds.
uniform vec3 eye, rayX, rayY, rayZ, sun;
uniform float radius, pixelAngle, maxDistance, noiseShift;
uniform vec3 shapeOffset;
uniform vec4 coverage;                       // low, mid, high clouds and haze
uniform vec3 sunColor, skyColor, airColor;
uniform float airHeight;                     // the air is e times thinner every so many metres

uniform samplerCube planetTexture;
uniform sampler3D weatherTexture, shapeTexture, detailTexture;
uniform sampler2D turbulenceTexture;

// Where the low, the tall and the high clouds start and end, in metres. The game's
// own clouds.cfg decides. Storms grow taller than the rest.
uniform vec4 layerFrom, layerTo;
uniform float cloudsFrom, cloudsTo, stormTop;
const vec4 DENSITY = vec4(0.14, 0.14, 0.0035, 0.0);
const vec4 SHAPE_AMOUNT = vec4(1.0, 1.0, 0.4, 0.0), DETAIL_AMOUNT = vec4(1.0, 1.0, 0.0, 0.0);
const vec4 FILTER = vec4(0.6, 0.6, 0.5, 0.5);
const float WEATHER_SIZE = 42000.0, SHAPE_REPEAT = 0.0003, DETAIL_REPEAT = 0.006;

struct Weather { vec4 height; vec4 density; };

// lod: how blurry to read the textures, so far clouds do not flicker
Weather sampleWeather(vec3 position, vec3 up, float height, float lod) {
  Weather w;
  vec4 region = textureLod(planetTexture, up, max(0.0, lod - 7.0));
  w.height = remapClamped(vec4(height), layerFrom, vec4(layerTo.x, mix(layerTo.y, stormTop, region.a), layerTo.zw));
  vec4 local = textureLod(weatherTexture, up * (radius / WEATHER_SIZE), max(0.0, lod - 3.5));
  vec4 amount = vec4(region.xyz * coverage.xyz, 0.0);
  // Clouds are round towards the top.
  vec4 x = clamp(pow(w.height, vec4(0.35)) * 2.0 - 1.0, -1.0, 1.0);
  vec4 factor = 1.0 - amount * (1.0 - x * x);
  w.density = remapClamped(mix(vec4(local.xyz, 0.0), vec4(1.0), FILTER), factor, factor + FILTER) * step(1e-4, amount);
  return w;
}

float sampleExtinction(Weather w, vec3 position, vec3 up, float lod) {
  vec4 density = w.density;
  vec3 turbulence = vec3(0.0);
  #ifdef TURBULENCE
  if (lod < 2.0) turbulence = 260.0 * (texture(turbulenceTexture, (position.xz + position.y) * 0.00045).rgb * 2.0 - 1.0) * dot(density, remapClamped(w.height, vec4(0.3), vec4(0.0)));
  #endif
  float shape = textureLod(shapeTexture, (position + turbulence) * SHAPE_REPEAT + shapeOffset, lod).r;
  density = remapClamped(density, vec4(1.0 - shape) * SHAPE_AMOUNT, vec4(1.0));
  #ifdef DETAIL
  if (lod < 2.5) {
    float detail = textureLod(detailTexture, (position + turbulence) * DETAIL_REPEAT, lod).r;
    // Fluffy at the top and wispy at the bottom.
    vec4 modifier = mix(vec4(pow(detail, 6.0)), vec4(1.0 - detail), remapClamped(w.height, vec4(0.2), vec4(0.4)));
    modifier *= DETAIL_AMOUNT * (1.0 - smoothstep(1.5, 2.5, lod));
    density = remapClamped(density * 2.0, modifier * 0.5, vec4(1.0));
  } else
  #endif
  density = saturate(density * 2.0);
  density = saturate(density * DENSITY * (0.75 * w.height + 0.25));
  return density.x + density.y + density.z;
}

float sunDepth(vec3 position, float lod, float jitter) {
  float size = 90.0, along = size * jitter, depth = 0.0;
  for (int i = 0; i < SUN_STEPS; ++i) {
    vec3 p = position + sun * along;
    float r = length(p); vec3 up = p / r; float height = r - radius;
    if (height > cloudsTo) break;
    Weather w = sampleWeather(p, up, height, lod);
    if (any(greaterThan(w.density, vec4(1e-5)))) depth += sampleExtinction(w, p, up, lod + 0.5 * float(i)) * size;
    along += size;
    size *= 2.0;
  }
  return depth;
}

vec2 henyeyGreenstein(vec2 g, float cosTheta) {
  vec2 g2 = g * g;
  return RECIPROCAL_PI4 * ((1.0 - g2) / max(vec2(1e-7), pow(1.0 + g2 - 2.0 * g * cosTheta, vec2(1.5))));
}

// Light that bounced around inside the cloud, as a sum of ever weaker and more
// even copies of the direct light.
float multipleScattering(float depth, float cosTheta) {
  float sum = 0.0, scale = 1.0;
  for (int i = 0; i < OCTAVES; ++i) {
    sum += scale * exp(-depth * scale) * dot(henyeyGreenstein(vec2(0.7, -0.2) * scale, cosTheta), vec2(0.5));
    scale *= 0.5;
  }
  return sum;
}

// How much of the sun gets through the air to this height. Low sun is red.
vec3 sunlightAt(float mu, float height) {
  float dip = sqrt(max(0.0, 2.0 * height / radius));
  float air = exp(-max(height, 0.0) / airHeight) / (max(mu, 0.0) + 0.15 * pow(max(93.885 - degrees(acos(clamp(mu, 0.0, 1.0))), 1.0), -1.253));
  return sunColor * exp(-airColor * min(air, 38.0)) * smoothstep(-dip - 0.03, -dip + 0.03, mu);
}
vec3 skylightAt(float mu) {
  vec3 day = skyColor * smoothstep(-0.12, 0.35, mu);
  vec3 dusk = vec3(0.30, 0.16, 0.12) * exp(-pow((mu + 0.02) / 0.11, 2.0)) * 0.6;
  return day + dusk + vec3(0.006, 0.009, 0.018);
}

// First and second place where the ray meets a sphere. -1 if it misses.
vec2 hitSphere(float r, vec3 origin, vec3 ray, float size) {
  float b = dot(origin, ray), c = (r - size) * (r + size), d = b * b - c;
  if (d < 0.0) return vec2(-1.0);
  d = sqrt(d);
  return vec2(-b - d, -b + d);
}

void main() {
  outputColor = vec4(0.0);
  outputDepth = 1e7;
  vec3 view = rayX * ndc.x + rayY * ndc.y + rayZ;
  vec3 ray = normalize(view);
  float eyeRadius = length(eye), eyeHeight = eyeRadius - radius;

  // The part of the ray that is inside the clouds.
  vec2 ground = hitSphere(eyeRadius, eye, ray, radius), inner = hitSphere(eyeRadius, eye, ray, radius + cloudsFrom), outer = hitSphere(eyeRadius, eye, ray, radius + cloudsTo);
  if (outer.y < 0.0) return;
  float from = max(outer.x, 0.0), to = outer.y;
  if (eyeHeight < cloudsFrom) { if (ground.x > 0.0) return; from = max(from, inner.y); }
  else if (inner.x > 0.0) to = inner.x;
  to = min(to, from + maxDistance);
  if (to <= from) return;

  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + noiseShift);
  float cosTheta = dot(ray, sun);
  float footprint = pixelAngle * from;
  // Fine steps nearby. From far away a step need not be finer than a few pixels.
  float size = max(MIN_STEP + 0.006 * from, (to - from) / float(STEPS) * 0.6);
  size = min(size, 900.0);
  float along = from + size * jitter;
  vec3 light = vec3(0.0);
  float clear = 1.0, depthSum = 0.0, depthWeight = 0.0;

  for (int i = 0; i < STEPS; ++i) {
    if (along > to || clear < 0.012) break;
    vec3 position = eye + ray * along;
    float r = length(position), height = r - radius;
    vec3 up = position / r;
    float lod = max(0.0, log2(pixelAngle * along / 60.0));
    Weather w = sampleWeather(position, up, height, lod);
    if (!any(greaterThan(w.density, vec4(1e-5)))) { along += size * 1.6; size *= 1.012; continue; }

    float extinction = sampleExtinction(w, position, up, lod);
    if (extinction > 1e-5) {
      float mu = dot(up, sun);
      vec3 sunlight = sunlightAt(mu, height);
      vec3 radiance = skylightAt(mu) * RECIPROCAL_PI4 * (0.5 + 0.5 * saturate(height / layerTo.y)) * 2.0;
      // Light that comes back up from the ground.
      radiance += 0.05 * sunlight * saturate(mu) * RECIPROCAL_PI4 * (1.0 - 0.7 * saturate(height / layerTo.y));
      if (max(sunlight.r, sunlight.b) > 1e-3) radiance += sunlight * multipleScattering(sunDepth(position, lod, jitter), cosTheta);
      radiance *= extinction;
      radiance *= 1.0 - 0.8 * exp(-extinction * 150.0); // darker where the cloud is thin and lit from behind

      float through = exp(-extinction * size);
      light += clear * (radiance - radiance * through) / max(extinction, 1e-7);
      clear *= through;
      depthSum += along * clear * (1.0 - through + 1e-3);
      depthWeight += clear * (1.0 - through + 1e-3);
    }
    size *= 1.012;
    along += size;
  }
  float alpha = saturate((1.0 - clear) / 0.988);
  if (alpha <= 0.0) return;
  float front = depthSum / depthWeight;

  // Far clouds melt into the air in front of them.
  vec2 airShell = hitSphere(eyeRadius, eye, ray, radius + 22000.0);
  float airFrom = max(airShell.x, 0.0), airPath = max(front - airFrom, 0.0);
  float a = exp(-max(length(eye + ray * airFrom) - radius, 0.0) / airHeight), b = exp(-max(length(eye + ray * front) - radius, 0.0) / airHeight);
  float haze = exp(-airPath * mix(a, b, 0.5) * coverage.w);
  outputColor = vec4(light, alpha) * haze;
  outputDepth = front;
}
