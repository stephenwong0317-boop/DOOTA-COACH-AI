const fs = require("fs");
const os = require("os");
const path = require("path");

function detectDotaGsiPaths() {
  const home = os.homedir();
  if (process.platform === "win32") {
    return [
      "C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta\\game\\dota\\cfg\\gamestate_integration",
      "D:\\SteamLibrary\\steamapps\\common\\dota 2 beta\\game\\dota\\cfg\\gamestate_integration",
      "E:\\SteamLibrary\\steamapps\\common\\dota 2 beta\\game\\dota\\cfg\\gamestate_integration",
    ];
  }
  if (process.platform === "darwin") {
    return [
      path.join(
        home,
        "Library/Application Support/Steam/steamapps/common/dota 2 beta/game/dota/cfg/gamestate_integration"
      ),
    ];
  }
  return [
    path.join(
      home,
      ".steam/steam/steamapps/common/dota 2 beta/game/dota/cfg/gamestate_integration"
    ),
    path.join(
      home,
      ".local/share/Steam/steamapps/common/dota 2 beta/game/dota/cfg/gamestate_integration"
    ),
  ];
}

function buildConfig(endpointUrl) {
  return `"Personal Dota Coach Integration"
{
  "uri"           "${endpointUrl}"
  "timeout"       "5.0"
  "buffer"        "0.1"
  "throttle"      "0.5"
  "heartbeat"     "15.0"
  "data"
  {
    "buildings"     "1"
    "provider"      "1"
    "map"           "1"
    "player"        "1"
    "hero"          "1"
    "abilities"     "1"
    "items"         "1"
    "events"        "1"
    "draft"         "1"
    "wearables"     "0"
  }
  "auth"
  {
    "token"         "personal_dota_coach_local"
  }
}
`;
}

function installGsiConfig(endpointUrl = "http://127.0.0.1:3000/api/gsi") {
  const candidates = detectDotaGsiPaths();
  const existingCfgRoot = candidates.find((p) => fs.existsSync(path.dirname(p)));
  if (!existingCfgRoot) {
    return {
      installed: false,
      reason: "Could not locate Dota 2 cfg folder automatically. Download the .cfg file from GSI Setup.",
      searched: candidates,
    };
  }

  fs.mkdirSync(existingCfgRoot, { recursive: true });
  const targetFile = path.join(existingCfgRoot, "gamestate_integration_personal_coach.cfg");
  fs.writeFileSync(targetFile, buildConfig(endpointUrl), "utf8");
  return {
    installed: true,
    path: targetFile,
  };
}

if (require.main === module) {
  console.log(installGsiConfig(process.argv[2] || "http://127.0.0.1:3000/api/gsi"));
}

module.exports = { detectDotaGsiPaths, installGsiConfig, buildConfig };
