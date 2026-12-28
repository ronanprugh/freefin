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
  Tag,
  Ticket,
  TrendingUp,
  Undo2,
  Users,
  Utensils,
  Zap,
  type LucideIcon,
} from "lucide-react";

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

/** Categories the owner added get a plain tag. */
export function CategoryIcon({ id }: { id: string }) {
  const Icon = ICONS[id] ?? Tag;
  return <Icon aria-hidden className="size-5 shrink-0 text-soft" />;
}
