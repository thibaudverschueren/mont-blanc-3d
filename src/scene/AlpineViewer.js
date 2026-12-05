import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TerrainModel } from './terrainBuilder.js';
import { ArchitecturalManager } from './architecturalModels.js';
import { RouteManager } from './routeRenderer.js';
import { WeatherFX } from './weatherFX.js';

/**
 * Minimalistische WebGL 3D-controller met echte satelliet-fotorealistische DEM,
 * live atmosfeer, nacht-dorpslichtjes en naadloze Mac/iPhone navigatie.
 */

export class AlpineViewer {
  constructor({ container, labelsContainer, demPack, realRoutes, scenesConfig, onLandmarkSelect, onCanvasTap }) {
    this.container = container;
    this.labelsContainer = labelsContainer;
    this.demPack = demPack;
    this.realRoutes = realRoutes || {};
    this.scenesConfig = scenesConfig;
    this.onLandmarkSelect = onLandmarkSelect;
    this.onCanvasTap = onCanvasTap;

    this.currentSceneId = null;
    this.currentRouteProfileId = null;
    this.currentMood = 'day';
    this.showContours = false;
    this.simProgress = 0.0;
    this.snowDepths = [5, 40, 65, 290, 350];
    this.weatherState = null;

    this.sceneModels = new Map();
    this.activeModel = null;
    this.labelElements = [];
    this.flyAnim = null;
    this.clock = new THREE.Clock();

    this._initRenderer();
    this._initLights();
    this._initStars();
    this.weatherFX = new WeatherFX(this.scene);
    this._bindEvents();
    this._animate();
  }

