export const CONFIG = Object.freeze({
  "schema": 1,
  "adminTags": [
    "lm:admin"
  ],
  "adminIds": [],
  "runtime": {
    "maxProjections": 16,
    "maxPerPlayer": 4, "sharedControl": true,
    "maxActorsPerProjection": 1024,
    "maxActorsTotal": 4096,
    "actorOpsPerTick": 16,
    "tickInterval": 2,
    "scriptBudgetMs": 2,
    "maxActivationRadius": 128
  },
  "defaults": {
    "distance": 48,
    "maxBlocks": 32768,
    "color": "white",
    "opacity": "80",
    "accent": "white",
    "currentOpacity": "80",
    "builtOpacity": "25",
    "futureOpacity": "25",
    "future": "ghost",
    "builtDim": true,
    "border": true
  }
});
