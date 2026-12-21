import {
  Banknote,
  DollarSign,
  Euro,
  IndianRupee,
  JapaneseYen,
  PhilippinePeso,
  PoundSterling,
  SaudiRiyal,
  SwissFranc,
  TurkishLira,
  type LucideIcon,
} from "lucide-react";
import { normalizeCurrencyCode } from "@/lib/currencies";

/**
 * The money icon shown next to amounts. It follows the selected or
 * stored currency: euros get the euro sign, dollars the dollar sign,
 * and so on. Currencies without a dedicated Lucide glyph use the
 * generic banknote icon; the amount text always carries the exact
 * symbol or code, so the meaning never depends on the icon alone.
 */
const ICON_BY_CODE: Record<string, LucideIcon> = {
  EUR: Euro,
  USD: DollarSign,
  AUD: DollarSign,
  CAD: DollarSign,
  NZD: DollarSign,
  MXN: DollarSign,
  GBP: PoundSterling,
  INR: IndianRupee,
  JPY: JapaneseYen,
  CNY: JapaneseYen,
  CHF: SwissFranc,
  TRY: TurkishLira,
  PHP: PhilippinePeso,
  SAR: SaudiRiyal,
};

export function currencyIconFor(value?: string | null): LucideIcon {
  return ICON_BY_CODE[normalizeCurrencyCode(value)] ?? Banknote;
}

const CurrencyIcon = ({
  currency,
  className,
}: {
  currency?: string | null;
  className?: string;
}) => {
  const Icon = currencyIconFor(currency);
  return <Icon className={className} aria-hidden="true" />;
};

export default CurrencyIcon;
