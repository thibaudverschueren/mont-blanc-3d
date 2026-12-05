import * as THREE from 'three';

/**
 * Strakke, ingetogen 3D-architecturale miniatuurhutten (geborsteld titanium, leisteen,
 * larikshout) in echte 1:1 schaalproportie + klimmersindicator langs de route.
 */

export class ArchitecturalManager {
  constructor(terrainModel, sceneConfig) {
    this.terrain = terrainModel;
    this.config = sceneConfig;
    this.group = new THREE.Group();
    this.hazardsGroup = new THREE.Group();
    this.group.add(this.hazardsGroup);

    this.landmarkEntries = [];
    this.interactiveMeshes = [];
    this.emissiveWindows = [];
    this.flags = [];
    this.headlights = [];

    this._buildLandmarks();
    this._buildClimberTeams();
  }

  _createWindowMat(colorHex = 0xffcf70) {
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.35,
      roughness: 0.25,
    });
    this.emissiveWindows.push(mat);
    return mat;
  }

  _buildLandmarks() {
    for (const lm of this.config.landmarks) {
      const mGroup = new THREE.Group();
      mGroup.userData.landmarkId = lm.id;

      switch (lm.modelType) {
        case 'gouterEgg':
          this._buildGouterEgg(mGroup);
          break;
        case 'woodenHut':
          this._buildWoodenHut(mGroup);
          break;
        case 'barrelHut':
          this._buildBarrelHut(mGroup);
          break;
        case 'vallot':
          this._buildVallot(mGroup);
          break;
        case 'trainStation':
          this._buildNidDaigleStation(mGroup);
          break;
        case 'summitFlag':
          this._buildSummitMarker(mGroup, false);
          break;
        case 'madonnaSummit':
          this._buildSummitMarker(mGroup, true);
          break;
        case 'midiSpire':
          this._buildMidiSpire(mGroup);
          break;
        case 'glacierCamp':
          this._buildGlacierMarker(mGroup);
          break;
        case 'village':
          this._buildVillage(mGroup);
          break;
        default:
          this._buildMinimalNode(mGroup, lm.type === 'hazard' ? 0xdc2626 : 0x0284c7);
      }

      mGroup.scale.setScalar(0.68);
      const pos = this.terrain.latLonToWorld(lm.lat, lm.lon, 0);
      mGroup.position.copy(pos);

      const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(2.0, 8, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitMesh.position.y = 0.9;
      hitMesh.userData.landmarkId = lm.id;
      mGroup.add(hitMesh);

      mGroup.traverse((child) => {
        if (child.isMesh) {
          child.userData.landmarkId = lm.id;
          if (child.material.visible !== false) {
            child.castShadow = true;
            child.receiveShadow = true;
          }
          this.interactiveMeshes.push(child);
        }
      });

      this.group.add(mGroup);
      this.landmarkEntries.push({ landmark: lm, meshGroup: mGroup });
    }
  }

  _buildGouterEgg(g) {
    const legMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.75, roughness: 0.32 });
    const shellMat = new THREE.MeshStandardMaterial({ color: 0xd8dee9, metalness: 0.72, roughness: 0.24 });
    const winMat = this._createWindowMat(0xffd27d);

    for (const [lx, lz] of [[-0.75, -0.45], [0.75, -0.45], [-0.75, 0.45], [0.75, 0.45]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 1.1, 6), legMat);
      leg.position.set(lx, 0.5, lz);
      g.add(leg);
    }

    const egg = new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 16), shellMat);
    egg.scale.set(1.25, 0.88, 0.85);
    egg.position.y = 1.45;
    g.add(egg);

    const winStrip = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.25, 16, 1, true, -0.9, 1.8), winMat);
    winStrip.position.set(0, 1.48, 0.06);
    winStrip.scale.set(1.3, 1, 0.9);
    g.add(winStrip);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.78, 0.88, 0.1, 16),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 })
    );
    pad.position.set(1.8, 0.12, 0.3);
    g.add(pad);
  }

  _buildWoodenHut(g) {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88 });
    const larchMat = new THREE.MeshStandardMaterial({ color: 0x7c5838, roughness: 0.82 });
    const slateRoofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65 });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.88 });
    const winMat = this._createWindowMat(0xffca6b);

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.4, 1.3), stoneMat);
    base.position.y = 0.2;
    g.add(base);

    const body = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.78, 1.18), larchMat);
    body.position.y = 0.78;
    g.add(body);

    for (const wx of [-0.4, 0.4]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.08), winMat);
      w.position.set(wx, 0.82, 0.6);
      g.add(w);
    }

    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.36, 0.72, 4), slateRoofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.15, 1, 0.85);
    roof.position.y = 1.54;
    g.add(roof);

    const snowCap = new THREE.Mesh(new THREE.ConeGeometry(1.32, 0.68, 4), snowMat);
    snowCap.rotation.y = Math.PI / 4;
    snowCap.scale.set(1.1, 1, 0.8);
    snowCap.position.y = 1.60;
    g.add(snowCap);
  }

  _buildBarrelHut(g) {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.65, roughness: 0.28 });
    const winMat = this._createWindowMat(0xffc966);

    const base = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.36, 1.3), stoneMat);
    base.position.y = 0.18;
    g.add(base);

    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 0.7, 1.85, 14, 1, false, 0, Math.PI),
      metalMat
    );
    barrel.rotation.z = Math.PI / 2;
    barrel.rotation.y = Math.PI / 2;
    barrel.position.y = 0.36;
    g.add(barrel);

    const win = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.18, 0.08), winMat);
    win.position.set(0, 0.6, 0.7);
    g.add(win);
  }

  _buildVallot(g) {
    const aluMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.7, roughness: 0.28 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.55 });
    const winMat = this._createWindowMat(0xffb74d);

    const box = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.72, 0.88), aluMat);
    box.position.y = 0.36;
    g.add(box);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.9, 0.36, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 0.9;
    g.add(roof);

    const win = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.06), winMat);
    win.position.set(0, 0.4, 0.45);
    g.add(win);
  }

  _buildNidDaigleStation(g) {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.85 });
    const slateMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.5 });

    const plat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.16, 1.3), slateMat);
    plat.position.y = 0.08;
    g.add(plat);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.58, 0.72), woodMat);
    cabin.position.set(-0.5, 0.45, -0.2);
    g.add(cabin);

    const car = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.38, 0.42), accentMat);
    car.position.set(0.42, 0.38, 0.3);
    g.add(car);
  }

  _buildSummitMarker(g, withMadonna = false) {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.6, roughness: 0.25 });
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x991b1b,
      emissiveIntensity: 0.2,
      side: THREE.DoubleSide,
      roughness: 0.45,
    });

    if (withMadonna) {
      const metal = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.75, roughness: 0.25 });
      const statue = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.0, 8), metal);
      statue.position.set(-0.35, 0.5, 0);
      g.add(statue);
    }

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 2.0, 8), poleMat);
    pole.position.y = 1.0;
    g.add(pole);

    const flagGeo = new THREE.PlaneGeometry(0.85, 0.45, 5, 2);
    flagGeo.translate(0.42, 0, 0);
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(0, 1.75, 0);
    g.add(flag);
    this.flags.push({ mesh: flag, phase: Math.random() * 6 });
  }

  _buildMidiSpire(g) {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 });
    const spireMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6, roughness: 0.3 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 1.1, 8), concreteMat);
    base.position.y = 0.52;
    g.add(base);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.12, 1.7, 8), spireMat);
    spire.position.y = 1.8;
    g.add(spire);
  }

  _buildGlacierMarker(g) {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 1.5, 6),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.25 })
    );
    pole.position.y = 0.75;
    g.add(pole);
  }

  _buildVillage(g) {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 });
    const winMat = this._createWindowMat(0xfde68a);

    const houses = [
      [-0.7, -0.25, 0.78],
      [0.25, 0.35, 0.92],
      [0.8, -0.45, 0.72],
    ];
    for (const [hx, hz, s] of houses) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.75 * s, 0.5 * s, 0.65 * s), wallMat);
      b.position.set(hx, 0.25 * s, hz);
      g.add(b);
      const r = new THREE.Mesh(new THREE.ConeGeometry(0.62 * s, 0.4 * s, 4), roofMat);
      r.rotation.y = Math.PI / 4;
      r.position.set(hx, 0.68 * s, hz);
      g.add(r);
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.2 * s, 0.14 * s, 0.06), winMat);
      w.position.set(hx, 0.3 * s, hz + 0.34 * s);
      g.add(w);
    }
  }

  _buildMinimalNode(g, colorHex) {
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.3,
      roughness: 0.3,
    });
    const pin = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), mat);
    pin.position.y = 0.45;
    g.add(pin);
  }

  _buildClimberTeams() {
    this.climbersGroup = new THREE.Group();

    const makePair = (colA, colB) => {
      const g = new THREE.Group();
      const dotGeo = new THREE.SphereGeometry(0.22, 12, 10);
      const a = new THREE.Mesh(dotGeo, new THREE.MeshStandardMaterial({ color: colA, emissive: colA, emissiveIntensity: 0.45 }));
      a.position.set(0, 0.24, 0.34);
      const b = new THREE.Mesh(dotGeo, new THREE.MeshStandardMaterial({ color: colB, emissive: colB, emissiveIntensity: 0.45 }));
      b.position.set(0, 0.24, -0.34);
      g.add(a, b);

      const rope = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.68, 6),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      rope.rotation.x = Math.PI / 2;
      rope.position.y = 0.24;
      g.add(rope);

      const pt = new THREE.PointLight(0xffe082, 0, 12, 1.8);
      pt.position.set(0, 1.0, 0);
      g.add(pt);
      this.headlights.push(pt);
      return g;
    };

    this.teamA = makePair(0xe11d48, 0xf97316);
    this.teamB = makePair(0x0284c7, 0x38bdf8);
    this.climbersGroup.add(this.teamA, this.teamB);
    this.group.add(this.climbersGroup);
  }

  updateClimbersAt(posA, dirA, posB, dirB) {
    if (posA) {
      this.teamA.visible = true;
      this.teamA.position.copy(posA);
      if (dirA && dirA.lengthSq() > 0.0001) {
        const target = posA.clone().add(dirA);
        target.y = posA.y;
        this.teamA.lookAt(target);
      }
    } else {
      this.teamA.visible = false;
    }

    if (posB) {
      this.teamB.visible = true;
      this.teamB.position.copy(posB);
      if (dirB && dirB.lengthSq() > 0.0001) {
        const target = posB.clone().add(dirB);
        target.y = posB.y;
        this.teamB.lookAt(target);
      }
    } else {
      this.teamB.visible = false;
    }
  }

  setMood(mood) {
    const isNight = mood === 'night';
    const isGlow = mood === 'alpenglow';
    for (const mat of this.emissiveWindows) {
      mat.emissiveIntensity = isNight ? 2.5 : isGlow ? 1.1 : 0.3;
    }
    for (const pt of this.headlights) {
      pt.intensity = isNight ? 5.2 : 0;
    }
  }

  update(timeSec) {
    for (const f of this.flags) {
      const pos = f.mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const wave = Math.sin(timeSec * 4.8 + x * 4.8 + f.phase) * 0.1 * (x / 0.85);
        pos.setZ(i, wave);
      }
      pos.needsUpdate = true;
    }
  }
}
