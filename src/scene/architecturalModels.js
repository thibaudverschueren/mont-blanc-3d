import * as THREE from 'three';

/**
 * Gedetailleerde 3D-architecturale berghutten (Goûter, Tête Rousse, Cosmiques,
 * Grands Mulets, Vallot, Aiguille du Midi, Nid d'Aigle, Vittorio Emanuele II)
 * en 4 gearticuleerde 3D-alpinisten in 2×2 touwgroepen met stijgijzers, rugzak,
 * pickel, hoofdlampen en dynamische touw-loopanimatie.
 */

export class ArchitecturalManager {
  constructor(terrainModel, sceneConfig) {
    this.terrain = terrainModel;
    this.config = sceneConfig;
    this.group = new THREE.Group();

    this.landmarkEntries = [];
    this.interactiveMeshes = [];
    this.emissiveWindows = [];
    this.headlampMats = [];
    this.flags = [];
    this.headlights = [];
    this.climbers = [];

    this.walkPhase = 0;
    this.moveIntensity = 0;
    this.lastPosA = null;

    this._buildLandmarks();
    this._buildClimberTeams();
  }

  _createWindowMat(colorHex = 0xffcf70) {
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 0.35,
      roughness: 0.22,
    });
    this.emissiveWindows.push(mat);
    return mat;
  }

  _addGableRoof(g, width, depth, ridgeHeight, eaveY, roofColor, snowThickness = 0.08) {
    const halfW = width * 0.54;
    const slopeLen = Math.hypot(halfW, ridgeHeight);
    const angle = Math.atan2(ridgeHeight, halfW);
    const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.62, metalness: 0.2 });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.88 });

    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(slopeLen, 0.07, depth + 0.18), roofMat);
      panel.position.set(side * (halfW * 0.5), eaveY + ridgeHeight * 0.5, 0);
      panel.rotation.z = -side * angle;
      g.add(panel);

      if (snowThickness > 0) {
        const snow = new THREE.Mesh(new THREE.BoxGeometry(slopeLen * 0.96, snowThickness, depth + 0.2), snowMat);
        snow.position.set(side * (halfW * 0.5), eaveY + ridgeHeight * 0.5 + snowThickness * 0.65, 0);
        snow.rotation.z = -side * angle;
        g.add(snow);
      }
    }

    // Gable end triangles (approximated cleanly with 3-sided Prism/Cylinder or tapered box)
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.14, ridgeHeight * 0.45, depth), roofMat);
    cap.position.set(0, eaveY + ridgeHeight * 0.72, 0);
    g.add(cap);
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
        case 'cosmiquesHut':
          this._buildCosmiquesHut(mGroup);
          break;
        case 'grandsMuletsHut':
          this._buildGrandsMuletsHut(mGroup);
          break;
        case 'cableStation':
          this._buildCableStation(mGroup);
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

      mGroup.scale.setScalar(0.72);
      const pos = this.terrain.latLonToWorld(lm.lat, lm.lon, 0);
      mGroup.position.copy(pos);

      const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(2.15, 8, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitMesh.position.y = 0.95;
      hitMesh.userData.landmarkId = lm.id;
      mGroup.add(hitMesh);

      mGroup.traverse((child) => {
        if (child.isMesh) {
          child.userData.landmarkId = lm.id;
          child.userData.parentGroup = mGroup;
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

  setVisibleLandmarks(allowedIds) {
    if (!allowedIds) {
      for (const entry of this.landmarkEntries) {
        entry.meshGroup.visible = true;
      }
      return;
    }
    for (const entry of this.landmarkEntries) {
      entry.meshGroup.visible = allowedIds.has(entry.landmark.id);
    }
  }

  _buildGouterEgg(g) {
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.30 });
    const shellMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ec, metalness: 0.76, roughness: 0.22 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.68, roughness: 0.32 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.5 });
    const winMat = this._createWindowMat(0xffd27d);
    const solarMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, metalness: 0.65, roughness: 0.18 });

    // Angled steel truss support legs anchored in ridge rock
    for (const [lx, lz, tilt] of [
      [-0.85, -0.45, -0.14],
      [0.85, -0.45, 0.14],
      [-0.85, 0.45, -0.14],
      [0.85, 0.45, 0.14],
      [0, -0.5, 0],
      [0, 0.5, 0],
    ]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.09, 1.15, 6), steelMat);
      leg.position.set(lx, 0.52, lz);
      leg.rotation.z = tilt;
      g.add(leg);
    }

    // Sub-floor steel deck & stairs
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 1.45), trimMat);
    deck.position.y = 1.02;
    g.add(deck);
    const entryBox = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.45), trimMat);
    entryBox.position.set(-1.15, 1.24, 0);
    g.add(entryBox);
    const steps = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 0.35), steelMat);
    steps.position.set(-1.45, 0.68, 0);
    steps.rotation.z = 0.48;
    g.add(steps);

    // Multi-tiered brushed stainless steel ovoid shell
    const egg = new THREE.Mesh(new THREE.SphereGeometry(1.15, 28, 20), shellMat);
    egg.scale.set(1.28, 0.92, 0.86);
    egg.position.y = 1.56;
    g.add(egg);

    // Horizontal architectural stainless cladding seams
    for (const ry of [1.3, 1.65, 1.98]) {
      const rScale = ry === 1.65 ? 1.02 : 0.88;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.12 * rScale, 0.025, 6, 28), trimMat);
      ring.rotation.x = Math.PI / 2;
      ring.scale.set(1.28, 0.86, 1);
      ring.position.y = ry;
      g.add(ring);
    }

    // 3 panoramic recessed window bands (dark frame + warm glowing interior)
    for (const [wy, rScale, span] of [[1.35, 1.0, 1.6], [1.66, 1.04, 1.9], [1.96, 0.88, 1.2]]) {
      const frame = new THREE.Mesh(new THREE.CylinderGeometry(1.16 * rScale, 1.16 * rScale, 0.16, 20, 1, true, -span * 0.5, span), glassMat);
      frame.position.set(0, wy, 0.05);
      frame.scale.set(1.26, 1, 0.84);
      g.add(frame);

      const glow = new THREE.Mesh(new THREE.CylinderGeometry(1.14 * rScale, 1.14 * rScale, 0.10, 18, 1, true, -span * 0.45, span * 0.9), winMat);
      glow.position.set(0, wy, 0.06);
      glow.scale.set(1.25, 1, 0.84);
      g.add(glow);
    }

    // Solar panels angled on south facade
    const solar = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.42, 0.06), solarMat);
    solar.position.set(0.35, 1.15, 0.92);
    solar.rotation.x = -0.35;
    g.add(solar);

    // Helipad with white 'H' mark and ring + windsock
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(0.86, 0.95, 0.1, 20),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 })
    );
    pad.position.set(2.05, 0.12, 0.25);
    g.add(pad);

    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const ringH = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.72, 24), ringMat);
    ringH.rotation.x = -Math.PI / 2;
    ringH.position.set(2.05, 0.18, 0.25);
    g.add(ringH);

    for (const [hx, hz, w, d] of [[-0.14, 0, 0.07, 0.52], [0.14, 0, 0.07, 0.52], [0, 0, 0.34, 0.07]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.02, d), ringMat);
      bar.position.set(2.05 + hx, 0.185, 0.25 + hz);
      g.add(bar);
    }
  }

  _buildWoodenHut(g) {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9 });
    const larchMat = new THREE.MeshStandardMaterial({ color: 0x855c3c, roughness: 0.82 });
    const deckWoodMat = new THREE.MeshStandardMaterial({ color: 0x9a6d48, roughness: 0.85 });
    const winMat = this._createWindowMat(0xffca6b);

    // Stone masonry base & cantilevered viewing deck
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.44, 1.4), stoneMat);
    base.position.y = 0.22;
    g.add(base);

    const terrace = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.1, 0.85), deckWoodMat);
    terrace.position.set(0, 0.46, 0.98);
    g.add(terrace);

    // Railing posts + rail on terrace
    for (const rx of [-1.0, -0.5, 0, 0.5, 1.0]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.32, 0.05), larchMat);
      post.position.set(rx, 0.64, 1.36);
      g.add(post);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.04, 0.05), larchMat);
    rail.position.set(0, 0.80, 1.36);
    g.add(rail);

    // Main 2-story chalet body
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.95, 1.25), larchMat);
    body.position.y = 0.92;
    g.add(body);

    // Warm windows (2 tiers)
    for (const wy of [0.76, 1.15]) {
      for (const wx of [-0.48, 0, 0.48]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.07), winMat);
        w.position.set(wx, wy, 0.64);
        g.add(w);
      }
    }

    // Proper pitched alpine gable roof + thick snow layer
    this._addGableRoof(g, 1.92, 1.42, 0.56, 1.38, 0x334155, 0.09);

    // Metal stove chimney
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.45, 8), stoneMat);
    chimney.position.set(-0.48, 1.98, -0.2);
    g.add(chimney);
  }

  _buildCosmiquesHut(g) {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x3f4956, roughness: 0.92, flatShading: true });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.35 });
    const timberMat = new THREE.MeshStandardMaterial({ color: 0x5c4232, roughness: 0.82 });
    const zincMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.45, roughness: 0.52 });
    const winMat = this._createWindowMat(0xffcf70);

    // Arête rock pedestal
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.92, 0), rockMat);
    rock.scale.set(1.2, 0.72, 0.85);
    rock.position.y = 0.28;
    g.add(rock);

    // Tall steel stilts bracing the overhanging building
    for (const [sx, sz] of [[-0.65, 0.42], [0.65, 0.42], [-0.65, -0.42], [0.65, -0.42]]) {
      const stilt = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 1.1, 6), steelMat);
      stilt.position.set(sx, 0.65, sz);
      g.add(stilt);
    }

    // Cantilevered deck balcony
    const balc = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 1.35), steelMat);
    balc.position.y = 1.15;
    g.add(balc);

    // Tall 3-story alpine refuge structure
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.52, 1.25, 1.02), timberMat);
    body.position.y = 1.78;
    g.add(body);

    // 3 tiers of glowing mountain windows
    for (const wy of [1.4, 1.78, 2.16]) {
      for (const wx of [-0.42, 0, 0.42]) {
        const w = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.06), winMat);
        w.position.set(wx, wy, 0.52);
        g.add(w);
      }
    }

    this._addGableRoof(g, 1.65, 1.15, 0.48, 2.40, zincMat.color.getHex(), 0.08);

    // Weather/radio mast
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.8, 6), steelMat);
    mast.position.set(0.5, 3.15, -0.1);
    g.add(mast);
  }

  _buildGrandsMuletsHut(g) {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.94, flatShading: true });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6e4730, roughness: 0.85 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.55 });
    const winMat = this._createWindowMat(0xffcc66);

    // Dramatic rocky island peak protruding out of the Bossons glacier
    const nunatak = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), rockMat);
    nunatak.scale.set(1.25, 0.85, 0.95);
    nunatak.position.y = 0.35;
    g.add(nunatak);

    // Front veranda deck anchored to rock
    const veranda = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.1, 0.65), woodMat);
    veranda.position.set(0, 0.82, 0.72);
    g.add(veranda);

    // Historic Savoyard wooden hut body
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.85, 1.12), woodMat);
    body.position.y = 1.24;
    g.add(body);

    // Iconic red shutters flanking warm glowing windows
    for (const wx of [-0.45, 0, 0.45]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.07), winMat);
      w.position.set(wx, 1.26, 0.57);
      g.add(w);
      for (const sx of [-0.15, 0.15]) {
        const sh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.25, 0.07), redMat);
        sh.position.set(wx + sx, 1.26, 0.58);
        g.add(sh);
      }
    }

    this._addGableRoof(g, 1.85, 1.28, 0.52, 1.65, 0x334155, 0.09);

    const chim = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.45, 0.16), rockMat);
    chim.position.set(0.45, 2.22, -0.15);
    g.add(chim);
  }

  _buildCableStation(g) {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.72 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 });
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 });
    const winMat = this._createWindowMat(0xfde68a);

    const hall = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.75, 1.0), concreteMat);
    hall.position.y = 0.38;
    g.add(hall);
    this._addGableRoof(g, 1.62, 1.12, 0.32, 0.75, 0x475569, 0.06);

    // Steel cableway portal frame
    for (const px of [-0.35, 0.35]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.35, 6), steelMat);
      post.position.set(px, 0.72, -0.75);
      g.add(post);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.12), steelMat);
    beam.position.set(0, 1.38, -0.75);
    g.add(beam);

    // Suspended miniature téléphérique cabin
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.52), cabinMat);
    cabin.position.set(0, 0.96, -0.75);
    g.add(cabin);
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.36), winMat);
    w.position.set(0, 1.0, -0.75);
    g.add(w);
  }

  _buildBarrelHut(g) {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.68, roughness: 0.26 });
    const ribMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.65, roughness: 0.32 });
    const winMat = this._createWindowMat(0xffc966);

    const base = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.38, 1.42), stoneMat);
    base.position.y = 0.19;
    g.add(base);

    // Semi-cylindrical Quonset barrel vault
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.72, 0.72, 1.92, 18, 1, false, 0, Math.PI),
      metalMat
    );
    barrel.rotation.z = Math.PI / 2;
    barrel.rotation.y = Math.PI / 2;
    barrel.position.y = 0.38;
    g.add(barrel);

    // Structural arch ribs along barrel
    for (let rx = -0.8; rx <= 0.8; rx += 0.4) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.735, 0.025, 6, 16, Math.PI), ribMat);
      rib.position.set(rx, 0.38, 0);
      rib.rotation.y = Math.PI / 2;
      g.add(rib);
    }

    // Dormer windows facing valley
    for (const wx of [-0.55, 0, 0.55]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.12), winMat);
      win.position.set(wx, 0.64, 0.7);
      g.add(win);
    }
  }

  _buildVallot(g) {
    const aluMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.75, roughness: 0.25 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.48 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.65, roughness: 0.35 });
    const winMat = this._createWindowMat(0xffb74d);

    // Piers
    for (const [lx, lz] of [[-0.5, -0.35], [0.5, -0.35], [-0.5, 0.35], [0.5, 0.35]]) {
      const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.35, 6), steelMat);
      pier.position.set(lx, 0.16, lz);
      g.add(pier);
    }

    // Emergency refuge shell
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.7, 0.92), aluMat);
    box.position.y = 0.62;
    g.add(box);

    // Red emergency stripes on sides
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.14, 0.94), redMat);
    stripe.position.y = 0.75;
    g.add(stripe);

    this._addGableRoof(g, 1.38, 1.0, 0.32, 0.97, 0x991b1b, 0.05);

    const win = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.06), winMat);
    win.position.set(0, 0.58, 0.47);
    g.add(win);

    // Meteo & radio antenna mast
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 1.15, 6), steelMat);
    mast.position.set(0.55, 1.15, -0.3);
    g.add(mast);
  }

  _buildNidDaigleStation(g) {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.85 });
    const slateMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45 });
    const creamMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    const winMat = this._createWindowMat(0xffcf70);

    const plat = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 1.5), slateMat);
    plat.position.y = 0.08;
    g.add(plat);

    // Twin railway rails + wooden chalet station
    for (const rz of [0.22, 0.42]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.04, 0.04), new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7 }));
      rail.position.set(0, 0.18, rz);
      g.add(rail);
    }

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.62, 0.78), woodMat);
    cabin.position.set(-0.55, 0.46, -0.28);
    g.add(cabin);
    this._addGableRoof(g, 1.12, 0.88, 0.3, 0.76, 0x334155, 0.07);

    // TMB Cog Railcar (red lower body, cream upper band, roof pantograph, warm windows)
    const trainRed = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.24, 0.46), redMat);
    trainRed.position.set(0.45, 0.32, 0.32);
    g.add(trainRed);
    const trainCream = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.22, 0.45), creamMat);
    trainCream.position.set(0.45, 0.54, 0.32);
    g.add(trainCream);
    const trainWin = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.12, 0.47), winMat);
    trainWin.position.set(0.45, 0.55, 0.32);
    g.add(trainWin);
  }

  _buildSummitMarker(g, withMadonna = false) {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.6, roughness: 0.25 });
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x991b1b,
      emissiveIntensity: 0.25,
      side: THREE.DoubleSide,
      roughness: 0.42,
    });

    if (withMadonna) {
      const metal = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.7, roughness: 0.25 });
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.26, 8), new THREE.MeshStandardMaterial({ color: 0x475569 }));
      plinth.position.set(-0.38, 0.13, 0);
      g.add(plinth);
      const statue = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.95, 10), metal);
      statue.position.set(-0.38, 0.72, 0);
      g.add(statue);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), metal);
      head.position.set(-0.38, 1.24, 0);
      g.add(head);
    }

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 2.05, 8), poleMat);
    pole.position.y = 1.02;
    g.add(pole);

    const flagGeo = new THREE.PlaneGeometry(0.88, 0.46, 5, 2);
    flagGeo.translate(0.44, 0, 0);
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(0, 1.80, 0);
    g.add(flag);
    this.flags.push({ mesh: flag, phase: Math.random() * 6 });
  }

  _buildMidiSpire(g) {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ec, roughness: 0.58 });
    const spireMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.28 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15 });
    const winMat = this._createWindowMat(0xffd27d);

    // North & South tiered summit structures
    const north = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.62, 1.05, 8), concreteMat);
    north.position.set(0, 0.52, 0);
    g.add(north);
    const south = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.68, 0.52), concreteMat);
    south.position.set(-0.85, 0.42, 0.2);
    g.add(south);

    // Panoramic footbridge joining towers
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.09, 0.18), spireMat);
    bridge.position.set(-0.42, 0.72, 0.1);
    g.add(bridge);

    // Viewing gallery glass ring
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.18, 12), winMat);
    ring.position.set(0, 0.85, 0);
    g.add(ring);

    // Upper stepped deck
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.4, 0.2, 8), glassMat);
    deck.position.set(0, 1.08, 0);
    g.add(deck);

    // Iconic tall tapered communications needle + beacon
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.11, 1.85, 8), spireMat);
    spire.position.set(0, 2.0, 0);
    g.add(spire);

    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xef4444 })
    );
    beacon.position.set(0, 2.95, 0);
    g.add(beacon);
  }

  _buildGlacierMarker(g) {
    const iceMat = new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.35, flatShading: true });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, emissive: 0x0284c7, emissiveIntensity: 0.28 });

    // Stylized glacier serac + blue route marker bamboo
    const serac = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.75, 5), iceMat);
    serac.position.set(0.35, 0.35, 0);
    g.add(serac);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.55, 6), poleMat);
    pole.position.y = 0.78;
    g.add(pole);
  }

  _buildVillage(g) {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.84 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x855c3c, roughness: 0.85 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72 });
    const winMat = this._createWindowMat(0xfde68a);

    const chalets = [
      [-0.95, -0.35, 0.82],
      [-0.18, 0.42, 0.96],
      [0.65, -0.52, 0.78],
      [0.95, 0.25, 0.85],
      [-0.52, -0.92, 0.72],
      [0.25, -0.95, 0.70],
    ];
    for (const [hx, hz, s] of chalets) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.72 * s, 0.48 * s, 0.62 * s), wallMat);
      b.position.set(hx, 0.24 * s, hz);
      g.add(b);
      const r = new THREE.Mesh(new THREE.ConeGeometry(0.58 * s, 0.38 * s, 4), roofMat);
      r.rotation.y = Math.PI / 4;
      r.position.set(hx, 0.64 * s, hz);
      g.add(r);
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.22 * s, 0.14 * s, 0.06), winMat);
      w.position.set(hx, 0.28 * s, hz + 0.32 * s);
      g.add(w);
    }

    // Savoyard alpine church bell tower (recognizable village silhouette)
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.95, 0.32), woodMat);
    tower.position.set(-0.98, 0.48, 0.45);
    g.add(tower);
    const steeple = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.62, 6), roofMat);
    steeple.position.set(-0.98, 1.24, 0.45);
    g.add(steeple);
  }

  _buildMinimalNode(g, colorHex) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.045, 6, 18),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.08;
    g.add(ring);

    const pin = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.38,
        roughness: 0.28,
      })
    );
    pin.position.y = 0.48;
    g.add(pin);
  }

  _createAlpinist(jacketColorHex, helmetColorHex, packColorHex) {
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });
    const cramponMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.85, roughness: 0.2 });
    const jacketMat = new THREE.MeshStandardMaterial({ color: jacketColorHex, roughness: 0.48 });
    const packMat = new THREE.MeshStandardMaterial({ color: packColorHex, roughness: 0.65 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.6 });
    const helmetMat = new THREE.MeshStandardMaterial({ color: helmetColorHex, roughness: 0.28 });
    const goggleMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.15 });
    const headlampMat = new THREE.MeshStandardMaterial({
      color: 0xfff3b0,
      emissive: 0xffe082,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });
    this.headlampMats.push(headlampMat);

    // Articulated Legs with Expedition Boots + Crampons
    const makeLeg = (xOffset) => {
      const pivot = new THREE.Group();
      pivot.position.set(xOffset, 0.36, 0);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.045, 0.32, 7), pantsMat);
      leg.position.y = -0.15;
      pivot.add(leg);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.08, 0.14), bootMat);
      boot.position.set(0, -0.32, 0.025);
      pivot.add(boot);
      const crampon = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.16), cramponMat);
      crampon.position.set(0, -0.36, 0.03);
      pivot.add(crampon);
      bodyGroup.add(pivot);
      return pivot;
    };

    const leftLegPivot = makeLeg(-0.075);
    const rightLegPivot = makeLeg(0.075);

    // Expedition Jacket Torso & Climbing Harness Belt
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.105, 0.34, 8), jacketMat);
    torso.position.y = 0.54;
    bodyGroup.add(torso);

    const harness = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.06, 8), pantsMat);
    harness.position.y = 0.39;
    bodyGroup.add(harness);

    // 35L Alpine Backpack + Strapped Ice Axe
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.30, 0.14), packMat);
    pack.position.set(0, 0.56, -0.14);
    bodyGroup.add(pack);
    const axeShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.38, 6), cramponMat);
    axeShaft.position.set(0.04, 0.58, -0.22);
    axeShaft.rotation.z = -0.35;
    bodyGroup.add(axeShaft);
    const axePick = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.025, 0.02), cramponMat);
    axePick.position.set(-0.02, 0.74, -0.22);
    axePick.rotation.z = -0.35;
    bodyGroup.add(axePick);

    // Head + Climbing Helmet + Cat.4 Goggles + Glowing Headlamp
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), skinMat);
    head.position.set(0, 0.79, 0);
    bodyGroup.add(head);

    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.108, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), helmetMat);
    helmet.position.set(0, 0.80, 0);
    bodyGroup.add(helmet);

    const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.05), goggleMat);
    goggles.position.set(0, 0.79, 0.085);
    bodyGroup.add(goggles);

    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.025, 8), headlampMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0, 0.85, 0.105);
    bodyGroup.add(lamp);

    // Articulated Arms + Trekking Poles
    const makeArm = (xOffset, withPole) => {
      const pivot = new THREE.Group();
      pivot.position.set(xOffset, 0.67, 0);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.28, 6), jacketMat);
      sleeve.position.y = -0.12;
      pivot.add(sleeve);
      if (withPole) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.008, 0.52, 5), cramponMat);
        pole.position.set(0, -0.32, 0.12);
        pole.rotation.x = 0.25;
        pivot.add(pole);
      }
      bodyGroup.add(pivot);
      return pivot;
    };

    const leftArmPivot = makeArm(-0.145, true);
    const rightArmPivot = makeArm(0.145, true);

    return { root, bodyGroup, leftLegPivot, rightLegPivot, leftArmPivot, rightArmPivot };
  }

  _buildClimberTeams() {
    this.climbersGroup = new THREE.Group();

    const makePair = (colLead, colSec, ropeColor, phaseOffset) => {
      const g = new THREE.Group();

      const lead = this._createAlpinist(colLead, 0xf8fafc, 0x334155);
      lead.root.position.set(0, 0, 0.44);
      g.add(lead.root);

      const second = this._createAlpinist(colSec, 0xfef08a, 0x1e293b);
      second.root.position.set(0, 0, -0.44);
      g.add(second.root);

      this.climbers.push({ ...lead, phaseOffset });
      this.climbers.push({ ...second, phaseOffset: phaseOffset + 1.4 });

      // Realistic sagging rope connecting the 2-person rope team
      const ropeCurve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 0.39, 0.42),
        new THREE.Vector3(0, 0.23, 0),
        new THREE.Vector3(0, 0.39, -0.42)
      );
      const ropeGeo = new THREE.TubeGeometry(ropeCurve, 12, 0.018, 6, false);
      const rope = new THREE.Mesh(
        ropeGeo,
        new THREE.MeshBasicMaterial({ color: ropeColor })
      );
      g.add(rope);

      const pt = new THREE.PointLight(0xffe082, 0, 12, 1.8);
      pt.position.set(0, 1.05, 0.2);
      g.add(pt);
      this.headlights.push(pt);
      return g;
    };

    this.teamA = makePair(0xe11d48, 0xf97316, 0xfacc15, 0);
    this.teamB = makePair(0x0284c7, 0x0d9488, 0xe2e8f0, 0.9);
    this.teamA.scale.setScalar(0.88);
    this.teamB.scale.setScalar(0.88);
    this.climbersGroup.add(this.teamA, this.teamB);
    this.group.add(this.climbersGroup);
  }

  updateClimbersAt(posA, dirA, posB, dirB) {
    if (posA) {
      if (this.lastPosA && this.lastPosA.distanceTo(posA) > 0.002) {
        this.moveIntensity = 1.0;
      }
      this.lastPosA = posA.clone();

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
      mat.emissiveIntensity = isNight ? 2.6 : isGlow ? 1.15 : 0.32;
    }
    for (const mat of this.headlampMats) {
      mat.emissiveIntensity = isNight ? 3.5 : isGlow ? 1.5 : 0.35;
    }
    for (const pt of this.headlights) {
      pt.intensity = isNight ? 5.6 : 0;
    }
  }

  update(timeSec, dt = 0.016) {
    for (const f of this.flags) {
      const pos = f.mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const wave = Math.sin(timeSec * 4.8 + x * 4.8 + f.phase) * 0.1 * (x / 0.88);
        pos.setZ(i, wave);
      }
      pos.needsUpdate = true;
    }

    // Animated mountaineer walking stride + subtle idle breathing when stationary
    this.moveIntensity = Math.max(0, this.moveIntensity - dt * 2.8);
    if (this.moveIntensity > 0.02) {
      this.walkPhase += dt * 10.5 * (0.4 + 0.6 * this.moveIntensity);
    }

    for (const c of this.climbers) {
      const phase = this.walkPhase + c.phaseOffset;
      const amp = this.moveIntensity * 0.56;
      c.leftLegPivot.rotation.x = Math.sin(phase) * amp;
      c.rightLegPivot.rotation.x = -Math.sin(phase) * amp;
      c.leftArmPivot.rotation.x = -Math.sin(phase) * amp * 0.65;
      c.rightArmPivot.rotation.x = Math.sin(phase) * amp * 0.65;
      const idleBreath = Math.sin(timeSec * 2.2 + c.phaseOffset) * 0.012;
      c.bodyGroup.position.y = Math.abs(Math.sin(phase)) * 0.038 * this.moveIntensity + idleBreath;
    }
  }
}
