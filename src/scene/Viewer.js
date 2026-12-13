import * as THREE from 'three';
import { TerrainModel } from './terrain/TerrainModel.js';
import { StyleMap } from './terrain/StyleMap.js';
import { Terrain } from './terrain/Terrain.js';
import { Forest } from './nature/Forest.js';
import { Villages } from './nature/Villages.js';
import { Atmosphere } from './fx/Atmosphere.js';
import { Clouds } from './fx/Clouds.js';
import { Precipitation } from './fx/Precipitation.js';
import { Landmarks } from './Landmarks.js';
import { Climbers } from './Climbers.js';
import { RouteLayer } from './routes/RouteLayer.js';
import { RouteProfile } from './routes/RouteProfile.js';
import { CameraRig, followFrame } from './CameraRig.js';
import { LabelLayer } from './LabelLayer.js';
import { LOW_POWER } from './toon.js';
import { snowProfile } from '../services/weather.js';

/** Extra graten waar bij harde wind sneeuwpluimen van waaien (naast alle toppen). */
const SPINDRIFT_IDS = ['dome_du_gouter', 'vallot', 'glacier_gp', 'tacul', 'maudit'];

/**
 * De 3D-wereld: bouwt per massief terrein, bos, dorpjes, hutten, routes en klimmers,
 * en vertaalt app-toestand (route, voortgang, sfeer, weer) naar de scène.
 */
export class Viewer {
  constructor({ host, labelHost, scenes, onSelectLandmark, onCameraTakeover }) {
    this.host = host;
    this.scenes = scenes;
    this.onSelectLandmark = onSelectLandmark;
    this.onFrame = null;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LOW_POWER ? 1.5 : 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.classList.add('viewer-canvas');
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.3, 850);
    this.camera.position.set(-64, 42, 64);

    this.atmosphere = new Atmosphere(this.scene);
    this.rig = new CameraRig(this.camera, this.renderer.domElement, { onUserMove: () => onCameraTakeover?.() });
    this.labels = new LabelLayer(labelHost, { onSelect: (id) => this.onSelectLandmark?.(id) });

    this.world = null;
    this.profile = null;
    this.progress = 0;
    this.following = false;
    this.weather = null;
    this.snowScale = 1;
    this.contours = false;
    this.weatherZones = { show: false, freezingLevel: 3450, activeZone: -1 };
    /** Kaartstijl: 'cartoon' (geschilderd) of 'satellite' (echt luchtbeeld). */
    this.mapStyle = 'cartoon';
    this.texLoader = new THREE.TextureLoader();
    this.satCache = new Map();
    this.maxAniso = Math.min(LOW_POWER ? 4 : 12, this.renderer.capabilities.getMaxAnisotropy());
    /** Optioneel: () => ({ top, bottom }) in px die bovenbalk en dock innemen (voor het kadreren). */
    this.getInsets = null;
    this.clock = new THREE.Clock();

    this.#bindPicking();
    this.resizeObserver = new ResizeObserver(() => this.#resize());
    this.resizeObserver.observe(host);
    this.#resize();
    this.renderer.setAnimationLoop(() => this.#frame());
  }

  async loadData() {
    const [dem, routes] = await Promise.all([
      fetch('./data/dem-pack.json').then((r) => r.json()),
      fetch('./data/real-routes.json?v=2')
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({})),
    ]);
    this.demPack = dem;
    this.realRoutes = routes;
  }

  get sceneConfig() {
    return this.world?.config;
  }

  // ── wereld opbouwen ─────────────────────────────────────────────────────

