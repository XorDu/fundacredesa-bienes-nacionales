/**
 * @fileoverview Motor 3D Three.js: Gemelo Digital de la Quinta FUNDACREDESA en Altamira.
 * Reconstrucción tridimensional fotorrealista e interactiva de la sede institucional,
 * incluyendo terreno, jardines, losa estructural, paredes maestras, tabiquería interior,
 * 13 zonas departamentales con rótulos holográficos suspendidos, mobiliario y estaciones
 * de trabajo ejecutivas con telemetría en tiempo real.
 */

import { FUNDA_DEPARTMENTS } from './departments.js';
import { state } from './state.js';

export const threeEngine = {
  isReady: false,
  container: null,
  scene: null,
  camera: null,
  renderer: null,
  controls: null,
  raycaster: null,
  mouse: null,
  assetGroup: null,
  floorGroup: null,
  labelsGroup: null,
  hoveredMesh: null,
  cameraTargetPos: null,
  controlsTargetPos: null,
  isTweening: false,
  pointerDownPos: { x: 0, y: 0 },

  disposeGroupResources(group) {
    if (!group) return;
    group.traverse((obj) => {
      if (obj.geometry) {
        obj.geometry.dispose();
      }
      if (obj.material) {
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        materials.forEach((mat) => {
          if (mat.map) mat.map.dispose();
          mat.dispose();
        });
      }
    });
    group.clear();
  },

  init(containerId = 'threeCanvasContainer') {
    this.container = document.getElementById(containerId);
    if (!this.container || this.isReady) return;

    if (typeof THREE === 'undefined' || !THREE.OrbitControls) {
      this.container.innerHTML = `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; padding:24px; text-align:center; color:var(--text-muted);">
          <strong style="font-size:14px; color:var(--text-main);">Motor 3D (Three.js) no disponible sin conexión</strong>
          <p style="font-size:12px; margin-top:6px; max-width:420px;">Verifique el acceso al CDN de Three.js o copie three.min.js y OrbitControls.js localmente para entornos sin internet.</p>
        </div>
      `;
      return;
    }

    const width = this.container.clientWidth || 800;
    const height = this.container.clientHeight || 600;

    // 1. Escena
    this.scene = new THREE.Scene();
    this.updateThemeBackground(state.theme || 'dark');

    // 2. Cámara Isométrica Perspectiva
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 1000);
    this.camera.position.set(36, 38, 42);

    // 3. Renderer con Sombras Suaves (PBR)
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    // 4. OrbitControls con amortiguación suave
    this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI / 2.05;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 115;
    this.controls.target.set(0, 1, -2);

    // 5. Iluminación Arquitectónica Industrial
    this.setupLighting();

    // 6. Grupos de Escena
    this.floorGroup = new THREE.Group();
    this.labelsGroup = new THREE.Group();
    this.assetGroup = new THREE.Group();
    this.scene.add(this.floorGroup);
    this.scene.add(this.labelsGroup);
    this.scene.add(this.assetGroup);

    // 7. Raycasting
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2(-999, -999);

    // 8. Construir Plano Arquitectónico y Activos
    this.buildArchitecturalFloorPlan();
    this.rebuildAssetMeshes();

    // 9. Event Listeners del Canvas
    this.container.addEventListener('mousemove', (e) => this.onMouseMove(e));
    this.container.addEventListener('click', (e) => this.onClick(e));
    this.container.addEventListener('mouseleave', () => this.onMouseLeave());

    // Drag detection para evitar clicks accidentales durante la rotación orbital
    this.container.addEventListener('pointerdown', (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    // ResizeObserver para ajuste fluido de dimensiones
    const resizeObserver = new ResizeObserver(() => this.handleResize());
    resizeObserver.observe(this.container);

    this.isReady = true;
    this.animate();
  },

  updateThemeBackground(theme) {
    if (!this.scene) return;
    const isDark = theme === 'dark';
    const bgColor = isDark ? 0x090A0D : 0xE7E5DC;
    this.scene.background = new THREE.Color(bgColor);
    this.scene.fog = new THREE.FogExp2(bgColor, 0.007);
  },

  updateThemePalette(theme) {
    this.updateThemeBackground(theme);
    if (this.floorGroup) {
      this.buildArchitecturalFloorPlan();
    }
  },

  setupLighting() {
    // Luz Ambiental Suave con Tinte Cielo
    const ambient = new THREE.AmbientLight(0xE8F0FF, 0.6);
    this.scene.add(ambient);

    // Luz Solar Principal con Sombras Arquitectónicas Suaves (PCF 4K)
    const sun = new THREE.DirectionalLight(0xFFF8E7, 1.05);
    sun.position.set(38, 55, 32);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 4096;
    sun.shadow.mapSize.height = 4096;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 160;
    sun.shadow.camera.left = -42;
    sun.shadow.camera.right = 42;
    sun.shadow.camera.top = 42;
    sun.shadow.camera.bottom = -42;
    sun.shadow.bias = -0.0003;
    sun.shadow.radius = 2.0;
    this.scene.add(sun);

    // Luz de Relleno Fría (North Fill)
    const fill = new THREE.DirectionalLight(0x8EAECF, 0.38);
    fill.position.set(-32, 28, -25);
    this.scene.add(fill);

    // Acentos Lumínicos Interiores (Hall y Recepción)
    const recepSpot = new THREE.PointLight(0xFF7043, 0.5, 20);
    recepSpot.position.set(0, 4.5, 14);
    this.scene.add(recepSpot);

    const hallSpot = new THREE.PointLight(0xFFD54F, 0.35, 30);
    hallSpot.position.set(0, 4.5, -4);
    this.scene.add(hallSpot);
  },

  buildArchitecturalFloorPlan() {
    this.disposeGroupResources(this.floorGroup);
    this.disposeGroupResources(this.labelsGroup);

    const isDark = (state.theme || 'dark') === 'dark';

    // ═══ PALETA DE MATERIALES ARQUITECTÓNICOS ══════════════════════════════
    const matTerrain = new THREE.MeshStandardMaterial({
      color: isDark ? 0x0D0E12 : 0x2C3038,
      roughness: 0.95,
      metalness: 0.05,
    });
    const matGarden = new THREE.MeshStandardMaterial({
      color: isDark ? 0x122416 : 0x3E6B48,
      roughness: 0.88,
      metalness: 0.02,
    });
    const matBuildingSlab = new THREE.MeshStandardMaterial({
      color: isDark ? 0x141720 : 0xE4E0D6,
      roughness: 0.75,
      metalness: 0.08,
    });
    const matWallExterior = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1E222E : 0xC7C3B7,
      roughness: 0.65,
      metalness: 0.12,
    });
    const matWallInterior = new THREE.MeshStandardMaterial({
      color: isDark ? 0x262B3A : 0xBAB6AA,
      roughness: 0.72,
      metalness: 0.06,
    });
    const matCorridor = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1A1E28 : 0xD5D0C4,
      roughness: 0.55,
      metalness: 0.12,
    });

    const WALL_H = 3.0;   // Altura de paredes maestras
    const PART_H = 2.1;   // Altura de tabiquería interior
    const WALL_T = 0.35;  // Grosor de paredes maestras
    const PART_T = 0.14;  // Grosor de particiones

    const makeWall = (x, y, z, w, h, d, mat, castShadow = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y + h / 2, z);
      if (castShadow) {
        m.castShadow = true;
        m.receiveShadow = true;
      } else {
        m.receiveShadow = true;
      }
      return m;
    };

    // ═══ 1. TERRENO EXTERIOR / QUINTA GROUNDS (64 x 62) ══════════════════
    const terrain = new THREE.Mesh(new THREE.BoxGeometry(64, 0.4, 62), matTerrain);
    terrain.position.set(0, -0.2, 2);
    terrain.receiveShadow = true;
    this.floorGroup.add(terrain);

    // Jardín Frontal de Altamira (Vegetación residencial)
    const garden = new THREE.Mesh(new THREE.BoxGeometry(44, 0.42, 10), matGarden);
    garden.position.set(0, -0.18, 23);
    garden.receiveShadow = true;
    this.floorGroup.add(garden);

    // Estacionamiento Institucional (5 plazas señalizadas con acento técnico)
    const lineMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0x555C6E : 0xFFFFFF,
      transparent: true,
      opacity: 0.55,
    });
    for (let i = -2; i <= 2; i++) {
      const slotLine = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.015, 5.5), lineMat);
      slotLine.position.set(i * 5.2, 0.02, 25.25);
      this.floorGroup.add(slotLine);
    }
    const stopBar = new THREE.Mesh(new THREE.BoxGeometry(26, 0.015, 0.08), lineMat);
    stopBar.position.set(0, 0.02, 22.6);
    this.floorGroup.add(stopBar);

    // Árboles y Paisajismo Tropical (Caracas / El Ávila)
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4E3629, roughness: 0.9 });
    const foliageMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1B3820 : 0x2E7D32,
      roughness: 0.8,
    });
    const palmPositions = [
      [-18, 24], [-12, 26], [12, 26], [18, 24], [-24, 10], [24, 10],
    ];
    palmPositions.forEach(([tx, tz]) => {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 2.2, 8), trunkMat);
      trunk.position.set(tx, 1.1, tz);
      trunk.castShadow = true;
      this.floorGroup.add(trunk);

      const crown = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 8), foliageMat);
      crown.scale.set(1.2, 0.85, 1.2);
      crown.position.set(tx, 2.5, tz);
      crown.castShadow = true;
      this.floorGroup.add(crown);
    });

    // ═══ 2. LOSA ESTRUCTURAL DE LA QUINTA (48 x 45) ══════════════════════
    const buildingFloor = new THREE.Mesh(new THREE.BoxGeometry(48, 0.44, 45), matBuildingSlab);
    buildingFloor.position.set(0, 0.0, -3.5);
    buildingFloor.receiveShadow = true;
    this.floorGroup.add(buildingFloor);

    // Cuadrícula Técnica Suiza en el Piso Interior
    const grid = new THREE.GridHelper(
      46,
      46,
      isDark ? 0x252936 : 0xAAA599,
      isDark ? 0x161822 : 0xC8C4B8
    );
    grid.position.set(0, 0.225, -3.5);
    this.floorGroup.add(grid);

    // ═══ 3. PAREDES EXTERIORES CON ACCESO PRINCIPAL ══════════════════════
    // Pared Norte (Posterior)
    this.floorGroup.add(makeWall(0, 0, -25.8, 48, WALL_H, WALL_T, matWallExterior));
    // Paredes Sur (Frontal, con abertura central para el pórtico)
    this.floorGroup.add(makeWall(-14, 0, 18.8, 20, WALL_H, WALL_T, matWallExterior));
    this.floorGroup.add(makeWall(14, 0, 18.8, 20, WALL_H, WALL_T, matWallExterior));
    // Dintel de entrada
    this.floorGroup.add(makeWall(0, 2.4, 18.8, 8, WALL_H - 2.4, WALL_T, matWallExterior));
    // Pared Oeste
    this.floorGroup.add(makeWall(-23.8, 0, -3.5, WALL_T, WALL_H, 45, matWallExterior));
    // Pared Este
    this.floorGroup.add(makeWall(23.8, 0, -3.5, WALL_T, WALL_H, 45, matWallExterior));

    // Cornisa Perimetral Técnica (Naranja Institucional)
    const roofOutline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(48.2, 0.2, 45.2)),
      new THREE.LineBasicMaterial({
        color: 0xFF5722,
        transparent: true,
        opacity: isDark ? 0.75 : 0.6,
      })
    );
    roofOutline.position.set(0, WALL_H + 0.1, -3.5);
    this.floorGroup.add(roofOutline);

    // Pórtico de Acceso con Marquesina Flotante
    const canopyMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1E222E : 0x545C6E,
      roughness: 0.4,
      metalness: 0.4,
    });
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.12, 3.2), canopyMat);
    canopy.position.set(0, 2.5, 20.2);
    canopy.castShadow = true;
    this.floorGroup.add(canopy);

    // Escalones Arquitectónicos y Rampa de Entrada
    for (let s = 0; s < 3; s++) {
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(8 - s * 0.4, 0.1, 0.5),
        new THREE.MeshStandardMaterial({
          color: isDark ? 0x2A2E3D : 0xBBB7AC,
          roughness: 0.7,
        })
      );
      step.position.set(0, s * 0.08, 19.4 + s * 0.45);
      step.receiveShadow = true;
      this.floorGroup.add(step);
    }

    // ═══ 4. GALERÍAS Y PASILLOS DE CIRCULACIÓN (Eje Norte-Sur) ═══════════
    [-7.5, 7.5].forEach((hx) => {
      const gallery = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.04, 34), matCorridor);
      gallery.position.set(hx, 0.23, 0);
      gallery.receiveShadow = true;
      this.floorGroup.add(gallery);

      // Indicadores luminosos direccionales en el piso
      for (let p = -14; p <= 14; p += 4) {
        const marker = new THREE.Mesh(
          new THREE.BoxGeometry(1.2, 0.01, 0.08),
          new THREE.MeshBasicMaterial({
            color: 0xFF5722,
            transparent: true,
            opacity: isDark ? 0.35 : 0.45,
          })
        );
        marker.position.set(hx, 0.252, p);
        this.floorGroup.add(marker);
      }
    });

    // ═══ 5. TABIQUERÍA INTERIOR ARQUITECTÓNICA ═══════════════════════════
    // Paredes divisorias verticales que delimitan pasillos
    [-6.0, -9.0, 6.0, 9.0].forEach((px) => {
      this.floorGroup.add(makeWall(px, 0, -0.5, PART_T, PART_H, 35, matWallInterior));
    });

    // Paredes divisorias horizontales entre oficinas
    [9.0, 0.0, -9.0].forEach((pz) => {
      // Ala Oeste
      this.floorGroup.add(makeWall(-15.0, 0, pz, 12, PART_H, PART_T, matWallInterior));
      // Eje Central
      this.floorGroup.add(makeWall(0.0, 0, pz, 10, PART_H, PART_T, matWallInterior));
      // Ala Este
      this.floorGroup.add(makeWall(15.0, 0, pz, 12, PART_H, PART_T, matWallInterior));
    });

    // Pared divisoria de la Bóveda de Archivo Posterior
    this.floorGroup.add(makeWall(0, 0, -17.5, 46, PART_H, PART_T, matWallInterior));

    // Mostrador de Recepción en Atención Ciudadana
    const deskMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x2A2E3D : 0x7E786C,
      roughness: 0.4,
      metalness: 0.2,
    });
    const counter = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.95, 0.55), deskMat);
    counter.position.set(0, 0.5, 15.5);
    counter.castShadow = true;
    this.floorGroup.add(counter);

    const counterTop = new THREE.Mesh(
      new THREE.BoxGeometry(6.7, 0.06, 0.7),
      new THREE.MeshStandardMaterial({ color: 0xD8C8A8, roughness: 0.3 })
    );
    counterTop.position.set(0, 0.98, 15.5);
    this.floorGroup.add(counterTop);

    // ═══ 6. ZONAS DEPARTAMENTALES CON TIRAS LED Y RÓTULOS 3D ═════════════
    FUNDA_DEPARTMENTS.forEach((dept) => {
      const c = dept.coords;
      if (!c) return;
      const deptColor = c.color || 0xFF5722;

      // Piso técnico de zona
      const zoneFloorMat = new THREE.MeshStandardMaterial({
        color: isDark ? 0x14161F : 0xE6E2D8,
        roughness: 0.8,
        metalness: 0.04,
      });
      const zoneFloor = new THREE.Mesh(
        new THREE.BoxGeometry(c.w - 0.25, 0.03, c.d - 0.25),
        zoneFloorMat
      );
      zoneFloor.position.set(c.x, 0.222, c.z);
      zoneFloor.receiveShadow = true;
      this.floorGroup.add(zoneFloor);

      // Tira LED Perimetral en el zócalo
      const ledMat = new THREE.MeshBasicMaterial({
        color: deptColor,
        transparent: true,
        opacity: isDark ? 0.7 : 0.85,
      });
      const ledStripFront = new THREE.Mesh(
        new THREE.BoxGeometry(c.w - 0.3, 0.03, 0.05),
        ledMat
      );
      ledStripFront.position.set(c.x, 0.24, c.z + c.d / 2 - 0.12);
      this.floorGroup.add(ledStripFront);

      const ledStripBack = new THREE.Mesh(
        new THREE.BoxGeometry(c.w - 0.3, 0.03, 0.05),
        ledMat
      );
      ledStripBack.position.set(c.x, 0.24, c.z - c.d / 2 + 0.12);
      this.floorGroup.add(ledStripBack);

      // Rótulo 3D Holográfico Suspendido
      const sprite = this.createZoneBillboardSprite(c.label, deptColor);
      sprite.position.set(c.x, WALL_H + 0.35, c.z);
      this.labelsGroup.add(sprite);
    });
  },

  createZoneBillboardSprite(text, deptColor) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    ctx.clearRect(0, 0, 512, 128);
    const hexColor = deptColor ? '#' + deptColor.toString(16).padStart(6, '0') : '#FF5722';

    // Marco técnico SCADA
    ctx.fillStyle = 'rgba(12, 14, 18, 0.92)';
    ctx.strokeStyle = hexColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(8, 22, 496, 84, 5);
    } else {
      ctx.rect(8, 22, 496, 84);
    }
    ctx.fill();
    ctx.stroke();

    // Crosshairs de esquina
    ctx.fillStyle = hexColor;
    ctx.font = 'bold 16px monospace';
    ctx.fillText('+', 18, 42);
    ctx.fillText('+', 484, 42);

    // Barra de color lateral de zona
    ctx.fillRect(8, 22, 6, 84);

    // Tipografía técnica JetBrains Mono
    ctx.fillStyle = '#EDEDEC';
    ctx.font = 'bold 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.length > 28 ? text.substring(0, 27) + '…' : text, 264, 64);

    const texture = new THREE.CanvasTexture(canvas);
    const spriteMat = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(4.6, 1.15, 1);
    return sprite;
  },

  rebuildAssetMeshes() {
    if (!this.assetGroup) return;
    this.disposeGroupResources(this.assetGroup);

    const assets = state.assets || [];
    const visibleLayers = state.visibleLayers || {};

    // Agrupar activos por zona de departamento
    const zoneAssets = {};
    FUNDA_DEPARTMENTS.forEach((d) => {
      zoneAssets[d.zone] = [];
    });

    assets.forEach((asset) => {
      if (visibleLayers[asset.category] === false) return;
      const deptMatch = FUNDA_DEPARTMENTS.find((d) => d.name === asset.department);
      const zoneKey = asset.zone || (deptMatch ? deptMatch.zone : 'tic');
      if (zoneAssets[zoneKey]) {
        zoneAssets[zoneKey].push(asset);
      }
    });

    // Posicionar cada activo físicamente en su departamento
    Object.entries(zoneAssets).forEach(([zoneKey, deptAssets]) => {
      if (deptAssets.length === 0) return;
      const dept = FUNDA_DEPARTMENTS.find((d) => d.zone === zoneKey);
      if (!dept || !dept.coords) return;

      const c = dept.coords;
      const count = deptAssets.length;
      const cols = count <= 2 ? count : Math.ceil(Math.sqrt(count));
      const rows = Math.ceil(count / cols);
      const spacingX = Math.min(2.4, (c.w - 1.8) / (cols || 1));
      const spacingZ = Math.min(2.2, (c.d - 1.6) / (rows || 1));

      deptAssets.forEach((asset, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const offsetX = (col - (cols - 1) / 2) * spacingX;
        const offsetZ = (row - (rows - 1) / 2) * spacingZ;

        const posX = c.x + offsetX;
        const posZ = c.z + offsetZ;

        const modelMesh = this.createDetailedAsset3D(asset);
        modelMesh.position.set(posX, 0, posZ);

        // Orientación ergonómica según la zona de la Quinta
        if (c.x < -4) {
          modelMesh.rotation.y = Math.PI / 2;      // Ala Oeste mira hacia pasillo este
        } else if (c.x > 4) {
          modelMesh.rotation.y = -Math.PI / 2;     // Ala Este mira hacia pasillo oeste
        } else {
          modelMesh.rotation.y = 0;                // Eje central mira al frente/recepción
        }

        this.assetGroup.add(modelMesh);
      });
    });

    const countEl = document.getElementById('telemetryObjectCount');
    if (countEl) {
      countEl.textContent = `${this.assetGroup.children.length} ACTIVOS VISIBLES`;
    }
  },

  createDetailedAsset3D(asset) {
    const root = new THREE.Group();
    root.userData = {
      isAssetRoot: true,
      assetId: asset.id,
      assetData: asset,
    };

    const statusColorHex =
      asset.status === 'operativo'
        ? 0x10B981
        : asset.status === 'mantenimiento'
        ? 0xF59E0B
        : 0xEF4444;

    const tag = (mesh) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { isAssetMesh: true, rootGroup: root, assetData: asset };
      return mesh;
    };

    switch (asset.category) {
      case 'computadora':
        this.buildComputerWorkstation(root, tag, statusColorHex);
        break;
      case 'mobiliario':
        this.buildErgonomicOfficeChair(root, tag, statusColorHex);
        break;
      case 'impresora':
        this.buildMultifunctionPrinter(root, tag, statusColorHex);
        break;
      case 'servidor':
      case 'telecomunicaciones':
        this.buildServerRack(root, tag, statusColorHex);
        break;
      default:
        this.buildGenericTechnicalDevice(root, tag, statusColorHex);
        break;
    }

    return root;
  },

  buildComputerWorkstation(root, tag, statusColor) {
    const isDark = (state.theme || 'dark') === 'dark';

    // 1. Escritorio Modular Ejecutivo
    const deskTopMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x2A2E38 : 0xDDD8CE,
      roughness: 0.5,
      metalness: 0.08,
    });
    const deskTop = tag(new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.045, 0.85), deskTopMat));
    deskTop.position.y = 0.73;
    root.add(deskTop);

    // Panel frontal de privacidad
    const modestyMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x1C1F28 : 0xC0BCB0,
      roughness: 0.7,
    });
    const modestyPanel = tag(new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.36, 0.02), modestyMat));
    modestyPanel.position.set(0, 0.52, -0.36);
    root.add(modestyPanel);

    // 4 Patas Metálicas de Acero Estructural Industrial
    const legMat = new THREE.MeshStandardMaterial({
      color: 0x181A22,
      roughness: 0.25,
      metalness: 0.85,
    });
    const legGeo = new THREE.BoxGeometry(0.042, 0.72, 0.042);
    [[-0.66, -0.36], [0.66, -0.36], [-0.66, 0.36], [0.66, 0.36]].forEach(([lx, lz]) => {
      const leg = tag(new THREE.Mesh(legGeo, legMat));
      leg.position.set(lx, 0.36, lz);
      root.add(leg);
    });

    // Alfombrilla / Desk Mat
    const matMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x161820 : 0x484C56,
      roughness: 0.9,
    });
    const deskMatMesh = tag(new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.006, 0.42), matMat));
    deskMatMesh.position.set(0.04, 0.755, 0.08);
    root.add(deskMatMesh);

    // 2. Monitor Curvo Ultrawide en Brazo Articulado VESA
    const monitorMat = new THREE.MeshStandardMaterial({
      color: 0x0F1116,
      roughness: 0.35,
      metalness: 0.75,
    });

    const monBase = tag(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.015, 16), monitorMat));
    monBase.position.set(0, 0.76, -0.26);
    root.add(monBase);

    const monArm = tag(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.28, 8), monitorMat));
    monArm.position.set(0, 0.89, -0.26);
    root.add(monArm);

    const monBody = tag(new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.44, 0.032), monitorMat));
    monBody.position.set(0, 1.10, -0.22);
    root.add(monBody);

    // Pantalla con Emisión de Datos Estadísticos / Telemetría
    const screenMat = new THREE.MeshStandardMaterial({
      color: 0x040810,
      emissive: 0x0B4D68,
      emissiveIntensity: 1.25,
      roughness: 0.08,
    });
    const monScreen = tag(new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.40, 0.005), screenMat));
    monScreen.position.set(0, 1.10, -0.201);
    root.add(monScreen);

    // Micro-webcam superior
    const camMesh = tag(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.018, 0.02), monitorMat));
    camMesh.position.set(0, 1.33, -0.215);
    root.add(camMesh);

    // 3. Torre PC Desktop con Ventilación Frontal
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0x14161D,
      roughness: 0.3,
      metalness: 0.7,
    });
    const tower = tag(new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.45, 0.40), towerMat));
    tower.position.set(0.56, 0.225, 0.06);
    root.add(tower);

    // Rejilla frontal
    const grillMat = new THREE.MeshStandardMaterial({
      color: 0x222632,
      roughness: 0.8,
      metalness: 0.4,
    });
    const grill = tag(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.38, 0.01), grillMat));
    grill.position.set(0.56, 0.21, 0.265);
    root.add(grill);

    // Botón Power LED
    const pwrMat = new THREE.MeshBasicMaterial({ color: 0xFF5722 });
    const pwrBtn = tag(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.01, 8), pwrMat));
    pwrBtn.rotation.x = Math.PI / 2;
    pwrBtn.position.set(0.56, 0.41, 0.266);
    root.add(pwrBtn);

    // 4. Teclado Mecánico y Mouse Óptico
    const kbMat = new THREE.MeshStandardMaterial({ color: 0x20242E, roughness: 0.85 });
    const kb = tag(new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.015, 0.14), kbMat));
    kb.position.set(-0.06, 0.765, 0.12);
    root.add(kb);

    const mouse = tag(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.09), kbMat));
    mouse.position.set(0.24, 0.765, 0.12);
    root.add(mouse);

    // 5. Faro / Baliza LED de Estado Operativo
    this.addStatusBeaconLight(root, 0.56, 0.48, 0.06, statusColor);
  },

  buildErgonomicOfficeChair(root, tag, statusColor) {
    const darkMetal = new THREE.MeshStandardMaterial({
      color: 0x181A20,
      roughness: 0.3,
      metalness: 0.8,
    });
    const meshSeatMat = new THREE.MeshStandardMaterial({
      color: 0x282B34,
      roughness: 0.85,
      metalness: 0.1,
    });

    // Base estrella de 5 puntas con ruedas
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2;
      const arm = tag(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.03, 0.05), darkMetal));
      arm.rotation.y = angle;
      arm.position.y = 0.035;
      root.add(arm);

      const wheel = tag(
        new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 8), darkMetal)
      );
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(Math.sin(angle) * 0.18, 0.035, Math.cos(angle) * 0.18);
      root.add(wheel);
    }

    // Pistón neumático central
    const piston = tag(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.038, 0.34, 12), darkMetal));
    piston.position.y = 0.22;
    root.add(piston);

    // Asiento ergonómico
    const seat = tag(new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.07, 0.44), meshSeatMat));
    seat.position.y = 0.42;
    root.add(seat);

    // Respaldo de malla
    const back = tag(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.52, 0.04), meshSeatMat));
    back.position.set(0, 0.74, -0.2);
    root.add(back);

    // Reposacabezas
    const head = tag(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.04), meshSeatMat));
    head.position.set(0, 1.04, -0.2);
    root.add(head);

    // Apoyabrazos laterales
    [-0.26, 0.26].forEach((x) => {
      const armSupport = tag(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.03), darkMetal));
      armSupport.position.set(x, 0.54, 0.0);
      root.add(armSupport);

      const pad = tag(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.22), meshSeatMat));
      pad.position.set(x, 0.64, 0.02);
      root.add(pad);
    });

    // Baliza de Estado
    this.addStatusBeaconLight(root, 0, 1.15, -0.2, statusColor);
  },

  buildMultifunctionPrinter(root, tag, statusColor) {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xE4E1D9,
      roughness: 0.45,
      metalness: 0.06,
    });
    const darkPartMat = new THREE.MeshStandardMaterial({
      color: 0x20242E,
      roughness: 0.35,
      metalness: 0.25,
    });

    // Chasis principal
    const main = tag(new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.52, 0.62), bodyMat));
    main.position.y = 0.26;
    root.add(main);

    // Gavetas de papel duales
    [0.12, 0.26].forEach((gy) => {
      const drawer = tag(new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.09, 0.025), darkPartMat));
      drawer.position.set(0, gy, 0.315);
      root.add(drawer);

      const handle = tag(
        new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 0.015, 0.015),
          new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.8 })
        )
      );
      handle.position.set(0, gy, 0.33);
      root.add(handle);
    });

    // Bandeja de salida intermedia
    const trayMat = new THREE.MeshStandardMaterial({ color: 0x1A1C24, roughness: 0.5 });
    const tray = tag(new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.02, 0.32), trayMat));
    tray.position.set(0, 0.53, 0.12);
    root.add(tray);

    const paperSheet = tag(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.005, 0.24),
        new THREE.MeshStandardMaterial({ color: 0xFFFFFF, roughness: 0.9 })
      )
    );
    paperSheet.position.set(0, 0.545, 0.12);
    root.add(paperSheet);

    // Tapa escáner superior / ADF
    const topScan = tag(new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.14, 0.58), darkPartMat));
    topScan.position.set(0, 0.62, 0);
    root.add(topScan);

    // Consola táctil a color
    const screenMat = new THREE.MeshStandardMaterial({
      color: 0x08101E,
      emissive: 0x0E4A70,
      emissiveIntensity: 1.15,
    });
    const consoleArm = tag(new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.14, 0.02), screenMat));
    consoleArm.position.set(0.26, 0.72, 0.29);
    consoleArm.rotation.x = -0.38;
    root.add(consoleArm);

    // Baliza de estado
    this.addStatusBeaconLight(root, 0.26, 0.82, -0.22, statusColor);
  },

  buildServerRack(root, tag, statusColor) {
    const rackFrameMat = new THREE.MeshStandardMaterial({
      color: 0x121418,
      roughness: 0.3,
      metalness: 0.8,
    });
    const serverUnitMat = new THREE.MeshStandardMaterial({
      color: 0x242832,
      roughness: 0.4,
      metalness: 0.5,
    });

    // Bastidor 42U
    const rack = tag(new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.35, 0.6), rackFrameMat));
    rack.position.y = 0.68;
    root.add(rack);

    // 6 Chasis de servidores apilados
    for (let i = 0; i < 6; i++) {
      const unit = tag(new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.02), serverUnitMat));
      unit.position.set(0, 0.2 + i * 0.18, 0.305);
      root.add(unit);

      // LED de actividad
      const actColor = i === 1 ? 0xF59E0B : 0x10B981;
      const ledMat = new THREE.MeshBasicMaterial({ color: actColor });
      const led = tag(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.005), ledMat));
      led.position.set(0.18, 0.2 + i * 0.18, 0.316);
      root.add(led);
    }

    // Baliza Superior
    this.addStatusBeaconLight(root, 0, 1.4, 0, statusColor);
  },

  buildGenericTechnicalDevice(root, tag, statusColor) {
    const chassisMat = new THREE.MeshStandardMaterial({
      color: 0x2A2E38,
      roughness: 0.4,
      metalness: 0.6,
    });
    const box = tag(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 0.4), chassisMat));
    box.position.y = 0.16;
    root.add(box);

    const lcdMat = new THREE.MeshBasicMaterial({ color: 0x00FF88 });
    const lcd = tag(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.01), lcdMat));
    lcd.position.set(0, 0.2, 0.205);
    root.add(lcd);

    this.addStatusBeaconLight(root, 0, 0.36, 0, statusColor);
  },

  addStatusBeaconLight(group, x, y, z, colorHex) {
    const beaconMat = new THREE.MeshBasicMaterial({ color: colorHex });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 12), beaconMat);
    beacon.position.set(x, y, z);
    group.add(beacon);

    const pLight = new THREE.PointLight(colorHex, 0.45, 1.6);
    pLight.position.set(x, y + 0.08, z);
    group.add(pLight);
  },

  onMouseMove(e) {
    const rect = this.container.getBoundingClientRect();
    this.mouse.x = ((e.clientX - rect.left) / this.container.clientWidth) * 2 - 1;
    this.mouse.y = -((e.clientY - rect.top) / this.container.clientHeight) * 2 + 1;

    this.raycaster.setFromCamera(this.mouse, this.camera);
    const intersects = this.raycaster.intersectObjects(this.assetGroup.children, true);

    const tooltip = document.getElementById('hudHoverTooltip');

    if (intersects.length > 0) {
      let hit = intersects[0].object;
      while (hit && !hit.userData.isAssetRoot && hit.parent) {
        hit = hit.parent;
      }

      if (hit && hit.userData.assetData) {
        this.container.style.cursor = 'pointer';
        const data = hit.userData.assetData;

        if (tooltip) {
          tooltip.style.display = 'flex';
          tooltip.style.left = `${e.clientX - rect.left + 15}px`;
          tooltip.style.top = `${e.clientY - rect.top + 15}px`;

          const codeEl = document.getElementById('hudCode');
          const nameEl = document.getElementById('hudName');
          const deptEl = document.getElementById('hudDept');
          const statusBadge = document.getElementById('hudStatus');

          if (codeEl) codeEl.textContent = data.code;
          if (nameEl) nameEl.textContent = data.name;
          if (deptEl) deptEl.textContent = data.department;

          if (statusBadge) {
            statusBadge.className = `status-indicator-tag ${
              data.status === 'operativo'
                ? 'ok'
                : data.status === 'mantenimiento'
                ? 'warn'
                : 'err'
            }`;
            statusBadge.textContent = (data.status || 'OPERATIVO').toUpperCase();
          }
        }
        return;
      }
    }

    this.container.style.cursor = 'default';
    if (tooltip) tooltip.style.display = 'none';
  },

  onClick(e) {
    const distMoved = Math.hypot(
      e.clientX - this.pointerDownPos.x,
      e.clientY - this.pointerDownPos.y
    );
    if (distMoved > 6) return;

    const rect = this.container.getBoundingClientRect();
    this.mouse.x = ((e.clientX - rect.left) / this.container.clientWidth) * 2 - 1;
    this.mouse.y = -((e.clientY - rect.top) / this.container.clientHeight) * 2 + 1;

    this.raycaster.setFromCamera(this.mouse, this.camera);
    const intersects = this.raycaster.intersectObjects(this.assetGroup.children, true);

    if (intersects.length > 0) {
      let hit = intersects[0].object;
      while (hit && !hit.userData.isAssetRoot && hit.parent) {
        hit = hit.parent;
      }

      if (hit && hit.userData.assetData) {
        const data = hit.userData.assetData;
        const targetPos = hit.position.clone();
        this.smoothCameraGlide(
          new THREE.Vector3(targetPos.x + 3.5, 4.2, targetPos.z + 4.5),
          new THREE.Vector3(targetPos.x, 0.6, targetPos.z)
        );

        if (window.openInspectionSidebar) {
          window.openInspectionSidebar(data);
        }
      }
    }
  },

  onMouseLeave() {
    const tooltip = document.getElementById('hudHoverTooltip');
    if (tooltip) tooltip.style.display = 'none';
    this.container.style.cursor = 'default';
  },

  focusAssetById(assetId) {
    let foundGroup = null;
    this.assetGroup.children.forEach((group) => {
      if (group.userData && group.userData.assetId === assetId) {
        foundGroup = group;
      }
    });

    if (foundGroup) {
      const targetPos = foundGroup.position.clone();
      this.smoothCameraGlide(
        new THREE.Vector3(targetPos.x + 3.5, 4.2, targetPos.z + 4.5),
        new THREE.Vector3(targetPos.x, 0.6, targetPos.z)
      );
      if (window.openInspectionSidebar) {
        window.openInspectionSidebar(foundGroup.userData.assetData);
      }
    }
  },

  focusDepartment(deptId) {
    const dept = FUNDA_DEPARTMENTS.find((d) => d.id === deptId);
    if (!dept || !dept.coords) return;

    const c = dept.coords;
    this.smoothCameraGlide(
      new THREE.Vector3(c.x + 6, 9.5, c.z + 9),
      new THREE.Vector3(c.x, 0.2, c.z)
    );
  },

  smoothCameraGlide(destCamPos, destLookAt) {
    this.cameraTargetPos = destCamPos;
    this.controlsTargetPos = destLookAt;
    this.isTweening = true;
  },

  handleResize() {
    if (!this.container || !this.renderer || !this.camera) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  },

  animate() {
    requestAnimationFrame(() => this.animate());

    if (this.isTweening && this.cameraTargetPos && this.controlsTargetPos) {
      this.camera.position.lerp(this.cameraTargetPos, 0.08);
      this.controls.target.lerp(this.controlsTargetPos, 0.08);
      this.controls.update();

      if (this.camera.position.distanceTo(this.cameraTargetPos) < 0.08) {
        this.isTweening = false;
      }
    } else if (this.controls) {
      this.controls.update();
    }

    const coordsEl = document.getElementById('telemetryCamCoords');
    if (coordsEl && this.camera) {
      coordsEl.textContent = `X: ${this.camera.position.x.toFixed(1)} | Y: ${this.camera.position.y.toFixed(1)} | Z: ${this.camera.position.z.toFixed(1)}`;
    }

    if (this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }
  },
};

