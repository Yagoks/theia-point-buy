// Point Buy & Score Sources — the advancement and its step in the level-up window.

import { ABILITIES, baseOf, increases, pointBuyOf } from "./sources.js";

export const MODULE_ID = "theia-point-buy";
export const TYPE = "PointBuy";
export const BUDGET = 27;
export const COST = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
const MIN = 8, MAX = 15;

export const spent = scores => ABILITIES.reduce((n, k) => n + COST[scores[k]], 0);
const legal = scores => ABILITIES.every(k => scores[k] in COST) && spent(scores) <= BUDGET;

/** Scores already on the sheet when they are a valid purchase, or 8 in everything. */
function opening(bases) {
  const untouched = ABILITIES.every(k => bases[k] === 10);
  return !untouched && legal(bases) ? { ...bases } : Object.fromEntries(ABILITIES.map(k => [k, MIN]));
}

/** Built once the system is ready, since it extends the system's own classes. */
export function definePointBuy() {
  const { Advancement } = dnd5e.documents.advancement;
  const { AdvancementFlowV2 } = dnd5e.applications.advancement;
  const { ObjectField } = foundry.data.fields;

  class PointBuyValue extends foundry.abstract.DataModel {
    static defineSchema() {
      return {
        scores: new ObjectField({ required: false, nullable: true, initial: null }),
        previous: new ObjectField({ required: false, nullable: true, initial: null })
      };
    }
  }

  class PointBuyFlow extends AdvancementFlowV2 {
    static DEFAULT_OPTIONS = {
      classes: ["theia-point-buy"],
      actions: { lower: PointBuyFlow.#step, raise: PointBuyFlow.#step, reset: PointBuyFlow.#reset }
    };

    static PARTS = { ...super.PARTS, content: { template: `modules/${MODULE_ID}/templates/point-buy-flow.hbs` } };

    async _prepareContentContext(context) {
      const { actor, value } = this.advancement, scores = value.scores ?? opening({});
      const left = BUDGET - spent(scores);
      context.left = left;
      context.budget = BUDGET;
      context.abilities = ABILITIES.map(key => {
        const score = scores[key], gain = increases(actor, key).reduce((n, i) => n + i.value, 0), total = score + gain;
        const next = score < MAX ? COST[score + 1] - COST[score] : null, mod = Math.floor((total - 10) / 2);
        return {
          key, label: CONFIG.DND5E.abilities[key].label, score, cost: COST[score], gain: gain ? (gain > 0 ? `+${gain}` : `${gain}`) : "",
          total, mod: mod < 0 ? `−${-mod}` : `+${mod}`, canLower: score > MIN, canRaise: next !== null && next <= left,
          nextCost: next === null ? "Already at 15" : `Costs ${next} point${next === 1 ? "" : "s"}`
        };
      });
      return context;
    }

    /** Everything is saved by the buttons. */
    async _handleForm() {}

    static async #step(_event, target) {
      const { key } = target.closest("[data-key]").dataset, scores = { ...this.advancement.value.scores };
      scores[key] += target.dataset.action === "raise" ? 1 : -1;
      if (!legal(scores)) return;
      await this.advancement.apply(this.level, { scores });
      await this.render();
      this.element.querySelector(`[data-key="${key}"] [data-action="${target.dataset.action}"]`)?.focus();
    }

    static async #reset() {
      await this.advancement.apply(this.level, { scores: Object.fromEntries(ABILITIES.map(k => [k, MIN])) });
      await this.render();
    }
  }

  class PointBuyAdvancement extends Advancement {
    static get typeName() { return TYPE; }

    static get metadata() {
      return foundry.utils.mergeObject(super.metadata, {
        dataModels: { value: PointBuyValue },
        order: 1,
        icon: "icons/sundries/gaming/dice-pair-white-green.webp",
        typeIcon: "icons/svg/d20.svg",
        title: "Point Buy",
        hint: `Spend ${BUDGET} points on ability scores from ${MIN} to ${MAX}.`,
        validItemTypes: new Set(["class"]),
        apps: { flow: PointBuyFlow }
      });
    }

    static availableForItem(item) { return !item.advancement.byType[TYPE]?.length; }

    summaryForLevel(_level, { configMode = false } = {}) {
      if (configMode) return `<span class="tag">${BUDGET} points</span>`;
      const { scores } = this.value;
      return scores ? ABILITIES.map(k => `<span class="tag">${CONFIG.DND5E.abilities[k].label} <strong>${scores[k]}</strong></span>`).join("\n") : "";
    }

    async apply(_level, data = {}) {
      const { actor, value } = this;
      const previous = value.previous ?? Object.fromEntries(ABILITIES.map(k => [k, baseOf(actor, k)]));
      const scores = data.scores ?? value.scores ?? opening(previous), before = value.scores ?? previous;
      if (!legal(scores)) throw new Advancement.ERROR("These scores are not a valid point buy.");
      this.#shift(before, scores);
      this.updateSource({ value: { scores, previous } });
    }

    async restore(level, data) {
      if (data?.scores) await this.apply(level, { scores: data.scores });
    }

    async reverse() {
      const { scores, previous } = this.value, kept = { scores: scores && { ...scores }, previous: previous && { ...previous } };
      if (scores && previous) this.#shift(scores, previous);
      this.updateSource({ value: { scores: null, previous: null } });
      return kept;
    }

    /** Swaps one set of base scores for another; increases on top of them stay. */
    #shift(from, to) {
      const { abilities } = this.actor.system._source;
      this.actor.updateSource(Object.fromEntries(ABILITIES.map(k => [`system.abilities.${k}.value`, (abilities[k]?.value ?? 10) - from[k] + to[k]])));
      this.actor.reset();
    }
  }

  CONFIG.DND5E.advancementTypes[TYPE] = { documentClass: PointBuyAdvancement, validItemTypes: new Set(["class"]) };
  return PointBuyAdvancement;
}

/** The first class of a character starts with Point Buy, whatever compendium it comes from. */
export function forNewItem(wrapped, actor, itemData, ...args) {
  const first = itemData?.type === "class" && actor?.type === "character" && !actor.items.some(i => i.type === "class") && !pointBuyOf(actor);
  if (!first) return wrapped(actor, itemData, ...args);
  const advancement = Object.values(itemData.system?.advancement ?? {});
  if (game.settings.get(MODULE_ID, "auto") && !advancement.some(a => a.type === TYPE)) {
    const _id = foundry.utils.randomID();
    itemData = foundry.utils.deepClone(itemData);
    itemData.system.advancement = {
      ...Object.fromEntries(advancement.map(a => [a._id, a])),
      [_id]: { _id, type: TYPE, level: 1, classRestriction: "primary", configuration: {}, value: {} }
    };
  }
  const manager = wrapped(actor, itemData, ...args);
  // Traits a species gains at level 1 would otherwise come before it.
  const at = manager.steps.findIndex(s => s.flow?.advancement?.type === TYPE);
  if (at > 0) manager.steps.unshift(...manager.steps.splice(at, 1));
  return manager;
}