  async setScene(sceneId) {
    const config = this.scenes[sceneId];
    const model = new TerrainModel(sceneId, this.demPack[sceneId]);
    // satellietbeeld meteen mee laden als die stijl actief is (geen cartoonflits)
    const [styleMap, satTex] = await Promise.all([
      StyleMap.load(`./data/style-${sceneId}.png`),
      this.mapStyle === 'satellite' ? this.#satTextures(sceneId) : null,
    ]);
    this.#disposeWorld();

    const terrain = new Terrain(model, styleMap, config.villages);
    const forest = new Forest(model, styleMap);
    const villages = new Villages(model, config.villages);
    const landmarks = new Landmarks(model, config);
    const routes = new RouteLayer(model, config, this.realRoutes);
    routes.setResolution(this.width, this.height);
    const climbers = new Climbers(model);
    const clouds = new Clouds(model);
    const precip = new Precipitation(model);
    precip.setViewport(this.height, this.renderer.getPixelRatio());

    const anchors = config.landmarks
      .filter((lm) => lm.type === 'summit' || SPINDRIFT_IDS.includes(lm.id))
      .map((lm) => model.latLonToWorld(lm.lat, lm.lon, 0.4));
    precip.setAnchors(anchors);

    const group = new THREE.Group();
    group.add(terrain.group, forest.group, villages.group, landmarks.group, routes.group, climbers.group, clouds.group, precip.group);
    this.scene.add(group);

    this.world = { id: sceneId, config, model, styleMap, group, terrain, forest, villages, landmarks, routes, climbers, clouds, precip };
    this.rig.setModel(model);
    terrain.setContours(this.contours);
    terrain.setWeatherZones(this.weatherZones);
    if (this.weather) this.setWeather(this.weather, this.snowScale);
    if (this.mapStyle === 'satellite' && !satTex) this.mapStyle = 'cartoon'; // beeld ontbreekt
    this.#applyMapStyle(this.mapStyle === 'satellite' ? satTex : null);
    return this.world;
  }

  // ── kaartstijl ──────────────────────────────────────────────────────────

  /** Wisselt tussen cartoon en satelliet; geeft de stijl terug die echt actief werd. */
  async setMapStyle(style) {
    this.mapStyle = style === 'satellite' ? 'satellite' : 'cartoon';
    const w = this.world;
    if (!w) return this.mapStyle;
    let tex = null;
    if (this.mapStyle === 'satellite') {
      tex = await this.#satTextures(w.id);
      if (this.world !== w) return this.mapStyle; // intussen van massief gewisseld
      if (!tex) this.mapStyle = 'cartoon';
    }
    this.#applyMapStyle(tex);
    return this.mapStyle;
  }

