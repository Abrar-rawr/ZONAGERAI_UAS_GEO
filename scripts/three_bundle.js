/*
 * Daftar bagian three.js yang dipakai WebGIS. Hanya bagian ini yang masuk ke
 * WebGIS/js/three.zonagerai.min.js supaya ukuran unduhan tetap kecil.
 *
 * Membuat ulang bundel (dari folder sementara di luar repo):
 *   npm install three@0.188.0 esbuild
 *   npx esbuild <repo>/scripts/three_bundle.js --bundle --minify --format=iife \
 *     --global-name=THREE --outfile=<repo>/WebGIS/js/three.zonagerai.min.js
 */
export {
    AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture,
    Color, CircleGeometry, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide,
    DynamicDrawUsage, ExtrudeGeometry, Fog, Group, HemisphereLight, InstancedMesh,
    LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial,
    MeshLambertMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry,
    Quaternion, Raycaster, RingGeometry, SRGBColorSpace, Scene, Shape, ShapeUtils,
    Sprite, SpriteMaterial, Vector2, Vector3, WebGLRenderer
} from 'three';
export { MapControls } from 'three/examples/jsm/controls/MapControls.js';
