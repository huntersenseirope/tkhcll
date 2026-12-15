// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { Decimal } from "decimal.js";
import type { BrokerOptionEvent } from "./workspace.js";

const Money = Decimal.clone({ precision: 40 });
const KIND = { assignment: "被指派", exercise: "行权", expiration: "到期" } as const;
interface EventCarrier { side: "buy" | "sell"; quantity: string; netCash?: string | null; optionEvent?: BrokerOptionEvent | null }

/** Net cash on the settlement basis: the recorded cash plus the option premium an assignment or exercise moved
 * between the option and its delivered shares. Cash-flow reports keep using the recorded cash. */
export function settlementCash(netCash: string, event: BrokerOptionEvent | null | undefined): string {
  return event?.basisTransfer ? new Money(netCash).plus(event.basisTransfer).toFixed() : netCash;
}

/** Action label of a fill created or marked by a broker option event; null for ordinary fills. */
export function optionEventAction(fill: EventCarrier): string | null {
  const event = fill.optionEvent;
  if (!event) return null;
  if (event.role === "delivery") return `${KIND[event.kind]}${fill.side === "buy" ? "买入" : "卖出"}（按行权价交割）`;
  const closed = fill.side === "buy" ? "空头" : "多头";
  return event.kind === "expiration" ? `到期作废（${closed}了结，结算价值 0）` : `${KIND[event.kind]}（${closed}了结，转为正股交割）`;
}

export interface DeliverySettlement {
  strike: string;
  /** Unsigned opening price per share of the option; received on assignment, paid on exercise. */
  premiumPrice: string | null; premiumReceived: boolean;
  /** Strike adjusted by the premium, before fees: cost per share for a delivery buy, proceeds per share for a delivery sell. */
  effectivePrice: string | null;
  /** Same, from settlement cash, so every fee of the option and the delivery is included. */
  netPrice: string | null;
}
/** Effective share price of an assignment or exercise delivery: strike ∓ option premium. */
export function deliverySettlement(fill: EventCarrier): DeliverySettlement | null {
  const event = fill.optionEvent;
  if (!event || event.role !== "delivery" || event.strike == null) return null;
  const premiumReceived = event.kind === "assignment";
  const premium = event.premiumPrice == null ? null : new Money(event.premiumPrice).mul(premiumReceived ? 1 : -1);
  const strike = new Money(event.strike), size = new Money(fill.quantity);
  return {
    strike: strike.toFixed(), premiumPrice: event.premiumPrice ?? null, premiumReceived,
    effectivePrice: premium === null ? null : (fill.side === "buy" ? strike.minus(premium) : strike.plus(premium)).toFixed(),
    netPrice: fill.netCash == null || event.basisTransfer == null || !size.gt(0) ? null : new Money(fill.netCash).plus(event.basisTransfer).abs().div(size).toFixed(),
  };
}

/** One-line settlement explanation for a fill tied to an option event; null for ordinary fills. */
export function optionEventNote(fill: EventCarrier): string | null {
  const event = fill.optionEvent;
  if (!event) return null;
  if (event.role === "option") {
    if (event.kind === "expiration") return `${event.optionSymbol} 到期作废：结算价值 0（券商事件）`;
    return event.basisTransfer != null
      ? `${event.optionSymbol} ${KIND[event.kind]}：权利金 ${new Money(event.basisTransfer).abs().toFixed()} 已计入交割正股的成本，本腿结算盈亏为 0`
      : `${event.optionSymbol} ${KIND[event.kind]}：未能唯一匹配交割正股或权利金，权利金仍计在本腿`;
  }
  const s = deliverySettlement(fill);
  if (!s) return null;
  const buy = fill.side === "buy", action = `${KIND[event.kind]}${buy ? "买入" : "卖出"}`;
  if (s.effectivePrice === null) return `${event.optionSymbol} ${action}：行权价 ${s.strike}，权利金待核实，未调整成本`;
  // Premium received lowers a purchase cost and raises sale proceeds; premium paid does the opposite.
  const sign = buy === s.premiumReceived ? "−" : "+";
  return `${event.optionSymbol} ${action}：行权价 ${s.strike} ${sign} 权利金 ${s.premiumPrice} = ${buy ? "实际成本" : "实际卖出价"} ${s.effectivePrice}/股${s.netPrice !== null ? `（含全部费用 ${new Money(s.netPrice).toDecimalPlaces(4).toFixed()}/股）` : ""}`;
}