export function setCameraView(viewType) {
  document.querySelectorAll('.tool-btn').forEach((b) => b.classList.remove('active'));

  if (viewType === 'iso') {
    const btn = document.getElementById('btnViewIso');
    if (btn) btn.classList.add('active');
    threeEngine.smoothCameraGlide(new THREE.Vector3(36, 38, 42), new THREE.Vector3(0, 1, -2));
  } else if (viewType === 'top') {
    const btn = document.getElementById('btnViewTop');
    if (btn) btn.classList.add('active');
    threeEngine.smoothCameraGlide(new THREE.Vector3(0, 60, 0.01), new THREE.Vector3(0, 0, -3.5));
  } else if (viewType === 'front') {
    const btn = document.getElementById('btnViewFront');
    if (btn) btn.classList.add('active');
    threeEngine.smoothCameraGlide(new THREE.Vector3(0, 18, 50), new THREE.Vector3(0, 1, 2));
  }
}

export function reset3DCamera() {
  setCameraView('iso');
}

export function focusDepartment3D(deptId) {
  if (!deptId) return;
  threeEngine.focusDepartment(deptId);
}

export function toggleCategoryVisibility(category, isVisible) {
  if (!state.visibleLayers) state.visibleLayers = {};
  state.visibleLayers[category] = isVisible;
  if (threeEngine.isReady) {
    threeEngine.rebuildAssetMeshes();
  }
}

export function init3DViewer(containerId = 'threeCanvasContainer') {
  threeEngine.init(containerId);
}