  _initRenderer() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd6e8f7);
    this.scene.fog = new THREE.FogExp2(0xd6e8f7, 0.0018);

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.3, 850);
    this.camera.position.set(-64, 42, 64);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.068;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.85;
    this.controls.panSpeed = 0.85;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.minDistance = 5.5;
    this.controls.maxDistance = 175;
    this.controls.target.set(-4, 14, -2);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.lastTapTime = 0;
  }

  _initLights() {
    this.hemiLight = new THREE.HemisphereLight(0xf0f8ff, 0x3b4d63, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffaf0, 2.2);
    this.sunLight.position.set(-64, 86, 56);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    this.sunLight.shadow.camera.left = -88;
    this.sunLight.shadow.camera.right = 88;
    this.sunLight.shadow.camera.top = 88;
    this.sunLight.shadow.camera.bottom = -88;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
    this.rimLight.position.set(70, 40, -65);
    this.scene.add(this.rimLight);
  }

  _initStars() {
    const count = 650;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.45;
      const r = 240 + Math.random() * 60;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = Math.abs(r * Math.cos(phi)) + 15;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: 0xf8fafc, size: 1.2, transparent: true, opacity: 0.9 });
    this.stars = new THREE.Points(geo, mat);
    this.stars.visible = false;
    this.scene.add(this.stars);
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._onResize());

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.flyAnim = null;
    });

    dom.addEventListener('pointerup', (e) => {
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (dist > 7) return;

      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (!this.activeModel) return;
      this.raycaster.setFromCamera(this.pointer, this.camera);

      const visibleHits = this.raycaster
        .intersectObjects(this.activeModel.arch.interactiveMeshes, false)
        .filter((h) => !h.object.userData.parentGroup || h.object.userData.parentGroup.visible);
      if (visibleHits.length > 0) {
        const lmId = visibleHits[0].object.userData.landmarkId;
        if (lmId) {
          this.selectLandmark(lmId, true);
          return;
        }
      }

      const now = performance.now();
      const isDoubleTap = now - this.lastTapTime < 320;
      this.lastTapTime = now;

      if (isDoubleTap) {
        const terrHits = this.raycaster.intersectObject(this.activeModel.terrain.mesh, false);
        if (terrHits.length > 0) {
          const hitPt = terrHits[0].point.clone();
          const dirToCam = this.camera.position.clone().sub(this.controls.target);
          const nextDist = Math.max(8, dirToCam.length() * 0.52);
          dirToCam.setLength(nextDist);
          this.flyTo(hitPt.clone().add(dirToCam), hitPt);
          return;
        }
      }

      if (this.onCanvasTap) this.onCanvasTap();
    });
  }

  _onResize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  setScene(sceneId, immediateCam = false, routeProfileId = null) {
    if (this.currentSceneId === sceneId && this.activeModel) {
      if (routeProfileId && routeProfileId !== this.currentRouteProfileId) {
        this.setRouteProfile(routeProfileId, !immediateCam);
      }
      return;
    }
    if (this.activeModel) {
      this.scene.remove(this.activeModel.rootGroup);
    }

    let model = this.sceneModels.get(sceneId);
    if (!model) {
      const cfg = this.scenesConfig[sceneId];
      const dem = this.demPack[sceneId];
      const terrain = new TerrainModel(sceneId, dem);
      const arch = new ArchitecturalManager(terrain, cfg);
      const initialProfile = routeProfileId || cfg.defaultRouteProfile || null;
      const routes = new RouteManager(terrain, cfg, this.realRoutes, initialProfile);

      const rootGroup = new THREE.Group();
      rootGroup.add(terrain.group);
      rootGroup.add(arch.group);
      rootGroup.add(routes.group);

      const ridgePts = cfg.landmarks
        .filter((l) => l.type === 'summit' || l.id === 'dome_du_gouter' || l.id === 'vallot' || l.id === 'glacier_gp' || l.id === 'tacul' || l.id === 'maudit')
        .map((l) => terrain.latLonToWorld(l.lat, l.lon, 0.2));

      model = { id: sceneId, cfg, terrain, arch, routes, rootGroup, ridgePts };
      this.sceneModels.set(sceneId, model);
    }

    this.activeModel = model;
    this.currentSceneId = sceneId;
    this.scene.add(model.rootGroup);

    const targetProfileId = routeProfileId || model.cfg.defaultRouteProfile || null;
    this.currentRouteProfileId = targetProfileId;
    if (targetProfileId && model.cfg.routeProfiles?.[targetProfileId]) {
      const prof = model.cfg.routeProfiles[targetProfileId];
      model.routes.setRouteProfile(targetProfileId);
      model.arch.setVisibleLandmarks(new Set(prof.landmarkIds));
    } else {
      model.routes.setRouteProfile(null);
      model.arch.setVisibleLandmarks(null);
    }

    this.weatherFX.setRidgeAnchors(model.ridgePts);
    model.terrain.setShowContours(this.showContours);
    model.terrain.setSnowDepths(this.snowDepths);
    model.arch.setMood(this.currentMood);

    this._applyAtmosphere();
    this._rebuildFloatingLabels();
    this.setSimulationProgress(0, false);

    const camCfg =
      (targetProfileId && model.cfg.routeProfiles?.[targetProfileId]?.defaultCamera) ||
      model.cfg.defaultCamera;
    if (immediateCam) {
      this.camera.position.set(...camCfg.pos);
      this.controls.target.set(...camCfg.target);
      this.controls.update();
    } else {
      this.flyTo(new THREE.Vector3(...camCfg.pos), new THREE.Vector3(...camCfg.target));
    }
  }

  setRouteProfile(profileId, flyCam = true) {
    if (!this.activeModel || !this.activeModel.cfg.routeProfiles) return;
    const prof = this.activeModel.cfg.routeProfiles[profileId];
    if (!prof) return;
    this.currentRouteProfileId = profileId;
    this.activeModel.routes.setRouteProfile(profileId);
    this.activeModel.arch.setVisibleLandmarks(new Set(prof.landmarkIds));
    this._rebuildFloatingLabels();
    this.setSimulationProgress(0, false);
    if (flyCam && prof.defaultCamera) {
      this.flyTo(new THREE.Vector3(...prof.defaultCamera.pos), new THREE.Vector3(...prof.defaultCamera.target));
    }
  }

  _rebuildFloatingLabels() {
    this.labelsContainer.innerHTML = '';
    this.labelElements = [];
    if (!this.activeModel) return;

    for (const entry of this.activeModel.arch.landmarkEntries) {
      if (!entry.meshGroup.visible) continue;
      const lm = entry.landmark;
      const btn = document.createElement('button');
      btn.className = `map-pin pin-${lm.type}`;
      btn.dataset.landmarkId = lm.id;
      btn.innerHTML = `<span class="pin-dot"></span><span class="pin-text">${lm.shortLabel}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectLandmark(lm.id, true);
      });
      this.labelsContainer.appendChild(btn);
      this.labelElements.push({ el: btn, landmark: lm, meshGroup: entry.meshGroup });
    }
  }

  findProgressForLandmark(lm, phase = 'heen') {
    if (!this.activeModel || !lm) return 0;
    return this.activeModel.routes.findNearestProgress(lm.lat, lm.lon, phase);
  }

  selectLandmark(landmarkId, fly = true, zoomFactor = 1.0) {
    if (!this.activeModel) return;
    const lm = this.activeModel.cfg.landmarks.find((l) => l.id === landmarkId);
    if (!lm) return;

    for (const item of this.labelElements) {
      item.el.classList.toggle('active', item.landmark.id === landmarkId);
    }

    if (fly) {
      const targetPos = this.activeModel.terrain.latLonToWorld(lm.lat, lm.lon, 0.7);
      const offset = lm.camOffset || [-13, 9, 13];
      const camPos = targetPos.clone().add(new THREE.Vector3(...offset).multiplyScalar(zoomFactor));
      this.flyTo(camPos, targetPos);
    }

    if (this.onLandmarkSelect) {
      this.onLandmarkSelect(lm);
    }
  }

  clearActivePin() {
    for (const item of this.labelElements) {
      item.el.classList.remove('active');
    }
  }

  flyTo(targetCamPos, targetLookAt) {
    this.flyAnim = {
      startCam: this.camera.position.clone(),
      endCam: targetCamPos.clone(),
      startTarget: this.controls.target.clone(),
      endTarget: targetLookAt.clone(),
      t: 0,
    };
  }

  resetCamera() {
    if (!this.activeModel) return;
    const camCfg =
      (this.currentRouteProfileId && this.activeModel.cfg.routeProfiles?.[this.currentRouteProfileId]?.defaultCamera) ||
      this.activeModel.cfg.defaultCamera;
    this.flyTo(new THREE.Vector3(...camCfg.pos), new THREE.Vector3(...camCfg.target));
  }

  highlightRoute(routeId) {
    if (!this.activeModel) return;
    this.activeModel.routes.highlightRoute(routeId);
  }

  setSnowDepths(snowArr) {
    this.snowDepths = snowArr;
    if (this.activeModel) {
      this.activeModel.terrain.setSnowDepths(snowArr);
    }
  }

  setWeatherState(weatherState) {
    this.weatherState = weatherState;
    this._applyAtmosphere();
  }

  setShowContours(show) {
    this.showContours = show;
    if (this.activeModel) {
      this.activeModel.terrain.setShowContours(show);
    }
  }

  setMood(mood) {
    this.currentMood = mood;
    this._applyAtmosphere();
    if (this.activeModel) {
      this.activeModel.arch.setMood(mood);
    }
  }

  _applyAtmosphere() {
    const mood = this.currentMood;
    const w = this.weatherState;
    const cloud = Math.max(0, Math.min(1, (w?.cloudCover ?? 0) / 100));
    const visM = w?.visibilityM ?? 25000;
    const visFogBoost = visM < 5000 ? (1 - visM / 5000) * 0.0048 : 0;

    let horizonHex = 0xd6e8f7;
    let nightFactor = 0.0;

    if (mood === 'day') {
      const clearHoriz = new THREE.Color(0xd6e8f7);
      const stormHoriz = new THREE.Color(0x94a3b8);
      clearHoriz.lerp(stormHoriz, cloud * 0.82);
      horizonHex = clearHoriz.getHex();

      this.scene.background.setHex(horizonHex);
      this.scene.fog = new THREE.FogExp2(horizonHex, 0.0017 + cloud * 0.0013 + visFogBoost);
      this.hemiLight.color.setHex(0xf0f8ff);
      this.hemiLight.groundColor.setHex(0x475569);
      this.hemiLight.intensity = 1.08 - cloud * 0.25;
      this.sunLight.color.setHex(0xfffaf0);
      this.sunLight.intensity = 2.25 - cloud * 1.15;
      this.sunLight.position.set(-64, 86, 56);
      this.rimLight.color.setHex(0xbae6fd);
      this.rimLight.intensity = 0.52 - cloud * 0.2;
      this.stars.visible = false;
      this.renderer.toneMappingExposure = 1.02 - cloud * 0.08;
      nightFactor = 0.0;
    } else if (mood === 'alpenglow') {
      horizonHex = 0x5c3650;
      this.scene.background.setHex(horizonHex);
      this.scene.fog = new THREE.FogExp2(horizonHex, 0.0020 + visFogBoost);
      this.hemiLight.color.setHex(0xfda4af);
      this.hemiLight.groundColor.setHex(0x1e1b4b);
      this.hemiLight.intensity = 0.78;
      this.sunLight.color.setHex(0xff8c5a);
      this.sunLight.intensity = 2.4 - cloud * 0.9;
      this.sunLight.position.set(78, 22, 58);
      this.rimLight.color.setHex(0x93c5fd);
      this.rimLight.intensity = 0.6;
      this.stars.visible = false;
      this.renderer.toneMappingExposure = 1.08;
      nightFactor = 0.45;
    } else {
      horizonHex = 0x071224;
      this.scene.background.setHex(horizonHex);
      this.scene.fog = new THREE.FogExp2(horizonHex, 0.0022 + visFogBoost);
      this.hemiLight.color.setHex(0x5278ad);
      this.hemiLight.groundColor.setHex(0x09111f);
      this.hemiLight.intensity = 0.55;
      this.sunLight.color.setHex(0xa5c8ff);
      this.sunLight.intensity = 0.95;
      this.sunLight.position.set(-50, 75, -45);
      this.rimLight.color.setHex(0x38bdf8);
      this.rimLight.intensity = 0.4;
      this.stars.visible = cloud < 0.75;
      this.renderer.toneMappingExposure = 1.15;
      nightFactor = 1.0;
    }

    if (this.activeModel) {
      this.activeModel.terrain.setOvercast(cloud);
      this.activeModel.terrain.setNightFactor(nightFactor);
    }

    this.weatherFX.updateAtmosphere({
      mood,
      weatherState: w,
      sunDir: this.sunLight.position,
      horizonHex,
    });
  }

  setSimulationProgress(t, followCamera = false) {
    this.simProgress = t;
    if (!this.activeModel) return null;
    const res = this.activeModel.routes.sampleProgress(t);
    if (!res) return null;
    this.activeModel.arch.updateClimbersAt(res.posA, res.dirA, res.posB, res.dirB);

    if (followCamera) {
      const frame = this.activeModel.routes.getCameraFrameAtProgress(t);
      if (frame) {
        this.flyAnim = null;
        this.camera.position.lerp(frame.camPos, 0.14);
        this.controls.target.lerp(frame.lookAt, 0.18);
      }
    }
    return { ...res.sample, totals: res.totals };
  }

  _updateLabelsProjection() {
    if (!this.activeModel) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const vec = new THREE.Vector3();

    const typePriority = {
      summit: 8,
      hut: 7,
      hazard: 6,
      shelter: 5,
      transport: 4,
      training: 3,
      valley: 2,
      peak: 1,
    };

    const projected = [];
    for (const item of this.labelElements) {
      vec.copy(item.meshGroup.position);
      vec.y += 1.65;
      vec.project(this.camera);

      if (vec.z > 1 || vec.z < -1) {
        item.el.style.opacity = '0';
        item.el.style.pointerEvents = 'none';
        continue;
      }

      const rawX = (vec.x * 0.5 + 0.5) * w;
      const y = (-vec.y * 0.5 + 0.5) * h;
      const padX = w < 640 ? 80 : 86;
      const x = Math.max(padX, Math.min(w - padX, rawX));
      const inBounds = rawX > 16 && rawX < w - 16 && y > 68 && y < h - 108;
      const prio = (item.el.classList.contains('active') ? 20 : 0) + (typePriority[item.landmark.type] || 1);
      projected.push({ item, x, y, inBounds, prio });
    }

    projected.sort((a, b) => b.prio - a.prio);
    const placed = [];
    const minDx = w < 640 ? 88 : 112;

    for (const p of projected) {
      if (!p.inBounds) {
        p.item.el.style.opacity = '0';
        p.item.el.style.pointerEvents = 'none';
        continue;
      }
      const overlaps = placed.some((q) => Math.abs(q.x - p.x) < minDx && Math.abs(q.y - p.y) < 22);
      if (overlaps) {
        p.item.el.style.opacity = '0';
        p.item.el.style.pointerEvents = 'none';
        continue;
      }
      placed.push(p);
      p.item.el.style.transform = `translate(-50%, -100%) translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      p.item.el.style.opacity = '1';
      p.item.el.style.pointerEvents = 'auto';
    }
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    if (this.flyAnim) {
      this.flyAnim.t += dt * 1.5;
      const u = Math.min(1, this.flyAnim.t);
      const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      this.camera.position.lerpVectors(this.flyAnim.startCam, this.flyAnim.endCam, ease);
      this.controls.target.lerpVectors(this.flyAnim.startTarget, this.flyAnim.endTarget, ease);
      if (u >= 1) this.flyAnim = null;
    }

    this.controls.update();

    if (this.activeModel) {
      this.activeModel.arch.update(elapsed, dt);
      this.activeModel.routes.update(elapsed);
    }
    this.weatherFX.update(dt);

    this.renderer.render(this.scene, this.camera);
    this._updateLabelsProjection();
  }
}
