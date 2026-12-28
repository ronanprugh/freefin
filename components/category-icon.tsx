import {
  ArrowLeftRight,
  Banknote,
  Car,
  ChartCandlestick,
  CircleQuestionMark,
  Ellipsis,
  Gift,
  HandCoins,
  HeartPulse,
  House,
  Plane,
  Receipt,
  Repeat,
  ShoppingBag,
  ShoppingBasket,
  Split,
  Tag,
  Ticket,
  TrendingUp,
  Undo2,
  Users,
  Utensils,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { categoryColor } from "@/lib/category-color";

/** Keyed by id, so a renamed category keeps its icon. */
const ICONS: Record<string, LucideIcon> = {
  housing: House,
  utilities: Zap,
  groceries: ShoppingBasket,
  dining: Utensils,
  transport: Car,
  shopping: ShoppingBag,
  entertainment: Ticket,
  subscriptions: Repeat,
  health: HeartPulse,
  travel: Plane,
  gifts: Gift,
  atm: Banknote,
  fees: Receipt,
  other: Ellipsis,
  income: HandCoins,
  transfer: ArrowLeftRight,
  reimbursed: Undo2,
  "investment-activity": ChartCandlestick,
  "investment-income": TrendingUp,
  "personal-payments": Users,
  uncategorized: CircleQuestionMark,
};

/**
 * Decorates a category's name, so it is hidden from screen readers. Categories
 * the owner added get a plain tag.
 */
export function CategoryIcon({
  id,
  className = "size-5",
}: {
  /** A category, or "split" for a transaction in several. */
  id: string;
  className?: string;
}) {
  const Icon = id === "split" ? Split : (ICONS[id] ?? Tag);
  return (
    <Icon
      aria-hidden
      className={`shrink-0 ${className}`}
      style={{ color: categoryColor(id) }}
    />
  );
}