  #applyMapStyle(tex) {
    const w = this.world;
    const sat = Boolean(tex) && this.mapStyle === 'satellite';
    w.terrain.setStyle(sat ? 'satellite' : 'cartoon', tex);
    // bos en dorpjes staan al op de foto; wolken zonder inktrand
    w.forest.group.visible = !sat;
    w.villages.group.visible = !sat;
    w.clouds.setStyle(sat ? 'satellite' : 'cartoon');
  }

  /** Satellietfoto + z14-reliëfkaart van een massief (één keer per massief geladen). */
  #satTextures(sceneId) {
    if (!this.satCache.has(sceneId)) {
      const entry = this.demPack[sceneId] || {};
      const load = (url, srgb) =>
        this.texLoader.loadAsync(url).then((t) => {
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.anisotropy = this.maxAniso;
          this.renderer.initTexture(t); // nu uploaden i.p.v. midden in een animatie
          return t;
        });
      const promise = Promise.all([load(entry.satMap || `./data/sat-${sceneId}.jpg`, true), load(entry.detailMap || `./data/detail-${sceneId}.png`, false)])
        .then(([sat, detail]) => ({ sat, detail }))
        .catch((err) => {
          console.warn('Satellietbeeld kon niet laden; de cartoonstijl blijft actief.', err);
          this.satCache.delete(sceneId);
          return null;
        });
      this.satCache.set(sceneId, promise);
    }
    return this.satCache.get(sceneId);
  }

  #disposeWorld() {
    const w = this.world;
    if (!w) return;
    this.scene.remove(w.group);
    for (const key of ['terrain', 'forest', 'villages', 'landmarks', 'routes', 'climbers', 'clouds', 'precip']) w[key].dispose();
    w.styleMap.texture.dispose();
    const sat = this.satCache.get(w.id);
    if (sat) {
      this.satCache.delete(w.id);
      sat.then((t) => {
        t?.sat.dispose();
        t?.detail.dispose();
      });
    }
    this.labels.clear();
    this.world = null;
    this.profile = null;
  }

  /** Activeert een routeprofiel; geeft stops, events en totalen terug voor de UI. */
  setProfile(profileId) {
    const w = this.world;
    const config = w.config;
    const def = config.profiles[profileId] || config.profiles[config.defaultProfile];
    const profile = new RouteProfile(w.model, config, def, this.realRoutes);
    this.profile = profile;
    this.profileDef = def;

    w.routes.setProfile(def);
    w.routes.setTrail(profile);
    w.landmarks.setVisible(new Set(def.landmarkIds));
    const lmById = new Map(config.landmarks.map((lm) => [lm.id, lm]));
    this.labels.setLandmarks(w.model, def.landmarkIds.map((id) => lmById.get(id)).filter(Boolean), w.landmarks.entries);

    const cam = def.camera;
    const fd = def.followDir;
    this.scenicDir = fd
      ? new THREE.Vector3(fd[0], 0, fd[1]).normalize()
      : new THREE.Vector3(cam.pos[0] - cam.target[0], 0, cam.pos[2] - cam.target[2]).normalize();

    const stops = [];
    for (const phase of ['heen', 'terug']) {
      for (const id of def.stops?.[phase] || []) {
        const lm = lmById.get(id);
        if (lm) stops.push({ id, phase, landmark: lm, t: profile.nearestT(lm.lat, lm.lon, phase) });
      }
    }
    // Start en einde van de route expliciet als stop (eindpunt = startpunt: niet dubbel).
    stops.sort((a, b) => a.t - b.t);
    const first = stops.find((s) => s.phase === 'heen');
    const last = stops[stops.length - 1];
    if (first && first.t < 0.01) {
      if (last.id === first.id && last.phase === 'terug') last.t = 1;
      else if (last.t < 0.995) stops.push({ ...first, phase: 'terug', t: 1 });
    }
    const events = (def.events || []).map((ev, i) => {
      const lm = lmById.get(ev.at);
      let t = lm ? profile.nearestT(lm.lat, lm.lon, ev.phase) : 0;
      if (ev.type === 'finish') t = 1;
      if (ev.type === 'summit') t = 0.5;
      return { ...ev, landmark: lm, t, key: `${def.id}:${i}` };
    });

    this.setProgress(this.progress);
    return { def, profile, stops, events, totals: profile.totals };
  }

  // ── toestand ────────────────────────────────────────────────────────────

  setProgress(t) {
    this.progress = t;
    const w = this.world;
    if (!w || !this.profile) return;
    w.climbers.place(this.profile, t);
    w.routes.setProgress(t);
    if (this.following && !this.rig.orbit) this.rig.setFollow(followFrame(this.profile, w.model, t, this.scenicDir, this.camera.aspect));
  }

  setFollow(on) {
    this.following = on;
    if (on) {
      this.rig.stopOrbit();
      this.setProgress(this.progress);
    } else {
      this.rig.setFollow(null);
    }
  }

  setMood(mood, immediate = false) {
    this.atmosphere.setMood(mood, immediate);
  }

  setWeather(weather, snowScale = 1) {
    this.weather = weather;
    this.snowScale = snowScale;
    this.atmosphere.setWeather(weather);
    const w = this.world;
    if (!w) return;
    w.terrain.setSnowProfile(snowProfile(weather, snowScale));
    w.clouds.setWeather(weather);
    w.precip.setWeather(weather);
  }

  setContours(on) {
    this.contours = on;
    this.world?.terrain.setContours(on);
  }

  setWeatherZones(opts) {
    this.weatherZones = { ...this.weatherZones, ...opts };
    this.world?.terrain.setWeatherZones(this.weatherZones);
  }

  highlightRoute(routeId) {
    this.world?.routes.highlight(routeId);
  }

  setActiveLandmark(id) {
    this.labels.setActive(id);
  }

  setPlaying(on) {
    this.labels.setPlaying(on);
  }

  /**
   * Overzichtscamera: kijkrichting uit de routedata, afstand automatisch zodat de hele
   * route (met stops) in beeld past, ook op een smal gsm-scherm.
   */
  overviewView() {
    const def = this.profileDef;
    const w = this.world;
    const cam = def.camera;
    const dir = new THREE.Vector3(cam.pos[0] - cam.target[0], cam.pos[1] - cam.target[1], cam.pos[2] - cam.target[2]).normalize();
    // Staand scherm: langs de route kijken (start vooraan, top achteraan), zo vult de berg het beeld.
    const portrait = THREE.MathUtils.clamp((1 - this.camera.aspect) / 0.45, 0, 1);
    if (portrait > 0) {
      const start = this.profile.points[0];
      const summit = this.profile.points[this.profile.summitIndex];
      const along = new THREE.Vector3(start.x - summit.x, 0, start.z - summit.z);
      if (along.lengthSq() > 1) {
        along.normalize();
        const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
        flat.lerp(along, portrait * 0.75).normalize();
        dir.set(flat.x, dir.y, flat.z);
      }
    }
    dir.y = THREE.MathUtils.clamp(dir.y * 0.58, 0.22, 0.32);
    dir.normalize();

    const pts = [...this.profile.points];
    for (const id of [...(def.stops?.heen || []), ...(def.landmarkIds || [])]) {
      const lm = w.config.landmarks.find((l) => l.id === id);
      if (lm && def.stops?.heen?.includes(id)) pts.push(w.model.latLonToWorld(lm.lat, lm.lon, 1.5));
    }
    const sphere = new THREE.Box3().setFromPoints(pts).getBoundingSphere(new THREE.Sphere());

    // Alleen het stuk tussen bovenbalk en dock is vrij zicht: daar moet de route in passen.
    const h = this.height;
    const insets = this.getInsets?.() || { top: 70, bottom: 150 };
    const top = Math.min(h * 0.3, insets.top);
    const bottom = Math.min(h * 0.45, insets.bottom);
    const free = Math.max(0.3, (h - top - bottom) / h);
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const fitV = Math.atan(tanV * free) * 2;
    const fitH = Math.atan(tanV * this.camera.aspect * 0.94) * 2;
    const fov = Math.min(fitV, fitH);
    const padFactor = portrait > 0.3 ? 0.90 : 1.02;
    const dist = Math.min(this.rig.controls.maxDistance - 5, Math.max(30, (sphere.radius * padFactor) / Math.sin(fov / 2)));

    // Midden van het vrije stuk ligt hoger dan het schermmidden: camera en doel mee verschuiven.
    const centerNdc = 1 - ((top + (h - top - bottom) / 2) / h) * 2;
    const forward = dir.clone().negate();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, forward).normalize();
    const look = sphere.center.clone().addScaledVector(up, -centerNdc * dist * tanV);
    const pos = look.clone().addScaledVector(dir, dist);
    return { pos, look };
  }

  overview(immediate = false) {
    if (!this.profileDef) return;
    const { pos, look } = this.overviewView();
    this.rig.stopOrbit();
    if (immediate) this.rig.jumpTo(pos, look);
    else this.rig.flyTo(pos, look);
  }

  focusLandmark(id, zoom = 1) {
    const lm = this.world?.config.landmarks.find((l) => l.id === id);
    if (!lm) return;
    const { pos, look } = this.rig.landmarkView(lm, zoom);
    this.rig.flyTo(pos, look);
  }

  /** Traag rondcirkelen rond een hut tijdens een overnachting. */
  startCinema(landmarkId) {
    const lm = this.world?.config.landmarks.find((l) => l.id === landmarkId);
    if (!lm) return;
    this.rig.startOrbit(this.world.model.latLonToWorld(lm.lat, lm.lon, 0.6), {
      frameY: () => this.#freeAreaCenterNdc(),
      scenicDir: this.scenicDir,
    });
  }

  /** Verticaal midden (NDC) van het vrije beeld tussen bovenbalk en dock/pauzekaart. */
  #freeAreaCenterNdc() {
    const insets = this.getInsets?.();
    const h = this.renderer.domElement.clientHeight;
    if (!insets || !h) return 0;
    const centerPx = (insets.top + (h - insets.bottom)) / 2;
    return THREE.MathUtils.clamp(1 - (2 * centerPx) / h, -0.6, 0.6);
  }

  stopCinema() {
    if (!this.rig.orbit) return;
    this.rig.stopOrbit();
    this.setProgress(this.progress);
  }

  // ── invoer ──────────────────────────────────────────────────────────────

  #bindPicking() {
    const el = this.renderer.domElement;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let down = null;
    let lastTap = 0;

    el.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, time: performance.now() };
    });
    el.addEventListener('pointerup', (e) => {
      if (!down || !this.world) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const quick = performance.now() - down.time < 450;
      down = null;
      if (moved > 7 || !quick) return;

      const rect = el.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, this.camera);
      const targets = this.world.landmarks.hitTargets.filter((h) => h.parent.visible);
      const hit = raycaster.intersectObjects(targets, false)[0];
      if (hit) {
        this.onSelectLandmark?.(hit.object.userData.landmarkId);
        lastTap = 0;
        return;
      }
      const now = performance.now();
      if (now - lastTap < 320) {
        const point = this.#rayTerrain(raycaster.ray);
        if (point) this.rig.zoomToward(point);
        lastTap = 0;
      } else {
        lastTap = now;
      }
    });
  }

  /** Straal tegen het hoogteveld (stapsgewijs + bisectie). */
  #rayTerrain(ray) {
    const m = this.world.model;
    const p = new THREE.Vector3();
    let prev = 0;
    for (let d = 0.5; d < 420; d += 0.5) {
      ray.at(d, p);
      if (!m.contains(p.x, p.z)) {
        prev = d;
        continue;
      }
      if (p.y <= m.surfaceY(p.x, p.z)) {
        let lo = prev;
        let hi = d;
        for (let i = 0; i < 10; i++) {
          const mid = (lo + hi) / 2;
          ray.at(mid, p);
          if (p.y <= m.surfaceY(p.x, p.z)) hi = mid;
          else lo = mid;
        }
        return ray.at(hi, p).clone();
      }
      prev = d;
    }
    return null;
  }

  #resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // smalle schermen: iets breder beeld zodat de berg past
    this.camera.fov = w < h ? 52 : 42;
    this.camera.updateProjectionMatrix();
    this.world?.precip.setViewport(h, this.renderer.getPixelRatio());
    this.world?.routes.setResolution(w, h);
  }

  #frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const time = this.clock.elapsedTime;
    this.onFrame?.(dt);

    const w = this.world;
    const flash = w ? w.precip.update(dt, time) : 0;
    this.atmosphere.update(dt, time, this.camera, flash);
    if (w) {
      const lv = this.atmosphere.levels;
      w.terrain.setAtmosphere(lv);
      w.villages.setNight(Math.max(lv.night, lv.alpenglow * 0.4));
      w.landmarks.setNight(Math.max(lv.night, lv.alpenglow * 0.4));
      w.climbers.setNight(lv.night);
      w.clouds.update(dt, time);
      w.landmarks.update(time);
      w.routes.update(dt, time);
      w.climbers.update(dt, time);
    }
    this.rig.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.labels.update(this.camera, this.width, this.height);
  }
}
