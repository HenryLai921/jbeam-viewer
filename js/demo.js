  // ---------- 內建範例（假資料，只為了開啟時有東西看） ----------
  const DEMO = {
    'demo_car.jbeam': `{
"demo_car": {
    "information":{ "authors":"範例", "name":"Demo Car" },
    "slotType" : "main",
    "slots2": [
        ["name",            "allowTypes",        "denyTypes", "default",          "description"],
        ["demo_chassis",    ["demo_chassis"],    [],          "demo_chassis",     "Chassis"],
    ],
},
"demo_chassis": {
    "information":{ "name":"Chassis" },
    "slotType" : "demo_chassis",
    "slots2": [
        ["name",              "allowTypes",          "denyTypes", "default",            "description"],
        ["demo_suspension_F", ["demo_suspension_F"], [],          "demo_suspension_F",  "Front Suspension"],
        ["demo_spoiler",      ["demo_spoiler"],      [],          "",                   "Spoiler"],
    ],
    "nodes": [
        ["id", "posX", "posY", "posZ"],
        {"nodeWeight":10},
        ["fx1l", 0.40, -1.40, 0.20],
        ["fx1r",-0.40, -1.40, 0.20],
    ],
},
}`,
    'demo_suspension_F.jbeam': `{
"demo_suspension_F": {
    "information":{ "name":"Front Suspension" },
    "slotType" : "demo_suspension_F",
    "slots2": [
        ["name",             "allowTypes",         "denyTypes", "default",               "description"],
        ["demo_coilover_F",  ["demo_coilover_F"],  [],          "demo_coilover_F_sport", "Front Struts"],
        ["demo_steering",    ["demo_steering"],    [],          "demo_steering",         "Steering"],
    ],
    "variables": [
        ["name", "type", "unit", "category", "default", "min", "max", "title", "description"],
        ["$camber_F", "range", "", "Wheel Alignment", 0.993, 0.95, 1.04, "Camber Adjust", "外傾"],
    ],
    "nodes": [
        ["id", "posX", "posY", "posZ"],
        ["fh2l", 0.68, -1.27, 0.48],
        ["fh2r",-0.68, -1.27, 0.48],
    ],
    "beams": [
        ["id1:", "id2:"],
        //上臂預壓產生外傾
        ["fx1l", "fh2l", {"beamPrecompression":"$=$camber_F"}],
    ],
},
"demo_coilover_F_sport": {
    "information":{ "name":"Sport Front Coilovers" },
    "slotType" : "demo_coilover_F",
},
"demo_coilover_F_race": {
    "information":{ "name":"Race Front Coilovers" },
    "slotType" : "demo_coilover_F",
},
"demo_steering": {
    "information":{ "name":"Steering" },
    "slotType" : "demo_steering",
},
}`,
    'race.pc': `{
  "format":2,
  "model":"demo_car",
  "parts":{
    "demo_coilover_F":"demo_coilover_F_race",
    "demo_spoiler":"demo_spoiler_big",
  },
  "vars":{ "$camber_F":0.985 }
}`,
  };
