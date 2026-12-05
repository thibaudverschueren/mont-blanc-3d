// Mont Blanc 3D Expedition, Routes, Walls & Live Multi-Altitude Weather App
(function () {
  "use strict";

  const DEM = window.MONT_BLANC_DEM;
  const DATA = window.MONT_BLANC_DATA;

  // 3D World Dimensions (1 unit ≈ 100 meters horizontally)
  const WORLD_WIDTH = 140; // East-West (~14.0 km)
  const WORLD_DEPTH = 150; // North-South (~15.0 km)
  const BASE_ELEV = 800;
  const ELEV_SCALE = 0.0135; // Vertical scale factor for dramatic alpine relief

  // Application State
  const state = {
    activeTab: "routes",
    selectedRouteId: "gouter", // 'gouter' | 'troismonts' | 'gonella'
    showAllRoutes: false,
    activeWaypointIdx: 0,
    routeProgress: 0.0, // 0.0 to 1.0 along current route
    isPlayingRoute: false,
    renderStyle: 0, // 0 = Getekend Topo 3D, 1 = Alpien Reliëf, 2 = Vorstgrens & Nacht
    markerFilter: "all", // 'all' | 'walls' | 'huts'
    selectedHighlightId: null,
    showWindParticles: true,

    // Weather State
    isJulySimulation: false,
    selectedAltitudeIdx: 4, // Default: 4 = 4808m Summit
    selectedDayIdx: 0,
    selectedHour: 6, // Default: 06:00 (Summit Push Window)
    liveWeather: null,
    julySimWeather: null
  };

  // Pre-enhance DEM around the exact Mont Blanc summit so the peak reaches 4808m accurately
  function enhanceDemSummit() {
    const sumU = (DATA.summit.lon - DEM.lonMin) / (DEM.lonMax - DEM.lonMin);
    const sumV = (DEM.latMax - DATA.summit.lat) / (DEM.latMax - DEM.latMin);
    const cx = sumU * (DEM.width - 1);
    const cy = sumV * (DEM.height - 1);
    for (let y = 0; y < DEM.height; y++) {
      for (let x = 0; x < DEM.width; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist2 = dx * dx + dy * dy;
        if (dist2 < 16) {
          const boost = Math.exp(-dist2 / 4.5) * 26;
          DEM.data[y * DEM.width + x] = Math.min(4808, Math.round(DEM.data[y * DEM.width + x] + boost));
        }
      }
    }
    DEM.maxElev = 4808;
  }
  enhanceDemSummit();

  // Bilinear DEM Elevation Lookup at any (lat, lon)
  function sampleDemElev(lat, lon) {
    const u = Math.max(0, Math.min(1, (lon - DEM.lonMin) / (DEM.lonMax - DEM.lonMin)));
    const v = Math.max(0, Math.min(1, (DEM.latMax - lat) / (DEM.latMax - DEM.latMin)));
    const gx = u * (DEM.width - 1);
    const gy = v * (DEM.height - 1);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(DEM.width - 1, x0 + 1);
    const y1 = Math.min(DEM.height - 1, y0 + 1);
    const tx = gx - x0;
    const ty = gy - y0;

    const e00 = DEM.data[y0 * DEM.width + x0];
    const e10 = DEM.data[y0 * DEM.width + x1];
    const e01 = DEM.data[y1 * DEM.width + x0];
    const e11 = DEM.data[y1 * DEM.width + x1];

    const e0 = e00 * (1 - tx) + e10 * tx;
    const e1 = e01 * (1 - tx) + e11 * tx;
    return e0 * (1 - ty) + e1 * ty;
  }

  // Convert (lat, lon, optionalElevOffset) to Three.js Vector3 flush with the 3D terrain mesh
  function latLonToVector3(lat, lon, liftMeters = 28) {
    const u = (lon - DEM.lonMin) / (DEM.lonMax - DEM.lonMin);
    const v = (DEM.latMax - lat) / (DEM.latMax - DEM.latMin);
    const x = (u - 0.5) * WORLD_WIDTH;
    const z = (v - 0.5) * WORLD_DEPTH;
    const surfaceElev = sampleDemElev(lat, lon);
    const y = (surfaceElev + liftMeters - BASE_ELEV) * ELEV_SCALE;
    return new THREE.Vector3(x, y, z);
  }

  // ==========================================
  // 1. THREE.JS SCENE & ILLUSTRATED 3D TERRAIN
  // ==========================================
  const container = document.getElementById("canvas-container");
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0a0f18, 0.0022);

  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.5, 900);
  camera.position.set(-68, 72, -88);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);

  // Enable standard derivative functions in WebGL1 if needed
  renderer.getContext().getExtension("OES_standard_derivatives");

  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.minDistance = 18;
  controls.maxDistance = 260;
  controls.target.set(4, 34, 4);

  // Custom GLSL Shader for the "Getekend 3D Model" (Illustrated Topographic Maquette)
  const terrainUniforms = {
    uStyle: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.65, 0.72, -0.35).normalize() },
    uFreezingElev: { value: 3750.0 },
    uHighlightPos: { value: new THREE.Vector3(9999, 9999, 9999) },
    uTime: { value: 0.0 }
  };

  const terrainVertexShader = `
    varying float vElev;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec2 vUv;
    attribute float aElev;

    void main() {
      vElev = aElev;
      vUv = uv;
      vNormal = normalize(normalMatrix * normal);
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPosition.xyz;
      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }
  `;

  const terrainFragmentShader = `
    #extension GL_OES_standard_derivatives : enable
    precision highp float;

    varying float vElev;
    varying vec3 vNormal;
    varying vec3 vWorldPos;
    varying vec2 vUv;

    uniform int uStyle;
    uniform vec3 uSunDir;
    uniform float uFreezingElev;
    uniform vec3 uHighlightPos;
    uniform float uTime;

    // Procedural hash & noise for hand-drawn rock & snow texture
    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), f.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
        f.y
      );
    }

    void main() {
      vec3 norm = normalize(vec3(
        dFdx(vWorldPos.y),
        1.0,
        dFdy(vWorldPos.y)
      ));
      // Reconstruct world-space normal using derivatives for crisp facet/ridge shading
      vec3 dpdx = dFdx(vWorldPos);
      vec3 dpdy = dFdy(vWorldPos);
      vec3 worldNormal = normalize(cross(dpdy, dpdx));
      if (worldNormal.y < 0.0) worldNormal = -worldNormal;

      float slope = 1.0 - clamp(worldNormal.y, 0.0, 1.0); // 0 = flat, 1 = vertical cliff
      float sunDiff = clamp(dot(worldNormal, normalize(uSunDir)), 0.0, 1.0);
      float skyAmb = 0.35 + 0.65 * clamp(worldNormal.y, 0.0, 1.0);
      float nVal = noise(vWorldPos.xz * 0.45) * 0.5 + noise(vWorldPos.xz * 1.8) * 0.25;

      vec3 col = vec3(0.0);

      if (uStyle == 0) {
        // ==========================================================
        // STYLE 0: GETEKEND TOPOGRAFISCH 3D MODEL (Illustrated Map)
        // ==========================================================
        vec3 valleyCol  = vec3(0.14, 0.21, 0.19); // Deep alpine valley forest slate
        vec3 meadowCol  = vec3(0.25, 0.33, 0.28); // Sub-alpine pasture
        vec3 rockLight  = vec3(0.53, 0.58, 0.63); // Illustrated warm granite
        vec3 rockDark   = vec3(0.22, 0.26, 0.32); // Steep wall charcoal ink
        vec3 glacierCol = vec3(0.68, 0.87, 0.97); // Glacial ice cyan
        vec3 snowCol    = vec3(0.95, 0.98, 1.00); // High summit firn & snow

        // Elevation band transitions
        float tMeadow  = smoothstep(1350.0, 2100.0, vElev + nVal * 140.0);
        float tRock    = smoothstep(2000.0, 2750.0, vElev + nVal * 120.0);
        float tGlacier = smoothstep(2650.0, 3350.0, vElev - slope * 650.0 + nVal * 110.0);
        float tSnow    = smoothstep(3550.0, 4150.0, vElev - slope * 500.0);

        col = mix(valleyCol, meadowCol, tMeadow);
        col = mix(col, rockLight, tRock);
        col = mix(col, glacierCol, tGlacier);
        col = mix(col, snowCol, tSnow);

        // Steep granite cliffs & rock faces ("Getekende Rotswanden")
        float cliffMask = smoothstep(0.22, 0.46, slope) * smoothstep(1700.0, 2400.0, vElev);
        // Pen-and-ink rock hachure hatching along steep walls
        float hatch1 = sin(vWorldPos.x * 8.5 + vWorldPos.z * 8.5 + vElev * 0.08);
        float hatch2 = sin(vWorldPos.x * 16.0 - vWorldPos.z * 14.0);
        float inkHatch = smoothstep(0.15, 0.65, hatch1 * 0.65 + hatch2 * 0.35);
        vec3 drawnCliff = mix(rockDark, rockLight * 0.85, inkHatch * 0.55);
        col = mix(col, drawnCliff, cliffMask * 0.88);

        // Glacial crevasse stippling on mid-elevation glaciers
        float glacierZone = tGlacier * (1.0 - cliffMask) * (1.0 - tSnow * 0.6);
        float crevasseLines = smoothstep(0.55, 0.78, sin(vWorldPos.x * 4.5 + noise(vWorldPos.xz * 0.6) * 5.0));
        col = mix(col, vec3(0.32, 0.68, 0.90), glacierZone * crevasseLines * 0.35);

        // Illustrated sun & shadow relief shading (cross-blended warm sunlight & cool indigo shadow)
        vec3 shadowTint = vec3(0.46, 0.56, 0.72);
        vec3 sunTint    = vec3(1.06, 1.03, 0.98);
        float lightFactor = clamp(0.32 + 0.68 * sunDiff, 0.0, 1.0);
        col *= mix(shadowTint, sunTint, lightFactor);

        // Screen-space anti-aliased Topographic Contour Lines (Hoogtelijnen)
        float fw = max(fwidth(vElev), 0.5);

        // 100m minor contours
        float c100 = abs(fract(vElev / 100.0 + 0.5) - 0.5) * 100.0;
        float line100 = 1.0 - smoothstep(0.0, fw * 1.35, c100);

        // 500m major index contours (1500m, 2000m, 2500m, 3000m, 3500m, 4000m, 4500m)
        float c500 = abs(fract(vElev / 500.0 + 0.5) - 0.5) * 500.0;
        float line500 = 1.0 - smoothstep(0.0, fw * 2.1, c500);

        vec3 contourInk = mix(vec3(0.10, 0.15, 0.22), vec3(0.18, 0.34, 0.52), tGlacier);
        col = mix(col, contourInk, line100 * 0.38);
        col = mix(col, contourInk * 0.7, line500 * 0.72);

      } else if (uStyle == 1) {
        // ==========================================================
        // STYLE 1: ALPIEN RELIËF (Natural Daylight Mountain Relief)
        // ==========================================================
        vec3 pineCol    = vec3(0.11, 0.19, 0.14);
        vec3 alpineGras = vec3(0.24, 0.31, 0.21);
        vec3 graniteCol = vec3(0.42, 0.44, 0.48);
        vec3 iceCol     = vec3(0.62, 0.82, 0.94);
        vec3 pureSnow   = vec3(0.97, 0.99, 1.00);

        float tGras = smoothstep(1400.0, 2100.0, vElev + nVal * 120.0);
        float tGran = smoothstep(2000.0, 2650.0, vElev + nVal * 100.0);
        float tIce  = smoothstep(2700.0, 3300.0, vElev - slope * 600.0);
        float tSnw  = smoothstep(3400.0, 4000.0, vElev - slope * 550.0);

        col = mix(pineCol, alpineGras, tGras);
        col = mix(col, graniteCol, tGran);
        col = mix(col, iceCol, tIce);
        col = mix(col, pureSnow, tSnw);

        float rockFace = smoothstep(0.24, 0.48, slope) * smoothstep(1800.0, 2400.0, vElev);
        col = mix(col, graniteCol * (0.55 + 0.35 * nVal), rockFace * 0.92);

        float lighting = clamp(0.24 + 0.76 * sunDiff, 0.0, 1.0);
        col *= mix(vec3(0.42, 0.52, 0.70), vec3(1.08, 1.04, 0.98), lighting);

      } else {
        // ==========================================================
        // STYLE 2: VORSTGRENS & NACHT RADAR (Thermal / Night Push)
        // ==========================================================
        float isFrozen = smoothstep(uFreezingElev - 60.0, uFreezingElev + 60.0, vElev);
        vec3 belowFreeze = vec3(0.08, 0.13, 0.20);
        vec3 aboveFreeze = vec3(0.10, 0.24, 0.38);
        col = mix(belowFreeze, aboveFreeze, isFrozen);

        float fw = max(fwidth(vElev), 0.5);
        float c100 = abs(fract(vElev / 100.0 + 0.5) - 0.5) * 100.0;
        float line100 = 1.0 - smoothstep(0.0, fw * 1.4, c100);
        float c500 = abs(fract(vElev / 500.0 + 0.5) - 0.5) * 500.0;
        float line500 = 1.0 - smoothstep(0.0, fw * 2.2, c500);

        vec3 gridColor = mix(vec3(0.18, 0.55, 0.75), vec3(0.35, 0.82, 1.0), isFrozen);
        col += gridColor * (line100 * 0.32 + line500 * 0.75);
        col *= (0.55 + 0.55 * sunDiff + 0.25 * slope);
      }

      // Live 0°C Isotherm (Vorstgrens) Glowing Contour Line on the 3D Mountain
      float isoDist = abs(vElev - uFreezingElev);
      float isoLine = 1.0 - smoothstep(4.0, 24.0, isoDist);
      vec3 isoColor = (uStyle == 2) ? vec3(0.0, 1.0, 0.85) : vec3(0.0, 0.78, 1.0);
      col = mix(col, isoColor, isoLine * 0.78);

      // Highlight Spotlight Ring when a Wall / Feature is Inspected
      float hlDist = length(vWorldPos.xz - uHighlightPos.xz);
      if (hlDist < 9.5) {
        float ring = smoothstep(0.8, 0.0, abs(hlDist - 4.2 - sin(uTime * 3.5) * 0.6));
        float innerGlow = (1.0 - smoothstep(0.0, 5.0, hlDist)) * 0.28;
        col = mix(col, vec3(1.0, 0.75, 0.15), clamp(ring * 0.85 + innerGlow, 0.0, 1.0));
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  // Build 3D Terrain Mesh from Real 220x220 Mont Blanc DEM
  const terrainGroup = new THREE.Group();
  scene.add(terrainGroup);

  function buildTerrainMesh() {
    const segW = DEM.width - 1;
    const segH = DEM.height - 1;
    const geom = new THREE.PlaneGeometry(WORLD_WIDTH, WORLD_DEPTH, segW, segH);
    geom.rotateX(-Math.PI / 2);

    const posAttr = geom.attributes.position;
    const elevArray = new Float32Array(posAttr.count);

    for (let i = 0; i < posAttr.count; i++) {
      const elev = DEM.data[i];
      elevArray[i] = elev;
      posAttr.setY(i, (elev - BASE_ELEV) * ELEV_SCALE);
    }

    geom.setAttribute("aElev", new THREE.BufferAttribute(elevArray, 1));
    geom.computeVertexNormals();

    const mat = new THREE.ShaderMaterial({
      uniforms: terrainUniforms,
      vertexShader: terrainVertexShader,
      fragmentShader: terrainFragmentShader
    });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = "MontBlancTerrain";
    terrainGroup.add(mesh);

    // Build Maquette Pedestal Sides (so the 3D terrain looks like a solid carved 3D block)
    buildMaquetteBase();
  }

  function buildMaquetteBase() {
    const baseMat = new THREE.MeshBasicMaterial({
      color: 0x0d1522,
      side: THREE.DoubleSide
    });
    const borderLineMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.35
    });

    const halfW = WORLD_WIDTH / 2;
    const halfD = WORLD_DEPTH / 2;
    const bottomY = -3.0;

    // Helper to build a skirt wall along one edge of the DEM grid
    function createSkirt(getIdx, count, getX, getZ) {
      const positions = [];
      for (let i = 0; i < count - 1; i++) {
        const e1 = (DEM.data[getIdx(i)] - BASE_ELEV) * ELEV_SCALE;
        const e2 = (DEM.data[getIdx(i + 1)] - BASE_ELEV) * ELEV_SCALE;
        const x1 = getX(i), z1 = getZ(i);
        const x2 = getX(i + 1), z2 = getZ(i + 1);

        positions.push(x1, e1, z1, x2, e2, z2, x1, bottomY, z1);
        positions.push(x2, e2, z2, x2, bottomY, z2, x1, bottomY, z1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      terrainGroup.add(new THREE.Mesh(g, baseMat));
    }

    const W = DEM.width;
    const H = DEM.height;
    // North edge (y = 0)
    createSkirt(i => i, W, i => (i / (W - 1) - 0.5) * WORLD_WIDTH, () => -halfD);
    // South edge (y = H - 1)
    createSkirt(i => (H - 1) * W + i, W, i => (i / (W - 1) - 0.5) * WORLD_WIDTH, () => halfD);
    // West edge (x = 0)
    createSkirt(i => i * W, H, () => -halfW, i => (i / (H - 1) - 0.5) * WORLD_DEPTH);
    // East edge (x = W - 1)
    createSkirt(i => i * W + (W - 1), H, () => halfW, i => (i / (H - 1) - 0.5) * WORLD_DEPTH);

    // Base frame outline
    const framePts = [
      new THREE.Vector3(-halfW, bottomY, -halfD),
      new THREE.Vector3(halfW, bottomY, -halfD),
      new THREE.Vector3(halfW, bottomY, halfD),
      new THREE.Vector3(-halfW, bottomY, halfD),
      new THREE.Vector3(-halfW, bottomY, -halfD)
    ];
    const frameGeom = new THREE.BufferGeometry().setFromPoints(framePts);
    terrainGroup.add(new THREE.Line(frameGeom, borderLineMat));
  }

  buildTerrainMesh();

  // ==========================================
  // 2. 3D ROUTES, WAYPOINT NODES & CLIMBER BEACON
  // ==========================================
  const routesGroup = new THREE.Group();
  scene.add(routesGroup);

  const routeMeshes = {}; // routeId -> { group, curve, tubeMesh, nodes, totalDist }

  function build3DRoutes() {
    DATA.routes.forEach((route) => {
      const rGroup = new THREE.Group();
      routesGroup.add(rGroup);

      // Generate densified surface-hugging 3D curve points between waypoints
      const densePoints = [];
      for (let i = 0; i < route.waypoints.length - 1; i++) {
        const wpA = route.waypoints[i];
        const wpB = route.waypoints[i + 1];
        const steps = 12;
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          const lat = wpA.lat + (wpB.lat - wpA.lat) * t;
          const lon = wpA.lon + (wpB.lon - wpA.lon) * t;
          densePoints.push(latLonToVector3(lat, lon, 30));
        }
      }
      const lastWp = route.waypoints[route.waypoints.length - 1];
      densePoints.push(latLonToVector3(lastWp.lat, lastWp.lon, 30));

      const curve = new THREE.CatmullRomCurve3(densePoints);

      // Outer glowing route tube
      const tubeGeom = new THREE.TubeGeometry(curve, 200, 0.42, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(route.color),
        transparent: true,
        opacity: 0.95
      });
      const tubeMesh = new THREE.Mesh(tubeGeom, tubeMat);
      rGroup.add(tubeMesh);

      // Secondary halo tube for depth visibility
      const haloGeom = new THREE.TubeGeometry(curve, 140, 0.78, 8, false);
      const haloMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(route.color),
        transparent: true,
        opacity: 0.24
      });
      const haloMesh = new THREE.Mesh(haloGeom, haloMat);
      rGroup.add(haloMesh);

      // Waypoint 3D spheres along the route
      const nodes = [];
      route.waypoints.forEach((wp, idx) => {
        const pos = latLonToVector3(wp.lat, wp.lon, 35);
        const isCruxOrHazard = wp.type === "hazard" || wp.type === "crux";
        const isHutOrSummit = wp.type === "hut" || wp.type === "summit";

        const radius = wp.type === "summit" ? 1.15 : (isCruxOrHazard || isHutOrSummit ? 0.78 : 0.52);
        const nodeGeom = new THREE.SphereGeometry(radius, 16, 16);
        let nodeColor = route.color;
        if (wp.type === "hazard") nodeColor = "#F43F5E";
        else if (wp.type === "hut") nodeColor = "#10B981";
        else if (wp.type === "summit") nodeColor = "#38BDF8";

        const nodeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(nodeColor) });
        const nodeMesh = new THREE.Mesh(nodeGeom, nodeMat);
        nodeMesh.position.copy(pos);
        nodeMesh.userData = { routeId: route.id, waypointIdx: idx, wp };
        rGroup.add(nodeMesh);
        nodes.push(nodeMesh);
      });

      routeMeshes[route.id] = {
        group: rGroup,
        curve,
        tubeMesh,
        haloMesh,
        nodes,
        route
      };
    });
  }

  build3DRoutes();

  // Animated 3D Climber Beacon (moves along the active route during Fly-Along & Scrubbing)
  const climberBeaconGroup = new THREE.Group();
  scene.add(climberBeaconGroup);

  const beaconCore = new THREE.Mesh(
    new THREE.SphereGeometry(1.05, 20, 20),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  const beaconRing = new THREE.Mesh(
    new THREE.RingGeometry(1.3, 2.2, 28),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  );
  beaconRing.rotation.x = -Math.PI / 2;
  climberBeaconGroup.add(beaconCore);
  climberBeaconGroup.add(beaconRing);

  // Vertical laser beam above climber beacon so it's unmistakable on the 3D massif
  const beamGeom = new THREE.CylinderGeometry(0.12, 0.35, 9, 12);
  beamGeom.translate(0, 4.5, 0);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.55
  });
  const beaconBeam = new THREE.Mesh(beamGeom, beamMat);
  climberBeaconGroup.add(beaconBeam);

  // ==========================================
  // 3. 3D WIND STREAM PARTICLES OVER MASSIF
  // ==========================================
  const WIND_COUNT = 550;
  const windGeom = new THREE.BufferGeometry();
  const windPositions = new Float32Array(WIND_COUNT * 6); // Line segments (start -> end)
  const windSeeds = [];

  for (let i = 0; i < WIND_COUNT; i++) {
    const x = (Math.random() - 0.5) * WORLD_WIDTH * 0.92;
    const z = (Math.random() - 0.5) * WORLD_DEPTH * 0.92;
    const yOffset = 3.5 + Math.random() * 18.0;
    windSeeds.push({ x, z, yOffset, speedMult: 0.7 + Math.random() * 0.6 });
  }
  windGeom.setAttribute("position", new THREE.BufferAttribute(windPositions, 3));
  const windMat = new THREE.LineBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.38
  });
  const windLines = new THREE.LineSegments(windGeom, windMat);
  scene.add(windLines);

  function updateWindParticles(dt) {
    windLines.visible = state.showWindParticles;
    if (!state.showWindParticles) return;

    const currentW = getCurrentWeatherSnapshot();
    const windSpeedKmh = currentW ? currentW.windSpeed : 30;
    const windDirDeg = currentW ? currentW.windDirDeg : 300; // Meteorological: direction wind comes FROM
    // Flow direction vector in 3D space (North = -Z, East = +X)
    const rad = ((windDirDeg + 180) * Math.PI) / 180;
    const vx = Math.sin(rad);
    const vz = -Math.cos(rad);
    const speed = (0.12 + (windSpeedKmh / 100) * 0.55);
    const streakLen = 1.6 + (windSpeedKmh / 60) * 2.4;

    const pos = windGeom.attributes.position.array;
    const halfW = WORLD_WIDTH * 0.46;
    const halfD = WORLD_DEPTH * 0.46;

    for (let i = 0; i < WIND_COUNT; i++) {
      const s = windSeeds[i];
      s.x += vx * speed * s.speedMult;
      s.z += vz * speed * s.speedMult;

      if (s.x > halfW) s.x = -halfW;
      if (s.x < -halfW) s.x = halfW;
      if (s.z > halfD) s.z = -halfD;
      if (s.z < -halfD) s.z = halfD;

      // Map (x, z) back to lat/lon to sample terrain height below particle
      const u = s.x / WORLD_WIDTH + 0.5;
      const v = s.z / WORLD_DEPTH + 0.5;
      const lon = DEM.lonMin + u * (DEM.lonMax - DEM.lonMin);
      const lat = DEM.latMax - v * (DEM.latMax - DEM.latMin);
      const terrY = (sampleDemElev(lat, lon) - BASE_ELEV) * ELEV_SCALE;
      const y = Math.max(terrY + 2.2, terrY + s.yOffset * 0.45);

      const idx = i * 6;
      pos[idx] = s.x;
      pos[idx + 1] = y;
      pos[idx + 2] = s.z;
      pos[idx + 3] = s.x - vx * streakLen;
      pos[idx + 4] = y;
      pos[idx + 5] = s.z - vz * streakLen;
    }
    windGeom.attributes.position.needsUpdate = true;
  }

  // ==========================================
  // 4. 3D FLOATING HTML MARKERS (WALLS, HAZARDS, HUTS, SUMMIT)
  // ==========================================
  const markersLayer = document.getElementById("markers-layer");
  const markerObjects = [];

  function build3DHtmlMarkers() {
    markersLayer.innerHTML = "";
    markerObjects.length = 0;

    // 1. Mont Blanc Summit Marker
    createMarker({
      id: "summit-pin",
      name: "Mont Blanc Top",
      elev: 4808,
      lat: DATA.summit.lat,
      lon: DATA.summit.lon,
      category: "summit",
      onClick: () => inspectFeature({
        title: "Mont Blanc / Monte Bianco (4.808 m)",
        meta: "4.808 m • Hoogste top van de Alpen • Samenkomst alle 3 routes",
        body: "De smalle maar langgerekte topgraat op de Frans-Italiaanse grens. Vanaf hier heb je bij helder weer uitzicht tot de Matterhorn, Monte Rosa, Gran Paradiso en het Jura-gebergte.",
        lat: DATA.summit.lat,
        lon: DATA.summit.lon
      })
    });

    // 2. Named Walls, Ridges, Couloirs & Hazards from DATA.highlights
    DATA.highlights.forEach((hl) => {
      createMarker({
        id: hl.id,
        name: hl.name,
        elev: hl.elev,
        lat: hl.lat,
        lon: hl.lon,
        category: hl.category, // 'hazard' | 'wall' | 'face' | 'hut'
        onClick: () => selectHighlight(hl.id, true)
      });
    });

    // 3. Key Mountain Huts & Start Stations
    const extraHuts = [
      {
        id: "hut-gouter",
        name: "Refuge du Goûter",
        elev: 3835,
        lat: 45.8482,
        lon: 6.8313,
        category: "hut",
        meta: "3.835 m • Goûter Route • Hoogste berghut van Frankrijk",
        desc: "Futuristische eivormige hut boven de steile westwand van de Aiguille du Goûter. Capaciteit 120 klimmers; verplichte reservering op naam voor beklimmingen in juli."
      },
      {
        id: "hut-teterousse",
        name: "Refuge de Tête Rousse",
        elev: 3167,
        lat: 45.8531,
        lon: 6.8143,
        category: "hut",
        meta: "3.167 m • Goûter Route • Vlak voor het Grand Couloir",
        desc: "Uitvalsbasis aan de voet van het Grand Couloir. Ideaal om vroeg in de ochtend (06:00) het nog bevroren couloir over te steken."
      },
      {
        id: "hut-cosmiques",
        name: "Refuge des Cosmiques",
        elev: 3613,
        lat: 45.8732,
        lon: 6.8819,
        category: "hut",
        meta: "3.613 m • Trois Monts Route • Nabij Aiguille du Midi",
        desc: "Startpunt voor de Trois Monts-traverse. Snel bereikbaar via de Téléphérique de l'Aiguille du Midi (3.842 m)."
      },
      {
        id: "hut-gonella",
        name: "Rifugio Gonella",
        elev: 3071,
        lat: 45.8168,
        lon: 6.8376,
        category: "hut",
        meta: "3.071 m • Gonella Route • Aiguilles Grises (Italië)",
        desc: "Spectaculair gelegen Italiaanse hut boven de Miage-gletsjer. Uitvalsbasis voor de klim over de Dôme-gletsjer en Piton des Italiens."
      }
    ];

    extraHuts.forEach((h) => {
      createMarker({
        id: h.id,
        name: h.name,
        elev: h.elev,
        lat: h.lat,
        lon: h.lon,
        category: h.category,
        onClick: () => inspectFeature({
          title: h.name,
          meta: h.meta,
          body: h.desc,
          lat: h.lat,
          lon: h.lon
        })
      });
    });
  }

  function createMarker(cfg) {
    const el = document.createElement("div");
    el.className = `marker-3d cat-${cfg.category}`;
    el.dataset.id = cfg.id;
    el.dataset.category = cfg.category;
    el.innerHTML = `
      <div class="marker-pill">
        <span class="marker-dot"></span>
        <span>${cfg.name}</span>
        <span class="marker-elev">${cfg.elev}m</span>
      </div>
      <div class="marker-stem"></div>
      <div class="marker-anchor"></div>
    `;
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      cfg.onClick();
    });
    markersLayer.appendChild(el);

    const pos3D = latLonToVector3(cfg.lat, cfg.lon, 32);
    markerObjects.push({ id: cfg.id, category: cfg.category, el, pos3D });
  }

  build3DHtmlMarkers();

  function update3DMarkersProjection() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const projVec = new THREE.Vector3();

    markerObjects.forEach((m) => {
      // Filter check
      let visible = true;
      if (state.markerFilter === "walls") {
        visible = m.category === "wall" || m.category === "hazard" || m.category === "face" || m.category === "summit";
      } else if (state.markerFilter === "huts") {
        visible = m.category === "hut" || m.category === "summit";
      }

      if (!visible) {
        m.el.style.display = "none";
        return;
      }

      projVec.copy(m.pos3D).project(camera);
      if (projVec.z > 1.0 || projVec.z < -1.0) {
        m.el.style.display = "none";
        return;
      }

      const x = (projVec.x * 0.5 + 0.5) * width;
      const y = (-(projVec.y * 0.5) + 0.5) * height;

      // Hide markers that drift behind side docks to keep UI ultra-clean
      if (x < 355 && y > 75 && y < height - 175) {
        m.el.style.opacity = "0.18";
      } else if (x > width - 365 && y > 75 && y < height - 175) {
        m.el.style.opacity = "0.18";
      } else if (y > height - 165 || y < 65) {
        m.el.style.opacity = "0.18";
      } else {
        m.el.style.opacity = "1";
      }

      m.el.style.display = "flex";
      m.el.style.left = `${x.toFixed(1)}px`;
      m.el.style.top = `${y.toFixed(1)}px`;
      m.el.style.zIndex = Math.round((1 - projVec.z) * 1000);
    });
  }

  // ==========================================
  // 5. SMOOTH 3D CAMERA FLY-TO ANIMATION
  // ==========================================
  let cameraTween = null;

  function flyCameraTo(targetPos, camOffset, durationMs = 1100) {
    const startCam = camera.position.clone();
    const startTarget = controls.target.clone();
    const endTarget = targetPos.clone();
    const endCam = targetPos.clone().add(camOffset);

    cameraTween = {
      startCam,
      startTarget,
      endCam,
      endTarget,
      startTime: performance.now(),
      duration: durationMs
    };
  }

  function inspectFeature({ title, meta, body, lat, lon }) {
    const inspector = document.getElementById("feature-inspector");
    document.getElementById("fi-title").textContent = title;
    document.getElementById("fi-meta").textContent = meta;
    document.getElementById("fi-body").textContent = body;
    inspector.classList.add("visible");

    if (lat && lon) {
      const pos = latLonToVector3(lat, lon, 25);
      terrainUniforms.uHighlightPos.value.copy(pos);

      // Compute smart camera offset facing the feature from outside the mountain center
      const dirFromSummit = new THREE.Vector3(pos.x, 0, pos.z);
      if (dirFromSummit.lengthSq() < 4) dirFromSummit.set(-1, 0, -1);
      dirFromSummit.normalize();
      const offset = new THREE.Vector3(dirFromSummit.x * 36, 22, dirFromSummit.z * 36);
      flyCameraTo(pos, offset, 1050);
    }
  }

  document.getElementById("fi-close").addEventListener("click", () => {
    document.getElementById("feature-inspector").classList.remove("visible");
    terrainUniforms.uHighlightPos.value.set(9999, 9999, 9999);
  });

  // ==========================================
  // 6. ROUTES UI, 3D ROUTE FOLLOWER & ELEVATION PROFILE
  // ==========================================
  function getSelectedRoute() {
    return DATA.routes.find((r) => r.id === state.selectedRouteId) || DATA.routes[0];
  }

  function updateRouteVisibility() {
    DATA.routes.forEach((r) => {
      const rm = routeMeshes[r.id];
      const isSelected = r.id === state.selectedRouteId;
      if (state.showAllRoutes) {
        rm.group.visible = true;
        rm.tubeMesh.material.opacity = isSelected ? 1.0 : 0.72;
        rm.haloMesh.material.opacity = isSelected ? 0.32 : 0.14;
      } else {
        rm.group.visible = true;
        rm.tubeMesh.material.opacity = isSelected ? 1.0 : 0.22;
        rm.haloMesh.material.opacity = isSelected ? 0.30 : 0.05;
      }
    });
  }

  function renderRouteDetailCard() {
    const route = getSelectedRoute();
    const containerEl = document.getElementById("route-detail-container");

    const waypointsHtml = route.waypoints
      .map((wp, idx) => {
        let tagHtml = "";
        if (wp.type === "hazard") tagHtml = `<span class="wp-tag tag-hazard">Gevaar</span>`;
        else if (wp.type === "crux") tagHtml = `<span class="wp-tag tag-crux">Crux / Muur</span>`;
        else if (wp.type === "hut") tagHtml = `<span class="wp-tag tag-hut">Berghut</span>`;
        else if (wp.type === "summit") tagHtml = `<span class="wp-tag tag-summit">Top 4808m</span>`;

        return `
          <div class="waypoint-item ${idx === state.activeWaypointIdx ? "active" : ""}" data-wp-idx="${idx}">
            <div class="wp-top">
              <div class="wp-name">
                <span>${idx + 1}. ${wp.name}</span>
                ${tagHtml}
              </div>
              <div class="wp-meta">${wp.elev}m • ${wp.timeHr}u</div>
            </div>
            <div class="wp-desc">${wp.desc}</div>
          </div>
        `;
      })
      .join("");

    containerEl.innerHTML = `
      <div class="route-card" style="border-color: ${route.color}55;">
        <div class="route-card-header">
          <div>
            <div class="route-card-title">
              <span class="color-swatch" style="background:${route.color}"></span>
              <span>${route.name}</span>
            </div>
            <div class="route-subtitle">${route.subtitle}</div>
          </div>
          <span class="route-grade-badge">${route.grade}</span>
        </div>

        <div class="route-stats-grid">
          <div class="stat-box">
            <div class="stat-label">Hoogteverschil</div>
            <div class="stat-val">${route.elevationGain}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">Tijdsduur</div>
            <div class="stat-val">${route.durationAscent.split("(")[0]}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">Startpunt</div>
            <div class="stat-val" style="font-size:11px;">${route.startPoint.split("—")[0]}</div>
          </div>
          <div class="stat-box">
            <div class="stat-label">Techniek / Fysiek</div>
            <div class="stat-val">Tech ${route.technicalScore}/5 • Fys ${route.physicalScore}/5</div>
          </div>
        </div>

        <div class="route-summary">${route.summary}</div>

        <div class="july-tip-box">
          <strong>Juli Klimstrategie:</strong> ${route.bestJulyStrategy}
        </div>

        <div class="fly-controls">
          <button class="btn-primary ${state.isPlayingRoute ? "playing" : ""}" id="card-fly-btn">
            ${state.isPlayingRoute ? "⏸ Pauzeer 3D Vlucht" : "▶ Volg Route in 3D (Fly-Along)"}
          </button>
          <button class="btn-secondary" id="card-overview-btn" title="Bekijk gehele route in 3D">
            Route Overzicht
          </button>
        </div>
      </div>

      <div style="font-size:11.5px; font-weight:700; color:var(--text-secondary); margin-top:4px; display:flex; justify-content:space-between;">
        <span>ETAPPES &amp; WAYPOINTS OP 3D MODEL</span>
        <span>Klik om in te zoomen</span>
      </div>
      <div class="waypoints-list">
        ${waypointsHtml}
      </div>
    `;

    document.getElementById("card-fly-btn").addEventListener("click", toggleRoutePlay);
    document.getElementById("card-overview-btn").addEventListener("click", () => focusCameraOnRoute(route.id));

    containerEl.querySelectorAll(".waypoint-item").forEach((item) => {
      item.addEventListener("click", () => {
        const idx = parseInt(item.dataset.wpIdx, 10);
        jumpToWaypoint(idx, true);
      });
    });

    // Update bottom profile header
    document.getElementById("profile-route-name").innerHTML = `
      <span class="color-swatch" style="background:${route.color}"></span>
      <span>${route.name} — Hoogteprofiel &amp; 3D Klim-Volger</span>
    `;
  }

  function focusCameraOnRoute(routeId) {
    state.isPlayingRoute = false;
    updatePlayButtons();
    if (routeId === "gouter") {
      flyCameraTo(new THREE.Vector3(-18, 35, -8), new THREE.Vector3(-58, 38, -52), 1100);
    } else if (routeId === "troismonts") {
      flyCameraTo(new THREE.Vector3(12, 38, -14), new THREE.Vector3(52, 38, -58), 1100);
    } else if (routeId === "gonella") {
      flyCameraTo(new THREE.Vector3(-14, 30, 18), new THREE.Vector3(-56, 38, 62), 1100);
    }
  }

  function jumpToWaypoint(idx, flyCam = true) {
    const route = getSelectedRoute();
    const clampedIdx = Math.max(0, Math.min(route.waypoints.length - 1, idx));
    state.activeWaypointIdx = clampedIdx;

    const totalDist = route.waypoints[route.waypoints.length - 1].distKm;
    const wp = route.waypoints[clampedIdx];
    state.routeProgress = totalDist > 0 ? wp.distKm / totalDist : 0;

    updateClimberBeaconFromProgress(flyCam);
    renderRouteDetailCard();
    drawElevationProfile();

    if (flyCam) {
      inspectFeature({
        title: `${wp.name} (${wp.elev} m)`,
        meta: `${route.name} • Afstand: ${wp.distKm.toFixed(1)} km • Klimtijd: ${wp.timeHr} u`,
        body: wp.desc,
        lat: wp.lat,
        lon: wp.lon
      });
    }
  }

  function setRouteProgress(progress, moveCameraSmooth = false) {
    state.routeProgress = Math.max(0, Math.min(1, progress));
    const route = getSelectedRoute();
    const totalDist = route.waypoints[route.waypoints.length - 1].distKm;
    const targetDist = state.routeProgress * totalDist;

    // Find closest waypoint index
    let bestIdx = 0;
    let bestDiff = 999999;
    route.waypoints.forEach((wp, i) => {
      const d = Math.abs(wp.distKm - targetDist);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = i;
      }
    });

    if (bestIdx !== state.activeWaypointIdx) {
      state.activeWaypointIdx = bestIdx;
      document.querySelectorAll(".waypoint-item").forEach((el, i) => {
        el.classList.toggle("active", i === bestIdx);
      });
    }

    updateClimberBeaconFromProgress(moveCameraSmooth);
    drawElevationProfile();
  }

  function updateClimberBeaconFromProgress(trackCamera = false) {
    const route = getSelectedRoute();
    const rm = routeMeshes[route.id];
    if (!rm) return;

    const t = Math.max(0, Math.min(1, state.routeProgress));
    const pos = rm.curve.getPointAt(t);
    climberBeaconGroup.position.copy(pos);
    beaconRing.material.color.set(route.color);
    beaconBeam.material.color.set(route.color);

    // Interpolate telemetry along waypoints
    const wps = route.waypoints;
    const totalDist = wps[wps.length - 1].distKm;
    const curDist = t * totalDist;

    let wpA = wps[0];
    let wpB = wps[wps.length - 1];
    let segT = 0;
    for (let i = 0; i < wps.length - 1; i++) {
      if (curDist >= wps[i].distKm && curDist <= wps[i + 1].distKm) {
        wpA = wps[i];
        wpB = wps[i + 1];
        const span = Math.max(0.001, wpB.distKm - wpA.distKm);
        segT = (curDist - wpA.distKm) / span;
        break;
      }
    }

    const curElev = Math.round(wpA.elev + (wpB.elev - wpA.elev) * segT);
    const curName = segT < 0.5 ? wpA.name : wpB.name;
    const curTime = segT < 0.5 ? wpA.timeHr : wpB.timeHr;
    const tempAtElev = estimateTempAtAltitude(curElev);

    document.getElementById("ro-wp-name").textContent = curName;
    document.getElementById("ro-elev").textContent = `${curElev} m`;
    document.getElementById("ro-dist").textContent = `${curDist.toFixed(1)} km`;
    document.getElementById("ro-time").textContent = `${curTime} u`;
    document.getElementById("ro-temp").textContent = `${tempAtElev > 0 ? "+" : ""}${tempAtElev.toFixed(1)}°C`;

    if (trackCamera && state.isPlayingRoute) {
      const lookAheadT = Math.min(1, t + 0.08);
      const aheadPos = rm.curve.getPointAt(lookAheadT);
      controls.target.lerp(aheadPos, 0.08);

      // Position camera obliquely beside & above the ridge
      const radial = new THREE.Vector3(pos.x, 0, pos.z);
      if (radial.lengthSq() < 1) radial.set(-1, 0, -1);
      radial.normalize();
      const desiredCam = new THREE.Vector3(
        pos.x + radial.x * 32 - radial.z * 16,
        pos.y + 18,
        pos.z + radial.z * 32 + radial.x * 16
      );
      camera.position.lerp(desiredCam, 0.05);
    }
  }

  function toggleRoutePlay() {
    state.isPlayingRoute = !state.isPlayingRoute;
    if (state.isPlayingRoute && state.routeProgress >= 0.99) {
      state.routeProgress = 0.0;
    }
    updatePlayButtons();
  }

  function updatePlayButtons() {
    const bottomBtn = document.getElementById("btn-play-route");
    bottomBtn.textContent = state.isPlayingRoute ? "⏸ Pauzeer 3D Vlucht" : "▶ Volg Route in 3D";
    bottomBtn.classList.toggle("active", state.isPlayingRoute);

    const cardBtn = document.getElementById("card-fly-btn");
    if (cardBtn) {
      cardBtn.textContent = state.isPlayingRoute ? "⏸ Pauzeer 3D Vlucht" : "▶ Volg Route in 3D (Fly-Along)";
      cardBtn.classList.toggle("playing", state.isPlayingRoute);
    }
  }

  // Interactive Elevation Profile Canvas
  const elevCanvas = document.getElementById("elevation-canvas");
  const elevWrap = document.getElementById("profile-canvas-wrap");

  function drawElevationProfile() {
    const rect = elevWrap.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    elevCanvas.width = rect.width * dpr;
    elevCanvas.height = rect.height * dpr;
    const ctx = elevCanvas.getContext("2d");
    ctx.scale(dpr, dpr);

    const W = rect.width;
    const H = rect.height;
    ctx.clearRect(0, 0, W, H);

    const route = getSelectedRoute();
    const wps = route.waypoints;
    const maxDist = wps[wps.length - 1].distKm;
    const minElev = 1500;
    const maxElev = 5000;

    const padL = 44;
    const padR = 20;
    const padT = 14;
    const padB = 20;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    function xForDist(d) {
      return padL + (d / maxDist) * plotW;
    }
    function yForElev(e) {
      return padT + (1 - (e - minElev) / (maxElev - minElev)) * plotH;
    }

    // Horizontal elevation gridlines (2000m, 3000m, 4000m, 4808m)
    ctx.font = "500 10px 'JetBrains Mono', monospace";
    ctx.fillStyle = "#64748B";
    [2000, 3000, 4000, 4808].forEach((elev) => {
      const y = yForElev(elev);
      ctx.strokeStyle = elev === 4808 ? "rgba(56, 189, 248, 0.25)" : "rgba(148, 163, 184, 0.12)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(W - padR, y);
      ctx.stroke();
      ctx.fillText(`${elev}m`, 4, y + 3);
    });

    // Draw 0°C Freezing Level line on the elevation chart
    const freezeElev = terrainUniforms.uFreezingElev.value;
    if (freezeElev >= minElev && freezeElev <= maxElev) {
      const fy = yForElev(freezeElev);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "rgba(0, 229, 255, 0.65)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(padL, fy);
      ctx.lineTo(W - padR, fy);
      ctx.stroke();
      ctx.fillStyle = "#38BDF8";
      ctx.fillText(`0°C (${Math.round(freezeElev)}m)`, W - padR - 78, fy - 4);
      ctx.restore();
    }

    // Filled gradient under route elevation curve
    const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, `${route.color}66`);
    grad.addColorStop(1, `${route.color}05`);

    ctx.beginPath();
    ctx.moveTo(xForDist(0), padT + plotH);
    wps.forEach((wp) => {
      ctx.lineTo(xForDist(wp.distKm), yForElev(wp.elev));
    });
    ctx.lineTo(xForDist(maxDist), padT + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Route elevation stroke
    ctx.beginPath();
    wps.forEach((wp, i) => {
      const x = xForDist(wp.distKm);
      const y = yForElev(wp.elev);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = route.color;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Waypoint dots & labels
    wps.forEach((wp, i) => {
      const x = xForDist(wp.distKm);
      const y = yForElev(wp.elev);
      ctx.beginPath();
      ctx.arc(x, y, i === state.activeWaypointIdx ? 5 : 3.2, 0, Math.PI * 2);
      if (wp.type === "hazard") ctx.fillStyle = "#F43F5E";
      else if (wp.type === "hut") ctx.fillStyle = "#10B981";
      else if (wp.type === "summit") ctx.fillStyle = "#38BDF8";
      else ctx.fillStyle = "#FFFFFF";
      ctx.fill();

      // Label key waypoints along bottom/top
      if (wp.type === "hut" || wp.type === "hazard" || wp.type === "summit" || i === 0 || wp.type === "peak") {
        ctx.fillStyle = i === state.activeWaypointIdx ? "#FFFFFF" : "#94A3B8";
        ctx.font = i === state.activeWaypointIdx ? "600 10px 'Inter', sans-serif" : "500 9.5px 'Inter', sans-serif";
        const shortName = wp.name.split("(")[0].trim().slice(0, 16);
        const textX = Math.min(W - padR - 55, Math.max(padL, x - 22));
        ctx.fillText(shortName, textX, H - 5);
      }
    });

    // Current Climber Progress Playhead
    const curX = padL + state.routeProgress * plotW;
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(curX, padT);
    ctx.lineTo(curX, padT + plotH);
    ctx.stroke();

    // Glowing playhead circle on curve
    const curDist = state.routeProgress * maxDist;
    let curElev = wps[0].elev;
    for (let i = 0; i < wps.length - 1; i++) {
      if (curDist >= wps[i].distKm && curDist <= wps[i + 1].distKm) {
        const t = (curDist - wps[i].distKm) / Math.max(0.001, wps[i + 1].distKm - wps[i].distKm);
        curElev = wps[i].elev + (wps[i + 1].elev - wps[i].elev) * t;
        break;
      }
    }
    const curY = yForElev(curElev);
    ctx.beginPath();
    ctx.arc(curX, curY, 6, 0, Math.PI * 2);
    ctx.fillStyle = route.color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#FFFFFF";
    ctx.stroke();
  }

  // Scrubbing interaction on the elevation chart
  let isScrubbingProfile = false;
  function handleProfilePointer(e) {
    const rect = elevWrap.getBoundingClientRect();
    const padL = 44;
    const padR = 20;
    const plotW = rect.width - padL - padR;
    const relX = e.clientX - rect.left - padL;
    const prog = Math.max(0, Math.min(1, relX / plotW));
    state.isPlayingRoute = false;
    updatePlayButtons();
    setRouteProgress(prog, false);

    // Move camera focus gently toward scrubbed position
    const route = getSelectedRoute();
    const rm = routeMeshes[route.id];
    if (rm) {
      const pos = rm.curve.getPointAt(prog);
      controls.target.lerp(pos, 0.25);
    }
  }

  elevWrap.addEventListener("mousedown", (e) => {
    isScrubbingProfile = true;
    handleProfilePointer(e);
  });
  window.addEventListener("mousemove", (e) => {
    if (isScrubbingProfile) handleProfilePointer(e);
  });
  window.addEventListener("mouseup", () => {
    isScrubbingProfile = false;
  });

  // ==========================================
  // 7. NAMED WALLS & HIGHLIGHTS TAB + JULY GUIDE
  // ==========================================
  function renderHighlightsList() {
    const listEl = document.getElementById("highlights-list-container");
    listEl.innerHTML = DATA.highlights
      .map((hl) => {
        const badgeClass = `cat-badge-${hl.category}`;
        return `
          <div class="highlight-card ${state.selectedHighlightId === hl.id ? "active" : ""}" data-hl-id="${hl.id}">
            <div class="hl-header">
              <span class="hl-cat-badge ${badgeClass}">${hl.categoryLabel}</span>
              <span style="font-family:var(--font-mono); font-size:11px; color:var(--accent-sky);">${hl.elev} m</span>
            </div>
            <div class="hl-title">${hl.name}</div>
            <div class="hl-specs">
              <span>📍 ${hl.route}</span>
              <span>•</span>
              <span>📐 ${hl.slope}</span>
            </div>
            <div class="hl-desc">${hl.description}</div>
            <div class="hl-tip"><strong>Klimtip:</strong> ${hl.climberTip}</div>
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll(".highlight-card").forEach((card) => {
      card.addEventListener("click", () => {
        selectHighlight(card.dataset.hlId, true);
      });
    });
  }

  function selectHighlight(hlId, fly = true) {
    state.selectedHighlightId = hlId;
    const hl = DATA.highlights.find((h) => h.id === hlId);
    if (!hl) return;

    renderHighlightsList();

    // Highlight active 3D HTML marker
    document.querySelectorAll(".marker-3d").forEach((el) => {
      el.classList.toggle("active-marker", el.dataset.id === hlId);
    });

    if (fly) {
      inspectFeature({
        title: `${hl.name} (${hl.elev} m)`,
        meta: `${hl.categoryLabel} • ${hl.route} • Helling: ${hl.slope}`,
        body: `${hl.description} — Tip: ${hl.climberTip}`,
        lat: hl.lat,
        lon: hl.lon
      });
    }
  }

  function renderJulyGuide() {
    const containerEl = document.getElementById("july-guide-container");
    const cardsHtml = DATA.julyChecklist
      .map(
        (item) => `
        <div class="route-card">
          <div class="hl-title" style="color:var(--accent-sky);">${item.title}</div>
          <div class="hl-desc">${item.text}</div>
        </div>
      `
      )
      .join("");

    containerEl.innerHTML = `
      <div class="route-card" style="border-color:rgba(56,189,248,0.4);">
        <div class="hl-title">Mont Blanc in Juli: Wat je moet weten</div>
        <div class="hl-desc">
          Juli is de populairste maand voor de Mont Blanc: de dagen zijn lang en de sneeuwbedekking op de hoge graten is vaak nog goed geconsolideerd. Tegelijk ligt de <strong>0°C-vorstgrens</strong> in juli regelmatig boven de 3.800m, waardoor steenslag in het <em>Grand Couloir</em> en zachte sneeuwbruggen op de <em>Dôme-gletsjer</em> in de middag toenemen.
        </div>
      </div>
      ${cardsHtml}
      <div class="route-card">
        <div class="hl-title" style="color:var(--accent-emerald);">Vergelijking van de 3 Routes voor Juli</div>
        <div class="hl-desc">
          • <strong style="color:#FF5500">Goûter Route (PD):</strong> Technisch het meest overzichtelijk, maar druk en met het steenslagrisico van het Grand Couloir.<br/><br/>
          • <strong style="color:#00E5FF">Trois Monts (PD+/AD-):</strong> Snelle toegang via Aiguille du Midi, 50° ijsmuur bij Col du Mont Maudit en séracrisico op de Tacul.<br/><br/>
          • <strong style="color:#C6FF00">Gonella Route (AD-):</strong> Wild, rustig en een gigantische klim vanuit Italië; vooral begin/midden juli in topconditie vóór de gletsjerspleten te breed openen.
        </div>
      </div>
    `;
  }

  renderRouteDetailCard();
  renderHighlightsList();
  renderJulyGuide();

  // ==========================================
  // 8. LIVE MULTI-ALTITUDE WEATHER FORECAST (OPEN-METEO API + JULY SIMULATOR)
  // ==========================================
  const DAY_NAMES_NL = ["Zo", "Ma", "Di", "Wo", "Do", "Vr", "Za"];

  // Build realistic July reference forecast (7 days x 24 hours across 5 altitudes)
  function generateJulyReferenceWeather() {
    const days = [];
    const baseDate = new Date(2026, 6, 15); // 15 July
    for (let d = 0; d < 7; d++) {
      const dateObj = new Date(baseDate.getTime() + d * 86400000);
      const dateStr = dateObj.toISOString().slice(0, 10);
      // Day 0,1,2: High-pressure sunny July summit window; Day 3: afternoon convective clouds; Day 4: front; Day 5,6: clearing
      const synPattern = [
        { isoBase: 4150, windTop: 22, cloudAfternoon: 15, precipProb: 5, label: "Ideaal Hoogtedruk Topvenster" },
        { isoBase: 4300, windTop: 18, cloudAfternoon: 20, precipProb: 10, label: "Zonnig & Warm (Vroeg starten!)" },
        { isoBase: 4050, windTop: 32, cloudAfternoon: 35, precipProb: 15, label: "Goed Topvenster in Ochtend" },
        { isoBase: 3750, windTop: 48, cloudAfternoon: 75, precipProb: 55, label: "Middagonweer & Toenemende Wind" },
        { isoBase: 3250, windTop: 68, cloudAfternoon: 90, precipProb: 80, label: "Koufront & Storm op 4.800m" },
        { isoBase: 3600, windTop: 38, cloudAfternoon: 30, precipProb: 20, label: "Opklarend met Verse Sneeuw" },
        { isoBase: 4100, windTop: 24, cloudAfternoon: 15, precipProb: 5, label: "Nieuw Stabiel Juli Topvenster" }
      ][d];

      const hours = [];
      for (let h = 0; h < 24; h++) {
        const diurnal = Math.sin(((h - 5) / 24) * Math.PI * 2); // Peak warmth at 14:00
        const freezingLevel = Math.round(synPattern.isoBase + diurnal * 240);
        const windSpeedTop = Math.round(synPattern.windTop + (h > 13 ? 10 : 0));
        const cloudCover = Math.min(100, Math.max(5, Math.round(h >= 13 && h <= 19 ? synPattern.cloudAfternoon : synPattern.cloudAfternoon * 0.4)));
        const precipProb = h >= 14 && h <= 20 ? synPattern.precipProb : Math.round(synPattern.precipProb * 0.3);
        const precipMm = precipProb > 50 ? +(0.8 + (precipProb - 50) * 0.06).toFixed(1) : 0.0;

        hours.push({
          hour: h,
          freezingLevel,
          windDirDeg: 285,
          windDirLabel: "WNW",
          cloudCover,
          precipProb,
          precipMm,
          daySummary: synPattern.label,
          altitudes: DATA.weatherStations.map((st, idx) => {
            // Standard alpine moist lapse rate ~0.65°C per 100m relative to freezing level
            const diurnalAmp = (4 - idx) * 1.1 + 1.2;
            const temp = +(((freezingLevel - st.elev) / 100) * 0.65 + diurnal * diurnalAmp * 0.35).toFixed(1);
            const windFactor = 0.25 + (idx / 4) * 0.75;
            const windSpeed = Math.round(windSpeedTop * windFactor);
            const windGusts = Math.round(windSpeed * 1.42);
            const feelsLike = computeWindChill(temp, windSpeed);
            return {
              temp,
              feelsLike,
              windSpeed,
              windGusts,
              condText: getConditionText(temp, cloudCover, precipMm, windSpeed)
            };
          })
        });
      }
      days.push({
        dateStr,
        dayName: `Jul ${15 + d}`,
        hours
      });
    }
    return days;
  }

  function computeWindChill(tempC, windKmh) {
    if (tempC > 10 || windKmh < 5) return tempC;
    const vPow = Math.pow(windKmh, 0.16);
    const wc = 13.12 + 0.6215 * tempC - 11.37 * vPow + 0.3965 * tempC * vPow;
    return +wc.toFixed(1);
  }

  function degToCompass(deg) {
    const dirs = ["N", "NNO", "NO", "ONO", "O", "OZO", "ZO", "ZZO", "Z", "ZZW", "ZW", "WZW", "W", "WNW", "NW", "NNW"];
    return dirs[Math.round(deg / 22.5) % 16];
  }

  function getConditionText(temp, clouds, precip, wind) {
    if (precip >= 1.5) return temp <= 0 ? "Sneeuwval & White-out" : "Regen / Natte Sneeuw";
    if (precip > 0.1) return temp <= 0 ? "Lichte Sneeuwbuien" : "Lichte Neerslag";
    if (wind >= 60) return "Stormwind op Graat!";
    if (clouds > 75) return "Zwaar Bewolkt / Mist";
    if (clouds > 35) return "Halfbewolkt Alpien";
    return temp <= -5 ? "Helder & Vriezend" : "Zonnig & Helder";
  }

  // Fetch Real Live 7-Day Multi-Pressure-Level Weather from Open-Meteo for Mont Blanc
  async function fetchLiveMontBlancWeather() {
    state.julySimWeather = generateJulyReferenceWeather();
    try {
      const url =
        "https://api.open-meteo.com/v1/forecast?latitude=45.8326&longitude=6.8652" +
        "&hourly=temperature_2m,precipitation_probability,precipitation,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m,freezing_level_height," +
        "temperature_900hPa,temperature_700hPa,temperature_600hPa,temperature_550hPa," +
        "wind_speed_900hPa,wind_speed_700hPa,wind_speed_600hPa,wind_speed_550hPa" +
        "&timezone=Europe%2FParis&forecast_days=7";

      const resp = await fetch(url);
      if (!resp.ok) throw new Error("Open-Meteo HTTP " + resp.status);
      const json = await resp.json();
      const H = json.hourly;

      const days = [];
      for (let d = 0; d < 7; d++) {
        const baseIdx = d * 24;
        const rawTime = H.time[baseIdx];
        const dateObj = new Date(rawTime);
        const dayName = d === 0 ? "Vandaag" : `${DAY_NAMES_NL[dateObj.getDay()]} ${dateObj.getDate()}`;

        const hours = [];
        for (let h = 0; h < 24; h++) {
          const i = baseIdx + h;
          const freezeLvl = Math.round(H.freezing_level_height?.[i] ?? 3200);
          const windDirDeg = Math.round(H.wind_direction_10m?.[i] ?? 290);
          const windDirLabel = degToCompass(windDirDeg);
          const cloudCover = Math.round(H.cloud_cover?.[i] ?? 25);
          const precipProb = Math.round(H.precipitation_probability?.[i] ?? 0);
          const precipMm = +(H.precipitation?.[i] ?? 0).toFixed(1);

          // Free-atmosphere pressure temperatures & winds:
          // 900hPa (~1000m Chamonix), 700hPa (~3100m Tête Rousse), 650hPa (~3835m Goûter), 600hPa (~4362m Vallot), 550hPa (~4808m Summit)
          const t900 = H.temperature_900hPa?.[i] ?? ((freezeLvl - 1035) * 0.0065);
          const t700 = H.temperature_700hPa?.[i] ?? ((freezeLvl - 3167) * 0.0065);
          const t600 = H.temperature_600hPa?.[i] ?? ((freezeLvl - 4362) * 0.0065);
          const t550 = H.temperature_550hPa?.[i] ?? ((freezeLvl - 4808) * 0.0065);
          const t650 = (t700 + t600) * 0.5;

          const w900 = H.wind_speed_900hPa?.[i] ?? 10;
          const w700 = H.wind_speed_700hPa?.[i] ?? 22;
          const w600 = H.wind_speed_600hPa?.[i] ?? 35;
          const w550 = H.wind_speed_550hPa?.[i] ?? 42;
          const w650 = (w700 + w600) * 0.5;

          const rawTemps = [t900, t700, t650, t600, t550];
          const rawWinds = [w900, w700, w650, w600, w550];

          const altitudes = DATA.weatherStations.map((st, idx) => {
            const temp = +rawTemps[idx].toFixed(1);
            const windSpeed = Math.round(rawWinds[idx]);
            const windGusts = Math.round(windSpeed * 1.38);
            const feelsLike = computeWindChill(temp, windSpeed);
            return {
              temp,
              feelsLike,
              windSpeed,
              windGusts,
              condText: getConditionText(temp, cloudCover, precipMm, windSpeed)
            };
          });

          hours.push({
            hour: h,
            freezingLevel: freezeLvl,
            windDirDeg,
            windDirLabel,
            cloudCover,
            precipProb,
            precipMm,
            altitudes
          });
        }

        days.push({
          dateStr: rawTime.slice(0, 10),
          dayName,
          hours
        });
      }

      state.liveWeather = days;
      renderWeatherUI();
    } catch (err) {
      console.warn("Live Open-Meteo fallback to July reference dataset:", err);
      state.liveWeather = state.julySimWeather;
      renderWeatherUI();
    }
  }

  function getActiveWeatherDataset() {
    return state.isJulySimulation
      ? state.julySimWeather
      : (state.liveWeather || state.julySimWeather);
  }

  function getCurrentWeatherSnapshot() {
    const ds = getActiveWeatherDataset();
    if (!ds) return null;
    const day = ds[state.selectedDayIdx] || ds[0];
    const hr = day.hours[state.selectedHour] || day.hours[6];
    const alt = hr.altitudes[state.selectedAltitudeIdx] || hr.altitudes[4];
    return {
      dayName: day.dayName,
      hour: hr.hour,
      freezingLevel: hr.freezingLevel,
      windDirDeg: hr.windDirDeg,
      windDirLabel: hr.windDirLabel,
      cloudCover: hr.cloudCover,
      precipProb: hr.precipProb,
      precipMm: hr.precipMm,
      temp: alt.temp,
      feelsLike: alt.feelsLike,
      windSpeed: alt.windSpeed,
      windGusts: alt.windGusts,
      condText: alt.condText,
      summitAlt: hr.altitudes[4]
    };
  }

  function estimateTempAtAltitude(elevMeters) {
    const snap = getCurrentWeatherSnapshot();
    const freeze = snap ? snap.freezingLevel : 3750;
    return ((freeze - elevMeters) / 100) * 0.65;
  }

  function renderWeatherUI() {
    const ds = getActiveWeatherDataset();
    if (!ds) return;

    // 1. Render 7-Day Selector Strip
    const dayStrip = document.getElementById("day-strip");
    dayStrip.innerHTML = ds
      .map((d, idx) => {
        const morningAlt = d.hours[6].altitudes[state.selectedAltitudeIdx];
        const tStr = `${morningAlt.temp > 0 ? "+" : ""}${Math.round(morningAlt.temp)}°`;
        return `
          <div class="day-btn ${idx === state.selectedDayIdx ? "active" : ""}" data-day-idx="${idx}">
            <span class="day-name">${d.dayName}</span>
            <span class="day-temp">${tStr}</span>
          </div>
        `;
      })
      .join("");

    dayStrip.querySelectorAll(".day-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedDayIdx = parseInt(btn.dataset.dayIdx, 10);
        renderWeatherUI();
      });
    });

    // 2. Render Primary Weather Readout
    const snap = getCurrentWeatherSnapshot();
    const st = DATA.weatherStations[state.selectedAltitudeIdx];
    const hrFormatted = `${String(snap.hour).padStart(2, "0")}:00`;

    document.getElementById("wh-station").textContent = `${st.name} (${st.elev} m)`;
    document.getElementById("wh-time").textContent = `${snap.dayName} • ${hrFormatted} u`;
    document.getElementById("wh-temp").textContent = `${snap.temp > 0 ? "+" : ""}${snap.temp.toFixed(1)}°C`;
    document.getElementById("wh-feels").textContent = `Gevoelstemp (Windchill): ${snap.feelsLike > 0 ? "+" : ""}${snap.feelsLike.toFixed(1)}°C`;
    document.getElementById("wh-cond").textContent = snap.condText;
    document.getElementById("wh-iso").textContent = `0°C Vorstgrens: ${snap.freezingLevel} m`;
    document.getElementById("wh-wind").textContent = `${snap.windSpeed} km/u ${snap.windDirLabel} (stoten ${snap.windGusts})`;
    document.getElementById("wh-precip").textContent = `${snap.precipMm} mm (${snap.precipProb}% kans)`;
    document.getElementById("wh-clouds").textContent = `${snap.cloudCover}% • ${snap.cloudCover > 70 ? "Beperkt zicht" : "Goed zicht"}`;

    // Grand Couloir Rockfall Risk Assessment based on 0°C freezing level & hour
    const couloirEl = document.getElementById("wh-couloir-risk");
    if (snap.freezingLevel < 3250) {
      couloirEl.textContent = "Laag (Wand bevroren)";
      couloirEl.style.color = "#10B981";
    } else if (snap.freezingLevel < 3800 && snap.hour <= 8) {
      couloirEl.textContent = "Matig (Vroeg passeren!)";
      couloirEl.style.color = "#F59E0B";
    } else {
      couloirEl.textContent = "Hoog (Dooi boven 3340m)";
      couloirEl.style.color = "#F43F5E";
    }

    // Update 3D Shader Freezing Level & Sun Position
    terrainUniforms.uFreezingElev.value = snap.freezingLevel;
    updateSunDirectionForHour(snap.hour);

    // Update Top Summit Go / Caution / No-Go Pill
    const sumW = snap.summitAlt;
    const statusPill = document.getElementById("summit-status-pill");
    const statusText = document.getElementById("summit-status-text");
    statusPill.className = "summit-status-pill";
    if (sumW.windSpeed >= 55 || snap.precipMm >= 1.0) {
      statusPill.classList.add("status-nogo");
      statusText.textContent = `Topvenster ${hrFormatted}: NO-GO (Wind ${sumW.windSpeed} km/u)`;
    } else if (sumW.windSpeed >= 38 || snap.precipProb >= 45 || snap.cloudCover >= 75) {
      statusPill.classList.add("status-caution");
      statusText.textContent = `Topvenster ${hrFormatted}: Let op (Topwind ${sumW.windSpeed} km/u)`;
    } else {
      statusPill.classList.add("status-go");
      statusText.textContent = `Topvenster ${hrFormatted}: Gunstig (Top ${sumW.temp}°C, ${sumW.windSpeed} km/u)`;
    }

    // 3. Render 24-Hour Table
    const dayObj = ds[state.selectedDayIdx];
    const hourlyStrip = document.getElementById("hourly-strip");
    hourlyStrip.innerHTML = dayObj.hours
      .filter((h) => h.hour % 2 === 0 || h.hour === state.selectedHour) // Show every 2h + active hour for scannability
      .map((h) => {
        const a = h.altitudes[state.selectedAltitudeIdx];
        const isSummitWin = h.hour >= 2 && h.hour <= 9;
        return `
          <div class="hourly-row ${h.hour === state.selectedHour ? "active" : ""} ${isSummitWin ? "summit-window" : ""}" data-hr="${h.hour}">
            <span class="hr-time">${String(h.hour).padStart(2, "0")}:00</span>
            <span class="hr-cond">${a.condText}</span>
            <span class="hr-temp">${a.temp > 0 ? "+" : ""}${a.temp.toFixed(1)}°C</span>
            <span class="hr-wind">${a.windSpeed} km/u</span>
            <span class="hr-precip">${h.precipProb}%</span>
          </div>
        `;
      })
      .join("");

    hourlyStrip.querySelectorAll(".hourly-row").forEach((row) => {
      row.addEventListener("click", () => {
        state.selectedHour = parseInt(row.dataset.hr, 10);
        document.getElementById("hour-slider").value = state.selectedHour;
        document.getElementById("scrubber-hour-label").textContent = `${String(state.selectedHour).padStart(2, "0")}:00 u`;
        renderWeatherUI();
      });
    });

    updateClimberBeaconFromProgress(false);
    drawElevationProfile();
  }

  function updateSunDirectionForHour(hour) {
    // Sun arc from East (+X) at 06:00, South (+Z) & High (+Y) at 13:00, West (-X) at 20:00
    const angle = ((hour - 6) / 14) * Math.PI;
    const isDay = hour >= 5 && hour <= 21;
    const x = Math.cos(angle) * 0.85;
    const y = isDay ? Math.max(0.22, Math.sin(angle) * 0.92) : 0.18;
    const z = 0.35;
    terrainUniforms.uSunDir.value.set(x, y, z).normalize();
  }

  // ==========================================
  // 9. UI EVENT BINDINGS
  // ==========================================
  // Left Dock Tabs
  document.querySelectorAll(".dock-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".dock-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const target = tab.dataset.tab;
      document.getElementById("tab-routes").style.display = target === "routes" ? "flex" : "none";
      document.getElementById("tab-highlights").style.display = target === "highlights" ? "flex" : "none";
      document.getElementById("tab-july").style.display = target === "july" ? "flex" : "none";
    });
  });

  // Route Selector Pills
  document.querySelectorAll(".route-pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const rId = btn.dataset.route;
      document.querySelectorAll(".route-pill-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");

      if (rId === "all") {
        state.showAllRoutes = true;
        updateRouteVisibility();
        flyCameraTo(new THREE.Vector3(0, 35, 0), new THREE.Vector3(-64, 52, -74), 1000);
      } else {
        state.showAllRoutes = false;
        state.selectedRouteId = rId;
        state.activeWaypointIdx = 0;
        state.routeProgress = 0;
        updateRouteVisibility();
        renderRouteDetailCard();
        updateClimberBeaconFromProgress(false);
        drawElevationProfile();
        focusCameraOnRoute(rId);
      }
    });
  });

  // 3D Render Style Switcher
  document.querySelectorAll("[data-style]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-style]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const st = btn.dataset.style;
      state.renderStyle = st === "topo" ? 0 : st === "alpine" ? 1 : 2;
      terrainUniforms.uStyle.value = state.renderStyle;
    });
  });

  // Marker Filter Switcher
  document.querySelectorAll("[data-markers]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-markers]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.markerFilter = btn.dataset.markers;
    });
  });

  // Altitude Band Selector
  document.querySelectorAll(".alt-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".alt-tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      state.selectedAltitudeIdx = parseInt(tab.dataset.altIdx, 10);
      renderWeatherUI();
    });
  });

  // Hour Slider
  const hourSlider = document.getElementById("hour-slider");
  hourSlider.addEventListener("input", () => {
    state.selectedHour = parseInt(hourSlider.value, 10);
    document.getElementById("scrubber-hour-label").textContent = `${String(state.selectedHour).padStart(2, "0")}:00 u`;
    renderWeatherUI();
  });

  // Toggle July Simulation vs Live Forecast
  const julySimBtn = document.getElementById("toggle-july-sim-btn");
  julySimBtn.addEventListener("click", () => {
    state.isJulySimulation = !state.isJulySimulation;
    state.selectedDayIdx = 0;
    julySimBtn.classList.toggle("active", state.isJulySimulation);
    julySimBtn.textContent = state.isJulySimulation ? "Toon Actueel Live Weer" : "Simuleer Juli-Topdag";
    document.getElementById("weather-mode-title").textContent = state.isJulySimulation
      ? "JULI KLIMAAT & TOPVENSTER (SIM)"
      : "ACTUEEL HOOGTEWEER (LIVE)";
    renderWeatherUI();
  });

  // Bottom Profile Controls
  document.getElementById("btn-play-route").addEventListener("click", toggleRoutePlay);
  document.getElementById("btn-prev-wp").addEventListener("click", () => {
    state.isPlayingRoute = false;
    updatePlayButtons();
    jumpToWaypoint(state.activeWaypointIdx - 1, true);
  });
  document.getElementById("btn-next-wp").addEventListener("click", () => {
    state.isPlayingRoute = false;
    updatePlayButtons();
    jumpToWaypoint(state.activeWaypointIdx + 1, true);
  });

  // Camera Presets
  document.querySelectorAll(".camera-preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cam = btn.dataset.cam;
      state.isPlayingRoute = false;
      updatePlayButtons();
      if (cam === "overview") {
        flyCameraTo(new THREE.Vector3(4, 34, 4), new THREE.Vector3(-68, 52, -82), 1000);
      } else if (cam === "north") {
        flyCameraTo(new THREE.Vector3(4, 36, 2), new THREE.Vector3(6, 46, -86), 1000);
      } else if (cam === "west") {
        flyCameraTo(new THREE.Vector3(-12, 36, 4), new THREE.Vector3(-82, 42, -18), 1000);
      } else if (cam === "south") {
        flyCameraTo(new THREE.Vector3(4, 34, 12), new THREE.Vector3(18, 44, 86), 1000);
      } else if (cam === "ToggleWind") {
        state.showWindParticles = !state.showWindParticles;
        btn.textContent = `Windstromen: ${state.showWindParticles ? "Aan" : "Uit"}`;
      }
    });
  });

  // Raycasting on 3D Terrain & Waypoint Spheres
  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  let pointerDownPos = { x: 0, y: 0 };

  renderer.domElement.addEventListener("mousedown", (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
    // Stop automatic camera tween if user grabs the 3D scene
    cameraTween = null;
  });

  renderer.domElement.addEventListener("mouseup", (e) => {
    const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    if (dist > 5) return; // Dragged orbit, not a click

    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);

    // Check if user clicked a 3D route waypoint node
    const route = getSelectedRoute();
    const rm = routeMeshes[route.id];
    if (rm) {
      const hits = raycaster.intersectObjects(rm.nodes, false);
      if (hits.length > 0) {
        const { waypointIdx } = hits[0].object.userData;
        jumpToWaypoint(waypointIdx, true);
      }
    }
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    drawElevationProfile();
  });

  // ==========================================
  // 10. MAIN ANIMATION LOOP
  // ==========================================
  let lastTime = performance.now();

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    terrainUniforms.uTime.value = now * 0.001;

    // Pulse Climber Beacon Ring
    const pulse = 1 + Math.sin(now * 0.006) * 0.22;
    beaconRing.scale.set(pulse, pulse, 1);

    // Camera Fly-To Tween
    if (cameraTween) {
      const elapsed = now - cameraTween.startTime;
      const t = Math.min(1, elapsed / cameraTween.duration);
      const ease = 1 - Math.pow(1 - t, 3); // Cubic ease-out
      camera.position.lerpVectors(cameraTween.startCam, cameraTween.endCam, ease);
      controls.target.lerpVectors(cameraTween.startTarget, cameraTween.endTarget, ease);
      if (t >= 1) cameraTween = null;
    }

    // Automatic 3D Route Fly-Along Progression
    if (state.isPlayingRoute) {
      const nextProg = state.routeProgress + dt * 0.055;
      if (nextProg >= 1.0) {
        setRouteProgress(1.0, true);
        state.isPlayingRoute = false;
        updatePlayButtons();
      } else {
        setRouteProgress(nextProg, true);
      }
    }

    updateWindParticles(dt);
    controls.update();
    renderer.render(scene, camera);
    update3DMarkersProjection();
  }

  // Initialize state & start loop
  updateRouteVisibility();
  updateClimberBeaconFromProgress(false);
  drawElevationProfile();
  fetchLiveMontBlancWeather();
  requestAnimationFrame(animate);
})();
