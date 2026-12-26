// Point Buy & Score Sources — entry point.

import { ABILITIES, tooltip } from "./sources.js";
import { MODULE_ID, definePointBuy, forNewItem } from "./point-buy.js";

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "auto", {
    name: "Point buy on the first class",
    hint: "Adding a first class to a character starts with the 27-point buy. When off, it can still be added by hand on the Advancement tab of a class.",
    scope: "world", config: true, type: Boolean, default: true
  });
  definePointBuy();
  libWrapper.register(MODULE_ID, "dnd5e.applications.advancement.AdvancementManager.forNewItem", forNewItem, "WRAPPER");
});

export function addTooltips(app, element) {
  const actor = app.document;
  if (actor?.documentName !== "Actor" || actor.type !== "character") return;
  for (const el of (element ?? app.element).querySelectorAll(".ability-score[data-ability]")) {
    const key = el.dataset.ability;
    if (!ABILITIES.includes(key)) continue;
    try {
      el.dataset.tooltipHtml = tooltip(actor, key);
      el.dataset.tooltipDirection = "DOWN";
    } catch (err) {
      console.error(`${MODULE_ID} | ${actor.name}: ${key}`, err);
    }
  }
}

Hooks.on("renderApplicationV2", addTooltips);
