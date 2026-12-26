// Point Buy & Score Sources — where an ability score comes from.

export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];

const source = (actor, key) => Number(actor.system._source.abilities?.[key]?.value ?? 10);

/** Increases written on the sheet by backgrounds, feats and classes. @returns {{label: string, value: number}[]} */
export function increases(actor, key) {
  const out = [];
  for (const item of actor.items) {
    for (const a of item.advancement?.byType?.AbilityScoreImprovement ?? []) {
      const value = Number(a.value?.type === "asi" && a.value.assignments?.[key]) || 0;
      if (value) out.push({ value, label: item.type === "class" ? `${item.name} level ${a.level}` : item.name });
    }
  }
  return out;
}

/** The score before any recorded increase. */
export const baseOf = (actor, key) => source(actor, key) - increases(actor, key).reduce((n, i) => n + i.value, 0);

export function pointBuyOf(actor) {
  for (const item of actor.items) {
    const found = item.advancement?.byType?.PointBuy?.find(a => a.value?.scores);
    if (found) return found;
  }
  return null;
}

const PRIORITY = { custom: 0, multiply: 10, add: 20, subtract: 20, downgrade: 30, upgrade: 40, override: 50 };

function changesTo(actor, key) {
  const out = [], path = `system.abilities.${key}.value`;
  for (const effect of actor.appliedEffects) {
    for (const c of effect.system?.changes ?? effect.changes ?? []) {
      if (c.key !== path) continue;
      const value = dnd5e.utils.simplifyBonus(String(c.value).replace(/^\s*\+/, ""), actor.getRollData());
      if (!Number.isFinite(value)) continue;
      const item = effect.parent?.documentName === "Item" ? effect.parent.name : null;
      const label = !item || item === effect.name ? effect.name : `${effect.name} (${item})`;
      out.push({ type: c.type, value, label, last: c.phase === "final" ? 1 : 0, priority: c.priority ?? PRIORITY[c.type] ?? 0 });
    }
  }
  return out.sort((a, b) => a.last - b.last || a.priority - b.priority);
}

/**
 * Lines that add up to the score. A line that sets the score holds what it replaced in `under`.
 * @returns {{total: number, lines: {text: string, under?: object[]}[]}}
 */
export function breakdown(actor, key) {
  const signed = n => (n < 0 ? `−${-n}` : `+${n}`);
  const buy = pointBuyOf(actor)?.value.scores[key], gains = increases(actor, key);
  const base = buy ?? baseOf(actor, key);
  let lines = [{ text: `${base} ${buy === undefined ? "base score" : "point buy"}` }];
  for (const g of gains) lines.push({ text: `${signed(g.value)} ${g.label}` });
  let score = source(actor, key);
  const manual = score - base - gains.reduce((n, g) => n + g.value, 0);
  if (manual) lines.push({ text: `${signed(manual)} manual change` });

  for (const c of changesTo(actor, key)) {
    const next = {
      add: score + c.value, subtract: score - c.value, multiply: score * c.value,
      override: c.value, upgrade: Math.max(score, c.value), downgrade: Math.min(score, c.value)
    }[c.type];
    if (next === undefined || (next === score && c.type !== "override")) continue;
    if (["add", "subtract"].includes(c.type)) lines.push({ text: `${signed(next - score)} ${c.label}` });
    else if (c.type === "multiply") lines.push({ text: `×${c.value} ${c.label}` });
    else lines = [{ text: `${next} from ${c.label}`, under: lines }];
    score = next;
  }

  const total = actor.system.abilities[key].value;
  if (total !== score) lines.push({ text: `${signed(total - score)} other effects or limits` });
  return { total, lines };
}

const list = lines => `<ul>${lines.map(l => `<li>${foundry.utils.escapeHTML(l.text)}${l.under ? list(l.under) : ""}</li>`).join("")}</ul>`;

export function tooltip(actor, key) {
  const { total, lines } = breakdown(actor, key);
  return `<section class="theia-point-buy-sources"><h4>${foundry.utils.escapeHTML(CONFIG.DND5E.abilities[key].label)} <span>${total}</span></h4>${list(lines)}</section>`;
}
