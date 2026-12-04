const a = window.__ALPINE__;
const info = a.renderer.info;
let lights = 0, meshes = 0;
a.scene.traverse((o) => { if (o.isLight) lights++; if (o.isMesh) meshes++; });
return {
  placements: a.village.placements.length,
  forest: { total: a.forest.counts.total, spruce: a.forest.counts.spruce, larch: a.forest.counts.larch, hero: a.forest.counts.hero },
  lights,
  meshes,
  textures: info.memory.textures,
  geometries: info.memory.geometries,
  programs: info.programs.length,
  snowfallVisible: a.snow.points.visible,
  clouds: a.clouds.group.children.length,
  shadowMap: a.scene.children.filter((o) => o.isDirectionalLight).map((l) => l.shadow.mapSize.x),
  quality: a.state.quality,
};
