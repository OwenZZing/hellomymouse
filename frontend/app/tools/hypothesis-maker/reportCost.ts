import costs from "./report-costs.json";

export type Tool = "handbook" | "hypotheses";

export function estimateReport(model: string, tool: Tool, lab: number, refs: number,
                               date = new Date().toISOString().slice(0, 10)) {
  if (!Number.isInteger(lab) || !Number.isInteger(refs) || lab < 1 || refs < 0) return null;
  const rates: Record<string, number[]> = costs.rates;
  if (!Object.hasOwn(rates, model)) return null;
  let rate = rates[model];
  for (const change of costs.changes) {
    const updated: Record<string, number[]> = change.rates;
    if (date >= change.from && updated[model]) rate = updated[model];
  }
  const { preflight, scan, scanLab, handbook } = costs.tokens;
  const { fixed, paper } = costs.tokens[tool];

  function scenario(offset: 0 | 2) {
    const charge = (tokens: number[]) => tokens[offset] * rate[0] + tokens[offset + 1] * rate[1];
    let total = charge(preflight) + charge(scan) + lab * charge(scanLab)
      + charge(fixed) + (lab + refs) * charge(paper);
    if (tool === "handbook") {
      const itemsPerLab = offset === 0 ? 1 : 4;
      const batches = 2 * Math.ceil(lab * itemsPerLab / 4);
      total += lab * charge(handbook.lab) + batches * charge(handbook.batch);
    }
    return total / 1_000_000;
  }

  return { low: scenario(0), high: scenario(2) };
}

export function formatEstimate(range: ReturnType<typeof estimateReport>, locale: "ko" | "en") {
  const ko = locale === "ko";
  if (!range) return ko ? "산정 불가" : "Estimate unavailable";
  const amount = (usd: number) => ko
    ? (usd * costs.krwPerUsd).toLocaleString("ko-KR", { maximumFractionDigits: 0 }) + "원"
    : usd.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: usd > 0 && usd < 0.01 ? 3 : 2 });
  const low = amount(range.low);
  const high = amount(range.high);
  return low === high ? low : low + (ko ? " ~ " : " – ") + high;
}
